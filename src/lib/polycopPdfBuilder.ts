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

interface LessonTocItem {
  lessonTitle: string;
  startPage: number;
  pageCount: number;
}

interface ModuleTocGroup {
  moduleIndex: number;
  moduleCode: string;
  moduleTitle: string;
  dividerPage: number;
  lessons: LessonTocItem[];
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
 * Draws a crisp geometric hexagon path for scientific/medical cover ornamentation.
 */
function drawHexagon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Draws subtle geometric hexagonal lattice + clean ECG waveform + minimal medical cross emblem.
 */
function drawMedicalGeometryMotifs(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  headerHeight: number
) {
  // 1. Subtle molecular hexagon grid inside upper-right of header
  ctx.save();
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.16)';
  ctx.lineWidth = 1.6;
  const hexR = 34;
  const dx = hexR * Math.sqrt(3);
  const dy = hexR * 1.5;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = w - 310 + col * dx + (row % 2 ? dx / 2 : 0);
      const cy = 70 + row * dy;
      if (cy < headerHeight - 28 && cx < w - 52) {
        drawHexagon(ctx, cx, cy, hexR * 0.88);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // 2. Geometric medical emblem (circle + clean cross + inner ring) in header right
  ctx.save();
  const embX = w - 154;
  const embY = 176;
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(embX, embY, 54, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(250, 245, 236, 0.25)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(embX, embY, 42, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp symmetric medical cross
  ctx.fillStyle = '#E6BC73';
  ctx.fillRect(embX - 7, embY - 24, 14, 48);
  ctx.fillRect(embX - 24, embY - 7, 48, 14);
  ctx.restore();

  // 3. Geometric ECG pulse waveform line along bottom of header band
  ctx.save();
  const pulseY = headerHeight - 2;
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(48, pulseY);
  ctx.lineTo(w * 0.56, pulseY);
  ctx.lineTo(w * 0.585, pulseY - 14);
  ctx.lineTo(w * 0.605, pulseY + 12);
  ctx.lineTo(w * 0.625, pulseY - 46);
  ctx.lineTo(w * 0.645, pulseY + 28);
  ctx.lineTo(w * 0.665, pulseY - 18);
  ctx.lineTo(w * 0.69, pulseY);
  ctx.lineTo(w - 48, pulseY);
  ctx.stroke();
  ctx.restore();

  // 4. Faint geometric corner honeycomb watermark at bottom right of paper
  ctx.save();
  ctx.strokeStyle = 'rgba(19, 111, 78, 0.09)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      drawHexagon(ctx, w - 180 + c * 46 + (r % 2 ? 23 : 0), h - 200 + r * 40, 22);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Renders the decorated Mon Cahier Cover Page with geometric medical motifs (2x A4 crispness).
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

  // Print-balanced crisp botanical paper background
  ctx.fillStyle = '#F7FAF7';
  ctx.fillRect(0, 0, w, h);

  // Rich Deep-Velvet-Forest-to-Emerald top cover header band
  const headerH = Math.round(h * 0.41);
  const grad = ctx.createLinearGradient(0, 0, w, headerH);
  grad.addColorStop(0, '#072013');
  grad.addColorStop(0.55, '#0E4A26');
  grad.addColorStop(1, '#15803D');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, headerH);

  // Subtle left book spine fold
  const spineGrad = ctx.createLinearGradient(0, 0, 26, 0);
  spineGrad.addColorStop(0, 'rgba(15, 8, 10, 0.24)');
  spineGrad.addColorStop(1, 'rgba(15, 8, 10, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 26, h);

  // Outer fine antique brass ornamental double border
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, w - 96, h - 96);

  // Geometric medical accents (hex lattice + medical emblem + ECG pulse line)
  drawMedicalGeometryMotifs(ctx, w, h, headerH);

  // Top brass track badge
  ctx.fillStyle = 'rgba(201, 154, 78, 0.16)';
  ctx.fillRect(88, 96, 340, 44);
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.6)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(88, 96, 340, 44);

  ctx.fillStyle = '#E6BC73';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('PROGRAMME IPS1 · UM6SS', 110, 126);

  // Main Editorial Title
  ctx.fillStyle = '#FAF5EC';
  ctx.font = '700 78px "Playfair Display", Georgia, serif';
  ctx.fillText('Mon Cahier', 88, 240);

  const subtitle = (params.coverTitle || '').trim() || 'Polycopié de Révision A4';
  ctx.fillStyle = '#F3E5D8';
  ctx.font = '600 30px "Plus Jakarta Sans", system-ui, sans-serif';
  const subLines = wrapCanvasText(ctx, subtitle, w - 320);
  ctx.fillText(subLines[0] || subtitle, 88, 298);

  // Brass divider accent inside obsidian-bordeaux header
  ctx.fillStyle = '#C99A4E';
  ctx.fillRect(88, 332, 150, 5);

  ctx.fillStyle = '#F5EAE0';
  ctx.font = '500 22px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    `${params.selectedModulesCount} module(s) · ${params.selectedLessonsCount} cours · ${params.totalPages} pages`,
    88,
    384
  );

