import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CourseModule, Lesson } from '../types';
import { loadLessonPdfBytes } from './pdfChunks';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

export interface PolycopBuildProgress {
  stage: 'loading' | 'cover' | 'toc' | 'finalizing';
  done: number;
  total: number;
  currentTitle?: string;
}

export interface PolycopSkipDetail {
  title: string;
  reason: string;
}

export interface PolycopBuildResult {
  bytes: Uint8Array;
  blob: Blob;
  fileName: string;
  totalPages: number;
  includedLessons: number;
  skippedLessons: string[];
  skipDetails: PolycopSkipDetail[];
}

interface TocEntry {
  moduleTitle: string;
  lessonTitle: string;
  startPage: number;
  pageCount: number;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Impossible de générer l’image de page.'));
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      'image/png',
      1
    );
  });
}

/**
 * Renders the decorative Mon Cahier Obsidian + Clinical Bordeaux + Brass Cover Page (2x A4 crispness).
 */
async function renderCoverCanvasBytes(params: {
  selectedModulesCount: number;
  selectedLessonsCount: number;
  moduleTitles: string[];
  totalPages: number;
  coverTitle?: string;
}): Promise<Uint8Array> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm Bone Ivory archival paper background
  ctx.fillStyle = '#F6F1E9';
  ctx.fillRect(0, 0, w, h);

  // Rich Obsidian-to-Bordeaux editorial header panel
  const grad = ctx.createLinearGradient(0, 0, w, h * 0.48);
  grad.addColorStop(0, '#1A1114');
  grad.addColorStop(0.55, '#4B101D');
  grad.addColorStop(1, '#781528');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h * 0.43);

  // Subtle left book spine fold
  const spineGrad = ctx.createLinearGradient(0, 0, 24, 0);
  spineGrad.addColorStop(0, 'rgba(15, 8, 10, 0.28)');
  spineGrad.addColorStop(1, 'rgba(15, 8, 10, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 24, h);

  // Outer fine antique brass ornamental border
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, w - 96, h - 96);

  // Top brass track badge
  ctx.fillStyle = 'rgba(201, 154, 78, 0.16)';
  ctx.fillRect(88, 102, 340, 44);
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.58)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(88, 102, 340, 44);

  ctx.fillStyle = '#E6BC73';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('PROGRAMME IPS1 · UM6SS', 110, 132);

  // Main Editorial Title
  ctx.fillStyle = '#FAF5EC';
  ctx.font = '700 78px "Playfair Display", Georgia, serif';
  ctx.fillText('Mon Cahier', 88, 250);

  const subtitle = (params.coverTitle || '').trim() || 'Polycopié de Révision A4';
  ctx.fillStyle = '#F3E5D8';
  ctx.font = '600 32px "Plus Jakarta Sans", system-ui, sans-serif';
  const subLines = wrapCanvasText(ctx, subtitle, w - 180);
  ctx.fillText(subLines[0] || subtitle, 88, 308);

  // Brass divider accent inside obsidian-bordeaux header
  ctx.fillStyle = '#C99A4E';
  ctx.fillRect(88, 344, 150, 5);

  ctx.fillStyle = '#F5EAE0';
  ctx.font = '500 23px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    `${params.selectedModulesCount} module(s) · ${params.selectedLessonsCount} cours · ${params.totalPages} pages numérotées`,
    88,
    396
  );

  // Middle crisp paper card listing included modules
  const cardY = h * 0.48;
  const cardH = h * 0.36;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(88, cardY, w - 176, cardH);
  ctx.strokeStyle = 'rgba(202, 189, 170, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(88, cardY, w - 176, cardH);

  ctx.fillStyle = '#171214';
  ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Modules inclus dans ce recueil', 124, cardY + 56);

  ctx.fillStyle = '#C99A4E';
  ctx.fillRect(124, cardY + 74, 80, 3);

  let y = cardY + 124;
  ctx.font = '600 23px "DM Sans", system-ui, sans-serif';
  for (const modTitle of params.moduleTitles.slice(0, 9)) {
    ctx.fillStyle = '#9B1B30';
    ctx.beginPath();
    ctx.arc(134, y - 8, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#171214';
    const lines = wrapCanvasText(ctx, modTitle, w - 300);
    ctx.fillText(lines[0] || modTitle, 156, y);
    y += 46;
    if (y > cardY + cardH - 36) break;
  }

  if (params.moduleTitles.length > 9) {
    ctx.fillStyle = '#655A5D';
    ctx.font = 'italic 20px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`+ ${params.moduleTitles.length - 9} autre(s) module(s)`, 156, y);
  }

  // Footer print seal
  const dateStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  ctx.fillStyle = '#655A5D';
  ctx.font = '500 20px "DM Sans", system-ui, sans-serif';
  ctx.fillText(`Édition imprimable A4 · Générée le ${dateStr}`, 88, h - 96);

  ctx.fillStyle = '#9B1B30';
  ctx.font = '700 20px "Noto Sans Arabic", "DM Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('بالتوفيق والنجاح · Mon Cahier', w - 88, h - 96);
  ctx.textAlign = 'left';

  return canvasToPngBytes(canvas);
}

