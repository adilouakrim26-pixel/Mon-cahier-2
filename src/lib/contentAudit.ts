import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { bumpQuestionsVersion } from './adminOps';
import { logAdminAction, type AdminActor } from './securityOps';
import type { CourseModule, Lesson, Question } from '../types';

export type ReportReason =
  | 'wrong_answer'
  | 'ambiguous'
  | 'typo'
  | 'wrong_lesson'
  | 'other';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  wrong_answer: 'Réponse incorrecte',
  ambiguous: 'Énoncé ambigu',
  typo: 'Faute de frappe',
  wrong_lesson: 'Mauvais cours / module',
  other: 'Autre problème',
};

export interface QuestionReportRecord {
  id: string;
  questionId: string;
  questionPrompt: string;
  moduleId?: string;
  lessonId?: string;
  reason: ReportReason;
  note: string;
  reporterUid: string;
  reporterEmail: string;
  status: 'open' | 'resolved';
  createdAt?: unknown;
}

export interface ContentAuditSummary {
  totalQuestions: number;
  qcuTotal: number;
  qcmTotal: number;
  /** Counts for options A/B/C/D (indices 0..3) among QCU questions */
  qcuLetterCounts: [number, number, number, number];
  qcuLetterPercents: [number, number, number, number];
  isAnswerBalanceSkewed: boolean;
  qcmSingleAnswerIds: string[];
  missingExplanationCount: number;
  invalidOptionOrAnswerIds: string[];
  duplicatePromptCount: number;
  duplicateSamples: string[];
  brokenModuleRefCount: number;
  brokenLessonRefCount: number;
  lessonsMissingContentCount: number;
  suspiciousLessonSizeCount: number;
}

const MAX_REASONABLE_PDF_BYTES = 25 * 1024 * 1024;

function normalizePrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function auditContentQuality(
  modules: CourseModule[],
  lessons: Lesson[],
  questions: Question[]
): ContentAuditSummary {
  const modIds = new Set(modules.map((m) => m.id));
  const lessonIds = new Set(lessons.map((l) => l.id));

  const qcuLetterCounts: [number, number, number, number] = [0, 0, 0, 0];
  let qcuTotal = 0;
  let qcmTotal = 0;
  const qcmSingleAnswerIds: string[] = [];
  let missingExplanationCount = 0;
  const invalidOptionOrAnswerIds: string[] = [];
  let brokenModuleRefCount = 0;
  let brokenLessonRefCount = 0;

  const seenPrompts = new Map<string, number>();

  for (const q of questions) {
    if (q.questionType === 'QCM') {
      qcmTotal += 1;
      if (q.correctIndices.length === 1) {
        qcmSingleAnswerIds.push(q.id);
      }
    } else {
      qcuTotal += 1;
      const idx = q.correctIndices[0];
      if (typeof idx === 'number' && idx >= 0 && idx < 4) {
        qcuLetterCounts[idx] += 1;
      }
    }

    if (!q.explanation || q.explanation.trim().length < 6) {
      missingExplanationCount += 1;
    }

    const hasValidOptions = Array.isArray(q.options) && q.options.length >= 2;
    const hasValidCorrect =
      Array.isArray(q.correctIndices) &&
      q.correctIndices.length >= 1 &&
      q.correctIndices.every((i) => i >= 0 && i < q.options.length);
    if (!hasValidOptions || !hasValidCorrect) {
      invalidOptionOrAnswerIds.push(q.id);
    }

    if (!q.moduleId || !modIds.has(q.moduleId)) {
      brokenModuleRefCount += 1;
    }
    if (q.lessonId && !lessonIds.has(q.lessonId)) {
      brokenLessonRefCount += 1;
    }

    const norm = normalizePrompt(q.prompt || '');
    if (norm.length >= 12) {
      seenPrompts.set(norm, (seenPrompts.get(norm) || 0) + 1);
    }
  }

  const countedLettersSum =
    qcuLetterCounts[0] + qcuLetterCounts[1] + qcuLetterCounts[2] + qcuLetterCounts[3];
  const qcuLetterPercents: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    qcuLetterPercents[i] =
      countedLettersSum > 0 ? Math.round((qcuLetterCounts[i] / countedLettersSum) * 100) : 0;
  }

  const isAnswerBalanceSkewed =
    countedLettersSum >= 20 &&
    (Math.max(...qcuLetterPercents) > 45 || Math.min(...qcuLetterPercents) < 10);

  let duplicatePromptCount = 0;
  const duplicateSamples: string[] = [];
  for (const [norm, count] of seenPrompts.entries()) {
    if (count > 1) {
      duplicatePromptCount += count - 1;
      if (duplicateSamples.length < 3) {
        duplicateSamples.push(norm.slice(0, 72));
      }
    }
  }

  const lessonsMissingContentCount = lessons.filter(
    (l) => !l.driveUrl && !(l.chunkCount && l.chunkCount > 0) && !l.summaryText?.trim()
  ).length;

  const suspiciousLessonSizeCount = lessons.filter((l) => {
    if (typeof l.sizeBytes !== 'number') return false;
    return l.sizeBytes <= 0 || l.sizeBytes > MAX_REASONABLE_PDF_BYTES;
  }).length;

  return {
    totalQuestions: questions.length,
    qcuTotal,
    qcmTotal,
    qcuLetterCounts,
    qcuLetterPercents,
    isAnswerBalanceSkewed,
    qcmSingleAnswerIds,
    missingExplanationCount,
    invalidOptionOrAnswerIds,
    duplicatePromptCount,
    duplicateSamples,
    brokenModuleRefCount,
    brokenLessonRefCount,
    lessonsMissingContentCount,
    suspiciousLessonSizeCount,
  };
}

