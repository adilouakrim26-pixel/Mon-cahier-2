import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { safeStringArray, safeText } from './sanitize';
import type { SharedQuizRecord, SharedQuizScope } from '../types';

const CACHE_KEY = 'mc_shared_quizzes_cache_v1';

function readCachedSharedQuizzes(): SharedQuizRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SharedQuizRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedSharedQuizzes(items: SharedQuizRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const serializable = items.slice(0, 120).map((item) => ({
      ...item,
      createdAt:
        typeof item.createdAt === 'number'
          ? item.createdAt
          : item.createdAt &&
            typeof item.createdAt === 'object' &&
            'toMillis' in item.createdAt &&
            typeof (item.createdAt as { toMillis: () => number }).toMillis === 'function'
          ? (item.createdAt as { toMillis: () => number }).toMillis()
          : item.createdAt &&
            typeof item.createdAt === 'object' &&
            'seconds' in item.createdAt &&
            typeof (item.createdAt as { seconds: number }).seconds === 'number'
          ? (item.createdAt as { seconds: number }).seconds * 1000
          : Date.now(),
    }));
    localStorage.setItem(CACHE_KEY, JSON.stringify(serializable));
  } catch {
    // ignore storage quota
  }
}

function mapSharedQuizDoc(id: string, data: Record<string, unknown>): SharedQuizRecord {
  const rawScope = safeText(data.scope, 'lesson');
  const scope: SharedQuizScope = rawScope === 'module_exam' ? 'module_exam' : 'lesson';
  const rawFmt = safeText(data.format, 'Mixte');
  const format: 'QCU' | 'QCM' | 'Mixte' =
    rawFmt === 'QCU' || rawFmt === 'QCM' ? rawFmt : 'Mixte';
  const questionIds = safeStringArray(data.questionIds);
  const lessonIds = safeStringArray(data.lessonIds);
  return {
    id,
    scope,
    moduleId: safeText(data.moduleId),
    moduleTitle: safeText(data.moduleTitle) || undefined,
    lessonId: safeText(data.lessonId) || undefined,
    lessonTitle: safeText(data.lessonTitle) || undefined,
    lessonIds,
    format,
    questionIds,
    questionCount: typeof data.questionCount === 'number' ? data.questionCount : questionIds.length,
    creatorUid: safeText(data.creatorUid),
    creatorName: safeText(data.creatorName, 'Étudiant'),
    createdAt: data.createdAt,
    visibility: safeText(data.visibility, 'public'),
  };
}

export async function fetchSharedQuizzes(): Promise<SharedQuizRecord[]> {
  try {
    const q = query(
      collection(db, 'shared_quizzes'),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(120)
    );
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => mapSharedQuizDoc(d.id, d.data() as Record<string, unknown>))
      .filter((item) => item.questionIds.length > 0 && Boolean(item.moduleId));
    writeCachedSharedQuizzes(items);
    return items;
  } catch (err) {
    // Fallback without orderBy in case composite index is still building
    try {
      const qFallback = query(
        collection(db, 'shared_quizzes'),
        where('visibility', '==', 'public'),
        limit(120)
      );
      const snap = await getDocs(qFallback);
      const items = snap.docs
        .map((d) => mapSharedQuizDoc(d.id, d.data() as Record<string, unknown>))
        .filter((item) => item.questionIds.length > 0 && Boolean(item.moduleId))
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
      writeCachedSharedQuizzes(items);
      return items;
    } catch {
      console.warn('Could not load shared_quizzes, returning cache:', err);
      return readCachedSharedQuizzes();
    }
  }
}

export function toTimestampMs(value: unknown): number {
  if (typeof value === 'number') return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (
    value &&
    typeof value === 'object' &&
    'seconds' in value &&
    typeof (value as { seconds: number }).seconds === 'number'
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function makeSharedQuizId(uid: string): string {
  const safeUid = (uid || 'u').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  const rand = Math.random().toString(36).slice(2, 8);
  return `sq_${safeUid}_${Date.now()}_${rand}`;
}

export async function createSharedQuiz(params: {
  id: string;
  scope: SharedQuizScope;
  moduleId: string;
  moduleTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  lessonIds: string[];
  format: 'QCU' | 'QCM' | 'Mixte';
  questionIds: string[];
  creatorUid: string;
  creatorName: string;
}): Promise<SharedQuizRecord> {
  const cleanIds = Array.from(new Set(params.questionIds.filter(Boolean))).slice(0, 120);
  const cleanLessonIds = Array.from(new Set(params.lessonIds.filter(Boolean))).slice(0, 80);
  const cleanCreatorName = safeText(params.creatorName, 'Étudiant').trim().slice(0, 80) || 'Étudiant';
  const payload: Record<string, unknown> = {
    scope: params.scope,
    moduleId: params.moduleId.slice(0, 128),
    lessonIds: cleanLessonIds,
    format: params.format,
    questionIds: cleanIds,
    questionCount: cleanIds.length,
    creatorUid: params.creatorUid,
    creatorName: cleanCreatorName,
    createdAt: serverTimestamp(),
    visibility: 'public',
  };
  if (params.moduleTitle) payload.moduleTitle = params.moduleTitle.trim().slice(0, 200);
  if (params.lessonId) payload.lessonId = params.lessonId.trim().slice(0, 128);
  if (params.lessonTitle) payload.lessonTitle = params.lessonTitle.trim().slice(0, 200);

  const localRecord: SharedQuizRecord = {
    id: params.id,
    scope: params.scope,
    moduleId: params.moduleId,
    moduleTitle: params.moduleTitle,
    lessonId: params.lessonId,
    lessonTitle: params.lessonTitle,
    lessonIds: cleanLessonIds,
    format: params.format,
    questionIds: cleanIds,
    questionCount: cleanIds.length,
    creatorUid: params.creatorUid,
    creatorName: cleanCreatorName,
    createdAt: Date.now(),
    visibility: 'public',
  };

  // Optimistically cache locally first so history shows instantly even offline
  const cached = readCachedSharedQuizzes().filter((x) => x.id !== localRecord.id);
  writeCachedSharedQuizzes([localRecord, ...cached]);

  const path = `shared_quizzes/${params.id}`;
  try {
    await setDoc(doc(db, 'shared_quizzes', params.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return localRecord;
}

export async function deleteSharedQuiz(quizId: string): Promise<void> {
  const path = `shared_quizzes/${quizId}`;
  try {
    await deleteDoc(doc(db, 'shared_quizzes', quizId));
    const cached = readCachedSharedQuizzes().filter((x) => x.id !== quizId);
    writeCachedSharedQuizzes(cached);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function getCachedSharedQuizzes(): SharedQuizRecord[] {
  return readCachedSharedQuizzes();
}
