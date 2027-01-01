import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Minus,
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
  estimateLessonBytes,
  formatBytesCompact,
  readPolycopPrefs,
  savePolycopPrefs,
} from '../lib/studentState';
import { useBackHandler } from '../hooks/useBackHandler';
import { ModuleArtwork } from './ModuleArtwork';
import { PdfReader } from './PdfReader';
import {
  InstallMotionIcon,
  StepsDots,
  VerifyCheckIcon,
} from './MicroMotions';

interface PolycopA4BuilderProps {
  uid?: string;
  modules: CourseModule[];
  lessons: Lesson[];
  completedLessonIds: Set<string>;
  selectedLessonIds: Set<string>;
  onChangeSelectedLessonIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  onBack?: () => void;
}

interface ModuleGroup {
  module: CourseModule;
  lessons: Lesson[];
}

export const PolycopA4Builder: React.FC<PolycopA4BuilderProps> = ({
  uid = 'anon',
  modules,
  lessons,
  completedLessonIds,
  selectedLessonIds,
  onChangeSelectedLessonIds,
}) => {
  const setSelectedLessonIds = onChangeSelectedLessonIds;
  const moduleGroups: ModuleGroup[] = useMemo(() => {
    const groups: ModuleGroup[] = [];
    const assigned = new Set<string>();

    for (const mod of modules) {
      const modLessons = lessons.filter(
        (l) => l.moduleId === mod.id || lessonMatchesModule(l, mod)
      );
      modLessons.forEach((l) => assigned.add(l.id));
      groups.push({ module: mod, lessons: modLessons });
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
        lessons: unassigned,
      });
    }

    return groups;
  }, [modules, lessons]);

  const [expandedModuleIds, setExpandedModuleIds] = useState<Set<string>>(new Set());
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState<PolycopBuildProgress | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [builtResult, setBuiltResult] = useState<PolycopBuildResult | null>(null);
  const [justBuilt, setJustBuilt] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [ecoBw, setEcoBw] = useState<boolean>(() => readPolycopPrefs(uid).ecoBw);
  const [coverTitle, setCoverTitle] = useState<string>('');
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setEcoBw(readPolycopPrefs(uid).ecoBw);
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
    return contentPages + 2 + selectedModulesCount; // Cover + Sommaire + Module Dividers
  }, [selectedLessonsList, selectedModulesCount]);

  const estimatedBytes = useMemo(() => {
    const raw = selectedLessonsList.reduce((sum, l) => sum + estimateLessonBytes(l), 0);
    return ecoBw ? Math.round(raw * 0.58) : raw;
  }, [selectedLessonsList, ecoBw]);

  const unmergeableSelected = useMemo(
    () =>
      selectedLessonsList.filter((l) => {
        const hasPdf = Boolean((l.chunkCount && l.chunkCount > 0) || l.contentType === 'pdf');
        const hasSummary = Boolean(l.summaryText && l.summaryText.trim().length > 0);
        return !hasPdf && !hasSummary;
      }),
    [selectedLessonsList]
  );

  const isLargeExport =
    (estimatedPages !== null && estimatedPages > 80) || estimatedBytes > 15 * 1024 * 1024;

  const handleGenerate = async () => {
    if (selectedLessonsList.length === 0 || building) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setBuilding(true);
    setBuildError(null);
    setCancelledNotice(false);
    setProgress({ stage: 'loading', done: 0, total: selectedLessonsList.length });
    try {
      const res = await buildPrintablePolycopPdf({
        selectedLessons: selectedLessonsList,
        modules,
        ecoBw,
        coverTitle: coverTitle.trim() || undefined,
        onProgress: setProgress,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      if (res.includedLessons === 0) {
        setBuildError(
          'Aucun des cours sélectionnés ne contient de PDF intégré ou de résumé imprimable (liens Drive externes exclus).'
        );
        setBuiltResult(null);
      } else {
        setBuiltResult(res);
        setJustBuilt(true);
        window.setTimeout(() => setJustBuilt(false), 1400);
      }
    } catch (err) {
      if (err instanceof PolycopCancelledError || controller.signal.aborted) {
        setCancelledNotice(true);
        window.setTimeout(() => setCancelledNotice(false), 3000);
      } else {
        setBuildError(
          err instanceof Error ? err.message : 'Erreur lors de la génération du Polycop A4.'
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setBuilding(false);
      setProgress(null);
    }
  };

  const handleCancelGenerate = () => {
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
          title: 'Mon Cahier — Polycopié A4',
          text: `Polycopié A4 (${res.totalPages} pages · ${res.includedLessons} cours)`,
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
      return Math.min(72, Math.round((progress.done / total) * 72));
    }
    if (progress.stage === 'toc') return 80;
    if (progress.stage === 'cover') return 90;
    return 97;
  }, [progress]);

  const progressText = (() => {
    if (!progress) return 'Générer';
    if (progress.stage === 'loading') {
      return `Reliure en cours (${progress.done}/${progress.total})${
        progress.currentTitle ? ` · ${progress.currentTitle}` : '…'
      }`;
    }
    if (progress.stage === 'toc') return 'Mise en page du Sommaire & intercalaires…';
    if (progress.stage === 'cover') return 'Gravure de la couverture médicale…';
    return 'Numérotation & export PDF A4…';
  })();

  return (
    <div
      data-section="polycop"
      className={selectedLessonsList.length > 0 ? 'space-y-4 pb-36 sm:pb-28' : 'space-y-4'}
    >
      {/* Simple Cover Customizer + Live Preview */}
      <section aria-label="Aperçu en direct de la couverture" className="grid gap-3.5 md:grid-cols-[232px_1fr] md:items-stretch">
        <div
          style={{
            background: 'linear-gradient(155deg, #072013 0%, #0E4A26 58%, #15803D 100%)',
          }}
          className="relative flex min-h-[218px] flex-col justify-between overflow-hidden rounded-[20px] border border-[#5BE394]/40 p-4 ps-5 text-[#ECFDF3] shadow-[var(--shadow-hero)]"
        >
          {/* Left tactile book binding spine */}
          <div
            className="pointer-events-none absolute inset-y-0 start-0 w-3 bg-gradient-to-r from-black/45 via-black/15 to-transparent"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-2 rounded-[13px] border border-[#5BE394]/30"
            aria-hidden="true"
          />

          {/* Decorative miniature geometric medical emblem + ECG pulse SVG */}
          <svg
            aria-hidden="true"
            viewBox="0 0 120 60"
            className="pointer-events-none absolute end-2 top-2 h-14 w-24 opacity-35"
            fill="none"
          >
            <polygon points="90,8 104,16 104,32 90,40 76,32 76,16" stroke="#5BE394" strokeWidth="1.5" />
            <path d="M87 18 h6 v12 h-6 z M84 21 h12 v6 h-12 z" fill="#5BE394" />
            <path d="M4 50 H48 L54 42 L60 54 L66 32 L72 56 L78 46 L84 50 H116" stroke="#E6BC73" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>

          <div className="relative space-y-1.5 pt-1">
            <span className="inline-block rounded-md border border-[#5BE394]/40 bg-[#5BE394]/15 px-2 py-0.5 font-condensed text-[10px] font-bold tracking-[0.14em] text-[#6EE7B7] uppercase">
              IPS1 · UM6SS
            </span>
            <h2 className="font-editorial text-[22px] font-bold leading-none text-white">
              Mon <span className="text-[#5BE394]">Cahier</span>
            </h2>
            <p className="line-clamp-2 text-xs font-semibold text-[#D1FAE5]">
              {coverTitle.trim() || 'Polycopié de Révision A4'}
            </p>
          </div>

          <div className="relative mt-3 rounded-[12px] border border-white/15 bg-[#F2F8F4] p-2.5 text-[#0B1F14]">
            <p className="font-condensed text-[10px] font-bold tracking-[0.12em] text-[#15803D] uppercase">
              Sommaire + Intercalaires
            </p>
            {selectedLessonsList.length === 0 ? (
              <p className="mt-1 text-[11px] font-medium text-[#456051]">
                Cochez au moins un module ci-dessous.
              </p>
            ) : (
              <p className="mt-1 font-mono-num text-[11px] font-bold text-[#0B1F14] tabular-nums">
                {selectedModulesCount} mod. · {selectedLessonsList.length} cours
                {estimatedPages !== null ? ` · ≈ ${estimatedPages} p.` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="mc-card flex flex-col justify-between gap-3 p-4">
          <div className="space-y-1.5">
            <label
              htmlFor="polycop-cover-title"
              className="block font-condensed text-xs font-bold tracking-[0.12em] text-[var(--polycop)] uppercase"
            >
              Titre sur la couverture (optionnel)
            </label>
            <input
              id="polycop-cover-title"
              type="text"
              maxLength={54}
              value={coverTitle}
              onChange={(e) => setCoverTitle(e.target.value)}
              placeholder="Ex. Révision S1 — Tout le programme"
              className="min-h-[44px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--polycop)]"
            />
            <p className="text-xs text-[var(--muted)]">
              Inclut couverture décorée, sommaire clair et une page d’intercalaire avant chaque module.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--outline)] pt-2.5 text-xs">
            <span className="font-medium text-[var(--muted)]">
              {ecoBw ? 'Impression économique N&B' : 'Édition couleur A4'}
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !ecoBw;
                setEcoBw(next);
                savePolycopPrefs(uid, { ecoBw: next });
              }}
              className="rounded-lg border border-[var(--outline)] bg-[var(--surface-warm)] px-2.5 py-1 text-xs font-bold text-[var(--polycop)] transition hover:border-[var(--polycop)]"
            >
              {ecoBw ? 'Passer en Couleur' : 'Mode N&B Éco'}
            </button>
          </div>
        </div>
      </section>

      {/* Modules Selection List (All Pre-Selected by Default + Arrow to Customize Lessons) */}
      <section className="mc-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--outline)] pb-3">
          <div>
            <h3 className="text-base font-bold text-[var(--ink)]">
              Modules à inclure
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Tous cochés par défaut · Touchez la flèche pour choisir les cours.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-bold">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={lessons.length === 0 || selectedLessonIds.size === lessons.length}
              className="text-[var(--polycop)] hover:underline disabled:opacity-45"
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
              className="text-[var(--muted)] hover:underline disabled:opacity-45"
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

              return (
                <div
                  key={group.module.id}
                  className={`overflow-hidden rounded-[14px] border transition-colors ${
                    allChecked || partialChecked
                      ? 'border-[var(--polycop)]/45 bg-[var(--polycop-soft)]/35'
                      : 'border-[var(--outline)] bg-[var(--surface)]'
                  }`}
                >
                  <div className="flex min-h-[56px] items-center gap-3 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleModuleAll(group)}
                      disabled={totalInMod === 0}
                      aria-label={`Sélectionner tous les cours du module ${group.module.title}`}
                      aria-pressed={allChecked}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2 transition active:scale-90 disabled:opacity-35 ${
                        allChecked
                          ? 'border-[var(--polycop)] bg-[var(--polycop)] text-white dark:text-[#140F11]'
                          : partialChecked
                          ? 'border-[var(--polycop)] bg-[var(--polycop-soft)] text-[var(--polycop)]'
                          : 'border-[var(--outline)] bg-[var(--bg)] text-transparent hover:border-[var(--polycop)]'
                      }`}
                    >
                      {allChecked ? (
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      ) : partialChecked ? (
                        <Minus className="h-3.5 w-3.5 stroke-[3]" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpandModule(group.module.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2.5 text-left"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <ModuleArtwork
                          artworkKey={group.module.artworkKey}
                          code={group.module.code}
                          title={group.module.title}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold leading-snug text-[var(--ink)]">
                            {group.module.code ? `${group.module.code} — ` : ''}
                            {group.module.title}
                          </p>
                          <p className="text-xs font-medium text-[var(--subtle)] tabular-nums">
                            {selectedInMod}/{totalInMod} cours sélectionné{selectedInMod > 1 ? 's' : ''}
                          </p>
                        </div>
                      </div>

                      <span
                        aria-label="Afficher les cours du module"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg)] text-[var(--polycop)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" strokeWidth={2} />
                        ) : (
                          <ChevronRight className="h-4 w-4" strokeWidth={2} />
                        )}
                      </span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-[var(--outline)] bg-[var(--bg)]/60 px-3.5 py-2.5">
                      {group.lessons.length === 0 ? (
                        <p className="py-2 pl-9 text-xs text-[var(--subtle)]">
                          Aucun cours publié dans ce module.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {group.lessons.map((lesson) => {
                            const checked = selectedLessonIds.has(lesson.id);
                            const isDone = completedLessonIds.has(lesson.id);
                            const hasPdf = Boolean(
                              (lesson.chunkCount && lesson.chunkCount > 0) ||
                                lesson.contentType === 'pdf'
                            );
                            const isDriveOnly = Boolean(
                              lesson.driveUrl && (!lesson.chunkCount || lesson.chunkCount === 0)
                            );

                            return (
                              <button
                                key={lesson.id}
                                type="button"
                                onClick={() => toggleLesson(lesson.id)}
                                className={`flex min-h-[46px] w-full items-center gap-3 rounded-[12px] border px-3 py-2 text-left transition ${
                                  checked
                                    ? 'border-[var(--polycop)]/45 bg-[var(--surface)]'
                                    : 'border-transparent bg-[var(--surface)]/70 hover:border-[var(--outline)]'
                                }`}
                              >
                                <span
                                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 transition ${
                                    checked
                                      ? 'border-[var(--polycop)] bg-[var(--polycop)] text-white dark:text-[#140F11]'
                                      : 'border-[var(--outline)] bg-[var(--bg)] text-transparent'
                                  }`}
                                >
                                  <Check className="h-3 w-3 stroke-[3]" />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-semibold leading-snug text-[var(--ink)] break-words">
                                    {lesson.title}
                                  </p>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--subtle)]">
                                    <span className="font-bold text-[var(--polycop)]">
                                      {hasPdf ? 'PDF' : 'Résumé'}
                                    </span>
                                    {lesson.pageCount ? (
                                      <span className="tabular-nums font-mono-num">
                                        · {lesson.pageCount} p.
                                      </span>
                                    ) : null}
                                    {isDone && (
                                      <span className="font-semibold text-[var(--success)]">
                                        · Lu
                                      </span>
                                    )}
                                    {isDriveOnly && (
                                      <span className="text-[var(--warning)]">
                                        · Lien Drive (non fusionnable si sans résumé)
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

        {selectedLessonsList.length === 0 && !building && (
          <div className="mt-4 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)] p-3.5 text-center text-xs text-[var(--subtle)]">
            Cochez au moins un module ou un cours pour générer votre Polycop A4.
          </div>
        )}

        {cancelledNotice && (
          <div className="mt-3 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-variant)]/70 p-3.5 text-xs font-medium text-[var(--ink)]">
            Génération annulée — votre sélection est intacte.
          </div>
        )}

        {buildError && (
          <div className="mt-3 rounded-[14px] border border-[var(--mistake)]/40 bg-[var(--mistake-soft)] p-3.5 text-xs font-medium text-[var(--mistake)]">
            {buildError}
          </div>
        )}

        {builtResult && (
          <div className="mt-4 rounded-[18px] border border-[var(--success)]/40 bg-[var(--success-soft)]/55 p-4 text-[var(--ink)]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--success)] text-white dark:text-[#140F11]">
                  <VerifyCheckIcon
                    size={20}
                    done
                    animate={justBuilt}
                    className="!text-current"
                  />
                </div>
                <div>
                  <p className="text-sm font-bold text-[var(--ink)]">
                    Polycopié A4 prêt
                  </p>
                  <p className="text-xs font-medium text-[var(--muted)] tabular-nums">
                    A4 · {builtResult.includedLessons} cours ·{' '}
                    <span className="whitespace-nowrap font-mono-num font-bold text-[var(--ink)]">
                      {builtResult.totalPages} pages
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {builtResult.skipDetails.length > 0 && (
              <div className="mt-2.5 space-y-1 rounded-[12px] bg-[var(--warning-soft)] px-3 py-2 text-[11.5px] font-medium text-[var(--warning)]">
                <p className="font-bold">Cours non inclus ({builtResult.skipDetails.length}) :</p>
                <ul className="list-disc space-y-0.5 pl-4">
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
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-[var(--polycop)] px-3 text-xs font-bold text-white transition active:scale-95 dark:text-[#140F11]"
              >
                <Eye className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                <span>Ouvrir</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownload(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--polycop)]"
              >
                <InstallMotionIcon size={16} status="idle" className="text-[var(--polycop)]" />
                <span>Enregistrer</span>
              </button>

              <button
                type="button"
                onClick={() => handlePrint(builtResult)}
                disabled={printing}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--polycop)] disabled:opacity-60"
              >
                <Printer className="h-4 w-4 shrink-0 text-[var(--polycop)]" strokeWidth={1.8} />
                <span>{printing ? 'Ouverture…' : 'Imprimer'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShare(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--polycop)]"
              >
                <Share2 className="h-4 w-4 shrink-0 text-[var(--polycop)]" strokeWidth={1.8} />
                <span>Partager</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Fullscreen Interactive Preview of Generated A4 PDF */}
      {previewOpen &&
        builtResult &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-section="polycop"
            className="fixed inset-0 z-[125] flex h-dvh w-screen flex-col bg-[var(--bg)]"
            role="dialog"
            aria-modal="true"
            aria-label="Aperçu du Polycopié A4"
          >
            <div
              style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
              className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--outline)] bg-[var(--surface-warm)] px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold leading-snug text-[var(--ink)]">
                  Aperçu Polycopié A4
                </p>
                <p className="text-[11px] font-medium text-[var(--subtle)] tabular-nums">
                  A4 · {builtResult.includedLessons} cours ·{' '}
                  <span className="whitespace-nowrap font-mono-num font-bold text-[var(--ink)]">
                    {builtResult.totalPages} pages
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrint(builtResult)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)]"
                >
                  <Printer className="h-4 w-4 text-[var(--polycop)]" strokeWidth={1.8} />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Fermer l’aperçu"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--polycop)] px-3 text-xs font-bold text-white dark:text-[#140F11]"
                >
                  <X className="h-4 w-4" strokeWidth={1.8} />
                  <span>Fermer</span>
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              <PdfReader
                data={builtResult.bytes}
                title={builtResult.fileName}
                fileName={builtResult.fileName}
                grayscale={ecoBw}
              />
            </div>
          </div>,
          document.body
        )}

      {/* Persistent Bottom Generate Bar + Engaging Animated Waiting State */}
      {(selectedLessonsList.length > 0 || building) && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-[calc(max(14px,env(safe-area-inset-bottom))+74px)] z-30 px-4 sm:bottom-5 lg:ps-[264px]"
        >
          <div
            style={{ boxShadow: 'var(--shadow-float)' }}
            className="pointer-events-auto mx-auto flex max-w-[820px] flex-col gap-3 rounded-[20px] border border-[var(--outline)] bg-[var(--surface-warm)]/96 p-4 backdrop-blur-md"
          >
            {building && progress ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3.5">
                  {/* Engaging Animated Book/Page Assembly Graphic */}
                  <div
                    aria-hidden="true"
                    className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[var(--polycop-soft)] text-[var(--polycop)]"
                  >
                    <BookOpen className="h-6 w-6 animate-pulse" strokeWidth={1.9} />
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--polycop)] text-[9px] font-bold text-white dark:text-[#140F11]">
                      {stageIndex + 1}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <StepsDots total={4} current={stageIndex} className="text-[var(--polycop)]" />
                      <span className="font-mono-num text-xs font-extrabold text-[var(--polycop)] tabular-nums">
                        {progressPercent}%
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs font-bold text-[var(--ink)]">
                      {progressText}
                    </p>
                  </div>
                </div>

                {/* Animated Progress Track */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                  <div
                    className="h-full rounded-full bg-[var(--polycop)] transition-all duration-300"
                    style={{ width: `${Math.max(8, progressPercent)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                  <span>Création de votre livret A4…</span>
                  <button
                    type="button"
                    onClick={handleCancelGenerate}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--mistake)]/50 hover:text-[var(--mistake)]"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Annuler</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {unmergeableSelected.length > 0 && (
                  <p className="rounded-[12px] bg-[var(--warning-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--warning)]">
                    {unmergeableSelected.length} cours sans PDF intégré ni résumé seront ignorés.
                  </p>
                )}
                {isLargeExport && (
                  <p className="rounded-[12px] bg-[var(--warning-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--warning)]">
                    Fichier volumineux — le mode N&amp;B Éco est recommandé.
                  </p>
                )}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5 px-0.5 text-xs font-medium text-[var(--ink)] tabular-nums">
                    <p>
                      <strong className="text-[var(--polycop)]">
                        {selectedModulesCount} mod.
                      </strong>{' '}
                      ·{' '}
                      <strong className="text-[var(--polycop)]">
                        {selectedLessonsList.length} cours
                      </strong>
                      {estimatedPages !== null ? (
                        <span className="text-[var(--muted)]"> · ≈ {estimatedPages} p.</span>
                      ) : null}
                      {estimatedBytes > 0 ? (
                        <span className="text-[var(--subtle)]">
                          {' '}
                          · ~{formatBytesCompact(estimatedBytes)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-[var(--muted)]">
                      Couverture · Sommaire · Intercalaires inclus
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleGenerate()}
                    disabled={selectedLessonsList.length === 0 || building}
                    className="mc-btn-primary shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                    <span>Générer{ecoBw ? ' (N&B)' : ''}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
