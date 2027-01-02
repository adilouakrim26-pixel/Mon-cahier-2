import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  arrayUnion,
  arrayRemove,
  where,
  writeBatch,
  orderBy,
  type QuerySnapshot,
  type DocumentData,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { detectReadableDeviceLabel, readLocalStudySeconds } from './deviceTelemetry';
import { clearQuotaBackoff, setQuotaBackoff } from './localCache';
import { formatCleanExplanation } from './questionQuality';
import { DEFAULT_TRACK, normalizeTrack } from './tracks';
import {
  computeInitials,
  safeNumberArray,
  safeStringArray,
  safeText,
  sanitizeExternalUrl,
} from './sanitize';
import type {
  AppConfigSync,
  AttemptRecord,
  AttemptSource,
  ContentType,
  CourseModule,
  Difficulty,
  ExamDef,
  Lesson,
  Question,
  QuestionSource,
  QuestionType,
  QuizDef,
  UserProfile,
} from '../types';

function mapModule(id: string, data: Record<string, unknown>): CourseModule {
  return {
    id,
    code: safeText(data.code || data.shortCode, id.toUpperCase().slice(0, 6)),
    title: safeText(data.title || data.name, 'Module sans titre'),
    shortTitle: safeText(data.shortTitle || data.shortName) || undefined,
    subtitle: safeText(data.subtitle || data.description) || undefined,
    artworkKey: safeText(data.artworkKey || data.iconKey) || undefined,
    keywords: safeStringArray(data.keywords),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : Number(data.sortOrder) || 999,
    visibility: safeText(data.visibility, 'public'),
  };
}

function mapLesson(id: string, data: Record<string, unknown>): Lesson {
  const fileName = safeText(data.fileName || data.filename);
  const rawType = safeText(data.contentType || data.type, 'summary').toLowerCase();
  const chunkCountVal =
    typeof data.chunkCount === 'number' ? data.chunkCount : Number(data.chunkCount) || 0;

  const contentType: ContentType =
    rawType.includes('pdf') ||
    fileName.toLowerCase().endsWith('.pdf') ||
    chunkCountVal > 0
      ? 'pdf'
      : rawType === 'markdown' || rawType === 'md'
      ? 'markdown'
      : 'summary';

  const rawSummary = safeText(
    data.summaryText ||
      data.summary ||
      data.lessonSummary ||
      data.resumeText ||
      data.resume ||
      data.extractedText ||
      data.markdown ||
      data.markdownText ||
      data.content ||
      data.contentText ||
      data.textContent ||
      data.lessonText ||
      data.fullText ||
      data.body ||
      data.bodyText ||
      data.text ||
      data.notes
  );

  let rawUrl = safeText(
    data.driveUrl ||
      data.driveLink ||
      data.pdfUrl ||
      data.pdfLink ||
      data.fileUrl ||
      data.fileLink ||
      data.downloadUrl ||
      data.storageUrl ||
      data.documentUrl ||
      data.sourceUrl ||
      data.externalUrl ||
      data.url ||
      data.link
  );

  // If Android stores only a Google Drive file ID instead of a full URL
  const driveFileId = safeText(data.driveFileId || data.gdriveId || data.fileId).trim();
  if (!rawUrl && driveFileId && /^[a-zA-Z0-9_-]{12,}$/.test(driveFileId)) {
    rawUrl = `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/preview`;
  }

  const safeUrl = sanitizeExternalUrl(rawUrl) || undefined;

  return {
    id,
    moduleId: safeText(data.moduleId || data.moduleCode),
    moduleTitle: safeText(data.moduleTitle || data.moduleName) || undefined,
    title: safeText(data.title || data.name, 'Leçon sans titre'),
    fileName: fileName || undefined,
    contentType: safeUrl && !rawSummary ? 'pdf' : contentType,
    summaryText: rawSummary || undefined,
    driveUrl: safeUrl,
    pageCount: typeof data.pageCount === 'number' ? data.pageCount : Number(data.pageCount) || undefined,
    chunkCount: chunkCountVal > 0 ? chunkCountVal : undefined,
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : Number(data.sizeBytes) || undefined,
    sourceType: safeText(data.sourceType) || undefined,
    keywords: safeStringArray(data.keywords),
    manualTitle: Boolean(data.manualTitle) || undefined,
    sortOrder: typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder) ? data.sortOrder : undefined,
    visibility: safeText(data.visibility, 'public'),
    createdAt: data.createdAt,
    debugFieldKeys: Object.keys(data).sort(),
  };
}

