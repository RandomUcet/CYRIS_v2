import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip } from 'node:zlib';
import { OfficialSourcePolicyError } from './official-http.js';
import { EsbirkaParseError, normalizeActCitation } from './esbirka-parser.js';

export interface StreamPolozkyOptions {
  /** Number of JSON items yielded per batch to bound memory and apply backpressure. */
  readonly batchSize?: number;
  /** Maximum compressed (or raw) input bytes allowed (default 2 GiB for full MV ČR dumps). */
  readonly maxInputBytes?: number;
  /** Maximum decompressed UTF-8 bytes allowed (default 8 GiB for 003PravniAktZneniFragment). */
  readonly maxDecompressedBytes?: number;
  /** Maximum compression ratio guard against gzip bombs (checked once >= 1 MiB decompressed). */
  readonly maxDecompressionRatio?: number;
  /** Maximum UTF-8 byte size of a single JSON object element (default 2 MiB). */
  readonly maxElementBytes?: number;
  /** Number of leading items to skip when resuming from a persisted checkpoint cursor. */
  readonly skipItems?: number;
  /** Optional hard stop after yielding this many items (bounded incremental window). */
  readonly maxItems?: number;
  /** Optional AbortSignal to support graceful worker shutdown mid-stream. */
  readonly signal?: AbortSignal;
}

export interface StreamPolozkySummary {
  readonly rawInputBytes: number;
  readonly decompressedBytes: number;
  readonly rawSha256: string;
  readonly totalItemsSeen: number;
  readonly itemsYielded: number;
  readonly batchesYielded: number;
  readonly completed: boolean;
}

export interface EsbirkaCatalogActEntry {
  readonly act: string;
  readonly iri: string;
  readonly title: string;
  readonly versionCount: number;
  readonly latestVersionIri: string | null;
}

/**
 * True streaming bounded parser for official MV ČR e-Sbírka Open Data files
 * (`{"položky": [ { ... }, { ... } ]}`) in plain `.json` or `.json.gz` format.
 *
 * Security & memory guarantees:
 * - Uses `StringDecoder('utf8')` with trailing `.end()` flush so multi-byte Czech diacritics
 *   (`ž`, `§`, `č`, `ř`, `š`, `ě`) split across arbitrary chunk boundaries NEVER corrupt!
 * - Buffers the first 2 raw bytes for gzip magic validation (`0x1f 0x8b`), safe even for 1-byte chunks.
 * - Enforces input-byte, decompressed-byte, decompression-ratio (gated on decompressedBytes >= 1 MiB
 *   to block small <64 KiB gzip bombs), and UTF-8 single-element byte caps.
 * - Drains through EOF on normal completion so `gunzip` validates CRC32/ISIZE trailer and
 *   `rawSha256` covers 100% of raw input bytes.
 */
