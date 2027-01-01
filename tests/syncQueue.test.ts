import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  executeSyncQueueBatch,
  makeAttemptDocId,
  mergeSaveAttemptOp,
  mergeToggleLessonOp,
  mergeUpdateProfileOp,
  nextBackoffDelay,
  type SyncOp,
} from '../src/lib/syncQueueLogic.ts';

describe('syncQueueLogic — conflict merge, idempotency & backoff', () => {
  it('applies last-action-wins per lesson while keeping other lessons intact', () => {
    let ops: SyncOp[] = [];
    ops = mergeToggleLessonOp(ops, 'lesson_1', true, 1000);
    ops = mergeToggleLessonOp(ops, 'lesson_2', true, 2000);
    ops = mergeToggleLessonOp(ops, 'lesson_1', false, 3000);

    assert.equal(ops.length, 2);
    const l1 = ops.find((o) => o.kind === 'toggle_lesson' && o.payload.lessonId === 'lesson_1');
    const l2 = ops.find((o) => o.kind === 'toggle_lesson' && o.payload.lessonId === 'lesson_2');
    assert.equal(l1?.kind, 'toggle_lesson');
    assert.equal(l1?.payload.markCompleted, false);
    assert.equal(l2?.payload.markCompleted, true);
  });

  it('coalesces profile updates and deduplicates identical attempt IDs', () => {
    let ops: SyncOp[] = [];
    ops = mergeUpdateProfileOp(ops, { displayName: 'Sara', track: 'S1' }, 100);
    ops = mergeUpdateProfileOp(ops, { displayName: 'Sara B.', track: 'S2' }, 200);

    const attemptId = makeAttemptDocId('quiz/osteo#1', 1710000000);
    const basePayload = {
      attemptDocId: attemptId,
      displayName: 'Sara B.',
      quizId: 'quiz_1',
      title: 'Ostéo',
      score: 14,
      total: 20,
      answeredCount: 20,
      source: 'custom' as const,
      answersMap: { q1: [0] },
      createdAtMs: 1710000000,
    };

    ops = mergeSaveAttemptOp(ops, basePayload, 300);
    ops = mergeSaveAttemptOp(ops, basePayload, 400);

    assert.equal(ops.length, 2);
    const prof = ops.find((o) => o.kind === 'update_profile');
    assert.equal(prof?.payload.displayName, 'Sara B.');
    assert.match(attemptId, /^att_quizosteo1_1710000000$/);
  });

  it('replays oldest-first, backs off failed ops, and flags quota errors', async () => {
    let ops: SyncOp[] = [];
    ops = mergeToggleLessonOp(ops, 'l1', true, 1000);
    ops = mergeToggleLessonOp(ops, 'l2', true, 2000);

    const dispatchedOrder: string[] = [];
    let quotaTriggered = false;

    const { keep, result } = await executeSyncQueueBatch({
      ops,
      nowMs: 5000,
      dispatch: async (op) => {
        dispatchedOrder.push(op.id);
        if (op.id === 'les_l2') {
          throw new Error('429 resource-exhausted');
        }
      },
      onQuotaHit: () => {
        quotaTriggered = true;
      },
    });

    assert.deepEqual(dispatchedOrder, ['les_l1', 'les_l2']);
    assert.equal(result.flushed, 1);
    assert.equal(result.remaining, 1);
    assert.equal(result.failedCount, 1);
    assert.equal(quotaTriggered, true);
    assert.equal(keep[0].retryCount, 1);
    assert.equal(keep[0].nextAttemptAtMs, 5000 + nextBackoffDelay(1));

    // Subsequent non-forced flush before backoff window skips l2
    const secondRun = await executeSyncQueueBatch({
      ops: keep,
      nowMs: 6000,
      dispatch: async () => {
        throw new Error('Should not run before nextAttemptAtMs');
      },
    });
    assert.equal(secondRun.result.flushed, 0);
    assert.equal(secondRun.result.remaining, 1);
  });
});
