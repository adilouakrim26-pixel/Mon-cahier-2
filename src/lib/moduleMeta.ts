import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Baby,
  Bone,
  BookOpen,
  Brain,
  ClipboardList,
  Dna,
  Droplets,
  Eye,
  FileText,
  FlaskConical,
  HeartPulse,
  Microscope,
  Pill,
  ShieldPlus,
  Stethoscope,
  Syringe,
  Thermometer,
  Users,
  Wind,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';

function normalizeText(value = ''): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const KNOWN_ABBRS: Array<{ match: RegExp; abbr: string }> = [
  { match: /\bintro(duction)?\b/, abbr: 'INTRO' },
  { match: /methodologie.*universitaire|\bmtu\b/, abbr: 'MTU' },
  { match: /anatomie|\banat\b/, abbr: 'ANATOMIE' },
  { match: /psychologie|\bpsych\b/, abbr: 'PSYCHO' },
  { match: /epidemio|\bsante publique/, abbr: 'SP' },
  { match: /biologie|\bbio\b/, abbr: 'BIOLOGIE' },
  { match: /physiologie|\bphysio\b/, abbr: 'PHYS' },
  { match: /semiologie|\bsemio\b/, abbr: 'SÉMIO' },
  { match: /pharmacologie|\bpharm\b/, abbr: 'PHARM' },
  { match: /microbiologie|\bmicro\b/, abbr: 'MICRO' },
  { match: /biochimie|\bbioch\b/, abbr: 'BIOCH' },
  { match: /chimie|\bchim\b/, abbr: 'CHIM' },
  { match: /hematologie|\bhemato\b/, abbr: 'HÉMATO' },
  { match: /immunologie|\bimmuno\b/, abbr: 'IMMUNO' },
  { match: /hygiene|prevention|\bhyg\b/, abbr: 'HYG' },
  { match: /soins.*infirmier|\bsi\b|nursing/, abbr: 'INTRO' },
  { match: /sociologie|\bsocio\b/, abbr: 'SOCIO' },
  { match: /ethique|deontologie|\bethiq\b/, abbr: 'ÉTHIQ' },
  { match: /terminologie|\bterm\b/, abbr: 'TERM' },
  { match: /communication|\bcomm\b/, abbr: 'COMM' },
  { match: /urgence|reanim|secour/, abbr: 'URG' },
  { match: /genetique|embryo/, abbr: 'GÉNÉT' },
  { match: /parasito/, abbr: 'PARA' },
  { match: /droit|legislation/, abbr: 'DROIT' },
  { match: /statistique|biostat/, abbr: 'STAT' },
  { match: /francais|\bfr\b/, abbr: 'FR' },
  { match: /anglais|\beng\b/, abbr: 'ANG' },
  { match: /informatique|\binfo\b/, abbr: 'INFO' },
];

const STOP_WORDS = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'et',
  'en',
  'a',
  'au',
  'aux',
  'd',
  'l',
  'pour',
  'sur',
  'par',
  'dans',
  'avec',
]);

/**
 * Produces a short, crisp, never-truncated abbreviation for any module tile (e.g. MTU, ANAT, PHYS).
 */
