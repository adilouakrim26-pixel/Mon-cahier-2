import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CourseModule, Lesson, Question } from '../src/types.ts';
import {
  formatCleanExplanation,
  matchLessonHint,
  matchModuleHint,
  validateAndDedupeQuestions,
} from '../src/lib/questionQuality.ts';

const MODULES: CourseModule[] = [
  {
    id: 'mod_anato',
    code: 'M1',
    title: 'Anatomie Générale',
    shortTitle: 'Anatomie',
    subtitle: 'Bases anatomiques',
    sortOrder: 1,
    keywords: ['osteologie', 'arthrologie'],
  },
];

const LESSONS: Lesson[] = [
  {
    id: 'les_osteo',
    moduleId: 'mod_anato',
    moduleTitle: 'Anatomie Générale',
    title: 'Ostéologie du membre supérieur',
    fileName: 'osteologie_membre_sup.pdf',
    sortOrder: 1,
    keywords: ['clavicule', 'humerus'],
  },
];

describe('questionQuality — validation, matching & dedup', () => {
  it('accepts a valid QCU, strips braces from explanation, and resolves lessonHint', () => {
    const result = validateAndDedupeQuestions({
      rawItems: [
        {
          questionType: 'QCU',
          lessonHint: 'osteologie_membre_sup.pdf',
          prompt: 'Quel os relie le sternum à la scapula chez l’adulte ?',
          options: ['La clavicule', 'Le radius', 'Le fémur', 'Le tibia'],
          correctIndices: [0],
          explanation: {
            fr: 'La clavicule s’articule médialement avec le sternum et latéralement avec l’acromion.',
            ar: 'التّرقوة كتربط عظم الصدر بالكتف.',
          },
        },
      ],
      existingQuestions: [],
      modules: MODULES,
      lessons: LESSONS,
      source: 'json',
    });

    assert.equal(result.accepted.length, 1);
    assert.equal(result.invalidCount, 0);
    assert.equal(result.duplicateCount, 0);
    assert.equal(result.matchedByHintCount, 1);
    assert.equal(result.accepted[0].lessonId, 'les_osteo');
    assert.equal(result.accepted[0].moduleId, 'mod_anato');
    assert.ok(!result.accepted[0].explanation.includes('{'));
    assert.ok(!result.accepted[0].explanation.includes('}'));
  });

  it('rejects lazy filler options, wrong option counts, and short explanations on QCU', () => {
    const result = validateAndDedupeQuestions({
      rawItems: [
        {
          questionType: 'QCU',
          moduleId: 'mod_anato',
          prompt: 'Question test avec option interdite toutes les réponses ?',
          options: ['Option A', 'Option B', 'Option C', 'Toutes les réponses'],
          correctIndices: [0],
          explanation: 'Explication suffisamment longue et valide.',
        },
        {
          questionType: 'QCU',
          moduleId: 'mod_anato',
          prompt: 'Question avec seulement trois options valides ?',
          options: ['Choix 1', 'Choix 2', 'Choix 3'],
          correctIndices: [0],
          explanation: 'Explication suffisamment longue et valide.',
        },
        {
          questionType: 'QCU',
          moduleId: 'mod_anato',
          prompt: 'Question sans explication complète ?',
          options: ['Choix 1', 'Choix 2', 'Choix 3', 'Choix 4'],
          correctIndices: [1],
          explanation: 'Court',
        },
      ],
      existingQuestions: [],
      modules: MODULES,
      lessons: LESSONS,
    });

    assert.equal(result.accepted.length, 0);
    assert.equal(result.invalidCount, 3);
    assert.equal(result.errors.length, 3);
  });

  it('deduplicates identical and semantically overlapping prompts within the same lesson', () => {
    const existing: Question[] = [
      {
        id: 'q_existing',
        moduleId: 'mod_anato',
        moduleTitle: 'Anatomie Générale',
        lessonId: 'les_osteo',
        lessonTitle: 'Ostéologie du membre supérieur',
        questionType: 'QCU',
        difficulty: 'Moyen',
        prompt: 'Quelle articulation unit l’humérus et la cavité glénoïdale de la scapula ?',
        options: ['Gléno-humérale', 'Acromio-claviculaire', 'Sterno-claviculaire', 'Radio-ulnaire'],
        correctIndices: [0],
        explanation: 'L’articulation gléno-humérale unit la tête humérale à la glène scapulaire.',
      },
    ];

    const result = validateAndDedupeQuestions({
      rawItems: [
        {
          questionType: 'QCU',
          lessonId: 'les_osteo',
          prompt: 'Quelle articulation unit la cavité glénoïdale de la scapula et l’humérus ?',
          options: ['Gléno-humérale', 'Coxofémorale', 'Talo-crurale', 'Fémoro-tibiale'],
          correctIndices: [0],
          explanation: 'Doublon sémantique qui doit être filtré.',
        },
      ],
      existingQuestions: existing,
      modules: MODULES,
      lessons: LESSONS,
    });

    assert.equal(result.accepted.length, 0);
    assert.equal(result.duplicateCount, 1);
  });

  it('resolves hints accurately and formats raw explanation safely', () => {
    assert.equal(matchLessonHint('Ostéologie membre supérieur', LESSONS)?.id, 'les_osteo');
    assert.equal(matchModuleHint('M1', MODULES)?.id, 'mod_anato');
    assert.equal(formatCleanExplanation('Texte {avec} accolades'), 'Texte avec accolades');
  });
});
