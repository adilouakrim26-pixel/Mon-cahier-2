import type { Lesson } from '../types';
import { loadLessonPdfBytes } from './pdfChunks';
import { sanitizeExternalUrl } from './sanitize';

export async function cacheLessonForOffline(lesson: Lesson): Promise<{
  ok: boolean;
  message: string;
}> {
  const res = await loadLessonPdfBytes(lesson);
  if (res.bytes) {
    return {
      ok: true,
      message: res.fromCache
        ? `« ${lesson.title} » est déjà disponible hors ligne.`
        : `« ${lesson.title} » enregistré pour la lecture hors ligne.`,
    };
  }
  return {
    ok: false,
    message: res.error || 'Ce cours ne contient pas de PDF téléchargeable.',
  };
}

export async function shareLesson(lesson: Lesson): Promise<{
  ok: boolean;
  message: string;
}> {
  const safeDrive = sanitizeExternalUrl(lesson.driveUrl);
  const shareText = `${lesson.title}${lesson.moduleTitle ? ` · ${lesson.moduleTitle}` : ''} (Mon Cahier IPS1)`;
  const appDeepLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?lesson=${encodeURIComponent(lesson.id)}`
      : '';
  const shareUrl = appDeepLink || safeDrive || undefined;

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({
        title: lesson.title,
        text: shareText,
        url: shareUrl,
      });
      return { ok: true, message: 'Leçon partagée.' };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, message: '' };
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(`${shareText}${shareUrl ? `\n${shareUrl}` : ''}`);
      return { ok: true, message: 'Référence de la leçon copiée.' };
    } catch {
      // Fallback below
    }
  }

  return { ok: false, message: 'Partage indisponible sur cet appareil.' };
}