/* ── Draft → Preview → Publish (Admin only) ─────────────────────────────── */
export interface DraftQuestionItem {
  id: string;
  moduleId: string;
  moduleTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  questionType: 'QCU' | 'QCM';
  prompt: string;
  options: string[];
  correctIndices: number[];
  explanation?: string;
  source?: string;
}

export interface DraftLessonItem {
  id: string;
  moduleId: string;
  moduleTitle?: string;
  title: string;
  fileName?: string;
  contentType: 'pdf' | 'summary' | 'markdown';
  summaryExcerpt?: string;
  pageCount?: number;
  chunkCount?: number;
  driveUrl?: string;
}

export async function fetchDraftQuestions(maxDocs = 150): Promise<DraftQuestionItem[]> {
  const snap = await getDocs(
    query(collection(db, 'questions'), where('visibility', '==', 'draft'), limit(maxDocs))
  );
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      moduleId: String(data.moduleId || ''),
      moduleTitle: typeof data.moduleTitle === 'string' ? data.moduleTitle : undefined,
      lessonId: typeof data.lessonId === 'string' && data.lessonId ? data.lessonId : undefined,
      lessonTitle: typeof data.lessonTitle === 'string' ? data.lessonTitle : undefined,
      questionType: String(data.questionType || 'QCU').toUpperCase() === 'QCM' ? 'QCM' : 'QCU',
      prompt: String(data.prompt || ''),
      options: Array.isArray(data.options) ? data.options.map(String) : [],
      correctIndices: Array.isArray(data.correctIndices)
        ? data.correctIndices.map(Number).filter(Number.isFinite)
        : [],
      explanation: typeof data.explanation === 'string' ? data.explanation : undefined,
      source: typeof data.source === 'string' ? data.source : undefined,
    };
  });
}

