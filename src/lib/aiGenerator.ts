import type { User } from 'firebase/auth';
import type { CourseModule, Lesson, Question } from '../types';
import { fetchDraftQuestions } from './contentAudit';
import { importQuestionsBatch } from './firestoreData';
import { loadLessonPdfBytes } from './pdfChunks';
import { validateAndDedupeQuestions } from './questionQuality';
import { extractPdfTextSample } from './smartClassifier';
import { formatFriendlyFirestoreError } from './firebase';

export const AI_GEN_STORAGE_KEY = 'mc_ai_gen_state_v1';
export const AUTO_OPEN_COOLDOWN_MS = 10 * 60 * 1000; // 10 min between auto app-open runs
export const NIGHTLY_INTERVAL_MS = 30 * 60 * 1000; // 30 min during 22:00–06:00
export const QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour after HTTP 429
export const MAX_HISTORY_ENTRIES = 15;
export const BATCH_SIZE = 20;

export type AiTriggerKind = 'manual' | 'open' | 'nightly';
export type AiGeneratorStatus = 'ready' | 'quota' | 'pause' | 'running' | 'error';

export interface AiRunLogEntry {
  id: string;
  atMs: number;
  trigger: AiTriggerKind;
  lessonId: string;
  lessonTitle: string;
  savedCount: number;
  duplicatesSkipped: number;
  qualitySkipped: number;
  status: 'ok' | 'quota' | 'error';
  note?: string;
}

export interface AiGeneratorState {
  nightlyEnabled: boolean;
  appOpenEnabled: boolean;
  lastCheckMs: number;
  lastRunMs: number;
  quotaCooldownUntilMs: number;
  nightlyStoppedDateKey: string | null;
  nightlySavedByKey: Record<string, number>;
  successBatchesCount: number;
  lastStatus: AiGeneratorStatus;
  lastMessage: string;
  lastStatusAtMs: number;
  history: AiRunLogEntry[];
}

export function createDefaultAiState(): AiGeneratorState {
  return {
    nightlyEnabled: true,
    appOpenEnabled: true,
    lastCheckMs: 0,
    lastRunMs: 0,
    quotaCooldownUntilMs: 0,
    nightlyStoppedDateKey: null,
    nightlySavedByKey: {},
    successBatchesCount: 0,
    lastStatus: 'ready',
    lastMessage: 'Prêt à générer des lots de 20 QCU en brouillon.',
    lastStatusAtMs: 0,
    history: [],
  };
}

export function readAiGeneratorState(): AiGeneratorState {
  try {
    const raw = localStorage.getItem(AI_GEN_STORAGE_KEY);
    if (!raw) return createDefaultAiState();
    const parsed = JSON.parse(raw) as Partial<AiGeneratorState>;
    const defaults = createDefaultAiState();
    return {
      nightlyEnabled:
        typeof parsed.nightlyEnabled === 'boolean'
          ? parsed.nightlyEnabled
          : defaults.nightlyEnabled,
      appOpenEnabled:
        typeof parsed.appOpenEnabled === 'boolean'
          ? parsed.appOpenEnabled
          : defaults.appOpenEnabled,
      lastCheckMs: typeof parsed.lastCheckMs === 'number' ? parsed.lastCheckMs : 0,
      lastRunMs: typeof parsed.lastRunMs === 'number' ? parsed.lastRunMs : 0,
      quotaCooldownUntilMs:
        typeof parsed.quotaCooldownUntilMs === 'number' ? parsed.quotaCooldownUntilMs : 0,
      nightlyStoppedDateKey:
        typeof parsed.nightlyStoppedDateKey === 'string' ? parsed.nightlyStoppedDateKey : null,
      nightlySavedByKey:
        parsed.nightlySavedByKey && typeof parsed.nightlySavedByKey === 'object'
          ? parsed.nightlySavedByKey
          : {},
      successBatchesCount:
        typeof parsed.successBatchesCount === 'number' ? parsed.successBatchesCount : 0,
      lastStatus:
        parsed.lastStatus === 'quota' ||
        parsed.lastStatus === 'pause' ||
        parsed.lastStatus === 'error'
          ? parsed.lastStatus
          : 'ready',
      lastMessage:
        typeof parsed.lastMessage === 'string' && parsed.lastMessage.trim()
          ? parsed.lastMessage
          : defaults.lastMessage,
      lastStatusAtMs: typeof parsed.lastStatusAtMs === 'number' ? parsed.lastStatusAtMs : 0,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY_ENTRIES) : [],
    };
  } catch {
    return createDefaultAiState();
  }
}

