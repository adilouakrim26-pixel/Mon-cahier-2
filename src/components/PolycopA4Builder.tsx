import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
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
  TriSpinLoader,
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
  onBack,
}) => {
  const setSelectedLessonIds = onChangeSelectedLessonIds;
  // Group all lessons under their modules in canonical module order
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

  // Clean up invalid IDs if lessons list reloads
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
  }, [lessons]);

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

  // Compute reliable A4 page estimate ONLY when every mergeable selected lesson already knows its pageCount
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
    return contentPages + 2; // Couverture + Sommaire
  }, [selectedLessonsList]);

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
      return Math.min(75, Math.round((progress.done / total) * 75));
    }
    if (progress.stage === 'toc') return 82;
    if (progress.stage === 'cover') return 90;
    return 96;
  }, [progress]);

  const progressText = (() => {
    if (!progress) return 'Générer Polycop A4 (PDF)';
    if (progress.stage === 'loading') {
      return `Assemblage ${progress.done}/${progress.total}${progress.currentTitle ? ` · ${progress.currentTitle}` : '…'}`;
    }
    if (progress.stage === 'toc') return 'Génération du sommaire (الفهرس)…';
    if (progress.stage === 'cover') return 'Création de la couverture Mon Cahier…';
    return 'Finalisation & numérotation A4…';
  })();

  return (
    <div
      data-section="polycop"
      className={selectedLessonsList.length > 0 ? 'space-y-4 pb-36 sm:pb-28' : 'space-y-4'}
    >
      {/* Sticky Back Header */}
      {onBack && (
        <div
          style={{ paddingTop: 'max(6px, env(safe-area-inset-top))' }}
          className="sticky top-0 z-20 -mx-4 flex items-center gap-3 border-b border-[var(--outline)] bg-[var(--surface-warm)]/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-[14px] lg:border"
        >
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour à la liste Polycop"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--polycop)] transition hover:bg-[var(--polycop-soft)] active:scale-95"
          >
            <ArrowLeft className="h-4 w-4 shrink-0 rtl:rotate-180" strokeWidth={1.8} />
            <span>Retour</span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-semibold leading-tight text-[var(--ink)] break-words">
              Créer un Polycop A4
            </h1>
            {selectedLessonsList.length > 0 && (
              <p className="text-[11px] font-semibold text-[var(--polycop)] tabular-nums">
                {selectedLessonsList.length} cours sélectionné{selectedLessonsList.length > 1 ? 's' : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Calm Editorial Header */}
      <header className="flex items-start justify-between gap-3 pt-1">
        <div className="min-w-0">
          <p className="font-condensed text-xs font-bold tracking-[0.14em] text-[var(--polycop)] uppercase">
            Édition imprimable A4
          </p>
          <h2 className="mt-0.5 font-editorial text-[26px] sm:text-[30px] font-bold leading-tight text-[var(--ink)]">
            Assembler votre Polycop (PDF)
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
            Cochez les modules ou cours souhaités. Le fichier inclut la couverture personnalisée,
            un sommaire (<span dir="rtl">الفهرس</span>) et des pages numérotées prêtes à imprimer.
          </p>
        </div>
        <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--polycop-soft)] sm:flex">
          <BookOpen className="h-5 w-5 text-[var(--polycop)]" strokeWidth={1.8} />
        </div>
      </header>

      {/* Live Tactile Booklet Cover Preview ("OPEN THE BOOK" studio) */}
      <section aria-label="Aperçu en direct de la couverture" className="grid gap-4 md:grid-cols-[248px_1fr] md:items-stretch">
        <div
          style={{
            background: 'linear-gradient(155deg, #1A1114 0%, #591120 62%, #7A1629 100%)',
          }}
          className="relative flex min-h-[250px] flex-col justify-between overflow-hidden rounded-[20px] border border-[#C99A4E]/45 p-4 ps-6 text-[#FAF5EC] shadow-[var(--shadow-hero)]"
        >
          {/* Left tactile book binding spine */}
          <div
            className="pointer-events-none absolute inset-y-0 start-0 w-3.5 bg-gradient-to-r from-black/45 via-black/15 to-transparent"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-2.5 rounded-[13px] border border-[#C99A4E]/35"
            aria-hidden="true"
          />

          <div className="relative space-y-2 pt-1">
            <span className="inline-block rounded-md border border-[#E6BC73]/40 bg-[#C99A4E]/15 px-2 py-0.5 font-condensed text-[10px] font-bold tracking-[0.14em] text-[#E6BC73] uppercase">
              Programme IPS1 · UM6SS
            </span>
            <h3 className="font-editorial text-[24px] font-bold leading-none text-[#FAF5EC]">
              Mon Cahier
            </h3>
            <p className="line-clamp-2 text-xs font-semibold text-[#F3E5D8]">
              {coverTitle.trim() || 'Polycopié de Révision A4'}
            </p>
            <div className="h-[2px] w-12 bg-[#C99A4E]" />
          </div>

          <div className="relative mt-4 rounded-[12px] border border-white/10 bg-[#FAF5EC] p-2.5 text-[#171214]">
            <p className="font-condensed text-[10px] font-bold tracking-[0.12em] text-[#9B1B30] uppercase">
              Contenu du recueil
            </p>
            {selectedLessonsList.length === 0 ? (
              <p className="mt-1 text-[11px] font-medium text-[#655A5D]">
                Cochez des modules ci-dessous pour voir la couverture se remplir.
              </p>
            ) : (
              <div className="mt-1 space-y-1">
                <p className="font-mono-num text-[11px] font-bold text-[#171214] tabular-nums">
                  {selectedModulesCount} mod. · {selectedLessonsList.length} cours
                  {estimatedPages !== null ? ` · ≈ ${estimatedPages} p.` : ''}
                </p>
                <p className="line-clamp-2 text-[10.5px] leading-snug text-[#655A5D]">
                  {moduleGroups
                    .filter((g) => g.lessons.some((l) => selectedLessonIds.has(l.id)))
                    .map((g) => g.module.shortTitle || g.module.title)
                    .slice(0, 4)
                    .join(' · ')}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="mc-card flex flex-col justify-between gap-3 p-4 sm:p-5">
          <div className="space-y-1.5">
            <label
              htmlFor="polycop-cover-title"
              className="block font-condensed text-xs font-bold tracking-[0.12em] text-[var(--polycop)] uppercase"
            >
              Personnaliser la couverture (optionnel)
            </label>
            <input
              id="polycop-cover-title"
              type="text"
              maxLength={54}
              value={coverTitle}
              onChange={(e) => setCoverTitle(e.target.value)}
              placeholder="Ex. Révision Partiel S1 — Anatomie & Sémio"
              className="min-h-[44px] w-full rounded-[12px] border border-[var(--outline)] bg-[var(--bg)] px-3.5 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none transition focus:border-[var(--polycop)]"
            />
            <p className="text-xs text-[var(--muted)]">
              Votre titre apparaît en direct sur la couverture du PDF imprimable A4.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--outline)] pt-3 text-xs">
            <span className="font-medium text-[var(--muted)] tabular-nums">
              {ecoBw ? 'Mode économique N&B activé' : 'Édition couleur haute netteté'}
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !ecoBw;
                setEcoBw(next);
                savePolycopPrefs(uid, { ecoBw: next });
              }}
              className="rounded-lg border border-[var(--outline)] bg-[var(--surface-warm)] px-2.5 py-1 text-xs font-semibold text-[var(--polycop)] transition hover:border-[var(--polycop)]"
            >
              {ecoBw ? 'Passer en Couleur' : 'Activer N&B Éco'}
            </button>
          </div>
        </div>
      </section>

      <div className="mc-dashed-receipt" aria-hidden="true" />

      {/* Main Selection Card */}
      <section className="mc-card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--outline)] pb-3.5">
          <div>
            <h3 className="text-base font-semibold text-[var(--ink)]">
              Cours à inclure
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Case à gauche : sélectionner le module · Flèche à droite : ouvrir les cours du module.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={handleSelectAll}
              disabled={lessons.length === 0}
              className="text-[var(--polycop)] hover:underline disabled:opacity-45"
            >
              Tout sélectionner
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
              Tout effacer
            </button>
          </div>
        </div>

        {/* Modules & Expandable Lessons Checklist */}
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
                      ? 'border-[var(--polycop)]/45 bg-[var(--polycop-soft)]/45'
                      : 'border-[var(--outline)] bg-[var(--surface)]'
                  }`}
                >
                  {/* Module Row: Left Checkbox + Module Title + Right Chevron */}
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
                          <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                            {group.module.code ? `${group.module.code} — ` : ''}
                            {group.module.title}
                          </p>
                          <p className="text-xs text-[var(--subtle)] tabular-nums">
                            {selectedInMod > 0
                              ? `${selectedInMod}/${totalInMod} cours sélectionné(s)`
                              : `${totalInMod} cours disponible${totalInMod > 1 ? 's' : ''}`}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg)] text-[var(--polycop)]">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" strokeWidth={1.8} />
                        ) : (
                          <ChevronRight className="h-4 w-4" strokeWidth={1.8} />
                        )}
                      </span>
                    </button>
                  </div>

                  {/* Expanded Lessons Checklist */}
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
                                  <p className="text-[13px] font-medium leading-snug text-[var(--ink)] break-words">
                                    {lesson.title}
                                  </p>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--subtle)]">
                                    <span className="font-semibold text-[var(--polycop)]">
                                      {hasPdf ? 'PDF' : 'Résumé'}
                                    </span>
                                    {lesson.pageCount ? (
                                      <span className="tabular-nums font-mono-num">· {lesson.pageCount} p.</span>
                                    ) : null}
                                    {isDone && (
                                      <span className="font-medium text-[var(--success)]">
                                        · Lue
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

        {/* Inline prompt only when nothing selected yet */}
        {selectedLessonsList.length === 0 && !building && (
          <div className="mt-4 rounded-[14px] border border-[var(--outline)] bg-[var(--surface-warm)] p-3.5 text-center text-xs text-[var(--subtle)]">
            Cochez au moins un module ou un cours pour préparer votre Polycopié A4.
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

        {/* Built Result Card */}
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
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    Polycopié A4 prêt
                  </p>
                  <p className="text-xs font-medium text-[var(--muted)] tabular-nums">
                    A4 · {builtResult.includedLessons} leçon{builtResult.includedLessons > 1 ? 's' : ''} ·{' '}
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
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] bg-[var(--polycop)] px-3 text-xs font-semibold text-white transition active:scale-95 dark:text-[#140F11]"
              >
                <Eye className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                <span>Ouvrir</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownload(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--polycop)]"
              >
                <InstallMotionIcon size={16} status="idle" className="text-[var(--polycop)]" />
                <span>Enregistrer PDF</span>
              </button>

              <button
                type="button"
                onClick={() => handlePrint(builtResult)}
                disabled={printing}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--polycop)] disabled:opacity-60"
              >
                <Printer className="h-4 w-4 shrink-0 text-[var(--polycop)]" strokeWidth={1.8} />
                <span>{printing ? 'Ouverture…' : 'Imprimer'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleShare(builtResult)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--polycop)]"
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
                <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                  Aperçu Polycopié A4
                </p>
                <p className="text-[11px] font-medium text-[var(--subtle)] tabular-nums">
                  A4 · {builtResult.includedLessons} leçon{builtResult.includedLessons > 1 ? 's' : ''} ·{' '}
                  <span className="whitespace-nowrap font-mono-num font-bold text-[var(--ink)]">
                    {builtResult.totalPages} pages
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrint(builtResult)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--outline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
                >
                  <Printer className="h-4 w-4 text-[var(--polycop)]" strokeWidth={1.8} />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Fermer l’aperçu"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--polycop)] px-3 text-xs font-semibold text-white dark:text-[#140F11]"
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

      {/* Persistent Floating Generate Bar above bottom nav whenever >= 1 course is selected */}
      {(selectedLessonsList.length > 0 || building) && (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-[calc(max(14px,env(safe-area-inset-bottom))+74px)] z-30 px-4 sm:bottom-5 lg:ps-[264px]"
        >
          <div
            style={{ boxShadow: 'var(--shadow-float)' }}
            className="pointer-events-auto mx-auto flex max-w-[820px] flex-col gap-2.5 rounded-[18px] border border-[var(--outline)] bg-[var(--surface-warm)]/96 p-3.5 backdrop-blur-md"
          >
            {building && progress ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <StepsDots total={4} current={stageIndex} className="text-[var(--polycop)]" />
                      <span className="font-mono-num text-[11px] font-bold text-[var(--polycop)] tabular-nums">
                        {progressPercent}% · Étape {stageIndex + 1}/4
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium leading-snug text-[var(--ink)] break-words">
                      {progressText}
                    </p>
                  </div>
                  <TriSpinLoader size={18} className="mt-0.5 text-[var(--polycop)]" />
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-variant)]">
                  <div
                    className="h-full rounded-full bg-[var(--polycop)] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleCancelGenerate}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-[var(--outline)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--mistake)]/50 hover:text-[var(--mistake)] active:scale-[0.98]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Annuler la génération</span>
                </button>
              </>
            ) : (
              <div className="space-y-2">
                {unmergeableSelected.length > 0 && (
                  <p className="rounded-[12px] bg-[var(--warning-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--warning)]">
                    {unmergeableSelected.length} cours sans PDF intégré ni résumé (lien Drive seul) ne seront pas fusionnés dans le A4.
                  </p>
                )}
                {isLargeExport && (
                  <p className="rounded-[12px] bg-[var(--warning-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--warning)]">
                    Fichier volumineux — la version économique noir & blanc est recommandée.
                  </p>
                )}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1 px-0.5 text-xs font-medium text-[var(--ink)] tabular-nums">
                    <p>
                      <strong className="text-[var(--polycop)]">
                        {selectedModulesCount} module(s)
                      </strong>{' '}
                      ·{' '}
                      <strong className="text-[var(--polycop)]">
                        {selectedLessonsList.length} cours
                      </strong>
                      {estimatedPages !== null ? (
                        <span className="text-[var(--muted)]"> · ≈ {estimatedPages} pages</span>
                      ) : null}
                      {estimatedBytes > 0 ? (
                        <span className="text-[var(--subtle)]">
                          {' '}
                          · ~{formatBytesCompact(estimatedBytes)}
                        </span>
                      ) : null}
                    </p>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[11.5px] font-medium text-[var(--muted)]">
                      <input
                        type="checkbox"
                        checked={ecoBw}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEcoBw(checked);
                          savePolycopPrefs(uid, { ecoBw: checked });
                        }}
                        className="h-4 w-4 rounded border-[var(--outline)] accent-[var(--polycop)]"
                      />
                      <span>Version économique noir & blanc (économie d’encre)</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleGenerate()}
                    disabled={selectedLessonsList.length === 0 || building}
                    className="mc-btn-primary shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                    <span>Générer Polycop A4{ecoBw ? ' (N&B)' : ''}</span>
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