export async function fetchDraftLessons(maxDocs = 80): Promise<DraftLessonItem[]> {
  const snap = await getDocs(
    query(collection(db, 'lessons'), where('visibility', '==', 'draft'), limit(maxDocs))
  );
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const rawType = String(data.contentType || 'summary').toLowerCase();
    const contentType: DraftLessonItem['contentType'] =
      rawType.includes('pdf') ? 'pdf' : rawType === 'markdown' || rawType === 'md' ? 'markdown' : 'summary';
    const rawSummary = typeof data.summaryText === 'string' ? data.summaryText.trim() : '';
    return {
      id: d.id,
      moduleId: String(data.moduleId || ''),
      moduleTitle: typeof data.moduleTitle === 'string' ? data.moduleTitle : undefined,
      title: String(data.title || 'Cours sans titre'),
      fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
      contentType,
      summaryExcerpt: rawSummary ? rawSummary.slice(0, 220) : undefined,
      pageCount: typeof data.pageCount === 'number' ? data.pageCount : undefined,
      chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : undefined,
      driveUrl: typeof data.driveUrl === 'string' ? data.driveUrl : undefined,
    };
  });
}

export async function updateDraftQuestion(
  questionId: string,
  updates: {
    prompt: string;
    options: string[];
    correctIndices: number[];
    explanation: string;
    moduleId?: string;
    moduleTitle?: string;
    lessonId?: string;
    lessonTitle?: string;
  },
  actor: AdminActor
): Promise<void> {
  const payload: Record<string, unknown> = {
    prompt: updates.prompt.trim().slice(0, 1500),
    options: updates.options.map((o) => o.trim()).filter(Boolean).slice(0, 8),
    correctIndices: updates.correctIndices.slice(0, 8),
    explanation: updates.explanation.replace(/[{}]/g, '').trim().slice(0, 1500),
  };
  if (updates.moduleId !== undefined) payload.moduleId = updates.moduleId;
  if (updates.moduleTitle !== undefined) payload.moduleTitle = updates.moduleTitle;
  if (updates.lessonId !== undefined) payload.lessonId = updates.lessonId;
  if (updates.lessonTitle !== undefined) payload.lessonTitle = updates.lessonTitle;

  await updateDoc(doc(db, 'questions', questionId), payload);
  await logAdminAction(actor, {
    action: 'edit_draft_question',
    entityType: 'question',
    entityId: questionId,
    summary: 'Brouillon de question modifié avant publication.',
  });
}

export async function publishDraftLessons(
  lessonIds: string[],
  actor: AdminActor
): Promise<number> {
  for (const lessonId of lessonIds) {
    try {
      const chunksSnap = await getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(400)));
      if (!chunksSnap.empty) {
        const batch = writeBatch(db);
        chunksSnap.docs.forEach((d) => batch.update(d.ref, { visibility: 'public' }));
        await batch.commit();
      }
    } catch {
      // Lesson may have no chunks (summary / Drive)
    }
    await updateDoc(doc(db, 'lessons', lessonId), {
      visibility: 'public',
      updatedAt: serverTimestamp(),
    });
  }
  await logAdminAction(actor, {
    action: 'publish_draft_lessons',
    entityType: 'lesson',
    summary: `${lessonIds.length} cours en brouillon publié(s) pour les étudiants.`,
  });
  return lessonIds.length;
}

export async function deleteDraftLesson(lessonId: string, actor: AdminActor): Promise<void> {
  try {
    const chunksSnap = await getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(400)));
    if (!chunksSnap.empty) {
      const batch = writeBatch(db);
      chunksSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Proceed deleting parent doc
  }
  await deleteDoc(doc(db, 'lessons', lessonId));
  await logAdminAction(actor, {
    action: 'delete_draft_lesson',
    entityType: 'lesson',
    entityId: lessonId,
    summary: 'Brouillon de cours supprimé avant publication.',
  });
}

export async function convertSingleAnswerQcmToQcu(
  questionIds: string[],
  actor: AdminActor
): Promise<{ fixed: number; version: number }> {
  const CHUNK = 400;
  for (let i = 0; i < questionIds.length; i += CHUNK) {
    const batch = writeBatch(db);
    questionIds.slice(i, i + CHUNK).forEach((id) => {
      batch.update(doc(db, 'questions', id), { questionType: 'QCU' });
    });
    await batch.commit();
  }
  const version = await bumpQuestionsVersion();
  await logAdminAction(actor, {
    action: 'fix_qcm_single_answer',
    entityType: 'questions_batch',
    summary: `${questionIds.length} QCM à réponse unique converti(s) en QCU.`,
  });
  return { fixed: questionIds.length, version };
}

