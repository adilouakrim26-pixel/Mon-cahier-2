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
  deep: string;
}

export function getModuleTone(artworkKey = '', code = '', title = ''): ModuleTone {
  const key = `${artworkKey} ${code} ${title}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (key.includes('hemato') || key.includes('immuno') || key.includes('sang') || key.includes('cardio') || key.includes('urg') || key.includes('reanim')) {
    return { accent: '#B91C3B', soft: 'rgba(185, 28, 59, 0.12)', deep: '#4C0D1B' };
  }
  if (key.includes('anat') || key.includes('semio') || key.includes('clin')) {
    return { accent: '#9B1B30', soft: 'rgba(155, 27, 48, 0.12)', deep: '#3E0B15' };
  }
  if (key.includes('genet') || key.includes('embryo') || key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    return { accent: '#1D4ED8', soft: 'rgba(29, 78, 216, 0.12)', deep: '#172554' };
  }
  if (key.includes('pharm') || key.includes('chim') || key.includes('tox') || key.includes('inj') || key.includes('vacc')) {
    return { accent: '#B45309', soft: 'rgba(180, 83, 9, 0.12)', deep: '#451A03' };
  }
  if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    return { accent: '#6D28D9', soft: 'rgba(109, 40, 217, 0.12)', deep: '#2E1065' };
  }
  if (key.includes('hyg') || key.includes('prevent') || key.includes('sante') || key.includes('soin') || key.includes('nurs')) {
    return { accent: '#0F766E', soft: 'rgba(15, 118, 110, 0.12)', deep: '#083330' };
  }
  if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    return { accent: '#0369A1', soft: 'rgba(3, 105, 161, 0.12)', deep: '#0C2D48' };
  }
  return { accent: '#9B1B30', soft: 'rgba(155, 27, 48, 0.12)', deep: '#3E0B15' };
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
