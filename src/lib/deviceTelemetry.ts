/**
 * Concise, privacy-respecting device label + active study time telemetry.
 * Stores cumulative active seconds per user locally and syncs to Firestore
 * strictly on session open, periodic 60s active ticks, and page hide.
 */

export function detectReadableDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navigateur';
  const ua = navigator.userAgent || '';
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    (typeof window !== 'undefined' &&
      window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean(navWithStandalone.standalone);

  let os = 'Appareil';
  if (/iPad|Macintosh.*Mobile/i.test(ua)) {
    os = 'iPad';
  } else if (/iPhone|iPod/i.test(ua)) {
    os = 'iPhone';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'Mac';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let channel = '';
  if (isStandalone) {
    channel = 'App';
  } else if (/Edg\//i.test(ua)) {
    channel = 'Edge';
  } else if (/SamsungBrowser/i.test(ua)) {
    channel = 'Samsung';
  } else if (/Firefox|FxiOS/i.test(ua)) {
    channel = 'Firefox';
  } else if (/CriOS|Chrome/i.test(ua)) {
    channel = 'Chrome';
  } else if (/Safari/i.test(ua) && (os === 'iPhone' || os === 'iPad' || os === 'Mac')) {
    channel = 'Safari';
  }

  const combined = channel ? `${os} · ${channel}` : os;
  return combined.slice(0, 64);
}

const LOCAL_TIME_KEY_PREFIX = 'fermli_study_sec_v1_';

export function readLocalStudySeconds(uid: string): number {
  if (!uid || typeof localStorage === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(`${LOCAL_TIME_KEY_PREFIX}${uid}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function writeLocalStudySeconds(uid: string, seconds: number): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    const safe = Math.max(0, Math.min(100_000_000, Math.floor(seconds)));
    localStorage.setItem(`${LOCAL_TIME_KEY_PREFIX}${uid}`, String(safe));
  } catch {
    // Ignore storage limits
  }
}

export function formatStudyDuration(totalSeconds?: number): string {
  const sec = typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  if (sec < 60) return sec > 0 ? `${sec} s` : '0 min';
  const totalMin = Math.floor(sec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${hours}h`;
}

export function timestampToMs(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: number }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return null;
}

export function formatLastSeenFr(val: unknown): string {
  const ms = timestampToMs(val);
  if (!ms) return 'Jamais';
  const diffMs = Date.now() - ms;
  if (diffMs < 5 * 60 * 1000) return 'En ligne';
  const now = new Date();
  const dt = new Date(ms);
  const sameDay =
    now.getFullYear() === dt.getFullYear() &&
    now.getMonth() === dt.getMonth() &&
    now.getDate() === dt.getDate();
  if (sameDay) {
    return `Aujourd’hui · ${dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    yesterday.getFullYear() === dt.getFullYear() &&
    yesterday.getMonth() === dt.getMonth() &&
    yesterday.getDate() === dt.getDate();
  if (isYesterday) {
    return `Hier · ${dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  }
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}
