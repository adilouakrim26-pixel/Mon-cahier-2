import type { ActiveQuizSession, AttemptRecord, Lesson, Question } from '../types';

export interface ActiveQuizDraft {
  session: ActiveQuizSession;
  answers: Record<string, number[]>;
  idkIds: string[];
  updatedAt: number;
}

export interface LessonPageProgress {
  page: number;
  numPages: number;
  pagesViewed?: number[];
  lastTab?: 'pdf' | 'summary';
  updatedAt: number;
}

export interface MistakeEntry {
  questionId: string;
  conceptKey?: string;
  lessonId?: string;
  lessonTitle?: string;
  moduleId?: string;
  moduleTitle?: string;
  streakCorrect: number;
  wrongCount: number;
  lastReason: 'wrong' | 'idk';
  updatedAt: number;
}

export interface ReaderPrefs {
  zoom: number;
  fitMode: 'page' | 'width';
  nightPdf: boolean;
}

export interface ExercisePrefs {
  count: number;
  format: 'QCU' | 'QCM' | 'Mixte';
}

export interface PolycopPrefs {
  ecoBw: boolean;
  includeQuotePage: boolean;
  quoteText: string;
}

export interface RecentItem {
  kind: 'module' | 'lesson' | 'quiz';
  id: string;
  title: string;
  subtitle?: string;
  ts: number;
}

export interface PageBookmark {
  id: string;
  kind: 'page';
  lessonId: string;
  lessonTitle: string;
  moduleId?: string;
  moduleTitle?: string;
  page: number;
  createdAt: number;
}

export interface QuestionBookmark {
  id: string;
  kind: 'question';
  questionId: string;
  prompt: string;
  lessonId?: string;
  lessonTitle?: string;
  moduleId?: string;
  moduleTitle?: string;
  createdAt: number;
}

export type BookmarkEntry = PageBookmark | QuestionBookmark;

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota
  }
}

function removeKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function uidPart(uid: string): string {
  return uid || 'anon';
}

/* ── 1) Active Incomplete Quiz Session ──────────────────────────────────── */
const activeQuizKey = (uid: string) => `mc_active_quiz_v1_${uidPart(uid)}`;

export function readActiveQuizDraft(uid: string): ActiveQuizDraft | null {
  const data = readJson<ActiveQuizDraft | null>(activeQuizKey(uid), null);
  if (!data || !data.session || !Array.isArray(data.session.questions) || data.session.questions.length === 0) {
    return null;
  }
  return {
    session: data.session,
    answers: data.answers && typeof data.answers === 'object' ? data.answers : {},
    idkIds: Array.isArray(data.idkIds) ? data.idkIds : [],
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
  };
}

export function saveActiveQuizDraft(uid: string, draft: ActiveQuizDraft): void {
  writeJson(activeQuizKey(uid), draft);
}

export function clearActiveQuizDraft(uid: string): void {
  removeKey(activeQuizKey(uid));
}

/* ── 2) Lesson Reading Page Progress ────────────────────────────────────── */
const lessonPagesKey = (uid: string) => `mc_lesson_pages_v1_${uidPart(uid)}`;

export function readAllLessonPageProgress(uid: string): Record<string, LessonPageProgress> {
  return readJson<Record<string, LessonPageProgress>>(lessonPagesKey(uid), {});
}

export function saveLessonPageProgress(
  uid: string,
  lessonId: string,
  page: number,
  numPages: number,
  lastTab?: 'pdf' | 'summary'
): Record<string, LessonPageProgress> {
  const all = readAllLessonPageProgress(uid);
  const prev = all[lessonId];
  const safePage = Math.max(1, page);
  const safeTotal = Math.max(1, numPages);
  const viewedSet = new Set<number>(Array.isArray(prev?.pagesViewed) ? prev.pagesViewed : []);
  viewedSet.add(safePage);
  const pagesViewed = Array.from(viewedSet)
    .filter((n) => n >= 1 && n <= safeTotal)
    .sort((a, b) => a - b)
    .slice(0, 400);

  all[lessonId] = {
    page: safePage,
    numPages: safeTotal,
    pagesViewed,
    lastTab: lastTab || prev?.lastTab,
    updatedAt: Date.now(),
  };
  writeJson(lessonPagesKey(uid), all);
  return all;
}

