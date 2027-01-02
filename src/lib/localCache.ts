import type {
  AppConfigSync,
  AttemptRecord,
  CourseModule,
  ExamDef,
  Lesson,
  Question,
  QuizDef,
  UserProfile,
} from '../types';

const DB_NAME = 'mon-cahier-cache-v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export interface CachedStudyBundle {
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  questions: Question[];
  syncConfig: AppConfigSync | null;
  questionsVersion: number | null;
  metadataVersion?: number | null;
  metadataSavedAt: number;
  savedAt: number;
}

const STUDY_KEY = 'study_bundle_v1';
const LAST_LESSON_KEY = 'mc_last_lesson_id';

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readCachedStudyBundle(): Promise<CachedStudyBundle | null> {
  const fromIdb = await idbGet<CachedStudyBundle>(STUDY_KEY);
  if (fromIdb && Array.isArray(fromIdb.modules) && Array.isArray(fromIdb.lessons)) {
    return fromIdb;
  }
  return null;
}

export async function writeCachedStudyBundle(bundle: CachedStudyBundle): Promise<void> {
  await idbSet(STUDY_KEY, bundle);
}

export async function readCachedProfile(uid: string): Promise<UserProfile | null> {
  const cached = await idbGet<UserProfile>(`profile_${uid}`);
  if (cached && cached.userId === uid) return cached;
  try {
    const raw = localStorage.getItem(`mc_profile_${uid}`);
    if (raw) return JSON.parse(raw) as UserProfile;
  } catch {
    // ignore
  }
  return null;
}

export async function writeCachedProfile(profile: UserProfile): Promise<void> {
  await idbSet(`profile_${profile.userId}`, profile);
  try {
    // Store lightweight copy without serverTimestamp sentinels
    const safeCopy: UserProfile = {
      userId: profile.userId,
      displayName: profile.displayName,
      initials: profile.initials,
      email: profile.email,
      track: profile.track,
      completedLessonIds: profile.completedLessonIds,
    };
    localStorage.setItem(`mc_profile_${profile.userId}`, JSON.stringify(safeCopy));
  } catch {
    // ignore storage quota
  }
}

export async function readCachedAttempts(uid: string): Promise<AttemptRecord[]> {
  const cached = await idbGet<AttemptRecord[]>(`attempts_${uid}`);
  if (Array.isArray(cached)) return cached;
  return [];
}

export async function writeCachedAttempts(uid: string, attempts: AttemptRecord[]): Promise<void> {
  await idbSet(`attempts_${uid}`, attempts.slice(0, 60));
}

export async function clearUserCache(uid: string): Promise<void> {
  await Promise.all([idbDelete(`profile_${uid}`), idbDelete(`attempts_${uid}`)]);
  try {
    localStorage.removeItem(`mc_profile_${uid}`);
  } catch {
    // ignore
  }
}

const LAST_SYNC_KEY = 'mc_last_sync_at';

export function readLastLessonId(): string | null {
  try {
    return localStorage.getItem(LAST_LESSON_KEY);
  } catch {
    return null;
  }
}

export function saveLastLessonId(lessonId: string): void {
  try {
    localStorage.setItem(LAST_LESSON_KEY, lessonId);
  } catch {
    // ignore
  }
}

export function readLastSyncTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function saveLastSyncTimestamp(ts: number): void {
  try {
    if (Number.isFinite(ts) && ts > 0) {
      localStorage.setItem(LAST_SYNC_KEY, String(Math.floor(ts)));
    }
  } catch {
    // ignore
  }
}

export async function readCachedPdfBytes(lessonId: string): Promise<Uint8Array | null> {
  const buf = await idbGet<ArrayBuffer | Uint8Array>(`pdf_bytes_${lessonId}`);
  if (!buf) return null;
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return null;
}

export async function writeCachedPdfBytes(lessonId: string, bytes: Uint8Array): Promise<void> {
  // Store a clean detached ArrayBuffer copy so IndexedDB persists it reliably
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await idbSet(`pdf_bytes_${lessonId}`, copy.buffer);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mc-pdf-cache-updated', { detail: { lessonId } }));
  }
}

