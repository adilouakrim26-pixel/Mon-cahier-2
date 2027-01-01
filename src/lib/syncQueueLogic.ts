import type { AttemptSource } from '../types';

export interface ToggleLessonPayload {
  lessonId: string;
  markCompleted: boolean;
}

export interface UpdateProfilePayload {
  displayName: string;
  track: string;
  email?: string;
}

export interface SaveAttemptPayload {
  attemptDocId: string;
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
}

export type SyncOp =
  | {
      id: string;
      kind: 'toggle_lesson';
      payload: ToggleLessonPayload;
      updatedAtMs: number;
      retryCount: number;
      nextAttemptAtMs: number;
      lastError?: string;
    }
  | {
      id: string;
      kind: 'update_profile';
      payload: UpdateProfilePayload;
      updatedAtMs: number;
      retryCount: number;
      nextAttemptAtMs: number;
      lastError?: string;
    }
  | {
      id: string;
      kind: 'save_attempt';
      payload: SaveAttemptPayload;
      updatedAtMs: number;
      retryCount: number;
      nextAttemptAtMs: number;
      lastError?: string;
    };

export interface SyncQueueSummary {
  count: number;
  failedCount: number;
  lastError: string | null;
}

export interface FlushQueueResult {
  flushed: number;
  remaining: number;
  failedCount: number;
  lastError: string | null;
}

export const BACKOFF_MS = [5_000, 15_000, 45_000, 120_000, 300_000] as const;

export function nextBackoffDelay(retryCount: number): number {
  const idx = Math.min(Math.max(0, retryCount - 1), BACKOFF_MS.length - 1);
  return BACKOFF_MS[idx];
}

export function summarizeSyncOps(ops: SyncOp[]): SyncQueueSummary {
  const failedOps = ops.filter((o) => o.retryCount > 0);
  const lastErrOp = [...ops].reverse().find((o) => o.lastError);
  return {
    count: ops.length,
    failedCount: failedOps.length,
    lastError: lastErrOp?.lastError || null,
  };
}

/**
 * Conflict-safe merge for lesson toggle: last explicit action per lessonId wins,
 * leaving all other lessons intact.
 */
export function mergeToggleLessonOp(
  ops: SyncOp[],
  lessonId: string,
  markCompleted: boolean,
  nowMs = Date.now()
): SyncOp[] {
  const filtered: SyncOp[] = ops.filter(
    (op) => !(op.kind === 'toggle_lesson' && op.payload.lessonId === lessonId)
  );
  filtered.push({
    id: `les_${lessonId}`,
    kind: 'toggle_lesson',
    payload: { lessonId, markCompleted },
    updatedAtMs: nowMs,
    retryCount: 0,
    nextAttemptAtMs: nowMs,
  });
  return filtered;
}

/**
 * Conflict-safe merge for profile edits: latest edit supersedes previous pending edits.
 */
export function mergeUpdateProfileOp(
  ops: SyncOp[],
  payload: UpdateProfilePayload,
  nowMs = Date.now()
): SyncOp[] {
  const filtered: SyncOp[] = ops.filter((op) => op.kind !== 'update_profile');
  filtered.push({
    id: 'profile_latest',
    kind: 'update_profile',
    payload,
    updatedAtMs: nowMs,
    retryCount: 0,
    nextAttemptAtMs: nowMs,
  });
  return filtered;
}

/**
 * Conflict-safe merge for quiz attempt saves: idempotent by attemptDocId (never duplicated).
 */
export function mergeSaveAttemptOp(
  ops: SyncOp[],
  payload: SaveAttemptPayload,
  nowMs = Date.now()
): SyncOp[] {
  const filtered: SyncOp[] = ops.filter(
    (op) => !(op.kind === 'save_attempt' && op.payload.attemptDocId === payload.attemptDocId)
  );
  filtered.push({
    id: payload.attemptDocId,
    kind: 'save_attempt',
    payload,
    updatedAtMs: nowMs,
    retryCount: 0,
    nextAttemptAtMs: nowMs,
  });
  return filtered;
}

/**
 * Generates a deterministic, rules-safe ID for a submitted quiz attempt.
 */
export function makeAttemptDocId(quizId: string, startedAtMs: number): string {
  const cleanQuiz = quizId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'quiz';
  const cleanTs = Math.floor(startedAtMs || Date.now());
  return `att_${cleanQuiz}_${cleanTs}`.slice(0, 120);
}

/**
 * Pure batch executor for sync operations: replays oldest-first, respects backoff windows,
 * flags quota exhaustion, and preserves failed ops with updated retry counts.
 */
export async function executeSyncQueueBatch(params: {
  ops: SyncOp[];
  force?: boolean;
  nowMs?: number;
  dispatch: (op: SyncOp) => Promise<void>;
  onSuccess?: () => void;
  onQuotaHit?: () => void;
}): Promise<{ keep: SyncOp[]; result: FlushQueueResult }> {
  const { ops, force = false, nowMs = Date.now(), dispatch, onSuccess, onQuotaHit } = params;
  const keep: SyncOp[] = [];
  let flushed = 0;

  const ordered = [...ops].sort((a, b) => a.updatedAtMs - b.updatedAtMs);

  for (const op of ordered) {
    if (!force && op.nextAttemptAtMs > nowMs) {
      keep.push(op);
      continue;
    }
    try {
      await dispatch(op);
      flushed += 1;
      onSuccess?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/quota|resource-exhausted/i.test(msg)) {
        onQuotaHit?.();
      }
      const retryCount = op.retryCount + 1;
      keep.push({
        ...op,
        retryCount,
        nextAttemptAtMs: nowMs + nextBackoffDelay(retryCount),
        lastError: msg.slice(0, 180),
      });
    }
  }

  const summary = summarizeSyncOps(keep);
  return {
    keep,
    result: {
      flushed,
      remaining: keep.length,
      failedCount: summary.failedCount,
      lastError: summary.lastError,
    },
  };
}