/* ── 3) Mistakes Bank ("أخطائي") — concept-grouped & progressive softening ── */
const mistakesKey = (uid: string) => `mc_mistakes_v1_${uidPart(uid)}`;

const CONCEPT_STOP_WORDS = new Set([
  'quel', 'quelle', 'quels', 'quelles', 'dans', 'pour', 'avec', 'sans', 'chez',
  'etre', 'avoir', 'sont', 'est', 'une', 'des', 'les', 'qui', 'que', 'par',
  'sur', 'sous', 'entre', 'tout', 'tous', 'plus', 'moins', 'concernant',
]);

export function computeQuestionConceptKey(q: Pick<Question, 'prompt' | 'lessonId' | 'moduleId'>): string {
  const scope = q.lessonId || q.moduleId || 'gen';
  const tokens = (q.prompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !CONCEPT_STOP_WORDS.has(t));
  const uniqueTwo = Array.from(new Set(tokens)).slice(0, 2);
  return `${scope}::${uniqueTwo.join('_') || 'core'}`;
}

export function readMistakes(uid: string): Record<string, MistakeEntry> {
  return readJson<Record<string, MistakeEntry>>(mistakesKey(uid), {});
}

export function recordMistakeResults(
  uid: string,
  params: {
    questions: Question[];
    outcomes: Record<string, 'exact' | 'wrong' | 'skipped' | 'idk'>;
    isMistakeReview: boolean;
  }
): Record<string, MistakeEntry> {
  const all = { ...readMistakes(uid) };
  const now = Date.now();
  const masteredConceptKeys = new Set<string>();

  for (const q of params.questions) {
    const outcome = params.outcomes[q.id];
    const conceptKey = computeQuestionConceptKey(q);
    if (outcome === 'wrong' || outcome === 'idk') {
      const prev = all[q.id];
      all[q.id] = {
        questionId: q.id,
        conceptKey,
        lessonId: q.lessonId,
        lessonTitle: q.lessonTitle,
        moduleId: q.moduleId,
        moduleTitle: q.moduleTitle,
        streakCorrect: 0,
        wrongCount: (prev?.wrongCount || 0) + 1,
        lastReason: outcome === 'idk' ? 'idk' : 'wrong',
        updatedAt: now,
      };
    } else if (outcome === 'exact') {
      if (params.isMistakeReview && all[q.id]) {
        const nextStreak = all[q.id].streakCorrect + 1;
        if (nextStreak >= 2) {
          delete all[q.id]; // Mastered after 2 exact answers in review!
        } else {
          all[q.id] = {
            ...all[q.id],
            conceptKey: all[q.id].conceptKey || conceptKey,
            streakCorrect: nextStreak,
            updatedAt: now,
          };
        }
      } else {
        // Answering another question on the same concept right helps soften sibling mistakes
        masteredConceptKeys.add(conceptKey);
      }
    }
  }

  if (masteredConceptKeys.size > 0) {
    for (const [qId, entry] of Object.entries(all)) {
      if (!entry.conceptKey || !masteredConceptKeys.has(entry.conceptKey)) continue;
      if (params.questions.some((q) => q.id === qId && params.outcomes[q.id] !== 'exact')) continue;
      const nextStreak = entry.streakCorrect + 1;
      if (nextStreak >= 2) {
        delete all[qId];
      } else {
        all[qId] = { ...entry, streakCorrect: nextStreak, updatedAt: now };
      }
    }
  }

  writeJson(mistakesKey(uid), all);
  return all;
}

/* ── 4) Seen Questions Coverage & Prioritized Sampling ──────────────────── */
const seenKey = (uid: string) => `mc_seen_questions_v1_${uidPart(uid)}`;

export function readSeenQuestionCounts(uid: string): Record<string, number> {
  return readJson<Record<string, number>>(seenKey(uid), {});
}

export function markQuestionsSeen(uid: string, questionIds: string[]): Record<string, number> {
  const all = { ...readSeenQuestionCounts(uid) };
  for (const id of new Set(questionIds)) {
    all[id] = (all[id] || 0) + 1;
  }
  writeJson(seenKey(uid), all);
  return all;
}

/**
 * Picks up to `count` unique questions prioritizing UNSEEN questions first,
 * then least-seen, shuffling randomly within each exposure tier.
 */
