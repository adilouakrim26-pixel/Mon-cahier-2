import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuizOutcomes,
  evaluateQuestion,
  normalizeSelectedIndices,
} from '../src/lib/quizScoring.ts';

describe('quizScoring — QCU / QCM strict evaluation', () => {
  it('evaluates QCU exact, wrong, and skipped responses', () => {
    const qcu = { correctIndices: [2] };
    assert.equal(evaluateQuestion(qcu, [2]), 'exact');
    assert.equal(evaluateQuestion(qcu, [0]), 'wrong');
    assert.equal(evaluateQuestion(qcu, [2, 3]), 'wrong');
    assert.equal(evaluateQuestion(qcu, []), 'skipped');
    assert.equal(evaluateQuestion(qcu, undefined), 'skipped');
  });

  it('enforces strict all-or-nothing scoring on QCM regardless of selection order', () => {
    const qcm = { correctIndices: [3, 0, 2] };
    // Same set in different order & duplicate click -> exact
    assert.equal(evaluateQuestion(qcm, [2, 0, 3]), 'exact');
    assert.equal(evaluateQuestion(qcm, [0, 2, 2, 3]), 'exact');
    // Partial match -> wrong
    assert.equal(evaluateQuestion(qcm, [0, 2]), 'wrong');
    // Extra incorrect option -> wrong
    assert.equal(evaluateQuestion(qcm, [0, 1, 2, 3]), 'wrong');
  });

  it('normalizes selected indices by stripping negatives/duplicates and sorting', () => {
    assert.deepEqual(normalizeSelectedIndices([3, -1, 1, 3, 0]), [0, 1, 3]);
    assert.deepEqual(normalizeSelectedIndices(undefined), []);
  });

  it('computes session outcomes, /20 Moroccan grade, percentage, and IDK handling', () => {
    const questions = [
      { id: 'q1', correctIndices: [1] }, // exact
      { id: 'q2', correctIndices: [0, 2] }, // wrong (partial)
      { id: 'q3', correctIndices: [3] }, // idk
      { id: 'q4', correctIndices: [0] }, // skipped
    ];
    const summary = computeQuizOutcomes(
      questions,
      { q1: [1], q2: [0], q3: [3] }, // q3 overridden by idkIds
      new Set(['q3'])
    );

    assert.equal(summary.exact, 1);
    assert.equal(summary.wrong, 1);
    assert.equal(summary.idk, 1);
    assert.equal(summary.skipped, 1);
    assert.equal(summary.answeredCount, 3);
    assert.equal(summary.total, 4);
    assert.equal(summary.percentScore, 25);
    assert.equal(summary.grade20, '5/20');
    assert.equal(summary.map.q3, 'idk');
  });
});
