/**
 * Single source of truth for the 4 nursing / paramedical tracks.
 * Default track is POLYVALENT.
 */
export const DEFAULT_TRACK = 'POLYVALENT';

export interface ParamedicalTrackOption {
  value: string;
  label: string;
  short: string;
}

export const PARAMEDICAL_TRACKS: readonly ParamedicalTrackOption[] = [
  { value: 'POLYVALENT', label: 'Polyvalent', short: 'POLYVALENT' },
  { value: 'BLOC OPÉRATOIRE IBO', label: 'Bloc Opératoire (IBO)', short: 'IBO' },
  { value: 'ANESTHÉSIE IAR', label: 'Anesthésie (IAR)', short: 'IAR' },
  { value: 'RADIO TR', label: 'Radio (TR)', short: 'TR' },
] as const;

export const TRACK_OPTIONS: string[] = PARAMEDICAL_TRACKS.map((t) => t.value);

export function normalizeTrack(raw?: string | null): string {
  const cleaned = (raw || '').trim().toUpperCase();
  if (!cleaned || cleaned === 'IPS1' || cleaned === 'IPS2' || cleaned.includes('MÉDEC') || cleaned.includes('MEDEC')) {
    return DEFAULT_TRACK;
  }
  const exact = PARAMEDICAL_TRACKS.find(
    (t) => t.value === cleaned || t.short === cleaned
  );
  return exact ? exact.value : DEFAULT_TRACK;
}
