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

  if (key.includes('hemato') || key.includes('immuno') || key.includes('sang') || key.includes('cardio') || key.includes('urg') || key.includes('reanim')) {
    return {
      accent: '#B0233C',
      soft: 'rgba(176, 35, 60, 0.11)',
      border: 'rgba(176, 35, 60, 0.34)',
      tint: 'rgba(176, 35, 60, 0.035)',
      deep: '#4C0D1B',
    };
  }
  if (key.includes('anat') || key.includes('semio') || key.includes('clin')) {
    return {
      accent: '#9B1B30',
      soft: 'rgba(155, 27, 48, 0.11)',
      border: 'rgba(155, 27, 48, 0.34)',
      tint: 'rgba(155, 27, 48, 0.035)',
      deep: '#3E0B15',
    };
  }
  if (key.includes('genet') || key.includes('embryo') || key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    return {
      accent: '#2E4A7D',
      soft: 'rgba(46, 74, 125, 0.11)',
      border: 'rgba(46, 74, 125, 0.34)',
      tint: 'rgba(46, 74, 125, 0.035)',
      deep: '#1D3156',
    };
  }
  if (key.includes('pharm') || key.includes('chim') || key.includes('tox') || key.includes('inj') || key.includes('vacc')) {
    return {
      accent: '#A15C27',
      soft: 'rgba(161, 92, 39, 0.11)',
      border: 'rgba(161, 92, 39, 0.34)',
      tint: 'rgba(161, 92, 39, 0.035)',
      deep: '#5C3111',
    };
  }
  if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    return {
      accent: '#6B3468',
      soft: 'rgba(107, 52, 104, 0.11)',
      border: 'rgba(107, 52, 104, 0.34)',
      tint: 'rgba(107, 52, 104, 0.035)',
      deep: '#3F1C3D',
    };
  }
  if (key.includes('hyg') || key.includes('prevent') || key.includes('sante') || key.includes('soin') || key.includes('nurs')) {
    return {
      accent: '#1F6B55',
      soft: 'rgba(31, 107, 85, 0.11)',
      border: 'rgba(31, 107, 85, 0.34)',
      tint: 'rgba(31, 107, 85, 0.035)',
      deep: '#113C30',
    };
  }
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    return {
      accent: '#2D5F7E',
      soft: 'rgba(45, 95, 126, 0.11)',
      border: 'rgba(45, 95, 126, 0.34)',
      tint: 'rgba(45, 95, 126, 0.035)',
      deep: '#17374B',
    };
  }
  return {
    accent: '#9B1B30',
    soft: 'rgba(155, 27, 48, 0.11)',
    border: 'rgba(155, 27, 48, 0.34)',
    tint: 'rgba(155, 27, 48, 0.035)',
    deep: '#3E0B15',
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
