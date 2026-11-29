import 'reflect-metadata';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { Redis } from 'ioredis';
import {
  closeDatabaseConnection,
  documents,
  eventMemberships,
  events,
  getDbClient,
  membershipUnitAssignments,
  organizationalUnits,
  roleAssignments,
  rolePermissions,
  roles,
  users,
} from '@cyris/db';
import { Permissions, PermissionScopes } from '@cyris/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DocumentsService } from './documents.service.js';
import { DocumentsController } from './documents.controller.js';
import {
  MAX_DOCUMENT_FILE_BYTES,
  DOCUMENT_UPLOAD_RATE_LIMIT,
  buildSafeContentDisposition,
  decodeJsonUploadData,
  readStreamWithLimit,
  resolveSafeDownloadContentType,
  validateDocumentFile,
} from './document-file-policy.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { RateLimitService } from '../auth/rate-limit.service.js';
import { buildInteractiveRedisOptions } from '../queue/queue.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { StorageService } from '../storage/storage.service.js';
import type { QueueService } from '../queue/queue.service.js';
import type { SearchIndexerService } from '../search/search-indexer.service.js';

function getLocalDatabaseUrl(): string | null {
  const url = process.env.CYRIS_TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

class InMemoryStorageService {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  readonly deletedKeys: string[] = [];

  async ensureBucketExists(): Promise<void> {}

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType?: string
  ): Promise<{ key: string; bucket: string }> {
    const buf =
      typeof body === 'string'
        ? Buffer.from(body, 'utf-8')
        : Buffer.isBuffer(body)
          ? Buffer.from(body)
          : Buffer.from(body);
    this.objects.set(key, {
      body: buf,
      contentType: contentType ?? 'application/octet-stream',
    });
    return { key, bucket: 'test-bucket' };
  }

  async getObject(key: string) {
    const item = this.objects.get(key);
    if (!item) {
      throw new Error(`S3 object not found: ${key}`);
    }
    return {
      body: new Uint8Array(item.body),
      contentType: item.contentType,
      contentLength: item.body.length,
    };
  }

  async deleteObject(key: string): Promise<{ key: string; bucket: string }> {
    this.objects.delete(key);
    this.deletedKeys.push(key);
    return { key, bucket: 'test-bucket' };
  }
}