export function prioritizeQuestions(
  pool: Question[],
  seenCounts: Record<string, number>,
  count: number
): Question[] {
  const uniqueMap = new Map<string, Question>();
  for (const q of pool) {
    if (!uniqueMap.has(q.id)) uniqueMap.set(q.id, q);
  }
  const unique = Array.from(uniqueMap.values());
  const byCount = new Map<number, Question[]>();
  for (const q of unique) {
    const c = seenCounts[q.id] || 0;
    const list = byCount.get(c) || [];
    list.push(q);
    byCount.set(c, list);
  }
  const sortedTiers = Array.from(byCount.keys()).sort((a, b) => a - b);
  const ordered: Question[] = [];
  for (const tier of sortedTiers) {
    const bucket = byCount.get(tier)!;
    // Fisher-Yates shuffle within tier
    for (let i = bucket.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bucket[i], bucket[j]] = [bucket[j], bucket[i]];
    }
    ordered.push(...bucket);
  }
  return ordered.slice(0, Math.max(0, count));
}

/* ── 4b) Correctly Answered / Mastered Question Memory (No-Repeat Smart Sampling) ─ */
const masteredKey = (uid: string) => `mc_mastered_questions_v1_${uidPart(uid)}`;

export function readMasteredQuestionIds(uid: string): string[] {
  const raw = readJson<string[]>(masteredKey(uid), []);
  return Array.isArray(raw) ? raw : [];
}

export function updateMasteredQuestionsFromOutcomes(
  uid: string,
  outcomes: Record<string, 'exact' | 'wrong' | 'skipped' | 'idk'>
): string[] {
  const set = new Set(readMasteredQuestionIds(uid));
  for (const [qId, outcome] of Object.entries(outcomes)) {
    if (outcome === 'exact') {
      set.add(qId);
    } else if (outcome === 'wrong' || outcome === 'idk') {
      // Wrong questions become eligible again in future sessions!
      set.delete(qId);
    }
  }
  const next = Array.from(set).slice(-5000);
  writeJson(masteredKey(uid), next);
  return next;
}

/**
 * Smart selector requested by the user:
 * 1) Never-seen questions first (shuffled)
 * 2) Previously WRONG / IDK questions next (shuffled)
 * 3) Previously CORRECT (mastered) questions LAST (only if needed to hit count)
 */
export function selectSmartQuestions(
  pool: Question[],
  seenCounts: Record<string, number>,
  masteredIds: ReadonlySet<string>,
  wrongIds: ReadonlySet<string>,
  count: number
): { questions: Question[]; reusedCorrectCount: number } {
  const uniqueMap = new Map<string, Question>();
  for (const q of pool) {
    if (!uniqueMap.has(q.id)) uniqueMap.set(q.id, q);
  }
  const unique = Array.from(uniqueMap.values());

  const shuffle = (arr: Question[]) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const tierNew: Question[] = [];
  const tierWrong: Question[] = [];
  const tierSeenNotMastered: Question[] = [];
  const tierMastered: Question[] = [];

  for (const q of unique) {
    if (wrongIds.has(q.id)) {
      tierWrong.push(q);
    } else if (masteredIds.has(q.id)) {
      tierMastered.push(q);
    } else if (!seenCounts[q.id]) {
      tierNew.push(q);
    } else {
      tierSeenNotMastered.push(q);
    }
  }

  const ordered = [
    ...shuffle(tierNew),
    ...shuffle(tierWrong),
    ...shuffle(tierSeenNotMastered),
    ...shuffle(tierMastered),
  ];

  const picked = ordered.slice(0, Math.max(0, count));
  const reusedCorrectCount = picked.filter((q) => masteredIds.has(q.id) && !wrongIds.has(q.id)).length;
  return { questions: picked, reusedCorrectCount };
}

/* ── 5) Recent Items (max 5) ────────────────────────────────────────────── */
const recentKey = (uid: string) => `mc_recent_items_v1_${uidPart(uid)}`;

export function readRecentItems(uid: string): RecentItem[] {
  const list = readJson<RecentItem[]>(recentKey(uid), []);
  return Array.isArray(list) ? list.slice(0, 5) : [];
}

