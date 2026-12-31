import JSZip from 'jszip';
import type { ContentType, CourseModule, Lesson } from '../types';
import { loadLessonPdfFromChunks } from './pdfChunks';
import {
  computeTokenSimilarity,
  extractMeaningfulTokens,
  matchLessonHint,
  matchModuleHint,
  normalizeText,
  ZIP_LIMITS,
} from './questionQuality';

export interface ClassifiedCourseFile {
  id: string;
  fileName: string;
  title: string;
  contentType: ContentType;
  sizeBytes: number;
  pdfBytes?: Uint8Array;
  summaryText?: string;
  matchedModule: CourseModule | null;
  matchedLesson: Lesson | null;
}

export interface ClassifiedJsonFile {
  id: string;
  fileName: string;
  sizeBytes: number;
  rawText: string;
  matchedModule: CourseModule | null;
  matchedLesson: Lesson | null;
}

export interface UnpackResult {
  courses: ClassifiedCourseFile[];
  jsons: ClassifiedJsonFile[];
  warnings: string[];
}

function titleFromFileName(fileName: string): string {
  const base = fileName.split('/').pop() || fileName;
  return base.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeZipFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 110);
}

/**
 * SmartClassifier: matches a filename/path against modules & lessons using:
 * 1) exact normalized title/stem/code match
 * 2) substring >= 5 chars
 * 3) meaningful token overlap >= 0.65 (stop-words removed, accents stripped)
 */
export function smartClassifyModule(
  fileNameOrTitle: string,
  modules: CourseModule[]
): CourseModule | null {
  const direct = matchModuleHint(fileNameOrTitle, modules);
  if (direct) return direct;

  const norm = normalizeText(fileNameOrTitle);
  const tokens = extractMeaningfulTokens(fileNameOrTitle, 2);
  let best: CourseModule | null = null;
  let bestScore = 0;

  for (const mod of modules) {
    const candidates = [mod.title, mod.shortTitle || '', mod.code, ...mod.keywords].filter(Boolean);
    for (const c of candidates) {
      const nc = normalizeText(c);
      if (nc.length >= 5 && (norm.includes(nc) || nc.includes(norm))) {
        return mod;
      }
    }
    const modTokens = extractMeaningfulTokens(
      `${mod.code} ${mod.title} ${mod.shortTitle || ''} ${mod.keywords.join(' ')}`,
      2
    );
    const { overlapRatio } = computeTokenSimilarity(tokens, modTokens);
    if (overlapRatio >= 0.65 && overlapRatio > bestScore) {
      bestScore = overlapRatio;
      best = mod;
    }
  }

  return best;
}

