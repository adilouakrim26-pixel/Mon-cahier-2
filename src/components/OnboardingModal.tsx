import React, { useState } from 'react';
import { BookOpen, FileCheck2, Printer } from 'lucide-react';
import { GlassSheet } from './GlassSheet';

interface OnboardingModalProps {
  open: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const STEPS = [
  {
    icon: BookOpen,
    section: 'cours' as const,
    title: 'Cours — Lire et reprendre',
    description:
      'Ouvrez vos modules et lisez chaque PDF hors ligne. L’application mémorise votre dernière page pour reprendre exactement où vous étiez.',
  },
  {
    icon: FileCheck2,
    section: 'exercices' as const,
    title: 'Exercices — S’entraîner et corriger',
    description:
      'Faites des séries QCM/QCU, utilisez « Je ne sais pas » si vous hésitez, et révisez vos erreurs automatiquement dans votre banque d’erreurs.',
  },
  {
    icon: Printer,
    section: 'polycop' as const,
    title: 'Polycop — Imprimer et télécharger',
    description:
      'Sélectionnez vos cours pour générer un PDF A4 propre prêt à imprimer, avec option économique noir & blanc pour économiser l’encre.',
  },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ open, onComplete, onSkip }) => {
  const [step, setStep] = useState(0);
  const current = STEPS[step];
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;

  const handleClose = () => {
    setStep(0);
    onSkip();
  };

  const handleNext = () => {
    if (isLast) {
      setStep(0);
      onComplete();
    } else {
      setStep((s) => s + 1);
    }
  };

  return (
    <GlassSheet
      open={open}
      onClose={handleClose}
      title="Bienvenue sur Mon Cahier"
      subtitle={`Guide rapide · Étape ${step + 1} sur ${STEPS.length}`}
      maxWidthClass="max-w-[420px]"
      footer={
        <div data-section={current.section} className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleClose}
            className="mc-btn-secondary min-h-[52px] text-[var(--muted)]"
          >
            Passer
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="mc-btn-primary flex-1"
          >
            {isLast ? 'Commencer' : 'Suivant'}
          </button>
        </div>
      }
    >
      <div data-section={current.section} className="space-y-5 py-3 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[18px] bg-[var(--accent-soft)] text-[var(--accent)]">
          <Icon className="h-7 w-7" strokeWidth={1.8} />
        </div>

        <div className="space-y-2">
          <h3 className="font-editorial text-[21px] font-bold text-[var(--ink)]">{current.title}</h3>
          <p className="mx-auto max-w-xs text-sm leading-relaxed text-[var(--muted)]">
            {current.description}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 pt-1">
          {STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setStep(idx)}
              aria-label={`Étape ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === step ? 'w-6 bg-[var(--accent)]' : 'w-1.5 bg-[var(--outline)]'
              }`}
            />
          ))}
        </div>
      </div>
    </GlassSheet>
  );
};
