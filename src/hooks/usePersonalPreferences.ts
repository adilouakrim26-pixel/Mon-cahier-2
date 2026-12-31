import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CourseModule, Lesson } from '../types';

export interface PersonalPreferencesState {
  moduleOrder: string[];
  lessonOrderByModule: Record<string, string[]>;
  favoriteModuleIds: string[];
  favoriteLessonIds: string[];
  reorderHintSeen: boolean;
}

const EMPTY_PREFS: PersonalPreferencesState = {
  moduleOrder: [],
  lessonOrderByModule: {},
  favoriteModuleIds: [],
  favoriteLessonIds: [],
  reorderHintSeen: false,
};

function storageKey(uid: string): string {
  return `mc_personal_prefs_v1_${uid}`;
}

function readPrefs(uid: string): PersonalPreferencesState {
  if (!uid || typeof localStorage === 'undefined') return EMPTY_PREFS;
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return EMPTY_PREFS;
    const parsed = JSON.parse(raw) as Partial<PersonalPreferencesState>;
    return {
      moduleOrder: Array.isArray(parsed.moduleOrder) ? parsed.moduleOrder : [],
      lessonOrderByModule:
        parsed.lessonOrderByModule && typeof parsed.lessonOrderByModule === 'object'
          ? parsed.lessonOrderByModule
          : {},
      favoriteModuleIds: Array.isArray(parsed.favoriteModuleIds) ? parsed.favoriteModuleIds : [],
      favoriteLessonIds: Array.isArray(parsed.favoriteLessonIds) ? parsed.favoriteLessonIds : [],
      reorderHintSeen: Boolean(parsed.reorderHintSeen),
    };
  } catch {
    return EMPTY_PREFS;
  }
}

function writePrefs(uid: string, prefs: PersonalPreferencesState): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey(uid), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues safely
  }
}

export function reorderIds(ids: string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex < 0 ||
    toIndex >= ids.length ||
    fromIndex === toIndex
  ) {
    return ids;
  }
  const next = ids.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Stores strictly personal per-student ordering, favorites, and one-time gesture hint state
 * on this user's profile key — never altering canonical Firestore order or other students.
 */
