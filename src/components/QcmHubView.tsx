import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  ActiveQuizSession,
  AttemptRecord,
  CourseModule,
  ExamDef,
  Lesson,
  Question,
  QuizDef,
  SharedQuizRecord,
} from '../types';
import { lessonMatchesModule } from '../lib/firestoreData';
import type { SharedQuizProgressEntry } from '../lib/studentState';
import {
  buildSmartLessonDisplayMap,
  formatLessonDisplayTitle,
  sortLessonsIntelligently,
} from '../lib/moduleMeta';
import { toTimestampMs } from '../lib/sharedQuizzes';
import { formatNumericDateTime } from '../lib/sanitize';
import { useBackHandler } from '../hooks/useBackHandler';
import { getModuleTone, ModuleArtwork } from './ModuleArtwork';
import { ConfirmDialog } from './ConfirmDialog';

interface QcmHubViewProps {
  uid?: string;
  modules: CourseModule[];
  lessons?: Lesson[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  attempts: AttemptRecord[];
  sharedQuizzes?: SharedQuizRecord[];
  sharedQuizProgress?: Record<string, SharedQuizProgressEntry>;
  seenCounts?: Record<string, number>;
  isAdmin: boolean;
  onOpenBuilder: (opts?: { moduleId?: string; lessonId?: string }) => void;
  onOpenQuickQuiz?: (lesson: Lesson) => void;
  onDeleteSharedQuiz?: (quizId: string) => void;
  onStartSession: (
    session: ActiveQuizSession,
    seed?: {
      answers: Record<string, number[]>;
      idkIds: string[];
      submitted?: boolean;
      questionId?: string;
    }
  ) => void;
}

type HistoryFilter = 'all' | 'mine' | 'peers';

function formatLabel(fmt: string): string {
  if (fmt === 'QCU') return 'QCU';
  if (fmt === 'QCM') return 'QCM';
  return 'Mixte';
}

export const QcmHubView: React.FC<QcmHubViewProps> = ({
  uid = 'anon',
  modules,
  lessons = [],
  questions,
  sharedQuizzes = [],
  sharedQuizProgress = {},
  seenCounts = {},
  isAdmin,
  onOpenBuilder,
  onOpenQuickQuiz,
  onDeleteSharedQuiz,
  onStartSession,
}) => {
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [quizToDelete, setQuizToDelete] = useState<SharedQuizRecord | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const goBackToModule = () => {
    setLaunchError(null);
    setSelectedLessonId(null);
    setHistoryFilter('all');
  };

  const goBackToModules = () => {
    setLaunchError(null);
    setSelectedLessonId(null);
    setSelectedModuleId(null);
    setHistoryFilter('all');
  };

  useBackHandler(Boolean(selectedLessonId), 'qcm_lesson_history', goBackToModule);
  useBackHandler(
    Boolean(selectedModuleId && !selectedLessonId),
    'qcm_module_detail',
    goBackToModules
  );

  const validQuestions = useMemo(
    () => questions.filter((q) => q.options.length >= 2 && q.correctIndices.length >= 1),
    [questions]
  );

  const questionById = useMemo(
    () => new Map(validQuestions.map((q) => [q.id, q])),
    [validQuestions]
  );

  const moduleMap = useMemo(
    () => new Map(modules.map((m) => [m.id, m])),
    [modules]
  );

  const selectedModule = selectedModuleId ? moduleMap.get(selectedModuleId) || null : null;

  const moduleLessonsMap = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const mod of modules) {
      map.set(
        mod.id,
        lessons.filter((l) => l.moduleId === mod.id || lessonMatchesModule(l, mod))
      );
    }
    return map;
  }, [modules, lessons]);

  const lessonQuestionStats = useMemo(() => {
    const total = new Map<string, number>();
    const unseen = new Map<string, number>();
    for (const q of validQuestions) {
      if (!q.lessonId) continue;
      total.set(q.lessonId, (total.get(q.lessonId) || 0) + 1);
      if (!seenCounts[q.id]) {
        unseen.set(q.lessonId, (unseen.get(q.lessonId) || 0) + 1);
      }
    }
    return { total, unseen };
  }, [validQuestions, seenCounts]);

  const moduleQuestionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const mod of modules) {
      const mLessons = moduleLessonsMap.get(mod.id) || [];
      const lIds = new Set(mLessons.map((l) => l.id));
      let c = 0;
      for (const q of validQuestions) {
        if (q.moduleId === mod.id || (q.lessonId && lIds.has(q.lessonId))) c++;
      }
      counts.set(mod.id, c);
    }
    return counts;
  }, [modules, moduleLessonsMap, validQuestions]);

  const activeModuleLessons = useMemo(() => {
    if (!selectedModule) return [];
    return sortLessonsIntelligently(moduleLessonsMap.get(selectedModule.id) || [], selectedModule);
  }, [selectedModule, moduleLessonsMap]);

  const activeModuleSmartMap = useMemo(
    () => buildSmartLessonDisplayMap(activeModuleLessons, selectedModule),
    [activeModuleLessons, selectedModule]
  );

  const selectedLesson = useMemo(
    () => (selectedLessonId ? lessons.find((l) => l.id === selectedLessonId) || null : null),
    [selectedLessonId, lessons]
  );

  // Shared peer history for the current Module (Examen Module scope)
  const moduleExamsHistory = useMemo(() => {
    if (!selectedModule) return [];
    return sharedQuizzes
      .filter((sq) => sq.scope === 'module_exam' && sq.moduleId === selectedModule.id)
      .filter((sq) => {
        if (historyFilter === 'mine') return sq.creatorUid === uid;
        if (historyFilter === 'peers') return sq.creatorUid !== uid;
        return true;
      })
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
  }, [sharedQuizzes, selectedModule, historyFilter, uid]);

  // Shared peer history for the current Lesson
  const lessonHistory = useMemo(() => {
    if (!selectedLesson) return [];
    return sharedQuizzes
      .filter(
        (sq) =>
          sq.scope === 'lesson' &&
          (sq.lessonId === selectedLesson.id || sq.lessonIds?.includes(selectedLesson.id))
      )
      .filter((sq) => {
        if (historyFilter === 'mine') return sq.creatorUid === uid;
        if (historyFilter === 'peers') return sq.creatorUid !== uid;
        return true;
      })
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
  }, [sharedQuizzes, selectedLesson, historyFilter, uid]);

  const launchSharedQuiz = (sq: SharedQuizRecord, title: string) => {
    setLaunchError(null);
    const resolved = sq.questionIds
      .map((id) => questionById.get(id))
      .filter((q): q is Question => Boolean(q));

    if (resolved.length === 0) {
      setLaunchError('Les questions de cette série ne sont pas encore disponibles hors ligne.');
      return;
    }

    const progress = sharedQuizProgress[sq.id];
    const resumeSeed =
      progress?.status === 'paused' &&
      (Object.keys(progress.answers || {}).length > 0 || (progress.idkIds || []).length > 0)
        ? {
            answers: progress.answers,
            idkIds: progress.idkIds || [],
            submitted: false,
          }
        : undefined;

    onStartSession(
      {
        id: `shared_${sq.id}`,
        sharedQuizId: sq.id,
        title,
        subtitle: `${formatLabel(sq.format)} · ${resolved.length} Q · ${sq.creatorName}`,
        moduleId: sq.moduleId,
        lessonId: sq.lessonId,
        lessonIds: sq.lessonIds,
        source: 'bank',
        isMockExam: false,
        isModuleExam: sq.scope === 'module_exam',
        questions: resolved,
        startedAtMs: Date.now(),
      },
      resumeSeed
    );
  };

  const renderHistoryRow = (sq: SharedQuizRecord, launchTitle: string) => {
    const dt = formatNumericDateTime(toTimestampMs(sq.createdAt));
    const seenOverlap = sq.questionIds.filter((id) => Boolean(seenCounts[id])).length;
    const isMine = sq.creatorUid === uid;
    const progress = sharedQuizProgress[sq.id];
    const isCompleted = progress?.status === 'completed';
    const isPaused = progress?.status === 'paused' && progress.answeredCount > 0;
    const canDelete = Boolean(onDeleteSharedQuiz && isAdmin);

    return (
      <div
        key={sq.id}
        className={`flex items-center gap-2 px-4 py-3.5 transition-all ${
          isCompleted
            ? 'bg-[var(--surface-warm)]/40 opacity-60 hover:opacity-85'
            : isPaused
            ? 'border-s-[3px] border-s-[var(--primary)] bg-[var(--surface)] hover:bg-[var(--surface-warm)]/60'
            : 'bg-[var(--surface)] hover:bg-[var(--surface-warm)]/60'
        }`}
      >
        <button
          type="button"
          onClick={() => launchSharedQuiz(sq, launchTitle)}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-start"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {isCompleted && (
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]"
                aria-label="Terminé"
              >
                <CheckCircle2 className="h-4.5 w-4.5" strokeWidth={2.3} />
              </span>
            )}

            <div className="min-w-0 flex-1">
              <p
                className={`text-[15px] font-bold leading-snug tabular-nums ${
                  isCompleted ? 'text-[var(--muted)]' : 'text-[var(--ink)]'
                }`}
              >
                {formatLabel(sq.format)} · {sq.questionCount} Q
                {sq.scope === 'module_exam' && sq.lessonIds.length > 0 && (
                  <span className="font-medium text-[var(--muted)]">
                    {' '}
                    · {sq.lessonIds.length} cours
                  </span>
                )}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] font-normal text-[var(--muted)]">
                <span className="truncate max-w-[150px]">
                  {isMine ? 'Moi' : sq.creatorName}
                </span>
                {dt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num tabular-nums">{dt}</span>
                  </>
                )}
                {isPaused ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[var(--primary)] tabular-nums">
                      En pause · {progress.answeredCount}/{progress.total || sq.questionCount}
                    </span>
                  </>
                ) : isCompleted && progress.grade20 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num font-bold text-[var(--success)] tabular-nums">
                      {progress.grade20}
                    </span>
                  </>
                ) : seenOverlap > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[var(--warning)] tabular-nums">
                      {seenOverlap >= sq.questionCount
                        ? 'Déjà vu'
                        : `${seenOverlap}/${sq.questionCount} vues`}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </div>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[var(--subtle)] rtl:rotate-180"
            strokeWidth={2}
          />
        </button>

        {canDelete && (
          <button
            type="button"
            onClick={() => setQuizToDelete(sq)}
            aria-label="Supprimer cette série"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--subtle)] transition hover:bg-[var(--mistake-soft)] hover:text-[var(--mistake)]"
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.8} />
          </button>
        )}
      </div>
    );
  };

  const renderFilterBar = (mineLabel: string, peersLabel: string) => (
    <div
      role="tablist"
      aria-label="Filtrer l’historique"
      className="grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-variant)]/75 p-1"
    >
      {(
        [
          { id: 'all', label: 'Toutes' },
          { id: 'mine', label: mineLabel },
          { id: 'peers', label: peersLabel },
        ] as const
      ).map((item) => {
        const active = historyFilter === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setHistoryFilter(item.id)}
            className={`min-h-[38px] rounded-[10px] px-2 text-[12px] font-bold transition active:scale-[0.98] ${
              active
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );

  /* =====================================================================
     STAGE 3: LESSON HISTORY (Shared Series + Peer Filter + Créer CTA)
     ===================================================================== */
  if (selectedModule && selectedLesson) {
    const tone = getModuleTone(
      selectedModule.artworkKey,
      selectedModule.code,
      selectedModule.title
    );
    const cleanedTitle =
      activeModuleSmartMap.get(selectedLesson.id)?.displayTitle ||
      formatLessonDisplayTitle(selectedLesson.title, selectedModule);
    const totalQ = lessonQuestionStats.total.get(selectedLesson.id) || 0;
    const unseenQ = lessonQuestionStats.unseen.get(selectedLesson.id) || 0;

    return (
      <div
        data-section="exercices"
        className="space-y-4 pb-[calc(156px+env(safe-area-inset-bottom))] mc-animate-in"
      >
        {/* Clean Back Header */}
        <header className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={goBackToModule}
            aria-label="Retour au module"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] transition active:scale-95"
          >
            <ArrowLeft className="h-4.5 w-4.5 rtl:rotate-180" strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <h1
              style={{ color: tone.accent }}
              className="truncate font-editorial text-[22px] font-bold leading-tight sm:text-[26px]"
            >
              {cleanedTitle}
            </h1>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--muted)] tabular-nums">
              {selectedModule.title} · {unseenQ}/{totalQ} nouvelles
            </p>
          </div>
        </header>

        {launchError && (
          <div
            role="alert"
            className="rounded-[14px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-4 py-3 text-sm font-medium text-[var(--warning)]"
          >
            {launchError}
          </div>
        )}

        {/* Segmented Filter */}
        {renderFilterBar('Mes séries', 'Camarades')}

        {/* Peer & Own Series History */}
        <section aria-label="Historique des séries">
          {lessonHistory.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-[var(--outline)] bg-[var(--surface)]/65 px-5 py-10 text-center">
              <Users
                className="mx-auto h-7 w-7 text-[var(--subtle)]"
                strokeWidth={1.6}
              />
              <p className="mt-3 text-[14.5px] font-semibold text-[var(--ink)]">
                Aucune série enregistrée ici
              </p>
              <p className="mt-1 text-[12.5px] text-[var(--muted)]">
                Crée la première série : elle sera visible par toute la promo.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
              {lessonHistory.map((sq) => renderHistoryRow(sq, cleanedTitle))}
            </div>
          )}
        </section>

        {/* Bottom Primary CTA: Créer */}
        <div
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
          className="fixed inset-x-0 z-20 flex justify-center px-4 pointer-events-none lg:static lg:px-0 lg:pt-2"
        >
          <button
            type="button"
            disabled={totalQ === 0}
            onClick={() => {
              if (onOpenQuickQuiz) {
                onOpenQuickQuiz(selectedLesson);
              } else {
                onOpenBuilder({ moduleId: selectedModule.id, lessonId: selectedLesson.id });
              }
            }}
            className="pointer-events-auto inline-flex min-h-[52px] w-full max-w-[420px] items-center justify-center gap-2 rounded-full bg-gradient-to-br from-[#15803D] to-[#0B4D25] px-6 text-[15px] font-bold text-white shadow-[0_14px_30px_-8px_rgba(11,77,37,0.45)] transition active:scale-[0.97] disabled:opacity-45 lg:max-w-none lg:rounded-[16px]"
          >
            <Plus className="h-5 w-5" strokeWidth={2.4} />
            <span>Créer une série</span>
          </button>
        </div>

        <ConfirmDialog
          open={Boolean(quizToDelete)}
          title="Supprimer cette série ?"
          description={
            <p>Cette série sera retirée de l’historique partagé.</p>
          }
          safeLabel="Annuler"
          confirmLabel="Supprimer"
          intent="destructive"
          onCancel={() => setQuizToDelete(null)}
          onConfirm={() => {
            const target = quizToDelete;
            setQuizToDelete(null);
            if (target && onDeleteSharedQuiz) onDeleteSharedQuiz(target.id);
          }}
        />
      </div>
    );
  }

  /* =====================================================================
     STAGE 2: MODULE DETAIL (Lessons + Examen Module History + CTA)
     ===================================================================== */
  if (selectedModule) {
    const tone = getModuleTone(
      selectedModule.artworkKey,
      selectedModule.code,
      selectedModule.title
    );
    const modQCount = moduleQuestionCounts.get(selectedModule.id) || 0;

    return (
      <div
        data-section="exercices"
        className="space-y-6 pb-[calc(156px+env(safe-area-inset-bottom))] mc-animate-in"
      >
        {/* Clean Back Header with Full Module Name */}
        <header className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={goBackToModules}
            aria-label="Retour aux modules"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--outline)] bg-[var(--surface)] text-[var(--ink)] transition active:scale-95"
          >
            <ArrowLeft className="h-4.5 w-4.5 rtl:rotate-180" strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <h1
              style={{ color: tone.accent }}
              className="font-editorial text-[22px] font-bold leading-tight sm:text-[26px]"
            >
              {selectedModule.title}
            </h1>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--muted)] tabular-nums">
              {activeModuleLessons.length} cours · {modQCount} questions
            </p>
          </div>
        </header>

        {launchError && (
          <div
            role="alert"
            className="rounded-[14px] border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-4 py-3 text-sm font-medium text-[var(--warning)]"
          >
            {launchError}
          </div>
        )}

        {/* Editorial Lessons List */}
        <section aria-label="Choisir un cours">
          {activeModuleLessons.length === 0 ? (
            <div className="rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--muted)]">
              Aucun cours dans ce module pour le moment.
            </div>
          ) : (
            <div className="overflow-hidden rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
              {activeModuleLessons.map((lesson, idx) => {
                const totalQ = lessonQuestionStats.total.get(lesson.id) || 0;
                const unseenQ = lessonQuestionStats.unseen.get(lesson.id) || 0;
                const historyCount = sharedQuizzes.filter(
                  (sq) => sq.scope === 'lesson' && sq.lessonId === lesson.id
                ).length;

                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => {
                      setLaunchError(null);
                      setHistoryFilter('all');
                      setSelectedLessonId(lesson.id);
                    }}
                    className="flex min-h-[62px] w-full items-center gap-3.5 px-4 py-3 text-start transition-colors hover:bg-[var(--surface-warm)]/65 active:bg-[var(--surface-variant)]/50"
                  >
                    <span
                      style={{ color: tone.accent }}
                      className="w-6 shrink-0 font-condensed text-[15px] font-extrabold tabular-nums"
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    <div className="min-w-0 flex-1">
                      {(() => {
                        const smart = activeModuleSmartMap.get(lesson.id);
                        return (
                          <p className="truncate text-[15px] font-semibold text-[var(--ink)]">
                            {smart?.marker ? (
                              <>
                                <span style={{ color: tone.accent }} className="font-extrabold">
                                  {smart.marker}
                                </span>
                                {smart.topicPart ? ` · ${smart.topicPart}` : ''}
                              </>
                            ) : (
                              smart?.displayTitle || formatLessonDisplayTitle(lesson.title, selectedModule)
                            )}
                          </p>
                        );
                      })()}
                      <p className="mt-0.5 text-[12px] font-normal text-[var(--muted)] tabular-nums">
                        {totalQ === 0
                          ? '0 question'
                          : `${totalQ} Q · ${unseenQ} nouvelles`}
                        {historyCount > 0 ? ` · ${historyCount} sér.` : ''}
                      </p>
                    </div>

                    <ChevronRight
                      style={{ color: tone.accent }}
                      className="h-4 w-4 shrink-0 opacity-80 rtl:rotate-180"
                      strokeWidth={2}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Examens du Module History Section */}
        <section aria-label="Examens du module" className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="font-condensed text-[13px] font-bold tracking-[0.1em] text-[var(--muted)] uppercase">
              Examens du module
            </h2>
          </div>

          {renderFilterBar('Mes examens', 'Camarades')}

          {moduleExamsHistory.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-[var(--outline)] bg-[var(--surface)]/65 px-5 py-7 text-center text-[13px] text-[var(--muted)]">
              Aucun examen partagé pour ce module. Lance le premier ci-dessous !
            </div>
          ) : (
            <div className="overflow-hidden rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]">
              {moduleExamsHistory.map((sq) =>
                renderHistoryRow(sq, `Examen · ${selectedModule.shortTitle || selectedModule.title}`)
              )}
            </div>
          )}
        </section>

        {/* Bottom Primary CTA: Créer un Examen Module */}
        <div
          style={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
          className="fixed inset-x-0 z-20 flex justify-center px-4 pointer-events-none lg:static lg:px-0 lg:pt-2"
        >
          <button
            type="button"
            disabled={modQCount === 0}
            onClick={() => onOpenBuilder({ moduleId: selectedModule.id })}
            className="pointer-events-auto inline-flex min-h-[52px] w-full max-w-[420px] items-center justify-center gap-2 rounded-full bg-gradient-to-br from-[#15803D] to-[#0B4D25] px-6 text-[15px] font-bold text-white shadow-[0_14px_30px_-8px_rgba(11,77,37,0.45)] transition active:scale-[0.97] disabled:opacity-45 lg:max-w-none lg:rounded-[16px]"
          >
            <GraduationCap className="h-5 w-5" strokeWidth={2} />
            <span>Créer un Examen Module</span>
          </button>
        </div>

        <ConfirmDialog
          open={Boolean(quizToDelete)}
          title="Supprimer cet examen ?"
          description={
            <p>Cet examen sera retiré de l’historique partagé du module.</p>
          }
          safeLabel="Annuler"
          confirmLabel="Supprimer"
          intent="destructive"
          onCancel={() => setQuizToDelete(null)}
          onConfirm={() => {
            const target = quizToDelete;
            setQuizToDelete(null);
            if (target && onDeleteSharedQuiz) onDeleteSharedQuiz(target.id);
          }}
        />
      </div>
    );
  }

  /* =====================================================================
     STAGE 1: CLEAN EDITORIAL MODULES LIST (Distinct from Home Bento Grid)
     ===================================================================== */
  return (
    <div
      data-section="exercices"
      className="space-y-4 pb-[calc(120px+env(safe-area-inset-bottom))] mc-animate-in"
    >
      <header className="pt-1">
        <h1 className="font-editorial text-[28px] font-bold leading-tight text-[var(--ink)] sm:text-[32px]">
          Exercices
        </h1>
        <p className="mt-0.5 text-[12.5px] font-medium text-[var(--muted)] tabular-nums">
          Choisis un module ou lance un examen rapide
        </p>
      </header>

      {modules.length === 0 ? (
        <div className="rounded-[20px] border border-[var(--outline)] bg-[var(--surface)] px-5 py-10 text-center text-sm text-[var(--muted)]">
          Aucun module disponible pour le moment.
        </div>
      ) : (
        <section
          aria-label="Modules d’exercices"
          className="overflow-hidden rounded-[22px] border border-[var(--outline)] bg-[var(--surface)] divide-y divide-[var(--outline)]"
        >
          {modules.map((mod, idx) => {
            const tone = getModuleTone(mod.artworkKey, mod.code, mod.title);
            const qCount = moduleQuestionCounts.get(mod.id) || 0;
            const lCount = (moduleLessonsMap.get(mod.id) || []).length;
            const chapterNum = String(idx + 1).padStart(2, '0');
            const disabled = qCount === 0;

            return (
              <div
                key={mod.id}
                className={`flex items-center gap-3 px-4 py-3.5 transition-colors ${
                  disabled
                    ? 'opacity-50'
                    : 'hover:bg-[var(--surface-warm)]/65'
                }`}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setLaunchError(null);
                    setHistoryFilter('all');
                    setSelectedModuleId(mod.id);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 text-start"
                >
                  <span
                    style={{ color: tone.accent }}
                    className="w-6 shrink-0 font-condensed text-[15px] font-extrabold tabular-nums"
                  >
                    {chapterNum}
                  </span>

                  <ModuleArtwork
                    artworkKey={mod.artworkKey}
                    code={mod.code}
                    title={mod.title}
                    size="sm"
                  />

                  <div className="min-w-0 flex-1">
                    <h2
                      style={{ color: disabled ? 'var(--muted)' : tone.accent }}
                      className="truncate text-[15px] font-bold leading-snug"
                    >
                      {mod.title}
                    </h2>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[var(--muted)] tabular-nums">
                      {lCount} cours · {qCount} Q
                    </p>
                  </div>
                </button>

                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onOpenBuilder({ moduleId: mod.id })}
                    style={{
                      color: tone.accent,
                      borderColor: tone.border,
                      backgroundColor: tone.tint,
                    }}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition active:scale-95"
                  >
                    <GraduationCap className="h-3.5 w-3.5" strokeWidth={2.1} />
                    <span>Examen</span>
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
