import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllStudentLocalState,
  computeQuestionConceptKey,
  readExercisePrefs,
  readMistakes,
  readPolycopPrefs,
  readReaderPrefs,
  recordMistakeResults,
  saveExercisePrefs,
  saveLessonPageProgress,
  savePolycopPrefs,
  saveReaderPrefs,
} from '../src/lib/studentState.ts';
import type { Question } from '../src/types.ts';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const Q_A: Question = {
  id: 'qa',
  lessonId: 'l1',
  moduleId: 'm1',
  prompt: 'La fracture de la clavicule touche le plus souvent quel tiers ?',
  options: ['Tiers moyen', 'Tiers médial'],
  correctIndices: [0],
  questionType: 'QCU',
  difficulty: 'Facile',
  explanation: 'Le tiers moyen de la clavicule est le plus fragile.',
};

const Q_B_SIBLING: Question = {
  id: 'qb',
  lessonId: 'l1',
  moduleId: 'm1',
  prompt: 'Une fracture de la clavicule expose particulièrement à quelle complication ?',
  options: ['Atteinte du plexus brachial', 'Luxation de hanche'],
  correctIndices: [0],
  questionType: 'QCU',
  difficulty: 'Moyen',
  explanation: 'Les éléments vasculo-nerveux sous-claviers sont proches.',
};

describe('studentState — pages viewed, preferences, and concept-level mistake softening', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('tracks distinct pagesViewed and lastTab in saveLessonPageProgress', () => {
    saveLessonPageProgress('u1', 'l1', 2, 10, 'pdf');
    const state = saveLessonPageProgress('u1', 'l1', 5, 10, 'summary');
    assert.equal(state.l1.page, 5);
    assert.equal(state.l1.lastTab, 'summary');
    assert.deepEqual(state.l1.pagesViewed, [2, 5]);
  });

  it('groups mistakes by conceptKey and softens sibling mistakes on exact answers', () => {
    // Both share the same lesson and opening medical concept tokens
    assert.equal(computeQuestionConceptKey(Q_A), computeQuestionConceptKey(Q_B_SIBLING));

    recordMistakeResults('u1', {
      questions: [Q_A],
      outcomes: { qa: 'wrong' },
      isMistakeReview: false,
    });
    assert.equal(readMistakes('u1').qa.streakCorrect, 0);

    // Answering a sibling question on the same concept accurately softens qa (+1 streak)
    recordMistakeResults('u1', {
      questions: [Q_B_SIBLING],
      outcomes: { qb: 'exact' },
      isMistakeReview: false,
    });
    assert.equal(readMistakes('u1').qa.streakCorrect, 1);

    // A second exact review retires qa completely
    recordMistakeResults('u1', {
      questions: [Q_A],
      outcomes: { qa: 'exact' },
      isMistakeReview: true,
    });
    assert.equal(readMistakes('u1').qa, undefined);
  });

  it('persists and clears reader, exercise, and polycop preferences cleanly', () => {
    saveReaderPrefs('u1', { zoom: 1.5, fitMode: 'width', nightPdf: true });
    saveExercisePrefs('u1', { count: 15, format: 'QCU' });
    savePolycopPrefs('u1', { ecoBw: true });

    assert.deepEqual(readReaderPrefs('u1'), { zoom: 1.5, fitMode: 'width', nightPdf: true });
    assert.deepEqual(readExercisePrefs('u1'), { count: 15, format: 'QCU' });
    assert.deepEqual(readPolycopPrefs('u1'), { ecoBw: true });

    clearAllStudentLocalState('u1');
    assert.deepEqual(readReaderPrefs('u1'), { zoom: 1, fitMode: 'page', nightPdf: false });
    assert.deepEqual(readExercisePrefs('u1'), { count: 20, format: 'Mixte' });
    assert.deepEqual(readPolycopPrefs('u1'), { ecoBw: false });
  });
});
