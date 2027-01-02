import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  MessageSquareQuote,
  Minus,
  Plus,
  Printer,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson } from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import {
  buildPrintablePolycopPdf,
  PolycopCancelledError,
  type PolycopBuildProgress,
  type PolycopBuildResult,
} from '../lib/polycopPdfBuilder';
import {
  buildSmartLessonDisplayMap,
  sortLessonsIntelligently,
} from '../lib/moduleMeta';
import {
  estimateLessonBytes,
  formatBytesCompact,
  readPolycopPrefs,
  savePolycopPrefs,
} from '../lib/studentState';
import { useBackHandler } from '../hooks/useBackHandler';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { PdfReader } from './PdfReader';
import { TriSpinLoader, VerifyCheckIcon } from './MicroMotions';

interface PolycopA4BuilderProps {
  uid?: string;
  creatorName?: string;
  trackLabel?: string;
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  selectedLessonIds: Set<string>;
  onChangeSelectedLessonIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  applyLessonOrder?: (moduleId: string, moduleLessons: Lesson[]) => Lesson[];
  hasCustomLessonOrderForModule?: (moduleId: string) => boolean;
}

interface ModuleGroup {
  module: CourseModule;
  lessons: Lesson[];
}

export const PolycopA4Builder: React.FC<PolycopA4BuilderProps> = ({
  uid = 'anon',
  creatorName = '',
  trackLabel = '',
  modules,
  lessons,
  completedLessonIds,
  selectedLessonIds,
  onChangeSelectedLessonIds,
  applyLessonOrder,
  hasCustomLessonOrderForModule,
}) => {
  const setSelectedLessonIds = onChangeSelectedLessonIds;

  // Group lessons in exact module & chapter order
  const moduleGroups: ModuleGroup[] = useMemo(() => {
    const groups: ModuleGroup[] = [];
    const assigned = new Set<string>();

    for (const mod of modules) {
      const rawLessons = lessons.filter(
        (l) => !assigned.has(l.id) && (l.moduleId === mod.id || lessonMatchesModule(l, mod))
      );
      rawLessons.forEach((l) => assigned.add(l.id));
      const ordered =
        applyLessonOrder && hasCustomLessonOrderForModule?.(mod.id)
          ? applyLessonOrder(mod.id, rawLessons)
          : sortLessonsIntelligently(rawLessons, mod);
      groups.push({ module: mod, lessons: ordered });
    }

    const unassigned = lessons.filter((l) => !assigned.has(l.id));
    if (unassigned.length > 0) {
      groups.push({
        module: {
          id: '__other__',
          code: 'AUTRES',
          title: 'Autres cours',
          shortTitle: 'Autres cours',
          subtitle: 'Cours hors module',
          sortOrder: 999,
          keywords: [],
        },
        lessons: sortLessonsIntelligently(unassigned),
      });
    }

    return groups;
  }, [modules, lessons, applyLessonOrder, hasCustomLessonOrderForModule]);

  const initialPrefs = useMemo(() => readPolycopPrefs(uid), [uid]);

  const [expandedModuleIds, setExpandedModuleIds] = useState<Set<string>>(new Set());
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<PolycopBuildProgress | null>(null);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [builtResult, setBuiltResult] = useState<PolycopBuildResult | null>(null);
  const [justBuilt, setJustBuilt] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [coverTitle, setCoverTitle] = useState<string>('');
  const [includeQuotePage, setIncludeQuotePage] = useState<boolean>(initialPrefs.includeQuotePage);
  const [quoteText, setQuoteText] = useState<string>(initialPrefs.quoteText);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const prefs = readPolycopPrefs(uid);
    setIncludeQuotePage(prefs.includeQuotePage);
    setQuoteText(prefs.quoteText);
  }, [uid]);

  useBackHandler(previewOpen, 'polycop_pdf_preview', () => {
    setPreviewOpen(false);
  });

  useEffect(() => {
    const valid = new Set(lessons.map((l) => l.id));
    setSelectedLessonIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [lessons, setSelectedLessonIds]);

  const persistQuotePrefs = (nextInclude: boolean, nextText: string) => {
    savePolycopPrefs(uid, {
      ecoBw: false,
      includeQuotePage: nextInclude,
      quoteText: nextText,
    });
  };

  const toggleExpandModule = (moduleId: string) => {
    setExpandedModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const toggleModuleAll = (group: ModuleGroup) => {
    if (group.lessons.length === 0) return;
    setSelectedLessonIds((prev) => {
      const next = new Set(prev);
      const allSelected = group.lessons.every((l) => next.has(l.id));
      if (allSelected) {
        group.lessons.forEach((l) => next.delete(l.id));
      } else {
        group.lessons.forEach((l) => next.add(l.id));
      }
      return next;
    });
  };

  const toggleLesson = (lessonId: string) => {
    setSelectedLessonIds((prev) => {
      const next = new Set(prev);
      if (next.has(lessonId)) next.delete(lessonId);
      else next.add(lessonId);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedLessonIds(new Set(lessons.map((l) => l.id)));
  };

  const handleClearAll = () => {
    setSelectedLessonIds(new Set());
  };

  const selectedLessonsList = useMemo(
    () => lessons.filter((l) => selectedLessonIds.has(l.id)),
    [lessons, selectedLessonIds]
  );

  const selectedModulesCount = useMemo(
    () =>
      moduleGroups.filter(
        (g) => g.lessons.length > 0 && g.lessons.some((l) => selectedLessonIds.has(l.id))
      ).length,
    [moduleGroups, selectedLessonIds]
  );

  const estimatedPages = useMemo(() => {
    const mergeable = selectedLessonsList.filter(
      (l) =>
        Boolean((l.chunkCount && l.chunkCount > 0) || l.contentType === 'pdf') ||
        Boolean(l.summaryText && l.summaryText.trim().length > 0)
    );
    if (mergeable.length === 0) return null;
    if (!mergeable.every((l) => typeof l.pageCount === 'number' && l.pageCount > 0)) {
      return null;
    }
    const contentPages = mergeable.reduce((sum, l) => sum + (l.pageCount || 0), 0);
    return contentPages + 2 + (includeQuotePage ? 1 : 0) + selectedModulesCount;
  }, [selectedLessonsList, selectedModulesCount, includeQuotePage]);

  const estimatedBytes = useMemo(
    () => selectedLessonsList.reduce((sum, l) => sum + estimateLessonBytes(l), 0),
    [selectedLessonsList]
  );

  const unmergeableSelected = useMemo(
    () =>
      selectedLessonsList.filter((l) => {
        const hasPdf = Boolean((l.chunkCount && l.chunkCount > 0) || l.contentType === 'pdf');
        const hasSummary = Boolean(l.summaryText && l.summaryText.trim().length > 0);
        return !hasPdf && !hasSummary;
      }),
    [selectedLessonsList]
  );

  const handleGenerate = async () => {
    if (selectedLessonsList.length === 0 || building) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBuilding(true);
    setConfirmCancelOpen(false);
    setBuildError(null);
    setCancelledNotice(false);
    setProgress({ stage: 'loading', done: 0, total: selectedLessonsList.length });

    try {
      const res = await buildPrintablePolycopPdf({
        selectedLessons: selectedLessonsList,
        modules,
        coverTitle: coverTitle.trim() || undefined,
        includeQuotePage,
        quoteText: quoteText.trim() || undefined,
        creatorName: creatorName.trim() || undefined,
        trackLabel: trackLabel.trim() || undefined,
        applyLessonOrder,
        hasCustomLessonOrderForModule,
        onProgress: setProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      if (res.includedLessons === 0) {
        setBuildError(
          'Aucun des cours sélectionnés ne contient de PDF intégré ou de résumé imprimable.'
        );
        setBuiltResult(null);
      } else {
        setBuiltResult(res);
        setJustBuilt(true);
        // Open generated Polycop PDF immediately so the student sees the result in 0 extra taps
        setPreviewOpen(true);
        window.setTimeout(() => setJustBuilt(false), 1400);
      }
    } catch (err) {
      if (err instanceof PolycopCancelledError || controller.signal.aborted) {
        setCancelledNotice(true);
        window.setTimeout(() => setCancelledNotice(false), 3200);
      } else {
        setBuildError(
          err instanceof Error ? err.message : 'Erreur lors de la création du Polycopié.'
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setBuilding(false);
      setConfirmCancelOpen(false);
      setProgress(null);
    }
  };

  const handleConfirmStopGeneration = () => {
    setConfirmCancelOpen(false);
    abortControllerRef.current?.abort();
  };

  const handleDownload = (res: PolycopBuildResult) => {
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handlePrint = (res: PolycopBuildResult) => {
    if (printing) return;
    setPrinting(true);
    const url = URL.createObjectURL(res.blob);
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

    const cleanup = () => {
      setPrinting(false);
      window.setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(url);
      }, 2000);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        handleDownload(res);
      } finally {
        window.setTimeout(cleanup, 1200);
      }
    };

    window.setTimeout(() => {
      if (printing) setPrinting(false);
    }, 5000);
  };

  const handleShare = async (res: PolycopBuildResult) => {
    const file = new File([res.blob], res.fileName, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: 'Fermli — Polycopié A4',
          text: `Polycopié en couleurs (${res.totalPages} pages · ${res.includedLessons} cours)`,
          files: [file],
        });
        return;
      } catch {
        // User cancelled or share unavailable; fallback to download
      }
    }
    handleDownload(res);
  };

  const stageIndex = !progress
    ? 0
    : progress.stage === 'loading'
    ? 0
    : progress.stage === 'toc'
    ? 1
    : progress.stage === 'cover'
    ? 2
    : 3;

  const progressPercent = useMemo(() => {
    if (!progress) return 0;
    const total = Math.max(1, progress.total);
    if (progress.stage === 'loading') {
      return Math.min(72, Math.max(8, Math.round((progress.done / total) * 72)));
    }
    if (progress.stage === 'toc') return 82;
    if (progress.stage === 'cover') return 92;
    return 98;
  }, [progress]);

  const generationStages = useMemo(
    () => [
      {
        id: 'loading',
        label:
          progress?.stage === 'loading'
            ? `Assemblage des cours (${progress.done}/${progress.total})`
            : 'Assemblage des cours sélectionnés',
      },
      { id: 'toc', label: 'Numérotation & Sommaire' },
      { id: 'cover', label: 'Couverture Fermli, cadre doré & intercalaires' },
      { id: 'finalizing', label: 'Finalisation du document A4 en couleurs' },
    ],
    [progress?.stage, progress?.done, progress?.total]
  );

  return (
    <div data-section="polycop" className="space-y-4 pb-28 sm:pb-12">
      {/* Liquid Glass Module Checklist — Modules pre-selected with expand/collapse chevrons */}
      <section className="rounded-[24px] border border-white/55 bg-[var(--surface)]/78 p-4 shadow-[0_12px_34px_-18px_rgba(11,31,20,0.18)] backdrop-blur-xl sm:p-5 dark:border-white/10 dark:bg-[var(--surface)]/72">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--outline-soft)] pb-3">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              Modules du Polycopié
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Cochez les modules souhaités ou ouvrez la flèche pour trier les cours.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-bold">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={lessons.length === 0 || selectedLessonIds.size === lessons.length}
              className="min-h-[36px] text-[var(--primary)] hover:underline disabled:opacity-40"
            >
              Tout cocher
            </button>
            <span className="text-[var(--outline)]" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={handleClearAll}
              disabled={selectedLessonIds.size === 0}
              className="min-h-[36px] text-[var(--muted)] hover:underline disabled:opacity-40"
            >
              Tout décocher
            </button>
          </div>
        </div>

        {moduleGroups.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--subtle)]">
            Aucun module disponible pour le moment.
          </div>
        ) : (
          <div className="mt-3.5 space-y-2.5">
            {moduleGroups.map((group) => {
              const totalInMod = group.lessons.length;
              const selectedInMod = group.lessons.filter((l) => selectedLessonIds.has(l.id)).length;
              const allChecked = totalInMod > 0 && selectedInMod === totalInMod;
              const partialChecked = selectedInMod > 0 && selectedInMod < totalInMod;
              const isExpanded = expandedModuleIds.has(group.module.id);
              const tone = getModuleTone(
                group.module.artworkKey,
                group.module.code,
                group.module.title
              );
              const smartMap = buildSmartLessonDisplayMap(group.lessons, group.module);

              return (
                <div
                  key={group.module.id}
                  style={{
                    borderColor: allChecked || partialChecked ? tone.border : undefined,
                    background:
                      allChecked || partialChecked
                        ? `linear-gradient(135deg, ${tone.soft} 0%, rgba(255,255,255,0.45) 100%)`
                        : undefined,
                  }}
                  className="overflow-hidden rounded-[18px] border border-[var(--outline-soft)] bg-[var(--surface)]/75 backdrop-blur-md transition-all dark:bg-[var(--surface)]/65"
                >
                  <div className="flex min-h-[60px] items-center gap-3 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleModuleAll(group)}
                      disabled={totalInMod === 0}
                      aria-label={`Sélectionner tous les cours du module ${group.module.title}`}
                      aria-pressed={allChecked}
                      style={
                        allChecked
                          ? { backgroundColor: tone.accent, borderColor: tone.accent }
                          : partialChecked
                          ? { borderColor: tone.accent, backgroundColor: tone.soft, color: tone.accent }
                          : undefined
                      }
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] border-2 transition active:scale-90 disabled:opacity-35 ${
                        allChecked
                          ? 'text-white shadow-sm'
                          : partialChecked
                          ? ''
                          : 'border-[var(--outline)] bg-[var(--bg)]/80 text-transparent hover:border-[var(--primary)]'
                      }`}
                    >
                      {allChecked ? (
                        <Check className="h-4 w-4 stroke-[3]" />
                      ) : partialChecked ? (
                        <Minus className="h-4 w-4 stroke-[3]" />
                      ) : (
                        <Check className="h-4 w-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpandModule(group.module.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2.5 text-start"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <ModuleArtwork
                          artworkKey={group.module.artworkKey}
                          code={group.module.code}
                          title={group.module.title}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-[14px] font-bold leading-snug text-[var(--ink)]">
                            {group.module.title}
                          </p>
                          <p className="mt-0.5 text-[11.5px] font-semibold text-[var(--muted)] tabular-nums">
                            {selectedInMod}/{totalInMod} cours
                          </p>
                        </div>
                      </div>

                      <span
                        aria-label={isExpanded ? 'Fermer la liste des cours' : 'Ouvrir la liste des cours'}
                        style={{ color: tone.accent, borderColor: tone.border }}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border bg-[var(--surface)]/80 backdrop-blur-sm transition"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" strokeWidth={2.2} />
                        ) : (
                          <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
                        )}
                      </span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-[var(--outline-soft)] bg-[var(--bg)]/45 px-3.5 py-2.5 backdrop-blur-sm">
                      {group.lessons.length === 0 ? (
                        <p className="py-2 ps-9 text-xs text-[var(--subtle)]">
                          Aucun cours publié dans ce module.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {group.lessons.map((lesson, idx) => {
                            const checked = selectedLessonIds.has(lesson.id);
                            const isDone = completedLessonIds.has(lesson.id);
                            const hasPdf = Boolean(
                              (lesson.chunkCount && lesson.chunkCount > 0) ||
                                lesson.contentType === 'pdf'
                            );
                            const cleanTitle = smartMap.get(lesson.id)?.displayTitle || lesson.title;

                            return (
                              <button
                                key={lesson.id}
                                type="button"
                                onClick={() => toggleLesson(lesson.id)}
                                style={
                                  checked
                                    ? { borderColor: tone.border }
                                    : undefined
                                }
                                className={`flex min-h-[46px] w-full items-center gap-3 rounded-[13px] border px-3 py-2 text-start transition ${
                                  checked
                                    ? 'bg-[var(--surface)]/90 shadow-xs'
                                    : 'border-transparent bg-[var(--surface)]/55 opacity-75 hover:border-[var(--outline)]'
                                }`}
                              >
                                <span
                                  style={
                                    checked
                                      ? { backgroundColor: tone.accent, borderColor: tone.accent }
                                      : undefined
                                  }
                                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 transition ${
                                    checked
                                      ? 'text-white'
                                      : 'border-[var(--outline)] bg-[var(--bg)] text-transparent'
                                  }`}
                                >
                                  <Check className="h-3 w-3 stroke-[3]" />
                                </span>

                                <span
                                  style={{ color: tone.accent }}
                                  className="w-5 shrink-0 font-condensed text-sm font-extrabold opacity-75 tabular-nums"
                                >
                                  {String(idx + 1).padStart(2, '0')}
                                </span>

                                <div className="min-w-0 flex-1">
                                  <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--ink)]">
                                    {cleanTitle}
                                  </p>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)] tabular-nums">
                                    {lesson.pageCount ? (
                                      <span className="font-bold text-[var(--ink)]">
                                        {lesson.pageCount} {lesson.pageCount > 1 ? 'pages' : 'page'}
                                      </span>
                                    ) : (
                                      <span>{hasPdf ? 'PDF' : 'Résumé'}</span>
                                    )}
                                    {isDone && (
                                      <span className="font-semibold text-[var(--success)]">
                                        · Terminé
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Page 2 Golden-Framed Citation Customizer + Optional Cover Title */}
      <section className="space-y-3">
        {includeQuotePage ? (
          <div className="relative rounded-[22px] border border-[#C99A4E]/55 bg-gradient-to-br from-[#FFFDF7]/92 via-[#F9F5E8]/85 to-[#F3ECDA]/80 p-4 shadow-[0_12px_30px_-16px_rgba(180,134,62,0.28)] backdrop-blur-xl dark:border-[#D4A853]/35 dark:from-[#1B2A22]/88 dark:via-[#16231C]/88 dark:to-[#131E18]/90">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#9A712C] dark:text-[#E6BC73]">
                <MessageSquareQuote className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span>Page 2 · Cadre doré personnel</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIncludeQuotePage(false);
                  persistQuotePrefs(false, quoteText);
                }}
                aria-label="Supprimer la page 2 du polycopié"
                title="Retirer cette page"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#C99A4E]/40 bg-white/70 text-[#8F6A2B] transition hover:bg-[#C99A4E]/15 active:scale-90 dark:bg-black/25 dark:text-[#E6BC73]"
              >
                <X className="h-4 w-4" strokeWidth={2.2} />
              </button>
            </div>

            <div className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-[#7A5922] dark:text-[#E6BC73]/85">
              <ArrowDownRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Écrivez ici votre phrase ou dédicace (ou retirez la page avec ×)</span>
            </div>

            <textarea
              rows={2}
              maxLength={180}
              value={quoteText}
              onChange={(e) => {
                const v = e.target.value;
                setQuoteText(v);
                persistQuotePrefs(true, v);
              }}
              placeholder="Ex. À chaque page révisée, un pas de plus vers la maîtrise…"
              className="mt-2 w-full resize-none rounded-[14px] border border-[#C99A4E]/45 bg-white/85 px-3.5 py-2.5 text-[13.5px] font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[#C99A4E] dark:bg-black/25"
            />
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-[18px] border border-dashed border-[#C99A4E]/45 bg-[var(--surface)]/65 px-4 py-2.5 backdrop-blur-md">
            <span className="text-xs font-medium text-[var(--muted)]">
              Page 2 (cadre doré) retirée
            </span>
            <button
              type="button"
              onClick={() => {
                setIncludeQuotePage(true);
                persistQuotePrefs(true, quoteText);
              }}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#C99A4E]/15 px-3 py-1.5 text-xs font-bold text-[#8F6A2B] transition hover:bg-[#C99A4E]/25 dark:text-[#E6BC73]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ajouter la page 2</span>
            </button>
          </div>
        )}

        {/* Cover Title + Main Create Polycop Glass Bar (short scroll right underneath modules) */}
        <div className="rounded-[24px] border border-white/60 bg-[var(--surface)]/82 p-4 shadow-[0_16px_38px_-18px_rgba(11,31,20,0.22)] backdrop-blur-xl sm:p-5 dark:border-white/10 dark:bg-[var(--surface)]/78">
          <div className="space-y-2">
            <label
              htmlFor="polycop-cover-title"
              className="block text-xs font-bold text-[var(--ink)]"
            >
              Titre gravé sur la couverture (optionnel)
            </label>
            <input
              id="polycop-cover-title"
              type="text"
              maxLength={54}
              value={coverTitle}
              onChange={(e) => setCoverTitle(e.target.value)}
              placeholder="Ex. Révision S1 — Sciences Infirmières"
              className="min-h-[44px] w-full rounded-[14px] border border-[var(--outline)] bg-[var(--bg)]/85 px-3.5 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--primary)]"
            />
          </div>

          {unmergeableSelected.length > 0 && (
            <p className="mt-3 rounded-[12px] bg-[var(--warning-soft)] px-3 py-2 text-[11.5px] font-medium text-[var(--warning)]">
              {unmergeableSelected.length} cours sans PDF intégré ni résumé seront ignorés.
            </p>
          )}

          {cancelledNotice && (
            <div className="mt-3 rounded-[12px] border border-[var(--outline)] bg-[var(--surface-variant)]/70 px-3 py-2 text-xs font-medium text-[var(--ink)]">
              Création arrêtée — votre sélection est conservée.
            </div>
          )}

          {buildError && (
            <div className="mt-3 rounded-[12px] border border-[var(--mistake)]/40 bg-[var(--mistake-soft)] px-3 py-2 text-xs font-medium text-[var(--mistake)]">
              {buildError}
            </div>
          )}

          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--outline-soft)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5 text-xs tabular-nums">
              <p className="font-semibold text-[var(--ink)]">
                <span className="font-bold text-[var(--primary)]">{selectedModulesCount} mod.</span>
                {' · '}
                <span className="font-bold text-[var(--primary)]">{selectedLessonsList.length} cours</span>
                {estimatedPages !== null ? (
                  <span className="text-[var(--muted)]"> · ≈ {estimatedPages} p.</span>
                ) : null}
                {estimatedBytes > 0 ? (
                  <span className="text-[var(--subtle)]"> · ~{formatBytesCompact(estimatedBytes)}</span>
                ) : null}
              </p>
              <p className="text-[11px] text-[var(--muted)]">
                Édition couleur · Couverture · {includeQuotePage ? 'Page 2 dorée · ' : ''}Sommaire · Intercalaires
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={selectedLessonsList.length === 0 || building}
              className="mc-btn-primary min-h-[48px] shrink-0 whitespace-nowrap px-6 text-sm"
            >
              <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span>Créer le Polycopié</span>
            </button>
          </div>
        </div>

        {/* Saved Result Card (if student closes preview and wants to reopen/download/share later) */}
        {builtResult && !previewOpen && (
          <div className="rounded-[22px] border border-[var(--success)]/45 bg-[var(--success-soft)]/55 p-4 text-[var(--ink)] backdrop-blur-md">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--success)] text-white">
                <VerifyCheckIcon size={20} done animate={justBuilt} className="!text-current" />
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--ink)]">Polycopié en couleurs prêt</p>
                <p className="text-xs font-medium text-[var(--muted)] tabular-nums">
                  A4 · {builtResult.includedLessons} cours ·{' '}
                  <span className="font-mono-num font-bold text-[var(--ink)]">
                    {builtResult.totalPages} pages
                  </span>
                </p>
              </div>
            </div>

            {builtResult.skipDetails.length > 0 && (
              <div className="mt-2.5 space-y-1 rounded-[12px] bg-[var(--warning-soft)] px-3 py-2 text-[11.5px] font-medium text-[var(--warning)]">
                <p className="font-bold">Cours non inclus ({builtResult.skipDetails.length}) :</p>
                <ul className="list-disc space-y-0.5 ps-4">
                  {builtResult.skipDetails.map((item, idx) => (
                    <li key={idx}>
                      <strong>{item.title}</strong> — {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-[var(--primary)] px-3 text-xs font-bold text-white transition active:scale-95"
              >
                <Eye className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <span>Ouvrir</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownload(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)]"
              >
                <Download className="h-4 w-4 shrink-0 text-[var(--primary)]" strokeWidth={1.9} />
                <span>Télécharger</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShare(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)]"
              >
                <Share2 className="h-4 w-4 shrink-0 text-[var(--primary)]" strokeWidth={1.9} />
                <span>Partager</span>
              </button>

              <button
                type="button"
                onClick={() => handlePrint(builtResult)}
                disabled={printing}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)] disabled:opacity-60"
              >
                <Printer className="h-4 w-4 shrink-0 text-[var(--primary)]" strokeWidth={1.9} />
                <span>{printing ? 'Ouverture…' : 'Imprimer'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Stepped Liquid Glass Progress Popup Modal during Polycop Generation */}
      {building &&
        progress &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-[#061D11]/55 p-4 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-label="Création du Polycopié"
          >
            <div className="relative w-full max-w-[420px] overflow-hidden rounded-[26px] border border-white/45 bg-[var(--surface)]/92 p-5 shadow-[0_26px_64px_-20px_rgba(6,29,17,0.48)] backdrop-blur-2xl dark:border-white/15 dark:bg-[#111E17]/94">
              {/* Top Modal Header with Clear Close X */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--primary-soft)] text-[var(--primary)]">
                    <BookOpen className="h-5 w-5 animate-pulse" strokeWidth={2} />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[var(--ink)]">
                      Création du Polycopié
                    </h3>
                    <p className="text-[11.5px] font-medium text-[var(--muted)]">
                      Édition A4 en couleurs
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmCancelOpen(true)}
                  aria-label="Arrêter la création"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--bg)]/80 text-[var(--ink)] transition hover:border-[var(--mistake)]/50 hover:text-[var(--mistake)] active:scale-90"
                >
                  <X className="h-4.5 w-4.5" strokeWidth={2.2} />
                </button>
              </div>

              {/* Fluid Filling Progress Bar + Tabular Percentage */}
              <div className="mt-5 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--muted)]">
                    {progress.currentTitle ? `Cours : ${progress.currentTitle}` : 'Préparation en cours…'}
                  </span>
                  <span className="shrink-0 font-mono-num text-xl font-extrabold text-[var(--primary)] tabular-nums">
                    {progressPercent}%
                  </span>
                </div>

                <div className="relative h-3 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                  <div
                    style={{
                      width: `${progressPercent}%`,
                      background: 'linear-gradient(90deg, #0E4A26 0%, #15803D 55%, #34D399 100%)',
                    }}
                    className="h-full rounded-full transition-all duration-300 ease-out"
                  />
                </div>
              </div>

              {/* Live Stage-by-Stage Checklist with Animated Checkmarks */}
              <ul className="mt-5 space-y-2.5 border-t border-[var(--outline-soft)] pt-4">
                {generationStages.map((st, idx) => {
                  const isCompleted = idx < stageIndex;
                  const isCurrent = idx === stageIndex;
                  return (
                    <li
                      key={st.id}
                      className={`flex items-center gap-3 text-xs transition-opacity ${
                        isCompleted || isCurrent ? 'opacity-100' : 'opacity-45'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2
                          className="h-5 w-5 shrink-0 text-[var(--success)]"
                          strokeWidth={2.2}
                        />
                      ) : isCurrent ? (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                          <TriSpinLoader size={17} className="text-[var(--primary)]" />
                        </span>
                      ) : (
                        <span
                          className="h-4.5 w-4.5 shrink-0 rounded-full border-2 border-[var(--outline)]"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={
                          isCurrent
                            ? 'font-bold text-[var(--ink)]'
                            : isCompleted
                            ? 'font-semibold text-[var(--success)]'
                            : 'font-medium text-[var(--muted)]'
                        }
                      >
                        {st.label}
                      </span>
                    </li>
                  );
                })}
              </ul>

              {/* Clear Cancel Confirmation Overlay inside the Progress Modal */}
              {confirmCancelOpen && (
                <div className="absolute inset-0 z-10 flex flex-col justify-center bg-[var(--surface)]/96 p-5 text-center backdrop-blur-xl dark:bg-[#111E17]/97">
                  <p className="font-editorial text-lg font-bold text-[var(--ink)]">
                    Arrêter la création ?
                  </p>
                  <p className="mt-1.5 text-xs text-[var(--muted)]">
                    Le document ne sera pas généré.
                  </p>
                  <div className="mt-5 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setConfirmCancelOpen(false)}
                      className="min-h-[46px] rounded-[14px] bg-[var(--primary)] px-4 text-sm font-bold text-white transition active:scale-95"
                    >
                      Non
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmStopGeneration}
                      className="min-h-[46px] rounded-[14px] border border-[var(--mistake)]/45 bg-[var(--mistake-soft)] px-4 text-sm font-bold text-[var(--mistake)] transition active:scale-95"
                    >
                      Oui
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Fullscreen Auto-Opened PDF Result Viewer with Download & Share Right at the Top */}
      {previewOpen &&
        builtResult &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-section="polycop"
            className="fixed inset-0 z-[125] flex h-dvh w-screen flex-col bg-[var(--bg)]"
            role="dialog"
            aria-modal="true"
            aria-label="Polycopié Fermli A4"
          >
            <div
              style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--outline)] bg-[var(--surface)]/90 px-3 py-2.5 backdrop-blur-xl"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold leading-snug text-[var(--ink)]">
                  Polycopié prêt
                </p>
                <p className="text-[11px] font-medium text-[var(--muted)] tabular-nums">
                  {builtResult.includedLessons} cours ·{' '}
                  <span className="font-mono-num font-bold text-[var(--ink)]">
                    {builtResult.totalPages} pages
                  </span>
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleDownload(builtResult)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-[var(--primary)] px-3 text-xs font-bold text-white transition active:scale-95"
                >
                  <Download className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>Télécharger</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShare(builtResult)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--primary)] active:scale-95"
                >
                  <Share2 className="h-4 w-4 shrink-0 text-[var(--primary)]" strokeWidth={2} />
                  <span>Partager</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePrint(builtResult)}
                  aria-label="Imprimer"
                  className="hidden h-10 items-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] sm:inline-flex"
                >
                  <Printer className="h-4 w-4 text-[var(--primary)]" strokeWidth={1.9} />
                  <span>Imprimer</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Fermer l’aperçu"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] transition active:scale-90"
                >
                  <X className="h-4.5 w-4.5" strokeWidth={2.2} />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              <PdfReader
                data={builtResult.bytes}
                title={builtResult.fileName}
                fileName={builtResult.fileName}
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
