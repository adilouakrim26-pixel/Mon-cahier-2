import type { CourseModule, Lesson, Question, QuizDef } from '../types';

const ABBREVIATION_MAP: Record<string, string[]> = {
  anat: ['anatomie', 'anatomique'],
  osteo: ['osteologie', 'os', 'squelette', 'clavicule', 'humerus', 'femur', 'tibia'],
  arthro: ['arthrologie', 'articulation', 'articulaire'],
  myo: ['myologie', 'muscle', 'musculaire'],
  cardio: ['cardiologie', 'coeur', 'cardiaque', 'myocarde', 'artere'],
  pneumo: ['pneumologie', 'poumon', 'pulmonaire', 'respiratoire', 'bronche'],
  neuro: ['neurologie', 'nerf', 'nerveux', 'cerveau', 'encephale', 'moelle'],
  gastro: ['gastrologie', 'estomac', 'digestif', 'foie', 'intestin'],
  histo: ['histologie', 'tissu', 'cellule', 'epithelium'],
  embryo: ['embryologie', 'embryon', 'foetus', 'developpement'],
  physio: ['physiologie', 'physiologique', 'fonction'],
  biochim: ['biochimie', 'glucide', 'lipide', 'proteine', 'enzyme', 'metabolisme'],
  micro: ['microbiologie', 'bacterie', 'virus', 'champignon'],
  immuno: ['immunologie', 'immunitaire', 'anticorps', 'antigene', 'lymphocyte'],
  hemato: ['hematologie', 'sang', 'sanguin', 'globule', 'anemie'],
  hemo: ['hematologie', 'hemorragie', 'hemoglobine', 'sang'],
  pharmaco: ['pharmacologie', 'medicament', 'posologie', 'dose'],
  semio: ['semiologie', 'symptome', 'signe', 'clinique'],
  radio: ['radiologie', 'imagerie', 'scanner', 'irm'],
  bio: ['biologie', 'cellulaire', 'biologique'],
  ecg: ['electrocardiogramme', 'cardiaque', 'rythme'],
  ta: ['tension', 'arterielle', 'hypertension'],
  idm: ['infarctus', 'myocarde', 'coronaire'],
  avc: ['accident', 'vasculaire', 'cerebral'],
  bpco: ['bronchopneumopathie', 'chronique', 'obstructive'],
  ic: ['insuffisance', 'cardiaque'],
  ir: ['insuffisance', 'renale', 'rein'],
  diab: ['diabete', 'glycemie', 'insuline'],
  infect: ['infectieux', 'infection', 'antibiotique'],
};

const RECENT_SEARCH_KEY = (uid: string) =>
  `mc_recent_searches_v1_${uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'anon'}`;