function mapQuestion(id: string, data: Record<string, unknown>): Question {
  const rawQType = safeText(data.questionType || data.type, 'QCU').toUpperCase();
  const questionType: QuestionType = rawQType === 'QCM' ? 'QCM' : 'QCU';

  const rawDiff = safeText(data.difficulty, 'Moyen');
  const difficulty: Difficulty =
    rawDiff === 'Facile' || rawDiff === 'Difficile' ? rawDiff : 'Moyen';

  const rawSource = safeText(data.source, 'builtin').toLowerCase();
  const source: QuestionSource =
    rawSource === 'json' || rawSource === 'ai' ? rawSource : 'builtin';

  const options = safeStringArray(data.options);
  const correctIndices = safeNumberArray(data.correctIndices).filter(
    (idx) => idx >= 0 && idx < options.length
  );

  return {
    id,
    moduleId: safeText(data.moduleId),
    moduleTitle: safeText(data.moduleTitle) || undefined,
    lessonId: safeText(data.lessonId) || undefined,
    lessonTitle: safeText(data.lessonTitle) || undefined,
    questionType,
    difficulty,
    prompt: safeText(data.prompt, 'Question sans énoncé'),
    options,
    correctIndices,
    explanation: safeText(data.explanation) || undefined,
    source,
    createdBy: safeText(data.createdBy) || undefined,
    createdAt: data.createdAt,
    visibility: safeText(data.visibility, 'public'),
  };
}

function mapQuiz(id: string, data: Record<string, unknown>): QuizDef {
  const questionIds = safeStringArray(data.questionIds);
  return {
    id,
    title: safeText(data.title, 'Quiz'),
    moduleId: safeText(data.moduleId) || undefined,
    moduleTitle: safeText(data.moduleTitle) || undefined,
    lessonId: safeText(data.lessonId) || undefined,
    lessonTitle: safeText(data.lessonTitle) || undefined,
    questionType: safeText(data.questionType) || undefined,
    difficulty: safeText(data.difficulty) || undefined,
    questionCount:
      typeof data.questionCount === 'number' ? data.questionCount : questionIds.length,
    source: safeText(data.source) || undefined,
    questionIds,
    visibility: safeText(data.visibility, 'public'),
  };
}

function mapExam(id: string, data: Record<string, unknown>): ExamDef {
  const questionIds = safeStringArray(data.questionIds);
  return {
    id,
    title: safeText(data.title, 'Examen blanc'),
    moduleId: safeText(data.moduleId) || undefined,
    moduleTitle: safeText(data.moduleTitle) || undefined,
    durationMinutes:
      typeof data.durationMinutes === 'number' && data.durationMinutes > 0
        ? data.durationMinutes
        : 30,
    questionCount:
      typeof data.questionCount === 'number' ? data.questionCount : questionIds.length,
    scheduledAtMs:
      typeof data.scheduledAtMs === 'number' ? data.scheduledAtMs : undefined,
    status: safeText(data.status) || undefined,
    questionIds,
    visibility: safeText(data.visibility, 'public'),
  };
}

/**
 * Matches a lesson to a module resiliently across id, code, title, and shortTitle.
 */
export function lessonMatchesModule(lesson: Lesson, mod: CourseModule): boolean {
  if (!lesson.moduleId && !lesson.moduleTitle) return false;
  if (lesson.moduleId === mod.id) return true;
  const lmId = lesson.moduleId.trim().toLowerCase();
  const lmTitle = (lesson.moduleTitle || '').trim().toLowerCase();
  const mId = mod.id.trim().toLowerCase();
  const mCode = mod.code.trim().toLowerCase();
  const mTitle = mod.title.trim().toLowerCase();
  const mShort = (mod.shortTitle || '').trim().toLowerCase();

  if (lmId && (lmId === mId || lmId === mCode || lmId === mTitle || (mShort && lmId === mShort))) {
    return true;
  }
  if (lmTitle && (lmTitle === mTitle || lmTitle === mCode || (mShort && lmTitle === mShort))) {
    return true;
  }
  return false;
}