export function getModuleAbbreviation(mod: Pick<CourseModule, 'code' | 'shortTitle' | 'title'>): string {
  const cleanCode = (mod.code || '').trim().toUpperCase();
  if (cleanCode && cleanCode.length <= 6 && !/\s/.test(cleanCode)) {
    return cleanCode;
  }

  const hay = normalizeText(`${mod.shortTitle || ''} ${mod.title || ''} ${mod.code || ''}`);
  for (const rule of KNOWN_ABBRS) {
    if (rule.match.test(hay)) return rule.abbr;
  }

  const words = normalizeText(mod.shortTitle || mod.title || mod.code || '')
    .replace(/['’\-_/()]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));

  if (words.length >= 2) {
    return words
      .slice(0, 4)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  if (words.length === 1) {
    return words[0].slice(0, 5).toUpperCase();
  }
  return 'MOD';
}

/**
 * Infers semester S1 or S2 cleanly from optional module.semester or metadata keywords.
 * Defaults existing untagged IPS1 modules to S1.
 */
export function getModuleSemester(mod: CourseModule): 'S1' | 'S2' {
  if (mod.semester === 'S2' || mod.semester === 'S1') return mod.semester;
  const hay = normalizeText(`${mod.code} ${mod.title} ${mod.subtitle || ''} ${mod.keywords.join(' ')}`);
  if (/\bs2\b|semestre\s*2|2e\s*semestre|second\s*semestre/.test(hay)) {
    return 'S2';
  }
  return 'S1';
}

export interface LessonTopicVisual {
  icon: LucideIcon;
  accent: string;
  soft: string;
}

/**
 * Gives every lesson inside a module its own distinct visual fingerprint
 * using a topic-specific icon and harmonious emerald / violet / crimson / gold / teal tone.
 * Zero blue anywhere.
 */
export function getLessonTopicVisual(lesson: Pick<Lesson, 'title' | 'keywords' | 'contentType'>, index = 0): LessonTopicVisual {
  const hay = normalizeText(`${lesson.title} ${(lesson.keywords || []).join(' ')}`);

  // Palette strictly: Emerald, Violet, Crimson Red, Teal-Green, Warm Gold — NO BLUE
  const emerald = { accent: '#15803D', soft: 'rgba(21, 128, 61, 0.12)' };
  const violet = { accent: '#7C3AED', soft: 'rgba(124, 58, 237, 0.12)' };
  const crimson = { accent: '#DC2626', soft: 'rgba(220, 38, 38, 0.11)' };
  const teal = { accent: '#0F766E', soft: 'rgba(15, 118, 110, 0.12)' };
  const gold = { accent: '#B45309', soft: 'rgba(180, 83, 9, 0.11)' };

  if (/cardio|coeur|coeur|vascul|arter|vein|ecg|tension|pouls|choc|hemorrag/.test(hay)) {
    return { icon: HeartPulse, ...crimson };
  }
  if (/respir|poumon|ventilat|thorax|bronch|dyspnee|o2|oxyg|trach/.test(hay)) {
    return { icon: Wind, ...teal };
  }
  if (/neuro|cerveau|nerv|psych|conscienc|memoir|stress|emotion|sommeil|douleur/.test(hay)) {
    return { icon: Brain, ...violet };
  }
  if (/os\b|osteo|squelett|articul|fractur|muscl|rachis|membre|locomot/.test(hay)) {
    return { icon: Bone, ...gold };
  }
  if (/sang|hemato|globul|plaquet|immuno|inflammat|lymph|groupe|transfus/.test(hay)) {
    return { icon: Droplets, ...crimson };
  }
  if (/inject|vaccin|seringue|perfus|cathet|voie|prelevement|aseps|pansement/.test(hay)) {
    return { icon: Syringe, ...emerald };
  }
  if (/medicament|pharm|posolog|traitement|antibio|dose|galeniq|tox/.test(hay)) {
    return { icon: Pill, ...violet };
  }
  if (/hygien|sterilis|desinfect|nosocom|lavage|protect|prevent|risque|securit/.test(hay)) {
    return { icon: ShieldPlus, ...emerald };
  }
  if (/bacter|virus|microb|parasit|cellul|histolog|tissu|microscop/.test(hay)) {
    return { icon: Microscope, ...violet };
  }
  if (/chim|bioch|molecule|acide|enzyme|metabol|glucose|protein|glucid|lipid|ion/.test(hay)) {
    return { icon: FlaskConical, ...teal };
  }
  if (/adn|arn|genet|chromosom|embryo|heredit/.test(hay)) {
    return { icon: Dna, ...violet };
  }
  if (/fievre|temp|hypertherm|constante|parametre|signe vital|surveill/.test(hay)) {
    return { icon: Thermometer, ...crimson };
  }
  if (/oeil|vision|ophtalm|sens|audition|orl/.test(hay)) {
    return { icon: Eye, ...teal };
  }
  if (/pediat|bebe|nouveau|matern|obstetr|grossess|enfant/.test(hay)) {
    return { icon: Baby, ...gold };
  }
  if (/ethiq|deontolog|droit|communic|relation|patient|equipe|socio|ecoute/.test(hay)) {
    return { icon: Users, ...gold };
  }
  if (/examen|cliniqu|semio|diagnost|interrogat|auscult|bilan/.test(hay)) {
    return { icon: Stethoscope, ...emerald };
  }
  if (/urgence|reanim|arret|rcp|secour|triage/.test(hay)) {
    return { icon: Activity, ...crimson };
  }
  if (/method|plan|note|recherche|lecture|bibliograph|redaction|oral|expose|trava/.test(hay)) {
    return { icon: ClipboardList, ...emerald };
  }

  // Fallback rotation so even general lessons still feel visually varied
  const fallbackIcons: LucideIcon[] = [BookOpen, FileText, ClipboardList, Stethoscope];
  const fallbackTones = [emerald, violet, teal, gold];
  const slot = index % 4;
  return {
    icon: fallbackIcons[slot],
    ...fallbackTones[slot],
  };
}

const FRENCH_SMALL_WORDS = new Set([
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'et',
  'en',
  'au',
  'aux',
  'a',
  'par',
  'pour',
  'sur',
  'dans',
  'avec',
]);

const NOISE_WORDS_RE =
  /\b(resume|résumé|resumes|résumés|polycop|polycope|polycopie|polycopié|cours|support|diapo|diaporama|pdf|final|complet|complete|complète|fiche|synthese|synthèse|corrige|corrigé|ips1|um6ss|s1|s2|v\d+|extrait|annexe|version)\b/gi;

const STRUCTURAL_MARKER_RE =
  /\b(chapitre|chap|ch\.?|partie|part\.?|pt\.?|séance|seance|cours|leçon|lecon|axe|thème|theme|séquence|sequence|td|tp)\s*[-–:#.]?\s*(\d{1,3}|[ivx]{1,4})\b/gi;

const ROMAN_MAP: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
  xiii: 13,
  xiv: 14,
  xv: 15,
};

function parseMarkerNumber(raw: string): number {
  const clean = raw.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  return ROMAN_MAP[clean] || 0;
}

function normalizeMarkerLabel(rawKind: string, num: number): { label: string; rank: number } {
  const k = normalizeText(rawKind).replace(/\./g, '');
  if (k === 'chapitre' || k === 'chap' || k === 'ch') return { label: `Chap ${num}`, rank: 1 };
  if (k === 'partie' || k === 'part' || k === 'pt') return { label: `Partie ${num}`, rank: 2 };
  if (k === 'axe') return { label: `Axe ${num}`, rank: 3 };
  if (k === 'theme') return { label: `Thème ${num}`, rank: 4 };
  if (k === 'sequence') return { label: `Séq. ${num}`, rank: 5 };
  if (k === 'seance') return { label: `Séance ${num}`, rank: 6 };
  if (k === 'cours' || k === 'lecon') return { label: `Cours ${num}`, rank: 7 };
  if (k === 'td') return { label: `TD ${num}`, rank: 8 };
  if (k === 'tp') return { label: `TP ${num}`, rank: 9 };
  return { label: `Chap ${num}`, rank: 10 };
}

export interface SmartLessonDisplay {
  /** Final concise title ready for display (e.g. "Chap 1 · Indicateurs", "Chap 2", "S Nerveux"). */
  displayTitle: string;
  /** Extracted structural marker when present (e.g. "Chap 1", "Partie 2"). */
  marker: string | null;
  /** Numeric chapter/part order extracted for natural sorting. */
  orderNum: number | null;
  /** Kind rank for stable sorting when mixed markers exist. */
  orderRank: number;
  /** Cleaned topic subtitle without redundant module/sibling prefix or marker. */
  topicPart: string;
}

function applySmartCase(text: string): string {
  const trimmed = text
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—.,:;|/]+|[\s\-–—.,:;|/]+$/g, '')
    .trim();
  if (!trimmed) return '';

  const words = trimmed.split(' ').map((word, idx) => {
    if (word === 'App.' || word === 'Intro' || word === 'Gén.' || word === 'Syst.') return word;
    if (/^[A-ZÀ-Ÿ]{2,5}$/.test(word)) return word;
    const lower = word.toLowerCase();
    if (idx > 0 && FRENCH_SMALL_WORDS.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });

  // Drop dangling French connector words at the very start or end after stripping
  while (words.length > 1 && FRENCH_SMALL_WORDS.has(words[0].toLowerCase())) {
    words.shift();
  }
  while (words.length > 1 && FRENCH_SMALL_WORDS.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  if (words.length > 0) {
    words[0] =
      words[0] === 'App.' ||
      words[0] === 'Intro' ||
      words[0] === 'Gén.' ||
      words[0] === 'Syst.' ||
      /^[A-ZÀ-Ÿ]{2,5}$/.test(words[0])
        ? words[0]
        : words[0].charAt(0).toUpperCase() + words[0].slice(1);
  }
  return words.join(' ').trim();
}

function stripNoiseAndShorthand(raw: string): string {
  const cleaned = raw
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*[-–—|:]\s*/g, ' ')
    .replace(/\([^)]*(?:resume|résumé|pdf|polycop|ips1|um6ss|s1|s2|v\d+)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(NOISE_WORDS_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—.,:;|/]+|[\s\-–—.,:;|/]+$/g, '')
    .trim();

  // Only condense long filler words when the title is long so standard clear terms
  // ("Biologie cellulaire", "Système nerveux", "Examen clinique") stay 100% readable.
  if (cleaned.length > 34) {
    return cleaned
      .replace(/\bintroduction\b/gi, 'Intro')
      .replace(/\bg[eé]n[eé]ralit[eé]s\b/gi, 'Gén.')
      .replace(/\bappareil\b/gi, 'App.')
      .replace(/\bsyst[eè]mes?\b/gi, 'Syst.')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return cleaned;
}

function extractMarkerAndBody(raw: string): {
  marker: string | null;
  orderNum: number | null;
  orderRank: number;
  body: string;
} {
  const working = raw
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*[-–—|:]\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // First check explicit structural markers anywhere in the title (start, middle, OR end!)
  STRUCTURAL_MARKER_RE.lastIndex = 0;
  const match = STRUCTURAL_MARKER_RE.exec(working);
  if (match) {
    const rawKind = match[1];
    const num = parseMarkerNumber(match[2]);
    if (num > 0) {
      const { label, rank } = normalizeMarkerLabel(rawKind, num);
      const body = (working.slice(0, match.index) + ' ' + working.slice(match.index + match[0].length))
        .replace(/^\d{1,3}\s*[.)\-–]?\s*/, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      return { marker: label, orderNum: num, orderRank: rank, body };
    }
  }

  // Next check leading number ("08 Systeme nerveux résumé" -> orderNum: 8)
  const leadNumMatch = working.match(/^(\d{1,3})\s*[.)\-–]?\s+(.+)$/);
  if (leadNumMatch) {
    const num = parseInt(leadNumMatch[1], 10);
    return {
      marker: null,
      orderNum: num > 0 ? num : null,
      orderRank: 20,
      body: leadNumMatch[2].trim(),
    };
  }

  // Next check trailing number / Roman numeral ("Sante Publique 2", "Sante Publique II")
  const trailNumMatch = working.match(/^(.+?)\s+(\d{1,2}|[IVX]{1,4})$/);
  if (trailNumMatch) {
    const num = parseMarkerNumber(trailNumMatch[2]);
    if (num > 0 && num <= 30 && trailNumMatch[1].trim().length >= 3) {
      return {
        marker: null,
        orderNum: num,
        orderRank: 25,
        body: trailNumMatch[1].trim(),
      };
    }
  }

  return { marker: null, orderNum: null, orderRank: 99, body: working };
}

function tokenizeNormalizedWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-zA-ZÀ-ÿ0-9]+|[^a-zA-ZÀ-ÿ0-9]+$/g, ''))
    .filter(Boolean);
}

function isExactOrPluralMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    if (a + 's' === b || b + 's' === a || a + 'x' === b || b + 'x' === a) return true;
  }
  return false;
}

/**
 * Strips a leading word sequence matching the parent module's name/tokens strictly
 * (never chopping partial roots like "biolo" out of "Biologie cellulaire").
 */
function stripModulePrefix(
  body: string,
  module?: Pick<CourseModule, 'title' | 'shortTitle' | 'code'> | null
): string {
  if (!module) return body;
  const candidateTokenLists = [module.title, module.shortTitle, module.code]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) =>
      normalizeText(v)
        .replace(/[_.\-–—/()]+/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0 && !FRENCH_SMALL_WORDS.has(w))
    )
    .filter((arr) => arr.length > 0);

  if (candidateTokenLists.length === 0) return body;

  const words = tokenizeNormalizedWords(body);
  if (words.length <= 1) return body;

  const modWordSet = new Set<string>();
  candidateTokenLists.forEach((arr) => arr.forEach((w) => modWordSet.add(w)));

  // Walk leading words while they strictly match module title words or French connectors
  let cut = 0;
  let matchedContentWords = 0;
  while (cut < words.length) {
    const norm = normalizeText(words[cut]);
    if (FRENCH_SMALL_WORDS.has(norm)) {
      if (matchedContentWords > 0) cut++;
      else break;
      continue;
    }
    const isModMatch = Array.from(modWordSet).some((mw) => isExactOrPluralMatch(norm, mw));
    if (isModMatch) {
      matchedContentWords++;
      cut++;
    } else {
      break;
    }
  }

  if (matchedContentWords === 0 || cut === 0) return body;

  // Guard: if the title is literally a compound concept sharing only 1 word with the module
  // (e.g. "Biologie cellulaire" inside "Biologie cellulaire, microbiologie et biochimie"),
  // do NOT chop "Biologie" off unless the prefix clearly repeated >=2 words of the module name
  // or matched the standalone short code/prefix (e.g. "Anatomie du ...").
  const remainingWords = words.slice(cut);
  const rest = remainingWords.join(' ').trim();
  if (!rest) {
    const normBody = normalizeText(body);
    const isFullModuleName = [module.title, module.shortTitle, module.code]
      .filter((v): v is string => Boolean(v && v.trim()))
      .some((m) => normalizeText(m) === normBody);
    return isFullModuleName ? '' : body;
  }

  const singleWordAdjectiveNext =
    matchedContentWords === 1 &&
    remainingWords.length === 1 &&
    !FRENCH_SMALL_WORDS.has(normalizeText(words[cut - 1] || '')) &&
    !/^(du|de|des|la|l)$/i.test(words[cut] || '');
  if (singleWordAdjectiveNext && normalizeText(body) !== normalizeText(module.title)) {
    // Wait: if remaining is a single adjective like "cellulaire", keep "Biologie cellulaire"!
    return body;
  }

  // Also preserve "Biologie cellulaire" when module is "Biologie cellulaire, microbiologie..."
  if (
    remainingWords.length >= 1 &&
    candidateTokenLists.some((tokens) => tokens.length >= 3) &&
    matchedContentWords >= 2 &&
    remainingWords.length <= 1
  ) {
    // e.g. "Biologie cellulaire" matched 2 tokens of "Biologie cellulaire, microbiologie et biochimie"
    return body;
  }

  return rest;
}

