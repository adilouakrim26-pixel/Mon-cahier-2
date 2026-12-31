export type AvatarPresetId =
  | 'auto'
  | 'scholar'
  | 'stetho'
  | 'micro'
  | 'book'
  | 'heart'
  | 'initials';

export interface AvatarPreset {
  id: Exclude<AvatarPresetId, 'auto'>;
  label: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'scholar', label: 'Par défaut' },
  { id: 'stetho', label: 'Clinique' },
  { id: 'book', label: 'Carnet' },
  { id: 'micro', label: 'Bio' },
  { id: 'heart', label: 'Cardio' },
  { id: 'initials', label: 'Initiales' },
];
