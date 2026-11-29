import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export const MAX_DOCUMENT_FILE_BYTES = 25 * 1024 * 1024; // 25 MiB

export const DOCUMENT_UPLOAD_RATE_LIMIT = {
  maxAttempts: 30,
  windowSeconds: 60,
} as const;

type FileFormatKind = 'text' | 'json' | 'pdf' | 'png' | 'jpeg' | 'webp' | 'zip';

interface AllowedFileTypeRule {
  canonicalMimeType: string;
  allowedDeclaredMimeTypes: ReadonlySet<string>;
  kind: FileFormatKind;
}

const ALLOWED_EXTENSIONS: Readonly<Record<string, AllowedFileTypeRule>> = {
  '.pdf': {
    canonicalMimeType: 'application/pdf',
    allowedDeclaredMimeTypes: new Set(['application/pdf', 'application/octet-stream']),
    kind: 'pdf',
  },
  '.txt': {
    canonicalMimeType: 'text/plain',
    allowedDeclaredMimeTypes: new Set(['text/plain', 'application/octet-stream']),
    kind: 'text',
  },
  '.csv': {
    canonicalMimeType: 'text/csv',
    allowedDeclaredMimeTypes: new Set([
      'text/csv',
      'text/plain',
      'application/csv',
      'application/vnd.ms-excel',
      'application/octet-stream',
    ]),
    kind: 'text',
  },
  '.json': {
    canonicalMimeType: 'application/json',
    allowedDeclaredMimeTypes: new Set([
      'application/json',
      'text/json',
      'text/plain',
      'application/octet-stream',
    ]),
    kind: 'json',
  },
  '.md': {
    canonicalMimeType: 'text/markdown',
    allowedDeclaredMimeTypes: new Set([
      'text/markdown',
      'text/x-markdown',
      'text/plain',
      'application/octet-stream',
    ]),
    kind: 'text',
  },
  '.png': {
    canonicalMimeType: 'image/png',
    allowedDeclaredMimeTypes: new Set(['image/png', 'application/octet-stream']),
    kind: 'png',
  },
  '.jpg': {
    canonicalMimeType: 'image/jpeg',
    allowedDeclaredMimeTypes: new Set(['image/jpeg', 'application/octet-stream']),
    kind: 'jpeg',
  },
  '.jpeg': {
    canonicalMimeType: 'image/jpeg',
    allowedDeclaredMimeTypes: new Set(['image/jpeg', 'application/octet-stream']),
    kind: 'jpeg',
  },
  '.webp': {
    canonicalMimeType: 'image/webp',
    allowedDeclaredMimeTypes: new Set(['image/webp', 'application/octet-stream']),
    kind: 'webp',
  },
  '.docx': {
    canonicalMimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    allowedDeclaredMimeTypes: new Set([
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
    ]),
    kind: 'zip',
  },
  '.xlsx': {
    canonicalMimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    allowedDeclaredMimeTypes: new Set([
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'application/octet-stream',
    ]),
    kind: 'zip',
  },
  '.pptx': {
    canonicalMimeType:
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    allowedDeclaredMimeTypes: new Set([
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/zip',
      'application/octet-stream',
    ]),
    kind: 'zip',
  },
  '.odt': {
    canonicalMimeType: 'application/vnd.oasis.opendocument.text',
    allowedDeclaredMimeTypes: new Set([
      'application/vnd.oasis.opendocument.text',
      'application/zip',
      'application/octet-stream',
    ]),
    kind: 'zip',
  },
  '.zip': {
    canonicalMimeType: 'application/zip',
    allowedDeclaredMimeTypes: new Set([
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream',
    ]),
    kind: 'zip',
  },
};

const SAFE_DOWNLOAD_MIME_TYPES = new Set<string>(
  Object.values(ALLOWED_EXTENSIONS).map((rule) => rule.canonicalMimeType)
);

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export function normalizeMimeType(mimeType?: string | null): string {
  if (!mimeType || typeof mimeType !== 'string') {
    return '';
  }
  return mimeType.split(';')[0]!.trim().toLowerCase();
}

export function extractLowercaseExtension(filename: string): string {
  const base = extractBasename(filename);
  const lastDot = base.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === base.length - 1) {
    return '';
  }
  return base.slice(lastDot).toLowerCase();
}