/**
 * Resiliently fetches a public collection:
 * 1) Tries `where('visibility', '==', 'public')` first (strict rule compliance).
 * 2) If that returns 0 docs or fails, safely attempts a bounded unfiltered read
 *    in case existing Android documents omit `visibility: "public"`.
 */
async function fetchPublicCollection(
  name: string,
  maxDocs: number
): Promise<{ snap: QuerySnapshot<DocumentData> | null; error: string | null }> {
  let primaryErr: unknown = null;
  try {
    const publicSnap = await getDocs(
      query(collection(db, name), where('visibility', '==', 'public'), limit(maxDocs))
    );
    // Query succeeded — even if empty (e.g. 0 exams), DO NOT run an unfiltered read
    // because Firestore security rules enforce visibility == 'public'.
    return { snap: publicSnap, error: null };
  } catch (err) {
    primaryErr = err;
    console.warn(`Public query on '${name}' failed:`, err);
  }

  // Fallback ONLY if the filtered query itself failed (e.g. missing field/index)
  try {
    const fallbackSnap = await getDocs(query(collection(db, name), limit(maxDocs)));
    return { snap: fallbackSnap, error: null };
  } catch (fallbackErr) {
    const finalErr = primaryErr || fallbackErr;
    const msg = finalErr instanceof Error ? finalErr.message : String(finalErr);
    console.error(`Collection '${name}' could not be loaded:`, msg);
    return { snap: null, error: `${name}: ${msg}` };
  }
}

export interface CoreStudyData {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  questions: Question[];
  syncConfig: AppConfigSync | null;
  errors: string[];
}

export interface MetadataStudyData {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  errors: string[];
}

export async function fetchSyncConfig(): Promise<AppConfigSync | null> {
  try {
    const syncSnap = await getDoc(doc(db, 'app_config', 'sync'));
    return syncSnap.exists() ? (syncSnap.data() as AppConfigSync) : null;
  } catch {
    return null;
  }
}

