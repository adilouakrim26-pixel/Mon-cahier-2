export interface StudyReminderPrefs {
  enabled: boolean;
  timeHHMM: string; // e.g. "19:00"
  lastNotifiedDate: string; // YYYY-MM-DD
}

const REMINDER_KEY = 'mc_study_reminder_v1';

const DEFAULT_PREFS: StudyReminderPrefs = {
  enabled: false,
  timeHHMM: '19:00',
  lastNotifiedDate: '',
};

export function readStudyReminderPrefs(): StudyReminderPrefs {
  if (typeof localStorage === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(REMINDER_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<StudyReminderPrefs>;
    const time =
      typeof p.timeHHMM === 'string' && /^\d{2}:\d{2}$/.test(p.timeHHMM)
        ? p.timeHHMM
        : '19:00';
    return {
      enabled: Boolean(p.enabled),
      timeHHMM: time,
      lastNotifiedDate: typeof p.lastNotifiedDate === 'string' ? p.lastNotifiedDate : '',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveStudyReminderPrefs(prefs: StudyReminderPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REMINDER_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function supportsBrowserNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestReminderPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!supportsBrowserNotifications()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/**
 * Checks if today's opted-in local reminder is due (fires max once/day when app is open/checked).
 */
export function maybeFireLocalStudyReminder(): void {
  if (!supportsBrowserNotifications() || Notification.permission !== 'granted') return;
  const prefs = readStudyReminderPrefs();
  if (!prefs.enabled) return;

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (prefs.lastNotifiedDate === today) return;

  const [hh, mm] = prefs.timeHHMM.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return;

  const targetMinutes = hh * 60 + mm;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  // Only fire inside a calm 2-hour window starting at chosen reminder time
  if (currentMinutes >= targetMinutes && currentMinutes <= targetMinutes + 120) {
    try {
      new Notification('Mon Cahier — Rappel d’étude', {
        body: 'Quelques minutes pour réviser un cours ou une série de QCM.',
        icon: '/pwa-192x192.png',
        tag: 'mc-daily-reminder',
      });
      saveStudyReminderPrefs({ ...prefs, lastNotifiedDate: today });
    } catch {
      // ignore if browser blocks Notification constructor
    }
  }
}