export function writeAiGeneratorState(state: AiGeneratorState): void {
  try {
    const keys = Object.keys(state.nightlySavedByKey).sort().slice(-7);
    const trimmedNightly: Record<string, number> = {};
    for (const k of keys) trimmedNightly[k] = state.nightlySavedByKey[k];
    const toStore: AiGeneratorState = {
      ...state,
      nightlySavedByKey: trimmedNightly,
      history: state.history.slice(0, MAX_HISTORY_ENTRIES),
    };
    localStorage.setItem(AI_GEN_STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function isNightWindow(now = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 22 || hour < 6;
}

export function getNightKey(now = new Date()): string {
  const d = new Date(now.getTime());
  if (d.getHours() < 6) {
    d.setDate(d.getDate() - 1);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTonightSavedCount(state: AiGeneratorState, now = new Date()): number {
  const key = getNightKey(now);
  return state.nightlySavedByKey[key] || 0;
}

export function resolveAiDisplayStatus(
  state: AiGeneratorState,
  isOnline: boolean,
  isRunning: boolean,
  nowMs = Date.now()
): 'ready' | 'quota' | 'pause' | 'running' | 'error' {
  if (isRunning) return 'running';
  if (!isOnline) return 'pause';
  const nightKey = getNightKey(new Date(nowMs));
  const nightStoppedNow =
    isNightWindow(new Date(nowMs)) && state.nightlyStoppedDateKey === nightKey;
  if (state.quotaCooldownUntilMs > nowMs || nightStoppedNow) {
    return 'quota';
  }
  if (!state.nightlyEnabled && !state.appOpenEnabled) {
    return 'pause';
  }
  if (state.lastStatus === 'error') return 'error';
  return 'ready';
}

function timestampToMs(val: unknown): number {
  if (typeof val === 'number') return val;
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: number }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Number.MAX_SAFE_INTEGER;
}

export interface PriorityLessonCandidate {
  lesson: Lesson;
  totalQuestions: number;
  qcuCount: number;
  hasRichContent: boolean;
}

/**
 * Exact 4-tier priority ranking for autonomous generation:
 * 1) Fewest total questions (0 first, counting both published & draft questions)
 * 2) Fewest QCU questions
 * 3) Rich summary/content first (summaryText >= 80 chars or PDF chunked lesson)
 * 4) Oldest lesson (createdAt, then id)
 */
export function rankLessonsForGeneration(
  lessons: Lesson[],
  questions: Question[]
): PriorityLessonCandidate[] {
  const totalMap = new Map<string, number>();
  const qcuMap = new Map<string, number>();

  for (const q of questions) {
    if (!q.lessonId) continue;
    totalMap.set(q.lessonId, (totalMap.get(q.lessonId) || 0) + 1);
    if (q.questionType === 'QCU') {
      qcuMap.set(q.lessonId, (qcuMap.get(q.lessonId) || 0) + 1);
    }
  }

  const published = lessons.filter((l) => !l.visibility || l.visibility === 'public');

  return published
    .map((lesson) => {
      const summaryLen = (lesson.summaryText || '').trim().length;
      const hasRichContent =
        summaryLen >= 80 || Boolean(lesson.chunkCount && lesson.chunkCount > 0) || lesson.contentType === 'pdf';
      return {
        lesson,
        totalQuestions: totalMap.get(lesson.id) || 0,
        qcuCount: qcuMap.get(lesson.id) || 0,
        hasRichContent,
      };
    })
    .sort((a, b) => {
      if (a.totalQuestions !== b.totalQuestions) return a.totalQuestions - b.totalQuestions;
      if (a.qcuCount !== b.qcuCount) return a.qcuCount - b.qcuCount;
      if (a.hasRichContent !== b.hasRichContent) return a.hasRichContent ? -1 : 1;
      const ageDiff = timestampToMs(a.lesson.createdAt) - timestampToMs(b.lesson.createdAt);
      if (ageDiff !== 0) return ageDiff;
      return a.lesson.id.localeCompare(b.lesson.id);
    });
}

export function pickPriorityLesson(
  lessons: Lesson[],
  questions: Question[]
): PriorityLessonCandidate | null {
  const ranked = rankLessonsForGeneration(lessons, questions);
  return ranked[0] || null;
}

export interface RunAiBatchParams {
  trigger: AiTriggerKind;
  user: User;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  targetLessonId?: string;
  prevState: AiGeneratorState;
  onStateChange: (next: AiGeneratorState) => void;
  onBatchSaved: (savedCount: number, asDraft: boolean) => Promise<void>;
}

export const ONLINE_AUTO_INTERVAL_MS = 15 * 60 * 1000; // 15 min cooldown while online

export function isAutoAiEnabled(state: AiGeneratorState): boolean {
  return Boolean(state.appOpenEnabled || state.nightlyEnabled);
}

export function shouldRunAppOpenTrigger(state: AiGeneratorState, nowMs = Date.now()): boolean {
  if (!navigator.onLine) return false;
  if (!isAutoAiEnabled(state)) return false;
  if (state.quotaCooldownUntilMs > nowMs) return false;
  if (state.lastRunMs > 0 && nowMs - state.lastRunMs < AUTO_OPEN_COOLDOWN_MS) return false;
  if (state.lastCheckMs > 0 && nowMs - state.lastCheckMs < AUTO_OPEN_COOLDOWN_MS) return false;
  return true;
}

export function shouldRunNightlyTrigger(state: AiGeneratorState, now = new Date()): boolean {
  if (!navigator.onLine) return false;
  if (!isAutoAiEnabled(state)) return false;
  const nowMs = now.getTime();
  if (state.quotaCooldownUntilMs > nowMs) return false;
  if (state.lastRunMs > 0 && nowMs - state.lastRunMs < ONLINE_AUTO_INTERVAL_MS) return false;
  return true;
}

function appendHistory(prev: AiRunLogEntry[], entry: AiRunLogEntry): AiRunLogEntry[] {
  return [entry, ...prev].slice(0, MAX_HISTORY_ENTRIES);
}

/**
 * Executes one batch of 20 strict QCU questions for the selected or lowest-coverage lesson.
 * ALWAYS saves generated questions as `visibility: 'draft'` so nothing goes live to students
 * without explicit Admin review and publication.
 */
export async function runAiQcuBatch(params: RunAiBatchParams): Promise<AiGeneratorState> {
  const {
    trigger,
    user,
    modules,
    lessons,
    questions,
    targetLessonId,
    prevState,
    onStateChange,
    onBatchSaved,
  } = params;

  const commit = (next: AiGeneratorState): AiGeneratorState => {
    writeAiGeneratorState(next);
    onStateChange(next);
    return next;
  };

  if (!navigator.onLine) {
    return commit({
      ...prevState,
      lastStatus: 'pause',
      lastMessage: 'Hors ligne — génération mise en pause automatiquement.',
      lastStatusAtMs: Date.now(),
    });
  }

  // Include draft questions in coverage + dedupe calculations so batches never overlap drafts
  let allKnownQuestions: Question[] = [...questions];
  try {
    const drafts = await fetchDraftQuestions(300);
    if (drafts.length > 0) {
      const asQuestions: Question[] = drafts.map((d) => ({
        id: d.id,
        moduleId: d.moduleId,
        moduleTitle: d.moduleTitle,
        lessonId: d.lessonId,
        lessonTitle: d.lessonTitle,
        questionType: d.questionType,
        difficulty: 'Moyen',
        prompt: d.prompt,
        options: d.options,
        correctIndices: d.correctIndices,
        explanation: d.explanation,
        visibility: 'draft',
      }));
      allKnownQuestions = [...questions, ...asQuestions];
    }
  } catch {
    // Proceed with published questions cleanly
  }

  const explicitTargetLesson = targetLessonId
    ? lessons.find((l) => l.id === targetLessonId) || null
    : null;
  const target: PriorityLessonCandidate | null = explicitTargetLesson
    ? {
        lesson: explicitTargetLesson,
        totalQuestions: allKnownQuestions.filter((q) => q.lessonId === explicitTargetLesson.id).length,
        qcuCount: allKnownQuestions.filter(
          (q) => q.lessonId === explicitTargetLesson.id && q.questionType === 'QCU'
        ).length,
        hasRichContent: Boolean((explicitTargetLesson.summaryText || '').trim().length >= 80),
      }
    : pickPriorityLesson(lessons, allKnownQuestions);

  if (!target) {
    return commit({
      ...prevState,
      lastStatus: 'pause',
      lastMessage: 'Aucune leçon publiée disponible pour la génération.',
      lastStatusAtMs: Date.now(),
    });
  }

  const now = new Date();
  const nowMs = now.getTime();
  const nightKey = getNightKey(now);
  const targetModule =
    modules.find((m) => m.id === target.lesson.moduleId) || modules[0] || undefined;

  let workingState = commit({
    ...prevState,
    lastCheckMs: nowMs,
    lastStatus: 'running',
    lastMessage: `Génération de ${BATCH_SIZE} QCU (brouillon) pour « ${target.lesson.title} »…`,
    lastStatusAtMs: nowMs,
  });

  // Pass up to 60 existing (published + draft) prompts from that lesson to Gemini to avoid repetition
  const lessonPrompts = allKnownQuestions
    .filter((q) => q.lessonId === target.lesson.id)
    .map((q) => q.prompt)
    .slice(0, 60);

  let lessonContent = (target.lesson.summaryText || '').trim().slice(0, 6000);
  if (
    lessonContent.length < 120 &&
    (target.lesson.contentType === 'pdf' || (target.lesson.chunkCount && target.lesson.chunkCount > 0))
  ) {
    try {
      const extractedText = await Promise.race([
        (async () => {
          const pdfRes = await loadLessonPdfBytes(target.lesson);
          if (pdfRes.bytes && pdfRes.bytes.byteLength > 200) {
            const extracted = await extractPdfTextSample(pdfRes.bytes, 4, 6000);
            return extracted.text.trim();
          }
          return '';
        })(),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 7000)),
      ]);
      if (extractedText.length > lessonContent.length) {
        lessonContent = extractedText.slice(0, 6000);
      }
    } catch {
      // Fallback gracefully to summary/title
    }
  }

  const fetchController = new AbortController();
  const fetchTimer = window.setTimeout(() => fetchController.abort(), 45_000);

  try {
    const idToken = await user.getIdToken();
    const response = await fetch('/api/gemini/generate-qcu', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        moduleTitle: targetModule?.title || target.lesson.moduleTitle || 'IPS1 UM6SS',
        lessonTitle: target.lesson.title,
        lessonContent,
        existingPrompts: lessonPrompts,
        count: BATCH_SIZE,
      }),
      signal: fetchController.signal,
    });
    window.clearTimeout(fetchTimer);

    const data = (await response.json().catch(() => ({}))) as {
      questions?: unknown[];
      error?: string;
      isQuota?: boolean;
      missingKey?: boolean;
    };

    if (response.status === 429 || data.isQuota) {
      const cooldownUntil = nowMs + QUOTA_COOLDOWN_MS;
      const entry: AiRunLogEntry = {
        id: `ai_${nowMs}`,
        atMs: nowMs,
        trigger,
        lessonId: target.lesson.id,
        lessonTitle: target.lesson.title,
        savedCount: 0,
        duplicatesSkipped: 0,
        qualitySkipped: 0,
        status: 'quota',
        note: trigger === 'nightly' ? 'Pause jusqu’à 22h00' : 'Pause quota 1h',
      };
      workingState = commit({
        ...workingState,
        lastRunMs: nowMs,
        quotaCooldownUntilMs: cooldownUntil,
        nightlyStoppedDateKey: isNightWindow(now) ? nightKey : workingState.nightlyStoppedDateKey,
        lastStatus: 'quota',
        lastMessage: isNightWindow(now)
          ? 'Quota Gemini atteint — pause propre pour cette nuit (reprise à 22h00).'
          : 'Quota Gemini atteint — pause automatique d’1 heure.',
        lastStatusAtMs: nowMs,
        history: appendHistory(workingState.history, entry),
      });
      return workingState;
    }

    if (!response.ok) {
      const errMsg =
        data.error ||
        (response.status === 404
          ? 'Serveur IA absent sur cet hébergement (404). Ouvrez le lien principal de l’app ou vérifiez la fonction /api.'
          : `Erreur serveur IA (${response.status}).`);
      const entry: AiRunLogEntry = {
        id: `ai_${nowMs}`,
        atMs: nowMs,
        trigger,
        lessonId: target.lesson.id,
        lessonTitle: target.lesson.title,
        savedCount: 0,
        duplicatesSkipped: 0,
        qualitySkipped: 0,
        status: 'error',
        note: data.missingKey ? 'Clé serveur absente' : errMsg.slice(0, 60),
      };
      return commit({
        ...workingState,
        lastRunMs: nowMs,
        lastStatus: 'error',
        lastMessage: errMsg,
        lastStatusAtMs: nowMs,
        history: appendHistory(workingState.history, entry),
      });
    }

    const rawItems = Array.isArray(data.questions)
      ? data.questions
          .filter(
            (item): item is Record<string, unknown> =>
              Boolean(item && typeof item === 'object' && !Array.isArray(item))
          )
          .map((item) => ({
            ...item,
            questionType: 'QCU',
            moduleId: targetModule?.id || target.lesson.moduleId,
            moduleTitle: targetModule?.title || target.lesson.moduleTitle || '',
            lessonId: target.lesson.id,
            lessonTitle: target.lesson.title,
          }))
      : [];

    const validated = validateAndDedupeQuestions({
      rawItems,
      existingQuestions: allKnownQuestions,
      modules,
      lessons,
      fallbackModule: targetModule,
      fallbackLesson: target.lesson,
      source: 'ai',
    });

    if (validated.accepted.length === 0) {
      const entry: AiRunLogEntry = {
        id: `ai_${nowMs}`,
        atMs: nowMs,
        trigger,
        lessonId: target.lesson.id,
        lessonTitle: target.lesson.title,
        savedCount: 0,
        duplicatesSkipped: validated.duplicateCount,
        qualitySkipped: validated.invalidCount,
        status: 'ok',
        note: 'Aucun QCU retenu',
      };
      return commit({
        ...workingState,
        lastRunMs: nowMs,
        quotaCooldownUntilMs: 0,
        nightlyStoppedDateKey: null,
        lastStatus: 'ready',
        lastMessage: `Lot filtré sur « ${target.lesson.title} » : 0 retenu (${validated.duplicateCount} doublon(s), ${validated.invalidCount} qualité).`,
        lastStatusAtMs: nowMs,
        history: appendHistory(workingState.history, entry),
      });
    }

    // ALWAYS save AI-generated batches as drafts so nothing is published to students automatically!
    const saved = await importQuestionsBatch(validated.accepted, user.uid, {
      visibility: 'draft',
    });
    const updatedNightlyMap = { ...workingState.nightlySavedByKey };
    if (trigger === 'nightly' || isNightWindow(now)) {
      updatedNightlyMap[nightKey] = (updatedNightlyMap[nightKey] || 0) + saved.count;
    }

    const entry: AiRunLogEntry = {
      id: `ai_${nowMs}`,
      atMs: nowMs,
      trigger,
      lessonId: target.lesson.id,
      lessonTitle: target.lesson.title,
      savedCount: saved.count,
      duplicatesSkipped: validated.duplicateCount,
      qualitySkipped: validated.invalidCount,
      status: 'ok',
      note: 'Brouillon',
    };

    workingState = commit({
      ...workingState,
      lastRunMs: nowMs,
      quotaCooldownUntilMs: 0,
      nightlyStoppedDateKey: null,
      nightlySavedByKey: updatedNightlyMap,
      successBatchesCount: workingState.successBatchesCount + 1,
      lastStatus: 'ready',
      lastMessage: `+${saved.count} QCU enregistrés en attente pour « ${target.lesson.title} ».`,
      lastStatusAtMs: nowMs,
      history: appendHistory(workingState.history, entry),
    });

    await onBatchSaved(saved.count, true);
    return workingState;
  } catch (err) {
    window.clearTimeout(fetchTimer);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isQuota = /429|resource-exhausted|quota/i.test(rawMsg);
    const friendly = isAbort
      ? 'Délai dépassé — vérifiez la connexion et réessayez.'
      : isQuota
      ? 'Quota atteint — pause automatique activée.'
      : formatFriendlyFirestoreError(err);

    const entry: AiRunLogEntry = {
      id: `ai_${nowMs}`,
      atMs: nowMs,
      trigger,
      lessonId: target.lesson.id,
      lessonTitle: target.lesson.title,
      savedCount: 0,
      duplicatesSkipped: 0,
      qualitySkipped: 0,
      status: isQuota ? 'quota' : 'error',
      note: friendly.slice(0, 60),
    };

    return commit({
      ...workingState,
      lastRunMs: nowMs,
      quotaCooldownUntilMs: isQuota ? nowMs + QUOTA_COOLDOWN_MS : workingState.quotaCooldownUntilMs,
      nightlyStoppedDateKey:
        isQuota && isNightWindow(now) ? nightKey : workingState.nightlyStoppedDateKey,
      lastStatus: isQuota ? 'quota' : 'error',
      lastMessage: friendly,
      lastStatusAtMs: nowMs,
      history: appendHistory(workingState.history, entry),
    });
  }
}