/**
 * Renders numbered Table of Contents (Sommaire / الفهرس) pages cleanly in 2x A4 crispness.
 */
async function renderTocCanvasesBytes(entries: TocEntry[]): Promise<Uint8Array[]> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const rowsPerPage = 24;
  const chunks: TocEntry[][] = [];
  for (let i = 0; i < Math.max(1, entries.length); i += rowsPerPage) {
    chunks.push(entries.slice(i, i + rowsPerPage));
  }

  const results: Uint8Array[] = [];
  for (let pageIdx = 0; pageIdx < chunks.length; pageIdx++) {
    const slice = chunks[pageIdx];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Top bordeaux accent bar
    ctx.fillStyle = '#6E1222';
    ctx.fillRect(0, 0, w, 18);

    // Header: Sommaire / الفهرس
    ctx.fillStyle = '#171214';
    ctx.font = '700 44px "Playfair Display", Georgia, serif';
    ctx.fillText('Sommaire · ', 84, 118);
    const leftW = ctx.measureText('Sommaire · ').width;
    ctx.fillStyle = '#B6833A';
    ctx.font = '700 40px "Noto Sans Arabic", sans-serif';
    ctx.fillText('الفهرس', 84 + leftW, 118);

    ctx.fillStyle = '#655A5D';
    ctx.font = '500 20px "DM Sans", sans-serif';
    ctx.fillText(
      chunks.length > 1 ? `Index des cours (${pageIdx + 1}/${chunks.length})` : 'Index des cours inclus',
      84,
      154
    );

    ctx.fillStyle = '#C99A4E';
    ctx.fillRect(84, 174, w - 168, 3);

    let y = 232;
    let lastMod = '';

    for (const row of slice) {
      if (row.moduleTitle !== lastMod) {
        lastMod = row.moduleTitle;
        ctx.fillStyle = '#9B1B30';
        ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(row.moduleTitle.toUpperCase().slice(0, 68), 84, y);
        y += 38;
      }

      // Lesson row with dotted leader and page number
      const titleText = row.lessonTitle.length > 64 ? `${row.lessonTitle.slice(0, 62)}…` : row.lessonTitle;
      const pageStr = `p. ${String(row.startPage).padStart(2, '0')}`;

      ctx.fillStyle = '#171214';
      ctx.font = '500 21px "DM Sans", sans-serif';
      ctx.fillText(titleText, 102, y);

      ctx.fillStyle = '#9B1B30';
      ctx.font = '700 21px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(pageStr, w - 84, y);
      ctx.textAlign = 'left';

      // Subtle hairline separator
      ctx.strokeStyle = 'rgba(202, 189, 170, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(102, y + 12);
      ctx.lineTo(w - 84, y + 12);
      ctx.stroke();

      y += 42;
    }

    // Bottom footer
    ctx.fillStyle = '#655A5D';
    ctx.font = '500 18px "DM Sans", sans-serif';
    ctx.fillText('Mon Cahier · Polycopié IPS1 — UM6SS', 84, h - 56);

    results.push(await canvasToPngBytes(canvas));
  }
  return results;
}

/**
 * Renders a Markdown/Text summary lesson onto crisp A4 pages with Arabic & French support.
 */