describe('Document File Policy & Download Hardening', () => {
  it('accepts allowlisted formats with valid magic bytes and rejects unsafe MIME/extension/spoofed content', () => {
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'ascii');
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const validWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
    const validZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

    assert.equal(
      validateDocumentFile({ filename: 'brief.pdf', mimeType: 'application/pdf', data: validPdf })
        .canonicalMimeType,
      'application/pdf'
    );
    assert.equal(
      validateDocumentFile({ filename: 'photo.png', mimeType: 'image/png', data: validPng })
        .canonicalMimeType,
      'image/png'
    );
    assert.equal(
      validateDocumentFile({ filename: 'photo.jpg', mimeType: 'image/jpeg', data: validJpeg })
        .canonicalMimeType,
      'image/jpeg'
    );
    assert.equal(
      validateDocumentFile({ filename: 'img.webp', mimeType: 'image/webp', data: validWebp })
        .canonicalMimeType,
      'image/webp'
    );
    assert.equal(
      validateDocumentFile({
        filename: 'report.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        data: validZip,
      }).canonicalMimeType,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    assert.equal(
      validateDocumentFile({
        filename: 'data.json',
        mimeType: 'application/json',
        data: Buffer.from('{"ok":true}', 'utf-8'),
      }).canonicalMimeType,
      'application/json'
    );

    // Reject active/script/executable extensions
    for (const [filename, mimeType, body] of [
      ['page.html', 'text/html', '<html><script>alert(1)</script></html>'],
      ['vector.svg', 'image/svg+xml', '<svg onload="alert(1)"/>'],
      ['app.js', 'application/javascript', 'console.log(1)'],
      ['config.xml', 'application/xml', '<root/>'],
      ['tool.exe', 'application/octet-stream', 'MZ\x90\x00'],
      ['noext', 'text/plain', 'hello'],
    ] as const) {
      assert.throws(
        () =>
          validateDocumentFile({
            filename,
            mimeType,
            data: Buffer.from(body, 'utf-8'),
          }),
        BadRequestException,
        `Expected ${filename} (${mimeType}) to be rejected`
      );
    }

    // Reject spoofed MIME on allowed extension
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'note.txt',
          mimeType: 'text/html',
          data: Buffer.from('hello', 'utf-8'),
        }),
      BadRequestException
    );

    // Reject spoofed magic bytes on binary formats
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'spoof.pdf',
          mimeType: 'application/pdf',
          data: Buffer.from('<script>alert(1)</script>', 'utf-8'),
        }),
      BadRequestException
    );
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'spoof.png',
          mimeType: 'image/png',
          data: Buffer.from('<svg onload="alert(1)"/>', 'utf-8'),
        }),
      BadRequestException
    );
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'spoof.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          data: Buffer.from('<html>not a zip</html>', 'utf-8'),
        }),
      BadRequestException
    );
    // Unflagged base64 .json upload (legacy Web UI format without encoding field) succeeds
    const legacyJsonBase64 = Buffer.from('{"incident":"alpha","severity":2}', 'utf-8').toString('base64');
    const decodedLegacyJson = decodeJsonUploadData(legacyJsonBase64, undefined, 'report.json');
    assert.equal(
      validateDocumentFile({
        filename: 'report.json',
        mimeType: 'application/json',
        data: decodedLegacyJson,
      }).canonicalMimeType,
      'application/json'
    );
    assert.deepEqual(JSON.parse(decodedLegacyJson.toString('utf-8')), {
      incident: 'alpha',
      severity: 2,
    });

    // Unflagged base64 of invalid JSON still fails HTTP 400 validation
    const invalidJsonBase64 = Buffer.from('{not valid json', 'utf-8').toString('base64');
    const decodedInvalidJson = decodeJsonUploadData(invalidJsonBase64, undefined, 'bad.json');
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'bad.json',
          mimeType: 'application/json',
          data: decodedInvalidJson,
        }),
      BadRequestException
    );

    // Raw UTF-8 invalid JSON still fails HTTP 400 validation
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'broken.json',
          mimeType: 'application/json',
          data: decodeJsonUploadData('{broken', undefined, 'broken.json'),
        }),
      BadRequestException
    );
    assert.throws(
      () =>
        validateDocumentFile({
          filename: 'empty.txt',
          mimeType: 'text/plain',
          data: Buffer.alloc(0),
        }),
      BadRequestException
    );
  });

  it('aborts oversized streaming and JSON uploads immediately with HTTP 413', async () => {
    let chunksYielded = 0;
    async function* oversizedStream() {
      const chunk = Buffer.alloc(1024 * 1024, 0x41); // 1 MiB
      for (let i = 0; i < 40; i++) {
        chunksYielded++;
        yield chunk;
      }
    }

    await assert.rejects(
      readStreamWithLimit(oversizedStream(), 4 * 1024 * 1024),
      PayloadTooLargeException
    );
    // Must abort on the 5th chunk (5 MiB > 4 MiB), NOT read all 40 chunks
    assert.equal(chunksYielded, 5);

    // Oversized JSON base64 payload rejected before decoding
    const oversizedGroups = Math.ceil((MAX_DOCUMENT_FILE_BYTES + 1024) / 3);
    const oversizedBase64 = 'AAAA'.repeat(oversizedGroups);
    assert.throws(
      () => decodeJsonUploadData(oversizedBase64, 'base64', 'big.pdf', MAX_DOCUMENT_FILE_BYTES),
      PayloadTooLargeException
    );
  });

  it('sanitizes Content-Disposition against CR/LF/quote/path injection and neutralizes unsafe Content-Types', () => {
    const header = buildSafeContentDisposition('../../evil"\r\nX-Injected: pwned; name="x.txt');
    assert.ok(header.startsWith('attachment; filename="'));
    assert.ok(header.includes("filename*=UTF-8''"));
    assert.ok(!header.includes('\r'));
    assert.ok(!header.includes('\n'));
    assert.ok(!header.includes('..'));
    assert.ok(!header.includes('X-Injected:') || !header.includes('\nX-Injected'));
    // Ensure quotes only wrap the filename="..." attribute
    const quoteCount = (header.match(/"/g) ?? []).length;
    assert.equal(quoteCount, 2);

    assert.equal(resolveSafeDownloadContentType('text/html'), 'application/octet-stream');
    assert.equal(resolveSafeDownloadContentType('image/svg+xml'), 'application/octet-stream');
    assert.equal(resolveSafeDownloadContentType('application/javascript'), 'application/octet-stream');
    assert.equal(resolveSafeDownloadContentType('application/xhtml+xml'), 'application/octet-stream');
    assert.equal(resolveSafeDownloadContentType('application/pdf'), 'application/pdf');
    assert.equal(resolveSafeDownloadContentType('text/plain; charset=utf-8'), 'text/plain');
  });
});

