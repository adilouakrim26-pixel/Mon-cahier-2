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

export interface ModuleTone {
  accent: string;
  soft: string;
  border: string;
  tint: string;
  deep: string;
}

export function getModuleTone(artworkKey = '', code = '', title = ''): ModuleTone {
  const key = `${artworkKey} ${code} ${title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (key.includes('hyg') || key.includes('prevent') || key.includes('sante') || key.includes('soin') || key.includes('nurs')) {
    return {
      accent: '#15803D',
      soft: 'rgba(22, 163, 74, 0.13)',
      border: 'rgba(22, 163, 74, 0.34)',
      tint: 'rgba(22, 163, 74, 0.045)',
      deep: '#0B4D25',
    };
  }
  if (key.includes('anat') || key.includes('cardio') || key.includes('urg') || key.includes('reanim') || key.includes('hemato') || key.includes('immuno') || key.includes('sang')) {
    return {
      accent: '#DC2626',
      soft: 'rgba(220, 38, 38, 0.11)',
      border: 'rgba(220, 38, 38, 0.30)',
      tint: 'rgba(220, 38, 38, 0.035)',
      deep: '#7F1D1D',
    };
  }
  if (key.includes('semio') || key.includes('clin')) {
    return {
      accent: '#0F766E',
      soft: 'rgba(13, 148, 136, 0.12)',
      border: 'rgba(13, 148, 136, 0.34)',
      tint: 'rgba(13, 148, 136, 0.042)',
      deep: '#094E48',
    };
  }
  if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    return {
      accent: '#16A34A',
      soft: 'rgba(34, 197, 94, 0.13)',
      border: 'rgba(34, 197, 94, 0.34)',
      tint: 'rgba(34, 197, 94, 0.042)',
      deep: '#0B4D25',
    };
  }
  if (key.includes('genet') || key.includes('embryo') || key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    return {
      accent: '#7C3AED',
      soft: 'rgba(124, 58, 237, 0.12)',
      border: 'rgba(124, 58, 237, 0.28)',
      tint: 'rgba(124, 58, 237, 0.04)',
      deep: '#4C1D95',
    };
  }
  if (key.includes('pharm') || key.includes('chim') || key.includes('tox') || key.includes('inj') || key.includes('vacc')) {
    return {
      accent: '#65A30D',
      soft: 'rgba(101, 163, 13, 0.12)',
      border: 'rgba(101, 163, 13, 0.32)',
      tint: 'rgba(101, 163, 13, 0.04)',
      deep: '#365314',
    };
  }
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    return {
      accent: '#B45309',
      soft: 'rgba(180, 83, 9, 0.11)',
      border: 'rgba(180, 83, 9, 0.32)',
      tint: 'rgba(180, 83, 9, 0.035)',
      deep: '#78350F',
    };
  }
  return {
    accent: '#15803D',
    soft: 'rgba(22, 163, 74, 0.13)',
    border: 'rgba(22, 163, 74, 0.34)',
    tint: 'rgba(22, 163, 74, 0.045)',
    deep: '#0B4D25',
  };
}

/**
 * Tactile domain-colored academic subject icon badge.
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

  const tone = getModuleTone(artworkKey, code, title);
  let Icon = BookOpen;

  if (key.includes('semio')) {
    Icon = Stethoscope;
  } else if (key.includes('anat') || key.includes('physio') || key.includes('cardio')) {
    Icon = HeartPulse;
  } else if (key.includes('genet') || key.includes('embryo')) {
    Icon = Dna;
  } else if (key.includes('hemato') || key.includes('immuno') || key.includes('sang')) {
    Icon = Droplets;
  } else if (key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    Icon = Microscope;
  } else if (key.includes('pharm') || key.includes('chim') || key.includes('tox')) {
    Icon = FlaskConical;
  } else if (key.includes('soin') || key.includes('nurs') || key.includes('clin')) {
    Icon = ClipboardList;
  } else if (key.includes('urg') || key.includes('reanim') || key.includes('secour')) {
    Icon = Activity;
  } else if (key.includes('hyg') || key.includes('prevent') || key.includes('sante') || key.includes('epid')) {
    Icon = ShieldPlus;
  } else if (key.includes('inj') || key.includes('vacc') || key.includes('tech')) {
    Icon = Syringe;
  } else if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    Icon = Brain;
  } else if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    Icon = Users;
  }

  const dim = size === 'sm' ? 'h-10 w-10 rounded-[12px]' : 'h-11 w-11 rounded-[14px]';
  const iconDim = size === 'sm' ? 'h-[18px] w-[18px]' : 'h-5 w-5';

  return (
    <div
      style={{
        backgroundColor: tone.soft,
        color: tone.accent,
        borderColor: `${tone.accent}28`,
      }}
      className={`flex ${dim} shrink-0 items-center justify-center border`}
      aria-hidden="true"
    >
      <Icon className={iconDim} strokeWidth={1.95} />
    </div>
  );
};
