import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';

const DATABASE_ID = 'ai-studio-android-conceptv-47902a8a-f5f1-4661-a132-f61b07b673d8';
const BATCH_SIZE = 20;

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l',
  'et', 'ou', 'en', 'au', 'aux',
  'cours', 'lecon', 'chapitre', 'chap', 'module', 'partie', 'part',
  'section', 'resume', 'polycop', 'polycopie', 'pdf', 'ips1', 's1', 's2',
  'fiche', 'notes',
]);

const LAZY_FILLER_OPTIONS = new Set([
  'toutes les reponses',
  'toutes ces reponses',
  'aucune des reponses',
  'toutes les propositions',
  'aucune des propositions',
  'a et b',
  'b et c',
  'a et c',
  'all of the above',
  'none of the above',
]);

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTokens(raw, minLen = 3) {
  return new Set(
    normalizeText(raw)
      .split(' ')
      .filter((t) => t.length >= minLen && !STOP_WORDS.has(t))
  );
}

function computeSimilarity(a, b) {
  const minCount = Math.min(a.size, b.size);
  if (minCount === 0) return { jaccard: 0, overlapRatio: 0, minCount: 0 };
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return {
    jaccard: union > 0 ? intersection / union : 0,
    overlapRatio: intersection / minCount,
    minCount,
  };
}

function isDuplicate(norm, tokens, seenList) {
  for (const prev of seenList) {
    if (prev.norm === norm) return true;
    const { jaccard, overlapRatio, minCount } = computeSimilarity(tokens, prev.tokens);
    if (jaccard >= 0.62) return true;
    if (minCount >= 4 && overlapRatio >= 0.78) return true;
  }
  return false;
}

function cleanExplanation(raw) {
  if (!raw) return '';
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  return text.replace(/[{}]/g, '').replace(/\s+\n/g, '\n').trim().slice(0, 1500);
}

function timestampToMs(val) {
  if (typeof val === 'number') return val;
  if (val && typeof val.toMillis === 'function') return val.toMillis();
  if (val && typeof val._seconds === 'number') return val._seconds * 1000;
  if (val && typeof val.seconds === 'number') return val.seconds * 1000;
  return Number.MAX_SAFE_INTEGER;
}

function isQuotaError(err) {
  const status = err?.status ?? err?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    status === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    /429|resource_exhausted|quota|rate.?limit/i.test(msg)
  );
}

const QCU_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      questionType: { type: 'string', enum: ['QCU'] },
      difficulty: { type: 'string', enum: ['Facile', 'Moyen', 'Difficile'] },
      prompt: { type: 'string' },
      options: { type: 'array', items: { type: 'string' }, minItems: 4, maxItems: 4 },
      correctIndices: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 1 },
      explanation: { type: 'string' },
    },
    required: ['questionType', 'difficulty', 'prompt', 'options', 'correctIndices', 'explanation'],
    additionalProperties: false,
  },
};

function isInsideCasablancaNightWindow() {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Casablanca',
    hour: '2-digit',
    hour12: false,
  }).format(new Date());
  const hour = Number(hourStr);
  return hour >= 22 || hour < 6;
}