const dbUrl = getLocalDatabaseUrl();
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/12';

describe('Documents Security Integration (PostgreSQL + Redis)', { skip: !dbUrl }, () => {
  const db = getDbClient({ url: dbUrl! });
  const redis = new Redis(buildInteractiveRedisOptions(redisUrl));
  const createdEventIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];
  const createdRedisKeys: string[] = [];

  after(async () => {
    try {
      if (createdEventIds.length > 0) {
        await db.delete(events).where(inArray(events.id, createdEventIds)).catch(() => undefined);
      }
      if (createdRoleIds.length > 0) {
        await db.delete(roles).where(inArray(roles.id, createdRoleIds)).catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      }
      if (createdRedisKeys.length > 0) {
        await redis.del(...createdRedisKeys).catch(() => undefined);
      }
    } finally {
      await redis.quit().catch(() => redis.disconnect());
      await closeDatabaseConnection();
    }
  });

  function makeStack(storage: InMemoryStorageService) {
    const databaseService = { client: db } as unknown as DatabaseService;
    const authzService = new AuthorizationService(databaseService);
    const resourceAccessService = new ResourceAccessService(databaseService, authzService);
    const auditService = new AuditService(databaseService);
    const activityService = new ActivityService(databaseService, authzService, resourceAccessService);
    const resourceService = new ResourceService(
      databaseService,
      auditService,
      activityService,
      null as unknown as SearchIndexerService
    );
    const identifierAllocator = new IdentifierAllocatorService(databaseService);
    const documentsService = new DocumentsService(
      databaseService,
      storage as unknown as StorageService,
      auditService,
      activityService,
      resourceService,
      resourceAccessService,
      identifierAllocator,
      authzService
    );
    const queueService = {
      client: redis,
      interactiveClient: redis,
    } as unknown as QueueService;
    const rateLimitService = new RateLimitService(queueService);
    const controller = new DocumentsController(documentsService, rateLimitService);
    return { documentsService, controller, rateLimitService };
  }

  it('enforces upload/read/version/download authorization, cross-event isolation, safe headers, concurrent versions, S3 rollback, pagination, and upload rate limits', async () => {
    if (redis.status !== 'ready') {
      await new Promise<void>((resolve, reject) => {
        const onReady = () => {
          redis.off('error', onError);
          resolve();
        };
        const onError = (err: Error) => {
          redis.off('ready', onReady);
          reject(err);
        };
        redis.once('ready', onReady);
        redis.once('error', onError);
      });
    }
    const storage = new InMemoryStorageService();
    const { documentsService, controller } = makeStack(storage);

    const eventA = randomUUID();
    const eventB = randomUUID();
    createdEventIds.push(eventA, eventB);

    await db.insert(events).values([
      { id: eventA, name: 'Security Exercise A', slug: `sec-doc-a-${eventA.slice(0, 8)}` },
      { id: eventB, name: 'Security Exercise B', slug: `sec-doc-b-${eventB.slice(0, 8)}` },
    ]);

    const unitA = randomUUID();
    const unitB = randomUUID();
    await db.insert(organizationalUnits).values([
      { id: unitA, eventId: eventA, name: 'Unit A', slug: `unit-a-${unitA.slice(0, 8)}`, kind: 'TEAM' },
      { id: unitB, eventId: eventB, name: 'Unit B', slug: `unit-b-${unitB.slice(0, 8)}`, kind: 'TEAM' },
    ]);

    const mkUser = (label: string, status = 'ACTIVE') => {
      const id = randomUUID();
      createdUserIds.push(id);
      return { id, email: `${id}@example.test`, displayName: label, status };
    };

    const userA = mkUser('Authorized Event A Operator');
    const peerA = mkUser('Peer Event A Operator');
    const noPermA = mkUser('Event A Member Without Doc Perms');
    const userB = mkUser('Event B Operator');
    const outsider = mkUser('Non-Member Outsider');
    const admin = mkUser('Platform Admin');

    await db.insert(users).values([userA, peerA, noPermA, userB, outsider, admin]);

    const memA = randomUUID();
    const memPeerA = randomUUID();
    const memNoPermA = randomUUID();
    const memB = randomUUID();
    await db.insert(eventMemberships).values([
      { id: memA, eventId: eventA, userId: userA.id, status: 'ACTIVE' },
      { id: memPeerA, eventId: eventA, userId: peerA.id, status: 'ACTIVE' },
      { id: memNoPermA, eventId: eventA, userId: noPermA.id, status: 'ACTIVE' },
      { id: memB, eventId: eventB, userId: userB.id, status: 'ACTIVE' },
    ]);

    await db.insert(membershipUnitAssignments).values([
      { membershipId: memA, unitId: unitA },
      { membershipId: memPeerA, unitId: unitA },
      { membershipId: memB, unitId: unitB },
    ]);

    // Roles: canonical team doc grants in Event A & Event B, plus Platform Admin
    const roleA = randomUUID();
    const roleB = randomUUID();
    const platformRole = randomUUID();
    createdRoleIds.push(platformRole);

    await db.insert(roles).values([
      { id: roleA, eventId: eventA, slug: `doc-op-a-${roleA.slice(0, 6)}`, name: 'Doc Operator A' },
      { id: roleB, eventId: eventB, slug: `doc-op-b-${roleB.slice(0, 6)}`, name: 'Doc Operator B' },
      { id: platformRole, eventId: null, slug: `plat-adm-${platformRole.slice(0, 6)}`, name: 'Platform Admin' },
    ]);

    await db.insert(rolePermissions).values([
      { roleId: roleA, permissionKey: Permissions.DOCUMENT_READ, scope: PermissionScopes.EVENT },
      { roleId: roleA, permissionKey: Permissions.DOCUMENT_CREATE, scope: PermissionScopes.EVENT },
      { roleId: roleA, permissionKey: Permissions.DOCUMENT_VERSION, scope: PermissionScopes.OWN },
      { roleId: roleB, permissionKey: Permissions.DOCUMENT_READ, scope: PermissionScopes.EVENT },
      { roleId: roleB, permissionKey: Permissions.DOCUMENT_CREATE, scope: PermissionScopes.EVENT },
      { roleId: roleB, permissionKey: Permissions.DOCUMENT_VERSION, scope: PermissionScopes.EVENT },
      { roleId: platformRole, permissionKey: Permissions.PLATFORM_MANAGE, scope: PermissionScopes.PLATFORM },
    ]);

    await db.insert(roleAssignments).values([
      { roleId: roleA, membershipId: memA },
      { roleId: roleA, membershipId: memPeerA },
      { roleId: roleB, membershipId: memB },
      { roleId: platformRole, userId: admin.id },
    ]);

    const pdfBytes = Buffer.from('%PDF-1.4\n%CYRIS-TEST\n', 'ascii');
    const txtBytes = Buffer.from('Operational note alpha', 'utf-8');

    // 1. Unauthorized uploads denied (403)
    await assert.rejects(
      documentsService.uploadDocument(
        eventA,
        { filename: 'note.txt', mimeType: 'text/plain', data: txtBytes },
        { title: 'Outsider upload', documentType: 'REPORT', visibility: 'EVENT' },
        outsider
      ),
      ForbiddenException
    );
    await assert.rejects(
      documentsService.uploadDocument(
        eventA,
        { filename: 'note.txt', mimeType: 'text/plain', data: txtBytes },
        { title: 'No-perm member upload', documentType: 'REPORT', visibility: 'EVENT' },
        noPermA
      ),
      ForbiddenException
    );
    await assert.rejects(
      documentsService.uploadDocument(
        eventA,
        { filename: 'note.txt', mimeType: 'text/plain', data: txtBytes },
        { title: 'Cross-event user upload', documentType: 'REPORT', visibility: 'EVENT' },
        userB
      ),
      ForbiddenException
    );
    // Cross-event owningUnitId rejected (403)
    await assert.rejects(
      documentsService.uploadDocument(
        eventA,
        { filename: 'note.txt', mimeType: 'text/plain', data: txtBytes },
        {
          title: 'Cross-event unit',
          documentType: 'REPORT',
          visibility: 'UNIT',
          owningUnitId: unitB,
        },
        userA
      ),
      ForbiddenException
    );

    // 2. Authorized participant upload succeeds
    const uploaded = await documentsService.uploadDocument(
      eventA,
      { filename: 'briefing.pdf', mimeType: 'application/pdf', data: pdfBytes },
      {
        title: 'Exercise Briefing',
        documentType: 'REPORT',
        visibility: 'EVENT',
        owningUnitId: unitA,
      },
      userA
    );
    assert.equal(uploaded.eventId, eventA);
    assert.equal(uploaded.mimeType, 'application/pdf');
    assert.equal(uploaded.currentVersionNumber, 1);

    // 3. Cross-event isolation on ALL document routes (detail, download, version, list)
    // Event B user calling Event A endpoints -> 403
    await assert.rejects(documentsService.getDocumentDetail(eventA, uploaded.id, userB), ForbiddenException);
    await assert.rejects(documentsService.downloadDocument(eventA, uploaded.id, undefined, userB), ForbiddenException);
    await assert.rejects(
      documentsService.uploadVersion(
        eventA,
        uploaded.id,
        { filename: 'v2.pdf', mimeType: 'application/pdf', data: pdfBytes },
        { changeNote: 'unauthorized' },
        userB
      ),
      ForbiddenException
    );
    await assert.rejects(
      documentsService.listDocuments(eventA, { page: 1, limit: 20 }, userB),
      ForbiddenException
    );

    // Event B user calling Event B endpoints with Event A's documentId -> 404 (no existence leak!)
    await assert.rejects(documentsService.getDocumentDetail(eventB, uploaded.id, userB), NotFoundException);
    await assert.rejects(documentsService.downloadDocument(eventB, uploaded.id, undefined, userB), NotFoundException);
    await assert.rejects(
      documentsService.uploadVersion(
        eventB,
        uploaded.id,
        { filename: 'v2.pdf', mimeType: 'application/pdf', data: pdfBytes },
        { changeNote: 'cross-event' },
        userB
      ),
      NotFoundException
    );

    // Even Platform Admin cannot access Event A's document through Event B's route
    await assert.rejects(documentsService.getDocumentDetail(eventB, uploaded.id, admin), NotFoundException);
    await assert.rejects(documentsService.downloadDocument(eventB, uploaded.id, undefined, admin), NotFoundException);

    // Peer in Event A has DOCUMENT_VERSION(OWN) only -> cannot version userA's document (403)
    await assert.rejects(
      documentsService.uploadVersion(
        eventA,
        uploaded.id,
        { filename: 'v2.pdf', mimeType: 'application/pdf', data: pdfBytes },
        { changeNote: 'not owner' },
        peerA
      ),
      ForbiddenException
    );

    // 4. Concurrent version uploads serialize safely via FOR UPDATE row lock (v2 and v3)
    const v2Bytes = Buffer.from('%PDF-1.4\n%VERSION-2\n', 'ascii');
    const v3Bytes = Buffer.from('%PDF-1.4\n%VERSION-3\n', 'ascii');
    const [resA, resB] = await Promise.all([
      documentsService.uploadVersion(
        eventA,
        uploaded.id,
        { filename: 'briefing_v2.pdf', mimeType: 'application/pdf', data: v2Bytes },
        { changeNote: 'Concurrent update A' },
        userA
      ),
      documentsService.uploadVersion(
        eventA,
        uploaded.id,
        { filename: 'briefing_v3.pdf', mimeType: 'application/pdf', data: v3Bytes },
        { changeNote: 'Concurrent update B' },
        userA
      ),
    ]);
    assert.ok(resA.versions.length >= 2 && resB.versions.length >= 2);
    const finalDetail = await documentsService.getDocumentDetail(eventA, uploaded.id, userA);
    assert.deepEqual(
      finalDetail.versions.map((v) => v.versionNumber).sort((a, b) => a - b),
      [1, 2, 3]
    );

    // 5. Authorized download succeeds + Controller sanitizes legacy unsafe filename/MIME headers
    const dlV1 = await documentsService.downloadDocument(eventA, uploaded.id, 1, peerA);
    assert.deepEqual(Buffer.from(dlV1.data), pdfBytes);

    // Simulate a legacy row with unsafe filename (CR/LF/quotes) & unsafe mimeType (text/html)
    await db
      .update(documents)
      .set({
        originalFilename: 'evil"\r\nX-Injected: yes.html',
        mimeType: 'text/html',
      })
      .where(eq(documents.id, uploaded.id));

    const headers: Record<string, unknown> = {};
    let sentBody: unknown;
    const mockReply = {
      header(name: string, value: unknown) {
        headers[name.toLowerCase()] = value;
        return this;
      },
      send(body: unknown) {
        sentBody = body;
        return body;
      },
    } as unknown as FastifyReply;

    await controller.download(eventA, uploaded.id, undefined, userA, mockReply);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['content-type'], 'application/octet-stream');
    const disp = String(headers['content-disposition'] ?? '');
    assert.ok(disp.startsWith('attachment; filename="'));
    assert.ok(!disp.includes('\r') && !disp.includes('\n'));
    assert.ok(Buffer.isBuffer(sentBody));

    // Invalid version query param rejected (400)
    await assert.rejects(
      controller.download(eventA, uploaded.id, 'not-a-number', userA, mockReply),
      BadRequestException
    );

    // 6. S3 object cleanup when DB transaction fails
    const beforeObjects = storage.objects.size;
    await assert.rejects(
      documentsService.uploadDocument(
        randomUUID(), // nonexistent event -> FK failure in DB transaction after S3 put (admin bypasses membership check)
        { filename: 'orphan.txt', mimeType: 'text/plain', data: txtBytes },
        { title: 'Will fail in DB', documentType: 'REPORT', visibility: 'EVENT' },
        admin
      )
    );
    assert.equal(storage.objects.size, beforeObjects);
    assert.ok(storage.deletedKeys.some((k) => k.endsWith('/orphan.txt')));

    // 7. Accurate authorized pagination (SQL limit must NOT run before ACL filtering)
    // Event A currently has 1 EVENT doc (`uploaded`). Add 2 RESTRICTED docs owned by admin
    // interleaved with 2 more EVENT docs so userA sees 3 total out of 5 DB rows.
    const adminRestricted1 = await documentsService.uploadDocument(
      eventA,
      { filename: 'secret1.txt', mimeType: 'text/plain', data: Buffer.from('secret 1', 'utf-8') },
      { title: 'Restricted 1', documentType: 'REPORT', visibility: 'RESTRICTED' },
      admin
    );
    await documentsService.uploadDocument(
      eventA,
      { filename: 'public2.txt', mimeType: 'text/plain', data: Buffer.from('public 2', 'utf-8') },
      { title: 'Public 2', documentType: 'REPORT', visibility: 'EVENT' },
      userA
    );
    const adminRestricted2 = await documentsService.uploadDocument(
      eventA,
      { filename: 'secret2.txt', mimeType: 'text/plain', data: Buffer.from('secret 2', 'utf-8') },
      { title: 'Restricted 2', documentType: 'REPORT', visibility: 'RESTRICTED' },
      admin
    );
    await documentsService.uploadDocument(
      eventA,
      { filename: 'public3.txt', mimeType: 'text/plain', data: Buffer.from('public 3', 'utf-8') },
      { title: 'Public 3', documentType: 'REPORT', visibility: 'EVENT' },
      userA
    );

    const page1 = await documentsService.listDocuments(eventA, { page: 1, limit: 2 }, peerA);
    const page2 = await documentsService.listDocuments(eventA, { page: 2, limit: 2 }, peerA);

    assert.equal(page1.total, 3);
    assert.equal(page1.items.length, 2);
    assert.equal(page2.total, 3);
    assert.equal(page2.items.length, 1);

    const seenIds = new Set([...page1.items, ...page2.items].map((d) => d.id));
    assert.equal(seenIds.size, 3);
    assert.ok(!seenIds.has(adminRestricted1.id));
    assert.ok(!seenIds.has(adminRestricted2.id));

    // Verify latest version number is accurately projected for `uploaded`
    const uploadedInList = [...page1.items, ...page2.items].find((d) => d.id === uploaded.id);
    assert.equal(uploadedInList?.currentVersionNumber, 3);

    // 8. Upload rate limiting enforced via controller + real Redis
    const rateLimitedUser = mkUser('Rate-limited Uploader');
    await db.insert(users).values(rateLimitedUser);
    const fakeReq = {
      isMultipart: () => false,
      body: { filename: '', data: '' },
    } as unknown as FastifyRequest;

    for (let i = 0; i < DOCUMENT_UPLOAD_RATE_LIMIT.maxAttempts; i++) {
      // Fails on empty filename AFTER passing rate-limit gate
      await assert.rejects(controller.upload(eventA, fakeReq, rateLimitedUser), BadRequestException);
    }
    // Next attempt hits 429 TOO_MANY_REQUESTS
    await assert.rejects(
      controller.upload(eventA, fakeReq, rateLimitedUser),
      (err: unknown) => err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS
    );
  });
});
