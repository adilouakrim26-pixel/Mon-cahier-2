import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FilePlus2,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question, QuizDef } from '../types';
import type { RecentItem } from '../lib/studentState';
import { lessonMatchesModule } from '../lib/firestoreData';
import { loadLessonPdfBytes } from '../lib/pdfChunks';
import { buildPrintablePolycopPdf } from '../lib/polycopPdfBuilder';
import { sanitizeExternalUrl } from '../lib/sanitize';
import { useBackHandler } from '../hooks/useBackHandler';
import { GlobalSearchBar, type SearchTarget } from './GlobalSearchBar';
import { PolycopA4Builder } from './PolycopA4Builder';
import { ActionPopoverMenu, type PopoverMenuItem } from './ActionPopoverMenu';
import { ModuleArtwork } from './ModuleArtwork';
import { TriSpinLoader } from './MicroMotions';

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
 * Polycop tab: strictly dedicated to printing & downloading lessons (NOT reading).
 * - Default list view: NO selection circles; each lesson has explicit named actions (Télécharger PDF / Imprimer).
 * - Builder view ("Créer un Polycop A4"): multi-select with square checkboxes + sticky back header preserving selection.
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
  const [mode, setMode] = useState<'list' | 'builder'>('list');
  // Lifted state so returning from "Créer un Polycop A4" preserves all selections
  const [selectedLessonIds, setSelectedLessonIds] = useState<Set<string>>(new Set());

  // List filters
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  useBackHandler(mode === 'builder', 'polycop_builder_mode', () => {
    setMode('list');
  });

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesQuery = (l: Lesson) => {
      if (!q) return true;
      return [l.title, l.moduleTitle, l.fileName, ...l.keywords]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    };

    const assigned = new Set<string>();
    const sections: { module: CourseModule; lessons: Lesson[] }[] = [];

    for (const mod of modules) {
      if (moduleFilter !== 'all' && mod.id !== moduleFilter) continue;
      const list = lessons.filter(
        (l) => (l.moduleId === mod.id || lessonMatchesModule(l, mod)) && matchesQuery(l)
      );
      list.forEach((l) => assigned.add(l.id));
      if (list.length > 0) sections.push({ module: mod, lessons: list });
    }

    if (moduleFilter === 'all') {
      const others = lessons.filter((l) => !assigned.has(l.id) && matchesQuery(l));
      if (others.length > 0) {
        sections.push({
          module: {
            id: '__other__',
            code: 'AUTRES',
            title: 'Autres cours',
            shortTitle: 'Autres cours',
            subtitle: 'Cours hors module',
            sortOrder: 999,
            keywords: [],
          },
          lessons: others,
        });
      }
    }

    return sections;
  }, [modules, lessons, moduleFilter, search]);

  const totalMatches = useMemo(
    () => filteredSections.reduce((sum, s) => sum + s.lessons.length, 0),
    [filteredSections]
  );

  const filterActive = moduleFilter !== 'all' || Boolean(search.trim());

  const resetFilters = () => {
    setModuleFilter('all');
    setSearch('');
  };

  const resolveSingleLessonPdfBlob = async (
    lesson: Lesson
  ): Promise<{ blob: Blob; fileName: string } | null> => {
    const safeBase = lesson.title.replace(/[^\w.\-\u00C0-\u024F\s]/g, '_').trim() || 'cours';
    const hasEmbeddedPdf = Boolean(
      (lesson.chunkCount && lesson.chunkCount > 0) ||
        lesson.contentType === 'pdf' ||
        lesson.driveUrl
    );
    if (hasEmbeddedPdf) {
      const res = await loadLessonPdfBytes(lesson);
      if (res.bytes && res.bytes.byteLength > 100) {
        const copy = new Uint8Array(res.bytes.byteLength);
        copy.set(res.bytes);
        return {
          blob: new Blob([copy.buffer], { type: 'application/pdf' }),
          fileName: lesson.fileName?.toLowerCase().endsWith('.pdf')
            ? lesson.fileName
            : `${safeBase}.pdf`,
        };
      }
    }
    if (lesson.summaryText && lesson.summaryText.trim().length > 0) {
      const built = await buildPrintablePolycopPdf({
        selectedLessons: [lesson],
        modules,
      });
      if (built.includedLessons > 0) {
        return { blob: built.blob, fileName: built.fileName };
      }
    }
    return null;
  };

  const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const triggerBlobPrint = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        triggerBlobDownload(blob, fileName);
      } finally {
        window.setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 2500);
      }
    };
  };

  const handleSingleLessonAction = async (lesson: Lesson, kind: 'download' | 'print') => {
    if (busyLessonId) return;
    setBusyLessonId(lesson.id);
    setActionNotice(null);
    try {
      const resolved = await resolveSingleLessonPdfBlob(lesson);
      if (!resolved) {
        setActionNotice({
          kind: 'error',
          text: `Impossible de ${kind === 'print' ? 'imprimer' : 'télécharger'} « ${lesson.title} » (PDF non stocké localement).`,
        });
        return;
      }
      if (kind === 'print') {
        triggerBlobPrint(resolved.blob, resolved.fileName);
        setActionNotice({
          kind: 'info',
          text: `Fenêtre d’impression préparée pour « ${lesson.title} ».`,
        });
      } else {
        triggerBlobDownload(resolved.blob, resolved.fileName);
        setActionNotice({
          kind: 'info',
          text: `Téléchargement lancé : ${resolved.fileName}.`,
        });
      }
    } catch {
      setActionNotice({
        kind: 'error',
        text: `Échec lors de la préparation du PDF pour « ${lesson.title} ».`,
      });
    } finally {
      setBusyLessonId(null);
    }
  };

  const buildLessonMenuItems = (lesson: Lesson): PopoverMenuItem[] => {
    const safeDrive = sanitizeExternalUrl(lesson.driveUrl);
    const hasEmbedded = Boolean(
      (lesson.chunkCount && lesson.chunkCount > 0) || lesson.contentType === 'pdf'
    );
    const hasSummary = Boolean(lesson.summaryText && lesson.summaryText.trim().length > 0);
    const canGenerate = hasEmbedded || hasSummary || Boolean(safeDrive);

    const items: PopoverMenuItem[] = [
      {
        id: 'download',
        label: 'Télécharger PDF',
        icon: Download,
        disabled: !canGenerate,
        onSelect: () => void handleSingleLessonAction(lesson, 'download'),
      },
      {
        id: 'print',
        label: 'Imprimer',
        icon: Printer,
        disabled: !canGenerate,
        onSelect: () => void handleSingleLessonAction(lesson, 'print'),
      },
    ];

    if (safeDrive && !hasEmbedded) {
      items.push({
        id: 'external',
        label: 'Ouvrir le lien externe',
        icon: ExternalLink,
        dividerBefore: true,
        onSelect: () => {
          const a = document.createElement('a');
          a.href = safeDrive;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.click();
        },
      });
    }

    return items;
  };

  if (mode === 'builder') {
    return (
      <div className="mc-animate-in">
        <PolycopA4Builder
          uid={uid}
          modules={modules}
          lessons={lessons}
          completedLessonIds={completedLessonIds}
          selectedLessonIds={selectedLessonIds}
          onChangeSelectedLessonIds={setSelectedLessonIds}
          onBack={() => setMode('list')}
        />
      </div>
    );
  }

  return (
    <div data-section="polycop" className="space-y-5 mc-animate-in">
      {/* Header + Single Primary CTA into multi-select Polycop A4 Builder */}
      <header className="flex flex-col gap-4 pt-1 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-editorial text-[30px] sm:text-[36px] font-bold leading-tight text-[var(--ink)]">
            Polycop
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
            À imprimer ou à télécharger. Pour lire un cours, allez dans{' '}
            <strong className="font-semibold text-[var(--cours)]">Cours</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMode('builder')}
          className="mc-btn-primary shrink-0 whitespace-nowrap"
        >
          <FilePlus2 className="h-4.5 w-4.5 shrink-0" strokeWidth={1.8} />
          <span>
            {selectedLessonIds.size > 0
              ? `Créer un Polycop A4 (${selectedLessonIds.size})`
              : 'Créer un Polycop A4'}
          </span>
        </button>
      </header>

      {/* Polycop signature: single clean dashed receipt divider */}
      <div className="mc-dashed-receipt" aria-hidden="true" />

      {/* Unified Search */}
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

      {/* Quiet Filters Toolbar */}
      <section className="mc-card grid grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-5">
          <label
            htmlFor="polycop-module-filter"
            className="mb-1 block text-[11px] font-medium text-[var(--subtle)]"
          >
            Module
          </label>
          <select
            id="polycop-module-filter"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="min-h-[42px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--polycop)]"
          >
            <option value="all">Tous les modules ({lessons.length})</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.title}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-7">
          <label
            htmlFor="polycop-search-input"
            className="mb-1 block text-[11px] font-medium text-[var(--subtle)]"
          >
            Recherche
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[var(--subtle)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <input
              id="polycop-search-input"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un cours…"
              className="min-h-[42px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] pe-9 ps-9 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--polycop)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Effacer la recherche"
                className="absolute top-1/2 end-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--subtle)] hover:text-[var(--ink)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 sm:col-span-12">
          <span className="font-mono-num text-xs font-medium text-[var(--muted)] tabular-nums">
            {totalMatches} cours trouvé{totalMatches > 1 ? 's' : ''}
          </span>
          {filterActive && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold text-[var(--polycop)] hover:bg-[var(--polycop-soft)]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Réinitialiser les filtres</span>
            </button>
          )}
        </div>
      </section>

      {actionNotice && (
        <div
          role={actionNotice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-[14px] border px-4 py-3 text-xs font-medium ${
            actionNotice.kind === 'error'
              ? 'border-[var(--mistake)]/40 bg-[var(--mistake-soft)] text-[var(--mistake)]'
              : 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
          }`}
        >
          {actionNotice.text}
        </div>
      )}

      {/* Single-Lesson Print/Download List (ZERO selection circles) */}
      {filteredSections.length === 0 ? (
        <div className="mc-card p-8 text-center">
          <p className="text-sm font-semibold text-[var(--ink)]">
            {lessons.length === 0
              ? 'Aucun cours disponible pour le moment.'
              : 'Aucun cours ne correspond à vos filtres.'}
          </p>
          {filterActive && (
            <button
              type="button"
              onClick={resetFilters}
              className="mc-btn-secondary mt-3"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Réinitialiser les filtres</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSections.map(({ module: mod, lessons: modLessons }) => (
            <section
              key={mod.id}
              className="overflow-hidden rounded-[18px] border border-[var(--outline)] bg-[var(--surface)]"
            >
              {/* Distinct Non-Selectable Module Header Divider */}
              <div className="flex items-center gap-3 border-b border-[var(--outline)] bg-[var(--surface-warm)] px-4 py-3 select-none">
                <ModuleArtwork
                  artworkKey={mod.artworkKey}
                  code={mod.code}
                  title={mod.title}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-snug text-[var(--ink)] break-words">
                    {mod.code ? `${mod.code} — ` : ''}
                    {mod.title}
                  </p>
                  <p className="text-[11px] font-medium text-[var(--subtle)] tabular-nums">
                    {modLessons.length} cours
                  </p>
                </div>
              </div>

              {/* Lesson Rows with Explicit Named Print/Download Actions */}
              <div className="divide-y divide-[var(--outline)]">
                {modLessons.map((lesson) => {
                  const hasPdf = Boolean(
                    (lesson.chunkCount && lesson.chunkCount > 0) ||
                      lesson.contentType === 'pdf'
                  );
                  const hasSummary = Boolean(lesson.summaryText && lesson.summaryText.trim().length > 0);
                  const safeDrive = sanitizeExternalUrl(lesson.driveUrl);
                  const driveOnly = Boolean(safeDrive && !hasPdf && !hasSummary);
                  const isBusy = busyLessonId === lesson.id;
                  const isDone = completedLessonIds.has(lesson.id);

                  return (
                    <div
                      key={lesson.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--surface-warm)]/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium leading-snug text-[var(--ink)] break-words">
                          {lesson.title}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--subtle)]">
                          <span className="font-semibold text-[var(--polycop)]">
                            {hasPdf ? 'PDF' : hasSummary ? 'Résumé' : 'Lien externe'}
                          </span>
                          {lesson.pageCount ? (
                            <span className="tabular-nums font-mono-num">· {lesson.pageCount} p.</span>
                          ) : null}
                          {driveOnly && (
                            <span className="text-[var(--warning)]">
                              · Non fusionnable (Drive externe)
                            </span>
                          )}
                          {isDone && (
                            <span className="font-medium text-[var(--success)]">· Lu</span>
                          )}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isBusy ? (
                          <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[12px] bg-[var(--polycop-soft)] px-3 text-xs font-semibold text-[var(--polycop)]">
                            <TriSpinLoader size={14} />
                            <span>Préparation…</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSingleLessonAction(lesson, 'download')}
                              className="hidden min-h-[38px] items-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--polycop)] active:scale-[0.98] sm:inline-flex"
                            >
                              <Download className="h-3.5 w-3.5 text-[var(--polycop)]" strokeWidth={1.8} />
                              <span>Télécharger PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSingleLessonAction(lesson, 'print')}
                              className="hidden min-h-[38px] items-center gap-1.5 rounded-[12px] bg-[var(--polycop-soft)] px-3 text-xs font-semibold text-[var(--polycop)] transition hover:opacity-88 active:scale-[0.98] md:inline-flex"
                            >
                              <Printer className="h-3.5 w-3.5" strokeWidth={1.8} />
                              <span>Imprimer</span>
                            </button>
                            <ActionPopoverMenu
                              menuId={`polycop_lesson_${lesson.id}`}
                              ariaLabel={`Actions pour ${lesson.title}`}
                              triggerLabel="Actions"
                              buttonClassName="h-9 border border-[var(--outline)] bg-[var(--bg)] md:hidden"
                              items={buildLessonMenuItems(lesson)}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
