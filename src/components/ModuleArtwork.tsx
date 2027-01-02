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
  tint: string;
  deep: string;
}

function normalize(artworkKey = '', code = '', title = ''): string {
  return `${artworkKey} ${code} ${title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Distinct domain color coding (strictly Emerald, Crimson, Violet, Teal, Antique Gold, Olive — ZERO blue).
 * Order matters: specific disciplines (psych, mtu/methodo, sante publique, biologie) match before generic words.
 */
export function getModuleTone(artworkKey = '', code = '', title = ''): ModuleTone {
  const key = normalize(artworkKey, code, title);

  if (key.includes('anat') || key.includes('cardio') || key.includes('urg') || key.includes('reanim') || key.includes('hemato') || key.includes('sang')) {
    return {
      accent: '#DC2626',
      soft: 'rgba(220, 38, 38, 0.11)',
      border: 'rgba(220, 38, 38, 0.28)',
      tint: 'rgba(220, 38, 38, 0.04)',
      deep: '#7F1D1D',
    };
  }
  if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    return {
      accent: '#7C3AED',
      soft: 'rgba(124, 58, 237, 0.12)',
      border: 'rgba(124, 58, 237, 0.28)',
      tint: 'rgba(124, 58, 237, 0.04)',
      deep: '#4C1D95',
    };
  }
  if (key.includes('methodo') || key.includes('mtu') || key.includes('travail universitaire')) {
    return {
      accent: '#B45309',
      soft: 'rgba(180, 83, 9, 0.11)',
      border: 'rgba(180, 83, 9, 0.28)',
      tint: 'rgba(180, 83, 9, 0.038)',
      deep: '#78350F',
    };
  }
  if (key.includes('epidemio') || key.includes('sante publique') || key.includes('hyg') || key.includes('prevent')) {
    return {
      accent: '#0F766E',
      soft: 'rgba(15, 118, 110, 0.12)',
      border: 'rgba(15, 118, 110, 0.28)',
      tint: 'rgba(15, 118, 110, 0.04)',
      deep: '#094E48',
    };
  }
  if (key.includes('semio') || key.includes('clin')) {
    return {
      accent: '#0F766E',
      soft: 'rgba(15, 118, 110, 0.12)',
      border: 'rgba(15, 118, 110, 0.28)',
      tint: 'rgba(15, 118, 110, 0.04)',
      deep: '#094E48',
    };
  }
  if (key.includes('biolog') || key.includes('genet') || key.includes('embryo') || key.includes('micro') || key.includes('parasit') || key.includes('immuno')) {
    return {
      accent: '#6D28D9',
      soft: 'rgba(109, 40, 217, 0.11)',
      border: 'rgba(109, 40, 217, 0.26)',
      tint: 'rgba(109, 40, 217, 0.038)',
      deep: '#3B0764',
    };
  }
  if (key.includes('pharm') || key.includes('chim') || key.includes('tox') || key.includes('bioch')) {
    return {
      accent: '#4D7C0F',
      soft: 'rgba(77, 124, 15, 0.12)',
      border: 'rgba(77, 124, 15, 0.28)',
      tint: 'rgba(77, 124, 15, 0.04)',
      deep: '#2A4309',
    };
  }
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    return {
      accent: '#B45309',
      soft: 'rgba(180, 83, 9, 0.11)',
      border: 'rgba(180, 83, 9, 0.28)',
      tint: 'rgba(180, 83, 9, 0.038)',
      deep: '#78350F',
    };
  }
  // Introduction aux sciences infirmières / soins infirmiers & default
  return {
    accent: '#15803D',
    soft: 'rgba(21, 128, 61, 0.12)',
    border: 'rgba(21, 128, 61, 0.28)',
    tint: 'rgba(21, 128, 61, 0.042)',
    deep: '#0B4D25',
  };
}

/**
 * Multi-layered, crafted SVG mini-illustrations for each nursing study module.
 * Each silhouette has distinct geometry, highlights, and fine secondary detail
 * so students instantly recognize modules at a glance.
 */
function renderDetailedIllustration(key: string, accent: string, deep: string): React.ReactNode {
  // ANATOMIE: Detailed heart silhouette + subtle chambers + dynamic ECG pulse + nodes
  if (key.includes('anat') || key.includes('physio') || key.includes('cardio')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
        <circle cx="24" cy="24" r="14" stroke={accent} strokeOpacity="0.2" strokeWidth="1" strokeDasharray="3 3" />
        {/* Layered heart body */}
        <path
          d="M24 37.5C24 37.5 11.5 29.8 11.5 19.8C11.5 15.2 15 12 19.1 12C21.6 12 23.2 13.4 24 14.9C24.8 13.4 26.4 12 28.9 12C33 12 36.5 15.2 36.5 19.8C36.5 29.8 24 37.5 24 37.5Z"
          fill={accent}
          fillOpacity="0.18"
          stroke={accent}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Subtle inner anatomical highlight lobe */}
        <path
          d="M15.8 19.5C15.8 17.2 17.2 15.6 19.2 15.4"
          stroke={deep}
          strokeOpacity="0.45"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {/* Arterial top notch ticks */}
        <path d="M21 10.6V8.5M26.5 10.8L27.8 8.7" stroke={accent} strokeWidth="1.7" strokeLinecap="round" />
        {/* Crisp ECG waveform cutting across */}
        <path
          d="M9.5 24.5H16.5L19 20.5L22.5 29L25.8 18.5L28.5 25.5L30.8 24.5H38.5"
          stroke={deep}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="38.5" cy="24.5" r="1.6" fill={accent} />
      </svg>
    );
  }

  // INTRO / Soins infirmiers: Nursing emblem shield with crisp cross, laurel arcs & diamond highlight
  if (key.includes('intro') || key.includes('soin') || key.includes('nurs')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.10" />
        {/* Soft botanical side arcs */}
        <path d="M10.5 28.5C9.2 22.8 11 16.5 15.4 13" stroke={accent} strokeOpacity="0.42" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M37.5 28.5C38.8 22.8 37 16.5 32.6 13" stroke={accent} strokeOpacity="0.42" strokeWidth="1.5" strokeLinecap="round" />
        {/* Emblem shield */}
        <path
          d="M24 9.5L35 13.8V24.2C35 31.4 30.3 36.6 24 39C17.7 36.6 13 31.4 13 24.2V13.8L24 9.5Z"
          fill={accent}
          fillOpacity="0.16"
          stroke={accent}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M24 12.8L32 16V24C32 29.4 28.5 33.4 24 35.4C19.5 33.4 16 29.4 16 24V16L24 12.8Z"
          fill="#FFFFFF"
          fillOpacity="0.72"
        />
        {/* Crisp medical cross */}
        <rect x="21.7" y="18.2" width="4.6" height="12.2" rx="1.6" fill={deep} />
        <rect x="17.9" y="22" width="12.2" height="4.6" rx="1.6" fill={deep} />
        {/* Top sparkle star */}
        <circle cx="24" cy="7" r="1.4" fill={accent} />
      </svg>
    );
  }

  // MTU / Méthodologie: Layered open notebook, ruled lines, bookmark ribbon & compass sparkle
  if (key.includes('methodo') || key.includes('mtu') || key.includes('travail')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.10" />
        {/* Open book left & right pages */}
        <path
          d="M9.5 16C13.5 14 19 14.2 24 16.5V36C19 33.7 13.5 33.5 9.5 35.5V16Z"
          fill="#FFFFFF"
          fillOpacity="0.82"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M38.5 16C34.5 14 29 14.2 24 16.5V36C29 33.7 34.5 33.5 38.5 35.5V16Z"
          fill={accent}
          fillOpacity="0.17"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Ruled note lines */}
        <path d="M13 21.5L20.5 22.4M13 25.8L20.5 26.7M13 30L18.5 30.7" stroke={deep} strokeOpacity="0.65" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M27.5 22.4L35 21.5M27.5 26.7L34 25.9M27.5 30.7L32.5 30.1" stroke={accent} strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />
        {/* Bookmark ribbon */}
        <path d="M30.5 14.8V24.5L32.8 22.6L35 24.5V15.3" fill={deep} fillOpacity="0.88" />
        {/* Guiding spark above spine */}
        <path d="M24 7.5L25.3 10.6L28.4 11.8L25.3 13L24 16.1L22.7 13L19.6 11.8L22.7 10.6L24 7.5Z" fill={accent} />
      </svg>
    );
  }

  // PSYCHO / Psychologie & Sociologie: Dual brain hemispheres + neural synapse nodes + calm wave
  if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
        <path d="M8.5 24C8.5 15.4 15.4 8.5 24 8.5" stroke={accent} strokeOpacity="0.28" strokeWidth="1.3" strokeDasharray="2.5 3" strokeLinecap="round" />
        {/* Brain left & right lobes */}
        <path
          d="M23.5 13C20.5 10.8 16.2 12 15.2 15.6C12.3 16.6 11 20.1 12.6 23.1C11 25.8 12.2 29.8 15.5 31C16.5 34.4 20.6 35.8 23.5 33.8V13Z"
          fill={accent}
          fillOpacity="0.18"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M24.5 13C27.5 10.8 31.8 12 32.8 15.6C35.7 16.6 37 20.1 35.4 23.1C37 25.8 35.8 29.8 32.5 31C31.5 34.4 27.4 35.8 24.5 33.8V13Z"
          fill="#FFFFFF"
          fillOpacity="0.68"
          stroke={accent}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        {/* Sulci / neural pathways */}
        <path d="M16 19.5C18.2 19.5 19.5 21.5 18 23.5M15.8 27C18 26.5 20.2 28 20.5 30" stroke={deep} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M28 19.2L31.2 21.5L28.5 26.2L31.5 28.5" stroke={deep} strokeOpacity="0.8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="28" cy="19.2" r="1.5" fill={accent} />
        <circle cx="31.2" cy="21.5" r="1.5" fill={deep} />
        <circle cx="28.5" cy="26.2" r="1.5" fill={accent} />
        <circle cx="31.5" cy="28.5" r="1.3" fill={deep} />
        {/* Stem node */}
        <path d="M24 34V38" stroke={accent} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // SP / Santé publique & Épidémiologie: Globe with meridians framed by protective shield arcs & pulse dot
  if (key.includes('epidemio') || key.includes('sante') || key.includes('hyg') || key.includes('prevent')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
        {/* Globe body */}
        <circle cx="24" cy="23.5" r="12.5" fill="#FFFFFF" fillOpacity="0.72" stroke={accent} strokeWidth="2" />
        {/* Latitude & longitude curves */}
        <ellipse cx="24" cy="23.5" rx="6" ry="12.5" stroke={accent} strokeOpacity="0.58" strokeWidth="1.5" />
        <path d="M12.2 19.5H35.8M12.2 27.5H35.8" stroke={accent} strokeOpacity="0.48" strokeWidth="1.4" />
        {/* Protective shield-check pill badge at bottom-right */}
        <circle cx="33.5" cy="32.5" r="6.8" fill={deep} stroke="#FFFFFF" strokeWidth="2" />
        <path d="M33.5 29.2V35.8M30.2 32.5H36.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        {/* Tiny orbit care dots */}
        <circle cx="11.5" cy="12" r="1.8" fill={accent} />
        <circle cx="37.2" cy="13.5" r="1.3" fill={deep} fillOpacity="0.6" />
      </svg>
    );
  }

  // BIOLOGIE: Rich cellular cross-section + DNA/ribosome dots + delicate membrane orbit
  if (key.includes('biolog') || key.includes('micro') || key.includes('genet') || key.includes('embryo') || key.includes('parasit')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        {/* Outer orbiting membrane ellipse */}
        <ellipse
          cx="24"
          cy="24"
          rx="18.5"
          ry="11"
          transform="rotate(-28 24 24)"
          stroke={accent}
          strokeOpacity="0.32"
          strokeWidth="1.4"
          strokeDasharray="3 2.5"
        />
        {/* Cell cytoplasm */}
        <path
          d="M24 10.5C31.8 10.5 37 15.8 36.8 23.6C36.6 31.6 31.4 37.5 23.8 37.2C16.2 36.9 10.8 31.4 11.2 23.8C11.6 16.4 16.4 10.5 24 10.5Z"
          fill={accent}
          fillOpacity="0.16"
          stroke={accent}
          strokeWidth="2"
        />
        {/* Nucleus */}
        <circle cx="23.5" cy="23.5" r="6.8" fill="#FFFFFF" fillOpacity="0.78" stroke={deep} strokeWidth="1.8" />
        <circle cx="22.8" cy="22.8" r="3" fill={deep} fillOpacity="0.82" />
        {/* Tiny organelles / ribosomes */}
        <circle cx="31.2" cy="18.5" r="1.9" fill={accent} />
        <circle cx="16.5" cy="29.5" r="2.1" fill={accent} fillOpacity="0.78" />
        <circle cx="31" cy="29.8" r="1.4" fill={deep} fillOpacity="0.65" />
        <path d="M16.5 18.2C17.8 16.5 20.2 15.6 22 15.8" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="38.5" cy="14" r="2" fill={accent} fillOpacity="0.9" />
      </svg>
    );
  }

  // SÉMIOLOGIE: Crafted stethoscope curving into chestpiece + sound waves
  if (key.includes('semio') || key.includes('clin')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
        {/* Earpieces & U-tube */}
        <path
          d="M15.5 12V19.5C15.5 23.6 18.8 27 23 27C27.2 27 30.5 23.6 30.5 19.5V12"
          stroke={deep}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="15.5" cy="11.5" r="2" fill={accent} />
        <circle cx="30.5" cy="11.5" r="2" fill={accent} />
        {/* Tubing curving to diaphragm */}
        <path
          d="M23 27V31.5C23 35.1 25.9 38 29.5 38C33.1 38 36 35.1 36 31.5V27"
          stroke={accent}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        {/* Chestpiece diaphragm */}
        <circle cx="36" cy="23.8" r="4.6" fill="#FFFFFF" fillOpacity="0.88" stroke={deep} strokeWidth="2" />
        <circle cx="36" cy="23.8" r="1.8" fill={accent} />
        {/* Small clinical wave tick */}
        <path d="M9.8 31H13L14.5 28L16.5 34L18.2 31H20" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // PHARMACOLOGIE / CHIMIE: Graduated lab flask + liquid meniscus + bubbles
  if (key.includes('pharm') || key.includes('chim') || key.includes('tox') || key.includes('bioch')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
        <path
          d="M20 11.5H28M21.5 11.5V20.5L13.5 33.8C12.7 35.1 13.7 36.8 15.2 36.8H32.8C34.3 36.8 35.3 35.1 34.5 33.8L26.5 20.5V11.5"
          fill="#FFFFFF"
          fillOpacity="0.72"
          stroke={accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.2 28C20.5 26.5 24 29.2 28 27.6C29.4 27.1 30.2 27.2 30.8 27.5L33.6 32.3C34.2 33.4 33.4 35 32.1 35H15.9C14.6 35 13.8 33.4 14.4 32.3L17.2 28Z"
          fill={accent}
          fillOpacity="0.34"
        />
        <circle cx="22.5" cy="31.5" r="1.5" fill={deep} />
        <circle cx="27.2" cy="32.4" r="1.2" fill={deep} fillOpacity="0.75" />
        <circle cx="24.5" cy="17" r="1.5" fill={accent} />
        <circle cx="26.8" cy="13.8" r="1.1" fill={deep} fillOpacity="0.6" />
        <path d="M18.5 25.2H20.5M20 22.8H21.5" stroke={deep} strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // HÉMATO / IMMUNO: Layered droplet + inner crescent shine + micro platelets
  if (key.includes('hemato') || key.includes('immuno') || key.includes('sang')) {
    return (
      <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.10" />
        <path
          d="M24 9.5C24 9.5 13.5 22.2 13.5 29C13.5 34.8 18.2 39 24 39C29.8 39 34.5 34.8 34.5 29C34.5 22.2 24 9.5 24 9.5Z"
          fill={accent}
          fillOpacity="0.22"
          stroke={accent}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M19 29.5C19 32.2 21 34.2 23.8 34.5"
          stroke={deep}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="29.5" cy="24.5" r="2.2" fill="#FFFFFF" fillOpacity="0.82" />
        <circle cx="11.5" cy="18.5" r="1.8" fill={accent} fillOpacity="0.65" />
        <circle cx="36.5" cy="19.5" r="1.4" fill={deep} fillOpacity="0.55" />
      </svg>
    );
  }

  // Default refined botanical-academic book emblem
  return (
    <svg viewBox="0 0 48 48" fill="none" className="h-full w-full" aria-hidden="true">
      <circle cx="24" cy="24" r="18" fill={accent} fillOpacity="0.11" />
      <rect x="13" y="10.5" width="22" height="27" rx="4.5" fill="#FFFFFF" fillOpacity="0.82" stroke={accent} strokeWidth="2" />
      <rect x="13" y="10.5" width="5.5" height="27" rx="2.5" fill={accent} fillOpacity="0.26" />
      <path d="M22.5 18.5H30.5M22.5 23.5H29.5M22.5 28.5H27.5" stroke={deep} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M27.5 10.5V16.8L29.6 15.2L31.7 16.8V10.5" fill={deep} />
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
        className="pointer-events-none select-none opacity-[0.16] transition-transform duration-300 group-hover:scale-105 group-hover:rotate-3"
        style={{ width: size === 'lg' ? 112 : 84, height: size === 'lg' ? 112 : 84 }}
      >
        {svg}
      </div>
    );
  }

  const dim =
    size === 'lg'
      ? 'h-14 w-14 rounded-[18px] p-1.5'
      : size === 'md'
      ? 'h-[52px] w-[52px] rounded-[16px] p-1.5'
      : 'h-12 w-12 rounded-[15px] p-1';

  return (
    <div
      style={{
        background: `linear-gradient(145deg, var(--surface) 0%, ${tone.soft} 100%)`,
        borderColor: `${tone.accent}32`,
        boxShadow: `0 6px 16px -8px ${tone.accent}55`,
      }}
      className={`flex ${dim} shrink-0 items-center justify-center border transition-transform duration-200 group-hover:scale-[1.04]`}
      aria-hidden="true"
    >
      {svg}
    </div>
  );
};
