import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { eq, and, desc, sql, isNull, inArray, or, ilike } from 'drizzle-orm';
import * as crypto from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ActivityService } from '../resources/activity.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { ResourceAccessService } from '../resources/resource-access.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import {
  documents,
  documentVersions,
  resources,
  organizationalUnits,
  outboxEvents,
  OutboxStatus,
  ResourceVisibility,
  type ResourceVisibilityValue,
} from '@cyris/db';
import { Permissions, type PermissionKey, generateId } from '@cyris/shared';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  CreateDocumentMetadataSchema,
  CreateDocumentVersionMetadataSchema,
  type DocumentItem,
  type DocumentDetail,
  type DocumentVersionItem,
  type DocumentQueryFilters,
  type CreateDocumentMetadata,
  type CreateDocumentVersionMetadata,
} from '@cyris/contracts';
import {
  validateDocumentFile,
  resolveSafeDownloadContentType,
} from './document-file-policy.js';

export interface FileUploadPayload {
  filename: string;
  mimeType: string;
  data: Buffer;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly resourceService: ResourceService,
    private readonly resourceAccessService: ResourceAccessService,
    private readonly identifierAllocator: IdentifierAllocatorService,
    private readonly authorizationService: AuthorizationService
  ) {}

  private get db() {
    return this.databaseService.client;
  }

  /**
   * Ensures the caller is an active platform-authorized user or an active event
   * member holding the requested document capability in `eventId`.
   * Runs BEFORE querying event records so cross-event / unauthorized users get 403.
   */
  private async assertDocumentEventCapability(
    eventId: string,
    user: AuthenticatedUser,
    permission: PermissionKey
  ): Promise<void> {
    if (!user || user.status !== 'ACTIVE') {
      throw new ForbiddenException('Forbidden: Active user account required.');
    }

    const hasPlatformAuthority = await this.authorizationService.authorize({
      user,
      permission,
    });
    if (hasPlatformAuthority) {
      return;
    }

    const hasEventCap = await this.authorizationService.hasEventCapability({
      user,
      permission,
      eventId,
      resourceScopes: ['OWN', 'ASSIGNED'],
    });
    if (!hasEventCap) {
      throw new ForbiddenException(
        `Forbidden: Missing permission '${permission}' for event '${eventId}'.`
      );
    }
  }

  /**
   * Verifies that an owningUnitId belongs to the target event and is not archived.
   */
  private async assertOwningUnitBelongsToEvent(
    eventId: string,
    owningUnitId: string
  ): Promise<void> {
    const [unit] = await this.db
      .select({ id: organizationalUnits.id })
      .from(organizationalUnits)
      .where(
        and(
          eq(organizationalUnits.id, owningUnitId),
          eq(organizationalUnits.eventId, eventId),
          isNull(organizationalUnits.archivedAt)
        )
      )
      .limit(1);

    if (!unit) {
      throw new ForbiddenException(
        'Forbidden: Specified owning unit does not belong to this event or is archived.'
      );
    }
  }

  /**
   * Safely cleans up an uploaded S3 object if subsequent DB writes fail.
   */
  private async cleanupOrphanedObject(objectKey: string): Promise<void> {
    try {
      await this.storageService.deleteObject(objectKey);
    } catch (cleanupErr) {
      this.logger.error(
        `Failed to clean up orphaned S3 object '${objectKey}': ${(cleanupErr as Error).message}`
      );
    }
  }

  /**
   * Uploads a new document:
   * 1. Enforces DOCUMENT_CREATE authorization & owningUnitId event ownership
   * 2. Validates metadata and file type/size/magic bytes
   * 3. Hashes data with SHA-256 and uploads binary to S3
   * 4. Creates resource, document, v1 version, and outbox event transactionally
   *    (cleaning up S3 object on transaction failure)
   * 5. Records audit and activity
   */
  async uploadDocument(
    eventId: string,
    file: FileUploadPayload,
    meta: CreateDocumentMetadata,
    user: AuthenticatedUser
  ): Promise<DocumentItem> {
    // 1. Deny unauthorized / cross-event callers before parsing or touching storage
    await this.assertDocumentEventCapability(eventId, user, Permissions.DOCUMENT_CREATE);

    const parsedMeta = CreateDocumentMetadataSchema.parse(meta);

    if (parsedMeta.owningUnitId) {
      await this.assertOwningUnitBelongsToEvent(eventId, parsedMeta.owningUnitId);
    }

    await this.authorizationService.assertAuthorized({
      user,
      permission: Permissions.DOCUMENT_CREATE,
      context: {
        eventId,
        unitId: parsedMeta.owningUnitId ?? undefined,
      },
    });

    if (parsedMeta.visibility === ResourceVisibility.SCENARIO) {
      await this.authorizationService.assertAuthorized({
        user,
        permission: Permissions.SCENARIO_MANAGE,
        context: { eventId },
      });
    }

    // 2. Validate file allowlist, MIME, magic bytes, and size cap BEFORE touching S3
    const validatedFile = validateDocumentFile({
      filename: file.filename,
      mimeType: file.mimeType,
      data: file.data,
    });

    await this.storageService.ensureBucketExists();

    const documentId = generateId();
    const versionId = generateId();
    const now = new Date();
    const versionNumber = 1;

    // 3. Calculate SHA-256 and upload to S3
    const sha256 = crypto.createHash('sha256').update(file.data).digest('hex');
    const objectKey = `documents/${eventId}/${documentId}/v1/${validatedFile.storageFilename}`;

    await this.storageService.putObject(objectKey, file.data, validatedFile.canonicalMimeType);

    let documentNumber: string;
    try {
      // 4. Allocate document number and persist metadata transactionally
      documentNumber =
        parsedMeta.documentNumber ||
        (await this.identifierAllocator.allocate(eventId, 'DOCUMENT', 'DOC'));

      await this.db.transaction(async (tx) => {
        // Create resource in common registry
        await this.resourceService.registerResource(eventId, 'document', {
          id: documentId,
          visibility:
            (parsedMeta.visibility as ResourceVisibilityValue) || ResourceVisibility.EVENT,
          owningUnitId: parsedMeta.owningUnitId || null,
          ownerUserId: user.id,
          txClient: tx,
        });

        // Insert document row
        await tx.insert(documents).values({
          id: documentId,
          eventId,
          documentNumber,
          title: parsedMeta.title,
          description: parsedMeta.description || null,
          documentType: parsedMeta.documentType || 'REPORT',
          status: 'DRAFT',
          originalFilename: file.filename,
          mimeType: validatedFile.canonicalMimeType,
          byteSize: validatedFile.byteSize,
          objectKey,
          sha256,
          uploadedByUserId: user.id,
          uploadedAt: now,
          textExtractionStatus: 'PENDING',
          extractedText: null,
          createdAt: now,
          updatedAt: now,
        });

        // Insert version 1 row
        await tx.insert(documentVersions).values({
          id: versionId,
          documentId,
          versionNumber,
          objectKey,
          filename: file.filename,
          mimeType: validatedFile.canonicalMimeType,
          byteSize: validatedFile.byteSize,
          sha256,
          uploadedByUserId: user.id,
          uploadedAt: now,
          changeNote: 'Initial upload',
        });

        // Enqueue text extraction outbox event
        await tx.insert(outboxEvents).values({
          id: generateId(),
          eventType: 'document.extract_text',
          status: OutboxStatus.PENDING,
          payload: {
            documentId,
            objectKey,
            mimeType: validatedFile.canonicalMimeType,
          },
        });
      });
    } catch (err) {
      await this.cleanupOrphanedObject(objectKey);
      throw err;
    }

    // 5. Audit
    await this.auditService.record({
      action: 'document.created',
      category: 'documents',
      eventId,
      resourceType: 'document',
      resourceId: documentId,
      actorUserId: user.id,
      metadata: {
        documentNumber,
        title: parsedMeta.title,
        originalFilename: file.filename,
        byteSize: validatedFile.byteSize,
        sha256,
      },
    });

    // 6. Activity
    await this.activityService.recordActivity({
      eventId,
      resourceId: documentId,
      activityType: 'document.created',
      actorUserId: user.id,
      title: `Document Uploaded: ${documentNumber} — ${parsedMeta.title}`,
      summary: `${file.filename} (${validatedFile.byteSize} bytes)`,
    });

    return {
      id: documentId,
      eventId,
      documentNumber,
      title: parsedMeta.title,
      description: parsedMeta.description || null,
      documentType: parsedMeta.documentType || 'REPORT',
      status: 'DRAFT',
      originalFilename: file.filename,
      mimeType: validatedFile.canonicalMimeType,
      byteSize: validatedFile.byteSize,
      sha256,
      uploadedByUserId: user.id,
      uploadedAt: now.toISOString(),
      textExtractionStatus: 'PENDING',
      extractedText: null,
      currentVersionNumber: 1,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  /**
   * Uploads a new version for an existing document within `eventId`.
   * Locks the document row (`FOR UPDATE`) inside the transaction to prevent
   * version-number races, and cleans up the S3 object if the transaction fails.
   */
  async uploadVersion(
    eventId: string,
    documentId: string,
    file: FileUploadPayload,
    meta: CreateDocumentVersionMetadata,
    user: AuthenticatedUser
  ): Promise<DocumentDetail> {
    // 1. Event-level capability check BEFORE disclosing existence
    await this.assertDocumentEventCapability(eventId, user, Permissions.DOCUMENT_VERSION);

    const parsedMeta = CreateDocumentVersionMetadataSchema.parse(meta ?? {});

    // 2. Verify document belongs to `eventId` BEFORE resource access check or write
    const [existingDoc] = await this.db
      .select({
        id: documents.id,
        eventId: documents.eventId,
        documentNumber: documents.documentNumber,
        title: documents.title,
      })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.eventId, eventId),
          eq(resources.eventId, eventId)
        )
      )
      .limit(1);

    if (!existingDoc) {
      throw new NotFoundException(`Document '${documentId}' not found`);
    }

    // 3. Enforce resource-level ACL (ownership / visibility / unit / module status)
    await this.resourceAccessService.assertCanAccessResource(
      user,
      documentId,
      Permissions.DOCUMENT_VERSION
    );

    // 4. Validate file allowlist, MIME, magic bytes, and size cap BEFORE S3
    const validatedFile = validateDocumentFile({
      filename: file.filename,
      mimeType: file.mimeType,
      data: file.data,
    });

    await this.storageService.ensureBucketExists();

    const now = new Date();
    const sha256 = crypto.createHash('sha256').update(file.data).digest('hex');

    let uploadedObjectKey: string | null = null;
    let nextVersionNumber = 2;

    try {
      await this.db.transaction(async (tx) => {
        // Lock the parent document row to serialize concurrent version uploads
        const [lockedDoc] = await tx
          .select({
            id: documents.id,
            eventId: documents.eventId,
          })
          .from(documents)
          .where(and(eq(documents.id, documentId), eq(documents.eventId, eventId)))
          .for('update')
          .limit(1);

        if (!lockedDoc) {
          throw new NotFoundException(`Document '${documentId}' not found`);
        }

        const [latestVersion] = await tx
          .select({ versionNumber: documentVersions.versionNumber })
          .from(documentVersions)
          .where(eq(documentVersions.documentId, documentId))
          .orderBy(desc(documentVersions.versionNumber))
          .limit(1);

        nextVersionNumber = (latestVersion?.versionNumber ?? 1) + 1;
        const objectKey = `documents/${lockedDoc.eventId}/${documentId}/v${nextVersionNumber}/${validatedFile.storageFilename}`;

        await this.storageService.putObject(
          objectKey,
          file.data,
          validatedFile.canonicalMimeType
        );
        uploadedObjectKey = objectKey;

        await tx.insert(documentVersions).values({
          id: generateId(),
          documentId,
          versionNumber: nextVersionNumber,
          objectKey,
          filename: file.filename,
          mimeType: validatedFile.canonicalMimeType,
          byteSize: validatedFile.byteSize,
          sha256,
          uploadedByUserId: user.id,
          uploadedAt: now,
          changeNote: parsedMeta.changeNote || null,
        });

        await tx
          .update(documents)
          .set({
            originalFilename: file.filename,
            mimeType: validatedFile.canonicalMimeType,
            byteSize: validatedFile.byteSize,
            objectKey,
            sha256,
            uploadedByUserId: user.id,
            uploadedAt: now,
            textExtractionStatus: 'PENDING',
            updatedAt: now,
          })
          .where(and(eq(documents.id, documentId), eq(documents.eventId, eventId)));

        await tx.insert(outboxEvents).values({
          id: generateId(),
          eventType: 'document.extract_text',
          status: OutboxStatus.PENDING,
          payload: {
            documentId,
            objectKey,
            mimeType: validatedFile.canonicalMimeType,
          },
        });
      });
    } catch (err) {
      if (uploadedObjectKey) {
        await this.cleanupOrphanedObject(uploadedObjectKey);
      }
      throw err;
    }

    // Audit
    await this.auditService.record({
      action: 'document.versioned',
      category: 'documents',
      eventId: existingDoc.eventId,
      resourceType: 'document',
      resourceId: documentId,
      actorUserId: user.id,
      metadata: {
        versionNumber: nextVersionNumber,
        filename: file.filename,
        sha256,
        changeNote: parsedMeta.changeNote || null,
      },
    });

    // Activity
    await this.activityService.recordActivity({
      eventId: existingDoc.eventId,
      resourceId: documentId,
      activityType: 'document.versioned',
      actorUserId: user.id,
      title: `Document Updated: ${existingDoc.documentNumber || existingDoc.title} (v${nextVersionNumber})`,
      summary: parsedMeta.changeNote || `New version uploaded: ${file.filename}`,
    });

    return this.getDocumentDetail(eventId, documentId, user);
  }

  /**
   * Retrieves a single document item scoped to `eventId` with full access authorization.
   */
  async getDocument(
    eventId: string,
    documentId: string,
    user: AuthenticatedUser
  ): Promise<DocumentItem> {
    await this.assertDocumentEventCapability(eventId, user, Permissions.DOCUMENT_READ);

    const [row] = await this.db
      .select({ doc: documents })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.eventId, eventId),
          eq(resources.eventId, eventId)
        )
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Document '${documentId}' not found`);
    }

    await this.resourceAccessService.assertCanAccessResource(
      user,
      documentId,
      Permissions.DOCUMENT_READ
    );

    const [latestVersion] = await this.db
      .select({ versionNumber: documentVersions.versionNumber })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.versionNumber))
      .limit(1);

    const doc = row.doc;
    return {
      id: doc.id,
      eventId: doc.eventId,
      documentNumber: doc.documentNumber,
      title: doc.title,
      description: doc.description,
      documentType: doc.documentType,
      status: doc.status,
      originalFilename: doc.originalFilename,
      mimeType: doc.mimeType,
      byteSize: doc.byteSize,
      sha256: doc.sha256,
      uploadedByUserId: doc.uploadedByUserId,
      uploadedAt: doc.uploadedAt.toISOString(),
      textExtractionStatus: doc.textExtractionStatus,
      extractedText: doc.extractedText,
      currentVersionNumber: latestVersion?.versionNumber ?? 1,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  /**
   * Retrieves document detail including version history, scoped strictly to `eventId`.
   */
  async getDocumentDetail(
    eventId: string,
    documentId: string,
    user: AuthenticatedUser
  ): Promise<DocumentDetail> {
    const doc = await this.getDocument(eventId, documentId, user);

    const versionRows = await this.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.versionNumber));

    const versions: DocumentVersionItem[] = versionRows.map((v) => ({
      id: v.id,
      documentId: v.documentId,
      versionNumber: v.versionNumber,
      objectKey: v.objectKey,
      filename: v.filename,
      mimeType: v.mimeType,
      byteSize: v.byteSize,
      sha256: v.sha256,
      uploadedByUserId: v.uploadedByUserId,
      uploadedAt: v.uploadedAt.toISOString(),
      changeNote: v.changeNote,
    }));

    return {
      ...doc,
      versions,
    };
  }

  /**
   * Downloads document object bytes.
   * STRICT SECURITY: Verifies event capability, `doc.eventId === eventId`,
   * and full resource authorization BEFORE retrieving the object from S3.
   */
  async downloadDocument(
    eventId: string,
    documentId: string,
    versionNumber: number | undefined,
    user: AuthenticatedUser
  ): Promise<{ data: Uint8Array; filename: string; mimeType: string; byteSize: number }> {
    await this.assertDocumentEventCapability(eventId, user, Permissions.DOCUMENT_READ);

    if (
      versionNumber !== undefined &&
      (!Number.isInteger(versionNumber) || versionNumber < 1)
    ) {
      throw new BadRequestException('Invalid document version number.');
    }

    const [docRow] = await this.db
      .select({ doc: documents })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.eventId, eventId),
          eq(resources.eventId, eventId)
        )
      )
      .limit(1);

    if (!docRow) {
      throw new NotFoundException(`Document '${documentId}' not found`);
    }

    await this.resourceAccessService.assertCanAccessResource(
      user,
      documentId,
      Permissions.DOCUMENT_READ
    );

    let objectKey: string;
    let filename: string;
    let mimeType: string;

    if (versionNumber !== undefined) {
      const [ver] = await this.db
        .select()
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.documentId, documentId),
            eq(documentVersions.versionNumber, versionNumber)
          )
        )
        .limit(1);

      if (!ver) {
        throw new NotFoundException(
          `Version ${versionNumber} of document '${documentId}' not found`
        );
      }
      objectKey = ver.objectKey;
      filename = ver.filename;
      mimeType = ver.mimeType;
    } else {
      objectKey = docRow.doc.objectKey;
      filename = docRow.doc.originalFilename;
      mimeType = docRow.doc.mimeType;
    }

    const s3Result = await this.storageService.getObject(objectKey);

    return {
      data: s3Result.body,
      filename,
      mimeType: resolveSafeDownloadContentType(mimeType || s3Result.contentType),
      byteSize: s3Result.contentLength ?? s3Result.body.length,
    };
  }

  /**
   * Lists documents in an event with accurate post-ACL pagination and total count.
   */
  async listDocuments(
    eventId: string,
    filters: DocumentQueryFilters,
    user: AuthenticatedUser
  ): Promise<{ items: DocumentItem[]; total: number; page: number; limit: number }> {
    await this.assertDocumentEventCapability(eventId, user, Permissions.DOCUMENT_READ);

    const page = Math.max(1, filters.page || 1);
    const limit = Math.min(100, Math.max(1, filters.limit || 20));
    const offset = (page - 1) * limit;

    const conditions = [
      eq(documents.eventId, eventId),
      eq(resources.eventId, eventId),
    ];
    if (filters.documentType) {
      conditions.push(eq(documents.documentType, filters.documentType));
    }
    if (filters.status) {
      conditions.push(eq(documents.status, filters.status));
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${escapeLikePattern(filters.q.trim())}%`;
      conditions.push(
        or(
          ilike(documents.title, pattern),
          ilike(documents.originalFilename, pattern),
          ilike(documents.documentNumber, pattern)
        )!
      );
    }

    // Fetch event candidates in deterministic order BEFORE pagination so ACL filtering
    // produces accurate page slices and an exact authorized total.
    const candidateRows = await this.db
      .select({ doc: documents })
      .from(documents)
      .innerJoin(resources, eq(documents.id, resources.id))
      .where(and(...conditions))
      .orderBy(desc(documents.createdAt), desc(documents.id));

    const authorizedDocs: Array<typeof documents.$inferSelect> = [];
    for (const { doc } of candidateRows) {
      const canAccess = await this.resourceAccessService.canAccessResource(
        user,
        doc.id,
        Permissions.DOCUMENT_READ
      );
      if (canAccess) {
        authorizedDocs.push(doc);
      }
    }

    const total = authorizedDocs.length;
    const pageDocs = authorizedDocs.slice(offset, offset + limit);

    // Resolve current version numbers for the returned page in a single query
    const versionMap = new Map<string, number>();
    if (pageDocs.length > 0) {
      const pageIds = pageDocs.map((d) => d.id);
      const versionAgg = await this.db
        .select({
          documentId: documentVersions.documentId,
          maxVersion: sql<number>`max(${documentVersions.versionNumber})::integer`,
        })
        .from(documentVersions)
        .where(inArray(documentVersions.documentId, pageIds))
        .groupBy(documentVersions.documentId);

      for (const row of versionAgg) {
        versionMap.set(row.documentId, row.maxVersion);
      }
    }

    const items: DocumentItem[] = pageDocs.map((doc) => ({
      id: doc.id,
      eventId: doc.eventId,
      documentNumber: doc.documentNumber,
      title: doc.title,
      description: doc.description,
      documentType: doc.documentType,
      status: doc.status,
      originalFilename: doc.originalFilename,
      mimeType: doc.mimeType,
      byteSize: doc.byteSize,
      sha256: doc.sha256,
      uploadedByUserId: doc.uploadedByUserId,
      uploadedAt: doc.uploadedAt.toISOString(),
      textExtractionStatus: doc.textExtractionStatus,
      extractedText: doc.extractedText,
      currentVersionNumber: versionMap.get(doc.id) ?? 1,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    }));

    return {
      items,
      total,
      page,
      limit,
    };
  }
}
