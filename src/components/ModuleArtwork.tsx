import React from 'react';
import {
  Activity,
  BookOpen,
  Brain,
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
  size?: 'sm' | 'md';
}

export const ModuleArtwork: React.FC<ModuleArtworkProps> = ({
  artworkKey = '',
  code = '',
  size = 'md',
}) => {
  const key = `${artworkKey} ${code}`.toLowerCase();

  let Icon = BookOpen;
  let accentClass = 'from-[#063226] to-[#0E5E46] text-[#F2D79A]';

  if (key.includes('anat') || key.includes('physio') || key.includes('cardio')) {
    Icon = HeartPulse;
    accentClass = 'from-[#0A4A36] to-[#116849] text-[#F5D892]';
  } else if (key.includes('micro') || key.includes('bio') || key.includes('parasit')) {
    Icon = Microscope;
    accentClass = 'from-[#0F3D3E] to-[#195480] text-[#E6F4F1]';
  } else if (key.includes('pharm') || key.includes('chim') || key.includes('tox')) {
    Icon = FlaskConical;
    accentClass = 'from-[#2A224F] to-[#53439E] text-[#EDEAF8]';
  } else if (key.includes('soin') || key.includes('nurs') || key.includes('clin')) {
    Icon = Stethoscope;
    accentClass = 'from-[#063226] to-[#0A4A36] text-[#F2D79A]';
  } else if (key.includes('urg') || key.includes('reanim') || key.includes('secour')) {
    Icon = Activity;
    accentClass = 'from-[#5A1E24] to-[#8E2D2D] text-[#FBEAEA]';
  } else if (key.includes('hyg') || key.includes('prevent') || key.includes('sante')) {
    Icon = ShieldPlus;
    accentClass = 'from-[#0D4A3A] to-[#196B52] text-[#DCEEE5]';
  } else if (key.includes('inj') || key.includes('vacc') || key.includes('tech')) {
    Icon = Syringe;
    accentClass = 'from-[#4A3310] to-[#7D5718] text-[#F6EBD3]';
  } else if (key.includes('psych') || key.includes('neuro') || key.includes('comm')) {
    Icon = Brain;
    accentClass = 'from-[#2B274D] to-[#463B7A] text-[#E9E4FA]';
  } else if (key.includes('socio') || key.includes('ethiq') || key.includes('droit')) {
    Icon = Users;
    accentClass = 'from-[#16364D] to-[#235474] text-[#E4EFF7]';
  }

  const dim = size === 'sm' ? 'h-11 w-11 rounded-xl' : 'h-14 w-14 rounded-2xl';
  const iconDim = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';

  return (
    <div
      className={`${dim} shrink-0 bg-gradient-to-br ${accentClass} flex items-center justify-center border border-white/15 shadow-sm`}
      aria-hidden="true"
    >
      <Icon className={iconDim} />
    </div>
  );
};
