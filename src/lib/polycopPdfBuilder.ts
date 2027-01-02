import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from './firestoreData';
import { loadLessonPdfBytes } from './pdfChunks';
import { buildSmartLessonDisplayMap, sortLessonsIntelligently } from './moduleMeta';
import { getModulePrintColors } from '../components/ModuleArtwork';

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
  accentColor: string;
  softColor: string;
  dividerPage: number;
  lessons: LessonTocItem[];
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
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
  }
  return lines;
}

function safeCanvasColor(color: string | undefined, fallback: string): string {
  if (!color || color.includes('var(')) return fallback;
  return color;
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
 * Draws Moroccan-inspired 8-point geometric star/rosette ornament for luxury editorial borders.
 */
function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.translate(cx, cy);
  for (let r = 0; r < 2; r++) {
    ctx.save();
    ctx.rotate((Math.PI / 4) * r);
    ctx.strokeRect(-size * 0.55, -size * 0.55, size * 1.1, size * 1.1);
    ctx.restore();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws ornate calligraphy emblem ("f" inside Fermli seal) + molecular grid + gold ECG pulse.
 */
function drawFermliCoverOrnaments(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  headerHeight: number,
  accentColors: string[]
) {
  // Subtle geometric hexagon lattice inside upper-right of header
  ctx.save();
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.17)';
  ctx.lineWidth = 1.5;
  const hexR = 36;
  const dx = hexR * Math.sqrt(3);
  const dy = hexR * 1.5;
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = w - 330 + col * dx + (row % 2 ? dx / 2 : 0);
      const cy = 62 + row * dy;
      if (cy < headerHeight - 36 && cx < w - 58) {
        drawHexagon(ctx, cx, cy, hexR * 0.86);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Ornate Fermli Botanical-Medical Crest Seal in upper right
  ctx.save();
  const embX = w - 160;
  const embY = 178;
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(embX, embY, 60, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(250, 245, 236, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(embX, embY, 47, 0, Math.PI * 2);
  ctx.stroke();

  // Compass ticks at 4 cardinal points of the crest
  for (let a = 0; a < 4; a++) {
    const ang = (Math.PI / 2) * a;
    ctx.beginPath();
    ctx.moveTo(embX + Math.cos(ang) * 51, embY + Math.sin(ang) * 51);
    ctx.lineTo(embX + Math.cos(ang) * 65, embY + Math.sin(ang) * 65);
    ctx.strokeStyle = '#E6BC73';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Calligraphic "f" in the crest center
  ctx.fillStyle = '#F7E7C6';
  ctx.font = 'italic 700 66px "Playfair Display", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('f', embX, embY + 3);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();

  // Multi-tone color ribbon inspired by the included lessons/modules along header divider
  const ribbonColors = accentColors.length > 0 ? accentColors.slice(0, 5) : ['#15803D', '#7C3AED', '#DC2626', '#0F766E', '#B45309'];
  const segW = (w - 96) / ribbonColors.length;
  ribbonColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(48 + i * segW, headerHeight - 8, segW + 1, 8);
  });

  // Clean gold ECG pulse waveform gliding over the header boundary
  ctx.save();
  const pulseY = headerHeight - 8;
  ctx.strokeStyle = '#E6BC73';
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(48, pulseY);
  ctx.lineTo(w * 0.56, pulseY);
  ctx.lineTo(w * 0.585, pulseY - 14);
  ctx.lineTo(w * 0.605, pulseY + 12);
  ctx.lineTo(w * 0.625, pulseY - 48);
  ctx.lineTo(w * 0.645, pulseY + 26);
  ctx.lineTo(w * 0.665, pulseY - 16);
  ctx.lineTo(w * 0.69, pulseY);
  ctx.lineTo(w - 48, pulseY);
  ctx.stroke();
  ctx.restore();

  // 4-corner delicate geometric corner stars around the full A4 frame
  drawCornerOrnament(ctx, 56, 56, 18, 'rgba(230, 188, 115, 0.72)');
  drawCornerOrnament(ctx, w - 56, 56, 18, 'rgba(230, 188, 115, 0.72)');
  drawCornerOrnament(ctx, 56, h - 56, 18, 'rgba(180, 134, 62, 0.72)');
  drawCornerOrnament(ctx, w - 56, h - 56, 18, 'rgba(180, 134, 62, 0.72)');

  // Faint geometric corner lattice at bottom-right of cover paper
  ctx.save();
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.09)';
  ctx.lineWidth = 1.4;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      drawHexagon(ctx, w - 185 + c * 46 + (r % 2 ? 23 : 0), h - 220 + r * 40, 21);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Page 1: Rich, full-color Fermli-inspired Cover Page with engraved lettering,
 * lesson-derived module color palette, creator signature, app name & date.
 */
async function renderCoverCanvasBytes(params: {
  selectedModulesCount: number;
  selectedLessonsCount: number;
  moduleInfos: Array<{ title: string; accent: string; soft: string; lessonCount: number }>;
  totalPages: number;
  coverTitle?: string;
  creatorName?: string;
  trackLabel?: string;
}): Promise<Uint8Array> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Botanical warm cream background
  ctx.fillStyle = '#F7FAF7';
  ctx.fillRect(0, 0, w, h);

  // Deep velvety Fermli pine-emerald header band
  const headerH = Math.round(h * 0.415);
  const grad = ctx.createLinearGradient(0, 0, w, headerH);
  grad.addColorStop(0, '#061D11');
  grad.addColorStop(0.54, '#0D4323');
  grad.addColorStop(1, '#15803D');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, headerH);

  // Subtle left book spine shading
  const spineGrad = ctx.createLinearGradient(0, 0, 28, 0);
  spineGrad.addColorStop(0, 'rgba(5, 18, 11, 0.3)');
  spineGrad.addColorStop(1, 'rgba(5, 18, 11, 0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 28, h);

  // Ornamental gold double frame
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.46)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(50, 50, w - 100, h - 100);

  drawFermliCoverOrnaments(
    ctx,
    w,
    h,
    headerH,
    params.moduleInfos.map((m) => m.accent)
  );

  // Top App + Track eyebrow
  const trackText = (params.trackLabel || 'Sciences Infirmières · UM6SS').toUpperCase();
  ctx.fillStyle = 'rgba(230, 188, 115, 0.16)';
  ctx.fillRect(88, 92, 410, 42);
  ctx.strokeStyle = 'rgba(230, 188, 115, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(88, 92, 410, 42);

  ctx.fillStyle = '#F2D08B';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`FERMLI · ${trackText.slice(0, 32)}`, 108, 120);

  // Sculpted / Engraved Main Title ("اسم منقوش")
  const rawMainTitle = (params.coverTitle || '').trim() || 'Fermli';
  const isCustomTitle = Boolean((params.coverTitle || '').trim());

  ctx.font = isCustomTitle
    ? '700 62px "Playfair Display", Georgia, serif'
    : '700 88px "Playfair Display", Georgia, serif';

  const titleLines = wrapCanvasText(ctx, rawMainTitle, w - 340).slice(0, 2);
  let titleY = isCustomTitle ? 228 : 244;

  for (const tl of titleLines) {
    // Deep recessed engraving shadow
    ctx.fillStyle = 'rgba(3, 18, 9, 0.58)';
    ctx.fillText(tl, 91, titleY + 4);
    // Warm gold subtle bevel highlight
    ctx.fillStyle = 'rgba(242, 208, 139, 0.55)';
    ctx.fillText(tl, 87, titleY - 1.5);
    // Luminous ivory crisp face
    ctx.fillStyle = '#FAF5EC';
    ctx.fillText(tl, 88, titleY);
    titleY += isCustomTitle ? 72 : 84;
  }

  // Refined subtitle underneath engraved title
  const subLabel = isCustomTitle
    ? 'Polycopié d’étude en couleurs · Édition Fermli'
    : 'Polycopié de Révision & Synthèse A4';
  ctx.fillStyle = '#C7F2D7';
  ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subLabel, 88, titleY + 8);

  // Gold filigree rule
  ctx.fillStyle = '#E6BC73';
  ctx.fillRect(88, titleY + 28, 160, 4);

  // Stats line in cream mint
  ctx.fillStyle = '#EAFBF0';
  ctx.font = '600 21px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    `${params.selectedModulesCount} module${params.selectedModulesCount > 1 ? 's' : ''} · ${params.selectedLessonsCount} cours · ${params.totalPages} pages`,
    88,
    titleY + 74
  );

  // Center crisp paper card showcasing the modules with their real identity colors
  const cardY = h * 0.455;
  const cardH = h * 0.39;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(88, cardY, w - 176, cardH);
  ctx.strokeStyle = 'rgba(21, 128, 61, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(88, cardY, w - 176, cardH);

  // Subtle module color swatches in top-right of card
  const swatches = params.moduleInfos.slice(0, 6);
  swatches.forEach((m, idx) => {
    ctx.fillStyle = m.accent;
    ctx.beginPath();
    ctx.arc(w - 134 - idx * 24, cardY + 46, 7, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#0B1F14';
  ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Programme inclus dans ce recueil', 124, cardY + 54);

  ctx.fillStyle = '#C99A4E';
  ctx.fillRect(124, cardY + 74, 96, 3.5);

  let y = cardY + 124;
  for (let i = 0; i < Math.min(8, params.moduleInfos.length); i++) {
    const mod = params.moduleInfos[i];
    // Module color pill marker
    ctx.fillStyle = mod.soft;
    ctx.fillRect(124, y - 24, 42, 32);
    ctx.fillStyle = mod.accent;
    ctx.fillRect(124, y - 24, 5, 32);

    ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.fillText(String(i + 1).padStart(2, '0'), 136, y - 2);

    ctx.fillStyle = '#0B1F14';
    ctx.font = '600 22px "DM Sans", system-ui, sans-serif';
    const lines = wrapCanvasText(ctx, mod.title, w - 350);
    ctx.fillText(lines[0] || mod.title, 182, y);

    ctx.fillStyle = mod.accent;
    ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${mod.lessonCount} cours`, w - 124, y);
    ctx.textAlign = 'left';

    y += 50;
    if (y > cardY + cardH - 36) break;
  }

  if (params.moduleInfos.length > 8) {
    ctx.fillStyle = '#4E6157';
    ctx.font = 'italic 19px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`+ ${params.moduleInfos.length - 8} autre(s) module(s)`, 182, y);
  }

  // Bottom corner: Creator name on bottom-left + Fermli & Date on bottom-right
  const dateStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const creator = (params.creatorName || '').trim() || 'Étudiant Fermli';

  ctx.fillStyle = '#456051';
  ctx.font = '600 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Préparé par', 88, h - 114);

  ctx.fillStyle = '#0D4323';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(creator.slice(0, 36), 88, h - 84);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#15803D';
  ctx.font = '700 23px "Playfair Display", Georgia, serif';
  ctx.fillText('Fermli', w - 88, h - 112);

  ctx.fillStyle = '#456051';
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillText(dateStr, w - 88, h - 84);
  ctx.textAlign = 'left';

  return canvasToPngBytes(canvas);
}

/**
 * Optional Page 2: Golden-framed personal dedication / motto page.
 */
async function renderQuotePageCanvasBytes(params: {
  quoteText?: string;
  creatorName?: string;
}): Promise<Uint8Array> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm parchment botanical white
  ctx.fillStyle = '#FAFBF8';
  ctx.fillRect(0, 0, w, h);

  // Fine outer emerald-gold border
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, w - 84, h - 84);

  // Centered ornate Golden Frame ("إطار ذهبي")
  const frameX = 110;
  const frameY = Math.round(h * 0.24);
  const frameW = w - 220;
  const frameH = Math.round(h * 0.5);

  // Soft warm ivory tint inside frame
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(frameX, frameY, frameW, frameH);

  // Double gold frame lines
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 4;
  ctx.strokeRect(frameX, frameY, frameW, frameH);

  ctx.strokeStyle = 'rgba(201, 154, 78, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(frameX + 16, frameY + 16, frameW - 32, frameH - 32);

  // 4 Golden corner rosettes
  drawCornerOrnament(ctx, frameX + 16, frameY + 16, 20, '#C99A4E');
  drawCornerOrnament(ctx, frameX + frameW - 16, frameY + 16, 20, '#C99A4E');
  drawCornerOrnament(ctx, frameX + 16, frameY + frameH - 16, 20, '#C99A4E');
  drawCornerOrnament(ctx, frameX + frameW - 16, frameY + frameH - 16, 20, '#C99A4E');

  // Top decorative emblem inside golden frame
  ctx.fillStyle = '#C99A4E';
  ctx.font = '700 64px "Playfair Display", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('« »', w / 2, frameY + 115);

  ctx.strokeStyle = 'rgba(201, 154, 78, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 70, frameY + 142);
  ctx.lineTo(w / 2 + 70, frameY + 142);
  ctx.stroke();

  const text =
    (params.quoteText || '').trim() ||
    'La rigueur d’aujourd’hui forge la maîtrise et l’humanité du soin de demain.';

  ctx.fillStyle = '#0F2A1C';
  ctx.font = 'italic 600 34px "Playfair Display", "Noto Sans Arabic", Georgia, serif';
  const lines = wrapCanvasText(ctx, text, frameW - 140).slice(0, 7);
  const lineH = 52;
  const blockH = lines.length * lineH;
  let ty = frameY + frameH / 2 - blockH / 2 + 34;

  for (const line of lines) {
    ctx.fillText(line, w / 2, ty);
    ty += lineH;
  }

  // Bottom golden flourish + author signature
  ctx.strokeStyle = 'rgba(201, 154, 78, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 60, frameY + frameH - 110);
  ctx.lineTo(w / 2 + 60, frameY + frameH - 110);
  ctx.stroke();

  const author = (params.creatorName || '').trim();
  if (author) {
    ctx.fillStyle = '#8F6A2B';
    ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`— ${author}`, w / 2, frameY + frameH - 68);
  }

  // Subtle Fermli watermark footer
  ctx.fillStyle = '#567060';
  ctx.font = '500 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Fermli · Cahier d’étude', w / 2, h - 66);
  ctx.textAlign = 'left';

  return canvasToPngBytes(canvas);
}

/**
 * Ornate Module Divider Cover Sheet matching each module's distinct color identity
 * with big sculpted module name & ordered lessons underneath.
 */
async function renderModuleDividerCanvasBytes(group: ModuleTocGroup): Promise<Uint8Array> {
  const scale = 2;
  const w = Math.round(A4_WIDTH * scale);
  const h = Math.round(A4_HEIGHT * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FAFBF8';
  ctx.fillRect(0, 0, w, h);

  // Colored left binder tab stripe in the module's identity color
  ctx.fillStyle = group.accentColor;
  ctx.fillRect(0, 0, 28, h);

  // Soft upper color wash tinted with module accent
  const washGrad = ctx.createLinearGradient(28, 0, w, 390);
  washGrad.addColorStop(0, safeCanvasColor(group.softColor, 'rgba(22, 101, 52, 0.12)'));
  washGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = washGrad;
  ctx.fillRect(28, 0, w - 28, 390);

  // Ornate double frame with gold corner details
  ctx.strokeStyle = group.accentColor;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(52, 48, w - 100, h - 96);
  drawCornerOrnament(ctx, w - 68, 64, 16, '#C99A4E');
  drawCornerOrnament(ctx, w - 68, h - 64, 16, '#C99A4E');

  // Subtle geometric hexagons top-right in module color
  ctx.save();
  ctx.strokeStyle = group.accentColor;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 1.8;
  drawHexagon(ctx, w - 140, 140, 44);
  ctx.stroke();
  drawHexagon(ctx, w - 196, 190, 28);
  ctx.stroke();
  ctx.restore();

  // Giant sculptural module index number
  const modNumStr = String(group.moduleIndex).padStart(2, '0');
  ctx.save();
  ctx.fillStyle = group.accentColor;
  ctx.globalAlpha = 0.12;
  ctx.font = '800 136px "Barlow Condensed", "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(modNumStr, w - 96, 206);
  ctx.restore();

  // Module eyebrow badge
  ctx.fillStyle = group.accentColor;
  ctx.font = '700 22px "IBM Plex Mono", monospace';
  const eyebrow = group.moduleCode
    ? `CHAPITRE ${modNumStr} · ${group.moduleCode.toUpperCase()}`
    : `MODULE ${modNumStr}`;
  ctx.fillText(eyebrow, 96, 148);

  // Big Sculpted Ornate Module Title
  ctx.font = '700 58px "Playfair Display", Georgia, serif';
  const titleLines = wrapCanvasText(ctx, group.moduleTitle, w - 210).slice(0, 3);
  let y = 232;
  for (const tl of titleLines) {
    ctx.fillStyle = 'rgba(11, 31, 20, 0.08)';
    ctx.fillText(tl, 99, y + 3);
    ctx.fillStyle = '#0B1F14';
    ctx.fillText(tl, 96, y);
    y += 70;
  }

  // Ornamental gold & module-colored rule
  const ruleY = y + 12;
  ctx.strokeStyle = '#C99A4E';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(96, ruleY);
  ctx.lineTo(240, ruleY);
  ctx.lineTo(254, ruleY - 12);
  ctx.lineTo(266, ruleY + 14);
  ctx.lineTo(280, ruleY - 26);
  ctx.lineTo(294, ruleY + 10);
  ctx.lineTo(306, ruleY);
  ctx.lineTo(w - 96, ruleY);
  ctx.stroke();

  // Ordered Lessons Checklist directly underneath
  const listStartY = ruleY + 62;
  ctx.fillStyle = group.accentColor;
  ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`COURS ORDONNÉS (${group.lessons.length})`, 96, listStartY);

  let rowY = listStartY + 50;
  const maxLessonsOnDivider = 18;
  const displayedLessons = group.lessons.slice(0, maxLessonsOnDivider);

  for (let i = 0; i < displayedLessons.length; i++) {
    const item = displayedLessons[i];
    const num = String(i + 1).padStart(2, '0');
    const cleanTitle =
      item.lessonTitle.length > 56 ? `${item.lessonTitle.slice(0, 54)}…` : item.lessonTitle;

    ctx.fillStyle = group.softColor;
    ctx.fillRect(96, rowY - 24, 42, 32);
    ctx.fillStyle = group.accentColor;
    ctx.font = '700 18px "IBM Plex Mono", monospace';
    ctx.fillText(num, 106, rowY - 2);

    ctx.fillStyle = '#0B1F14';
    ctx.font = '600 22px "DM Sans", "Noto Sans Arabic", sans-serif';
    ctx.fillText(cleanTitle, 154, rowY);

    ctx.fillStyle = group.accentColor;
    ctx.font = '700 20px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`p. ${String(item.startPage).padStart(2, '0')}`, w - 96, rowY);
    ctx.textAlign = 'left';

    ctx.strokeStyle = 'rgba(180, 200, 188, 0.5)';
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

  ctx.fillStyle = '#4E6157';
  ctx.font = '500 18px "DM Sans", sans-serif';
  ctx.fillText('Fermli · Séparateur de module', 96, h - 68);

  return canvasToPngBytes(canvas);
}

type FlatTocRow =
  | { kind: 'module'; moduleIndex: number; title: string; page: number; accent: string; soft: string }
  | { kind: 'lesson'; title: string; page: number };

const TOC_ROWS_PER_PAGE = 22;

/**
 * Renders numbered Table of Contents (Sommaire / الفهرس) pages in full color.
 */
async function renderTocCanvasesBytes(groups: ModuleTocGroup[]): Promise<Uint8Array[]> {
  const flatRows: FlatTocRow[] = [];
  for (const g of groups) {
    flatRows.push({
      kind: 'module',
      moduleIndex: g.moduleIndex,
      title: g.moduleTitle,
      page: g.dividerPage,
      accent: g.accentColor,
      soft: g.softColor,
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

    ctx.fillStyle = '#0D4323';
    ctx.fillRect(0, 0, w, 16);
    ctx.strokeStyle = 'rgba(201, 154, 78, 0.5)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    ctx.fillStyle = '#0B1F14';
    ctx.font = '700 44px "Playfair Display", Georgia, serif';
    ctx.fillText('Sommaire · ', 84, 118);
    const leftW = ctx.measureText('Sommaire · ').width;
    ctx.fillStyle = '#15803D';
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
        ctx.fillStyle = row.soft;
        ctx.fillRect(84, y - 26, w - 168, 38);
        ctx.fillStyle = row.accent;
        ctx.fillRect(84, y - 26, 6, 38);

        ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
        const modLabel = `${String(row.moduleIndex).padStart(2, '0')} · ${row.title.toUpperCase()}`;
        ctx.fillText(modLabel.slice(0, 56), 102, y);

        ctx.font = '700 19px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`p. ${String(row.page).padStart(2, '0')}`, w - 98, y);
        ctx.textAlign = 'left';

        y += 46;
      } else {
        const titleText = row.title.length > 62 ? `${row.title.slice(0, 60)}…` : row.title;
        const pageStr = `p. ${String(row.page).padStart(2, '0')}`;

        ctx.fillStyle = '#0B1F14';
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

    ctx.fillStyle = '#4E6157';
    ctx.font = '500 18px "DM Sans", sans-serif';
    ctx.fillText('Fermli · Polycopié A4 en couleurs', 84, h - 56);

    results.push(await canvasToPngBytes(canvas));
  }
  return results;
}

/**
 * Renders a Markdown/Text summary lesson onto crisp full-color A4 pages.
 */
async function renderSummaryLessonCanvases(
  lessonTitle: string,
  moduleTitle: string,
  summaryText: string,
  accentColor = '#15803D'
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

    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, w, 12);

    let y = 84;
    if (isFirst) {
      ctx.fillStyle = accentColor;
      ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(moduleTitle.toUpperCase().slice(0, 62), marginX, y);
      y += 42;

      ctx.fillStyle = '#0B1F14';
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
      cur.ctx.fillStyle = '#0B1F14';
      cur.ctx.fillText(wl, marginX, cur.y);
      cur.y += 32;
    }
  }

  return Promise.all(pages.map(canvasToPngBytes));
}

async function appendPdfViaPdfJsRaster(
  pdfBytes: Uint8Array,
  bodyDoc: PDFDocument,
  signal?: AbortSignal
): Promise<number> {
  const task = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const srcPdf = await task.promise;
  let added = 0;
  try {
    for (let p = 1; p <= srcPdf.numPages; p++) {
      throwIfAborted(signal);
      const page = await srcPdf.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const targetWidth = 1190;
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

      const jpgBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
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
 * Generates a full-color printable A4 Fermli booklet combining:
 * 1) Ornate Fermli Cover Page with engraved lettering, lesson colors & creator signature
 * 2) Optional Page 2 Golden-Framed personal quote/dedication page
 * 3) Clear Color Sommaire (الفهرس)
 * 4) Ornate Color Module Divider Sheets (large module name + ordered lessons)
 * 5) Ordered lessons in full color with synchronized A4 page numbering
 */
export async function buildPrintablePolycopPdf(params: {
  selectedLessons: Lesson[];
  modules: CourseModule[];
  coverTitle?: string;
  includeQuotePage?: boolean;
  quoteText?: string;
  creatorName?: string;
  trackLabel?: string;
  applyLessonOrder?: (moduleId: string, moduleLessons: Lesson[]) => Lesson[];
  hasCustomLessonOrderForModule?: (moduleId: string) => boolean;
  onProgress?: (p: PolycopBuildProgress) => void;
  signal?: AbortSignal;
}): Promise<PolycopBuildResult> {
  const {
    selectedLessons,
    modules,
    coverTitle,
    includeQuotePage = true,
    quoteText,
    creatorName,
    trackLabel,
    applyLessonOrder,
    hasCustomLessonOrderForModule,
    onProgress,
    signal,
  } = params;
  throwIfAborted(signal);

  const selectedSet = new Set(selectedLessons.map((l) => l.id));
  const assigned = new Set<string>();

  // Group in the exact order of `modules`, ordering lessons inside each module cleanly
  const groupedModules: {
    moduleId: string;
    moduleCode: string;
    moduleTitle: string;
    accentColor: string;
    softColor: string;
    lessons: Lesson[];
    displayMap: Map<string, { displayTitle: string }>;
  }[] = [];

  for (const mod of modules) {
    const rawModLessons = selectedLessons.filter(
      (l) => selectedSet.has(l.id) && (l.moduleId === mod.id || lessonMatchesModule(l, mod)) && !assigned.has(l.id)
    );
    if (rawModLessons.length === 0) continue;
    rawModLessons.forEach((l) => assigned.add(l.id));

    const orderedModLessons =
      applyLessonOrder && hasCustomLessonOrderForModule?.(mod.id)
        ? applyLessonOrder(mod.id, rawModLessons)
        : sortLessonsIntelligently(rawModLessons, mod);

    const tone = getModulePrintColors(mod.artworkKey, mod.code, mod.title);
    const displayMap = buildSmartLessonDisplayMap(orderedModLessons, mod);

    groupedModules.push({
      moduleId: mod.id,
      moduleCode: mod.code || '',
      moduleTitle: mod.title || 'Module',
      accentColor: tone.accent,
      softColor: tone.soft,
      lessons: orderedModLessons,
      displayMap,
    });
  }

  const remaining = selectedLessons.filter((l) => !assigned.has(l.id));
  if (remaining.length > 0) {
    const tone = getModulePrintColors('other', 'AUTRES', 'Autres cours');
    const orderedRem = sortLessonsIntelligently(remaining);
    groupedModules.push({
      moduleId: '__other__',
      moduleCode: 'AUTRES',
      moduleTitle: 'Autres cours',
      accentColor: tone.accent,
      softColor: tone.soft,
      lessons: orderedRem,
      displayMap: buildSmartLessonDisplayMap(orderedRem),
    });
  }

  const totalToProcess = groupedModules.reduce((sum, g) => sum + g.lessons.length, 0);

  const bodyDoc = await PDFDocument.create();
  const helvetica = await bodyDoc.embedFont(StandardFonts.Helvetica);

  interface PendingModuleBlock {
    moduleCode: string;
    moduleTitle: string;
    accentColor: string;
    softColor: string;
    dividerOffsetInBody: number;
    lessons: { lessonTitle: string; startOffsetInBody: number; pageCount: number }[];
  }

  const pendingModuleBlocks: PendingModuleBlock[] = [];
  const skippedLessons: string[] = [];
  const skipDetails: PolycopSkipDetail[] = [];

  let processedLessons = 0;

  for (const grp of groupedModules) {
    throwIfAborted(signal);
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
      const smartTitle = grp.displayMap.get(lesson.id)?.displayTitle || lesson.title;

      onProgress?.({
        stage: 'loading',
        done: processedLessons,
        total: totalToProcess,
        currentTitle: smartTitle,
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
        throwIfAborted(signal);
        if (pdfRes.bytes && pdfRes.bytes.byteLength > 100) {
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
              addedHere = await appendPdfViaPdfJsRaster(pdfRes.bytes, bodyDoc, signal);
            } catch (rasterErr) {
              if (rasterErr instanceof PolycopCancelledError) throw rasterErr;
              pdfAttemptReason =
                rasterErr instanceof Error ? rasterErr.message : 'PDF protégé ou illisible';
            }
          }
        } else if (pdfRes.error) {
          pdfAttemptReason = pdfRes.error;
        }
      }

      if (addedHere === 0 && lesson.summaryText && lesson.summaryText.trim().length > 0) {
        const pngPages = await renderSummaryLessonCanvases(
          smartTitle,
          grp.moduleTitle,
          lesson.summaryText,
          grp.accentColor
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
          lessonTitle: smartTitle,
          startOffsetInBody,
          pageCount: addedHere,
        });
      } else {
        skippedLessons.push(smartTitle);
        skipDetails.push({
          title: smartTitle,
          reason: pdfAttemptReason || 'Aucun PDF ni résumé trouvé pour ce cours.',
        });
      }
    }

    if (addedModuleLessons.length > 0) {
      pendingModuleBlocks.push({
        moduleCode: grp.moduleCode,
        moduleTitle: grp.moduleTitle,
        accentColor: grp.accentColor,
        softColor: grp.softColor,
        dividerOffsetInBody,
        lessons: addedModuleLessons,
      });
    } else {
      bodyDoc.removePage(dividerOffsetInBody);
    }
  }

  throwIfAborted(signal);
  onProgress?.({ stage: 'toc', done: totalToProcess, total: totalToProcess });

  const totalTocRows = pendingModuleBlocks.reduce(
    (sum, m) => sum + 1 + m.lessons.length,
    0
  );
  const tocPageCount = Math.max(1, Math.ceil(totalTocRows / TOC_ROWS_PER_PAGE));
  const quotePageCount = includeQuotePage ? 1 : 0;
  const frontMatterPages = 1 + quotePageCount + tocPageCount; // Cover (1) + Optional Quote (0|1) + Sommaire

  const moduleTocGroups: ModuleTocGroup[] = pendingModuleBlocks.map((block, idx) => ({
    moduleIndex: idx + 1,
    moduleCode: block.moduleCode,
    moduleTitle: block.moduleTitle,
    accentColor: block.accentColor,
    softColor: block.softColor,
    dividerPage: frontMatterPages + block.dividerOffsetInBody + 1,
    lessons: block.lessons.map((l) => ({
      lessonTitle: l.lessonTitle,
      startPage: frontMatterPages + l.startOffsetInBody + 1,
      pageCount: l.pageCount,
    })),
  }));

  const totalIncludedLessons = moduleTocGroups.reduce((s, g) => s + g.lessons.length, 0);
  const totalPages = frontMatterPages + bodyDoc.getPageCount();
  const coverModInfos = moduleTocGroups.map((g) => ({
    title: g.moduleTitle,
    accent: g.accentColor,
    soft: g.softColor,
    lessonCount: g.lessons.length,
  }));

  throwIfAborted(signal);
  onProgress?.({ stage: 'cover', done: totalToProcess, total: totalToProcess });

  for (let i = 0; i < pendingModuleBlocks.length; i++) {
    throwIfAborted(signal);
    const dividerPng = await renderModuleDividerCanvasBytes(moduleTocGroups[i]);
    const dividerImg = await bodyDoc.embedPng(dividerPng);
    const dividerPage = bodyDoc.getPage(pendingModuleBlocks[i].dividerOffsetInBody);
    dividerPage.drawImage(dividerImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  const [coverPng, quotePng, tocPngList] = await Promise.all([
    renderCoverCanvasBytes({
      selectedModulesCount: coverModInfos.length || 1,
      selectedLessonsCount: totalIncludedLessons,
      moduleInfos:
        coverModInfos.length > 0
          ? coverModInfos
          : [{ title: 'Aucun cours PDF/Résumé', accent: '#15803D', soft: '#E8F7EE', lessonCount: 0 }],
      totalPages,
      coverTitle,
      creatorName,
      trackLabel,
    }),
    includeQuotePage
      ? renderQuotePageCanvasBytes({ quoteText, creatorName })
      : Promise.resolve(null),
    renderTocCanvasesBytes(moduleTocGroups),
  ]);

  throwIfAborted(signal);
  onProgress?.({ stage: 'finalizing', done: totalToProcess, total: totalToProcess });

  const finalDoc = await PDFDocument.create();
  finalDoc.setTitle('Fermli — Polycopié A4');
  finalDoc.setCreator('Fermli');

  // 1) Ornate Fermli Cover Page
  const coverImg = await finalDoc.embedPng(coverPng);
  const coverPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  coverPage.drawImage(coverImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });

  // 2) Optional Golden-Framed Dedication / Quote Page
  if (quotePng) {
    const quoteImg = await finalDoc.embedPng(quotePng);
    const quotePage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    quotePage.drawImage(quoteImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  // 3) Sommaire / الفهرس pages
  for (const tocPng of tocPngList) {
    const tocImg = await finalDoc.embedPng(tocPng);
    const tocPage = finalDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    tocPage.drawImage(tocImg, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }

  // 4) Module dividers + ordered lessons with synchronized footer page numbers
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
    coverModInfos.length === 1
      ? coverModInfos[0].title.replace(/[^\w\u00C0-\u024F]+/g, '_').replace(/^_|_$/g, '').slice(0, 28)
      : 'Polycop';
  return {
    bytes: copy,
    blob,
    fileName: `Fermli_${baseTag}_${totalIncludedLessons}cours_${finalPageCount}p.pdf`,
    totalPages: finalPageCount,
    includedLessons: totalIncludedLessons,
    skippedLessons,
    skipDetails,
  };
}
