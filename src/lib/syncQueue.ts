import {
  saveAttemptIdempotent,
  toggleLessonCompletion,
  updateUserProfileDetails,
} from './firestoreData';
import { clearQuotaBackoff, isQuotaBackoffActive, setQuotaBackoff } from './localCache';
import {
  executeSyncQueueBatch,
  makeAttemptDocId,
  mergeSaveAttemptOp,
  mergeToggleLessonOp,
  mergeUpdateProfileOp,
  summarizeSyncOps,
  type FlushQueueResult,
  type SaveAttemptPayload,
  type SyncOp,
  type SyncQueueSummary,
  type ToggleLessonPayload,
  type UpdateProfilePayload,
} from './syncQueueLogic';

export type {
  FlushQueueResult,
  SaveAttemptPayload,
  SyncOp,
  SyncQueueSummary,
  ToggleLessonPayload,
  UpdateProfilePayload,
};
export { makeAttemptDocId };

const MAX_QUEUE_ITEMS = 120;

const uidPart = (uid: string) => uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'anon';
const queueKey = (uid: string) => `mc_sync_queue_v1_${uidPart(uid)}`;

const inFlightByUid = new Map<string, Promise<FlushQueueResult>>();

export function readSyncQueue(uid: string): SyncOp[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(queueKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncOp[]) : [];
  } catch {
    return [];
  }
}

function writeSyncQueue(uid: string, ops: SyncOp[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (ops.length === 0) {
      localStorage.removeItem(queueKey(uid));
    } else {
      localStorage.setItem(queueKey(uid), JSON.stringify(ops.slice(-MAX_QUEUE_ITEMS)));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearSyncQueue(uid: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(queueKey(uid));
  } catch {
    // ignore
  }
}

export function getSyncQueueSummary(uid: string): SyncQueueSummary {
  return summarizeSyncOps(readSyncQueue(uid));
}

export function enqueueToggleLesson(uid: string, lessonId: string, markCompleted: boolean): SyncQueueSummary {
  const next = mergeToggleLessonOp(readSyncQueue(uid), lessonId, markCompleted);
  writeSyncQueue(uid, next);
  return summarizeSyncOps(next);
}

export function enqueueUpdateProfile(uid: string, payload: UpdateProfilePayload): SyncQueueSummary {
  const next = mergeUpdateProfileOp(readSyncQueue(uid), payload);
  writeSyncQueue(uid, next);
  return summarizeSyncOps(next);
}

export function enqueueSaveAttempt(uid: string, payload: SaveAttemptPayload): SyncQueueSummary {
  const next = mergeSaveAttemptOp(readSyncQueue(uid), payload);
  writeSyncQueue(uid, next);
  return summarizeSyncOps(next);
}

export async function flushSyncQueue(
  uid: string,
  options?: { force?: boolean }
): Promise<FlushQueueResult> {
  const active = inFlightByUid.get(uid);
  if (active) return active;

  const task = (async (): Promise<FlushQueueResult> => {
    const force = Boolean(options?.force);
    const ops = readSyncQueue(uid);
    if (ops.length === 0) {
      return { flushed: 0, remaining: 0, failedCount: 0, lastError: null };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const s = getSyncQueueSummary(uid);
      return { flushed: 0, remaining: s.count, failedCount: s.failedCount, lastError: s.lastError };
    }
    if (!force && isQuotaBackoffActive()) {
      const s = getSyncQueueSummary(uid);
      return {
        flushed: 0,
        remaining: s.count,
        failedCount: s.failedCount,
        lastError: 'Quota Firestore temporairement atteint — pause automatique.',
      };
    }

    const { keep, result } = await executeSyncQueueBatch({
      ops,
      force,
      dispatch: async (op) => {
        if (op.kind === 'toggle_lesson') {
          await toggleLessonCompletion(uid, op.payload.lessonId, op.payload.markCompleted);
        } else if (op.kind === 'update_profile') {
          await updateUserProfileDetails(uid, op.payload);
        } else if (op.kind === 'save_attempt') {
          await saveAttemptIdempotent({ uid, ...op.payload });
        }
      },
      onSuccess: () => clearQuotaBackoff(),
      onQuotaHit: () => setQuotaBackoff(15),
    });

    writeSyncQueue(uid, keep);
    return result;
  })().finally(() => {
    inFlightByUid.delete(uid);
  });

  inFlightByUid.set(uid, task);
  return task;
}