export async function listCachedPdfLessonIds(): Promise<Set<string>> {
  const db = await openCacheDb();
  if (!db) return new Set();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const result = new Set<string>();
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const k of keys) {
          if (typeof k === 'string' && k.startsWith('pdf_bytes_')) {
            result.add(k.slice('pdf_bytes_'.length));
          }
        }
        resolve(result);
      };
      req.onerror = () => resolve(new Set());
    } catch {
      resolve(new Set());
    }
  });
}

export function isValidPdfBytes(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.byteLength < 100) return false;
  // Standard PDF magic header: "%PDF-"
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export async function deleteCachedPdfBytes(lessonId: string): Promise<void> {
  await idbDelete(`pdf_bytes_${lessonId}`);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mc-pdf-cache-updated', { detail: { lessonId } }));
  }
}

export async function deleteCachedPdfsForLessons(lessonIds: string[]): Promise<number> {
  const unique = Array.from(new Set(lessonIds.filter(Boolean)));
  if (unique.length === 0) return 0;
  await Promise.all(unique.map((id) => idbDelete(`pdf_bytes_${id}`)));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mc-pdf-cache-updated', { detail: { batch: unique.length } }));
  }
  return unique.length;
}

export interface StorageEstimateInfo {
  supported: boolean;
  usageBytes: number;
  quotaBytes: number;
}

export async function estimateDeviceStorage(): Promise<StorageEstimateInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { supported: false, usageBytes: 0, quotaBytes: 0 };
  }
  try {
    const est = await navigator.storage.estimate();
    return {
      supported: true,
      usageBytes: typeof est.usage === 'number' ? est.usage : 0,
      quotaBytes: typeof est.quota === 'number' ? est.quota : 0,
    };
  } catch {
    return { supported: false, usageBytes: 0, quotaBytes: 0 };
  }
}

export interface PdfIntegrityReport {
  totalCached: number;
  totalBytes: number;
  validCount: number;
  corruptLessonIds: string[];
}

export async function inspectCachedPdfsIntegrity(
  lessonIds?: string[]
): Promise<PdfIntegrityReport> {
  const allIds = lessonIds ?? Array.from(await listCachedPdfLessonIds());
  let totalBytes = 0;
  let validCount = 0;
  const corruptLessonIds: string[] = [];

  for (const id of allIds) {
    const bytes = await readCachedPdfBytes(id);
    if (!bytes) continue;
    totalBytes += bytes.byteLength;
    if (isValidPdfBytes(bytes)) {
      validCount += 1;
    } else {
      corruptLessonIds.push(id);
    }
  }

  return {
    totalCached: validCount + corruptLessonIds.length,
    totalBytes,
    validCount,
    corruptLessonIds,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Mo';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

const QUOTA_BACKOFF_KEY = 'mc_quota_backoff_until';

export function isQuotaBackoffActive(): boolean {
  try {
    const until = Number(localStorage.getItem(QUOTA_BACKOFF_KEY) || '0');
    return until > Date.now();
  } catch {
    return false;
  }
}

export function setQuotaBackoff(minutes = 15): void {
  try {
    localStorage.setItem(QUOTA_BACKOFF_KEY, String(Date.now() + minutes * 60 * 1000));
  } catch {
    // ignore
  }
}

export function clearQuotaBackoff(): void {
  try {
    localStorage.removeItem(QUOTA_BACKOFF_KEY);
  } catch {
    // ignore
  }
}

export function readQuizDraftAnswers(quizId: string): Record<string, number[]> | null {
  try {
    const raw = localStorage.getItem(`mc_quiz_draft_${quizId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number[]>) : null;
  } catch {
    return null;
  }
}

export function writeQuizDraftAnswers(quizId: string, answers: Record<string, number[]>): void {
  try {
    localStorage.setItem(`mc_quiz_draft_${quizId}`, JSON.stringify(answers));
  } catch {
    // ignore quota
  }
}

export function clearQuizDraftAnswers(quizId: string): void {
  try {
    localStorage.removeItem(`mc_quiz_draft_${quizId}`);
  } catch {
    // ignore
  }
}
