import type { Question } from '../types';
import { formatMoroccanGrade } from './sanitize';

export type QuestionOutcome = 'exact' | 'wrong' | 'skipped' | 'idk';

export interface QuizScoreSummary {
  map: Record<string, QuestionOutcome>;
  exact: number;
  wrong: number;
  idk: number;
  skipped: number;
  answeredCount: number;
  total: number;
  percentScore: number;
  grade20: string;
}

/**
 * Normalizes selected option indices: keeps non-negative integers, deduplicates, sorts ascending.
 */
export function normalizeSelectedIndices(indices: number[] | undefined): number[] {
  if (!Array.isArray(indices) || indices.length === 0) return [];
  const valid = indices.filter((n) => Number.isInteger(n) && n >= 0);
  return [...new Set(valid)].sort((a, b) => a - b);
}

/**
 * Evaluates a single QCU or QCM response using strict all-or-nothing scoring:
 * - empty selection -> 'skipped'
 * - exact set match with question.correctIndices -> 'exact'
 * - partial, extra, or wrong option selection -> 'wrong'
 */
export function evaluateQuestion(
  question: Pick<Question, 'correctIndices'>,
  selected: number[] | undefined
): QuestionOutcome {
  const chosen = normalizeSelectedIndices(selected);
  if (chosen.length === 0) return 'skipped';
  const expected = normalizeSelectedIndices(question.correctIndices);
  if (expected.length === 0 || expected.length !== chosen.length) return 'wrong';
  return expected.every((val, idx) => val === chosen[idx]) ? 'exact' : 'wrong';
}

/**
 * Computes full outcomes, exact score, answered count, percentage, and /20 Moroccan grade.
 */
export function computeQuizOutcomes(
  questions: Pick<Question, 'id' | 'correctIndices'>[],
  answers: Record<string, number[]>,
  idkIds: ReadonlySet<string> = new Set()
): QuizScoreSummary {
  const map: Record<string, QuestionOutcome> = {};
  let exact = 0;
  let wrong = 0;
  let idk = 0;
  let skipped = 0;
  let answeredCount = 0;

  for (const q of questions) {
    if (idkIds.has(q.id)) {
      map[q.id] = 'idk';
      idk += 1;
      answeredCount += 1;
      continue;
    }
    const chosen = normalizeSelectedIndices(answers[q.id]);
    if (chosen.length > 0) answeredCount += 1;
    const outcome = evaluateQuestion(q, chosen);
    map[q.id] = outcome;
    if (outcome === 'exact') exact += 1;
    else if (outcome === 'wrong') wrong += 1;
    else skipped += 1;
  }

  const total = questions.length;
  const percentScore = total > 0 ? Math.round((exact / total) * 100) : 0;
  const grade20 = formatMoroccanGrade(exact, total);

  return {
    map,
    exact,
    wrong,
    idk,
    skipped,
    answeredCount,
    total,
    percentScore,
    grade20,
  };
}
