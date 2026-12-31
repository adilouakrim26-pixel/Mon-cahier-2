import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  type DocumentData,
  type QuerySnapshot,
} from 'firebase/firestore';
import type { Lesson } from '../types';
import { auth, db } from './firebase';
import { readCachedPdfBytes, writeCachedPdfBytes } from './localCache';
import { sanitizeExternalUrl } from './sanitize';

export interface LoadedPdfResult {
  bytes: Uint8Array | null;
  fromCache: boolean;
  error: string | null;
  debugInfo?: string;
}

function stripBase64Prefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf('base64,');
  if (trimmed.startsWith('data:') && commaIdx >= 0) {
    return trimmed.slice(commaIdx + 7);
  }
  return trimmed;
}

/**
 * Normalizes any Base64 dialect (standard, URL-safe '-'/'_', newline-wrapped, unpadded).
 */
function normalizeBase64Segment(raw: string): string {
  let clean = stripBase64Prefix(raw)
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/[^A-Za-z0-9+/=]/g, '');

  const rem = clean.length % 4;
  if (rem === 1) {
    // Impossible valid base64 remainder; strip trailing stray char
    clean = clean.slice(0, -1);
  } else if (rem > 0) {
    clean += '='.repeat(4 - rem);
  }
  return clean;
}

function decodeSingleBase64(b64: string): Uint8Array {
  const normalized = normalizeBase64Segment(b64);
  if (!normalized) return new Uint8Array(0);
  const binary = atob(normalized);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function findPdfHeaderIndex(bytes: Uint8Array, maxScan = 1024): number {
  const limitIdx = Math.min(bytes.byteLength - 4, maxScan);
  for (let i = 0; i <= limitIdx; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return i;
    }
  }
  return -1;
}

async function maybeGunzipAndNormalizePdf(bytes: Uint8Array): Promise<Uint8Array> {
  let out = bytes;

  // Transparently decompress gzip-compressed PDF chunks if present (0x1f 0x8b)
  if (
    out.byteLength > 10 &&
    out[0] === 0x1f &&
    out[1] === 0x8b &&
    typeof DecompressionStream !== 'undefined'
  ) {
    try {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(out.byteLength);
      copy.set(out);
      void writer.write(copy);
      void writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      if (buf.byteLength > 100) {
        out = new Uint8Array(buf);
      }
    } catch {
      // Not gzip or failed; continue with raw bytes
    }
  }

  // Strip any leading BOM/junk bytes before %PDF-
  const hdrIdx = findPdfHeaderIndex(out);
  if (hdrIdx > 0) {
    out = out.subarray(hdrIdx);
  }
  return out;
}

function extractChunkOrder(
  docId: string,
  data: Record<string, unknown>,
  fallbackIdx: number
): number {
  const candidates = [
    data.index,
    data.chunkIndex,
    data.chunkIdx,
    data.idx,
    data.order,
    data.seq,
    data.sequence,
    data.part,
    data.partIndex,
    data.partNumber,
    data.chunkNumber,
    data.chunkNo,
    data.number,
    data.position,
    data.pos,
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c)) return c;
    if (typeof c === 'string' && /^\d+$/.test(c.trim())) return Number.parseInt(c.trim(), 10);
  }
  // Parse trailing digits from document ID (e.g. "chunk_0003" or "0003")
  const match = docId.match(/(\d+)$/);
  if (match && match[1]) {
    return Number.parseInt(match[1], 10);
  }
  return fallbackIdx;
}

const METADATA_KEYS = new Set([
  'id',
  'lessonId',
  'parentId',
  'moduleId',
  'visibility',
  'createdBy',
  'createdAt',
  'updatedAt',
  'title',
  'fileName',
  'mimeType',
  'contentType',
]);