export async function streamEsbirkaPolozky<T = Record<string, unknown>>(
  source: Readable | string,
  onBatch: (
    batch: readonly T[],
    progress: {
      readonly nextItemIndex: number;
      readonly rawInputBytes: number;
      readonly decompressedBytes: number;
    },
  ) => Promise<void> | void,
  options?: StreamPolozkyOptions & { readonly gzip?: boolean },
): Promise<StreamPolozkySummary> {
  const batchSize = Math.max(1, Math.min(2000, options?.batchSize ?? 200));
  const maxInputBytes = options?.maxInputBytes ?? 2 * 1024 * 1024 * 1024;
  const maxDecompressedBytes =
    options?.maxDecompressedBytes ?? 8 * 1024 * 1024 * 1024;
  const maxRatio = options?.maxDecompressionRatio ?? 40;
  const maxElementBytes = options?.maxElementBytes ?? 2 * 1024 * 1024;
  const skipItems = Math.max(0, Math.floor(options?.skipItems ?? 0));
  const maxItems =
    options?.maxItems !== undefined
      ? Math.max(1, Math.floor(options.maxItems))
      : null;

  let rawStream: Readable;
  let isGzip = options?.gzip ?? false;

  if (typeof source === 'string') {
    const fileStat = await stat(source);
    if (fileStat.size > maxInputBytes) {
      throw new OfficialSourcePolicyError(
        'PAYLOAD_TOO_LARGE',
        `File "${source}" (${fileStat.size} bytes) exceeds maxInputBytes (${maxInputBytes})`,
      );
    }
    if (options?.gzip === undefined) {
      isGzip = source.toLowerCase().endsWith('.gz');
    }
    rawStream = createReadStream(source, { highWaterMark: 64 * 1024 });
  } else {
    rawStream = source;
  }

  const hasher = createHash('sha256');
  let rawInputBytes = 0;
  let decompressedBytes = 0;
  const magicBytes: number[] = [];
  let checkedMagic = false;

  const meterInput = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (isGzip && !checkedMagic) {
        for (let b = 0; b < chunk.byteLength && magicBytes.length < 2; b++) {
          magicBytes.push(chunk[b]!);
        }
        if (magicBytes.length >= 2) {
          checkedMagic = true;
          if (magicBytes[0] !== 0x1f || magicBytes[1] !== 0x8b) {
            callback(
              new OfficialSourcePolicyError(
                'CORRUPTED_GZIP',
                'Stream does not start with valid gzip magic bytes (0x1f 0x8b)',
              ),
            );
            return;
          }
        }
      }

      rawInputBytes += chunk.byteLength;
      if (rawInputBytes > maxInputBytes) {
        callback(
          new OfficialSourcePolicyError(
            'PAYLOAD_TOO_LARGE',
            `Streamed input exceeded maxInputBytes (${maxInputBytes})`,
          ),
        );
        return;
      }
      hasher.update(chunk);
      callback(null, chunk);
    },
    flush(callback) {
      if (isGzip && !checkedMagic) {
        callback(
          new OfficialSourcePolicyError(
            'CORRUPTED_GZIP',
            'Truncated gzip input (< 2 bytes)',
          ),
        );
        return;
      }
      callback();
    },
  });

  const meterDecompressed = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      decompressedBytes += chunk.byteLength;
      if (decompressedBytes > maxDecompressedBytes) {
        callback(
          new OfficialSourcePolicyError(
            'DECOMPRESSION_LIMIT_EXCEEDED',
            `Decompressed stream exceeded maxDecompressedBytes (${maxDecompressedBytes})`,
          ),
        );
        return;
      }
      // Gate ratio check on decompressedBytes >= 1 MiB so <64 KiB gzip bombs are caught!
      if (
        isGzip &&
        decompressedBytes >= 1_048_576 &&
        rawInputBytes > 0 &&
        decompressedBytes / rawInputBytes > maxRatio
      ) {
        callback(
          new OfficialSourcePolicyError(
            'DECOMPRESSION_LIMIT_EXCEEDED',
            `Streaming gzip ratio ${(decompressedBytes / rawInputBytes).toFixed(1)}x exceeds cap ${maxRatio}x`,
          ),
        );
        return;
      }
      callback(null, chunk);
    },
  });

  const gunzip = isGzip ? createGunzip({ chunkSize: 64 * 1024 }) : null;
  let textStream: Readable;
  if (gunzip) {
    rawStream.on('error', (err) => meterInput.destroy(err));
    meterInput.on('error', (err) => gunzip.destroy(err));
    gunzip.on('error', (err) => {
      const wrapped =
        err instanceof OfficialSourcePolicyError
          ? err
          : new OfficialSourcePolicyError(
              'CORRUPTED_GZIP',
              `Corrupted gzip stream: ${err.message}`,
            );
      meterDecompressed.destroy(wrapped);
    });
    textStream = rawStream.pipe(meterInput).pipe(gunzip).pipe(meterDecompressed);
  } else {
    rawStream.on('error', (err) => meterInput.destroy(err));
    meterInput.on('error', (err) => meterDecompressed.destroy(err));
    textStream = rawStream.pipe(meterInput).pipe(meterDecompressed);
  }

  type State = 'SEEK_ARRAY' | 'IN_ARRAY' | 'IN_OBJECT' | 'DONE';
  const parser = {
    state: 'SEEK_ARRAY' as State,
    headerBuf: '',
    objectBuf: '',
    objectBytes: 0,
    braceDepth: 0,
    inString: false,
    escaped: false,
    stoppedEarly: false,
  };

  let totalItemsSeen = 0;
  let itemsYielded = 0;
  let batchesYielded = 0;
  let currentBatch: T[] = [];

  const decoder = new StringDecoder('utf8');

  const flushBatch = async () => {
    if (currentBatch.length === 0) return;
    const batch = currentBatch;
    currentBatch = [];
    batchesYielded += 1;
    await onBatch(batch, {
      nextItemIndex: totalItemsSeen,
      rawInputBytes,
      decompressedBytes,
    });
  };

  const feedText = async (chunkStr: string): Promise<void> => {
    if (!chunkStr || parser.state === 'DONE' || parser.stoppedEarly) return;

    let slice = chunkStr;
    if (parser.state === 'SEEK_ARRAY') {
      parser.headerBuf += slice;
      if (Buffer.byteLength(parser.headerBuf, 'utf8') > 64 * 1024) {
        throw new EsbirkaParseError(
          'INVALID_SCHEMA',
          'Could not locate "položky": [ array within first 64 KiB of Open Data stream',
        );
      }
      const match = /"položky"\s*:\s*\[/u.exec(parser.headerBuf);
      if (!match) return;
      parser.state = 'IN_ARRAY';
      slice = parser.headerBuf.slice(match.index + match[0].length);
      parser.headerBuf = '';
    }

    for (let i = 0; i < slice.length; i++) {
      if (options?.signal?.aborted) {
        parser.stoppedEarly = true;
        return;
      }
      const ch = slice[i]!;
      if (parser.state === 'IN_ARRAY') {
        if (ch === '{') {
          parser.state = 'IN_OBJECT';
          parser.braceDepth = 1;
          parser.inString = false;
          parser.escaped = false;
          parser.objectBuf = '{';
          parser.objectBytes = 1;
        } else if (ch === ']') {
          parser.state = 'DONE';
          return;
        }
      } else if (parser.state === 'IN_OBJECT') {
        parser.objectBuf += ch;
        const code = ch.charCodeAt(0);
        parser.objectBytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
        if (parser.objectBytes > maxElementBytes) {
          throw new OfficialSourcePolicyError(
            'PAYLOAD_TOO_LARGE',
            `Single JSON element exceeded maxElementBytes (${maxElementBytes})`,
          );
        }
        if (parser.inString) {
          if (parser.escaped) {
            parser.escaped = false;
          } else if (ch === '\\') {
            parser.escaped = true;
          } else if (ch === '"') {
            parser.inString = false;
          }
        } else {
          if (ch === '"') {
            parser.inString = true;
          } else if (ch === '{') {
            parser.braceDepth += 1;
          } else if (ch === '}') {
            parser.braceDepth -= 1;
            if (parser.braceDepth === 0) {
              let parsedObj: T;
              try {
                parsedObj = JSON.parse(parser.objectBuf) as T;
              } catch (err) {
                throw new EsbirkaParseError(
                  'INVALID_JSON',
                  `Corrupted JSON object at item ${totalItemsSeen}: ${err instanceof Error ? err.message : String(err)}`,
                );
              }
              parser.objectBuf = '';
              parser.objectBytes = 0;
              parser.state = 'IN_ARRAY';
              totalItemsSeen += 1;
              if (totalItemsSeen > skipItems) {
                currentBatch.push(parsedObj);
                itemsYielded += 1;
                if (currentBatch.length >= batchSize) {
                  await flushBatch();
                }
                if (maxItems !== null && itemsYielded >= maxItems) {
                  parser.stoppedEarly = true;
                  return;
                }
              }
            }
          }
        }
      }
    }
  };

  try {
    for await (const rawChunk of textStream) {
      if (options?.signal?.aborted) {
        parser.stoppedEarly = true;
        break;
      }
      // Always drain to EOF when parser.state === 'DONE' so gunzip validates CRC32 trailer and rawSha256 is complete
      if (parser.state === 'DONE') continue;
      const chunkStr =
        typeof rawChunk === 'string'
          ? rawChunk
          : decoder.write(rawChunk as Buffer);
      await feedText(chunkStr);
      if (parser.stoppedEarly) break;
    }

    if (!parser.stoppedEarly) {
      const tail = decoder.end();
      if (tail) await feedText(tail);
    }

    await flushBatch();

    if (!parser.stoppedEarly && parser.state !== 'DONE') {
      throw new EsbirkaParseError(
        'INVALID_JSON',
        `Truncated e-Sbírka Open Data JSON stream (ended in state ${parser.state})`,
      );
    }

    return {
      rawInputBytes,
      decompressedBytes,
      rawSha256: hasher.digest('hex'),
      totalItemsSeen,
      itemsYielded,
      batchesYielded,
      completed: !parser.stoppedEarly && parser.state === 'DONE',
    };
  } finally {
    rawStream.destroy();
    meterInput.destroy();
    gunzip?.destroy();
    meterDecompressed.destroy();
  }
}

