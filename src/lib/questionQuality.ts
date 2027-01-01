import type { CourseModule, Difficulty, Lesson, Question, QuestionSource, QuestionType } from '../types';
import { indexToLetter } from './sanitize';

/** Safety caps for future ZIP imports */
export const ZIP_LIMITS = {
  maxEntries: 60,
  maxEntryBytes: 12 * 1024 * 1024,
  maxTotalBytes: 35 * 1024 * 1024,
} as const;

/** French academic noise & stop words ignored during matching and anti-duplication */
export const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l',
  'et', 'ou', 'en', 'au', 'aux',
  'cours', 'lecon', 'chapitre', 'chap', 'module', 'partie', 'part',
  'section', 'resume', 'polycop', 'polycopie', 'pdf', 'ips1', 's1', 's2',
  'fiche', 'notes',
]);

/** Generic lesson hints that must be ignored during hint resolution */
const GENERIC_HINTS = new Set(['general', 'toutes les lecons', 'tous les cours', 'all']);

/** Lazy filler options strictly rejected in QCU quality validation */
const LAZY_FILLER_OPTIONS = new Set([
  'toutes les reponses',
  'toutes ces reponses',
  'aucune des reponses',
  'toutes les propositions',
  'aucune des propositions',
  'a et b',
  'b et c',
  'a et c',
  'all of the above',
  'none of the above',
]);

/**
 * Normalizes text: lowercase, NFD Unicode accent stripping, removes punctuation, collapses spaces.
 */
export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts meaningful alphanumeric tokens excluding French stop words.
 */
export function extractMeaningfulTokens(raw: string, minLen = 3): Set<string> {
  const tokens = normalizeText(raw)
    .split(' ')
    .filter((t) => t.length >= minLen && !STOP_WORDS.has(t));
  return new Set(tokens);
}

/** Strips file extension cleanly to get the stem */
function fileStem(fileName?: string): string {
  if (!fileName) return '';
  return fileName.replace(/\.[^.]+$/, '');
}

/**
 * Computes token overlap ratio against smaller set and Jaccard similarity.
 */
export function computeTokenSimilarity(
  a: Set<string>,
  b: Set<string>
): { jaccard: number; overlapRatio: number; minCount: number } {
  const minCount = Math.min(a.size, b.size);
  if (minCount === 0) return { jaccard: 0, overlapRatio: 0, minCount: 0 };
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return {
    jaccard: union > 0 ? intersection / union : 0,
    overlapRatio: intersection / minCount,
    minCount,
  };
}

/**
 * Resolves a lessonHint string against existing lessons using:
 * 1) Exact normalized title OR exact file stem match
 * 2) Substring match (when stripped title length >= 5 chars)
 * 3) Meaningful token overlap >= 0.65 (65%)
 */
export function matchLessonHint(hint: string | undefined, lessons: Lesson[]): Lesson | null {
  if (!hint || !hint.trim()) return null;
  const normHint = normalizeText(hint);
  if (!normHint || GENERIC_HINTS.has(normHint)) return null;

  const hintTokens = extractMeaningfulTokens(hint, 2);

  // 1) Exact normalized title or exact file stem match
  for (const lesson of lessons) {
    const normTitle = normalizeText(lesson.title);
    const normStem = normalizeText(fileStem(lesson.fileName));
    if (normTitle === normHint || (normStem && normStem === normHint)) {
      return lesson;
    }
  }

  // 2) Substring match (stripped title length >= 5)
  for (const lesson of lessons) {
    const strippedTitle = Array.from(extractMeaningfulTokens(lesson.title, 2)).join(' ');
    const normTitle = normalizeText(lesson.title);
    if (strippedTitle.length >= 5) {
      if (normTitle.includes(normHint) || normHint.includes(normTitle)) {
        return lesson;
      }
    }
  }

  // 3) Meaningful token overlap >= 0.65
  if (hintTokens.size > 0) {
    let best: Lesson | null = null;
    let bestScore = 0;
    for (const lesson of lessons) {
      const lessonTokens = extractMeaningfulTokens(`${lesson.title} ${fileStem(lesson.fileName)}`, 2);
      const { overlapRatio } = computeTokenSimilarity(hintTokens, lessonTokens);
      if (overlapRatio >= 0.65 && overlapRatio > bestScore) {
        bestScore = overlapRatio;
        best = lesson;
      }
    }
    if (best) return best;
  }

  return null;
}

/**
 * Resolves a moduleHint string against existing modules.
 */