function extractChunkBytes(data: Record<string, unknown>): {
  bytes: Uint8Array | null;
  isBase64Text: string | null;
} {
  const fieldNames = [
    'data',
    'chunk',
    'content',
    'base64',
    'chunkBase64',
    'base64Data',
    'payload',
    'value',
    'bytes',
    'b64',
    'chunkData',
    'pdfData',
    'pdfBase64',
    'fileData',
    'pdfChunk',
    'raw',
    'encoded',
    'text',
  ];

  const inspectValue = (
    val: unknown
  ): { bytes: Uint8Array | null; isBase64Text: string | null } | null => {
    if (val === undefined || val === null) return null;

    if (typeof val === 'string' && val.trim().length > 0) {
      return { bytes: null, isBase64Text: val };
    }
    if (
      typeof val === 'object' &&
      'toUint8Array' in val &&
      typeof (val as { toUint8Array: () => Uint8Array }).toUint8Array === 'function'
    ) {
      return {
        bytes: (val as { toUint8Array: () => Uint8Array }).toUint8Array(),
        isBase64Text: null,
      };
    }
    if (val instanceof Uint8Array) return { bytes: val, isBase64Text: null };
    if (val instanceof ArrayBuffer) return { bytes: new Uint8Array(val), isBase64Text: null };
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'number') {
      return { bytes: new Uint8Array(val as number[]), isBase64Text: null };
    }
    return null;
  };

  for (const key of fieldNames) {
    const res = inspectValue(data[key]);
    if (res) return res;
  }

  // Fallback: inspect any unrecognized field containing large base64 text or binary Bytes
  for (const [key, val] of Object.entries(data)) {
    if (METADATA_KEYS.has(key)) continue;
    if (typeof val === 'string' && val.trim().length >= 48) {
      return { bytes: null, isBase64Text: val };
    }
    if (typeof val !== 'string') {
      const res = inspectValue(val);
      if (res) return res;
    }
  }

  return { bytes: null, isBase64Text: null };
}

function concatUint8Arrays(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    merged.set(p, offset);
    offset += p.byteLength;
  }
  return merged;
}

/**
 * Decodes multi-chunk Base64 strings safely whether:
 * - One large Base64 string was sliced into N character substrings, OR
 * - N raw binary byte slices were independently encoded into Base64 (so non-last chunks end with '=' / '==').
 */
function decodeBase64PartsSafely(b64Parts: string[]): Uint8Array {
  const nonLastHasPadding =
    b64Parts.length > 1 && b64Parts.slice(0, -1).some((part) => part.includes('='));

  if (nonLastHasPadding) {
    return concatUint8Arrays(b64Parts.map((part) => decodeSingleBase64(part)));
  }

  try {
    return decodeSingleBase64(b64Parts.join(''));
  } catch {
    // Fallback to independent per-chunk decoding if joined Base64 fails boundary checks
    return concatUint8Arrays(b64Parts.map((part) => decodeSingleBase64(part)));
  }
}

/**
 * Loads a PDF stored as chunks in Firestore (`lessons/{lessonId}/chunks`, etc.),
 * checks IndexedDB device cache first for instant offline opening,
 * and saves valid assembled PDF bytes locally.
 */
