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
  parseAndNormalizeQuestionJson,
  validateAndDedupeQuestions,
  ZIP_LIMITS,
  type DuplicateMatchDetail,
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
  importAction: 'create' | 'update_existing';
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
  linkedStagedCourseId?: string;
  linkedStagedCourseTitle?: string;
  matchSource: MatchSource;
  matchReason: string;
  totalQuestions: number;
  validQuestions: ValidatedImportQuestion[];
  duplicateCount: number;
  duplicateDetails: DuplicateMatchDetail[];
  invalidCount: number;
  repairedCount: number;
  repairedNotes: string[];
  answerSkewWarning?: string;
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
 * Extracts text from the first pages of a PDF inside the browser so classification
 * and Gemini generation read the actual lesson CONTENT rather than guessing from filenames.
 */
export async function extractPdfTextSample(
  pdfBytes: Uint8Array,
  maxPages = 2,
  maxChars = 5000
): Promise<{
  text: string;
  pageCount: number;
  inferredHeading?: string;
}> {
  try {
    const task = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const doc = await task.promise;
    const pagesToRead = Math.min(maxPages, doc.numPages);
    const parts: string[] = [];
    for (let p = 1; p <= pagesToRead; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const pageText = tc.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) parts.push(pageText);
    }
    const full = parts.join(' ').slice(0, maxChars);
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
 * Matches a JSON filename / hint against newly staged courses from the same import batch
 * so `01_Clavicule.pdf` + `01_Clavicule_QCM.json` in one ZIP link automatically.
 */
export function matchStagedCourseHint(
  hint: string,
  stagedCourses: ClassifiedCourseFile[]
): ClassifiedCourseFile | null {
  if (!hint.trim() || stagedCourses.length === 0) return null;
  const asLessons: Lesson[] = stagedCourses.map((c) => ({
    id: c.id,
    moduleId: c.matchedModule?.id || '',
    moduleTitle: c.matchedModule?.title,
    title: c.title,
    fileName: c.fileName,
    contentType: c.contentType,
    keywords: [],
  }));
  const matched = matchLessonHint(hint, asLessons);
  if (!matched) return null;
  return stagedCourses.find((c) => c.id === matched.id) || null;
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

function detectQcuSkewWarning(questions: ValidatedImportQuestion[]): string | undefined {
  const qcus = questions.filter((q) => q.questionType === 'QCU' && q.correctIndices.length === 1);
  if (qcus.length < 8) return undefined;
  const counts = [0, 0, 0, 0];
  for (const q of qcus) {
    const idx = q.correctIndices[0];
    if (idx >= 0 && idx < 4) counts[idx] += 1;
  }
  const letters = ['A', 'B', 'C', 'D'];
  for (let i = 0; i < 4; i++) {
    const pct = Math.round((counts[i] / qcus.length) * 100);
    if (pct >= 55) {
      return `${pct}% des bonnes réponses sont en position ${letters[i]} (pensez à varier A/B/C/D).`;
    }
  }
  return undefined;
}

/**
 * Inspects a JSON question bank BEFORE publishing, repairing minor syntax/schema quirks,
 * resolving its target module/lesson from hints, staged courses, and prompt contents,
 * and computing exact valid/duplicate/invalid/repaired diagnostics.
 */
export function analyzeJsonQuestionBank(params: {
  id: string;
  fileName: string;
  sizeBytes: number;
  rawText: string;
  existingQuestions: Question[];
  modules: CourseModule[];
  lessons: Lesson[];
  stagedCourses?: ClassifiedCourseFile[];
  overrideModule?: CourseModule | null;
  overrideLesson?: Lesson | null;
  overrideStagedCourse?: ClassifiedCourseFile | null;
}): ClassifiedJsonFile {
  const {
    id,
    fileName,
    sizeBytes,
    rawText,
    existingQuestions,
    modules,
    lessons,
    stagedCourses = [],
    overrideModule,
    overrideLesson,
    overrideStagedCourse,
  } = params;

  const parsedRes = parseAndNormalizeQuestionJson(rawText);
  if (parsedRes.parseError) {
    return {
      id,
      fileName,
      sizeBytes,
      rawText,
      matchedModule: overrideModule || null,
      matchedLesson: overrideLesson || null,
      matchSource: 'aucun',
      matchReason: `JSON invalide : ${parsedRes.parseError}`,
      totalQuestions: 0,
      validQuestions: [],
      duplicateCount: 0,
      duplicateDetails: [],
      invalidCount: 1,
      repairedCount: 0,
      repairedNotes: parsedRes.repairedNotes,
      sampleErrors: [`${fileName} : ${parsedRes.parseError}`],
    };
  }

  const rawObjs = parsedRes.items;

  // Build combined sample text from question prompts, hints & file name for content-based matching
  const contentSample = rawObjs
    .slice(0, 12)
    .map((q) => `${String(q.moduleHint || '')} ${String(q.lessonHint || '')} ${String(q.prompt || q.question || '')}`)
    .join(' ');

  const detectedLesson =
    overrideLesson !== undefined
      ? overrideLesson
      : matchLessonHint(fileName, lessons) || matchLessonHint(contentSample, lessons);

  // If no existing lesson matched, look for a newly staged course in the same ZIP / batch
  const detectedStagedCourse =
    overrideStagedCourse !== undefined
      ? overrideStagedCourse
      : detectedLesson
      ? null
      : matchStagedCourseHint(fileName, stagedCourses) ||
        matchStagedCourseHint(
          rawObjs.map((q) => String(q.lessonHint || '')).find((h) => h.trim()) || '',
          stagedCourses
        );

  const detectedFromContent = smartClassifyWithReason(fileName, contentSample, modules);
  const detectedModule =
    overrideModule !== undefined
      ? overrideModule
      : (detectedLesson ? modules.find((m) => m.id === detectedLesson.moduleId) || null : null) ||
        detectedStagedCourse?.matchedModule ||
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
  if (!finalLesson && !detectedStagedCourse && res.accepted.length > 0 && res.accepted[0].lessonId) {
    finalLesson = lessons.find((l) => l.id === res.accepted[0].lessonId) || null;
  }
  if (!finalModule && res.accepted.length > 0 && res.accepted[0].moduleId) {
    finalModule = modules.find((m) => m.id === res.accepted[0].moduleId) || null;
  }

  const repairedNotes = [...parsedRes.repairedNotes];
  if (res.repairedCount > 0) {
    repairedNotes.push(`${res.repairedCount} question(s) normalisée(s) automatiquement (options/lettres).`);
  }

  return {
    id,
    fileName,
    sizeBytes,
    rawText,
    matchedModule: finalModule,
    matchedLesson: finalLesson,
    linkedStagedCourseId: detectedStagedCourse?.id,
    linkedStagedCourseTitle: detectedStagedCourse?.title,
    matchSource:
      detectedLesson || detectedStagedCourse || detectedFromContent.module
        ? detectedFromContent.source === 'aucun'
          ? 'nom'
          : detectedFromContent.source
        : 'aucun',
    matchReason: detectedStagedCourse
      ? `Lié au cours de ce lot « ${detectedStagedCourse.title} »`
      : detectedLesson
      ? `Lié à la leçon « ${detectedLesson.title} »`
      : detectedFromContent.reason,
    totalQuestions: rawObjs.length,
    validQuestions: res.accepted,
    duplicateCount: res.duplicateCount,
    duplicateDetails: res.duplicateDetails,
    invalidCount: res.invalidCount,
    repairedCount: res.repairedCount,
    repairedNotes,
    answerSkewWarning: detectQcuSkewWarning(res.accepted),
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
 * (max 60 entries, 12 MB/entry, 35 MB total). Processes course files BEFORE JSON files so
 * JSON banks automatically link to newly imported courses inside the same ZIP/batch!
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

  type PendingEntry = {
    fullName: string;
    baseName: string;
    kind: 'pdf' | 'md' | 'txt' | 'json';
    declaredSize?: number;
    getBytes: () => Promise<Uint8Array>;
  };

  const pendingEntries: PendingEntry[] = [];

  const enqueueEntry = (
    fullName: string,
    getBytes: () => Promise<Uint8Array>,
    declaredSize?: number
  ) => {
    const baseName = fullName.split('/').pop() || fullName;
    if (!baseName || baseName.startsWith('._') || fullName.includes('__MACOSX')) return;
    const lower = baseName.toLowerCase();
    const kind = lower.endsWith('.pdf')
      ? 'pdf'
      : lower.endsWith('.md') || lower.endsWith('.markdown')
      ? 'md'
      : lower.endsWith('.txt')
      ? 'txt'
      : lower.endsWith('.json')
      ? 'json'
      : null;
    if (!kind) return;
    pendingEntries.push({ fullName, baseName, kind, declaredSize, getBytes });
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
          enqueueEntry(entry.name, () => entry.async('uint8array'));
        }
      } catch {
        warnings.push(`Archive ZIP invalide : « ${file.name} ».`);
      }
    } else {
      enqueueEntry(file.name, async () => new Uint8Array(await file.arrayBuffer()), file.size);
    }
  }

  // Sort course files BEFORE JSON files so JSON analysis can link to staged courses in the same batch
  pendingEntries.sort((a, b) => {
    const rank = (k: PendingEntry['kind']) => (k === 'json' ? 1 : 0);
    return rank(a.kind) - rank(b.kind);
  });

  let entryCount = 0;
  let totalBytes = 0;
  const runningQuestions = [...existingQuestions];

  for (const item of pendingEntries) {
    if (entryCount >= ZIP_LIMITS.maxEntries) {
      warnings.push(`Limite de ${ZIP_LIMITS.maxEntries} fichiers atteinte — « ${item.baseName} » ignoré.`);
      continue;
    }

    if (item.declaredSize && item.declaredSize > ZIP_LIMITS.maxEntryBytes) {
      warnings.push(`« ${item.baseName} » dépasse 12 Mo — ignoré.`);
      continue;
    }

    const bytes = await item.getBytes();
    if (bytes.byteLength > ZIP_LIMITS.maxEntryBytes) {
      warnings.push(`« ${item.baseName} » dépasse 12 Mo — ignoré.`);
      continue;
    }
    if (totalBytes + bytes.byteLength > ZIP_LIMITS.maxTotalBytes) {
      warnings.push(`Taille totale max (35 Mo) atteinte — « ${item.baseName} » ignoré.`);
      continue;
    }

    entryCount += 1;
    totalBytes += bytes.byteLength;
    const id = `${Date.now()}_${entryCount}_${Math.random().toString(36).slice(2, 6)}`;

    if (item.kind === 'json') {
      const rawText = new TextDecoder('utf-8').decode(bytes);
      const analyzed = analyzeJsonQuestionBank({
        id,
        fileName: item.baseName,
        sizeBytes: bytes.byteLength,
        rawText,
        existingQuestions: runningQuestions,
        modules,
        lessons,
        stagedCourses: courses,
      });
      for (const q of analyzed.validQuestions) {
        runningQuestions.push({ id: `tmp_${runningQuestions.length}`, ...q });
      }
      jsons.push(analyzed);
    } else if (item.kind === 'pdf') {
      const pdfInfo = await extractPdfTextSample(bytes, 2, 5000);
      const contentMatch = smartClassifyWithReason(item.fullName, pdfInfo.text, modules);
      const matchedLesson =
        matchLessonHint(item.fullName, lessons) ||
        matchLessonHint(pdfInfo.inferredHeading, lessons);
      const resolvedModule =
        contentMatch.module ||
        (matchedLesson ? modules.find((m) => m.id === matchedLesson.moduleId) || null : null);

      const rawNameTitle = titleFromFileName(item.baseName);
      const genericName = /^(cours|doc|document|scan|pdf|file|img|telechargement)[_\-\s0-9]*$/i.test(rawNameTitle);
      const suggestedTitle =
        genericName && pdfInfo.inferredHeading && pdfInfo.inferredHeading.length >= 6
          ? pdfInfo.inferredHeading
          : rawNameTitle;

      courses.push({
        id,
        fileName: item.baseName,
        title: matchedLesson ? matchedLesson.title : suggestedTitle,
        contentType: 'pdf',
        sizeBytes: bytes.byteLength,
        pageCount: pdfInfo.pageCount || undefined,
        pdfBytes: bytes,
        contentExcerpt: pdfInfo.text.slice(0, 180),
        matchedModule: resolvedModule,
        matchedLesson,
        importAction: matchedLesson ? 'update_existing' : 'create',
        matchSource: contentMatch.source,
        matchReason: matchedLesson
          ? `${contentMatch.reason} · Correspond au cours existant « ${matchedLesson.title} »`
          : contentMatch.reason,
      });
    } else {
      const summaryText = new TextDecoder('utf-8').decode(bytes);
      const contentMatch = smartClassifyWithReason(item.fullName, summaryText, modules);
      const matchedLesson = matchLessonHint(item.fullName, lessons);
      const resolvedModule =
        contentMatch.module ||
        (matchedLesson ? modules.find((m) => m.id === matchedLesson.moduleId) || null : null);

      courses.push({
        id,
        fileName: item.baseName,
        title: matchedLesson ? matchedLesson.title : titleFromFileName(item.baseName),
        contentType: item.kind === 'md' ? 'markdown' : 'summary',
        sizeBytes: bytes.byteLength,
        summaryText,
        contentExcerpt: summaryText.replace(/\s+/g, ' ').trim().slice(0, 180),
        matchedModule: resolvedModule,
        matchedLesson,
        importAction: matchedLesson ? 'update_existing' : 'create',
        matchSource: contentMatch.source,
        matchReason: matchedLesson
          ? `${contentMatch.reason} · Correspond au cours existant « ${matchedLesson.title} »`
          : contentMatch.reason,
      });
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