export function matchModuleHint(hint: string | undefined, modules: CourseModule[]): CourseModule | null {
  if (!hint || !hint.trim()) return null;
  const normHint = normalizeText(hint);
  if (!normHint || GENERIC_HINTS.has(normHint)) return null;

  for (const mod of modules) {
    const code = normalizeText(mod.code);
    const title = normalizeText(mod.title);
    const short = normalizeText(mod.shortTitle || '');
    if (normHint === mod.id.toLowerCase() || normHint === code || normHint === title || (short && normHint === short)) {
      return mod;
    }
  }

  const hintTokens = extractMeaningfulTokens(hint, 2);
  let best: CourseModule | null = null;
  let bestScore = 0;
  for (const mod of modules) {
    const modTokens = extractMeaningfulTokens(`${mod.code} ${mod.title} ${mod.shortTitle || ''} ${mod.keywords.join(' ')}`, 2);
    const { overlapRatio } = computeTokenSimilarity(hintTokens, modTokens);
    if (overlapRatio >= 0.65 && overlapRatio > bestScore) {
      bestScore = overlapRatio;
      best = mod;
    }
  }
  return best;
}

/**
 * Converts raw explanation (object, JSON string, or plain text) into a clean
 * brace-free string <= 1500 chars compliant with strict Firestore schema rules.
 */
export function formatCleanExplanation(raw: unknown): string {
  if (raw === null || raw === undefined) return '';

  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          obj = parsed as Record<string, unknown>;
        }
      } catch {
        // fallback to brace stripping below
      }
    }
    if (!obj) {
      return trimmed.replace(/[{}]/g, '').replace(/\s+\n/g, '\n').trim().slice(0, 1500);
    }
  }

  if (obj) {
    const lines: string[] = [];
    const rawOptions = obj.options;

    if (rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)) {
      for (const [key, val] of Object.entries(rawOptions as Record<string, unknown>)) {
        if (val && typeof val === 'object') {
          const v = val as Record<string, unknown>;
          const verdictRaw = String(v.verdict || v.status || '').trim();
          const verdict = verdictRaw
            ? /vrai|correct|true/i.test(verdictRaw)
              ? 'Vrai'
              : /faux|incorrect|false/i.test(verdictRaw)
              ? 'Faux'
              : verdictRaw
            : '';
          const fr = String(v.fr || v.french || v.text || '').trim();
          const ar = String(v.ar || v.arabic || v.darija || '').trim();
          if (fr || ar) {
            const label = verdict ? `${key.toUpperCase()} (${verdict})` : key.toUpperCase();
            lines.push(`• ${label} : ${[fr, ar].filter(Boolean).join(' | ')}`);
          }
        }
      }
    } else if (Array.isArray(rawOptions)) {
      for (let i = 0; i < rawOptions.length; i++) {
        const opt = rawOptions[i];
        if (opt && typeof opt === 'object') {
          const v = opt as Record<string, unknown>;
          const letter = String(v.letter || v.label || indexToLetter(i)).toUpperCase();
          const verdictRaw = String(v.verdict || v.status || '').trim();
          const isTrue = typeof v.isTrue === 'boolean' ? v.isTrue : /vrai|correct|true/i.test(verdictRaw);
          const fr = String(v.fr || v.french || v.text || '').trim();
          const ar = String(v.ar || v.arabic || v.darija || '').trim();
          if (fr || ar) {
            lines.push(`• ${letter} (${isTrue ? 'Vrai' : 'Faux'}) : ${[fr, ar].filter(Boolean).join(' | ')}`);
          }
        }
      }
    }

    const frBody = String(obj.fr || obj.french || obj.summary || obj.explanation || '').trim();
    const arTip = String(obj.ar || obj.arabic || obj.darija || obj.tipAr || '').trim();
    if (frBody) lines.push(frBody);
    if (arTip) lines.push(`AR: ${arTip}`);

    return lines.join('\n').replace(/[{}]/g, '').trim().slice(0, 1500);
  }

  return String(raw).replace(/[{}]/g, '').trim().slice(0, 1500);
}

export interface ValidatedImportQuestion {
  moduleId: string;
  moduleTitle: string;
  lessonId: string;
  lessonTitle: string;
  questionType: QuestionType;
  difficulty: Difficulty;
  prompt: string;
  options: string[];
  correctIndices: number[];
  explanation: string;
  source: QuestionSource;
}

export interface DuplicateMatchDetail {
  prompt: string;
  matchedPrompt: string;
}