export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`-]/g, ' ')
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchQuery(raw: string): string[] {
  const norm = normalizeSearchText(raw);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length >= 2);
}

/** Bounded Levenshtein distance for French medical typo tolerance */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return 99;
  const prev = new Array<number>(lb + 1);
  const curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > 2) return 99;
    for (let j = 0; j <= lb; j++) prev[j] = curr[j];
  }
  return prev[lb];
}

function expandTokenVariants(token: string): string[] {
  const variants = [token];
  const mapped = ABBREVIATION_MAP[token];
  if (mapped) variants.push(...mapped);
  return variants;
}

/**
 * Scores a searchable text blob against query tokens.
 * Returns 0 if not all tokens (or their synonym/typo equivalents) match, else positive score.
 */
export function scoreTextMatch(rawQuery: string, fields: { primary: string; secondary?: string }): number {
  const normQ = normalizeSearchText(rawQuery);
  if (!normQ) return 0;

  const normPrimary = normalizeSearchText(fields.primary);
  const normSecondary = fields.secondary ? normalizeSearchText(fields.secondary) : '';
  const combined = normSecondary ? `${normPrimary} ${normSecondary}` : normPrimary;
  if (!combined) return 0;

  // Direct substring hit on primary title
  if (normPrimary === normQ) return 120;
  if (normPrimary.startsWith(normQ)) return 100;
  if (normPrimary.includes(normQ)) return 85;
  if (normSecondary && normSecondary.includes(normQ)) return 60;

  const qTokens = tokenizeSearchQuery(rawQuery);
  if (qTokens.length === 0) return 0;

  const primaryWords = normPrimary.split(' ').filter(Boolean);
  const allWords = combined.split(' ').filter(Boolean);

  let totalScore = 0;
  for (const tok of qTokens) {
    const variants = expandTokenVariants(tok);
    let bestTokScore = 0;

    for (const v of variants) {
      const isSynonym = v !== tok;
      if (primaryWords.some((w) => w === v || w.startsWith(v))) {
        bestTokScore = Math.max(bestTokScore, isSynonym ? 32 : 44);
        continue;
      }
      if (normPrimary.includes(v)) {
        bestTokScore = Math.max(bestTokScore, isSynonym ? 24 : 34);
        continue;
      }
      if (allWords.some((w) => w.startsWith(v) || w.includes(v))) {
        bestTokScore = Math.max(bestTokScore, isSynonym ? 18 : 26);
        continue;
      }
      // Small typo tolerance on tokens >= 4 chars
      if (v.length >= 4) {
        const maxEdits = v.length >= 7 ? 2 : 1;
        for (const w of allWords) {
          if (w.length < 3) continue;
          const dist = editDistance(v, w);
          if (dist <= maxEdits) {
            bestTokScore = Math.max(bestTokScore, dist === 1 ? 16 : 10);
            break;
          }
        }
      }
    }

    if (bestTokScore === 0) return 0;
    totalScore += bestTokScore;
  }

  return totalScore;
}

export interface SmartQuestionHit {
  question: Question;
  score: number;
}

export interface SmartSearchResults {
  modHits: CourseModule[];
  lessonHits: Lesson[];
  quizHits: QuizDef[];
  polyHits: Lesson[];
  questionHits: SmartQuestionHit[];
  total: number;
  suggestedModules: CourseModule[];
  suggestedTerms: string[];
}

export function runSmartSearch(params: {
  query: string;
  modules: CourseModule[];
  lessons: Lesson[];
  quizzes: QuizDef[];
  questions?: Question[];
}): SmartSearchResults {
  const { query, modules, lessons, quizzes, questions = [] } = params;
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      modHits: [],
      lessonHits: [],
      quizHits: [],
      polyHits: [],
      questionHits: [],
      total: 0,
      suggestedModules: [],
      suggestedTerms: [],
    };
  }

  const modHits = modules
    .map((m) => ({
      item: m,
      score: scoreTextMatch(trimmed, {
        primary: `${m.code} ${m.title} ${m.shortTitle || ''}`,
        secondary: `${m.subtitle} ${m.keywords.join(' ')}`,
      }),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.item);

  const lessonHits = lessons
    .map((l) => ({
      item: l,
      score: scoreTextMatch(trimmed, {
        primary: l.title,
        secondary: `${l.moduleTitle || ''} ${l.keywords.join(' ')} ${(l.summaryText || '').slice(0, 1200)}`,
      }),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.item);

  const quizHits = quizzes
    .map((q) => ({
      item: q,
      score: scoreTextMatch(trimmed, {
        primary: q.title,
        secondary: `${q.moduleTitle || ''} ${q.lessonTitle || ''}`,
      }),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.item);

  const polyHits = lessons
    .filter(
      (l) =>
        Boolean(l.driveUrl) ||
        Boolean(l.chunkCount && l.chunkCount > 0) ||
        l.contentType === 'pdf' ||
        Boolean(l.summaryText)
    )
    .map((l) => ({
      item: l,
      score: scoreTextMatch(trimmed, {
        primary: l.title,
        secondary: `${l.moduleTitle || ''} polycop pdf ${l.keywords.join(' ')}`,
      }),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.item);

  // Concept / QCU prompt & explanation matching (bounded scan for snappy typing)
  const questionHits: SmartQuestionHit[] = [];
  if (questions.length > 0 && normalizeSearchText(trimmed).length >= 3) {
    const scoredQs: SmartQuestionHit[] = [];
    for (const q of questions) {
      if (q.options.length < 2 || q.correctIndices.length < 1) continue;
      const sc = scoreTextMatch(trimmed, {
        primary: q.prompt,
        secondary: `${q.lessonTitle || ''} ${q.moduleTitle || ''} ${(q.explanation || '').slice(0, 320)}`,
      });
      if (sc > 0) {
        scoredQs.push({ question: q, score: sc });
      }
    }
    scoredQs.sort((a, b) => b.score - a.score);
    questionHits.push(...scoredQs.slice(0, 4));
  }

  const total =
    modHits.length + lessonHits.length + quizHits.length + polyHits.length + questionHits.length;

  // Helpful fallback suggestions when 0 hits (never leave student stuck)
  let suggestedModules: CourseModule[] = [];
  let suggestedTerms: string[] = [];
  if (total === 0) {
    suggestedModules = modules.slice(0, 4);
    const termFreq = new Map<string, number>();
    for (const l of lessons.slice(0, 60)) {
      for (const tok of tokenizeSearchQuery(l.title)) {
        if (tok.length >= 5) termFreq.set(tok, (termFreq.get(tok) || 0) + 1);
      }
    }
    const qFirst = tokenizeSearchQuery(trimmed)[0] || '';
    suggestedTerms = Array.from(termFreq.keys())
      .map((term) => ({
        term,
        dist: qFirst ? editDistance(qFirst, term) : 99,
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 4)
      .map((x) => x.term);
  }

  return {
    modHits,
    lessonHits,
    quizHits,
    polyHits,
    questionHits,
    total,
    suggestedModules,
    suggestedTerms,
  };
}

export function readRecentSearches(uid: string): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(uid: string, term: string): string[] {
  const clean = term.trim();
  if (clean.length < 2 || typeof localStorage === 'undefined') return readRecentSearches(uid);
  const norm = normalizeSearchText(clean);
  const prev = readRecentSearches(uid).filter((x) => normalizeSearchText(x) !== norm);
  const next = [clean.slice(0, 60), ...prev].slice(0, 5);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY(uid), JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
