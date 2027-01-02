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
  /\b(resume|résumé|resumes|résumés|polycop|polycope|polycopie|polycopié|cours|support|diapo|diaporama|pdf|final|complet|complete|complète|fiche|synthese|synthèse|corrige|corrigé|ips1|um6ss|s1|s2|v\d+|extrait|annexe|td|tp)\b/gi;

/**
 * Smartly condenses noisy lesson filenames for clean, scannable display:
 * e.g. "08 Systeme nerveux résumé" -> "S Nerveux"
 *      "10 Systeme cardiovasculaire résumé" -> "S Cardiovasculaire"
 *      "09 Organes des sens résumé" -> "Organes des sens"
 * Never alters stored Firestore titles.
 */
export function formatLessonDisplayTitle(rawTitle = ''): string {
  const original = rawTitle.trim();
  if (!original) return '';

  let s = original
    // Replace underscores/repeated separators cleanly
    .replace(/[_]+/g, ' ')
    .replace(/\s*[-–—|:]\s*/g, ' ')
    // Strip leading numbering / prefixes like "08 ", "Chapitre 3 ", "CH 02 ", "Cours 1 "
    .replace(/^(?:chapitre|chap|ch|cours|lecon|leçon|module|partie|part)\s*\d+\s*/i, '')
    .replace(/^\d{1,3}\s*[.)\-–]?\s*/, '')
    // Remove bracketed/parenthetical noise tags like "(résumé)" or "[PDF]"
    .replace(/\([^)]*(?:resume|résumé|pdf|polycop|ips1|um6ss|s1|s2|v\d+)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    // Strip trailing/inline noise words
    .replace(NOISE_WORDS_RE, ' ')
    // Smart concise medical shorthands matching student preference
    .replace(/\bsyst[eè]mes?\b/gi, 'S')
    .replace(/\bappareil\b/gi, 'App.')
    .replace(/\bintroduction\b/gi, 'Intro')
    .replace(/\bg[eé]n[eé]ralit[eé]s\b/gi, 'Gén.')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—.,:;]+|[\s\-–—.,:;]+$/g, '')
    .trim();

  if (!s) return original;

  // Preserve clean casing: keep 'S' uppercase, lowercase small French connectors after first word
  const words = s.split(' ').map((word, idx) => {
    if (word === 'S' || word === 'App.' || word === 'Intro' || word === 'Gén.') return word;
    // Keep genuine short acronyms (e.g. ECG, OMS, ADN, ARN) uppercase
    if (/^[A-ZÀ-Ÿ]{2,5}$/.test(word)) return word;
    const lower = word.toLowerCase();
    if (idx > 0 && FRENCH_SMALL_WORDS.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });

  return words.join(' ').trim() || original;
}
