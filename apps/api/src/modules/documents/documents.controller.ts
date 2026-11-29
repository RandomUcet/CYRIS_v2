import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Req,
  Res,
  ParseUUIDPipe,
  BadRequestException,
  PayloadTooLargeException,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { DocumentsService, type FileUploadPayload } from './documents.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { RateLimitService } from '../auth/rate-limit.service.js';
import {
  type DocumentItem,
  type DocumentDetail,
  CreateDocumentMetadataSchema,
  CreateDocumentVersionMetadataSchema,
  DocumentQueryFiltersSchema,
} from '@cyris/contracts';
import {
  DOCUMENT_UPLOAD_RATE_LIMIT,
  MAX_DOCUMENT_FILE_BYTES,
  readStreamWithLimit,
  decodeJsonUploadData,
  buildSafeContentDisposition,
  resolveSafeDownloadContentType,
} from './document-file-policy.js';

function readMultipartField(fields: Record<string, any> | undefined, name: string): string | undefined {
  const field = fields?.[name];
  if (!field) return undefined;
  const val = Array.isArray(field) ? field[0]?.value : field.value;
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

@Controller('events/:eventId/documents')
@UseGuards(AuthGuard)
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly rateLimitService: RateLimitService
  ) {}

  private async enforceUploadRateLimit(user: AuthenticatedUser): Promise<void> {
    await this.rateLimitService.enforceLimit({
      bucket: 'document-upload',
      subject: user.id,
      maxAttempts: DOCUMENT_UPLOAD_RATE_LIMIT.maxAttempts,
      windowSeconds: DOCUMENT_UPLOAD_RATE_LIMIT.windowSeconds,
      message: 'Too many document uploads. Please try again later.',
    });
  }

  private async readMultipartPart(req: FastifyRequest): Promise<{
    filePayload: FileUploadPayload;
    fields: Record<string, any>;
  }> {
    const part = await (req as any).file({
      limits: {
        fileSize: MAX_DOCUMENT_FILE_BYTES,
        files: 1,
      },
    });
    if (!part) {
      throw new BadRequestException('No file provided in multipart upload');
    }

    const buffer = await readStreamWithLimit(part.file, MAX_DOCUMENT_FILE_BYTES);
    if (part.file?.truncated) {
      throw new PayloadTooLargeException(
        `Uploaded file exceeds the maximum allowed size of ${Math.floor(MAX_DOCUMENT_FILE_BYTES / (1024 * 1024))} MiB.`
      );
    }

    return {
      filePayload: {
        filename: typeof part.filename === 'string' ? part.filename : '',
        mimeType: typeof part.mimetype === 'string' ? part.mimetype : '',
        data: buffer,
      },
      fields: ((part as any).fields as Record<string, any>) || {},
    };
  }

  /**
   * Uploads a document. Supports multipart/form-data streaming and base64/UTF-8 JSON payload.
   */
  @Post('upload')
  async upload(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<DocumentItem> {
    await this.enforceUploadRateLimit(user);

    let filePayload: FileUploadPayload;
    let rawMetadata: Record<string, unknown>;

    if (req.isMultipart()) {
      const { filePayload: partFile, fields } = await this.readMultipartPart(req);
      filePayload = partFile;
      rawMetadata = {
        title: readMultipartField(fields, 'title') ?? partFile.filename,
        description: readMultipartField(fields, 'description'),
        documentType: readMultipartField(fields, 'documentType') ?? 'REPORT',
        visibility: readMultipartField(fields, 'visibility') ?? 'EVENT',
        owningUnitId: readMultipartField(fields, 'owningUnitId'),
        documentNumber: readMultipartField(fields, 'documentNumber'),
      };
    } else {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const filename = typeof body.filename === 'string' ? body.filename : '';
      if (!filename || body.data === undefined || body.data === null || body.data === '') {
        throw new BadRequestException('Filename and file data required');
      }

      const buffer = decodeJsonUploadData(
        body.data,
        body.encoding,
        filename,
        MAX_DOCUMENT_FILE_BYTES
      );

      filePayload = {
        filename,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        data: buffer,
      };
      rawMetadata = {
        title:
          typeof body.title === 'string' && body.title.length > 0
            ? body.title
            : filename,
        description: body.description === '' ? undefined : body.description,
        documentType: body.documentType ?? 'REPORT',
        visibility: body.visibility ?? 'EVENT',
        owningUnitId: body.owningUnitId === '' ? undefined : body.owningUnitId,
        documentNumber: body.documentNumber === '' ? undefined : body.documentNumber,
      };
    }

    const metadata = CreateDocumentMetadataSchema.parse(rawMetadata);
    return this.documentsService.uploadDocument(eventId, filePayload, metadata, user);
  }

  /**
   * Uploads a new version for an existing document within the specified event.
   */
  @Post(':documentId/versions')
  async uploadVersion(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() req: FastifyRequest,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<DocumentDetail> {
    await this.enforceUploadRateLimit(user);

    let filePayload: FileUploadPayload;
    let rawChangeNote: unknown;

    if (req.isMultipart()) {
      const { filePayload: partFile, fields } = await this.readMultipartPart(req);
      filePayload = partFile;
      rawChangeNote = readMultipartField(fields, 'changeNote');
    } else {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const filename = typeof body.filename === 'string' ? body.filename : '';
      if (!filename || body.data === undefined || body.data === null || body.data === '') {
        throw new BadRequestException('Filename and file data required');
      }

      const buffer = decodeJsonUploadData(
        body.data,
        body.encoding,
        filename,
        MAX_DOCUMENT_FILE_BYTES
      );

      filePayload = {
        filename,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        data: buffer,
      };
      rawChangeNote = body.changeNote === '' ? undefined : body.changeNote;
    }

    const versionMeta = CreateDocumentVersionMetadataSchema.parse({
      changeNote: rawChangeNote,
    });

    return this.documentsService.uploadVersion(
      eventId,
      documentId,
      filePayload,
      versionMeta,
      user
    );
  }

  /**
   * Lists documents in an event.
   */
  @Get()
  async list(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const filters = DocumentQueryFiltersSchema.parse(query ?? {});
    return this.documentsService.listDocuments(eventId, filters, user);
  }

  /**
   * Gets document detail by ID, strictly scoped to `eventId`.
   */
  @Get(':documentId')
  async getDetail(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<DocumentDetail> {
    return this.documentsService.getDocumentDetail(eventId, documentId, user);
  }

  /**
   * Downloads document file bytes with strict event isolation, authorization check,
   * sanitized Content-Disposition, safe Content-Type, and nosniff header.
   */
  @Get(':documentId/download')
  async download(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Query('version') version: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res() reply: FastifyReply
  ) {
    let versionNumber: number | undefined;
    if (version !== undefined && version !== '') {
      if (!/^\d+$/.test(version)) {
        throw new BadRequestException('Version must be a positive integer.');
      }
      versionNumber = Number.parseInt(version, 10);
      if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) {
        throw new BadRequestException('Version must be a positive integer.');
      }
    }

    const file = await this.documentsService.downloadDocument(
      eventId,
      documentId,
      versionNumber,
      user
    );

    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Type', resolveSafeDownloadContentType(file.mimeType));
    reply.header('Content-Length', file.byteSize);
    reply.header('Content-Disposition', buildSafeContentDisposition(file.filename));
    return reply.send(Buffer.from(file.data));
  }
}