  // Middle crisp paper card listing included modules
  const cardY = h * 0.46;
  const cardH = h * 0.38;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(88, cardY, w - 176, cardH);
  ctx.strokeStyle = 'rgba(19, 111, 78, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(88, cardY, w - 176, cardH);

  ctx.fillStyle = '#111C17';
  ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Modules inclus dans ce recueil', 124, cardY + 56);

  ctx.fillStyle = '#C99A4E';
  ctx.fillRect(124, cardY + 74, 84, 3);

  let y = cardY + 124;
  ctx.font = '600 23px "DM Sans", system-ui, sans-serif';
  for (let i = 0; i < Math.min(9, params.moduleTitles.length); i++) {
    const modTitle = params.moduleTitles[i];
    ctx.fillStyle = '#136F4E';
    ctx.font = '700 19px "IBM Plex Mono", monospace';
    ctx.fillText(String(i + 1).padStart(2, '0'), 124, y);

    ctx.fillStyle = '#111C17';
    ctx.font = '600 22px "DM Sans", system-ui, sans-serif';
    const lines = wrapCanvasText(ctx, modTitle, w - 310);
    ctx.fillText(lines[0] || modTitle, 166, y);
    y += 46;
    if (y > cardY + cardH - 36) break;
  }

  if (params.moduleTitles.length > 9) {
    ctx.fillStyle = '#4E6157';
    ctx.font = 'italic 20px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`+ ${params.moduleTitles.length - 9} autre(s) module(s)`, 166, y);
  }

  // Footer print seal (compact numeric date)
  const dateStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
  ctx.fillStyle = '#4E6157';
  ctx.font = '500 20px "DM Sans", system-ui, sans-serif';
  ctx.fillText(`Édition A4 · ${dateStr}`, 88, h - 92);

  ctx.fillStyle = '#136F4E';
  ctx.font = '700 20px "Noto Sans Arabic", "DM Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('بالتوفيق والنجاح · Mon Cahier', w - 88, h - 92);
  ctx.textAlign = 'left';

  return canvasToPngBytes(canvas);
}

/**
 * Renders a full A4 decorated Module Divider Page ("comme dans un cahier/classeur"):
 * - Large decorated module name
 * - Ordered numbered list of lessons in that module underneath with page numbers.
 */