export interface ValidationBatchResult {
  accepted: ValidatedImportQuestion[];
  errors: string[];
  duplicateCount: number;
  duplicateDetails: DuplicateMatchDetail[];
  invalidCount: number;
  repairedCount: number;
  matchedByHintCount: number;
}

export interface ParsedQuestionJsonResult {
  items: Record<string, unknown>[];
  repairedNotes: string[];
  parseError?: string;
}

/**
 * Strips UTF-8 BOM, Markdown ```json fences, and trailing commas before ] or }
 * so Admin-pasted or AI-exported JSONs parse reliably on the first try.
 */
export function parseAndNormalizeQuestionJson(rawText: string): ParsedQuestionJsonResult {
  const repairedNotes: string[] = [];
  let cleaned = rawText.replace(/^\uFEFF/, '').trim();

  if (!cleaned) {
    return { items: [], repairedNotes, parseError: 'Contenu JSON vide.' };
  }

  // Strip surrounding ```json ... ``` or ``` ... ``` fences
  const fenceMatch = cleaned.match(/^```(?:json|javascript|js)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
    repairedNotes.push('Balises Markdown ``` retirées automatiquement.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Try stripping trailing commas before ] or }
    const noTrailingCommas = cleaned.replace(/,\s*([}\]])/g, '$1');
    try {
      parsed = JSON.parse(noTrailingCommas);
      repairedNotes.push('Virgules finales superflues corrigées automatiquement.');
    } catch {
      // Last attempt: extract outermost [...] array if wrapped in prose
      const start = noTrailingCommas.indexOf('[');
      const end = noTrailingCommas.lastIndexOf(']');
      if (start >= 0 && end > start) {
        try {
          parsed = JSON.parse(noTrailingCommas.slice(start, end + 1));
          repairedNotes.push('Tableau JSON extrait automatiquement du texte.');
        } catch (err2) {
          return {
            items: [],
            repairedNotes,
            parseError: err2 instanceof Error ? err2.message : 'Syntaxe JSON invalide.',
          };
        }
      } else {
        return { items: [], repairedNotes, parseError: 'Syntaxe JSON invalide.' };
      }
    }
  }

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.questions)) rawList = obj.questions;
    else if (Array.isArray(obj.items)) rawList = obj.items;
    else if (Array.isArray(obj.qcm)) rawList = obj.qcm;
    else if (typeof obj.prompt === 'string' || typeof obj.question === 'string') {
      rawList = [obj];
      repairedNotes.push('Question unique convertie en liste.');
    }
  }

  const items = rawList.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item))
  );

  return { items, repairedNotes };
}

function letterOrDigitToIndex(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const s = raw.trim().toUpperCase();
    if (/^[A-H]$/.test(s)) {
      return s.charCodeAt(0) - 65;
    }
    if (/^[0-7]$/.test(s)) {
      return Number(s);
    }
  }
  return null;
}

/**
 * Normalizes common JSON schema variants into the canonical Mon Cahier shape:
 * - `options: { A: "...", B: "..." }` -> ordered `string[]`
 * - Prefixes `"A) "` / `"A. "` inside options -> cleanly stripped when uniform
 * - `answer` / `correctAnswer` / `correctIndex` / `correct: ["B"]` -> `correctIndices`
 */