async function renderSummaryLessonCanvases(
  lessonTitle: string,
  moduleTitle: string,
  summaryText: string
): Promise<Uint8Array[]> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const marginX = 88;
  const maxTextW = w - marginX * 2;
  const bottomLimit = h - 104;

  const cleanLines = summaryText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim());

  const pages: HTMLCanvasElement[] = [];
  const startNewPage = (isFirst: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Top thin bordeaux header stripe
    ctx.fillStyle = '#6E1222';
    ctx.fillRect(0, 0, w, 12);

    let y = 84;
    if (isFirst) {
      ctx.fillStyle = '#9B1B30';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(moduleTitle.toUpperCase().slice(0, 62), marginX, y);
      y += 42;

      ctx.fillStyle = '#171214';
      ctx.font = '700 34px "Playfair Display", Georgia, serif';
      const titleLines = wrapCanvasText(ctx, lessonTitle, maxTextW);
      for (const tl of titleLines) {
        ctx.fillText(tl, marginX, y);
        y += 42;
      }
      ctx.fillStyle = '#C99A4E';
      ctx.fillRect(marginX, y - 16, 120, 4);
      y += 28;
    } else {
      ctx.fillStyle = '#655A5D';
      ctx.font = '600 18px "DM Sans", sans-serif';
      ctx.fillText(lessonTitle.slice(0, 74), marginX, 66);
      y = 112;
    }

    pages.push(canvas);
    return { canvas, ctx, y };
  };

  let cur = startNewPage(true);
  cur.ctx.font = '400 22px "DM Sans", "Noto Sans Arabic", sans-serif';

  for (const rawLine of cleanLines) {
    if (!rawLine) {
      cur.y += 18;
      continue;
    }
    const wrapped = wrapCanvasText(cur.ctx, rawLine, maxTextW);
    for (const wl of wrapped) {
      if (cur.y > bottomLimit) {
        cur = startNewPage(false);
        cur.ctx.font = '400 22px "DM Sans", "Noto Sans Arabic", sans-serif';
      }
      cur.ctx.fillStyle = '#171214';
      cur.ctx.fillText(wl, marginX, cur.y);
      cur.y += 32;
    }
  }

  return Promise.all(pages.map(canvasToPngBytes));
}