export async function publishDraftQuestions(
  questionIds: string[],
  actor: AdminActor
): Promise<{ published: number; version: number }> {
  const CHUNK = 400;
  for (let i = 0; i < questionIds.length; i += CHUNK) {
    const batch = writeBatch(db);
    questionIds.slice(i, i + CHUNK).forEach((id) => {
      batch.update(doc(db, 'questions', id), { visibility: 'public' });
    });
    await batch.commit();
  }
  const version = await bumpQuestionsVersion();
  await logAdminAction(actor, {
    action: 'publish_drafts',
    entityType: 'questions_batch',
    summary: `${questionIds.length} brouillon(s) publié(s) pour les étudiants.`,
  });
  return { published: questionIds.length, version };
}

export async function deleteDraftQuestion(questionId: string, actor: AdminActor): Promise<void> {
  await deleteDoc(doc(db, 'questions', questionId));
  await logAdminAction(actor, {
    action: 'delete_draft',
    entityType: 'question',
    entityId: questionId,
    summary: 'Brouillon de question supprimé avant publication.',
  });
}

/* ── Student Question Reports (`question_reports`) ──────────────────────── */
export async function submitQuestionReport(params: {
  questionId: string;
  questionPrompt: string;
  moduleId?: string;
  lessonId?: string;
  reason: ReportReason;
  note?: string;
  reporterUid: string;
  reporterEmail?: string;
}): Promise<void> {
  await addDoc(collection(db, 'question_reports'), {
    questionId: params.questionId.slice(0, 180),
    questionPrompt: params.questionPrompt.slice(0, 400),
    moduleId: (params.moduleId || '').slice(0, 128),
    lessonId: (params.lessonId || '').slice(0, 128),
    reason: params.reason,
    note: (params.note || '').trim().slice(0, 400),
    reporterUid: params.reporterUid,
    reporterEmail: (params.reporterEmail || '').slice(0, 180),
    status: 'open',
    createdAt: serverTimestamp(),
  });
}

export async function fetchQuestionReports(maxDocs = 40): Promise<QuestionReportRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'question_reports'), orderBy('createdAt', 'desc'), limit(maxDocs))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const reasonRaw = String(data.reason || 'other');
      const reason: ReportReason =
        reasonRaw in REPORT_REASON_LABELS ? (reasonRaw as ReportReason) : 'other';
      return {
        id: d.id,
        questionId: String(data.questionId || ''),
        questionPrompt: String(data.questionPrompt || ''),
        moduleId: typeof data.moduleId === 'string' ? data.moduleId : undefined,
        lessonId: typeof data.lessonId === 'string' ? data.lessonId : undefined,
        reason,
        note: String(data.note || ''),
        reporterUid: String(data.reporterUid || ''),
        reporterEmail: String(data.reporterEmail || ''),
        status: data.status === 'resolved' ? 'resolved' : 'open',
        createdAt: data.createdAt,
      };
    });
  } catch {
    return [];
  }
}

export async function updateQuestionReportStatus(
  reportId: string,
  status: 'open' | 'resolved',
  actor: AdminActor
): Promise<void> {
  await updateDoc(doc(db, 'question_reports', reportId), { status });
  await logAdminAction(actor, {
    action: status === 'resolved' ? 'resolve_report' : 'reopen_report',
    entityType: 'question_report',
    entityId: reportId,
    summary:
      status === 'resolved'
        ? 'Signalement étudiant marqué comme résolu.'
        : 'Signalement étudiant rouvert.',
  });
}

export async function deleteQuestionReport(reportId: string, actor: AdminActor): Promise<void> {
  await deleteDoc(doc(db, 'question_reports', reportId));
  await logAdminAction(actor, {
    action: 'delete_report',
    entityType: 'question_report',
    entityId: reportId,
    summary: 'Signalement étudiant supprimé.',
  });
}