/**
 * Finds the longest common leading word prefix shared across at least 60% of sibling lessons
 * (minimum 2 lessons). Returns the exact normalized token sequence so only lessons that
 * actually start with that repetitive prefix get it stripped.
 */
function findCommonSiblingPrefix(bodies: string[]): string[] {
  if (bodies.length < 2) return [];
  const tokenLists = bodies.map((b) =>
    tokenizeNormalizedWords(b).map((w) => normalizeText(w))
  );
  const minThreshold = Math.max(2, Math.ceil(bodies.length * 0.6));

  const maxCheck = Math.min(8, Math.max(...tokenLists.map((l) => l.length)));
  let bestPrefix: string[] = [];

  for (let len = 1; len <= maxCheck; len++) {
    const freq = new Map<string, number>();
    for (const tokens of tokenLists) {
      if (tokens.length < len) continue;
      const prefix = tokens.slice(0, len).join(' ');
      freq.set(prefix, (freq.get(prefix) || 0) + 1);
    }
    let bestKey = '';
    let maxCount = 0;
    for (const [k, c] of freq.entries()) {
      if (c > maxCount) {
        maxCount = c;
        bestKey = k;
      }
    }
    if (maxCount >= minThreshold && bestKey) {
      bestPrefix = bestKey.split(' ');
    } else {
      break;
    }
  }
  return bestPrefix;
}

