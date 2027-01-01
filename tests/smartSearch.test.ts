import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSearchText,
  runSmartSearch,
  scoreTextMatch,
} from '../src/lib/smartSearch.ts';
import type { CourseModule, Lesson, Question, QuizDef } from '../src/types.ts';

const SAMPLE_MODULES: CourseModule[] = [
  {
    id: 'm1',
    code: 'ANAT1',
    title: 'Anatomie générale et ostéologie',
    shortTitle: 'Anatomie',
    subtitle: 'Membre supérieur et thorax',
    sortOrder: 1,
    keywords: ['osteologie', 'clavicule'],
  },
  {
    id: 'm2',
    code: 'CARD1',
    title: 'Cardiologie clinique',
    shortTitle: 'Cardiologie',
    subtitle: 'ECG et insuffisance cardiaque',
    sortOrder: 2,
    keywords: ['coeur', 'electrocardiogramme'],
  },
];

const SAMPLE_LESSONS: Lesson[] = [
  {
    id: 'l1',
    moduleId: 'm1',
    moduleTitle: 'Anatomie générale et ostéologie',
    title: 'Ostéologie du membre supérieur : clavicule et humérus',
    fileName: 'osteologie.pdf',
    contentType: 'pdf',
    summaryText: 'La clavicule relie le sternum à l’acromion. Fracture fréquente au tiers moyen.',
    keywords: ['clavicule', 'sternum'],
  },
  {
    id: 'l2',
    moduleId: 'm2',
    moduleTitle: 'Cardiologie clinique',
    title: 'Lecture de l’électrocardiogramme normal',
    fileName: 'ecg.pdf',
    contentType: 'summary',
    summaryText: 'Onde P dépolarisation auriculaire, complexe QRS dépolarisation ventriculaire.',
    keywords: ['ecg', 'rythme'],
  },
];

const SAMPLE_QUIZZES: QuizDef[] = [
  {
    id: 'qz1',
    title: 'Série 1 — Ostéologie',
    moduleId: 'm1',
    moduleTitle: 'Anatomie générale et ostéologie',
    lessonId: 'l1',
    lessonTitle: 'Ostéologie du membre supérieur',
    questionIds: ['q1'],
    source: 'bank',
  },
];

const SAMPLE_QUESTIONS: Question[] = [
  {
    id: 'q1',
    moduleId: 'm1',
    moduleTitle: 'Anatomie générale et ostéologie',
    lessonId: 'l1',
    lessonTitle: 'Ostéologie du membre supérieur',
    prompt: 'Quelle partie de la clavicule est la plus exposée aux fractures ?',
    options: ['Tiers moyen', 'Extrémité médiale', 'Bord postérieur', 'Tubercule conoïde'],
    correctIndices: [0],
    questionType: 'QCU',
    difficulty: 'Moyen',
    explanation: 'Le tiers moyen présente une courbure fragile.',
  },
];

describe('smartSearch — accents, abbreviations, typo tolerance, and 0-hit suggestions', () => {
  it('strips French accents and punctuation during normalization', () => {
    assert.equal(normalizeSearchText("L'électrocardiogramme : ostéologie!"), 'l electrocardiogramme osteologie');
  });

  it('matches accented titles when query omits accents', () => {
    const res = runSmartSearch({
      query: 'osteologie humerus',
      modules: SAMPLE_MODULES,
      lessons: SAMPLE_LESSONS,
      quizzes: SAMPLE_QUIZZES,
      questions: SAMPLE_QUESTIONS,
    });
    assert.equal(res.lessonHits[0]?.id, 'l1');
  });

  it('expands medical abbreviations (cardio, ecg, osteo)', () => {
    assert.ok(scoreTextMatch('ecg', { primary: SAMPLE_LESSONS[1].title }) > 0);
    const res = runSmartSearch({
      query: 'cardio',
      modules: SAMPLE_MODULES,
      lessons: SAMPLE_LESSONS,
      quizzes: SAMPLE_QUIZZES,
    });
    assert.ok(res.modHits.some((m) => m.id === 'm2'));
  });

  it('tolerates minor spelling typos (e.g., cardilogie, fractur)', () => {
    const res = runSmartSearch({
      query: 'cardilogie',
      modules: SAMPLE_MODULES,
      lessons: SAMPLE_LESSONS,
      quizzes: SAMPLE_QUIZZES,
    });
    assert.ok(res.modHits.some((m) => m.id === 'm2'));

    const qRes = runSmartSearch({
      query: 'fracturs',
      modules: SAMPLE_MODULES,
      lessons: SAMPLE_LESSONS,
      quizzes: SAMPLE_QUIZZES,
      questions: SAMPLE_QUESTIONS,
    });
    assert.ok(qRes.questionHits.some((h) => h.question.id === 'q1'));
  });

  it('provides fallback module/term suggestions when query returns 0 hits', () => {
    const res = runSmartSearch({
      query: 'xyznotfoundterm',
      modules: SAMPLE_MODULES,
      lessons: SAMPLE_LESSONS,
      quizzes: SAMPLE_QUIZZES,
      questions: SAMPLE_QUESTIONS,
    });
    assert.equal(res.total, 0);
    assert.ok(res.suggestedModules.length > 0);
    assert.ok(res.suggestedTerms.length > 0);
  });
});
