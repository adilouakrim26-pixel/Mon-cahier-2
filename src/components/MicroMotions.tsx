import React from 'react';
import { RefreshCw } from 'lucide-react';

interface IconProps {
  size?: number;
  className?: string;
}

/**
 * 1. ATTENTE (durée inconnue) — Tri Spin
 * Seule animation principale d'attente dans toute l'application.
 * Trois points en orbite douce (cycle 1,1 s), respectant prefers-reduced-motion.
 */
export const TriSpinLoader: React.FC<IconProps & { label?: string }> = ({
  size = 24,
  className = '',
  label,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    role={label ? 'status' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
    className={`mc-tri-spin shrink-0 ${className}`}
  >
    <circle cx="12" cy="4.5" r="2.3" fill="currentColor" opacity="1" />
    <circle cx="18.5" cy="15.8" r="2.3" fill="currentColor" opacity="0.62" />
    <circle cx="5.5" cy="15.8" r="2.3" fill="currentColor" opacity="0.32" />
  </svg>
);

/**
 * 2. SYNCHRONISATION — Sync
 * Tourne doucement pendant la synchronisation, puis devient une coche verte UNE FOIS confirmée.
 */
export const SyncMotionIcon: React.FC<
  IconProps & { syncing: boolean; confirmed?: boolean }
> = ({ size = 18, syncing, confirmed = false, className = '' }) => {
  if (confirmed && !syncing) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 text-[var(--success)] ${className}`}
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="2"
          className="mc-draw-circle"
        />
        <path
          d="M8.5 12.2l2.4 2.4 4.8-5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mc-draw-check"
        />
      </svg>
    );
  }

  return (
    <RefreshCw
      width={size}
      height={size}
      aria-hidden="true"
      className={`shrink-0 ${syncing ? 'mc-sync-spin text-[var(--primary)]' : ''} ${className}`}
    />
  );
};

/**
 * 3. PROGRESSION — Goal
 * Anneau mince (22–28 px) qui se remplit selon un pourcentage réel connu.
 * Vert uniquement lorsque 100 % est atteint.
 */
export const GoalRing: React.FC<
  IconProps & { percent: number; trackClassName?: string }
> = ({ size = 24, percent, className = '', trackClassName = 'opacity-20' }) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 9;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const completed = clamped >= 100;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 -rotate-90 ${completed ? 'text-[var(--success)]' : ''} ${className}`}
    >
      <circle
        cx="12"
        cy="12"
        r={r}
        stroke="currentColor"
        strokeWidth="2.4"
        className={trackClassName}
      />
      <circle
        cx="12"
        cy="12"
        r={r}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
      />
    </svg>
  );
};

/**
 * 4. ÉTAPES CONNUES — Steps
 * Nœuds qui se remplissent étape par étape pour une progression discrète (ex: Polycop A4 en 4 étapes).
 */
export const StepsDots: React.FC<{ total: number; current: number; className?: string }> = ({
  total,
  current,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1.5 ${className}`} aria-hidden="true">
    {Array.from({ length: total }, (_, idx) => {
      const active = idx <= current;
      const isCurrent = idx === current;
      return (
        <span
          key={idx}
          className={`h-2 rounded-full transition-all duration-250 ${
            isCurrent
              ? 'w-4 bg-current'
              : active
              ? 'w-2 bg-current opacity-90'
              : 'w-2 bg-current opacity-30'
          }`}
        />
      );
    })}
  </span>
);

/**
 * 5. TERMINÉ & CONFIRMÉ — Verify / To-do (+ Ticks optionnel)
 * Se joue UNE SEULE FOIS lors d'un changement réel ; jamais au retour sur l'écran.
 * Vert uniquement lorsque l'état final confirmé est `done`.
 */
export const VerifyCheckIcon: React.FC<
  IconProps & { done: boolean; animate?: boolean; withTicks?: boolean }
> = ({ size = 20, done, animate = false, withTicks = false, className = '' }) => {
  if (!done) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 text-[var(--outline)] ${className}`}
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-[var(--success)] ${className}`}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2"
        className={animate ? 'mc-draw-circle' : ''}
      />
      <path
        d="M8.5 12.2l2.4 2.4 4.8-5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={animate ? 'mc-draw-check' : ''}
      />
      {animate && withTicks && (
        <g className="mc-ticks-burst" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M12 1.2v1.6" />
          <path d="M19.6 4.4l-1.1 1.1" />
          <path d="M22.8 12h-1.6" />
          <path d="M4.4 4.4l1.1 1.1" />
          <path d="M2.8 12H1.2" />
        </g>
      )}
    </svg>
  );
};

/**
 * 6. TÉLÉCHARGEMENT HORS LIGNE / INSTALLATION — Install
 */
export const InstallMotionIcon: React.FC<
  IconProps & { status: 'idle' | 'downloading' | 'done'; animateDone?: boolean }
> = ({ size = 18, status, animateDone = false, className = '' }) => {
  if (status === 'done') {
    return (
      <VerifyCheckIcon
        size={size}
        done
        animate={animateDone}
        className={className}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M12 4v10m0 0-3.5-3.5M12 14l3.5-3.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={status === 'downloading' ? 'mc-install-drop' : ''}
      />
      <path
        d="M5 17.5v1a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * 7. CAP FRANCHI — Milestone (drapeau planté une seule fois quand un module atteint 100 %)
 */
export const MilestoneFlagIcon: React.FC<
  IconProps & { animate?: boolean }
> = ({ size = 18, animate = false, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 text-[var(--success)] ${animate ? 'mc-milestone-plant' : ''} ${className}`}
  >
    <path d="M6 20V5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    <path
      d="M6 5.5h9.5l-1.8 3.3 1.8 3.2H6"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 8. CAP FRANCHI — Level Up (chevrons ascendants légers sur résultat d'objectif atteint)
 */
export const LevelUpChevrons: React.FC<IconProps & { animate?: boolean }> = ({
  size = 22,
  animate = true,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${animate ? 'mc-level-up' : ''} ${className}`}
  >
    <path
      d="M7 16l5-5 5 5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M7 10.5l5-5 5 5"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity="0.72"
    />
  </svg>
);
