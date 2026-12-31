import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ContentType, CourseModule, Lesson, Question } from '../types';
import { loadLessonPdfFromChunks } from './pdfChunks';
import {
  computeTokenSimilarity,
  extractMeaningfulTokens,
  matchLessonHint,
  matchModuleHint,
  normalizeText,
  validateAndDedupeQuestions,
  ZIP_LIMITS,
  type ValidatedImportQuestion,
} from './questionQuality';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type MatchSource = 'contenu' | 'nom' | 'aucun';

export interface ClassifiedCourseFile {
  id: string;
  fileName: string;
  title: string;
  contentType: ContentType;
  sizeBytes: number;
  pageCount?: number;
  pdfBytes?: Uint8Array;
  summaryText?: string;
  contentExcerpt: string;
  matchedModule: CourseModule | null;
  matchedLesson: Lesson | null;
  matchSource: MatchSource;
  matchReason: string;
}

export interface ClassifiedJsonFile {
  id: string;
  fileName: string;
  sizeBytes: number;
  rawText: string;
  matchedModule: CourseModule | null;
  matchedLesson: Lesson | null;
  matchSource: MatchSource;
  matchReason: string;
  totalQuestions: number;
  validQuestions: ValidatedImportQuestion[];
  duplicateCount: number;
  invalidCount: number;
  sampleErrors: string[];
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
 * Extracts text from the first 2 pages of a PDF inside the browser so classification reads
 * the actual lesson CONTENT rather than trusting only the filename!
 */
async function extractPdfTextSample(pdfBytes: Uint8Array): Promise<{
  text: string;
  pageCount: number;
  inferredHeading?: string;
}> {
  try {
    const task = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const doc = await task.promise;
    const maxPages = Math.min(2, doc.numPages);
    const parts: string[] = [];
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const pageText = tc.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) parts.push(pageText);
    }
    const full = parts.join(' ').slice(0, 5000);
    const inferredHeading = full
      .split(/[.!?]|\s{3,}/)[0]
      ?.trim()
      .slice(0, 90);
    const pageCount = doc.numPages;
    void doc.cleanup();
    return { text: full, pageCount, inferredHeading };
  } catch {
    return { text: '', pageCount: 0 };
  }
}

/**
 * Scores a module against BOTH filename and inside content text, returning the matched
 * module AND explaining clearly WHY it was matched ("contenu" vs "nom").
 */
