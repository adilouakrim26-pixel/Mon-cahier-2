import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { writeCachedPdfBytes } from './localCache';
import { extractMeaningfulTokens } from './questionQuality';
import type { ContentType, UserProfile } from '../types';
import { computeInitials, safeStringArray, safeText } from './sanitize';

export interface AppUpdateConfig {
  versionCode: number;
  versionName: string;
  message: string;
  url: string;
  enabled: boolean;
  updatedAt?: unknown;
}

const PDF_BASE64_CHUNK_CHARS = 500_000; // safely below Firestore 1 MiB doc limit

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true; // empty allowed
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const DEFAULT_IPS1_MODULES = [
  {
    id: 'ips1_anatomie',
    code: '01 · IPS1',
    title: 'Anatomie et physiologie humaine',
    shortTitle: 'Anatomie',
    subtitle: 'Systèmes, organes et fonctions vitales',
    keywords: ['anatomie', 'physiologie', 'coeur', 'nerveux', 'respiratoire', 'digestif', 'os', 'muscle', 'sens'],
    sortOrder: 1,
  },
  {
    id: 'ips1_soins_inf',
    code: '02 · IPS1',
    title: 'Introduction aux sciences infirmières : Histoire et philosophie',
    shortTitle: 'Soins inf.',
    subtitle: 'Origines, éthique et rôle infirmier',
    keywords: ['soins', 'infirmier', 'histoire', 'philosophie', 'nightingale', 'deontologie', 'ethique'],
    sortOrder: 2,
  },
  {
    id: 'ips1_methodo',
    code: '03 · IPS1',
    title: 'Méthodologie de travail universitaire et préparation aux examens',
    shortTitle: 'Méthodo',
    subtitle: 'Organisation, prise de notes et recherche',
    keywords: ['methodologie', 'mtu', 'travail', 'universitaire', 'apprentissage', 'examen', 'memoire'],
    sortOrder: 3,
  },
  {
    id: 'ips1_psycho',
    code: '04 · IPS1',
    title: 'Psychologie et sociologie de la santé',
    shortTitle: 'Psycho',
    subtitle: 'Relation soignant-soigné et communication',
    keywords: ['psychologie', 'sociologie', 'communication', 'stress', 'patient', 'relation', 'dev'],
    sortOrder: 4,
  },
  {
    id: 'ips1_sante_pub',
    code: '05 · IPS1',
    title: 'Santé publique et épidémiologie',
    shortTitle: 'Santé pub.',
    subtitle: 'Prévention, indicateurs et système de santé',
    keywords: ['sante', 'publique', 'epidemiologie', 'prevention', 'oms', 'demographie', 'hygiene'],
    sortOrder: 5,
  },
  {
    id: 'ips1_biologie',
    code: '06 · IPS1',
    title: 'Biologie cellulaire, microbiologie et biochimie',
    shortTitle: 'Biologie',
    subtitle: 'Cellule, agents pathogènes et métabolisme',
    keywords: ['biologie', 'cellule', 'microbiologie', 'bacterie', 'virus', 'biochimie', 'adn', 'immuno'],
    sortOrder: 6,
  },
  {
    id: 'ips1_semiologie',
    code: '07 · IPS1',
    title: 'Sémiologie médicale et constantes vitales',
    shortTitle: 'Sémiologie',
    subtitle: 'Signes cliniques, examen et paramètres',
    keywords: ['semiologie', 'signe', 'symptome', 'constantes', 'fievre', 'douleur', 'tension', 'pouls'],
    sortOrder: 7,
  },
];