function normalizeRawQuestionItem(item: Record<string, unknown>): {
  normalized: Record<string, unknown>;
  wasRepaired: boolean;
} {
  let wasRepaired = false;
  const out: Record<string, unknown> = { ...item };

  // 1. Options map { A: "...", B: "...", C: "...", D: "..." } -> array
  if (out.options && typeof out.options === 'object' && !Array.isArray(out.options)) {
    const optObj = out.options as Record<string, unknown>;
    const orderedKeys = Object.keys(optObj).sort((a, b) => a.localeCompare(b, 'en'));
    out.options = orderedKeys.map((k) => String(optObj[k] ?? '').trim()).filter(Boolean);
    wasRepaired = true;
  }

  // Strip uniform "A) " / "A. " / "A - " prefixes from options
  if (Array.isArray(out.options) && out.options.length >= 2) {
    const strOpts = out.options.map((o) => String(o ?? '').trim());
    const prefixRe = /^[A-H][\).:\-]\s+/i;
    const matchCount = strOpts.filter((s) => prefixRe.test(s)).length;
    if (matchCount >= Math.max(2, strOpts.length - 1)) {
      out.options = strOpts.map((s) => s.replace(prefixRe, '').trim());
      wasRepaired = true;
    }
  }

  // 2. Normalize correctIndices from alternative fields
  if (!Array.isArray(out.correctIndices) || out.correctIndices.length === 0) {
    const alt =
      out.correctIndices ??
      out.correctIndex ??
      out.correctAnswer ??
      out.correctAnswers ??
      out.bonneReponse ??
      out.answer ??
      out.answers ??
      out.correct;

    if (Array.isArray(alt)) {
      const converted = alt
        .map((v) => letterOrDigitToIndex(v))
        .filter((v): v is number => v !== null);
      if (converted.length > 0) {
        out.correctIndices = converted;
        wasRepaired = true;
      }
    } else if (typeof alt === 'string' || typeof alt === 'number') {
      if (typeof alt === 'string' && alt.includes(',')) {
        const converted = alt
          .split(',')
          .map((part) => letterOrDigitToIndex(part))
          .filter((v): v is number => v !== null);
        if (converted.length > 0) {
          out.correctIndices = converted;
          wasRepaired = true;
        }
      } else {
        const single = letterOrDigitToIndex(alt);
        if (single !== null) {
          out.correctIndices = [single];
          wasRepaired = true;
        }
      }
    }
  }

  return { normalized: out, wasRepaired };
}

/**
 * Checks if a candidate prompt duplicates any prompt in the reference list:
 * - Exact normalized prompt match
 * - Token-set Jaccard >= 0.62 OR (minTokenCount >= 4 && overlap/minTokenCount >= 0.78)
 */
function findDuplicatePrompt(
  candidateNorm: string,
  candidateTokens: Set<string>,
  seenPrompts: Array<{ raw: string; norm: string; tokens: Set<string> }>
): string | null {
  for (const prev of seenPrompts) {
    if (prev.norm === candidateNorm) return prev.raw;
    const { jaccard, overlapRatio, minCount } = computeTokenSimilarity(candidateTokens, prev.tokens);
    if (jaccard >= 0.62) return prev.raw;
    if (minCount >= 4 && overlapRatio >= 0.78) return prev.raw;
  }
  return null;
}

/**
 * Validates and deduplicates an imported question batch (supports both JSON array
 * and `{ questions: [...] }` wrapper) against existing questions in the same lesson
 * AND within the batch itself, auto-repairing minor formatting differences.
 */