async function main() {
  const geminiApiKey = (process.env.GEMINI_API_KEY || '').trim();
  const rawServiceAccount = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const forceRun = process.env.FORCE_RUN === 'true';

  if (!forceRun && !isInsideCasablancaNightWindow()) {
    console.log('Outside 22:00–06:00 Africa/Casablanca window. Exiting cleanly.');
    return;
  }

  if (!geminiApiKey) {
    console.error('Missing GEMINI_API_KEY secret.');
    process.exit(1);
  }
  if (!rawServiceAccount) {
    console.error('Missing FIREBASE_SERVICE_ACCOUNT_JSON secret.');
    process.exit(1);
  }

  const serviceAccount = JSON.parse(rawServiceAccount);
  initializeApp({ credential: cert(serviceAccount) });
  // Strictly connect to the named Firestore database (NEVER default!)
  const db = getFirestore(DATABASE_ID);

  const [modulesSnap, lessonsSnap, questionsSnap] = await Promise.all([
    db.collection('modules').where('visibility', '==', 'public').get(),
    db.collection('lessons').where('visibility', '==', 'public').get(),
    db.collection('questions').where('visibility', '==', 'public').get(),
  ]);

  const modules = new Map();
  modulesSnap.forEach((d) => modules.set(d.id, { id: d.id, ...d.data() }));

  const lessons = [];
  lessonsSnap.forEach((d) => lessons.push({ id: d.id, ...d.data() }));

  if (lessons.length === 0) {
    console.log('No published lessons found. Exiting.');
    return;
  }

  const totalByLesson = new Map();
  const qcuByLesson = new Map();
  const promptsByLesson = new Map();
  const seenByLesson = new Map();

  questionsSnap.forEach((d) => {
    const q = d.data();
    const lid = String(q.lessonId || '');
    if (!lid) return;
    totalByLesson.set(lid, (totalByLesson.get(lid) || 0) + 1);
    if (String(q.questionType || 'QCU').toUpperCase() === 'QCU') {
      qcuByLesson.set(lid, (qcuByLesson.get(lid) || 0) + 1);
    }
    const prompt = String(q.prompt || '').trim();
    if (prompt) {
      const list = promptsByLesson.get(lid) || [];
      list.push(prompt);
      promptsByLesson.set(lid, list);

      const seen = seenByLesson.get(lid) || [];
      seen.push({ norm: normalizeText(prompt), tokens: extractTokens(prompt, 3) });
      seenByLesson.set(lid, seen);
    }
  });

  // Exact 4-tier ranking:
  // 1) fewest total questions (0 first)
  // 2) fewest QCU
  // 3) rich summary/content first
  // 4) oldest lesson
  lessons.sort((a, b) => {
    const ta = totalByLesson.get(a.id) || 0;
    const tb = totalByLesson.get(b.id) || 0;
    if (ta !== tb) return ta - tb;

    const qa = qcuByLesson.get(a.id) || 0;
    const qb = qcuByLesson.get(b.id) || 0;
    if (qa !== qb) return qa - qb;

    const ra = (String(a.summaryText || '').trim().length >= 80 || Number(a.chunkCount || 0) > 0 || a.contentType === 'pdf');
    const rb = (String(b.summaryText || '').trim().length >= 80 || Number(b.chunkCount || 0) > 0 || b.contentType === 'pdf');
    if (ra !== rb) return ra ? -1 : 1;

    const ageDiff = timestampToMs(a.createdAt) - timestampToMs(b.createdAt);
    if (ageDiff !== 0) return ageDiff;
    return a.id.localeCompare(b.id);
  });

  const target = lessons[0];
  const mod = modules.get(target.moduleId) || null;
  const moduleTitle = mod?.title || target.moduleTitle || 'Sciences infirmières IPS1';
  const lessonTitle = String(target.title || 'Leçon').trim();
  const lessonContent = String(target.summaryText || '').trim().slice(0, 6000);
  const existingPrompts = (promptsByLesson.get(target.id) || []).slice(0, 35);

  console.log(`Target lesson: "${lessonTitle}" (${totalByLesson.get(target.id) || 0} Q existing)`);

  const existingBlock =
    existingPrompts.length > 0
      ? `\n\nQuestions DÉJÀ EXISTANTES à ne PAS répéter ni paraphraser :\n${existingPrompts
          .map((p, i) => `${i + 1}. ${p.slice(0, 220)}`)
          .join('\n')}`
      : '\n\nAucune question existante pour ce cours.';

  const contentBlock = lessonContent
    ? `\n\nContenu / résumé du cours :\n${lessonContent}`
    : '\n\n(Pas de résumé texte détaillé : appuie-toi sur le programme officiel IPS1 / UM6SS.)';

  const systemInstruction = `Tu es un enseignant expert en sciences infirmières (IPS1 — UM6SS, Maroc).
Génère EXACTEMENT ${BATCH_SIZE} QCU en français :
- questionType : "QCU"
- 4 options distinctes, réalistes, sans options paresseuses ("Toutes les réponses", "Aucune des réponses", "A et B", etc.)
- correctIndices : EXACTEMENT 1 entier entre 0 et 3 (répartis A/B/C/D)
- difficulty : varie entre "Facile", "Moyen" et "Difficile"
- explanation : concise en français + courte astuce arabe optionnelle, SANS '{' ni '}', <= 900 caractères.
- Évite toute répétition avec les questions existantes.`;

  const ai = new GoogleGenAI({ apiKey: geminiApiKey });

  let rawText = '';
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Module : ${moduleTitle}\nCours : ${lessonTitle}${contentBlock}${existingBlock}\n\nGénère ${BATCH_SIZE} nouveaux QCU.`,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: QCU_SCHEMA,
      },
      store: false,
    });
    rawText = String(interaction.output_text || '').trim();
  } catch (err) {
    if (isQuotaError(err)) {
      console.log('HTTP 429 / Quota reached — stopping cleanly until next scheduled night run.');
      return;
    }
    throw err;
  }

  let parsed = [];
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const s = rawText.indexOf('[');
    const e = rawText.lastIndexOf(']');
    if (s >= 0 && e > s) parsed = JSON.parse(rawText.slice(s, e + 1));
  }
  const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];

  const seenList = [...(seenByLesson.get(target.id) || [])];
  const accepted = [];
  let dupCount = 0;
  let qualCount = 0;

  for (const item of items) {
    const prompt = String(item?.prompt || '').trim();
    const options = Array.isArray(item?.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];
    const correctIndices = Array.isArray(item?.correctIndices)
      ? [...new Set(item.correctIndices.map(Number).filter(Number.isInteger))]
      : [];
    const explanation = cleanExplanation(item?.explanation);

    if (prompt.length < 12 || prompt.length > 1500) { qualCount += 1; continue; }
    if (options.length !== 4) { qualCount += 1; continue; }
    const optSet = new Set();
    let badOpt = false;
    for (const o of options) {
      const no = normalizeText(o);
      if (no.length < 2 || LAZY_FILLER_OPTIONS.has(no) || optSet.has(no)) { badOpt = true; break; }
      optSet.add(no);
    }
    if (badOpt) { qualCount += 1; continue; }
    if (correctIndices.length !== 1 || correctIndices[0] < 0 || correctIndices[0] > 3) { qualCount += 1; continue; }
    if (explanation.length < 8 || explanation.includes('{') || explanation.includes('}')) { qualCount += 1; continue; }

    const norm = normalizeText(prompt);
    const tokens = extractTokens(prompt, 3);
    if (isDuplicate(norm, tokens, seenList)) { dupCount += 1; continue; }
    seenList.push({ norm, tokens });

    const diff = ['Facile', 'Moyen', 'Difficile'].includes(item?.difficulty) ? item.difficulty : 'Moyen';
    accepted.push({
      moduleId: String(target.moduleId || ''),
      moduleTitle,
      lessonId: target.id,
      lessonTitle,
      questionType: 'QCU',
      difficulty: diff,
      prompt: prompt.slice(0, 1500),
      options,
      correctIndices,
      explanation,
      source: 'ai',
      visibility: 'public',
      createdBy: 'github-nightly-bot',
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  console.log(`Validated: ${accepted.length} accepted, ${dupCount} duplicates skipped, ${qualCount} quality skipped.`);

  if (accepted.length === 0) return;

  const batch = db.batch();
  for (const q of accepted) {
    const ref = db.collection('questions').doc();
    batch.set(ref, q);
  }
  await batch.commit();

  const version = Date.now();
  await db.doc('app_config/sync').set(
    {
      questionsVersion: version,
      visibility: 'public',
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(`Saved ${accepted.length} QCU to named DB and bumped questionsVersion=${version}.`);
}

main().catch((err) => {
  console.error('Nightly QCU error:', err);
  process.exit(1);
});