export function usePersonalPreferences(uid: string) {
  const [prefs, setPrefs] = useState<PersonalPreferencesState>(() => readPrefs(uid));

  useEffect(() => {
    setPrefs(readPrefs(uid));
  }, [uid]);

  const updateAndSave = useCallback(
    (updater: (prev: PersonalPreferencesState) => PersonalPreferencesState) => {
      setPrefs((prev) => {
        const next = updater(prev);
        writePrefs(uid, next);
        return next;
      });
    },
    [uid]
  );

  const favoriteModuleSet = useMemo(
    () => new Set(prefs.favoriteModuleIds),
    [prefs.favoriteModuleIds]
  );
  const favoriteLessonSet = useMemo(
    () => new Set(prefs.favoriteLessonIds),
    [prefs.favoriteLessonIds]
  );

  const applyModuleOrder = useCallback(
    (modules: CourseModule[]): CourseModule[] => {
      if (prefs.moduleOrder.length === 0) return modules;
      const rank = new Map(prefs.moduleOrder.map((id, idx) => [id, idx]));
      return modules.slice().sort((a, b) => {
        const ra = rank.get(a.id);
        const rb = rank.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'fr');
      });
    },
    [prefs.moduleOrder]
  );

  const applyLessonOrder = useCallback(
    (moduleId: string, lessons: Lesson[]): Lesson[] => {
      const saved = moduleId ? prefs.lessonOrderByModule[moduleId] : undefined;
      if (!saved || saved.length === 0) return lessons;
      const rank = new Map(saved.map((id, idx) => [id, idx]));
      return lessons.slice().sort((a, b) => {
        const ra = rank.get(a.id);
        const rb = rank.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return a.title.localeCompare(b.title, 'fr');
      });
    },
    [prefs.lessonOrderByModule]
  );

  const commitModuleOrder = useCallback(
    (orderedIds: string[], markHintSeen = false) => {
      updateAndSave((prev) => ({
        ...prev,
        moduleOrder: orderedIds,
        reorderHintSeen: markHintSeen ? true : prev.reorderHintSeen,
      }));
    },
    [updateAndSave]
  );

  const moveModuleByStep = useCallback(
    (currentOrderedModules: CourseModule[], moduleId: string, action: 'top' | 'up' | 'down') => {
      const ids = currentOrderedModules.map((m) => m.id);
      const fromIdx = ids.indexOf(moduleId);
      if (fromIdx === -1) return;
      const toIdx =
        action === 'top'
          ? 0
          : action === 'up'
          ? Math.max(0, fromIdx - 1)
          : Math.min(ids.length - 1, fromIdx + 1);
      commitModuleOrder(reorderIds(ids, fromIdx, toIdx));
    },
    [commitModuleOrder]
  );

  const commitLessonOrder = useCallback(
    (moduleId: string, orderedIds: string[], markHintSeen = false) => {
      if (!moduleId || moduleId === 'all') return;
      updateAndSave((prev) => ({
        ...prev,
        lessonOrderByModule: {
          ...prev.lessonOrderByModule,
          [moduleId]: orderedIds,
        },
        reorderHintSeen: markHintSeen ? true : prev.reorderHintSeen,
      }));
    },
    [updateAndSave]
  );

  const moveLessonByStep = useCallback(
    (
      moduleId: string,
      currentOrderedLessons: Lesson[],
      lessonId: string,
      action: 'top' | 'up' | 'down'
    ) => {
      if (!moduleId || moduleId === 'all') return;
      const ids = currentOrderedLessons.map((l) => l.id);
      const fromIdx = ids.indexOf(lessonId);
      if (fromIdx === -1) return;
      const toIdx =
        action === 'top'
          ? 0
          : action === 'up'
          ? Math.max(0, fromIdx - 1)
          : Math.min(ids.length - 1, fromIdx + 1);
      commitLessonOrder(moduleId, reorderIds(ids, fromIdx, toIdx));
    },
    [commitLessonOrder]
  );

  const resetModuleOrder = useCallback(() => {
    updateAndSave((prev) => ({ ...prev, moduleOrder: [] }));
  }, [updateAndSave]);

  const resetLessonsOrderForModule = useCallback(
    (moduleId: string) => {
      if (!moduleId || moduleId === 'all') return;
      updateAndSave((prev) => {
        const nextMap = { ...prev.lessonOrderByModule };
        delete nextMap[moduleId];
        return { ...prev, lessonOrderByModule: nextMap };
      });
    },
    [updateAndSave]
  );

  const toggleFavoriteModule = useCallback(
    (moduleId: string) => {
      updateAndSave((prev) => {
        const exists = prev.favoriteModuleIds.includes(moduleId);
        return {
          ...prev,
          favoriteModuleIds: exists
            ? prev.favoriteModuleIds.filter((id) => id !== moduleId)
            : [...prev.favoriteModuleIds, moduleId],
        };
      });
    },
    [updateAndSave]
  );

  const toggleFavoriteLesson = useCallback(
    (lessonId: string) => {
      updateAndSave((prev) => {
        const exists = prev.favoriteLessonIds.includes(lessonId);
        return {
          ...prev,
          favoriteLessonIds: exists
            ? prev.favoriteLessonIds.filter((id) => id !== lessonId)
            : [...prev.favoriteLessonIds, lessonId],
        };
      });
    },
    [updateAndSave]
  );

  const dismissReorderHint = useCallback(() => {
    updateAndSave((prev) => (prev.reorderHintSeen ? prev : { ...prev, reorderHintSeen: true }));
  }, [updateAndSave]);

  return {
    prefs,
    favoriteModuleSet,
    favoriteLessonSet,
    hasCustomModuleOrder: prefs.moduleOrder.length > 0,
    hasCustomLessonOrderForModule: (moduleId: string) =>
      Boolean(moduleId && prefs.lessonOrderByModule[moduleId]?.length),
    applyModuleOrder,
    applyLessonOrder,
    commitModuleOrder,
    moveModuleByStep,
    commitLessonOrder,
    moveLessonByStep,
    resetModuleOrder,
    resetLessonsOrderForModule,
    toggleFavoriteModule,
    toggleFavoriteLesson,
    dismissReorderHint,
  };
}