async function appendPdfViaPdfJsRaster(
  pdfBytes: Uint8Array,
  bodyDoc: PDFDocument,
  ecoBw = false
): Promise<number> {
  const task = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const srcPdf = await task.promise;
  let added = 0;
  try {
    for (let p = 1; p <= srcPdf.numPages; p++) {
      const page = await srcPdf.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const targetWidth = ecoBw ? 1050 : 1190; // Crisp A4 print quality; lighter for Eco B&W
      const scale = targetWidth / baseVp.width;
      const vp = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

      if (ecoBw) {
        // Real luminance grayscale with mild contrast boost & light background cleanup to save ink
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = imgData.data;
        for (let i = 0; i < px.length; i += 4) {
          const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          let v = (lum - 128) * 1.15 + 132;
          if (v > 238) v = 255;
          if (v < 0) v = 0;
          px[i] = v;
          px[i + 1] = v;
          px[i + 2] = v;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const jpgBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', ecoBw ? 0.72 : 0.92)
      );
      if (!jpgBlob) continue;
      const jpgImg = await bodyDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
      const pageAspect = vp.height / vp.width;
      const outHeight = A4_WIDTH * pageAspect;
      const outPage = bodyDoc.addPage([A4_WIDTH, Math.max(A4_HEIGHT, outHeight)]);
      outPage.drawImage(jpgImg, {
        x: 0,
        y: Math.max(0, outPage.getHeight() - outHeight),
        width: A4_WIDTH,
        height: outHeight,
      });
      added += 1;
    }
  } finally {
    void srcPdf.cleanup();
  }
  return added;
}

/**
 * Generates a complete, printable A4 PDF combining:
 * 1) Decorative Mon Cahier Emerald+Gold Cover Page
 * 2) Numbered Table des matières / الفهرس
 * 3) All selected lessons (merged PDFs or rendered summaries) with page numbers!
 */
export class PolycopCancelledError extends Error {
  constructor() {
    super('Génération annulée.');
    this.name = 'PolycopCancelledError';
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new PolycopCancelledError();
  }
}

export async function buildPrintablePolycopPdf(params: {
  selectedLessons: Lesson[];
  modules: CourseModule[];
  ecoBw?: boolean;
  coverTitle?: string;
  onProgress?: (p: PolycopBuildProgress) => void;
  signal?: AbortSignal;
}): Promise<PolycopBuildResult> {
  const { selectedLessons, modules, ecoBw = false, coverTitle, onProgress, signal } = params;
  throwIfAborted(signal);
  const modMap = new Map(modules.map((m) => [m.id, m]));

  // Sort selected lessons cleanly by module sortOrder, then lesson title
  const orderedLessons = [...selectedLessons].sort((a, b) => {
    const ma = modMap.get(a.moduleId);
    const mb = modMap.get(b.moduleId);
    const sa = ma?.sortOrder ?? 999;
    const sb = mb?.sortOrder ?? 999;
    if (sa !== sb) return sa - sb;
    return a.title.localeCompare(b.title, 'fr');
  });

  const bodyDoc = await PDFDocument.create();
  const helvetica = await bodyDoc.embedFont(StandardFonts.Helvetica);
  const tocEntries: TocEntry[] = [];
  const skippedLessons: string[] = [];
  const skipDetails: PolycopSkipDetail[] = [];

  for (let i = 0; i < orderedLessons.length; i++) {
    throwIfAborted(signal);
    const lesson = orderedLessons[i];
    const mod = modMap.get(lesson.moduleId);
    const modTitle = mod?.title || lesson.moduleTitle || 'Module IPS1';

    onProgress?.({
      stage: 'loading',
      done: i + 1,
      total: orderedLessons.length,
      currentTitle: lesson.title,
    });

    const startOffsetInBody = bodyDoc.getPageCount();
    let addedHere = 0;
    let pdfAttemptReason = '';

    // 1) Try loading PDF bytes (Firestore chunks OR direct/proxied Drive/Storage link)
    const shouldTryPdf = Boolean(
      (lesson.chunkCount && lesson.chunkCount > 0) ||
        lesson.contentType === 'pdf' ||
        lesson.driveUrl
    );
    if (shouldTryPdf) {
      const pdfRes = await loadLessonPdfBytes(lesson);
      if (pdfRes.bytes && pdfRes.bytes.byteLength > 100) {
        if (ecoBw) {
          try {
            addedHere = await appendPdfViaPdfJsRaster(pdfRes.bytes, bodyDoc, true);
          } catch (rasterErr) {
            pdfAttemptReason =
              rasterErr instanceof Error ? rasterErr.message : 'PDF protégé ou illisible';
          }
        } else {
          try {
            const srcDoc = await PDFDocument.load(pdfRes.bytes, { ignoreEncryption: true });
            const copied = await bodyDoc.copyPages(srcDoc, srcDoc.getPageIndices());
            for (const page of copied) {
              bodyDoc.addPage(page);
              addedHere += 1;
            }
          } catch (err) {
            console.warn(`pdf-lib merge fallback to pdfjs raster for "${lesson.title}":`, err);
            try {
              addedHere = await appendPdfViaPdfJsRaster(pdfRes.bytes, bodyDoc, false);
            } catch (rasterErr) {
              pdfAttemptReason =
                rasterErr instanceof Error ? rasterErr.message : 'PDF protégé ou illisible';
            }
          }
        }
      } else if (pdfRes.error) {
        pdfAttemptReason = pdfRes.error;
      }
    }

    // 2) Fallback to summary text if no PDF pages were added
    if (addedHere === 0 && lesson.summaryText && lesson.summaryText.trim().length > 0) {
      const pngPages = await renderSummaryLessonCanvases(
        lesson.title,
        modTitle,
        lesson.summaryText
      );
      for (const pngBytes of pngPages) {
        const img = await bodyDoc.embedPng(pngBytes);
        const page = bodyDoc.addPage([A4_WIDTH, A4_HEIGHT]);
        page.drawImage(img, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
        addedHere += 1;
      }
    }

    if (addedHere > 0) {
      tocEntries.push({
        moduleTitle: modTitle,
        lessonTitle: lesson.title,
        startPage: startOffsetInBody, // will shift after cover + toc count known
        pageCount: addedHere,
      });
    } else {
      skippedLessons.push(lesson.title);
      skipDetails.push({
        title: lesson.title,
        reason: pdfAttemptReason || 'Aucun PDF ni résumé trouvé pour ce cours.',
      });
    }
  }

  throwIfAborted(signal);
  onProgress?.({ stage: 'toc', done: orderedLessons.length, total: orderedLessons.length });

  // Calculate exact TOC pages count so printed page numbers match 100%
  const rowsPerTocPage = 24;
  const tocPageCount = Math.max(1, Math.ceil(tocEntries.length / rowsPerTocPage));
  const frontMatterPages = 1 + tocPageCount; // Cover (1) + Sommaire (tocPageCount)

  const shiftedTocEntries = tocEntries.map((entry) => ({
    ...entry,
    startPage: frontMatterPages + entry.startPage + 1,
  }));

  const totalPages = frontMatterPages + bodyDoc.getPageCount();
  const uniqueModTitles = Array.from(
    new Set(shiftedTocEntries.map((e) => e.moduleTitle))
  );

  throwIfAborted(signal);
  onProgress?.({ stage: 'cover', done: orderedLessons.length, total: orderedLessons.length });

  const [coverPng, tocPngList] = await Promise.all([
    renderCoverCanvasBytes({
      selectedModulesCount: uniqueModTitles.length || 1,
      selectedLessonsCount: shiftedTocEntries.length,
      moduleTitles: uniqueModTitles.length > 0 ? uniqueModTitles : ['Aucun cours PDF/Résumé'],
      totalPages,
      coverTitle,
    }),
    renderTocCanvasesBytes(shiftedTocEntries),
  ]);

  throwIfAborted(signal);
  onProgress?.({ stage: 'finalizing', done: orderedLessons.length, total: orderedLessons.length });

  const finalDoc = await PDFDocument.create();
  finalDoc.setTitle('Mon Cahier — Polycopié A4 IPS1');
  finalDoc.setCreator('Mon Cahier (IPS1 — UM6SS)');

  // 1) Insert Cover Page
  const coverImg = await finalDoc.embedPng(coverPng);
  const coverPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  coverPage.drawImage(coverImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });

  // 2) Insert Table des matières / الفهرس pages
  for (const tocPng of tocPngList) {
    const tocImg = await finalDoc.embedPng(tocPng);
    const tocPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    tocPage.drawImage(tocImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  // 3) Copy lesson pages & stamp subtle footer page numbering
  if (bodyDoc.getPageCount() > 0) {
    const bodyPages = await finalDoc.copyPages(bodyDoc, bodyDoc.getPageIndices());
    const finalFont = await finalDoc.embedFont(StandardFonts.HelveticaBold);
    for (let i = 0; i < bodyPages.length; i++) {
      const page = finalDoc.addPage(bodyPages[i]);
      const { width } = page.getSize();
      const printedPageNo = frontMatterPages + i + 1;
      const label = `${printedPageNo} / ${totalPages}`;
      page.drawRectangle({
        x: width - 78,
        y: 12,
        width: 58,
        height: 16,
        color: rgb(0.97, 0.96, 0.93),
        opacity: 0.85,
      });
      page.drawText(label, {
        x: width - 70,
        y: 16,
        size: 8.5,
        font: finalFont || helvetica,
        color: rgb(0.43, 0.07, 0.13),
      });
    }
  }

  const savedBytes = await finalDoc.save();
  const copy = new Uint8Array(savedBytes.byteLength);
  copy.set(savedBytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });

  const finalPageCount = finalDoc.getPageCount();
  const baseTag =
    uniqueModTitles.length === 1
      ? uniqueModTitles[0].replace(/[^\w\u00C0-\u024F]+/g, '_').replace(/^_|_$/g, '').slice(0, 28)
      : 'Polycop';
  return {
    bytes: copy,
    blob,
    fileName: `MonCahier_${baseTag}_${shiftedTocEntries.length}cours_${finalPageCount}p${ecoBw ? '_EcoNB' : ''}.pdf`,
    totalPages: finalPageCount,
    includedLessons: shiftedTocEntries.length,
    skippedLessons,
    skipDetails,
  };
}