function extractBasename(filename: string): string {
  const normalized = filename.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function isBinaryDocumentExtension(filename: string): boolean {
  const rule = ALLOWED_EXTENSIONS[extractLowercaseExtension(filename)];
  return Boolean(rule && rule.kind !== 'text' && rule.kind !== 'json');
}

function startsWithBytes(data: Uint8Array, signature: readonly number[]): boolean {
  if (data.length < signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i++) {
    if (data[i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

function validateMagicAndContent(kind: FileFormatKind, data: Buffer): boolean {
  switch (kind) {
    case 'pdf':
      // %PDF-
      return startsWithBytes(data, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'png':
      // 89 50 4E 47 0D 0A 1A 0A
      return startsWithBytes(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpeg':
      // FF D8 FF
      return startsWithBytes(data, [0xff, 0xd8, 0xff]);
    case 'webp':
      // RIFF....WEBP
      return (
        data.length >= 12 &&
        startsWithBytes(data, [0x52, 0x49, 0x46, 0x46]) &&
        data[8] === 0x57 &&
        data[9] === 0x45 &&
        data[10] === 0x42 &&
        data[11] === 0x50
      );
    case 'zip':
      // Local file header PK\x03\x04 or empty archive PK\x05\x06
      return (
        startsWithBytes(data, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(data, [0x50, 0x4b, 0x05, 0x06])
      );
    case 'text':
    case 'json': {
      if (data.includes(0x00)) {
        return false;
      }
      let decoded: string;
      try {
        decoded = utf8Decoder.decode(data);
      } catch {
        return false;
      }
      if (kind === 'json') {
        try {
          JSON.parse(decoded);
        } catch {
          return false;
        }
      }
      return true;
    }
    default:
      return false;
  }
}

export interface ValidatedDocumentFile {
  extension: string;
  canonicalMimeType: string;
  storageFilename: string;
  byteSize: number;
}

/**
 * Enforces strict size, filename, extension allowlist, MIME allowlist,
 * and magic-byte / content validation on uploaded documents.
 */
export function validateDocumentFile(params: {
  filename: string;
  mimeType?: string | null;
  data: Buffer;
  maxBytes?: number;
}): ValidatedDocumentFile {
  const maxBytes = params.maxBytes ?? MAX_DOCUMENT_FILE_BYTES;
  const filename = typeof params.filename === 'string' ? params.filename.trim() : '';

  if (!filename || filename.length > 255) {
    throw new BadRequestException('A valid filename (1-255 characters) is required.');
  }
  if (filename.includes('\0')) {
    throw new BadRequestException('Filename contains invalid null bytes.');
  }
  if (!Buffer.isBuffer(params.data) || params.data.length === 0) {
    throw new BadRequestException('Uploaded file must not be empty.');
  }
  if (params.data.length > maxBytes) {
    throw new PayloadTooLargeException(
      `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
    );
  }

  const ext = extractLowercaseExtension(filename);
  const rule = ALLOWED_EXTENSIONS[ext];
  if (!rule) {
    throw new BadRequestException(
      `File type '${ext || '(none)'}' is not permitted for document uploads.`
    );
  }

  const declaredMime = normalizeMimeType(params.mimeType);
  if (declaredMime && !rule.allowedDeclaredMimeTypes.has(declaredMime)) {
    throw new BadRequestException(
      `MIME type '${declaredMime}' is not permitted for '${ext}' documents.`
    );
  }

  if (!validateMagicAndContent(rule.kind, params.data)) {
    throw new BadRequestException(
      `File content does not match the expected format for '${ext}' documents.`
    );
  }

  return {
    extension: ext,
    canonicalMimeType: rule.canonicalMimeType,
    storageFilename: sanitizeStorageFilename(filename),
    byteSize: params.data.length,
  };
}

/**
 * Cleans filename to a safe ASCII storage key segment.
 */
export function sanitizeStorageFilename(filename: string): string {
  const base = extractBasename(filename);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 128) || 'document.bin';
}

/**
 * Reads an upload stream chunk-by-chunk, immediately aborting and destroying
 * the stream if cumulative byte length exceeds maxBytes.
 */
export async function readStreamWithLimit(
  stream: AsyncIterable<Buffer | Uint8Array>,
  maxBytes: number = MAX_DOCUMENT_FILE_BYTES
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const rawChunk of stream) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      const destroyable = stream as { destroy?: (err?: Error) => void };
      if (typeof destroyable.destroy === 'function') {
        destroyable.destroy();
      }
      throw new PayloadTooLargeException(
        `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
      );
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks, totalBytes);
}

const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Safely decodes JSON upload payloads with a pre-allocation size cap.
 */
export function decodeJsonUploadData(
  data: unknown,
  encoding: unknown,
  filename: string,
  maxBytes: number = MAX_DOCUMENT_FILE_BYTES
): Buffer {
  if (Buffer.isBuffer(data)) {
    if (data.length > maxBytes) {
      throw new PayloadTooLargeException(
        `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
      );
    }
    return data;
  }

  if (typeof data !== 'string' || data.length === 0) {
    throw new BadRequestException('Filename and non-empty file data are required.');
  }

  const normalizedEncoding =
    typeof encoding === 'string' ? encoding.trim().toLowerCase() : undefined;

  if (
    normalizedEncoding !== undefined &&
    normalizedEncoding !== 'base64' &&
    normalizedEncoding !== 'utf-8' &&
    normalizedEncoding !== 'utf8'
  ) {
    throw new BadRequestException('Unsupported file encoding. Use "base64" or "utf-8".');
  }

  const maxBase64Chars = Math.ceil(maxBytes / 3) * 4;
  if (normalizedEncoding === 'base64' && data.length > maxBase64Chars + 4096) {
    throw new PayloadTooLargeException(
      `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
    );
  }

  const compactBase64 = data.replace(/\s+/g, '');
  if (normalizedEncoding === 'base64' && compactBase64.length > maxBase64Chars) {
    throw new PayloadTooLargeException(
      `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
    );
  }

  const looksLikeStrictBase64 =
    compactBase64.length > 0 &&
    compactBase64.length % 4 === 0 &&
    STRICT_BASE64_REGEX.test(compactBase64);

  const isLegacyBase64Json = (() => {
    if (
      normalizedEncoding !== undefined ||
      extractLowercaseExtension(filename) !== '.json' ||
      !looksLikeStrictBase64
    ) {
      return false;
    }
    try {
      JSON.parse(data);
      return false;
    } catch {
      return true;
    }
  })();

  const shouldDecodeBase64 =
    normalizedEncoding === 'base64' ||
    (normalizedEncoding === undefined &&
      (isBinaryDocumentExtension(filename) || isLegacyBase64Json) &&
      looksLikeStrictBase64);

  if (shouldDecodeBase64) {
    if (normalizedEncoding === 'base64' && !looksLikeStrictBase64) {
      throw new BadRequestException('Invalid base64 file payload.');
    }
    const padding = compactBase64.endsWith('==') ? 2 : compactBase64.endsWith('=') ? 1 : 0;
    const estimatedBytes = (compactBase64.length * 3) / 4 - padding;
    if (estimatedBytes > maxBytes) {
      throw new PayloadTooLargeException(
        `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
      );
    }
    return Buffer.from(compactBase64, 'base64');
  }

  const byteLen = Buffer.byteLength(data, 'utf-8');
  if (byteLen > maxBytes) {
    throw new PayloadTooLargeException(
      `Uploaded file exceeds the maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
    );
  }
  return Buffer.from(data, 'utf-8');
}

function encodeRfc5987ValueChars(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Builds an injection-safe Content-Disposition header with an ASCII fallback
 * and RFC 5987 UTF-8 filename* parameter. Strips CR, LF, quotes, backslashes,
 * semicolons, control characters, and directory separators.
 */
export function buildSafeContentDisposition(filename: string): string {
  const raw = typeof filename === 'string' ? filename : '';
  const base = extractBasename(raw);
  // Remove control chars (0x00-0x1F, 0x7F), CR, LF, quotes, backslashes, semicolons
  const cleanedUtf8 = base
    .replace(/[\u0000-\u001f\u007f"\\;]/g, '')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 180) || 'document.bin';

  const asciiFallback =
    cleanedUtf8
      .replace(/[^a-zA-Z0-9._ -]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 128) || 'document.bin';

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987ValueChars(cleanedUtf8)}`;
}

/**
 * Resolves a safe Content-Type for document downloads. Never reflects active
 * browser-executable MIME types (HTML, SVG, JS, XML/XHTML); falls back to
 * application/octet-stream for any unknown or legacy unsafe MIME type.
 */
export function resolveSafeDownloadContentType(mimeType?: string | null): string {
  const normalized = normalizeMimeType(mimeType);
  if (SAFE_DOWNLOAD_MIME_TYPES.has(normalized)) {
    return normalized;
  }
  return 'application/octet-stream';
}
