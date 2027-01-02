import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CourseModule, Lesson } from '../types';
import { readCachedPdfBytes } from './localCache';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export interface CachedPdfLessonMeta {
  pageCount: number;
  inferredTitle?: string;
  signature: string;
}

const PDF_META_CACHE_KEY = 'mc_pdf_meta_v1';

const BOILERPLATE_LINE_RE =
  /\b(universit[eé]|um6ss|facult[eé]|institut|ispits|ifcs|ann[eé]e\s+universitaire|semestre\s*[12]|fili[eè]re|professeur|\bpr\.?\b|\bdr\.?\b|page\s*\d+|www\.|http|module\s*:|polycop|copyright|tous droits)/i;

const GENERIC_HEADER_RE =
  /^(cours|chapitre|chap|partie|part|le[çc]on|s[eé]ance|td|tp|module|unit[eé]|r[eé]sum[eé]|support)\s*[-–:#.]?\s*(\d+|[ivx]+)?$/i;

function normalizeCompare(v = ''): string {
  return v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getLessonSignature(lesson: Pick<Lesson, 'sizeBytes' | 'chunkCount' | 'title'>): string {
  return `${lesson.sizeBytes || 0}_${lesson.chunkCount || 0}_${(lesson.title || '').slice(0, 32)}`;
}

export function readAllCachedPdfMeta(): Record<string, CachedPdfLessonMeta> {
  try {
    const raw = localStorage.getItem(PDF_META_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedPdfLessonMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllCachedPdfMeta(map: Record<string, CachedPdfLessonMeta>): void {
  try {
    localStorage.setItem(PDF_META_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

interface PdfLineCandidate {
  text: string;
  fontSize: number;
  y: number;
}

/**
 * Extracts the most prominent heading on page 1 of a PDF by grouping text spans
 * into visual lines and weighting by font height while ignoring institutional headers.
 */
async function extractPage1HeadingAndCount(
  pdfBytes: Uint8Array,
  moduleHints: string[] = []
): Promise<{ pageCount: number; inferredTitle?: string }> {
  const doc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;
  try {
    const pageCount = doc.numPages || 0;
    if (pageCount === 0) return { pageCount: 0 };

    const page = await doc.getPage(1);
    const tc = await page.getTextContent();

    // Group items into horizontal visual lines by rounded Y coordinate
    const lineBuckets: Array<{ y: number; items: Array<{ x: number; str: string; size: number }> }> = [];

    for (const rawItem of tc.items) {
      if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
      const tr = rawItem.transform || [12, 0, 0, 12, 0, 0];
      const fontSize = Math.max(Math.hypot(tr[0], tr[1]), Math.hypot(tr[2], tr[3]), 6);
      const x = tr[4] || 0;
      const y = tr[5] || 0;

      let bucket = lineBuckets.find((b) => Math.abs(b.y - y) <= Math.max(3, fontSize * 0.45));
      if (!bucket) {
        bucket = { y, items: [] };
        lineBuckets.push(bucket);
      }
      bucket.items.push({ x, str: rawItem.str, size: fontSize });
    }

    // Sort top-to-bottom (higher PDF Y is higher on page)
    lineBuckets.sort((a, b) => b.y - a.y);

    const modNorms = moduleHints.map((h) => normalizeCompare(h)).filter(Boolean);

    const candidates: PdfLineCandidate[] = lineBuckets
      .map((b) => {
        b.items.sort((a, c) => a.x - c.x);
        const text = b.items
          .map((i) => i.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        const avgSize =
          b.items.reduce((sum, i) => sum + i.size * i.str.length, 0) /
          Math.max(1, b.items.reduce((sum, i) => sum + i.str.length, 0));
        return { text, fontSize: avgSize, y: b.y };
      })
      .filter((c) => {
        if (c.text.length < 4 || c.text.length > 110) return false;
        if (/^[\d\s/.\-–:]+$/.test(c.text)) return false;
        if (BOILERPLATE_LINE_RE.test(c.text)) return false;
        if (GENERIC_HEADER_RE.test(c.text)) return false;
        const norm = normalizeCompare(c.text);
        if (!norm || norm.length < 4) return false;
        // Skip if line only repeats the module name itself
        if (modNorms.some((m) => m === norm)) return false;
        return true;
      });

    if (candidates.length === 0) {
      return { pageCount };
    }

    // Pick the candidate with the largest font size (tie-break: higher up on page 1)
    candidates.sort((a, b) => {
      const sizeDiff = b.fontSize - a.fontSize;
      if (Math.abs(sizeDiff) > 1.2) return sizeDiff;
      return b.y - a.y;
    });

    let best = candidates[0].text
      .replace(/^(?:module|mat[iè]re|cours|chapitre|partie|th[eè]me)\s*\d*\s*[:\-–]\s*/i, '')
      .replace(/\s*[•|]\s*.*$/, '')
      .trim();

    if (best.length > 56) {
      best = best.split(/[:\-–(]/)[0].trim();
    }

    return {
      pageCount,
      inferredTitle: best.length >= 4 && best.length <= 64 ? best : undefined,
    };
  } finally {
    void doc.cleanup();
  }
}

/**
 * Lazily inspects locally-cached PDFs (0 network/Firestore reads) to recover
 * accurate page counts and page-1 course headings for lessons currently displayed.
 */
export async function hydrateCachedPdfMetaForLessons(
  lessons: Lesson[],
  modules: CourseModule[]
): Promise<Record<string, CachedPdfLessonMeta>> {
  const cache = readAllCachedPdfMeta();
  const modMap = new Map<string, CourseModule>();
  modules.forEach((m) => modMap.set(m.id, m));

  let changed = false;

  for (const lesson of lessons) {
    const sig = getLessonSignature(lesson);
    const existing = cache[lesson.id];
    if (existing && existing.signature === sig && existing.pageCount > 0) {
      continue;
    }

    try {
      const bytes = await readCachedPdfBytes(lesson.id);
      if (!bytes || bytes.byteLength < 64) continue;
      const mod = modMap.get(lesson.moduleId);
      const hints = [mod?.title, mod?.shortTitle, mod?.code].filter((x): x is string => Boolean(x));
      const extracted = await extractPage1HeadingAndCount(bytes, hints);
      if (extracted.pageCount > 0 || extracted.inferredTitle) {
        cache[lesson.id] = {
          pageCount: extracted.pageCount || lesson.pageCount || 0,
          inferredTitle: extracted.inferredTitle,
          signature: sig,
        };
        changed = true;
      }
    } catch {
      // ignore corrupted/unreadable cached PDF
    }
  }

  if (changed) {
    writeAllCachedPdfMeta(cache);
  }
  return cache;
}