export function smartClassifyWithReason(
  fileNameOrTitle: string,
  contentText: string,
  modules: CourseModule[]
): { module: CourseModule | null; source: MatchSource; reason: string } {
  const cleanContent = contentText.trim();
  const contentTokens = extractMeaningfulTokens(cleanContent.slice(0, 4500), 3);
  const nameTokens = extractMeaningfulTokens(fileNameOrTitle, 2);

  // 1) Score inside content first when content is substantial ("قراية الداخل")
  if (contentTokens.size >= 3) {
    let bestMod: CourseModule | null = null;
    let bestHits = 0;
    let matchedWords: string[] = [];
    const normContent = normalizeText(cleanContent.slice(0, 4500));

    for (const mod of modules) {
      const modTerms = extractMeaningfulTokens(
        `${mod.title} ${mod.shortTitle || ''} ${mod.subtitle || ''} ${mod.keywords.join(' ')}`,
        3
      );
      let hits = 0;
      const hitList: string[] = [];
      for (const term of modTerms) {
        if (contentTokens.has(term) || normContent.includes(term)) {
          hits += 1;
          if (hitList.length < 3) hitList.push(term);
        }
      }
      // Bonus if module shortTitle/title phrase appears inside the document
      const normTitle = normalizeText(mod.shortTitle || mod.title);
      if (normTitle.length >= 4 && normContent.includes(normTitle)) {
        hits += 3;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestMod = mod;
        matchedWords = hitList;
      }
    }

    if (bestMod && bestHits >= 2) {
      return {
        module: bestMod,
        source: 'contenu',
        reason: `Contenu du fichier (${matchedWords.join(', ') || bestMod.shortTitle || bestMod.title})`,
      };
    }
  }

  // 2) Fallback to filename / title classification
  const byName = smartClassifyModule(fileNameOrTitle, modules);
  if (byName) {
    return {
      module: byName,
      source: 'nom',
      reason: `Nom du fichier (${Array.from(nameTokens).slice(0, 2).join(', ') || byName.shortTitle || byName.title})`,
    };
  }

  return {
    module: null,
    source: 'aucun',
    reason: 'Aucun module détecté automatiquement — choisissez manuellement.',
  };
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

/**
 * Inspects a JSON question bank BEFORE publishing, resolving its target module/lesson
 * from BOTH hints and question prompt contents, and computing exact valid/duplicate/invalid counts.
 */
export function analyzeJsonQuestionBank(params: {
  id: string;
  fileName: string;
  sizeBytes: number;
  rawText: string;
  existingQuestions: Question[];
  modules: CourseModule[];
  lessons: Lesson[];
  overrideModule?: CourseModule | null;
  overrideLesson?: Lesson | null;
}): ClassifiedJsonFile {
  const {
    id,
    fileName,
    sizeBytes,
    rawText,
    existingQuestions,
    modules,
    lessons,
    overrideModule,
    overrideLesson,
  } = params;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      id,
      fileName,
      sizeBytes,
      rawText,
      matchedModule: overrideModule || null,
      matchedLesson: overrideLesson || null,
      matchSource: 'aucun',
      matchReason: `JSON invalide : ${err instanceof Error ? err.message : 'syntaxe incorrecte'}`,
      totalQuestions: 0,
      validQuestions: [],
      duplicateCount: 0,
      invalidCount: 1,
      sampleErrors: [`${fileName} : syntaxe JSON invalide.`],
    };
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
    ? (parsed as { questions: unknown[] }).questions
    : [];

  const rawObjs = rawList.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item))
  );

  // Build combined sample text from question prompts, hints & file name for content-based matching
  const contentSample = rawObjs
    .slice(0, 12)
    .map((q) => `${String(q.moduleHint || '')} ${String(q.lessonHint || '')} ${String(q.prompt || q.question || '')}`)
    .join(' ');

  const detectedLesson =
    overrideLesson !== undefined
      ? overrideLesson
      : matchLessonHint(fileName, lessons) || matchLessonHint(contentSample, lessons);

  const detectedFromContent = smartClassifyWithReason(fileName, contentSample, modules);
  const detectedModule =
    overrideModule !== undefined
      ? overrideModule
      : (detectedLesson ? modules.find((m) => m.id === detectedLesson.moduleId) || null : null) ||
        detectedFromContent.module;

  const res = validateAndDedupeQuestions({
    rawItems: rawObjs,
    existingQuestions,
    modules,
    lessons,
    fallbackModule: detectedModule || modules[0],
    fallbackLesson: detectedLesson || undefined,
    source: 'json',
  });

  // If items matched specific lessons/modules directly inside JSON, reflect the most frequent target
  let finalModule = detectedModule;
  let finalLesson = detectedLesson;
  if (!finalLesson && res.accepted.length > 0 && res.accepted[0].lessonId) {
    finalLesson = lessons.find((l) => l.id === res.accepted[0].lessonId) || null;
  }
  if (!finalModule && res.accepted.length > 0 && res.accepted[0].moduleId) {
    finalModule = modules.find((m) => m.id === res.accepted[0].moduleId) || null;
  }

  return {
    id,
    fileName,
    sizeBytes,
    rawText,
    matchedModule: finalModule,
    matchedLesson: finalLesson,
    matchSource: detectedLesson || detectedFromContent.module ? detectedFromContent.source : 'aucun',
    matchReason: detectedLesson
      ? `Lié à la leçon « ${detectedLesson.title} »`
      : detectedFromContent.reason,
    totalQuestions: rawObjs.length,
    validQuestions: res.accepted,
    duplicateCount: res.duplicateCount,
    invalidCount: res.invalidCount,
    sampleErrors: res.errors.slice(0, 6),
  };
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
 * Safely unpacks selected PDF, Markdown/TXT, JSON, and ZIP files enforcing safety caps
 * (max 60 entries, 12 MB/entry, 35 MB total) AND reads inside every file (including PDFs!)
 * so the Admin gets a complete pre-publish report before publishing.
 */
