import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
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
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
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
    code: safeText(data.code, id.toUpperCase().slice(0, 6)),
    title: safeText(data.title, 'Module sans titre'),
    shortTitle: safeText(data.shortTitle) || undefined,
    subtitle: safeText(data.subtitle) || undefined,
    artworkKey: safeText(data.artworkKey) || undefined,
    keywords: safeStringArray(data.keywords),
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : Number(data.sortOrder) || 999,
    visibility: safeText(data.visibility, 'public'),
  };
}

function mapLesson(id: string, data: Record<string, unknown>): Lesson {
  const rawType = safeText(data.contentType, 'summary').toLowerCase();
  const contentType: ContentType =
    rawType === 'pdf' || rawType === 'markdown' ? rawType : 'summary';
  return {
    id,
    moduleId: safeText(data.moduleId),
    moduleTitle: safeText(data.moduleTitle) || undefined,
    title: safeText(data.title, 'Leçon sans titre'),
    fileName: safeText(data.fileName) || undefined,
    contentType,
    summaryText: safeText(data.summaryText) || undefined,
    driveUrl: sanitizeExternalUrl(safeText(data.driveUrl)) || undefined,
    pageCount: typeof data.pageCount === 'number' ? data.pageCount : undefined,
    keywords: safeStringArray(data.keywords),
    visibility: safeText(data.visibility, 'public'),
  };
}

function mapQuestion(id: string, data: Record<string, unknown>): Question {
  const rawQType = safeText(data.questionType, 'QCU').toUpperCase();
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

export interface CoreStudyData {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  questions: Question[];
  syncConfig: AppConfigSync | null;
}

export async function fetchAllPublicData(): Promise<CoreStudyData> {
  const [modulesSnap, lessonsSnap, quizzesSnap, examsSnap, questionsSnap, syncSnap] =
    await Promise.all([
      getDocs(query(collection(db, 'modules'), where('visibility', '==', 'public'), limit(200))).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, 'modules')
      ),
      getDocs(query(collection(db, 'lessons'), where('visibility', '==', 'public'), limit(500))).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, 'lessons')
      ),
      getDocs(query(collection(db, 'quizzes'), where('visibility', '==', 'public'), limit(300))).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, 'quizzes')
      ),
      getDocs(query(collection(db, 'exams'), where('visibility', '==', 'public'), limit(100))).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, 'exams')
      ),
      getDocs(query(collection(db, 'questions'), where('visibility', '==', 'public'), limit(3000))).catch(
        (err) => handleFirestoreError(err, OperationType.LIST, 'questions')
      ),
      getDoc(doc(db, 'app_config', 'sync')).catch(() => null),
    ]);

  const modules = modulesSnap.docs
    .map((d) => mapModule(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'fr'));

  const lessons = lessonsSnap.docs
    .map((d) => mapLesson(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'));

  const quizzes = quizzesSnap.docs
    .map((d) => mapQuiz(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'));

  const exams = examsSnap.docs
    .map((d) => mapExam(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => (b.scheduledAtMs || 0) - (a.scheduledAtMs || 0) || a.title.localeCompare(b.title, 'fr'));

  const questions = questionsSnap.docs.map((d) =>
    mapQuestion(d.id, d.data() as Record<string, unknown>)
  );

  const syncData = syncSnap && syncSnap.exists() ? (syncSnap.data() as AppConfigSync) : null;

  return { modules, lessons, quizzes, exams, questions, syncConfig: syncData };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(userRef);
    const displayName = user.displayName || user.email?.split('@')[0] || 'Étudiant ISPITS';
    const initials = computeInitials(displayName, user.email);
    const email = user.email || '';

    if (!snap.exists()) {
      const created: UserProfile = {
        userId: user.uid,
        displayName,
        initials,
        email,
        track: 'IPS1',
        completedLessonIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, created);
      return created;
    }

    const data = snap.data() as Record<string, unknown>;
    const profile: UserProfile = {
      userId: user.uid,
      displayName: safeText(data.displayName, displayName),
      initials: safeText(data.initials, initials),
      email: safeText(data.email, email),
      track: safeText(data.track, 'IPS1'),
      completedLessonIds: safeStringArray(data.completedLessonIds),
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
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

export async function fetchUserAttempts(uid: string): Promise<AttemptRecord[]> {
  const path = `users/${uid}/attempts`;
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

    // Best-effort sync to quiz_progress (mirrors Android schema)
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
          visibility: 'public',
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

export async function importQuestionsBatch(
  items: ValidatedQuestionInput[],
  adminEmail: string
): Promise<{ count: number; version: number }> {
  const path = 'questions';
  try {
    const CHUNK = 400;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const item of slice) {
        const ref = doc(collection(db, 'questions'));
        batch.set(ref, {
          moduleId: item.moduleId,
          moduleTitle: item.moduleTitle,
          lessonId: item.lessonId,
          lessonTitle: item.lessonTitle,
          questionType: item.questionType,
          difficulty: item.difficulty,
          prompt: item.prompt,
          options: item.options,
          correctIndices: item.correctIndices,
          explanation: item.explanation,
          source: item.source,
          createdBy: adminEmail,
          visibility: 'public',
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const version = Date.now();
    await setDoc(
      doc(db, 'app_config', 'sync'),
      {
        questionsVersion: version,
        visibility: 'public',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    return { count: items.length, version };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
