import { collection, getDocs, limit, query, where, type DocumentData, type QuerySnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { readCachedPdfBytes, writeCachedPdfBytes } from './localCache';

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

function base64ToBytes(b64: string): Uint8Array {
  const clean = stripBase64Prefix(b64).replace(/\s+/g, '');
  const binary = atob(clean);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function extractChunkOrder(docId: string, data: Record<string, unknown>, fallbackIdx: number): number {
  const candidates = [data.index, data.chunkIndex, data.order, data.seq, data.part, data.chunkNumber];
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

function extractChunkBytes(data: Record<string, unknown>): {
  bytes: Uint8Array | null;
  isBase64Text: string | null;
} {
  // Check common binary / base64 field names used by Android Firestore apps
  const fieldNames = [
    'data',
    'chunk',
    'content',
    'base64',
    'payload',
    'value',
    'bytes',
    'b64',
    'chunkData',
    'pdfData',
    'encoded',
    'text',
  ];

  for (const key of fieldNames) {
    const val = data[key];
    if (val === undefined || val === null) continue;

    // String (usually base64)
    if (typeof val === 'string' && val.trim().length > 0) {
      return { bytes: null, isBase64Text: val };
    }

    // Firestore Bytes object (`toUint8Array()`)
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

    // Raw Uint8Array / ArrayBuffer
    if (val instanceof Uint8Array) {
      return { bytes: val, isBase64Text: null };
    }
    if (val instanceof ArrayBuffer) {
      return { bytes: new Uint8Array(val), isBase64Text: null };
    }

    // Numeric byte array
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'number') {
      return { bytes: new Uint8Array(val as number[]), isBase64Text: null };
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
 * Loads a PDF stored as chunks in Firestore (`lessons/{lessonId}/chunks`),
 * checks IndexedDB device cache first for instant offline opening,
 * and saves the assembled PDF bytes locally for future instant opens.
 */
export async function loadLessonPdfFromChunks(lessonId: string): Promise<LoadedPdfResult> {
  // 1) Instant local IndexedDB cache hit (works 100% offline!)
  try {
    const cached = await readCachedPdfBytes(lessonId);
    if (cached && cached.byteLength > 100) {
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

  // 2) Try Firestore subcollections in priority order
  const candidates: Array<{ label: string; run: () => Promise<QuerySnapshot<DocumentData>> }> = [
    {
      label: `lessons/${lessonId}/chunks (public)`,
      run: () =>
        getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), where('visibility', '==', 'public'), limit(400))),
    },
    {
      label: `lessons/${lessonId}/chunks`,
      run: () => getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(400))),
    },
    {
      label: `lesson_chunks (lessonId==${lessonId})`,
      run: () =>
        getDocs(
          query(
            collection(db, 'lesson_chunks'),
            where('lessonId', '==', lessonId),
            where('visibility', '==', 'public'),
            limit(400)
          )
        ),
    },
    {
      label: `lesson_chunks (lessonId==${lessonId}, unfiltered)`,
      run: () =>
        getDocs(query(collection(db, 'lesson_chunks'), where('lessonId', '==', lessonId), limit(400))),
    },
    {
      label: `lessons/${lessonId}/pdf_chunks`,
      run: () => getDocs(query(collection(db, 'lessons', lessonId, 'pdf_chunks'), limit(400))),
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

  // 4) Reassemble binary bytes (supports split base64 across chunks OR per-chunk valid base64/Bytes)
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
      // Concatenate all base64 strings cleanly first (safe even if chunks break mid-4-char boundary!)
      const b64Parts: string[] = [];
      for (const item of ordered) {
        const ext = extractChunkBytes(item.data);
        if (ext.isBase64Text !== null) {
          b64Parts.push(stripBase64Prefix(ext.isBase64Text));
        } else if (ext.bytes) {
          // Mixed rare case
          return {
            bytes: null,
            fromCache: false,
            error: 'Mélange binaire/texte inattendu dans les morceaux PDF.',
          };
        }
      }
      const joinedB64 = b64Parts.join('');
      assembled = base64ToBytes(joinedB64);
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

    if (assembled.byteLength === 0) {
      return {
        bytes: null,
        fromCache: false,
        error: 'Le fichier PDF assemblé est vide.',
      };
    }

    // 5) Persist assembled PDF locally in IndexedDB so next open is INSTANT & OFFLINE!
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
