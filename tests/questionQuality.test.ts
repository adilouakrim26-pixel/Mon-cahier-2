import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CourseModule, Lesson, Question } from '../src/types.ts';
import {
  formatCleanExplanation,
  matchLessonHint,
  matchModuleHint,
  parseAndNormalizeQuestionJson,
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

  it('deduplicates identical and semantically overlapping prompts and populates duplicateDetails', () => {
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
    assert.equal(result.duplicateDetails.length, 1);
    assert.match(result.duplicateDetails[0].matchedPrompt, /glénoïdale/i);
  });

  it('resolves hints accurately and formats raw explanation safely', () => {
    assert.equal(matchLessonHint('Ostéologie membre supérieur', LESSONS)?.id, 'les_osteo');
    assert.equal(matchModuleHint('M1', MODULES)?.id, 'mod_anato');
    assert.equal(formatCleanExplanation('Texte {avec} accolades'), 'Texte avec accolades');
  });

  it('repairs BOM, markdown fences, trailing commas, and wrapper objects in parseAndNormalizeQuestionJson', () => {
    const fencedJson = `\uFEFF\`\`\`json
[
  {
    "prompt": "Quel nerf innerve le muscle deltoïde ?",
    "options": ["Nerf axillaire", "Nerf radial", "Nerf ulnaire", "Nerf médian"],
    "correctIndices": [0],
    "explanation": "Le nerf axillaire innerve le deltoïde et le petit rond.",
  },
]
\`\`\``;
    const parsedFenced = parseAndNormalizeQuestionJson(fencedJson);
    assert.equal(parsedFenced.parseError, undefined);
    assert.equal(parsedFenced.items.length, 1);
    assert.ok(parsedFenced.repairedNotes.length >= 2);

    const wrappedProse = `Voici les questions générées :
    [{"prompt": "Quel os forme le squelette du bras ?", "options": ["Humérus", "Radius", "Ulna", "Fémur"], "correctIndices": [0], "explanation": "L'humérus est l'os unique du bras."}]
    Fin du lot.`;
    const parsedProse = parseAndNormalizeQuestionJson(wrappedProse);
    assert.equal(parsedProse.parseError, undefined);
    assert.equal(parsedProse.items.length, 1);

    const singleObject = JSON.stringify({
      prompt: 'Quelle veine chemine dans le sillon delto-pectoral ?',
      options: ['Veine céphalique', 'Veine basilique', 'Veine médiane', 'Veine axillaire'],
      correctAnswer: 'A',
      explanation: 'La veine céphalique parcourt le sillon delto-pectoral.',
    });
    const parsedSingle = parseAndNormalizeQuestionJson(singleObject);
    assert.equal(parsedSingle.parseError, undefined);
    assert.equal(parsedSingle.items.length, 1);
  });

  it('auto-normalizes option maps, A)/B. prefixes, and letter answers during validation', () => {
    const result = validateAndDedupeQuestions({
      rawItems: [
        {
          questionType: 'QCU',
          moduleId: 'mod_anato',
          lessonId: 'les_osteo',
          prompt: 'Quel muscle s’insère sur le tubercule mineur de l’humérus ?',
          options: {
            A: 'A) Muscle supra-épineux',
            B: 'B) Muscle subscapulaire',
            C: 'C) Muscle infra-épineux',
            D: 'D) Muscle petit rond',
          },
          correctAnswer: 'B',
          explanation: 'Le muscle subscapulaire s’insère sur le tubercule mineur (trochin).',
        },
        {
          questionType: 'QCU',
          moduleId: 'mod_anato',
          lessonId: 'les_osteo',
          prompt: 'Quel muscle est abducteur du bras jusqu’à 15 degrés ?',
          options: [
            'A. Muscle deltoïde',
            'B. Muscle grand dorsal',
            'C. Muscle supra-épineux',
            'D. Muscle coraco-brachial',
          ],
          bonneReponse: 'C',
          explanation: 'Le supra-épineux initie les premiers 15 degrés d’abduction.',
        },
      ],
      existingQuestions: [],
      modules: MODULES,
      lessons: LESSONS,
      source: 'json',
    });

    assert.equal(result.accepted.length, 2);
    assert.equal(result.repairedCount, 2);
    assert.equal(result.invalidCount, 0);
    assert.deepEqual(result.accepted[0].options, [
      'Muscle supra-épineux',
      'Muscle subscapulaire',
      'Muscle infra-épineux',
      'Muscle petit rond',
    ]);
    assert.deepEqual(result.accepted[0].correctIndices, [1]);
    assert.deepEqual(result.accepted[1].correctIndices, [2]);
    assert.equal(result.accepted[1].options[2], 'Muscle supra-épineux');
  });
});