function isGenericPlaceholderTitle(text: string): boolean {
  const n = normalizeText(text);
  if (!n) return true;
  if (/^lecon sans titre$/.test(n)) return true;
  if (/^(cours|chapitre|chap|partie|document|doc|pdf|fichier)\s*\d*$/.test(n)) return true;
  return false;
}

/**
 * Smartly computes clean, distinctive, never-repetitive display titles for ALL lessons inside a module.
 * Automatically:
 *  - Extracts structural markers anywhere in the title ("Chap 1", "Cours 2", etc.) for ordering
 *  - Prefers real descriptive course names (e.g. "Biologie cellulaire", "Microbiologie", "Examen clinique")
 *    WITHOUT cluttering them with "Cours 1 ·" unless siblings share the same topic
 *  - Uses cached PDF page-1 heading or filename fallback when stored title is generic
 *  - Falls back cleanly to "Chap 1" / "Cours 1" when lessons are numbered chapters without topic names
 */
export function buildSmartLessonDisplayMap(
  lessons: Array<Pick<Lesson, 'id' | 'title' | 'moduleId' | 'fileName' | 'manualTitle'>>,
  parentModule?: Pick<CourseModule, 'id' | 'title' | 'shortTitle' | 'code'> | null,
  pdfTitleOverrides?: Record<string, { inferredTitle?: string }>
): Map<string, SmartLessonDisplay> {
  const result = new Map<string, SmartLessonDisplay>();
  if (lessons.length === 0) return result;

  const groups = new Map<
    string,
    Array<Pick<Lesson, 'id' | 'title' | 'moduleId' | 'fileName' | 'manualTitle'>>
  >();
  for (const lesson of lessons) {
    const key = parentModule?.id || lesson.moduleId || '__all__';
    const list = groups.get(key) || [];
    list.push(lesson);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    const parsed = group.map((lesson) => {
      const extracted = extractMarkerAndBody(lesson.title || '');
      let cleanedBody = stripNoiseAndShorthand(extracted.body);

      // If Firestore title has no descriptive topic, check fileName first, then cached PDF page-1 title
      if (isGenericPlaceholderTitle(cleanedBody)) {
        const pdfOverride = pdfTitleOverrides?.[lesson.id]?.inferredTitle;
        if (pdfOverride && !isGenericPlaceholderTitle(pdfOverride)) {
          const pdfBody = stripNoiseAndShorthand(extractMarkerAndBody(pdfOverride).body);
          if (pdfBody && !isGenericPlaceholderTitle(pdfBody)) {
            cleanedBody = pdfBody;
          }
        } else if (lesson.fileName) {
          const fileExtracted = extractMarkerAndBody(lesson.fileName);
          const fileBody = stripNoiseAndShorthand(fileExtracted.body);
          if (fileBody && !isGenericPlaceholderTitle(fileBody)) {
            cleanedBody = fileBody;
          }
        }
      }

      return {
        lesson,
        ...extracted,
        cleanedBody,
      };
    });

    // Step 1: Detect & strip shared word prefix across siblings in this group
    const commonPrefix = findCommonSiblingPrefix(parsed.map((p) => p.cleanedBody));

    const refined = parsed.map((p) => {
      let topic = p.cleanedBody;

      if (commonPrefix.length > 0) {
        const tokens = tokenizeNormalizedWords(topic);
        const matchesPrefix =
          tokens.length >= commonPrefix.length &&
          commonPrefix.every((pw, i) => normalizeText(tokens[i]) === pw);
        if (matchesPrefix) {
          const remainder = tokens.slice(commonPrefix.length).join(' ').trim();
          if (p.marker || p.orderNum !== null || remainder.length >= 2) {
            topic = remainder;
          }
        }
      }

      // Step 2: Strip redundant leading parent module name tokens strictly
      const afterModStrip = stripModulePrefix(topic, parentModule);
      if (p.marker || afterModStrip.length >= 3) {
        topic = afterModStrip;
      }

      topic = applySmartCase(topic);

      if (p.marker && topic && normalizeText(topic) === normalizeText(p.marker)) {
        topic = '';
      }

      return {
        ...p,
        topicPart: topic,
        rawMarker: p.marker,
        visibleMarker: null as string | null,
        displayTitle: '',
      };
    });

    // Step 3: Decide per-lesson whether to show topic directly OR keep marker ("Chap 1", "Cours 1").
    // Rule: Prefer the clear course name ("Biologie cellulaire") on its own whenever unique;
    // keep the structural marker ONLY when there is no descriptive topic OR when 2+ siblings share the same topic.
    const topicCounts = new Map<string, number>();
    for (const r of refined) {
      const k = normalizeText(r.topicPart);
      if (k) topicCounts.set(k, (topicCounts.get(k) || 0) + 1);
    }

    const collisionSeen = new Map<string, number>();
    for (const r of refined) {
      if (r.lesson.manualTitle) {
        const exactTitle = r.lesson.title.trim() || r.lesson.title;
        result.set(r.lesson.id, {
          displayTitle: exactTitle,
          marker: null,
          orderNum: r.orderNum,
          orderRank: r.orderRank,
          topicPart: exactTitle,
        });
        continue;
      }

      const topicNorm = normalizeText(r.topicPart);
      const hasTopic = topicNorm.length >= 3 && !isGenericPlaceholderTitle(r.topicPart);
      const hasCollision = hasTopic && (topicCounts.get(topicNorm) || 0) > 1;

      if (hasTopic && !hasCollision) {
        // Real, clear, distinctive course name! Drop repetitive "Cours 1 ·" prefix
        r.visibleMarker = null;
        r.displayTitle = r.topicPart;
      } else if (hasTopic && hasCollision) {
        const nextIdx = (collisionSeen.get(topicNorm) || 0) + 1;
        collisionSeen.set(topicNorm, nextIdx);
        const m = r.rawMarker || `Chap ${r.orderNum !== null ? r.orderNum : nextIdx}`;
        r.visibleMarker = m;
        r.displayTitle = `${m} · ${r.topicPart}`;
      } else if (r.rawMarker) {
        r.visibleMarker = r.rawMarker;
        r.displayTitle = r.rawMarker;
      } else if (r.orderNum !== null) {
        r.visibleMarker = `Chap ${r.orderNum}`;
        r.displayTitle = r.visibleMarker;
      } else {
        r.visibleMarker = null;
        r.displayTitle =
          applySmartCase(stripNoiseAndShorthand(r.lesson.title)) || r.lesson.title;
      }

      // Final dedupe guarantee if even displayTitles collide (e.g. missing markers)
      result.set(r.lesson.id, {
        displayTitle: r.displayTitle.trim() || r.lesson.title,
        marker: r.visibleMarker,
        orderNum: r.orderNum,
        orderRank: r.orderRank,
        topicPart: r.topicPart,
      });
    }

    // Check for any remaining duplicate displayTitles (e.g. two lessons with missing markers)
    const finalCounts = new Map<string, number>();
    for (const r of refined) {
      const cur = result.get(r.lesson.id)!;
      const k = normalizeText(cur.displayTitle);
      finalCounts.set(k, (finalCounts.get(k) || 0) + 1);
    }
    const finalSeen = new Map<string, number>();
    for (const r of refined) {
      if (r.lesson.manualTitle) continue;
      const cur = result.get(r.lesson.id)!;
      const k = normalizeText(cur.displayTitle);
      if ((finalCounts.get(k) || 0) > 1) {
        const idx = (finalSeen.get(k) || 0) + 1;
        finalSeen.set(k, idx);
        const chap = r.orderNum !== null ? r.orderNum : idx;
        result.set(r.lesson.id, {
          ...cur,
          marker: `Chap ${chap}`,
          displayTitle: cur.topicPart ? `Chap ${chap} · ${cur.topicPart}` : `Chap ${chap}`,
        });
      }
    }
  }

  return result;
}

