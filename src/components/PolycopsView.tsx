import React from 'react';
import type { CourseModule, Lesson } from '../types';
import { PolycopA4Builder } from './PolycopA4Builder';

interface PolycopsViewProps {
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
}

/**
 * Polycop tab: strictly dedicated to creating printable/downloadable A4 Polycop PDFs.
 * Reading lessons lives exclusively in the Cours tab.
 */
export const PolycopsView: React.FC<PolycopsViewProps> = ({
  modules,
  lessons,
  completedLessonIds,
}) => {
  return (
    <div className="space-y-4 mc-animate-in">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-sm font-medium text-[var(--muted)]">
          À imprimer ou à télécharger. Pour lire un cours, allez dans{' '}
          <strong className="font-bold text-[var(--primary)]">Cours</strong>.
        </p>
      </div>

      <PolycopA4Builder
        modules={modules}
        lessons={lessons}
        completedLessonIds={completedLessonIds}
      />
    </div>
  );
};