export function validateAndDedupeQuestions(params: {
  rawItems: Record<string, unknown>[];
  existingQuestions: Question[];
  modules: CourseModule[];
  lessons: Lesson[];
  fallbackModule?: CourseModule;
  fallbackLesson?: Lesson;
  source?: QuestionSource;
}): ValidationBatchResult {
  const {
    rawItems,
    existingQuestions,
    modules,
    lessons,
    fallbackModule,
    fallbackLesson,
    source = 'json',
  } = params;

  const accepted: ValidatedImportQuestion[] = [];
  const errors: string[] = [];
  const duplicateDetails: DuplicateMatchDetail[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;
  let repairedCount = 0;
  let matchedByHintCount = 0;

  // Index existing prompts per lessonId (and per moduleId fallback)
  const seenByScope = new Map<string, Array<{ raw: string; norm: string; tokens: Set<string> }>>();
  const addSeen = (scope: string, prompt: string) => {
    const arr = seenByScope.get(scope) || [];
    arr.push({
      raw: prompt,
      norm: normalizeText(prompt),
      tokens: extractMeaningfulTokens(prompt, 3),
    });
    seenByScope.set(scope, arr);
  };

  for (const q of existingQuestions) {
    const scope = q.lessonId ? `l:${q.lessonId}` : `m:${q.moduleId}`;
    addSeen(scope, q.prompt);
  }

  rawItems.forEach((rawItem, idx) => {
    const label = `Question #${idx + 1}`;
    const { normalized: item, wasRepaired } = normalizeRawQuestionItem(rawItem);
    if (wasRepaired) repairedCount += 1;

    const rawQType = String(item.questionType || item.type || 'QCU').toUpperCase();
    const questionType: QuestionType = rawQType === 'QCM' ? 'QCM' : 'QCU';

    const prompt = String(item.prompt || item.question || '').trim();
    if (questionType === 'QCU' && prompt.length < 12) {
      invalidCount += 1;
      errors.push(`${label} : énoncé QCU trop court (min 12 caractères).`);
      return;
    }
    if (prompt.length < 3 || prompt.length > 1500) {
      invalidCount += 1;
      errors.push(`${label} : énoncé invalide (3 à 1500 caractères).`);
      return;
    }

    const rawOptions = Array.isArray(item.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];

    if (questionType === 'QCU') {
      if (rawOptions.length !== 4) {
        invalidCount += 1;
        errors.push(`${label} : un QCU doit avoir exactement 4 options.`);
        return;
      }
      const normSet = new Set<string>();
      for (const opt of rawOptions) {
        const normOpt = normalizeText(opt);
        if (normOpt.length < 2) {
          invalidCount += 1;
          errors.push(`${label} : option trop courte ("${opt}").`);
          return;
        }
        if (LAZY_FILLER_OPTIONS.has(normOpt)) {
          invalidCount += 1;
          errors.push(`${label} : option interdite ("${opt}").`);
          return;
        }
        if (normSet.has(normOpt)) {
          invalidCount += 1;
          errors.push(`${label} : options en double détectées.`);
          return;
        }
        normSet.add(normOpt);
      }
    } else if (rawOptions.length < 2 || rawOptions.length > 8) {
      invalidCount += 1;
      errors.push(`${label} : options QCM invalides (2 à 8 requis).`);
      return;
    }

    const rawCorrect = Array.isArray(item.correctIndices)
      ? item.correctIndices.map((n) => Number(n)).filter((n) => Number.isInteger(n))
      : [];
    const correctIndices = [...new Set(rawCorrect)].sort((a, b) => a - b);

    if (questionType === 'QCU') {
      if (correctIndices.length !== 1 || correctIndices[0] < 0 || correctIndices[0] > 3) {
        invalidCount += 1;
        errors.push(`${label} : un QCU doit avoir exactement 1 bonne réponse (0..3).`);
        return;
      }
    } else if (
      correctIndices.length < 1 ||
      correctIndices.length > 8 ||
      correctIndices.some((n) => n < 0 || n >= rawOptions.length)
    ) {
      invalidCount += 1;
      errors.push(`${label} : correctIndices invalides pour ce QCM.`);
      return;
    }

    const explanation = formatCleanExplanation(item.explanation);
    if (questionType === 'QCU' && explanation.length < 8) {
      invalidCount += 1;
      errors.push(`${label} : explication QCU manquante ou trop courte (min 8 caractères).`);
      return;
    }
    if (explanation.includes('{') || explanation.includes('}')) {
      invalidCount += 1;
      errors.push(`${label} : l’explication ne doit pas contenir d’accolades.`);
      return;
    }

    // Smart target module & lesson resolution via hints
    const explicitLessonId = typeof item.lessonId === 'string' ? item.lessonId.trim() : '';
    let targetLesson: Lesson | undefined =
      explicitLessonId ? lessons.find((l) => l.id === explicitLessonId) : undefined;
    if (!targetLesson && typeof item.lessonHint === 'string') {
      const matched = matchLessonHint(item.lessonHint, lessons);
      if (matched) {
        targetLesson = matched;
        matchedByHintCount += 1;
      }
    }
    if (!targetLesson) targetLesson = fallbackLesson;

    const explicitModuleId = typeof item.moduleId === 'string' ? item.moduleId.trim() : '';
    let targetModule: CourseModule | undefined =
      explicitModuleId
        ? modules.find((m) => m.id === explicitModuleId)
        : targetLesson
        ? modules.find((m) => m.id === targetLesson!.moduleId)
        : undefined;
    if (!targetModule && typeof item.moduleHint === 'string') {
      targetModule = matchModuleHint(item.moduleHint, modules) || undefined;
    }
    if (!targetModule) targetModule = fallbackModule;

    if (!targetModule) {
      invalidCount += 1;
      errors.push(`${label} : sélectionnez un module cible (ou ajoutez moduleId/moduleHint).`);
      return;
    }

    // Anti-duplication inside target lesson scope (both existing + current batch)
    const scope = targetLesson ? `l:${targetLesson.id}` : `m:${targetModule.id}`;
    const candidateNorm = normalizeText(prompt);
    const candidateTokens = extractMeaningfulTokens(prompt, 3);
    const seen = seenByScope.get(scope) || [];
    const matchedPrompt = findDuplicatePrompt(candidateNorm, candidateTokens, seen);
    if (matchedPrompt) {
      duplicateCount += 1;
      if (duplicateDetails.length < 10) {
        duplicateDetails.push({
          prompt: prompt.slice(0, 110),
          matchedPrompt: matchedPrompt.slice(0, 110),
        });
      }
      return;
    }
    addSeen(scope, prompt);

    const rawDiff = String(item.difficulty || 'Moyen');
    const difficulty: Difficulty =
      rawDiff === 'Facile' || rawDiff === 'Difficile' ? rawDiff : 'Moyen';

    accepted.push({
      moduleId: targetModule.id,
      moduleTitle:
        (typeof item.moduleTitle === 'string' && item.moduleTitle.trim()) ||
        targetModule.title,
      lessonId: targetLesson?.id || '',
      lessonTitle:
        (typeof item.lessonTitle === 'string' && item.lessonTitle.trim()) ||
        targetLesson?.title ||
        '',
      questionType,
      difficulty,
      prompt,
      options: rawOptions,
      correctIndices,
      explanation,
      source,
    });
  });

  return {
    accepted,
    errors,
    duplicateCount,
    duplicateDetails,
    invalidCount,
    repairedCount,
    matchedByHintCount,
  };
}

function createdAtToMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export interface DeterministicSeries {
  id: string;
  label: string;
  questionType: QuestionType;
  difficulty: Difficulty;
  seriesNumber: number;
  questions: Question[];
}

/**
 * Deterministically slices non-AI bank questions into non-overlapping 20-question series
 * grouped by Type (QCU/QCM) x Difficulty (Facile/Moyen/Difficile), sorted by (createdAt, id).
 */
export function buildDeterministicSeries(
  questions: Question[],
  chunkSize = 20
): DeterministicSeries[] {
  const bankQuestions = questions.filter((q) => q.source !== 'ai');
  const buckets = new Map<string, Question[]>();

  for (const q of bankQuestions) {
    const key = `${q.questionType}::${q.difficulty}`;
    const list = buckets.get(key) || [];
    list.push(q);
    buckets.set(key, list);
  }

  const series: DeterministicSeries[] = [];
  const typeOrder: QuestionType[] = ['QCU', 'QCM'];
  const diffOrder: Difficulty[] = ['Facile', 'Moyen', 'Difficile'];

  for (const qt of typeOrder) {
    for (const diff of diffOrder) {
      const list = buckets.get(`${qt}::${diff}`);
      if (!list || list.length === 0) continue;

      const sorted = [...list].sort((a, b) => {
        const diffMs = createdAtToMs(a.createdAt) - createdAtToMs(b.createdAt);
        if (diffMs !== 0) return diffMs;
        return a.id.localeCompare(b.id);
      });

      const totalChunks = Math.ceil(sorted.length / chunkSize);
      for (let i = 0; i < totalChunks; i++) {
        const slice = sorted.slice(i * chunkSize, (i + 1) * chunkSize);
        if (slice.length === 0) continue;
        series.push({
          id: `${qt}_${diff}_s${i + 1}`,
          label: `${qt} · ${diff} · Série ${i + 1}`,
          questionType: qt,
          difficulty: diff,
          seriesNumber: i + 1,
          questions: slice,
        });
      }
    }
  }

  return series;
}

/**
 * Stratified mock exam sampler: pulls evenly across all lessons in a module
 * and reports any lessons with 0 questions.
 */
export function buildStratifiedMockExam(
  questions: Question[],
  lessons: Lesson[],
  moduleId: string,
  targetCount: number
): { selected: Question[]; emptyLessons: Lesson[] } {
  const modLessons = lessons.filter((l) => l.moduleId === moduleId);
  const byLesson = new Map<string, Question[]>();
  const emptyLessons: Lesson[] = [];

  for (const lesson of modLessons) {
    const qs = questions.filter((q) => q.lessonId === lesson.id);
    if (qs.length === 0) emptyLessons.push(lesson);
    else byLesson.set(lesson.id, [...qs].sort((a, b) => a.id.localeCompare(b.id)));
  }

  // Fallback for questions tagged by moduleId without lessonId
  const unlinked = questions.filter(
    (q) => q.moduleId === moduleId && (!q.lessonId || !byLesson.has(q.lessonId))
  );
  if (unlinked.length > 0) {
    byLesson.set('__unlinked__', unlinked);
  }

  const buckets = Array.from(byLesson.values());
  const selected: Question[] = [];
  let round = 0;

  while (selected.length < targetCount) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (selected.length >= targetCount) break;
      if (round < bucket.length) {
        selected.push(bucket[round]);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return { selected, emptyLessons };
}
