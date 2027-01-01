import React, { useEffect, useRef, useState } from 'react';
import type { CourseModule, Lesson, Question, QuizDef } from '../types';
import type { RecentItem } from '../lib/studentState';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { PolycopA4Builder } from './PolycopA4Builder';

interface PolycopsViewProps {
  uid?: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions?: Question[];
  quizzes?: QuizDef[];
  recentItems?: RecentItem[];
  onSelectSearchTarget?: (target: SearchTarget) => void;
  completedLessonIds: Set<string>;
}

/**
 * Polycop tab: strictly dedicated to assembling & printing/downloading A4 booklets (NEVER inline reading).
 * Opens directly into the module checklist with ALL modules pre-selected by default.
 */
export const PolycopsView: React.FC<PolycopsViewProps> = ({
  uid = 'anon',
  modules,
  lessons,
  questions = [],
  quizzes = [],
  recentItems = [],
  onSelectSearchTarget,
  completedLessonIds,
}) => {
  const [selectedLessonIds, setSelectedLessonIds] = useState<Set<string>>(
    () => new Set(lessons.map((l) => l.id))
  );
  const userTouchedRef = useRef(false);

  // Pre-select all lessons on initial hydration until user manually customizes
  useEffect(() => {
    if (!userTouchedRef.current && lessons.length > 0) {
      setSelectedLessonIds(new Set(lessons.map((l) => l.id)));
    }
  }, [lessons]);

  const handleChangeSelected: React.Dispatch<React.SetStateAction<Set<string>>> = (updater) => {
    userTouchedRef.current = true;
    setSelectedLessonIds(updater);
  };

  return (
    <div data-section="polycop" className="space-y-5 mc-animate-in">
      <header className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="min-w-0 flex-1">
          <h1 className="font-editorial text-[29px] sm:text-[34px] font-bold leading-[1.08] text-[var(--ink)]">
            Polycop
          </h1>
          <p className="mt-1 text-xs font-medium text-[var(--muted)] tabular-nums">
            {modules.length} modules · {lessons.length} cours prêts à imprimer
          </p>
        </div>

        {onSelectSearchTarget && (
          <GlobalSearchBar
            uid={uid}
            modules={modules}
            lessons={lessons}
            questions={questions}
            quizzes={quizzes}
            recentItems={recentItems}
            onSelectTarget={onSelectSearchTarget}
          />
        )}
      </header>

      <PolycopA4Builder
        uid={uid}
        modules={modules}
        lessons={lessons}
        completedLessonIds={completedLessonIds}
        selectedLessonIds={selectedLessonIds}
        onChangeSelectedLessonIds={handleChangeSelected}
      />
    </div>
  );
};