/**
 * Automatically sorts lessons in natural chapter/part order (Cours 1 / Chap 1 -> 2 -> 3...)
 * whenever lessons inside the module contain extracted numeric order markers.
 */
export function sortLessonsIntelligently<T extends Pick<Lesson, 'id' | 'title' | 'moduleId' | 'sortOrder'>>(
  lessons: T[],
  parentModule?: Pick<CourseModule, 'id' | 'title' | 'shortTitle' | 'code'> | null
): T[] {
  if (lessons.length < 2) return lessons;
  const explicitOrderedCount = lessons.filter((l) => typeof l.sortOrder === 'number').length;
  if (explicitOrderedCount >= 2) {
    return lessons
      .map((lesson, idx) => ({ lesson, idx }))
      .sort((a, b) => {
        const sa = typeof a.lesson.sortOrder === 'number' ? a.lesson.sortOrder : Number.MAX_SAFE_INTEGER;
        const sb = typeof b.lesson.sortOrder === 'number' ? b.lesson.sortOrder : Number.MAX_SAFE_INTEGER;
        if (sa !== sb) return sa - sb;
        return a.idx - b.idx;
      })
      .map((item) => item.lesson);
  }
  const metaMap = buildSmartLessonDisplayMap(lessons, parentModule);
  const numberedCount = lessons.filter((l) => metaMap.get(l.id)?.orderNum !== null).length;
  if (numberedCount < Math.max(2, Math.ceil(lessons.length * 0.5))) {
    return lessons;
  }
  return lessons
    .map((lesson, idx) => ({
      lesson,
      idx,
      meta: metaMap.get(lesson.id),
    }))
    .sort((a, b) => {
      const aNum = a.meta?.orderNum ?? Number.MAX_SAFE_INTEGER;
      const bNum = b.meta?.orderNum ?? Number.MAX_SAFE_INTEGER;
      if (aNum !== bNum) {
        const aRank = a.meta?.orderRank ?? 99;
        const bRank = b.meta?.orderRank ?? 99;
        if (a.meta?.orderNum !== null && b.meta?.orderNum !== null && aRank !== bRank) {
          return aRank - bRank;
        }
        return aNum - bNum;
      }
      return a.idx - b.idx;
    })
    .map((item) => item.lesson);
}

/**
 * Smartly condenses a single lesson title:
 *  - "Sciences biologiques Cours 1 Biologie cellulaire" -> "Biologie cellulaire"
 *  - "Santé Publique et épidémiologie Chapitre 2" -> "Chap 2"
 */
export function formatLessonDisplayTitle(
  rawTitle = '',
  parentModule?: Pick<CourseModule, 'id' | 'title' | 'shortTitle' | 'code'> | null
): string {
  const original = rawTitle.trim();
  if (!original) return '';

  const extracted = extractMarkerAndBody(original);
  let body = stripNoiseAndShorthand(extracted.body);
  if (parentModule) {
    const stripped = stripModulePrefix(body, parentModule);
    if (extracted.marker || stripped.length >= 3) body = stripped;
  }
  const cleanBody = applySmartCase(body);

  if (cleanBody && !isGenericPlaceholderTitle(cleanBody)) {
    return cleanBody;
  }
  if (extracted.marker) {
    return extracted.marker;
  }
  return applySmartCase(stripNoiseAndShorthand(original)) || original;
}