async function renderModuleDividerCanvasBytes(group: ModuleTocGroup): Promise<Uint8Array> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Botanical ivory section divider sheet
  ctx.fillStyle = '#F7FAF7';
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative left margin tab stripe (classic notebook divider look)
  ctx.fillStyle = '#136F4E';
  ctx.fillRect(0, 0, 26, h);

  // Clean outer double frame
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(52, 48, w - 100, h - 96);

  // Subtle geometric hexagons top-right
  ctx.save();
  ctx.strokeStyle = 'rgba(19, 111, 78, 0.14)';
  ctx.lineWidth = 1.6;
  drawHexagon(ctx, w - 135, 130, 42);
  ctx.stroke();
  drawHexagon(ctx, w - 185, 178, 28);
  ctx.stroke();
  ctx.restore();

  // Giant muted background chapter number accent in top-right (tasteful editorial style)
  const modNumStr = String(group.moduleIndex).padStart(2, '0');
  ctx.fillStyle = 'rgba(19, 111, 78, 0.11)';
  ctx.font = '800 130px "Barlow Condensed", "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(modNumStr, w - 96, 200);
  ctx.textAlign = 'left';

  // Module eyebrow badge
  ctx.fillStyle = '#136F4E';
  ctx.font = '700 22px "IBM Plex Mono", monospace';
  const eyebrow = group.moduleCode
    ? `MODULE ${modNumStr} · ${group.moduleCode.toUpperCase()}`
    : `MODULE ${modNumStr}`;
  ctx.fillText(eyebrow, 96, 150);

  // Large decorated Module Title
  ctx.fillStyle = '#111C17';
  ctx.font = '700 56px "Playfair Display", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, group.moduleTitle, w - 210);
  let y = 236;
  for (const tl of titleLines.slice(0, 3)) {
    ctx.fillText(tl, 96, y);
    y += 68;
  }

  // Ornamental ECG pulse & brass rule directly under module title
  const ruleY = y + 12;
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(96, ruleY);
  ctx.lineTo(250, ruleY);
  ctx.lineTo(264, ruleY - 12);
  ctx.lineTo(276, ruleY + 14);
  ctx.lineTo(290, ruleY - 26);
  ctx.lineTo(304, ruleY + 10);
  ctx.lineTo(316, ruleY);
  ctx.lineTo(w - 96, ruleY);
  ctx.stroke();

  // Ordered Lessons Card directly underneath the module title
  const listStartY = ruleY + 62;
  ctx.fillStyle = '#4E6157';
  ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    `COURS DU MODULE (${group.lessons.length})`,
    96,
    listStartY
  );

  let rowY = listStartY + 48;
  const maxLessonsOnDivider = 18;
  const displayedLessons = group.lessons.slice(0, maxLessonsOnDivider);

  for (let i = 0; i < displayedLessons.length; i++) {
    const item = displayedLessons[i];
    const num = String(i + 1).padStart(2, '0');
    const cleanTitle =
      item.lessonTitle.length > 56 ? `${item.lessonTitle.slice(0, 54)}…` : item.lessonTitle;

    // Number pill
    ctx.fillStyle = '#E5F4EE';
    ctx.fillRect(96, rowY - 24, 40, 32);
    ctx.fillStyle = '#136F4E';
    ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.fillText(num, 105, rowY - 2);

    // Lesson title
    ctx.fillStyle = '#111C17';
    ctx.font = '600 22px "DM Sans", "Noto Sans Arabic", sans-serif';
    ctx.fillText(cleanTitle, 152, rowY);

    // Page number right-aligned
    ctx.fillStyle = '#136F4E';
    ctx.font = '700 20px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`p. ${String(item.startPage).padStart(2, '0')}`, w - 96, rowY);
    ctx.textAlign = 'left';

    // Hairline divider
    ctx.strokeStyle = 'rgba(180, 200, 188, 0.52)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(96, rowY + 14);
    ctx.lineTo(w - 96, rowY + 14);
    ctx.stroke();

    rowY += 46;
    if (rowY > h - 120) break;
  }

  if (group.lessons.length > displayedLessons.length) {
    ctx.fillStyle = '#4E6157';
    ctx.font = 'italic 19px "DM Sans", sans-serif';
    ctx.fillText(
      `+ ${group.lessons.length - displayedLessons.length} autre(s) cours (voir le sommaire)`,
      96,
      rowY + 6
    );
  }

  // Subtle bottom seal
  ctx.fillStyle = '#4E6157';
  ctx.font = '500 18px "DM Sans", sans-serif';
  ctx.fillText(`Mon Cahier · Intercalaire de module`, 96, h - 68);

  return canvasToPngBytes(canvas);
}

