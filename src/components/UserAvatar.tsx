import React, { useEffect, useState } from 'react';
import type { AvatarPresetId } from '../lib/avatars';

interface UserAvatarProps {
  avatarId?: AvatarPresetId | string;
  photoURL?: string | null;
  displayName?: string | null;
  initials?: string | null;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
}

/**
 * Resilient student avatar:
 * - Shows Google photo when avatarId is 'auto' and photoURL loads cleanly.
 * - For anyone who hasn't changed their profile and has no photo (or picks 'scholar'),
 *   renders a bespoke emerald & antique-gold academic student avatar SVG instead of an empty fallback.
 * - Supports curated medical/study presets plus clean initials badge.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  avatarId = 'auto',
  photoURL,
  displayName,
  initials = 'MC',
  sizeClass = 'h-9 w-9',
  roundedClass = 'rounded-xl',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoURL, avatarId]);

  const effectivePreset: Exclude<AvatarPresetId, 'auto'> =
    avatarId === 'auto' || !avatarId
      ? 'scholar'
      : (avatarId as Exclude<AvatarPresetId, 'auto'>);

  const canShowGooglePhoto = Boolean(photoURL) && !imgFailed && avatarId === 'auto';

  if (canShowGooglePhoto && photoURL) {
    return (
      <img
        src={photoURL}
        alt={displayName || 'Profil'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} ${roundedClass} shrink-0 border border-[var(--gold)]/45 object-cover ${className}`}
      />
    );
  }

  if (effectivePreset === 'initials') {
    return (
      <div
        aria-label={displayName || 'Profil'}
        className={`${sizeClass} ${roundedClass} flex shrink-0 items-center justify-center border border-[#D4AF6A]/45 bg-[#063929] font-display text-xs font-bold text-[#F2D79A] select-none ${className}`}
      >
        {(initials || 'MC').slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <div
      aria-label={displayName || 'Avatar étudiant'}
      className={`${sizeClass} ${roundedClass} relative flex shrink-0 items-center justify-center overflow-hidden border border-[#D4AF6A]/45 bg-gradient-to-br from-[#063929] via-[#0B5D43] to-[#117153] text-[#F2D79A] select-none ${className}`}
    >
      {effectivePreset === 'scholar' && (
        <svg viewBox="0 0 40 40" className="h-full w-full" aria-hidden="true">
          <circle cx="20" cy="14.5" r="6.2" fill="#F2D79A" fillOpacity="0.94" />
          <path
            d="M8.5 34.5c0-6.2 5.1-10.2 11.5-10.2s11.5 4 11.5 10.2"
            fill="#F2D79A"
            fillOpacity="0.22"
          />
          <path
            d="M11 33.5c0-5.1 4-8.4 9-8.4s9 3.3 9 8.4"
            fill="none"
            stroke="#F2D79A"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M15.5 25.5v3.5a4.5 4.5 0 0 0 9 0v-3.5"
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity="0.72"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )}

      {effectivePreset === 'stetho' && (
        <svg viewBox="0 0 40 40" className="h-[66%] w-[66%]" fill="none" aria-hidden="true">
          <path
            d="M13 10v7a7 7 0 0 0 14 0v-7"
            stroke="#F2D79A"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M20 24v4a4 4 0 0 0 8 0v-3"
            stroke="#FFFFFF"
            strokeOpacity="0.9"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="28" cy="23" r="2.6" fill="#F2D79A" />
        </svg>
      )}

      {effectivePreset === 'book' && (
        <svg viewBox="0 0 40 40" className="h-[64%] w-[64%]" fill="none" aria-hidden="true">
          <path
            d="M11 11.5h15a2.5 2.5 0 0 1 2.5 2.5v15.5H13.5A2.5 2.5 0 0 1 11 27V11.5Z"
            stroke="#F2D79A"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M15.5 17h9M15.5 21.5h6"
            stroke="#FFFFFF"
            strokeOpacity="0.88"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      )}

      {effectivePreset === 'micro' && (
        <svg viewBox="0 0 40 40" className="h-[64%] w-[64%]" fill="none" aria-hidden="true">
          <path
            d="M18 10l4 4-6 6-4-4 6-6Z"
            stroke="#F2D79A"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path
            d="M20 18a7 7 0 0 1 3 12H12M15 26h7"
            stroke="#FFFFFF"
            strokeOpacity="0.9"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      )}

      {effectivePreset === 'heart' && (
        <svg viewBox="0 0 40 40" className="h-[64%] w-[64%]" fill="none" aria-hidden="true">
          <path
            d="M20 30s-9-5.6-9-12.5A5.3 5.3 0 0 1 20 14a5.3 5.3 0 0 1 9 3.5C29 24.4 20 30 20 30Z"
            stroke="#F2D79A"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M14.5 19.5h3l1.8-3 2 5.5 1.7-2.5h2.5"
            stroke="#FFFFFF"
            strokeOpacity="0.9"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
};