export async function loadLessonPdfFromChunks(lessonId: string): Promise<LoadedPdfResult> {
  // 1) Instant local IndexedDB cache hit (verify %PDF- magic header before trusting!)
  try {
    const cached = await readCachedPdfBytes(lessonId);
    if (cached && cached.byteLength > 100 && findPdfHeaderIndex(cached) >= 0) {
      return { bytes: cached, fromCache: true, error: null };
    }
  } catch {
    // proceed to network fetch
  }

  if (!navigator.onLine) {
    return {
      bytes: null,
      fromCache: false,
      error: 'Vous êtes hors ligne et ce PDF n’est pas encore enregistré sur votre téléphone.',
    };
  }

  // 2) Try Firestore subcollections and flat chunk collections in priority order
  const candidates: Array<{ label: string; run: () => Promise<QuerySnapshot<DocumentData>> }> = [
    {
      label: `lessons/${lessonId}/chunks (public)`,
      run: () =>
        getDocs(
          query(
            collection(db, 'lessons', lessonId, 'chunks'),
            where('visibility', '==', 'public'),
            limit(1000)
          )
        ),
    },
    {
      label: `lessons/${lessonId}/chunks`,
      run: () => getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(1000))),
    },
    {
      label: `lesson_chunks (lessonId==${lessonId}, public)`,
      run: () =>
        getDocs(
          query(
            collection(db, 'lesson_chunks'),
            where('lessonId', '==', lessonId),
            where('visibility', '==', 'public'),
            limit(1000)
          )
        ),
    },
    {
      label: `lesson_chunks (lessonId==${lessonId})`,
      run: () =>
        getDocs(query(collection(db, 'lesson_chunks'), where('lessonId', '==', lessonId), limit(1000))),
    },
    {
      label: `lessons/${lessonId}/pdf_chunks`,
      run: () => getDocs(query(collection(db, 'lessons', lessonId, 'pdf_chunks'), limit(1000))),
    },
    {
      label: `lessons/${lessonId}/pdfChunks`,
      run: () => getDocs(query(collection(db, 'lessons', lessonId, 'pdfChunks'), limit(1000))),
    },
    {
      label: `pdf_chunks (lessonId==${lessonId})`,
      run: () =>
        getDocs(query(collection(db, 'pdf_chunks'), where('lessonId', '==', lessonId), limit(1000))),
    },
    {
      label: `chunks (lessonId==${lessonId})`,
      run: () =>
        getDocs(query(collection(db, 'chunks'), where('lessonId', '==', lessonId), limit(1000))),
    },
  ];

  let foundSnapDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  let lastError: string | null = null;
  let sourceLabel = '';

  for (const candidate of candidates) {
    try {
      const snap = await candidate.run();
      if (!snap.empty) {
        foundSnapDocs = snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, unknown>,
        }));
        sourceLabel = candidate.label;
        break;
      }
    } catch (err) {
      lastError = `${candidate.label}: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  // Inline lesson-doc base64 fallback if no chunk collection docs exist
  if (foundSnapDocs.length === 0) {
    try {
      const lessonSnap = await getDoc(doc(db, 'lessons', lessonId));
      if (lessonSnap.exists()) {
        const raw = lessonSnap.data() as Record<string, unknown>;
        const inlineRaw =
          raw.pdfBase64 || raw.base64Data || raw.pdfData || raw.fileData || raw.data;
        if (typeof inlineRaw === 'string' && inlineRaw.trim().length > 100) {
          foundSnapDocs = [{ id: 'inline_0', data: { index: 0, data: inlineRaw } }];
          sourceLabel = `lessons/${lessonId} (inline)`;
        }
      }
    } catch {
      // keep empty
    }
  }

  if (foundSnapDocs.length === 0) {
    return {
      bytes: null,
      fromCache: false,
      error: 'Aucun morceau PDF trouvé dans Firestore pour ce cours.',
      debugInfo: lastError || 'Subcollection lessons/{id}/chunks vide (0 docs).',
    };
  }

  // 3) Sort chunks in exact numerical order
  const ordered = foundSnapDocs
    .map((entry, idx) => ({
      order: extractChunkOrder(entry.id, entry.data, idx),
      id: entry.id,
      data: entry.data,
    }))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  // 4) Reassemble binary bytes (supports split base64, per-chunk padded base64, URL-safe base64, Bytes, or gzip)
  try {
    const firstExtracted = extractChunkBytes(ordered[0].data);
    if (!firstExtracted.bytes && !firstExtracted.isBase64Text) {
      const keys = Object.keys(ordered[0].data).sort().join(', ');
      return {
        bytes: null,
        fromCache: false,
        error: 'Format de morceau PDF non reconnu.',
        debugInfo: `Source: ${sourceLabel} · ${ordered.length} chunks · Clés: ${keys}`,
      };
    }

    let assembled: Uint8Array;
    if (firstExtracted.isBase64Text !== null) {
      const b64Parts: string[] = [];
      for (const item of ordered) {
        const ext = extractChunkBytes(item.data);
        if (ext.isBase64Text !== null) {
          b64Parts.push(ext.isBase64Text);
        } else if (ext.bytes) {
          return {
            bytes: null,
            fromCache: false,
            error: 'Mélange binaire/texte inattendu dans les morceaux PDF.',
          };
        }
      }
      assembled = decodeBase64PartsSafely(b64Parts);
    } else {
      const byteParts: Uint8Array[] = [];
      for (const item of ordered) {
        const ext = extractChunkBytes(item.data);
        if (ext.bytes) {
          byteParts.push(ext.bytes);
        }
      }
      assembled = concatUint8Arrays(byteParts);
    }

    assembled = await maybeGunzipAndNormalizePdf(assembled);

    if (assembled.byteLength < 64) {
      return {
        bytes: null,
        fromCache: false,
        error: 'Le fichier PDF assemblé est vide.',
      };
    }

    if (findPdfHeaderIndex(assembled) < 0) {
      const keys = Object.keys(ordered[0].data).sort().join(', ');
      return {
        bytes: null,
        fromCache: false,
        error: 'Les morceaux téléchargés ne forment pas un fichier PDF valide.',
        debugInfo: `Source: ${sourceLabel} · ${ordered.length} chunks · Clés: ${keys}`,
      };
    }

    // 5) Persist assembled PDF locally in IndexedDB for instant offline reads
    await writeCachedPdfBytes(lessonId, assembled);

    return { bytes: assembled, fromCache: false, error: null };
  } catch (err) {
    const keys = Object.keys(ordered[0].data).sort().join(', ');
    return {
      bytes: null,
      fromCache: false,
      error: 'Erreur lors du décodage du PDF.',
      debugInfo: `Source: ${sourceLabel} · ${ordered.length} chunks · Clés: ${keys} · ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

/**
 * Fetches an external PDF (Google Drive share link or Firebase Storage HTTPS URL)
 * via direct fetch or authenticated `/api/fetch-pdf` proxy, then caches locally in IndexedDB.
 */
async function loadPdfFromExternalUrl(
  lessonId: string,
  rawUrl: string
): Promise<LoadedPdfResult> {
  const safeUrl = sanitizeExternalUrl(rawUrl);
  if (!safeUrl) {
    return { bytes: null, fromCache: false, error: 'Lien PDF externe invalide.' };
  }

  // Check IndexedDB cache first
  try {
    const cached = await readCachedPdfBytes(lessonId);
    if (cached && cached.byteLength > 100 && findPdfHeaderIndex(cached) >= 0) {
      return { bytes: cached, fromCache: true, error: null };
    }
  } catch {
    // ignore
  }

  if (!navigator.onLine) {
    return {
      bytes: null,
      fromCache: false,
      error: 'Hors ligne et PDF Drive non mis en cache sur ce téléphone.',
    };
  }

  // 1) Try authenticated server-side proxy (handles Google Drive download + CORS cleanly)
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (idToken) {
      const resp = await fetch(`/api/fetch-pdf?url=${encodeURIComponent(safeUrl)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok) {
        const rawBytes = new Uint8Array(await resp.arrayBuffer());
        const normalized = await maybeGunzipAndNormalizePdf(rawBytes);
        if (findPdfHeaderIndex(normalized) >= 0) {
          await writeCachedPdfBytes(lessonId, normalized);
          return { bytes: normalized, fromCache: false, error: null };
        }
      } else {
        const errBody = await resp.json().catch(() => ({} as { error?: string }));
        if (resp.status === 403 || resp.status === 422) {
          return {
            bytes: null,
            fromCache: false,
            error: errBody.error || 'Fichier Google Drive privé ou non téléchargeable directement.',
          };
        }
      }
    }
  } catch {
    // Fall through to direct fetch attempt
  }

  // 2) Try direct browser fetch (works for CORS-enabled Firebase Storage / CDN PDFs)
  try {
    const resp = await fetch(safeUrl);
    if (resp.ok) {
      const rawBytes = new Uint8Array(await resp.arrayBuffer());
      const normalized = await maybeGunzipAndNormalizePdf(rawBytes);
      if (findPdfHeaderIndex(normalized) >= 0) {
        await writeCachedPdfBytes(lessonId, normalized);
        return { bytes: normalized, fromCache: false, error: null };
      }
    }
  } catch {
    // Blocked by CORS
  }

  return {
    bytes: null,
    fromCache: false,
    error: 'Lien Drive externe (accès direct refusé ou fichier privé).',
  };
}

/**
 * Unified PDF loader for both Reader & Polycop A4 Builder:
 * 1) IndexedDB offline cache
 * 2) Firestore chunks (`lessons/{id}/chunks`, `lesson_chunks`, inline, etc.)
 * 3) External PDF / Google Drive link via authenticated proxy + local cache
 */
export async function loadLessonPdfBytes(
  lesson: Pick<Lesson, 'id' | 'driveUrl' | 'chunkCount' | 'contentType'>
): Promise<LoadedPdfResult> {
  const safeDrive = lesson.driveUrl ? sanitizeExternalUrl(lesson.driveUrl) : null;
  const shouldTryChunks =
    (lesson.chunkCount && lesson.chunkCount > 0) ||
    (!safeDrive && lesson.contentType === 'pdf');

  if (shouldTryChunks) {
    const chunkRes = await loadLessonPdfFromChunks(lesson.id);
    if (chunkRes.bytes) return chunkRes;

    // If chunks failed/missing AND there is also a driveUrl, fall back to external fetch!
    if (safeDrive) {
      const extRes = await loadPdfFromExternalUrl(lesson.id, safeDrive);
      if (extRes.bytes) return extRes;
      return {
        bytes: null,
        fromCache: false,
        error: extRes.error || chunkRes.error,
        debugInfo: chunkRes.debugInfo,
      };
    }
    return chunkRes;
  }

  if (safeDrive) {
    const extRes = await loadPdfFromExternalUrl(lesson.id, safeDrive);
    if (extRes.bytes) return extRes;

    // Last chance: check if chunks actually exist even though chunkCount wasn't recorded on lesson metadata
    const chunkFallback = await loadLessonPdfFromChunks(lesson.id);
    if (chunkFallback.bytes) return chunkFallback;

    return extRes;
  }

  return {
    bytes: null,
    fromCache: false,
    error: 'Aucune source PDF attachée à ce cours.',
  };
}