export function pushRecentItem(
  uid: string,
  item: Omit<RecentItem, 'ts'>
): RecentItem[] {
  const prev = readRecentItems(uid).filter(
    (x) => !(x.kind === item.kind && x.id === item.id)
  );
  const next = [{ ...item, ts: Date.now() }, ...prev].slice(0, 5);
  writeJson(recentKey(uid), next);
  return next;
}

/* ── 6) Pinned Modules ──────────────────────────────────────────────────── */
const pinnedKey = (uid: string) => `mc_pinned_modules_v1_${uidPart(uid)}`;

export function readPinnedModuleIds(uid: string): string[] {
  const list = readJson<string[]>(pinnedKey(uid), []);
  return Array.isArray(list) ? list : [];
}

export function togglePinnedModuleId(uid: string, moduleId: string): string[] {
  const prev = readPinnedModuleIds(uid);
  const next = prev.includes(moduleId)
    ? prev.filter((id) => id !== moduleId)
    : [moduleId, ...prev];
  writeJson(pinnedKey(uid), next);
  return next;
}

/* ── 7) Dismissed Daily Review Suggestions ──────────────────────────────── */
const dismissedKey = (uid: string) => `mc_dismissed_reviews_v1_${uidPart(uid)}`;

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function readDismissedReviewsToday(uid: string): Set<string> {
  const map = readJson<Record<string, string>>(dismissedKey(uid), {});
  const today = todayIso();
  const out = new Set<string>();
  for (const [lessonId, date] of Object.entries(map)) {
    if (date === today) out.add(lessonId);
  }
  return out;
}

export function dismissReviewToday(uid: string, lessonId: string): Set<string> {
  const today = todayIso();
  const map = readJson<Record<string, string>>(dismissedKey(uid), {});
  const nextMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    if (v === today) nextMap[k] = v;
  }
  nextMap[lessonId] = today;
  writeJson(dismissedKey(uid), nextMap);
  return new Set(Object.keys(nextMap));
}

/* ── 8) Bookmarks (Saved Pages & Questions) ─────────────────────────────── */
const bookmarksKey = (uid: string) => `mc_bookmarks_v1_${uidPart(uid)}`;

export function readBookmarks(uid: string): BookmarkEntry[] {
  const list = readJson<BookmarkEntry[]>(bookmarksKey(uid), []);
  return Array.isArray(list) ? list : [];
}

export function togglePageBookmark(
  uid: string,
  entry: Omit<PageBookmark, 'id' | 'kind' | 'createdAt'>
): { list: BookmarkEntry[]; added: boolean } {
  const id = `page_${entry.lessonId}_p${entry.page}`;
  const prev = readBookmarks(uid);
  const exists = prev.some((b) => b.id === id);
  const list = exists
    ? prev.filter((b) => b.id !== id)
    : [{ ...entry, id, kind: 'page' as const, createdAt: Date.now() }, ...prev];
  writeJson(bookmarksKey(uid), list);
  return { list, added: !exists };
}

export function toggleQuestionBookmark(
  uid: string,
  entry: Omit<QuestionBookmark, 'id' | 'kind' | 'createdAt'>
): { list: BookmarkEntry[]; added: boolean } {
  const id = `q_${entry.questionId}`;
  const prev = readBookmarks(uid);
  const exists = prev.some((b) => b.id === id);
  const list = exists
    ? prev.filter((b) => b.id !== id)
    : [{ ...entry, id, kind: 'question' as const, createdAt: Date.now() }, ...prev];
  writeJson(bookmarksKey(uid), list);
  return { list, added: !exists };
}

export function removeBookmarkById(uid: string, id: string): BookmarkEntry[] {
  const list = readBookmarks(uid).filter((b) => b.id !== id);
  writeJson(bookmarksKey(uid), list);
  return list;
}

/* ── 9) Onboarding Guide Seen ───────────────────────────────────────────── */
const onboardingKey = (uid: string) => `mc_onboarding_seen_v1_${uidPart(uid)}`;

