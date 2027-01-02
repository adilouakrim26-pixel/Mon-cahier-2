import React, { useEffect, useState } from 'react';
import { useLanguage } from '../hooks/useLanguage';

interface FermiliMarkProps {
  size?: number;
  variant?: 'emerald' | 'white' | 'badge';
  className?: string;
}

/**
 * Light, calligraphic ornate lowercase 'f' monogram (symbolizing Fermli / nursing).
 * Strictly white and emerald green.
 */
export const FermiliMark: React.FC<FermiliMarkProps> = ({
  size = 34,
  variant = 'badge',
  className = '',
}) => {
  const strokeColor = variant === 'emerald' ? '#15803D' : '#FFFFFF';
  const accentColor = variant === 'emerald' ? '#4ADE80' : '#D1FAE5';

  const svg = (
    <svg
      width={variant === 'badge' ? Math.round(size * 0.64) : size}
      height={variant === 'badge' ? Math.round(size * 0.64) : size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={variant === 'badge' ? '' : className}
    >
      {/* Subtle ornate botanical curl on the ascender flowing into graceful italic 'f' */}
      <path
        d="M31.5 11.5C30.2 8.8 27.6 7.5 25 8.1C21.3 8.9 19.6 12.6 19.2 17.5L17.4 33.8C16.9 38.4 15.1 40.9 12.4 40.6C10.9 40.4 9.8 39.2 10.1 37.8"
        stroke={strokeColor}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Delicate curved crossbar echoing a calm pulse line */}
      <path
        d="M12.8 21.8C16.5 20.6 21.8 20.4 26.8 21.4C28.8 21.8 30.2 21.2 31.2 20.1"
        stroke={accentColor}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Tiny refined leaf-diamond finial */}
      <circle cx="32.2" cy="11.6" r="2.2" fill={accentColor} />
    </svg>
  );

  if (variant !== 'badge') return svg;

  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#0B4D25] via-[#15803D] to-[#16A34A] shadow-[0_6px_16px_rgba(21,128,61,0.28)] ring-1 ring-white/25 ${className}`}
    >
      {svg}
    </span>
  );
};

interface FermiliSplashMorphProps {
  onDone: () => void;
  motionEnabled?: boolean;
}

/**
 * Professional launch animation:
 * 1) Ornate emerald/white 'f' draws onto a luminous deep-forest & white stage.
 * 2) Smoothly slides & morphs into the full tagline ("Fermli · Ton cahier infirmier").
 * 3) Fades out cleanly to reveal the app. Tap anywhere to skip immediately.
 */
export const FermiliSplashMorph: React.FC<FermiliSplashMorphProps> = ({
  onDone,
  motionEnabled = true,
}) => {
  const { t } = useLanguage();
  const [phase, setPhase] = useState<'draw' | 'morph' | 'exit'>('draw');

  useEffect(() => {
    const prefersReduced =
      !motionEnabled ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (prefersReduced) {
      const quick = window.setTimeout(onDone, 320);
      return () => window.clearTimeout(quick);
    }

    const tMorph = window.setTimeout(() => setPhase('morph'), 620);
    const tExit = window.setTimeout(() => setPhase('exit'), 1750);
    const tDone = window.setTimeout(onDone, 2220);

    return () => {
      window.clearTimeout(tMorph);
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
    };
  }, [motionEnabled, onDone]);

  return (
    <button
      type="button"
      onClick={onDone}
      aria-label={t.skipIntro}
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#062616] via-[#0B4D25] to-[#126634] px-6 text-white transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        phase === 'exit' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle luminous white-emerald radial aura (pure white & green per request) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.16)_0%,rgba(74,222,128,0.12)_42%,transparent_72%)] blur-2xl"
      />

      <div className="relative flex flex-col items-center">
        <div
          className={`flex items-center transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            phase === 'draw' ? 'gap-0' : 'gap-4'
          }`}
        >
          {/* Ornate calligraphic 'f' drawing in */}
          <div
            className={`relative flex h-20 w-20 shrink-0 items-center justify-center rounded-[24px] border border-white/25 bg-white/10 shadow-[0_18px_46px_rgba(0,0,0,0.28)] backdrop-blur-md transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              phase === 'draw' ? 'scale-110' : 'scale-100'
            }`}
          >
            <svg width="52" height="52" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <path
                d="M31.5 11.5C30.2 8.8 27.6 7.5 25 8.1C21.3 8.9 19.6 12.6 19.2 17.5L17.4 33.8C16.9 38.4 15.1 40.9 12.4 40.6C10.9 40.4 9.8 39.2 10.1 37.8"
                stroke="#FFFFFF"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mc-f-stroke"
              />
              <path
                d="M12.8 21.8C16.5 20.6 21.8 20.4 26.8 21.4C28.8 21.8 30.2 21.2 31.2 20.1"
                stroke="#A7F3D0"
                strokeWidth="2.8"
                strokeLinecap="round"
                className="mc-f-cross"
              />
              <circle cx="32.2" cy="11.6" r="2.3" fill="#FFFFFF" className="mc-f-dot" />
            </svg>
          </div>

          {/* Morph-revealed wordmark + tagline */}
          <div
            className={`overflow-hidden text-start transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              phase === 'draw'
                ? 'max-w-0 -translate-x-3 opacity-0'
                : 'max-w-[260px] translate-x-0 opacity-100'
            }`}
          >
            <p className="font-editorial text-[34px] font-bold leading-none tracking-tight text-white whitespace-nowrap">
              {t.brandName}
            </p>
            <p className="mt-1.5 text-[13px] font-medium text-[#D1FAE5] whitespace-nowrap">
              {t.brandTagline}
            </p>
          </div>
        </div>
      </div>

      <span className="sr-only">{t.skipIntro}</span>
    </button>
  );
};