type FlatTocRow =
  | { kind: 'module'; moduleIndex: number; title: string; page: number }
  | { kind: 'lesson'; title: string; page: number };

const TOC_ROWS_PER_PAGE = 22;

/**
 * Renders numbered Table of Contents (Sommaire / الفهرس) pages cleanly in 2x A4 crispness.
 */
async function renderTocCanvasesBytes(groups: ModuleTocGroup[]): Promise<Uint8Array[]> {
  const flatRows: FlatTocRow[] = [];
  for (const g of groups) {
    flatRows.push({
      kind: 'module',
      moduleIndex: g.moduleIndex,
      title: g.moduleTitle,
      page: g.dividerPage,
    });
    for (const l of g.lessons) {
      flatRows.push({
        kind: 'lesson',
        title: l.lessonTitle,
        page: l.startPage,
      });
    }
  }

  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const chunks: FlatTocRow[][] = [];
  for (let i = 0; i < Math.max(1, flatRows.length); i += TOC_ROWS_PER_PAGE) {
    chunks.push(flatRows.slice(i, i + TOC_ROWS_PER_PAGE));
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

    // Top emerald accent bar & fine border frame
    ctx.fillStyle = '#0F543B';
    ctx.fillRect(0, 0, w, 16);
    ctx.strokeStyle = 'rgba(201, 154, 78, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    // Header: Sommaire / الفهرس
    ctx.fillStyle = '#111C17';
    ctx.font = '700 44px "Playfair Display", Georgia, serif';
    ctx.fillText('Sommaire · ', 84, 118);
    const leftW = ctx.measureText('Sommaire · ').width;
    ctx.fillStyle = '#136F4E';
    ctx.font = '700 40px "Noto Sans Arabic", sans-serif';
    ctx.fillText('الفهرس', 84 + leftW, 118);

    ctx.fillStyle = '#4E6157';
    ctx.font = '500 20px "DM Sans", sans-serif';
    ctx.fillText(
      chunks.length > 1 ? `Table des matières (${pageIdx + 1}/${chunks.length})` : 'Table des matières du recueil',
      84,
      154
    );

    ctx.fillStyle = '#C99A4E';
    ctx.fillRect(84, 174, w - 168, 3);

    let y = 230;
    for (const row of slice) {
      if (row.kind === 'module') {
        ctx.fillStyle = '#E5F4EE';
        ctx.fillRect(84, y - 26, w - 168, 38);

        ctx.fillStyle = '#136F4E';
        ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
        const modLabel = `${String(row.moduleIndex).padStart(2, '0')} · ${row.title.toUpperCase()}`;
        ctx.fillText(modLabel.slice(0, 56), 98, y);

        ctx.font = '700 19px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`p. ${String(row.page).padStart(2, '0')}`, w - 98, y);
        ctx.textAlign = 'left';

        y += 46;
      } else {
        const titleText = row.title.length > 62 ? `${row.title.slice(0, 60)}…` : row.title;
        const pageStr = `p. ${String(row.page).padStart(2, '0')}`;

        ctx.fillStyle = '#111C17';
        ctx.font = '500 20px "DM Sans", "Noto Sans Arabic", sans-serif';
        ctx.fillText(titleText, 108, y);

        ctx.fillStyle = '#4E6157';
        ctx.font = '700 19px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(pageStr, w - 98, y);
        ctx.textAlign = 'left';

        ctx.strokeStyle = 'rgba(180, 200, 188, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(108, y + 12);
        ctx.lineTo(w - 98, y + 12);
        ctx.stroke();

        y += 42;
      }
    }

    // Bottom footer
    ctx.fillStyle = '#4E6157';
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

    ctx.fillStyle = '#0F543B';
    ctx.fillRect(0, 0, w, 12);

    let y = 84;
    if (isFirst) {
      ctx.fillStyle = '#136F4E';
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(moduleTitle.toUpperCase().slice(0, 62), marginX, y);
      y += 42;

      ctx.fillStyle = '#111C17';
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
      ctx.fillStyle = '#4E6157';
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
      cur.ctx.fillStyle = '#111C17';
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
      const targetWidth = ecoBw ? 1050 : 1190;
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

/**
 * Generates a complete printable A4 PDF combining:
 * 1) Decorated Geometric Medical Cover Page
 * 2) Clear Decorated Sommaire (الفهرس)
 * 3) Dedicated Module Divider Pages (big decorated module title + ordered lessons list)
 * 4) All selected lessons with synchronized A4 page numbering
 */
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

  // Group ordered lessons by module
  const groupedModules: {
    moduleId: string;
    moduleCode: string;
    moduleTitle: string;
    lessons: Lesson[];
  }[] = [];

  for (const lesson of orderedLessons) {
    const mod = modMap.get(lesson.moduleId);
    const modId = mod?.id || lesson.moduleId || '__other__';
    const modTitle = mod?.title || lesson.moduleTitle || 'Module IPS1';
    const modCode = mod?.code || '';
    const lastGrp = groupedModules[groupedModules.length - 1];
    if (lastGrp && lastGrp.moduleId === modId) {
      lastGrp.lessons.push(lesson);
    } else {
      groupedModules.push({
        moduleId: modId,
        moduleCode: modCode,
        moduleTitle: modTitle,
        lessons: [lesson],
      });
    }
  }

  const bodyDoc = await PDFDocument.create();
  const helvetica = await bodyDoc.embedFont(StandardFonts.Helvetica);

  interface PendingModuleBlock {
    moduleCode: string;
    moduleTitle: string;
    dividerOffsetInBody: number;
    lessons: { lessonTitle: string; startOffsetInBody: number; pageCount: number }[];
  }

  const pendingModuleBlocks: PendingModuleBlock[] = [];
  const skippedLessons: string[] = [];
  const skipDetails: PolycopSkipDetail[] = [];

  let processedLessons = 0;

  for (const grp of groupedModules) {
    throwIfAborted(signal);
    // Reserve dedicated A4 divider page slot before this module's lessons
    const dividerOffsetInBody = bodyDoc.getPageCount();
    bodyDoc.addPage([A4_WIDTH, A4_HEIGHT]);

    const addedModuleLessons: {
      lessonTitle: string;
      startOffsetInBody: number;
      pageCount: number;
    }[] = [];

    for (const lesson of grp.lessons) {
      throwIfAborted(signal);
      processedLessons += 1;

      onProgress?.({
        stage: 'loading',
        done: processedLessons,
        total: orderedLessons.length,
        currentTitle: lesson.title,
      });

      const startOffsetInBody = bodyDoc.getPageCount();
      let addedHere = 0;
      let pdfAttemptReason = '';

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

      if (addedHere === 0 && lesson.summaryText && lesson.summaryText.trim().length > 0) {
        const pngPages = await renderSummaryLessonCanvases(
          lesson.title,
          grp.moduleTitle,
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
        addedModuleLessons.push({
          lessonTitle: lesson.title,
          startOffsetInBody,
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

    if (addedModuleLessons.length > 0) {
      pendingModuleBlocks.push({
        moduleCode: grp.moduleCode,
        moduleTitle: grp.moduleTitle,
        dividerOffsetInBody,
        lessons: addedModuleLessons,
      });
    } else {
      // Remove unused blank divider page if zero lessons succeeded in this module
      bodyDoc.removePage(dividerOffsetInBody);
    }
  }

  throwIfAborted(signal);
  onProgress?.({ stage: 'toc', done: orderedLessons.length, total: orderedLessons.length });

  // Exact TOC row count (1 row per module divider + 1 row per included lesson)
  const totalTocRows = pendingModuleBlocks.reduce(
    (sum, m) => sum + 1 + m.lessons.length,
    0
  );
  const tocPageCount = Math.max(1, Math.ceil(totalTocRows / TOC_ROWS_PER_PAGE));
  const frontMatterPages = 1 + tocPageCount; // Cover (1) + Sommaire (tocPageCount)

  const moduleTocGroups: ModuleTocGroup[] = pendingModuleBlocks.map((block, idx) => ({
    moduleIndex: idx + 1,
    moduleCode: block.moduleCode,
    moduleTitle: block.moduleTitle,
    dividerPage: frontMatterPages + block.dividerOffsetInBody + 1,
    lessons: block.lessons.map((l) => ({
      lessonTitle: l.lessonTitle,
      startPage: frontMatterPages + l.startOffsetInBody + 1,
      pageCount: l.pageCount,
    })),
  }));

  const totalIncludedLessons = moduleTocGroups.reduce((s, g) => s + g.lessons.length, 0);
  const totalPages = frontMatterPages + bodyDoc.getPageCount();
  const uniqueModTitles = moduleTocGroups.map((g) => g.moduleTitle);

  throwIfAborted(signal);
  onProgress?.({ stage: 'cover', done: orderedLessons.length, total: orderedLessons.length });

  // Render Module Divider Pages into their reserved slots inside bodyDoc
  for (let i = 0; i < pendingModuleBlocks.length; i++) {
    throwIfAborted(signal);
    const dividerPng = await renderModuleDividerCanvasBytes(moduleTocGroups[i]);
    const dividerImg = await bodyDoc.embedPng(dividerPng);
    const dividerPage = bodyDoc.getPage(pendingModuleBlocks[i].dividerOffsetInBody);
    dividerPage.drawImage(dividerImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  const [coverPng, tocPngList] = await Promise.all([
    renderCoverCanvasBytes({
      selectedModulesCount: uniqueModTitles.length || 1,
      selectedLessonsCount: totalIncludedLessons,
      moduleTitles: uniqueModTitles.length > 0 ? uniqueModTitles : ['Aucun cours PDF/Résumé'],
      totalPages,
      coverTitle,
    }),
    renderTocCanvasesBytes(moduleTocGroups),
  ]);

  throwIfAborted(signal);
  onProgress?.({ stage: 'finalizing', done: orderedLessons.length, total: orderedLessons.length });

  const finalDoc = await PDFDocument.create();
  finalDoc.setTitle('Mon Cahier — Polycopié A4 IPS1');
  finalDoc.setCreator('Mon Cahier (IPS1 — UM6SS)');

  // 1) Insert Geometric Medical Cover Page
  const coverImg = await finalDoc.embedPng(coverPng);
  const coverPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  coverPage.drawImage(coverImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });

  // 2) Insert Clear Decorated Sommaire / الفهرس pages
  for (const tocPng of tocPngList) {
    const tocImg = await finalDoc.embedPng(tocPng);
    const tocPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    tocPage.drawImage(tocImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  // 3) Copy module divider + lesson pages & stamp subtle footer page numbering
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
        color: rgb(0.96, 0.98, 0.96),
        opacity: 0.88,
      });
      page.drawText(label, {
        x: width - 70,
        y: 16,
        size: 8.5,
        font: finalFont || helvetica,
        color: rgb(0.07, 0.35, 0.25),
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
    fileName: `MonCahier_${baseTag}_${totalIncludedLessons}cours_${finalPageCount}p${ecoBw ? '_EcoNB' : ''}.pdf`,
    totalPages: finalPageCount,
    includedLessons: totalIncludedLessons,
    skippedLessons,
    skipDetails,
  };
}
