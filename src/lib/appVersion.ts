export const APP_VERSION_CODE = 1;
export const APP_VERSION_NAME = '1.0';

const DISMISSED_UPDATE_KEY = 'mc_dismissed_update_code_v1';

export function readDismissedUpdateCode(): number {
  try {
    const val = Number(localStorage.getItem(DISMISSED_UPDATE_KEY) || '0');
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

export function saveDismissedUpdateCode(versionCode: number): void {
  try {
    if (Number.isFinite(versionCode) && versionCode > 0) {
      localStorage.setItem(DISMISSED_UPDATE_KEY, String(Math.floor(versionCode)));
    }
  } catch {
    // ignore storage errors
  }
}
