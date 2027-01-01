import React from 'react';
import {
  Activity,
  BookOpen,
  Brain,
  ClipboardList,
  Dna,
  Droplets,
  FlaskConical,
  HeartPulse,
  Microscope,
  ShieldPlus,
  Stethoscope,
  Syringe,
  Users,
} from 'lucide-react';

interface ModuleArtworkProps {
  artworkKey?: string;
  code?: string;
  title?: string;
  size?: 'sm' | 'md';
}

/**
 * Refined academic crest medallion combining subtle geometric framing,
 * metallic gold rim, and crisp subject emblem.
 */
export const ModuleArtwork: React.FC<ModuleArtworkProps> = ({
  artworkKey = '',
  code = '',
  title = '',
  size = 'md',
}) => {
  const key = `${artworkKey} ${code} ${title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let Icon = BookOpen;
  let gradId = 'mc-crest-emerald';
  let stops: [string, string] = ['#0D5C43', '#04271D'];
  let iconColor = '#F6DC9E';

  if (key.includes('semio')) {
    Icon = Stethoscope;
    gradId = 'mc-crest-semio';
    stops = ['#0C5A4B', '#052A23'];
    iconColor = '#DFF7EF';
  } else if (key.includes('anat') || key.includes('physio') || key.includes('cardio')) {
    Icon = HeartPulse;
    gradId = 'mc-crest-anat';
    stops = ['#0E5A42', '#05261C'];
    iconColor = '#F7DF9F';
  } else if (key.includes('genet') || key.includes('embryo')) {
    Icon = Dna;
    gradId = 'mc-crest-genet';
    stops = ['#2D5A88', '#122942'];
    iconColor = '#E0EEFC';
  } else if (key.includes('hemato') || key.includes('immuno') || key.includes('sang')) {
    Icon = Droplets;
    gradId = 'mc-crest-hemato';
    stops = ['#8F3443', '#42141D'];
    iconColor = '#FDE8EC';
  } else if (key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    Icon = Microscope;
    gradId = 'mc-crest-micro';
    stops = ['#195A85', '#0B2D44'];
    iconColor = '#D8EEFB';
  } else if (key.includes('pharm') || key.includes('chim') || key.includes('tox')) {
    Icon = FlaskConical;
    gradId = 'mc-crest-pharm';
    stops = ['#5846A6', '#251B4D'];
    iconColor = '#EAE5FF';
  } else if (key.includes('soin') || key.includes('nurs') || key.includes('clin')) {
    Icon = ClipboardList;
    gradId = 'mc-crest-soin';
    stops = ['#0A533C', '#04231A'];
    iconColor = '#F5DA95';
  } else if (key.includes('urg') || key.includes('reanim') || key.includes('secour')) {
    Icon = Activity;
    gradId = 'mc-crest-urg';
    stops = ['#962E2E', '#471216'];
    iconColor = '#FDE5E5';
  } else if (key.includes('hyg') || key.includes('prevent') || key.includes('sante') || key.includes('epid')) {
    Icon = ShieldPlus;
    gradId = 'mc-crest-hyg';
    stops = ['#176951', '#073125'];
    iconColor = '#D9F5E6';
  } else if (key.includes('inj') || key.includes('vacc') || key.includes('tech')) {
    Icon = Syringe;
    gradId = 'mc-crest-inj';
    stops = ['#8C6018', '#422B09'];
    iconColor = '#FBEFD3';
  } else if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    Icon = Brain;
    gradId = 'mc-crest-psych';
    stops = ['#493D80', '#20193C'];
    iconColor = '#E9E4FA';
  } else if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    Icon = Users;
    gradId = 'mc-crest-socio';
    stops = ['#235474', '#0E283B'];
    iconColor = '#E0EFF9';
  }

  const dim = size === 'sm' ? 'h-12 w-12' : 'h-[52px] w-[52px]';
  const iconDim = size === 'sm' ? 'h-[19px] w-[19px]' : 'h-[21px] w-[21px]';

  return (
    <div
      className={`relative ${dim} shrink-0 flex items-center justify-center`}
      aria-hidden="true"
    >
      {/* Bespoke geometric medallion SVG backdrop */}
      <svg
        viewBox="0 0 64 64"
        className="absolute inset-0 h-full w-full drop-shadow-[0_6px_12px_rgba(6,50,38,0.18)]"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={stops[0]} />
            <stop offset="100%" stopColor={stops[1]} />
          </linearGradient>
          <linearGradient id={`${gradId}-gold`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5DD9E" stopOpacity="0.88" />
            <stop offset="50%" stopColor="#C9A255" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#F5DD9E" stopOpacity="0.72" />
          </linearGradient>
          <radialGradient id={`${gradId}-glow`} cx="30%" cy="24%" r="55%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Outer soft squircle */}
        <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${gradId})`} />
        {/* Specular light sweep */}
        <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${gradId}-glow)`} />
        {/* Delicate rotated geometric frame accent */}
        <rect
          x="14"
          y="14"
          width="36"
          height="36"
          rx="10"
          transform="rotate(45 32 32)"
          fill="none"
          stroke="#F2D79A"
          strokeOpacity="0.16"
          strokeWidth="1.2"
        />
        {/* Outer metallic antique gold rim */}
        <rect
          x="4.5"
          y="4.5"
          width="55"
          height="55"
          rx="15.5"
          fill="none"
          stroke={`url(#${gradId}-gold)`}
          strokeWidth="1.2"
        />
      </svg>

      <Icon
        className={`relative z-10 ${iconDim}`}
        style={{ color: iconColor }}
        strokeWidth={1.9}
      />
    </div>
  );
};