export async function fetchMetadataOnly(): Promise<MetadataStudyData> {
  const [modulesRes, lessonsRes, quizzesRes, examsRes] = await Promise.all([
    fetchPublicCollection('modules', 200),
    fetchPublicCollection('lessons', 500),
    fetchPublicCollection('quizzes', 300),
    fetchPublicCollection('exams', 100),
  ]);

  const errors = [
    modulesRes.error,
    lessonsRes.error,
    quizzesRes.error,
    examsRes.error,
  ].filter((e): e is string => Boolean(e));

  const modules = (modulesRes.snap?.docs || [])
    .map((d) => mapModule(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'fr'));

  // Normalize lesson.moduleId to match module.id when possible
  const lessons = (lessonsRes.snap?.docs || [])
    .map((d) => mapLesson(d.id, d.data() as Record<string, unknown>))
    .map((lesson) => {
      const matched = modules.find((m) => lessonMatchesModule(lesson, m));
      if (!matched) return lesson;
      return {
        ...lesson,
        moduleId: matched.id,
        moduleTitle: lesson.moduleTitle || matched.shortTitle || matched.title,
      };
    })
    .sort((a, b) => {
      const sa = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const sb = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return a.title.localeCompare(b.title, 'fr');
    });

  const quizzes = (quizzesRes.snap?.docs || [])
    .map((d) => mapQuiz(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'));

  const exams = (examsRes.snap?.docs || [])
    .map((d) => mapExam(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => (b.scheduledAtMs || 0) - (a.scheduledAtMs || 0) || a.title.localeCompare(b.title, 'fr'));

  return { modules, lessons, quizzes, exams, errors };
}

export async function fetchQuestionsBank(): Promise<{
  questions: Question[];
  error: string | null;
}> {
  const res = await fetchPublicCollection('questions', 3000);
  const questions = (res.snap?.docs || []).map((d) =>
    mapQuestion(d.id, d.data() as Record<string, unknown>)
  );
  return { questions, error: res.error };
}

export async function fetchAllPublicData(): Promise<CoreStudyData> {
  const [meta, questionsRes, syncData] = await Promise.all([
    fetchMetadataOnly(),
    fetchQuestionsBank(),
    fetchSyncConfig(),
  ]);

  const errors = [...meta.errors, questionsRes.error].filter((e): e is string => Boolean(e));

  return {
    modules: meta.modules,
    lessons: meta.lessons,
    quizzes: meta.quizzes,
    exams: meta.exams,
    questions: questionsRes.questions,
    syncConfig: syncData,
    errors,
  };
}

export async function fetchStudentCount(): Promise<number | null> {
  try {
    const snap = await getCountFromServer(collection(db, 'users'));
    return snap.data().count;
  } catch {
    return null;
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  const currentDevice = detectReadableDeviceLabel();
  try {
    const snap = await getDoc(userRef);
    const displayName = user.displayName || user.email?.split('@')[0] || 'Étudiant UM6SS';
    const initials = computeInitials(displayName, user.email);
    const email = user.email || '';

    if (!snap.exists()) {
      const initialSec = readLocalStudySeconds(user.uid);
      const created: UserProfile = {
        userId: user.uid,
        displayName,
        initials,
        email,
        track: DEFAULT_TRACK,
        completedLessonIds: [],
        lastDevice: currentDevice,
        devices: [currentDevice],
        totalTimeSec: initialSec,
        quizCount: 0,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, created);
      return created;
    }

    const data = snap.data() as Record<string, unknown>;
    const existingDevices = safeStringArray(data.devices);
    const nextDevices = Array.from(
      new Set([currentDevice, ...existingDevices].filter(Boolean))
    ).slice(0, 5);
    const remoteSec =
      typeof data.totalTimeSec === 'number' && Number.isFinite(data.totalTimeSec)
        ? Math.max(0, Math.floor(data.totalTimeSec))
        : 0;

    const profile: UserProfile = {
      userId: user.uid,
      displayName: safeText(data.displayName, displayName),
      initials: safeText(data.initials, initials),
      email: safeText(data.email, email),
      track: normalizeTrack(safeText(data.track, DEFAULT_TRACK)),
      completedLessonIds: safeStringArray(data.completedLessonIds),
      lastDevice: safeText(data.lastDevice, currentDevice),
      devices: nextDevices,
      totalTimeSec: remoteSec,
      quizCount:
        typeof data.quizCount === 'number' && Number.isFinite(data.quizCount)
          ? Math.max(0, Math.floor(data.quizCount))
          : 0,
      lastActiveAt: data.lastActiveAt || data.updatedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function syncUserActivityTelemetry(params: {
  uid: string;
  currentDevice: string;
  knownDevices?: string[];
  totalTimeSec: number;
  quizCount?: number;
}): Promise<void> {
  if (!params.uid || typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    const cleanDevice = params.currentDevice.trim().slice(0, 64) || 'Appareil';
    const nextDevices = Array.from(
      new Set([cleanDevice, ...(params.knownDevices || [])].filter(Boolean))
    )
      .map((d) => d.slice(0, 64))
      .slice(0, 5);
    const payload: Record<string, unknown> = {
      lastDevice: cleanDevice,
      devices: nextDevices,
      totalTimeSec: Math.max(0, Math.min(100_000_000, Math.floor(params.totalTimeSec))),
      lastActiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof params.quizCount === 'number' && Number.isFinite(params.quizCount)) {
      payload.quizCount = Math.max(0, Math.min(100_000, Math.floor(params.quizCount)));
    }
    await updateDoc(doc(db, 'users', params.uid), payload);
  } catch {
    // Telemetry is strictly best-effort and never blocks UX
  }
}

export async function toggleLessonCompletion(
  uid: string,
  lessonId: string,
  markCompleted: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      completedLessonIds: markCompleted ? arrayUnion(lessonId) : arrayRemove(lessonId),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserProfileDetails(
  uid: string,
  updates: { displayName: string; track: string; email?: string }
): Promise<{ displayName: string; initials: string; track: string }> {
  const cleanName = safeText(updates.displayName, 'Étudiant UM6SS').slice(0, 60);
  const cleanTrack = normalizeTrack(updates.track).slice(0, 24);
  const initials = computeInitials(cleanName, updates.email);
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      initials,
      track: cleanTrack,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  return { displayName: cleanName, initials, track: cleanTrack };
}

export async function fetchUserAttempts(uid: string): Promise<AttemptRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'attempts'), orderBy('createdAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawSource = safeText(data.source, 'bank').toLowerCase();
      const source: AttemptSource =
        rawSource === 'ai' || rawSource === 'exam' ? rawSource : 'bank';
      return {
        id: d.id,
        quizId: safeText(data.quizId),
        title: safeText(data.title, 'Entraînement'),
        moduleId: safeText(data.moduleId) || undefined,
        lessonId: safeText(data.lessonId) || undefined,
        score: typeof data.score === 'number' ? data.score : 0,
        total: typeof data.total === 'number' ? data.total : 0,
        source,
        createdAt: data.createdAt,
      };
    });
  } catch (err) {
    console.warn('Could not load attempts ordered by createdAt, trying fallback:', err);
    try {
      const snap = await getDocs(query(collection(db, 'users', uid, 'attempts'), limit(40)));
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          quizId: safeText(data.quizId),
          title: safeText(data.title, 'Entraînement'),
          moduleId: safeText(data.moduleId) || undefined,
          lessonId: safeText(data.lessonId) || undefined,
          score: typeof data.score === 'number' ? data.score : 0,
          total: typeof data.total === 'number' ? data.total : 0,
          source: (['ai', 'bank', 'exam'].includes(safeText(data.source))
            ? safeText(data.source)
            : 'bank') as AttemptSource,
          createdAt: data.createdAt,
        };
      });
    } catch {
      return [];
    }
  }
}

export async function saveAttemptAndProgress(params: {
  uid: string;
  displayName: string;
  quizId: string;
  title: string;
  moduleId?: string;
  lessonId?: string;
  score: number;
  total: number;
  answeredCount: number;
  source: AttemptSource;
  answersMap: Record<string, number[]>;
}): Promise<AttemptRecord> {
  const attemptsPath = `users/${params.uid}/attempts`;
  try {
    const attemptPayload = {
      quizId: params.quizId,
      title: params.title,
      moduleId: params.moduleId || '',
      lessonId: params.lessonId || '',
      score: params.score,
      total: params.total,
      source: params.source,
      createdAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, 'users', params.uid, 'attempts'), attemptPayload);

    try {
      const progressId = `${params.uid}_${params.quizId}`.slice(0, 120);
      await setDoc(
        doc(db, 'quiz_progress', progressId),
        {
          quizId: params.quizId,
          userId: params.uid,
          displayName: params.displayName,
          status: 'submitted',
          answeredCount: params.answeredCount,
          score: params.score,
          total: params.total,
          answersJson: JSON.stringify(params.answersMap),
          visibility: 'private',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (progressErr) {
      console.warn('quiz_progress write skipped:', progressErr);
    }

    return {
      id: docRef.id,
      quizId: params.quizId,
      title: params.title,
      moduleId: params.moduleId,
      lessonId: params.lessonId,
      score: params.score,
      total: params.total,
      source: params.source,
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, attemptsPath);
  }
}

/**
 * Idempotent variant for offline sync queue retries.
 * Uses a deterministic document ID so retries never duplicate the same attempt.
 */
export async function saveAttemptIdempotent(params: {
  attemptDocId: string;
  uid: string;
  displayName: string;
  quizId: string;
  title: string;
  moduleId?: string;
  lessonId?: string;
  score: number;
  total: number;
  answeredCount: number;
  source: AttemptSource;
  answersMap: Record<string, number[]>;
  createdAtMs: number;
}): Promise<AttemptRecord> {
  const safeId = params.attemptDocId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  const attemptsPath = `users/${params.uid}/attempts/${safeId}`;
  const attemptRef = doc(db, 'users', params.uid, 'attempts', safeId);

  try {
    const existing = await getDoc(attemptRef);
    if (!existing.exists()) {
      await setDoc(attemptRef, {
        quizId: params.quizId,
        title: params.title,
        moduleId: params.moduleId || '',
        lessonId: params.lessonId || '',
        score: params.score,
        total: params.total,
        source: params.source,
        createdAt: serverTimestamp(),
      });
    }

    try {
      const progressId = `${params.uid}_${params.quizId}`.slice(0, 120);
      await setDoc(
        doc(db, 'quiz_progress', progressId),
        {
          quizId: params.quizId,
          userId: params.uid,
          displayName: params.displayName,
          status: 'submitted',
          answeredCount: params.answeredCount,
          score: params.score,
          total: params.total,
          answersJson: JSON.stringify(params.answersMap),
          visibility: 'private',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Non-critical secondary write
    }

    return {
      id: safeId,
      quizId: params.quizId,
      title: params.title,
      moduleId: params.moduleId,
      lessonId: params.lessonId,
      score: params.score,
      total: params.total,
      source: params.source,
      createdAt: params.createdAtMs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, attemptsPath);
  }
}

export interface ValidatedQuestionInput {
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

export async function saveDraftQuizProgress(params: {
  uid: string;
  displayName: string;
  quizId: string;
  answeredCount: number;
  total: number;
  answersMap: Record<string, number[]>;
}): Promise<void> {
  if (params.answeredCount <= 0) return;
  try {
    const progressId = `${params.uid}_${params.quizId}`.slice(0, 120);
    await setDoc(
      doc(db, 'quiz_progress', progressId),
      {
        quizId: params.quizId,
        userId: params.uid,
        displayName: params.displayName,
        status: 'in_progress',
        answeredCount: params.answeredCount,
        total: params.total,
        answersJson: JSON.stringify(params.answersMap),
        visibility: 'private',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    clearQuotaBackoff();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/quota|resource-exhausted/i.test(msg)) setQuotaBackoff(15);
    console.warn('Draft quiz_progress write skipped:', msg);
  }
}

export async function importQuestionsBatch(
  items: ValidatedQuestionInput[],
  createdByUid: string,
  options?: { visibility?: 'public' | 'draft' }
): Promise<{ count: number; version: number; visibility: 'public' | 'draft' }> {
  const path = 'questions';
  const visibility: 'public' | 'draft' = options?.visibility === 'draft' ? 'draft' : 'public';
  try {
    const CHUNK = 400;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of slice) {
        const ref = doc(collection(db, 'questions'));
        const cleanExp = formatCleanExplanation(item.explanation);
        batch.set(ref, {
          moduleId: item.moduleId,
          moduleTitle: item.moduleTitle,
          lessonId: item.lessonId,
          lessonTitle: item.lessonTitle,
          questionType: item.questionType,
          difficulty: item.difficulty,
          prompt: item.prompt.trim().slice(0, 1500),
          options: item.options.slice(0, 8),
          correctIndices: item.correctIndices.slice(0, 8),
          explanation: cleanExp,
          source: item.source,
          createdBy: createdByUid,
          visibility,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const version = Date.now();
    if (visibility === 'public') {
      await setDoc(
        doc(db, 'app_config', 'sync'),
        {
          questionsVersion: version,
          visibility: 'public',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    // Automatically clear any previous quota-stopped flag on success
    clearQuotaBackoff();

    return { count: items.length, version, visibility };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/quota|resource-exhausted/i.test(msg)) {
      setQuotaBackoff(60);
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Deletes a student's own remote Firestore records (attempts, private quiz_progress, profile).
 * Called strictly on explicit user-confirmed account deletion.
 */
export async function deleteStudentFirestoreData(uid: string): Promise<void> {
  // 1. Delete attempts subcollection in safe batches
  try {
    const attemptsSnap = await getDocs(query(collection(db, 'users', uid, 'attempts'), limit(500)));
    if (!attemptsSnap.empty) {
      const batch = writeBatch(db);
      attemptsSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Attempts deletion warning:', err);
  }

  // 2. Delete private quiz_progress docs owned by this student
  try {
    const progressSnap = await getDocs(
      query(collection(db, 'quiz_progress'), where('userId', '==', uid), limit(300))
    );
    if (!progressSnap.empty) {
      const batch = writeBatch(db);
      progressSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Quiz progress deletion warning:', err);
  }

  // 3. Delete profile document
  await deleteDoc(doc(db, 'users', uid));
}