export function readOnboardingSeen(uid: string): boolean {
  try {
    return localStorage.getItem(onboardingKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(uid: string): void {
  try {
    localStorage.setItem(onboardingKey(uid), '1');
  } catch {
    // ignore
  }
}

/* ── 10) Darija Sub-Labels Toggle ───────────────────────────────────────── */
const DARIJA_KEY = 'mc_darija_labels_v1';

export function readDarijaLabelsEnabled(): boolean {
  try {
    return localStorage.getItem(DARIJA_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveDarijaLabelsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(DARIJA_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

/* ── 11) Pending Offline Sync Dirty Flag ────────────────────────────────── */
const dirtyKey = (uid: string) => `mc_pending_sync_v1_${uidPart(uid)}`;

export function readPendingSync(uid: string): boolean {
  try {
    return localStorage.getItem(dirtyKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function setPendingSync(uid: string, dirty: boolean): void {
  try {
    if (dirty) localStorage.setItem(dirtyKey(uid), '1');
    else localStorage.removeItem(dirtyKey(uid));
  } catch {
    // ignore
  }
}

/* ── 12) Persisted Reader, Exercise & Polycop Student Preferences ──────── */
const readerPrefsKey = (uid: string) => `mc_reader_prefs_v1_${uidPart(uid)}`;
const exercisePrefsKey = (uid: string) => `mc_exercise_prefs_v1_${uidPart(uid)}`;
const polycopPrefsKey = (uid: string) => `mc_polycop_prefs_v1_${uidPart(uid)}`;

export function readReaderPrefs(uid: string): ReaderPrefs {
  const raw = readJson<Partial<ReaderPrefs>>(readerPrefsKey(uid), {});
  const zoom =
    typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)
      ? Math.max(0.75, Math.min(2.8, raw.zoom))
      : 1;
  const fitMode = raw.fitMode === 'width' ? 'width' : 'page';
  const nightPdf = Boolean(raw.nightPdf);
  return { zoom, fitMode, nightPdf };
}

export function saveReaderPrefs(uid: string, prefs: ReaderPrefs): void {
  writeJson(readerPrefsKey(uid), prefs);
}

export function readExercisePrefs(uid: string): ExercisePrefs {
  const raw = readJson<Partial<ExercisePrefs>>(exercisePrefsKey(uid), {});
  const count =
    typeof raw.count === 'number' && raw.count >= 1 && raw.count <= 100
      ? Math.round(raw.count)
      : 20;
  const format =
    raw.format === 'QCU' || raw.format === 'QCM' || raw.format === 'Mixte'
      ? raw.format
      : 'Mixte';
  return { count, format };
}

export function saveExercisePrefs(uid: string, prefs: ExercisePrefs): void {
  writeJson(exercisePrefsKey(uid), prefs);
}

export function readPolycopPrefs(uid: string): PolycopPrefs {
  const raw = readJson<Partial<PolycopPrefs>>(polycopPrefsKey(uid), {});
  return {
    ecoBw: false,
    includeQuotePage: raw.includeQuotePage !== undefined ? Boolean(raw.includeQuotePage) : true,
    quoteText: typeof raw.quoteText === 'string' ? raw.quoteText : '',
  };
}

export function savePolycopPrefs(uid: string, prefs: PolycopPrefs): void {
  writeJson(polycopPrefsKey(uid), prefs);
}

export interface SharedQuizProgressEntry {
  status: 'paused' | 'completed';
  answers: Record<string, number[]>;
  idkIds: string[];
  answeredCount: number;
  total: number;
  score?: number;
  grade20?: string;
  updatedAt: number;
}

const sharedQuizProgressKey = (uid: string) => `mc_shared_quiz_progress_v1_${uid}`;

export function readSharedQuizProgressMap(uid: string): Record<string, SharedQuizProgressEntry> {
  if (!uid) return {};
  return readJson<Record<string, SharedQuizProgressEntry>>(sharedQuizProgressKey(uid), {});
}

export function saveSharedQuizProgressEntry(
  uid: string,
  sharedQuizId: string,
  entry: SharedQuizProgressEntry
): Record<string, SharedQuizProgressEntry> {
  if (!uid || !sharedQuizId) return readSharedQuizProgressMap(uid);
  const current = readSharedQuizProgressMap(uid);
  const next = { ...current, [sharedQuizId]: entry };
  writeJson(sharedQuizProgressKey(uid), next);
  return next;
}

export function clearAllStudentLocalState(uid: string): void {
  const keys = [
    activeQuizKey(uid),
    sharedQuizProgressKey(uid),
    lessonPagesKey(uid),
    mistakesKey(uid),
    seenKey(uid),
    masteredKey(uid),
    recentKey(uid),
    pinnedKey(uid),
    dismissedKey(uid),
    bookmarksKey(uid),
    onboardingKey(uid),
    dirtyKey(uid),
    readerPrefsKey(uid),
    exercisePrefsKey(uid),
    polycopPrefsKey(uid),
    `mc_recent_searches_v1_${uidPart(uid)}`,
  ];
  for (const key of keys) {
    removeKey(key);
  }
}

/* ── 12) Smart Daily Review Suggestions (max 3 lessons) ─────────────────── */
export interface DailyReviewSuggestion {
  lesson: Lesson;
  reason: string;
  score: number;
  questionCount: number;
}

export function computeDailyReviewSuggestions(params: {
  lessons: Lesson[];
  questions: Question[];
  attempts: AttemptRecord[];
  mistakes: Record<string, MistakeEntry>;
  dismissedToday: Set<string>;
}): DailyReviewSuggestion[] {
  const { lessons, questions, attempts, mistakes, dismissedToday } = params;
  const qCountByLesson = new Map<string, number>();
  for (const q of questions) {
    if (q.lessonId && q.options.length >= 2 && q.correctIndices.length >= 1) {
      qCountByLesson.set(q.lessonId, (qCountByLesson.get(q.lessonId) || 0) + 1);
    }
  }

  const mistakesByLesson = new Map<string, number>();
  for (const m of Object.values(mistakes)) {
    if (m.lessonId) mistakesByLesson.set(m.lessonId, (mistakesByLesson.get(m.lessonId) || 0) + 1);
  }

  const lastAttemptByLesson = new Map<string, { pct: number; ts: number }>();
  for (const att of attempts) {
    if (!att.lessonId) continue;
    const raw = att.createdAt;
    const ts =
      typeof raw === 'number'
        ? raw
        : raw && typeof raw === 'object' && 'toMillis' in raw && typeof (raw as { toMillis: () => number }).toMillis === 'function'
        ? (raw as { toMillis: () => number }).toMillis()
        : 0;
    const prev = lastAttemptByLesson.get(att.lessonId);
    if (!prev || ts >= prev.ts) {
      lastAttemptByLesson.set(att.lessonId, {
        pct: att.total > 0 ? Math.round((att.score / att.total) * 100) : 0,
        ts,
      });
    }
  }

  const candidates: DailyReviewSuggestion[] = [];
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  for (const lesson of lessons) {
    if (dismissedToday.has(lesson.id)) continue;
    const qCount = qCountByLesson.get(lesson.id) || 0;
    if (qCount === 0) continue;

    const mCount = mistakesByLesson.get(lesson.id) || 0;
    const lastAtt = lastAttemptByLesson.get(lesson.id);

    let priority = 0;
    let reason = '';

    if (mCount > 0) {
      priority = 100 + mCount * 10;
      reason = mCount === 1 ? '1 erreur à revoir' : `${mCount} erreurs à revoir`;
    } else if (lastAtt && lastAtt.pct < 60) {
      priority = 80 + (60 - lastAtt.pct);
      reason = `Dernière note : ${Math.round((lastAtt.pct / 100) * 20)}/20`;
    } else if (lastAtt && lastAtt.ts > 0 && now - lastAtt.ts >= 7 * DAY_MS) {
      const days = Math.floor((now - lastAtt.ts) / DAY_MS);
      priority = 50 + Math.min(days, 30);
      reason = `Non révisé depuis ${days} jours`;
    } else if (!lastAtt) {
      priority = 10;
      reason = 'À découvrir';
    }

    if (priority > 0) {
      candidates.push({ lesson, reason, score: priority, questionCount: qCount });
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 3);
}

/**
 * Computes human-friendly byte size estimate for a lesson download or module batch.
 */
export function estimateLessonBytes(lesson: Lesson): number {
  if (typeof lesson.sizeBytes === 'number' && lesson.sizeBytes > 0) return lesson.sizeBytes;
  if (typeof lesson.chunkCount === 'number' && lesson.chunkCount > 0) return lesson.chunkCount * 380_000;
  if (typeof lesson.pageCount === 'number' && lesson.pageCount > 0) return lesson.pageCount * 110_000;
  return 250_000;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `≈ ${Math.max(50, Math.round(bytes / 1024))} Ko`;
  return `≈ ${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}