/**
 * Streams `002PravniAkt.json` / `002PravniAkt.json.gz` (46,116+ acts in MV ČR Open Data)
 * with low bounded memory to discover the complete Czech statutory catalog for full-corpus expansion.
 */
export async function streamEsbirkaOpenDataActCatalog(
  source: Readable | string,
  onCatalogBatch: (acts: readonly EsbirkaCatalogActEntry[]) => Promise<void> | void,
  options?: StreamPolozkyOptions & { readonly gzip?: boolean },
): Promise<StreamPolozkySummary> {
  return streamEsbirkaPolozky<Record<string, unknown>>(
    source,
    async (rawItems) => {
      const entries: EsbirkaCatalogActEntry[] = [];
      for (const item of rawItems) {
        try {
          const iri = typeof item['iri'] === 'string' ? item['iri'] : '';
          const citation =
            typeof item['akt-citace'] === 'string' ? item['akt-citace'] : null;
          const act = normalizeActCitation(citation, iri);
          const title =
            typeof item['akt-název-vyhlášený'] === 'string' &&
            item['akt-název-vyhlášený'].trim().length > 0
              ? item['akt-název-vyhlášený'].trim()
              : `Zákon č. ${act} Sb.`;
          const versions = Array.isArray(item['právní-akt-znění'])
            ? item['právní-akt-znění']
            : [];
          const latestObj = item['právní-akt-znění-poslední'] as
            | { iri?: unknown }
            | undefined;
          const latestVersionIri =
            typeof latestObj?.iri === 'string' ? latestObj.iri : null;

          entries.push({
            act,
            iri,
            title,
            versionCount: versions.length,
            latestVersionIri,
          });
        } catch {
          // Skip non-Sb. international treaties / non-standard act citations cleanly
        }
      }
      if (entries.length > 0) {
        await onCatalogBatch(entries);
      }
    },
    options,
  );
}
