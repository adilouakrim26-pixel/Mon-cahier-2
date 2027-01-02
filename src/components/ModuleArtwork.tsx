import React from 'react';

interface ModuleArtworkProps {
  artworkKey?: string;
  code?: string;
  title?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'badge' | 'watermark';
}

export interface ModuleTone {
  accent: string;
  soft: string;
  border: string;
  subtleBorder: string;
  tint: string;
  deep: string;
  cardBg: string;
  badgeBg: string;
  shadow: string;
  shadowStrong: string;
}

function normalize(artworkKey = '', code = '', title = ''): string {
  return `${artworkKey} ${code} ${title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

type ModuleToneToken =
  | 'anat'
  | 'psycho'
  | 'mtu'
  | 'sp'
  | 'semio'
  | 'bio'
  | 'pharm'
  | 'socio'
  | 'intro';

const MODULE_PRINT_PALETTE: Record<
  ModuleToneToken,
  { accent: string; deep: string; soft: string }
> = {
  anat: { accent: '#9F1239', deep: '#6E0D28', soft: 'rgba(159, 18, 57, 0.12)' },
  intro: { accent: '#166534', deep: '#0E4222', soft: 'rgba(22, 101, 52, 0.12)' },
  mtu: { accent: '#9A5B13', deep: '#663B0A', soft: 'rgba(154, 91, 19, 0.12)' },
  psycho: { accent: '#5E3A87', deep: '#3D2459', soft: 'rgba(94, 58, 135, 0.12)' },
  sp: { accent: '#1A635D', deep: '#10403C', soft: 'rgba(26, 99, 93, 0.12)' },
  bio: { accent: '#7D2F5F', deep: '#521E3E', soft: 'rgba(125, 47, 95, 0.12)' },
  semio: { accent: '#2A6949', deep: '#19442E', soft: 'rgba(42, 105, 73, 0.12)' },
  pharm: { accent: '#526A1E', deep: '#364613', soft: 'rgba(82, 106, 30, 0.12)' },
  socio: { accent: '#7E4F22', deep: '#533213', soft: 'rgba(126, 79, 34, 0.12)' },
};

function getModuleToneToken(artworkKey = '', code = '', title = ''): ModuleToneToken {
  const key = normalize(artworkKey, code, title);

  // Specific disciplines first (before generic "intro" / "soins" / "sante")
  if (key.includes('anat') || key.includes('physio') || key.includes('cardio') || key.includes('urg') || key.includes('reanim') || key.includes('hemato') || key.includes('sang')) {
    return 'anat';
  }
  if (key.includes('psych') || key.includes('neuro') || key.includes('communication') || key.includes('mental')) {
    return 'psycho';
  }
  if (key.includes('methodo') || key.includes('mtu') || key.includes('travail universitaire')) {
    return 'mtu';
  }
  if (key.includes('epidemio') || key.includes('sante publique') || key.includes('hyg') || key.includes('prevent')) {
    return 'sp';
  }
  if (key.includes('semio') || key.includes('terminolog') || key.includes('clin')) {
    return 'semio';
  }
  if (key.includes('biolog') || key.includes('cellul') || key.includes('genet') || key.includes('embryo') || key.includes('micro') || key.includes('parasit') || key.includes('immuno')) {
    return 'bio';
  }
  if (key.includes('pharm') || key.includes('medicam') || key.includes('chim') || key.includes('tox') || key.includes('bioch')) {
    return 'pharm';
  }
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit') || key.includes('deonto')) {
    return 'socio';
  }
  // Introduction aux sciences infirmières / soins infirmiers & default
  return 'intro';
}

/**
 * Returns concrete hex/rgba colors (safe for HTML5 Canvas 2D / CanvasGradient / PDF export).
 */
export function getModulePrintColors(
  artworkKey = '',
  code = '',
  title = ''
): { accent: string; deep: string; soft: string } {
  return MODULE_PRINT_PALETTE[getModuleToneToken(artworkKey, code, title)];
}

/**
 * Mature clinical-editorial domain palette (ZERO blue, distinct yet cohesive).
 * Uses CSS custom properties from src/index.css so light and dark modes switch
 * atomically — light cards stay airy & refined, dark cards step up cleanly in
 * brightness so every line and border stays crisp and effortless to read.
 */
export function getModuleTone(artworkKey = '', code = '', title = ''): ModuleTone {
  const token = getModuleToneToken(artworkKey, code, title);
  const accent = `var(--mod-${token}-accent)`;
  const deep = `var(--mod-${token}-deep)`;
  const rgb = `var(--mod-${token}-rgb)`;
  return {
    accent,
    deep,
    soft: `rgba(${rgb}, var(--mod-soft-alpha))`,
    border: `rgba(${rgb}, var(--mod-border-alpha))`,
    subtleBorder: `rgba(${rgb}, 0.22)`,
    tint: `rgba(${rgb}, var(--mod-tint-alpha))`,
    cardBg: `linear-gradient(145deg, color-mix(in srgb, ${accent} var(--mod-card-mix-a), var(--mod-card-base)) 0%, color-mix(in srgb, ${accent} var(--mod-card-mix-b), var(--mod-card-base)) 100%)`,
    badgeBg: `linear-gradient(145deg, var(--mod-badge-base) 0%, color-mix(in srgb, ${accent} var(--mod-badge-mix), var(--mod-badge-base)) 100%)`,
    shadow: `0 8px 22px -14px rgba(${rgb}, var(--mod-shadow-alpha))`,
    shadowStrong: `0 10px 26px -12px rgba(${rgb}, calc(var(--mod-shadow-alpha) * 1.45))`,
  };
}

const PLATE = 'var(--mod-icon-plate)';

/**
 * Multi-layered, crafted SVG mini-illustrations for each nursing study module.
 * Uses CSS-variable accent/deep/plate colors for crisp contrast in both light & dark modes.
 * Priority matches specific academic subjects BEFORE generic terms ("intro", "soins")
 * so modules like "Psychologie des soins" never collide with "Introduction aux sciences infirmières".
 */
function renderDetailedIllustration(key: string, accent: string, deep: string): React.ReactNode {
  // 1. HÉMATO / IMMUNO (checked when specifically blood/immuno rather than general anatomy)
  if (
    (key.includes('hemato') || key.includes('immuno') || key.includes('sang')) &&
    !key.includes('anat')
  ) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <circle cx="24" cy="24" r="15" stroke={accent} strokeOpacity="0.22" strokeWidth="1" strokeDasharray="2.5 3" />
        <path
          d="M24 9.5C24 9.5 13.5 22.2 13.5 29C13.5 34.8 18.2 39 24 39C29.8 39 34.5 34.8 34.5 29C34.5 22.2 24 9.5 24 9.5Z"
          fill={accent}
          fillOpacity="0.22"
          stroke={accent}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <ellipse cx="22.5" cy="29.5" rx="4.2" ry="3.2" fill={PLATE} stroke={deep} strokeWidth="1.4" />
        <path d="M18.8 29.8C18.8 32.5 20.8 34.5 23.8 34.8" stroke={deep} strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="29.5" cy="24.5" r="2.1" fill={PLATE} stroke={accent} strokeWidth="1.2" />
        <circle cx="11.5" cy="18.5" r="1.8" fill={accent} fillOpacity="0.7" />
        <circle cx="36.5" cy="19.5" r="1.4" fill={deep} fillOpacity="0.65" />
      </svg>
    );
  }

  // 2. ANATOMIE & PHYSIOLOGIE: Sculpted heart + aortic vessels + chamber curve + ECG waveform
  if (key.includes('anat') || key.includes('physio') || key.includes('cardio')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <circle cx="24" cy="24" r="14.5" stroke={accent} strokeOpacity="0.24" strokeWidth="1" strokeDasharray="3 3" />
        {/* Aorta & Superior Vena Cava vessels */}
        <path d="M21.5 13V9.5C21.5 8.5 22.3 7.8 23.4 7.8H25.2" stroke={deep} strokeWidth="1.9" strokeLinecap="round" />
        <path d="M27 12.2L29.2 9.2" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        {/* Anatomical heart silhouette */}
        <path
          d="M24 38C24 38 11.5 30.2 11.5 20C11.5 15.3 15 12 19.1 12C21.6 12 23.2 13.4 24 14.9C24.8 13.4 26.4 12 28.9 12C33 12 36.5 15.3 36.5 20C36.5 30.2 24 38 24 38Z"
          fill={accent}
          fillOpacity="0.2"
          stroke={accent}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Inner ventricle sheen & septum line */}
        <path d="M15.8 19.5C15.8 17.2 17.2 15.6 19.2 15.4" stroke={deep} strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M24.2 16.5C24.8 21.5 24 28.5 22.6 33.5" stroke={accent} strokeOpacity="0.35" strokeWidth="1.3" strokeLinecap="round" />
        {/* Crisp ECG waveform */}
        <path
          d="M9 24.8H16L18.8 20.6L22.2 29.2L25.6 18.2L28.6 25.8L31 24.8H39"
          stroke={deep}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="39" cy="24.8" r="1.6" fill={accent} />
        <circle cx="10.8" cy="14" r="1.2" fill={accent} fillOpacity="0.65" />
      </svg>
    );
  }

  // 3. PSYCHOLOGIE / NEURO / COMMUNICATION (Checked BEFORE intro/soins!):
  //    Detailed cerebral hemispheres, gyri folds, central Psi (Ψ) cognition symbol & neural synapse ring
  if (key.includes('psych') || key.includes('neuro') || key.includes('communication') || key.includes('mental')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <circle cx="24" cy="24" r="15.2" stroke={accent} strokeOpacity="0.26" strokeWidth="1.1" strokeDasharray="2.5 3" />
        {/* Left cerebral hemisphere */}
        <path
          d="M23.2 12.2C20 10.2 15.6 11.4 14.5 15.1C11.6 16.1 10.4 19.6 12 22.7C10.5 25.6 11.8 29.6 15.1 30.8C16.2 34.2 20.4 35.6 23.2 33.6V12.2Z"
          fill={accent}
          fillOpacity="0.22"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Right cerebral hemisphere */}
        <path
          d="M24.8 12.2C28 10.2 32.4 11.4 33.5 15.1C36.4 16.1 37.6 19.6 36 22.7C37.5 25.6 36.2 29.6 32.9 30.8C31.8 34.2 27.6 35.6 24.8 33.6V12.2Z"
          fill={PLATE}
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Detailed cortical gyri folds on left */}
        <path d="M15.4 17.5C17.8 17.2 19.2 19 17.8 21.2" stroke={deep} strokeWidth="1.45" strokeLinecap="round" />
        <path d="M14.2 24.2C16.8 23.8 19.2 25.2 18.6 27.6" stroke={deep} strokeWidth="1.45" strokeLinecap="round" />
        <path d="M17.5 30.5C19.2 29.6 20.8 30.4 21.2 31.8" stroke={accent} strokeWidth="1.35" strokeLinecap="round" />
        {/* Neural synapse network on right */}
        <path d="M27.6 17.8L31.4 20.6L28.2 25.2L31.8 28.4" stroke={deep} strokeOpacity="0.88" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="27.6" cy="17.8" r="1.5" fill={accent} />
        <circle cx="31.4" cy="20.6" r="1.5" fill={deep} />
        <circle cx="28.2" cy="25.2" r="1.5" fill={accent} />
        <circle cx="31.8" cy="28.4" r="1.3" fill={deep} />
        {/* Central Psi (Ψ) jewel badge distinguishing Psychologie unmistakably */}
        <circle cx="24" cy="22.8" r="4.6" fill={PLATE} stroke={deep} strokeWidth="1.5" />
        <path d="M21.4 20.8C21.4 23.1 22.5 24.2 24 24.2C25.5 24.2 26.6 23.1 26.6 20.8" stroke={deep} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M24 19.6V26.1" stroke={deep} strokeWidth="1.5" strokeLinecap="round" />
        {/* Brainstem + radiating cognitive spark */}
        <path d="M24 33.8V38.2M21.8 36.2L24 38.2L26.2 36.2" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="24" cy="7.6" r="1.5" fill={accent} />
        <path d="M19.5 8.8L20.8 10.2M28.5 8.8L27.2 10.2" stroke={accent} strokeOpacity="0.7" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  // 4. MTU / MÉTHODOLOGIE: Open architectural study folio, ruled notes, ribbon bookmark & compass star
  if (key.includes('methodo') || key.includes('mtu') || key.includes('travail')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <path
          d="M9 16.5C13.4 14.3 19 14.5 24 16.8V36.8C19 34.4 13.4 34.2 9 36.4V16.5Z"
          fill={PLATE}
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M39 16.5C34.6 14.3 29 14.5 24 16.8V36.8C29 34.4 34.6 34.2 39 36.4V16.5Z"
          fill={accent}
          fillOpacity="0.18"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Page bottom bevel lines */}
        <path d="M10.5 38.2C14.5 36.6 19.2 36.7 24 38.6C28.8 36.7 33.5 36.6 37.5 38.2" stroke={accent} strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
        {/* Study lines */}
        <path d="M12.6 21.5L20.5 22.4M12.6 25.8L20.5 26.7M12.6 30.1L18.5 30.8" stroke={deep} strokeOpacity="0.78" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M27.5 22.4L35.4 21.5M27.5 26.7L34.2 25.9M27.5 30.8L32.6 30.2" stroke={accent} strokeOpacity="0.82" strokeWidth="1.6" strokeLinecap="round" />
        {/* Ribbon bookmark */}
        <path d="M30.5 15V25.2L32.8 23.2L35 25.2V15.5" fill={deep} fillOpacity="0.9" />
        {/* North-star methodology sparkle */}
        <path d="M24 6.5L25.4 10.1L29 11.4L25.4 12.7L24 16.3L22.6 12.7L19 11.4L22.6 10.1L24 6.5Z" fill={accent} />
      </svg>
    );
  }

  // 5. SP / SANTÉ PUBLIQUE & ÉPIDÉMIOLOGIE: Detailed globe + meridians + protective cross shield + nodes
  if (key.includes('epidemio') || key.includes('sante publique') || key.includes('hyg') || key.includes('prevent')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <circle cx="23.5" cy="23.5" r="13" fill={PLATE} stroke={accent} strokeWidth="2" />
        <ellipse cx="23.5" cy="23.5" rx="6.2" ry="13" stroke={accent} strokeOpacity="0.65" strokeWidth="1.5" />
        <path d="M23.5 10.5V36.5" stroke={accent} strokeOpacity="0.35" strokeWidth="1.2" />
        <path d="M11.2 19.2H35.8M11.2 27.8H35.8" stroke={accent} strokeOpacity="0.55" strokeWidth="1.4" />
        <path d="M10.5 23.5H36.5" stroke={deep} strokeOpacity="0.35" strokeWidth="1.2" />
        {/* Protective Public Health Plus Badge */}
        <circle cx="33.8" cy="32.8" r="7.2" fill={accent} stroke="var(--mod-badge-base)" strokeWidth="2.1" />
        <path d="M33.8 29.4V36.2M30.4 32.8H37.2" stroke="var(--mod-badge-base)" strokeWidth="2.1" strokeLinecap="round" />
        {/* Epidemiological nodes */}
        <circle cx="11.5" cy="11.8" r="1.9" fill={accent} />
        <circle cx="37" cy="13.2" r="1.4" fill={deep} fillOpacity="0.75" />
        <circle cx="11" cy="34.5" r="1.3" fill={deep} fillOpacity="0.6" />
      </svg>
    );
  }

  // 6. BIOLOGIE CELLULAIRE & MICROBIOLOGIE: Rich cell membrane, nucleus, ER folds, mitochondrion & DNA orbit
  if (key.includes('biolog') || key.includes('cellul') || key.includes('micro') || key.includes('genet') || key.includes('embryo') || key.includes('parasit')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <ellipse
          cx="24"
          cy="24"
          rx="18.8"
          ry="11"
          transform="rotate(-28 24 24)"
          stroke={accent}
          strokeOpacity="0.36"
          strokeWidth="1.4"
          strokeDasharray="3 2.5"
        />
        {/* Plasma membrane */}
        <path
          d="M24 10.2C32 10.2 37.2 15.6 37 23.6C36.8 31.8 31.5 37.8 23.8 37.5C16.1 37.2 10.6 31.6 11 23.8C11.4 16.2 16.3 10.2 24 10.2Z"
          fill={accent}
          fillOpacity="0.17"
          stroke={accent}
          strokeWidth="2"
        />
        {/* Inner membrane highlight */}
        <path d="M16.2 17.8C17.6 15.8 20.1 14.8 22.2 15" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
        {/* Nucleus + Nucleolus */}
        <circle cx="22.8" cy="22.8" r="6.6" fill={PLATE} stroke={deep} strokeWidth="1.8" />
        <circle cx="22.1" cy="22.1" r="2.8" fill={deep} fillOpacity="0.88" />
        {/* Endoplasmic reticulum folds */}
        <path d="M16.4 27.6C18.2 30.8 21.8 32.4 25.5 31.8" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
        {/* Oval mitochondrion with cristae */}
        <ellipse cx="30.8" cy="29" rx="3.4" ry="2" transform="rotate(-32 30.8 29)" fill={PLATE} stroke={deep} strokeWidth="1.3" />
        {/* Ribosomes / organelles */}
        <circle cx="31.4" cy="18.2" r="1.9" fill={accent} />
        <circle cx="15.8" cy="29.8" r="1.6" fill={deep} fillOpacity="0.72" />
        <circle cx="38.5" cy="14" r="2" fill={accent} fillOpacity="0.92" />
      </svg>
    );
  }

  // 7. SÉMIOLOGIE & TERMINOLOGIE: Precision stethoscope + concentric chestpiece + clinical pulse
  if (key.includes('semio') || key.includes('terminolog') || key.includes('clin')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <circle cx="24" cy="24" r="14.5" stroke={accent} strokeOpacity="0.22" strokeWidth="1" strokeDasharray="3 3" />
        {/* Binaurals */}
        <path
          d="M15.2 11.8V19.6C15.2 23.8 18.6 27.2 22.8 27.2C27 27.2 30.4 23.8 30.4 19.6V11.8"
          stroke={deep}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="15.2" cy="11.2" r="2.1" fill={accent} />
        <circle cx="30.4" cy="11.2" r="2.1" fill={accent} />
        {/* Tubing curving to chestpiece */}
        <path
          d="M22.8 27.2V31.8C22.8 35.4 25.7 38.2 29.3 38.2C32.9 38.2 35.8 35.4 35.8 31.8V27.4"
          stroke={accent}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Diaphragm bell chestpiece */}
        <circle cx="35.8" cy="23.6" r="5" fill={PLATE} stroke={deep} strokeWidth="2" />
        <circle cx="35.8" cy="23.6" r="2" fill={accent} />
        {/* Acoustic pulse & calibration ticks */}
        <path d="M9.2 31.2H12.5L14.2 28L16.2 34.4L18 31.2H20" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M21.4 13.5H24.2" stroke={accent} strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // 8. PHARMACOLOGIE / CHIMIE: Graduated lab Erlenmeyer flask + meniscus + capsule pill
  if (key.includes('pharm') || key.includes('medicam') || key.includes('chim') || key.includes('tox') || key.includes('bioch')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <path
          d="M19.5 11.2H28.5M21.2 11.2V20.2L13 33.8C12.2 35.2 13.2 37 14.8 37H33.2C34.8 37 35.8 35.2 35 33.8L26.8 20.2V11.2"
          fill={PLATE}
          stroke={accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16.9 28C20.4 26.4 24 29.2 28.2 27.6C29.5 27.1 30.3 27.2 31 27.5L33.9 32.5C34.5 33.6 33.7 35.2 32.3 35.2H15.7C14.3 35.2 13.5 33.6 14.1 32.5L16.9 28Z"
          fill={accent}
          fillOpacity="0.34"
        />
        <circle cx="22.4" cy="31.8" r="1.5" fill={deep} />
        <circle cx="27.2" cy="32.6" r="1.2" fill={deep} fillOpacity="0.82" />
        <circle cx="24.4" cy="17.2" r="1.5" fill={accent} />
        <path d="M18.2 25.2H20.4M19.8 22.6H21.4" stroke={deep} strokeOpacity="0.65" strokeWidth="1.4" strokeLinecap="round" />
        {/* Small capsule badge on upper right */}
        <rect x="30.5" y="10.8" width="9" height="4.4" rx="2.2" transform="rotate(-32 35 13)" fill={PLATE} stroke={deep} strokeWidth="1.4" />
      </svg>
    );
  }

  // 9. SOCIOLOGIE / ÉTHIQUE / DROIT: Balanced clinical ethics scales + interconnected community rings
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit') || key.includes('deonto')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        <path d="M24 11.5V35.5M18 35.5H30" stroke={deep} strokeWidth="2.1" strokeLinecap="round" />
        <path d="M13 17H35" stroke={accent} strokeWidth="2" strokeLinecap="round" />
        <path d="M13 17L10 25.5H16L13 17Z" stroke={accent} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M35 17L32 25.5H38L35 17Z" stroke={accent} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9.5 25.5C10.3 27.6 15.7 27.6 16.5 25.5Z" fill={accent} fillOpacity="0.28" stroke={deep} strokeWidth="1.4" />
        <path d="M31.5 25.5C32.3 27.6 37.7 27.6 38.5 25.5Z" fill={accent} fillOpacity="0.28" stroke={deep} strokeWidth="1.4" />
        <circle cx="24" cy="11.2" r="2.2" fill={PLATE} stroke={accent} strokeWidth="1.7" />
      </svg>
    );
  }

  // 10. INTRO AUX SCIENCES INFIRMIÈRES: Sculpted Nursing Lamp / Florence Nightingale Crest + Olive Branches + Medical Cross
  if (key.includes('intro') || key.includes('soin') || key.includes('nurs') || key.includes('infirm') || key.includes('histoir')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
        {/* Delicate botanical laurel leaves flanking nursing crest */}
        <path d="M10.2 30.2C8.4 24.4 10.2 17.6 14.8 13.6" stroke={accent} strokeOpacity="0.52" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M37.8 30.2C39.6 24.4 37.8 17.6 33.2 13.6" stroke={accent} strokeOpacity="0.52" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M9.8 25L12.2 26.2M10.6 19.6L13 21.2M38.2 25L35.8 26.2M37.4 19.6L35 21.2" stroke={accent} strokeOpacity="0.65" strokeWidth="1.35" strokeLinecap="round" />
        {/* Top Nightingale Heritage Flame above Crest */}
        <path
          d="M24 6.2C25.6 8.3 26.2 9.8 25.6 11.1C25.1 12.1 24 12.5 24 12.5C24 12.5 22.9 12.1 22.4 11.1C21.8 9.8 22.4 8.3 24 6.2Z"
          fill={accent}
          stroke={deep}
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        {/* Outer Shield Crest */}
        <path
          d="M24 13.2L34.6 17.1V25.6C34.6 32.3 30.1 37.1 24 39.4C17.9 37.1 13.4 32.3 13.4 25.6V17.1L24 13.2Z"
          fill={accent}
          fillOpacity="0.18"
          stroke={accent}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Inner luminous ceramic plate */}
        <path
          d="M24 15.8L32 18.8V25.5C32 30.6 28.6 34.4 24 36.2C19.4 34.4 16 30.6 16 25.5V18.8L24 15.8Z"
          fill={PLATE}
        />
        {/* Crisp Nursing Cross + subtle inner heart-pulse jewel */}
        <rect x="21.9" y="20" width="4.2" height="11.4" rx="1.5" fill={deep} />
        <rect x="18.3" y="23.6" width="11.4" height="4.2" rx="1.5" fill={deep} />
        <circle cx="24" cy="25.7" r="1.2" fill={PLATE} />
      </svg>
    );
  }

  // 11. Default refined botanical-academic book ledger emblem
  return (
    <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
      <circle cx="24" cy="24" r="18.5" fill={accent} fillOpacity="0.12" />
      <rect x="13" y="10.5" width="22" height="27" rx="4.5" fill={PLATE} stroke={accent} strokeWidth="2" />
      <rect x="13" y="10.5" width="5.5" height="27" rx="2.5" fill={accent} fillOpacity="0.28" />
      <path d="M22.5 18.5H30.5M22.5 23.5H29.5M22.5 28.5H27.5" stroke={deep} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M27.5 10.5V16.8L29.6 15.2L31.7 16.8V10.5" fill={deep} />
      <circle cx="33" cy="33" r="1.5" fill={accent} />
    </svg>
  );
}

/**
 * Tactile, detailed domain-specific academic illustration badge (or subtle card watermark).
 */
export const ModuleArtwork: React.FC<ModuleArtworkProps> = ({
  artworkKey = '',
  code = '',
  title = '',
  size = 'md',
  variant = 'badge',
}) => {
  const key = normalize(artworkKey, code, title);
  const tone = getModuleTone(artworkKey, code, title);
  const svg = renderDetailedIllustration(key, tone.accent, tone.deep);

  if (variant === 'watermark') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none select-none opacity-[0.20] transition-transform duration-300 group-hover:scale-105 group-hover:rotate-3 dark:opacity-[0.26]"
        style={{ width: size === 'lg' ? 108 : 80, height: size === 'lg' ? 108 : 80 }}
      >
        {svg}
      </div>
    );
  }

  const dim =
    size === 'lg'
      ? 'h-14 w-14 rounded-[18px] p-1'
      : size === 'md'
      ? 'h-[54px] w-[54px] rounded-[16px] p-0.5'
      : 'h-12 w-12 rounded-[15px] p-0.5';

  return (
    <div
      style={{
        background: tone.badgeBg,
        borderColor: tone.border,
        boxShadow: tone.shadow,
      }}
      className={`flex ${dim} shrink-0 items-center justify-center border transition-transform duration-200 group-hover:scale-[1.05]`}
      aria-hidden="true"
    >
      {svg}
    </div>
  );
};
