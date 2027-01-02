import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { CourseModule, Lesson, Question } from '../../types';
import {
  isAutoAiEnabled,
  pickPriorityLesson,
  resolveAiDisplayStatus,
  type AiGeneratorState,
} from '../../lib/aiGenerator';
import {
  deleteDraftQuestion,
  fetchDraftQuestions,
  publishDraftQuestions,
  updateDraftQuestion,
  type DraftQuestionItem,
} from '../../lib/contentAudit';
import type { AdminActor } from '../../lib/securityOps';
import { formatFriendlyFirestoreError } from '../../lib/firebase';
import { indexToLetter } from '../../lib/sanitize';
import { ConfirmDialog } from '../ConfirmDialog';
import { TriSpinLoader } from '../MicroMotions';

interface AdminAiTabProps {
  actor: AdminActor;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  isOnline: boolean;
  aiState: AiGeneratorState;
  aiRunning: boolean;
  onToggleAutoAi: () => void;
  onRunManualAi: (targetLessonId?: string) => void;
  onRefreshData: () => Promise<void>;
}

export const AdminAiTab: React.FC<AdminAiTabProps> = ({
  actor,
  modules,
  lessons,
  questions,
  isOnline,
  aiState,
  aiRunning,
  onToggleAutoAi,
  onRunManualAi,
  onRefreshData,
}) => {
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [drafts, setDrafts] = useState<DraftQuestionItem[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [filterLessonId, setFilterLessonId] = useState<string>('all');
  const [confirmAcceptAll, setConfirmAcceptAll] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline quick editor for a pending question
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editOptions, setEditOptions] = useState<string[]>([]);
  const [editCorrectIndices, setEditCorrectIndices] = useState<number[]>([]);
  const [editExplanation, setEditExplanation] = useState('');
  const [editTargetLessonId, setEditTargetLessonId] = useState('');

  const autoEnabled = isAutoAiEnabled(aiState);
  const displayStatus = resolveAiDisplayStatus(aiState, isOnline, aiRunning);

  const nextTarget = useMemo(
    () => pickPriorityLesson(lessons, questions),
    [lessons, questions]
  );

  const loadDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    try {
      const items = await fetchDraftQuestions(200);
      setDrafts(items);
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setLoadingDrafts(false);
    }
  }, []);

  const prevRunningRef = useRef(aiRunning);
  useEffect(() => {
    const finished = prevRunningRef.current && !aiRunning;
    prevRunningRef.current = aiRunning;
    if (finished) {
      void loadDrafts();
    }
  }, [aiRunning, loadDrafts]);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts, aiState.lastRunMs]);

  const draftLessonGroups = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const d of drafts) {
      const key = d.lessonId || d.moduleId || 'other';
      const title =
        lessons.find((l) => l.id === d.lessonId)?.title ||
        d.lessonTitle ||
        d.moduleTitle ||
        'Autre cours';
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { id: key, title, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [drafts, lessons]);

  const visibleDrafts = useMemo(() => {
    if (filterLessonId === 'all') return drafts;
    return drafts.filter((d) => (d.lessonId || d.moduleId || 'other') === filterLessonId);
  }, [drafts, filterLessonId]);

  const handleAcceptOne = async (item: DraftQuestionItem) => {
    setBusyId(item.id);
    setNotice(null);
    try {
      await publishDraftQuestions([item.id], actor);
      setDrafts((prev) => prev.filter((d) => d.id !== item.id));
      setNotice({ type: 'ok', text: 'Question acceptée et publiée aux étudiants.' });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectOne = async (item: DraftQuestionItem) => {
    setBusyId(item.id);
    setNotice(null);
    try {
      await deleteDraftQuestion(item.id, actor);
      setDrafts((prev) => prev.filter((d) => d.id !== item.id));
      setNotice({ type: 'ok', text: 'Question refusée et supprimée.' });
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptVisible = async () => {
    setConfirmAcceptAll(false);
    const ids = visibleDrafts.map((d) => d.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setNotice(null);
    try {
      const res = await publishDraftQuestions(ids, actor);
      setDrafts((prev) => prev.filter((d) => !ids.includes(d.id)));
      setFilterLessonId('all');
      setNotice({
        type: 'ok',
        text: `${res.published} question(s) acceptée(s) et publiée(s).`,
      });
      await onRefreshData();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBulkBusy(false);
    }
  };

  const openEditor = (d: DraftQuestionItem) => {
    setEditingId(d.id);
    setEditPrompt(d.prompt);
    setEditOptions([...d.options]);
    setEditCorrectIndices([...d.correctIndices]);
    setEditExplanation(d.explanation || '');
    setEditTargetLessonId(d.lessonId || '');
  };

  const saveEditor = async (d: DraftQuestionItem) => {
    const cleanPrompt = editPrompt.trim();
    if (cleanPrompt.length < 5 || editCorrectIndices.length === 0) {
      setNotice({ type: 'err', text: 'Énoncé et au moins une bonne réponse requis.' });
      return;
    }
    setBusyId(d.id);
    setNotice(null);
    try {
      const targetLes = editTargetLessonId
        ? lessons.find((l) => l.id === editTargetLessonId)
        : undefined;
      const targetMod = targetLes
        ? modules.find((m) => m.id === targetLes.moduleId)
        : modules.find((m) => m.id === d.moduleId);

      await updateDraftQuestion(
        d.id,
        {
          prompt: cleanPrompt,
          options: editOptions,
          correctIndices: editCorrectIndices,
          explanation: editExplanation,
          moduleId: targetMod?.id || d.moduleId,
          moduleTitle: targetMod?.title || d.moduleTitle,
          lessonId: targetLes ? targetLes.id : d.lessonId || '',
          lessonTitle: targetLes ? targetLes.title : d.lessonTitle || '',
        },
        actor
      );
      setEditingId(null);
      setNotice({ type: 'ok', text: 'Question modifiée.' });
      await loadDrafts();
    } catch (err) {
      setNotice({ type: 'err', text: formatFriendlyFirestoreError(err) });
    } finally {
      setBusyId(null);
    }
  };

  const statusPill = (() => {
    if (displayStatus === 'running') {
      return {
        label: 'Génération en cours…',
        cls: 'bg-[var(--gold-soft)] text-[var(--gold-ink)] dark:text-[var(--gold)]',
      };
    }
    if (!isOnline) {
      return {
        label: 'Hors ligne · En pause',
        cls: 'bg-[var(--warning-soft)] text-[var(--warning)]',
      };
    }
    if (displayStatus === 'quota') {
      return {
        label: 'Pause temporaire',
        cls: 'bg-[var(--warning-soft)] text-[var(--warning)]',
      };
    }
    if (displayStatus === 'error') {
      return {
        label: 'Erreur récente',
        cls: 'bg-[var(--danger-soft)] text-[var(--danger)]',
      };
    }
    if (!autoEnabled) {
      return {
        label: 'Désactivée',
        cls: 'bg-[var(--surface-variant)] text-[var(--subtle)]',
      };
    }
    return {
      label: 'En ligne · Active',
      cls: 'bg-[var(--success-soft)] text-[var(--success)]',
    };
  })();

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            notice.type === 'ok'
              ? 'border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]'
              : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Fermer"
            className="rounded-lg p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 1. Liquid Glass Auto-Generator Master Card */}
      <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[var(--ink)] sm:text-lg">
                Génération automatique
              </h2>
              <p className="text-xs text-[var(--subtle)]">
                Ajoute des exercices sur les cours peu couverts
              </p>
            </div>
          </div>

          <span className={`rounded-xl px-2.5 py-1 text-[11px] font-bold ${statusPill.cls}`}>
            {statusPill.label}
          </span>
        </div>

        {/* Simple On / Off Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={autoEnabled}
          onClick={onToggleAutoAi}
          className="liquid-group mt-4 flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition hover:border-[var(--primary)]/45"
        >
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--ink)]">
              {autoEnabled ? 'Activée' : 'Désactivée'}
            </p>
            <p className="mt-0.5 text-xs text-[var(--subtle)]">
              Reste en attente jusqu’à votre validation ci-dessous.
            </p>
          </div>
          <span
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              autoEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--outline)]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                autoEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </span>
        </button>

        {!isOnline && (
          <div className="mt-3 flex items-center gap-2 rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warning)]">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Hors ligne — reprendra automatiquement dès le retour d’Internet.</span>
          </div>
        )}

        {/* Next Target & Instant Manual Run */}
        <div className="liquid-group mt-3.5 space-y-3 rounded-2xl p-4">
          {nextTarget && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[var(--subtle)]">
                  Prochain cours prioritaire
                </p>
                <p className="truncate text-sm font-bold text-[var(--ink)]">
                  {nextTarget.lesson.title}
                </p>
              </div>
              <span className="shrink-0 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 font-mono-num text-xs font-bold text-[var(--primary)] tabular-nums">
                {nextTarget.totalQuestions} Q
              </span>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              aria-label="Choisir un cours pour générer"
              value={selectedLessonId}
              onChange={(e) => setSelectedLessonId(e.target.value)}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-3 text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
            >
              <option value="">
                — Automatique ({nextTarget?.lesson.title || 'moins couvert'}) —
              </option>
              {lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title} ({l.moduleTitle || l.moduleId})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => onRunManualAi(selectedLessonId || undefined)}
              disabled={aiRunning || !isOnline || lessons.length === 0}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition active:scale-[0.98] disabled:opacity-55"
            >
              {aiRunning ? (
                <>
                  <TriSpinLoader size={15} />
                  <span>Génération…</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Générer 20 QCM</span>
                </>
              )}
            </button>
          </div>

          {aiState.lastMessage && (aiState.lastStatusAtMs > 0 || aiRunning) && (
            <p
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                aiState.lastStatus === 'error'
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : aiState.lastStatus === 'quota'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                  : 'bg-[var(--bg)]/70 text-[var(--muted)]'
              }`}
            >
              {aiState.lastMessage}
            </p>
          )}
        </div>
      </section>

      {/* 2. Liquid Glass Pending Review Queue */}
      <section className="liquid-sheet rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[var(--ink)] sm:text-lg">
              Questions en attente ({drafts.length})
            </h3>
            <p className="text-xs text-[var(--subtle)]">
              Relisez et choisissez quoi publier aux étudiants.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingDrafts || bulkBusy}
              onClick={() => void loadDrafts()}
              aria-label="Actualiser la liste"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--outline)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loadingDrafts ? 'animate-spin' : ''}`} />
            </button>

            {visibleDrafts.length > 0 && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setConfirmAcceptAll(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] transition active:scale-[0.98] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Tout accepter ({visibleDrafts.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Lesson Filter Chips if multiple lessons have drafts */}
        {draftLessonGroups.length > 1 && (
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setFilterLessonId('all')}
              className={`min-h-[34px] shrink-0 rounded-xl px-3 text-xs font-bold transition whitespace-nowrap ${
                filterLessonId === 'all'
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              Tous ({drafts.length})
            </button>
            {draftLessonGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setFilterLessonId(g.id)}
                className={`min-h-[34px] shrink-0 rounded-xl px-3 text-xs font-bold transition whitespace-nowrap ${
                  filterLessonId === g.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'border border-[var(--outline-soft)] bg-[var(--surface)] text-[var(--muted)]'
                }`}
              >
                {g.title.length > 26 ? `${g.title.slice(0, 26)}…` : g.title} ({g.count})
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {loadingDrafts ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--subtle)]">
              <TriSpinLoader size={16} className="text-[var(--primary)]" />
              <span>Chargement des questions…</span>
            </div>
          ) : visibleDrafts.length === 0 ? (
            <div className="liquid-group rounded-2xl px-4 py-8 text-center">
              <p className="text-sm font-semibold text-[var(--ink)]">
                Aucune question en attente
              </p>
              <p className="mt-1 text-xs text-[var(--subtle)]">
                Appuyez sur « Générer 20 QCM » ou laissez l’IA travailler en ligne.
              </p>
            </div>
          ) : (
            visibleDrafts.map((item) => {
              const isEditing = editingId === item.id;
              const isBusy = busyId === item.id || bulkBusy;
              const lessonLabel =
                lessons.find((l) => l.id === item.lessonId)?.title ||
                item.lessonTitle ||
                item.moduleTitle ||
                item.moduleId;

              return (
                <article key={item.id} className="liquid-group rounded-2xl p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="rounded-lg bg-[var(--primary-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--primary)]">
                        {item.questionType}
                      </span>
                      <span className="truncate font-semibold text-[var(--muted)]">
                        {lessonLabel}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => (isEditing ? setEditingId(null) : openEditor(item))}
                      aria-label="Modifier la question"
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--outline)] px-2.5 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{isEditing ? 'Fermer' : 'Modifier'}</span>
                    </button>
                  </div>

                  {!isEditing ? (
                    <>
                      <p className="mt-2.5 text-sm font-semibold leading-snug text-[var(--ink)]">
                        {item.prompt}
                      </p>

                      <div className="mt-2.5 space-y-1.5">
                        {item.options.map((opt, idx) => {
                          const isCorrect = item.correctIndices.includes(idx);
                          return (
                            <div
                              key={idx}
                              className={`flex items-start gap-2 rounded-xl px-3 py-2 ${
                                isCorrect
                                  ? 'border border-[var(--success)]/35 bg-[var(--success-soft)] font-semibold text-[var(--success)]'
                                  : 'bg-[var(--bg)]/60 text-[var(--muted)]'
                              }`}
                            >
                              <span className="font-mono-num font-bold">
                                {indexToLetter(idx)}.
                              </span>
                              <span className="flex-1">{opt}</span>
                              {isCorrect && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                            </div>
                          );
                        })}
                      </div>

                      {item.explanation && (
                        <p className="mt-2.5 rounded-xl bg-[var(--bg)]/60 px-3 py-2 text-[11px] leading-relaxed text-[var(--subtle)]">
                          {item.explanation}
                        </p>
                      )}

                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAcceptOne(item)}
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] transition active:scale-[0.98] disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" />
                          <span>Accepter</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRejectOne(item)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-4 text-xs font-bold text-[var(--danger)] transition active:scale-[0.98] disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>Refuser</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      <textarea
                        rows={2}
                        value={editPrompt}
                        onChange={(e) => setEditPrompt(e.target.value)}
                        aria-label="Énoncé"
                        className="w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] p-2.5 text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                      />

                      <div className="space-y-1.5">
                        {editOptions.map((opt, idx) => {
                          const isRight = editCorrectIndices.includes(idx);
                          return (
                            <div key={idx} className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.questionType === 'QCU') {
                                    setEditCorrectIndices([idx]);
                                  } else {
                                    setEditCorrectIndices((prev) =>
                                      prev.includes(idx)
                                        ? prev.length > 1
                                          ? prev.filter((x) => x !== idx)
                                          : prev
                                        : [...prev, idx].sort((a, b) => a - b)
                                    );
                                  }
                                }}
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                                  isRight
                                    ? 'bg-[var(--success)] text-white'
                                    : 'border border-[var(--outline)] bg-[var(--bg)] text-[var(--muted)]'
                                }`}
                              >
                                {indexToLetter(idx)}
                              </button>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => {
                                  const next = [...editOptions];
                                  next[idx] = e.target.value;
                                  setEditOptions(next);
                                }}
                                className="min-w-0 flex-1 rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <select
                        value={editTargetLessonId}
                        onChange={(e) => setEditTargetLessonId(e.target.value)}
                        aria-label="Cours associé"
                        className="min-h-[40px] w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] px-2.5 text-xs text-[var(--ink)]"
                      >
                        <option value="">— Garder le cours actuel —</option>
                        {lessons.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>

                      <textarea
                        rows={2}
                        value={editExplanation}
                        onChange={(e) => setEditExplanation(e.target.value)}
                        placeholder="Explication…"
                        className="w-full rounded-xl border border-[var(--outline)] bg-[var(--bg)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--primary)]"
                      />

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[38px] rounded-xl border border-[var(--outline)] px-3 text-xs font-semibold text-[var(--muted)]"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void saveEditor(item)}
                          className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
                        >
                          Enregistrer
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmAcceptAll}
        title={`Publier ${visibleDrafts.length} question(s) ?`}
        description={
          <p>
            Elles seront immédiatement ajoutées aux exercices disponibles pour tous les étudiants.
          </p>
        }
        safeLabel="Annuler"
        confirmLabel="Tout accepter"
        intent="primary"
        onCancel={() => setConfirmAcceptAll(false)}
        onConfirm={() => void handleAcceptVisible()}
      />
    </div>
  );
};