export async function seedDefaultModules(adminUid: string): Promise<number> {
  const batch = writeBatch(db);
  for (const mod of DEFAULT_IPS1_MODULES) {
    batch.set(
      doc(db, 'modules', mod.id),
      {
        code: mod.code,
        title: mod.title,
        shortTitle: mod.shortTitle,
        subtitle: mod.subtitle,
        keywords: mod.keywords,
        sortOrder: mod.sortOrder,
        visibility: 'public',
        createdBy: adminUid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
  await batch.commit();
  return DEFAULT_IPS1_MODULES.length;
}

export async function bumpQuestionsVersion(): Promise<number> {
  const version = Date.now();
  await setDoc(
    doc(db, 'app_config', 'sync'),
    {
      questionsVersion: version,
      visibility: 'public',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return version;
}

export async function bumpMetadataVersion(): Promise<number> {
  const version = Date.now();
  await setDoc(
    doc(db, 'app_config', 'sync'),
    {
      metadataVersion: version,
      visibility: 'public',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return version;
}

export async function uploadCourseLesson(params: {
  moduleId: string;
  moduleTitle: string;
  title: string;
  fileName: string;
  contentType: ContentType;
  summaryText?: string;
  pdfBytes?: Uint8Array;
  driveUrl?: string;
  pageCount?: number;
  createdByUid: string;
  visibility?: 'public' | 'draft';
  existingLessonId?: string;
}): Promise<string> {
  const visibility: 'public' | 'draft' = params.visibility === 'public' ? 'public' : 'draft';
  const keywords = Array.from(extractMeaningfulTokens(`${params.title} ${params.fileName}`, 3)).slice(0, 16);

  let chunkCount = 0;
  let sizeBytes = 0;
  const b64Chunks: string[] = [];

  if (params.pdfBytes && params.pdfBytes.byteLength > 0) {
    sizeBytes = params.pdfBytes.byteLength;
    const fullB64 = bytesToBase64(params.pdfBytes);
    for (let i = 0; i < fullB64.length; i += PDF_BASE64_CHUNK_CHARS) {
      b64Chunks.push(fullB64.slice(i, i + PDF_BASE64_CHUNK_CHARS));
    }
    chunkCount = b64Chunks.length;
  }

  // Update existing lesson content cleanly without renaming or creating a duplicate
  if (params.existingLessonId) {
    const lessonId = params.existingLessonId;
    const updatePayload: Record<string, unknown> = {
      moduleId: params.moduleId,
      moduleTitle: params.moduleTitle,
      fileName: params.fileName.trim().slice(0, 220),
      contentType: params.contentType,
      updatedAt: serverTimestamp(),
    };
    if (params.summaryText && params.summaryText.trim()) {
      updatePayload.summaryText = params.summaryText.trim();
    }
    if (params.driveUrl) {
      updatePayload.driveUrl = params.driveUrl.trim();
      updatePayload.sourceType = 'drive';
    } else if (chunkCount > 0) {
      // Remove previous chunks before writing new PDF chunks
      try {
        const oldChunks = await getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(400)));
        if (!oldChunks.empty) {
          const delBatch = writeBatch(db);
          oldChunks.docs.forEach((d) => delBatch.delete(d.ref));
          await delBatch.commit();
        }
      } catch {
        // Proceed with overwrite
      }
      updatePayload.chunkCount = chunkCount;
      updatePayload.sizeBytes = sizeBytes;
      updatePayload.sourceType = 'chunks';
      for (let i = 0; i < b64Chunks.length; i++) {
        const chunkId = `chunk_${String(i).padStart(4, '0')}`;
        await setDoc(doc(db, 'lessons', lessonId, 'chunks', chunkId), {
          index: i,
          data: b64Chunks[i],
          visibility,
        });
      }
      if (params.pdfBytes) {
        await writeCachedPdfBytes(lessonId, params.pdfBytes);
      }
    }
    if (params.pageCount && params.pageCount > 0) {
      updatePayload.pageCount = params.pageCount;
    }
    await updateDoc(doc(db, 'lessons', lessonId), updatePayload);
    return lessonId;
  }

  const payload: Record<string, unknown> = {
    moduleId: params.moduleId,
    moduleTitle: params.moduleTitle,
    title: params.title.trim().slice(0, 220),
    fileName: params.fileName.trim().slice(0, 220),
    contentType: params.contentType,
    summaryText: (params.summaryText || '').trim(),
    keywords,
    visibility,
    createdBy: params.createdByUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.driveUrl) {
    payload.driveUrl = params.driveUrl.trim();
    payload.sourceType = 'drive';
  } else if (chunkCount > 0) {
    payload.chunkCount = chunkCount;
    payload.sizeBytes = sizeBytes;
    payload.sourceType = 'chunks';
  } else {
    payload.sourceType = 'text';
  }

  if (params.pageCount && params.pageCount > 0) {
    payload.pageCount = params.pageCount;
  }

  const lessonRef = await addDoc(collection(db, 'lessons'), payload);

  // Upload PDF chunks safely into lessons/{lessonId}/chunks with matching visibility
  if (b64Chunks.length > 0 && params.pdfBytes) {
    for (let i = 0; i < b64Chunks.length; i++) {
      const chunkId = `chunk_${String(i).padStart(4, '0')}`;
      await setDoc(doc(db, 'lessons', lessonRef.id, 'chunks', chunkId), {
        index: i,
        data: b64Chunks[i],
        visibility,
      });
    }
    await writeCachedPdfBytes(lessonRef.id, params.pdfBytes);
  }

  return lessonRef.id;
}

export async function updateLessonModule(
  lessonId: string,
  moduleId: string,
  moduleTitle: string
): Promise<void> {
  await updateDoc(doc(db, 'lessons', lessonId), {
    moduleId,
    moduleTitle,
    updatedAt: serverTimestamp(),
  });
  await bumpMetadataVersion().catch(() => undefined);
}

export async function renameLessonTitle(lessonId: string, nextTitle: string): Promise<void> {
  const clean = nextTitle.trim().slice(0, 220);
  if (!clean) return;
  await updateDoc(doc(db, 'lessons', lessonId), {
    title: clean,
    manualTitle: true,
    updatedAt: serverTimestamp(),
  });
  await bumpMetadataVersion().catch(() => undefined);
}

export async function renameModuleTitle(moduleId: string, nextTitle: string): Promise<void> {
  const clean = nextTitle.trim().slice(0, 220);
  if (!clean) return;
  await updateDoc(doc(db, 'modules', moduleId), {
    title: clean,
    updatedAt: serverTimestamp(),
  });
  await bumpMetadataVersion().catch(() => undefined);
}

export async function saveModulesOrder(orderedModuleIds: string[]): Promise<void> {
  if (orderedModuleIds.length === 0) return;
  const CHUNK = 400;
  for (let i = 0; i < orderedModuleIds.length; i += CHUNK) {
    const slice = orderedModuleIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((moduleId, offset) => {
      batch.update(doc(db, 'modules', moduleId), {
        sortOrder: i + offset + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
  await bumpMetadataVersion().catch(() => undefined);
}

export async function saveLessonsOrder(orderedLessonIds: string[]): Promise<void> {
  if (orderedLessonIds.length === 0) return;
  const CHUNK = 400;
  for (let i = 0; i < orderedLessonIds.length; i += CHUNK) {
    const slice = orderedLessonIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    slice.forEach((lessonId, offset) => {
      batch.update(doc(db, 'lessons', lessonId), {
        sortOrder: i + offset + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
  await bumpMetadataVersion().catch(() => undefined);
}

export async function deleteModuleById(moduleId: string): Promise<void> {
  await deleteDoc(doc(db, 'modules', moduleId));
  await bumpMetadataVersion().catch(() => undefined);
}

export async function deleteLessonWithChunks(lessonId: string): Promise<void> {
  try {
    const chunksSnap = await getDocs(query(collection(db, 'lessons', lessonId, 'chunks'), limit(400)));
    if (!chunksSnap.empty) {
      const batch = writeBatch(db);
      chunksSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Continue deleting parent doc cleanly
  }
  await deleteDoc(doc(db, 'lessons', lessonId));
  await bumpMetadataVersion().catch(() => undefined);
}

export async function createMockExam(params: {
  title: string;
  moduleId: string;
  moduleTitle: string;
  durationMinutes: number;
  questionIds: string[];
  createdByUid: string;
}): Promise<string> {
  const ref = await addDoc(collection(db, 'exams'), {
    title: params.title.trim().slice(0, 180),
    moduleId: params.moduleId,
    moduleTitle: params.moduleTitle,
    durationMinutes: Math.max(5, Math.min(240, Math.round(params.durationMinutes))),
    questionCount: params.questionIds.length,
    questionIds: params.questionIds,
    status: 'live',
    scheduledAtMs: Date.now(),
    visibility: 'public',
    createdBy: params.createdByUid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteExamById(examId: string): Promise<void> {
  await deleteDoc(doc(db, 'exams', examId));
}

export async function deleteQuestionsByModule(moduleId: string): Promise<{ deleted: number; version: number }> {
  const snap = await getDocs(
    query(
      collection(db, 'questions'),
      where('visibility', '==', 'public'),
      where('moduleId', '==', moduleId),
      limit(3000)
    )
  );
  const docs = snap.docs;
  const CHUNK = 400;
  for (let i = 0; i < docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    docs.slice(i, i + CHUNK).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  const version = await bumpQuestionsVersion();
  return { deleted: docs.length, version };
}

export async function deleteAllQuestions(): Promise<{ deleted: number; version: number }> {
  const snap = await getDocs(
    query(collection(db, 'questions'), where('visibility', '==', 'public'), limit(3500))
  );
  const docs = snap.docs;
  const CHUNK = 400;
  for (let i = 0; i < docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    docs.slice(i, i + CHUNK).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  const version = await bumpQuestionsVersion();
  return { deleted: docs.length, version };
}

export async function updatePublishedQuestion(
  questionId: string,
  updates: {
    prompt?: string;
    options?: string[];
    correctIndices?: number[];
    explanation?: string;
    moduleId?: string;
    moduleTitle?: string;
    lessonId?: string;
    lessonTitle?: string;
  }
): Promise<number> {
  const payload: Record<string, unknown> = {};
  if (typeof updates.prompt === 'string') {
    payload.prompt = updates.prompt.trim().slice(0, 1500);
  }
  if (Array.isArray(updates.options)) {
    payload.options = updates.options.map((o) => o.trim()).filter(Boolean).slice(0, 8);
  }
  if (Array.isArray(updates.correctIndices)) {
    payload.correctIndices = updates.correctIndices.slice(0, 8);
  }
  if (typeof updates.explanation === 'string') {
    payload.explanation = updates.explanation.replace(/[{}]/g, '').trim().slice(0, 1500);
  }
  if (updates.moduleId !== undefined) payload.moduleId = updates.moduleId;
  if (updates.moduleTitle !== undefined) payload.moduleTitle = updates.moduleTitle;
  if (updates.lessonId !== undefined) payload.lessonId = updates.lessonId;
  if (updates.lessonTitle !== undefined) payload.lessonTitle = updates.lessonTitle;

  await updateDoc(doc(db, 'questions', questionId), payload);
  return bumpQuestionsVersion();
}

export async function deletePublishedQuestion(questionId: string): Promise<number> {
  await deleteDoc(doc(db, 'questions', questionId));
  return bumpQuestionsVersion();
}

export async function fetchAllUsersForAdmin(): Promise<UserProfile[]> {
  const snap = await getDocs(query(collection(db, 'users'), limit(300)));
  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      const email = safeText(data.email);
      const displayName = safeText(data.displayName, email.split('@')[0] || 'Étudiant');
      return {
        userId: d.id,
        displayName,
        initials: safeText(data.initials, computeInitials(displayName, email)),
        email,
        track: safeText(data.track, 'IPS1'),
        completedLessonIds: safeStringArray(data.completedLessonIds),
        lastDevice: safeText(data.lastDevice) || undefined,
        devices: safeStringArray(data.devices),
        totalTimeSec:
          typeof data.totalTimeSec === 'number' && Number.isFinite(data.totalTimeSec)
            ? Math.max(0, Math.floor(data.totalTimeSec))
            : 0,
        quizCount:
          typeof data.quizCount === 'number' && Number.isFinite(data.quizCount)
            ? Math.max(0, Math.floor(data.quizCount))
            : 0,
        lastActiveAt: data.lastActiveAt || data.updatedAt,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
}

export async function deleteUserProfile(userId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', userId));
}

export async function fetchAppUpdateConfig(): Promise<AppUpdateConfig> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'update'));
    if (!snap.exists()) {
      return {
        versionCode: 1,
        versionName: '',
        message: '',
        url: '',
        enabled: false,
      };
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      versionCode: typeof d.versionCode === 'number' ? d.versionCode : Number(d.versionCode) || 1,
      versionName: safeText(d.versionName),
      message: safeText(d.message),
      url: safeText(d.url),
      enabled: Boolean(d.enabled),
      updatedAt: d.updatedAt,
    };
  } catch {
    return {
      versionCode: 1,
      versionName: '',
      message: '',
      url: '',
      enabled: false,
    };
  }
}

export async function saveAppUpdateConfig(cfg: AppUpdateConfig): Promise<void> {
  if (!isValidHttpsUrl(cfg.url)) {
    throw new Error('Le lien doit commencer par https:// (ou être vide).');
  }
  await setDoc(
    doc(db, 'app_config', 'update'),
    {
      versionCode: Math.max(1, Math.round(cfg.versionCode || 1)),
      versionName: cfg.versionName.trim().slice(0, 40),
      message: cfg.message.trim().slice(0, 500),
      url: cfg.url.trim(),
      enabled: cfg.enabled,
      visibility: 'public',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
