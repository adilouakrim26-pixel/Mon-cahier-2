import type { Lesson } from '../types';
import { sanitizeExternalUrl } from './sanitize';

export interface OfflineAvailabilityStats {
  availableCount: number;
  totalCount: number;
  remainingCount: number;
  allAvailable: boolean;
}

export function lessonHasPdfSource(lesson: Pick<Lesson, 'driveUrl' | 'chunkCount' | 'contentType'>): boolean {
  return Boolean(
    sanitizeExternalUrl(lesson.driveUrl) ||
      (lesson.chunkCount && lesson.chunkCount > 0) ||
      lesson.contentType === 'pdf'
  );
}

/**
 * Single source of truth for offline lesson availability across the entire app
 * (offline status bar, Profil / Settings metrics, and lesson cards).
 */
export function isLessonOfflineReady(lesson: Lesson, cachedPdfIds: Set<string>): boolean {
  if (lessonHasPdfSource(lesson)) {
    return cachedPdfIds.has(lesson.id);
  }
  return Boolean(lesson.summaryText && lesson.summaryText.trim().length > 0);
}

export function computeOfflineStats(
  lessons: Lesson[],
  cachedPdfIds: Set<string>
): OfflineAvailabilityStats {
  const totalCount = lessons.length;
  if (totalCount === 0) {
    return {
      availableCount: 0,
      totalCount: 0,
      remainingCount: 0,
      allAvailable: false,
    };
  }
  let availableCount = 0;
  for (const lesson of lessons) {
    if (isLessonOfflineReady(lesson, cachedPdfIds)) {
      availableCount += 1;
    }
  }
  const remainingCount = Math.max(0, totalCount - availableCount);
  return {
    availableCount,
    totalCount,
    remainingCount,
    allAvailable: remainingCount === 0,
  };
}