export async function unpackAndClassifyFiles(
  fileList: FileList | File[],
  modules: CourseModule[],
  lessons: Lesson[],
  existingQuestions: Question[] = []
): Promise<UnpackResult> {
  const files = Array.from(fileList);
  const courses: ClassifiedCourseFile[] = [];
  const jsons: ClassifiedJsonFile[] = [];
  const warnings: string[] = [];

  let entryCount = 0;
  let totalBytes = 0;
  const runningQuestions = [...existingQuestions];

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
    const id = `${Date.now()}_${entryCount}_${Math.random().toString(36).slice(2, 6)}`;

    if (isJson) {
      const rawText = new TextDecoder('utf-8').decode(bytes);
      const analyzed = analyzeJsonQuestionBank({
        id,
        fileName: baseName,
        sizeBytes: bytes.byteLength,
        rawText,
        existingQuestions: runningQuestions,
        modules,
        lessons,
      });
      for (const q of analyzed.validQuestions) {
        runningQuestions.push({ id: `tmp_${runningQuestions.length}`, ...q });
      }
      jsons.push(analyzed);
    } else if (isPdf) {
      const pdfInfo = await extractPdfTextSample(bytes);
      const contentMatch = smartClassifyWithReason(fullName, pdfInfo.text, modules);
      const matchedLesson =
        matchLessonHint(fullName, lessons) ||
        matchLessonHint(pdfInfo.inferredHeading, lessons);
      const resolvedModule =
        contentMatch.module ||
        (matchedLesson ? modules.find((m) => m.id === matchedLesson.moduleId) || null : null);

      const rawNameTitle = titleFromFileName(baseName);
      const genericName = /^(cours|doc|document|scan|pdf|file|img|telechargement)[_\-\s0-9]*$/i.test(rawNameTitle);
      const suggestedTitle =
        genericName && pdfInfo.inferredHeading && pdfInfo.inferredHeading.length >= 6
          ? pdfInfo.inferredHeading
          : rawNameTitle;

      courses.push({
        id,
        fileName: baseName,
        title: suggestedTitle,
        contentType: 'pdf',
        sizeBytes: bytes.byteLength,
        pageCount: pdfInfo.pageCount || undefined,
        pdfBytes: bytes,
        contentExcerpt: pdfInfo.text.slice(0, 180),
        matchedModule: resolvedModule,
        matchedLesson,
        matchSource: contentMatch.source,
        matchReason: contentMatch.reason,
      });
    } else {
      const summaryText = new TextDecoder('utf-8').decode(bytes);
      const contentMatch = smartClassifyWithReason(fullName, summaryText, modules);
      const matchedLesson = matchLessonHint(fullName, lessons);
      const resolvedModule =
        contentMatch.module ||
        (matchedLesson ? modules.find((m) => m.id === matchedLesson.moduleId) || null : null);

      courses.push({
        id,
        fileName: baseName,
        title: titleFromFileName(baseName),
        contentType: isMd ? 'markdown' : 'summary',
        sizeBytes: bytes.byteLength,
        summaryText,
        contentExcerpt: summaryText.replace(/\s+/g, ' ').trim().slice(0, 180),
        matchedModule: resolvedModule,
        matchedLesson,
        matchSource: contentMatch.source,
        matchReason: contentMatch.reason,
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