export function isValidGoogleDriveUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return false;
    return (
      u.hostname === 'drive.google.com' ||
      u.hostname === 'docs.google.com' ||
      u.hostname.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

/**
 * Safely unpacks selected PDF, Markdown/TXT, JSON, and ZIP files enforcing safety caps:
 * max 60 entries, 12 MB/entry, 35 MB total.
 */
export async function unpackAndClassifyFiles(
  fileList: FileList | File[],
  modules: CourseModule[],
  lessons: Lesson[]
): Promise<UnpackResult> {
  const files = Array.from(fileList);
  const courses: ClassifiedCourseFile[] = [];
  const jsons: ClassifiedJsonFile[] = [];
  const warnings: string[] = [];

  let entryCount = 0;
  let totalBytes = 0;

  const processSingle = async (
    fullName: string,
    getBytes: () => Promise<Uint8Array>,
    declaredSize?: number
  ) => {
    const baseName = fullName.split('/').pop() || fullName;
    if (!baseName || baseName.startsWith('._') || fullName.includes('__MACOSX')) return;

    const lower = baseName.toLowerCase();
    const isPdf = lower.endsWith('.pdf');
    const isMd = lower.endsWith('.md') || lower.endsWith('.markdown');
    const isTxt = lower.endsWith('.txt');
    const isJson = lower.endsWith('.json');
    if (!isPdf && !isMd && !isTxt && !isJson) return;

    if (entryCount >= ZIP_LIMITS.maxEntries) {
      warnings.push(`Limite de ${ZIP_LIMITS.maxEntries} fichiers atteinte — « ${baseName} » ignoré.`);
      return;
    }

    if (declaredSize && declaredSize > ZIP_LIMITS.maxEntryBytes) {
      warnings.push(`« ${baseName} » dépasse 12 Mo — ignoré.`);
      return;
    }

    const bytes = await getBytes();
    if (bytes.byteLength > ZIP_LIMITS.maxEntryBytes) {
      warnings.push(`« ${baseName} » dépasse 12 Mo — ignoré.`);
      return;
    }
    if (totalBytes + bytes.byteLength > ZIP_LIMITS.maxTotalBytes) {
      warnings.push(`Taille totale max (35 Mo) atteinte — « ${baseName} » ignoré.`);
      return;
    }

    entryCount += 1;
    totalBytes += bytes.byteLength;

    const matchedLesson = matchLessonHint(fullName, lessons) || matchLessonHint(baseName, lessons);
    const matchedModule =
      (matchedLesson ? modules.find((m) => m.id === matchedLesson.moduleId) || null : null) ||
      smartClassifyModule(fullName, modules) ||
      smartClassifyModule(baseName, modules);

    const id = `${Date.now()}_${entryCount}_${Math.random().toString(36).slice(2, 6)}`;

    if (isJson) {
      const rawText = new TextDecoder('utf-8').decode(bytes);
      jsons.push({ id, fileName: baseName, sizeBytes: bytes.byteLength, rawText, matchedModule, matchedLesson });
    } else if (isPdf) {
      courses.push({
        id,
        fileName: baseName,
        title: titleFromFileName(baseName),
        contentType: 'pdf',
        sizeBytes: bytes.byteLength,
        pdfBytes: bytes,
        matchedModule,
        matchedLesson,
      });
    } else {
      const summaryText = new TextDecoder('utf-8').decode(bytes);
      courses.push({
        id,
        fileName: baseName,
        title: titleFromFileName(baseName),
        contentType: isMd ? 'markdown' : 'summary',
        sizeBytes: bytes.byteLength,
        summaryText,
        matchedModule,
        matchedLesson,
      });
    }
  };

  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      if (file.size > ZIP_LIMITS.maxTotalBytes) {
        warnings.push(`Archive « ${file.name} » dépasse 35 Mo — ignorée.`);
        continue;
      }
      try {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const entries = Object.values(zip.files).filter((entry) => !entry.dir);
        for (const entry of entries) {
          await processSingle(entry.name, () => entry.async('uint8array'));
        }
      } catch {
        warnings.push(`Archive ZIP invalide : « ${file.name} ».`);
      }
    } else {
      await processSingle(
        file.name,
        async () => new Uint8Array(await file.arrayBuffer()),
        file.size
      );
    }
  }

  return { courses, jsons, warnings };
}

/**
 * Generates a downloadable/shareable ZIP archive of lessons (summaries + chunked PDFs).
 */
export async function exportLessonsAsZip(params: {
  lessons: Lesson[];
  modules: CourseModule[];
  archiveLabel: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ blob: Blob; fileName: string; includedCount: number; skippedDrive: number }> {
  const { lessons, modules, archiveLabel, onProgress } = params;
  const zip = new JSZip();
  const modMap = new Map(modules.map((m) => [m.id, m.shortTitle || m.title]));

  const indexLines: string[] = [
    `Mon Cahier — Archive Polycops (${archiveLabel})`,
    `Générée le ${new Date().toLocaleString('fr-FR')}`,
    `Total : ${lessons.length} cours`,
    '',
  ];

  let includedCount = 0;
  let skippedDrive = 0;

  for (let i = 0; i < lessons.length; i++) {
    const lesson = lessons[i];
    const folderName = sanitizeZipFileName(modMap.get(lesson.moduleId) || lesson.moduleTitle || 'Autres');
    const baseName = sanitizeZipFileName(lesson.title || `cours_${i + 1}`);
    const folder = zip.folder(folderName);

    let added = false;
    if (lesson.summaryText && lesson.summaryText.trim().length > 0 && folder) {
      folder.file(`${baseName}.md`, `# ${lesson.title}\n\n${lesson.summaryText}`);
      added = true;
    }

    if ((lesson.chunkCount && lesson.chunkCount > 0) || (lesson.contentType === 'pdf' && !lesson.driveUrl)) {
      const pdfRes = await loadLessonPdfFromChunks(lesson.id);
      if (pdfRes.bytes && pdfRes.bytes.byteLength > 0 && folder) {
        folder.file(`${baseName}.pdf`, pdfRes.bytes);
        added = true;
      }
    } else if (lesson.driveUrl) {
      skippedDrive += 1;
      indexLines.push(`- [Lien Drive] ${folderName} / ${lesson.title} : ${lesson.driveUrl}`);
    }

    if (added) {
      includedCount += 1;
      indexLines.push(`- [Inclus] ${folderName} / ${lesson.title}`);
    }
    onProgress?.(i + 1, lessons.length);
  }

  zip.file('INDEX.txt', indexLines.join('\n'));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const fileName = `MonCahier_${sanitizeZipFileName(archiveLabel)}.zip`;

  return { blob, fileName, includedCount, skippedDrive };
}
