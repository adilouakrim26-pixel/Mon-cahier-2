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
 * Crisp, brief launch animation (~1.5s total so it never drags):
 * 1) Ornate emerald/white 'f' draws onto a luminous deep-forest stage.
 * 2) Smoothly morphs open to reveal "NAJA7 INCHALLAH / AWDA FRAMLIYA" with gentle motion.
 * 3) Fades out cleanly into the app. Tap anywhere to skip immediately.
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
      const quick = window.setTimeout(onDone, 280);
      return () => window.clearTimeout(quick);
    }

    const tMorph = window.setTimeout(() => setPhase('morph'), 360);
    const tExit = window.setTimeout(() => setPhase('exit'), 1180);
    const tDone = window.setTimeout(onDone, 1520);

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
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#062616] via-[#0B4D25] to-[#126634] px-5 text-white transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        phase === 'exit' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle luminous white-emerald radial aura (pure white & green) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute h-[380px] w-[380px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.18)_0%,rgba(74,222,128,0.13)_42%,transparent_72%)] blur-2xl transition-transform duration-700 ease-out ${
          phase === 'draw' ? 'scale-90 opacity-80' : 'scale-110 opacity-100'
        }`}
      />

      <div className="relative flex max-w-full flex-col items-center">
        <div
          dir="ltr"
          className={`flex max-w-full items-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            phase === 'draw' ? 'gap-0' : 'gap-3.5 sm:gap-4'
          }`}
        >
          {/* Ornate calligraphic 'f' drawing in (matches app icon style) */}
          <div
            className={`relative flex h-[68px] w-[68px] shrink-0 items-center justify-center rounded-[21px] border border-white/25 bg-white/10 shadow-[0_16px_42px_rgba(0,0,0,0.28)] backdrop-blur-md transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:h-[76px] sm:w-[76px] ${
              phase === 'draw' ? 'scale-110' : 'mc-splash-badge-settle scale-100'
            }`}
          >
            <svg width="46" height="46" viewBox="0 0 48 48" fill="none" aria-hidden="true">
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
                stroke="#D1FAE5"
                strokeWidth="2.8"
                strokeLinecap="round"
                className="mc-f-cross"
              />
              <circle cx="32.2" cy="11.6" r="2.3" fill="#FFFFFF" className="mc-f-dot" />
            </svg>
          </div>

          {/* Morph-revealed celebratory phrase with gentle rise & mint underline */}
          <div
            className={`overflow-hidden text-left transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              phase === 'draw'
                ? 'max-w-0 -translate-x-2 opacity-0'
                : 'max-w-[270px] translate-x-0 opacity-100 sm:max-w-[340px]'
            }`}
          >
            <p
              className={`font-condensed text-[23px] font-extrabold leading-[1.02] tracking-wide text-white whitespace-nowrap sm:text-[28px] ${
                phase !== 'draw' ? 'mc-splash-line-1' : ''
              }`}
            >
              NAJA7 INCHALLAH
            </p>
            <p
              className={`mt-0.5 font-condensed text-[19px] font-bold leading-[1.05] tracking-[0.06em] text-[#D1FAE5] whitespace-nowrap sm:text-[22px] ${
                phase !== 'draw' ? 'mc-splash-line-2' : ''
              }`}
            >
              AWDA FRAMLIYA
            </p>
            <div
              aria-hidden="true"
              className={`mt-1.5 h-[2px] w-full rounded-full bg-gradient-to-r from-[#D1FAE5] via-white/90 to-transparent ${
                phase !== 'draw' ? 'mc-splash-underline' : 'opacity-0'
              }`}
            />
          </div>
        </div>
      </div>

      <span className="sr-only">{t.skipIntro}</span>
    </button>
  );
};
