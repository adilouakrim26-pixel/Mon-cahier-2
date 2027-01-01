import JSZip from 'jszip';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { bumpQuestionsVersion } from './adminOps';

export interface AdminActor {
  uid: string;
  email: string;
}

export interface AdminAuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: unknown;
}

export interface TrashEntry {
  id: string;
  entityType: 'module' | 'lesson' | 'questions_batch';
  originalId?: string;
  title: string;
  itemCount: number;
  payloadJson: string;
  deletedByUid: string;
  deletedByEmail: string;
  deletedAt?: unknown;
}

export interface BackupCounts {
  modules: number;
  lessons: number;
  questions: number;
  quizzes: number;
  exams: number;
  users: number;
}

export interface BackupMeta {
  status: 'ok' | 'error' | 'never';
  lastBackupAtMs: number | null;
  lastBackupBy: string;
  counts?: BackupCounts;
  lastError?: string;
}

export interface ParsedBackupBundle {
  exportedAt: string;
  counts: BackupCounts;
  modules: Array<{ id: string; data: Record<string, unknown> }>;
  lessons: Array<{ id: string; data: Record<string, unknown> }>;
  questions: Array<{ id: string; data: Record<string, unknown> }>;
  quizzes: Array<{ id: string; data: Record<string, unknown> }>;
  exams: Array<{ id: string; data: Record<string, unknown> }>;
  warnings: string[];
}

const MAX_TRASH_JSON_CHARS = 820_000;

/* ── 1) Admin Audit Log ─────────────────────────────────────────────────── */
export async function logAdminAction(
  actor: AdminActor,
  params: {
    action: string;
    entityType: string;
    entityId?: string;
    summary: string;
  }
): Promise<void> {
  try {
    await addDoc(collection(db, 'admin_audit'), {
      action: params.action.slice(0, 64),
      entityType: params.entityType.slice(0, 64),
      entityId: (params.entityId || '').slice(0, 180),
      summary: params.summary.slice(0, 400),
      actorUid: actor.uid,
      actorEmail: (actor.email || '').slice(0, 180),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking so logging never interrupts urgent admin operations
    console.warn('Admin audit log skipped:', err);
  }
}

export async function fetchAdminAuditLogs(maxEntries = 25): Promise<AdminAuditEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'admin_audit'), orderBy('createdAt', 'desc'), limit(maxEntries))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        action: String(data.action || ''),
        entityType: String(data.entityType || ''),
        entityId: typeof data.entityId === 'string' ? data.entityId : undefined,
        summary: String(data.summary || ''),
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        createdAt: data.createdAt,
      };
    });
  } catch {
    return [];
  }
}

/* ── 2) Soft-Delete Trash & Restore ─────────────────────────────────────── */
export async function fetchTrashItems(maxEntries = 30): Promise<TrashEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'trash'), orderBy('deletedAt', 'desc'), limit(maxEntries))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        entityType:
          data.entityType === 'module' || data.entityType === 'questions_batch'
            ? data.entityType
            : 'lesson',
        originalId: typeof data.originalId === 'string' ? data.originalId : undefined,
        title: String(data.title || 'Élément supprimé'),
        itemCount: typeof data.itemCount === 'number' ? data.itemCount : 1,
        payloadJson: String(data.payloadJson || '{}'),
        deletedByUid: String(data.deletedByUid || ''),
        deletedByEmail: String(data.deletedByEmail || ''),
        deletedAt: data.deletedAt,
      };
    });
  } catch {
    return [];
  }
}

export async function softDeleteLessonWithTrash(
  lessonId: string,
  lessonTitle: string,
  actor: AdminActor
): Promise<{ savedToTrash: boolean }> {
  let savedToTrash = false;
  try {
    const lessonSnap = await getDoc(doc(db, 'lessons', lessonId));
    if (lessonSnap.exists()) {
      const rawData = lessonSnap.data() as Record<string, unknown>;
      const payload = JSON.stringify({ id: lessonId, data: rawData });
      if (payload.length <= MAX_TRASH_JSON_CHARS) {
        await addDoc(collection(db, 'trash'), {
          entityType: 'lesson',
          originalId: lessonId,
          title: lessonTitle.slice(0, 240),
          itemCount: 1,
          payloadJson: payload,
          deletedByUid: actor.uid,
          deletedByEmail: actor.email.slice(0, 180),
          deletedAt: serverTimestamp(),
        });
        savedToTrash = true;
      }
    }
  } catch (err) {
    console.warn('Trash snapshot skipped for lesson:', err);
  }

  // Delete chunks + parent doc cleanly
  try {
    const chunksSnap = await getDocs(
      query(collection(db, 'lessons', lessonId, 'chunks'), limit(400))
    );
    if (!chunksSnap.empty) {
      const batch = writeBatch(db);
      chunksSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // continue deleting parent
  }
  await deleteDoc(doc(db, 'lessons', lessonId));

  await logAdminAction(actor, {
    action: 'delete',
    entityType: 'lesson',
    entityId: lessonId,
    summary: savedToTrash
      ? `Leçon « ${lessonTitle} » déplacée dans la corbeille.`
      : `Leçon « ${lessonTitle} » supprimée (snapshot trop volumineux).`,
  });

  return { savedToTrash };
}

export async function softDeleteModuleQuestionsWithTrash(
  moduleId: string,
  moduleLabel: string,
  actor: AdminActor
): Promise<{ deleted: number; savedToTrash: boolean; version: number }> {
  const snap = await getDocs(
    query(
      collection(db, 'questions'),
      where('visibility', '==', 'public'),
      where('moduleId', '==', moduleId),
      limit(3000)
    )
  );
  const docs = snap.docs;
  let savedToTrash = false;

  if (docs.length > 0) {
    const serialized = docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    const payload = JSON.stringify({ items: serialized });
    if (payload.length <= MAX_TRASH_JSON_CHARS) {
      try {
        await addDoc(collection(db, 'trash'), {
          entityType: 'questions_batch',
          originalId: moduleId,
          title: `${moduleLabel} (${docs.length} Q)`.slice(0, 240),
          itemCount: docs.length,
          payloadJson: payload,
          deletedByUid: actor.uid,
          deletedByEmail: actor.email.slice(0, 180),
          deletedAt: serverTimestamp(),
        });
        savedToTrash = true;
      } catch (err) {
        console.warn('Trash snapshot skipped for questions batch:', err);
      }
    }
  }

  const CHUNK = 400;
  for (let i = 0; i < docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    docs.slice(i, i + CHUNK).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  const version = await bumpQuestionsVersion();

  await logAdminAction(actor, {
    action: 'delete',
    entityType: 'questions_batch',
    entityId: moduleId,
    summary: `${docs.length} question(s) supprimée(s) de ${moduleLabel}${
      savedToTrash ? ' (corbeille)' : ' (sans snapshot — exportez un backup)'
    }.`,
  });

  return { deleted: docs.length, savedToTrash, version };
}

export async function restoreTrashEntry(
  entry: TrashEntry,
  actor: AdminActor
): Promise<{ restoredCount: number }> {
  const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
  let restoredCount = 0;

  if (entry.entityType === 'lesson' && typeof parsed.id === 'string' && parsed.data) {
    const data = parsed.data as Record<string, unknown>;
    await setDoc(
      doc(db, 'lessons', parsed.id),
      { ...data, updatedAt: serverTimestamp() },
      { merge: true }
    );
    restoredCount = 1;
  } else if (entry.entityType === 'module' && typeof parsed.id === 'string' && parsed.data) {
    const data = parsed.data as Record<string, unknown>;
    await setDoc(
      doc(db, 'modules', parsed.id),
      { ...data, updatedAt: serverTimestamp() },
      { merge: true }
    );
    restoredCount = 1;
  } else if (entry.entityType === 'questions_batch' && Array.isArray(parsed.items)) {
    const items = parsed.items as Array<{ id: string; data: Record<string, unknown> }>;
    const CHUNK = 400;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = writeBatch(db);
      items.slice(i, i + CHUNK).forEach((item) => {
        if (!item?.id || !item?.data) return;
        batch.set(doc(db, 'questions', item.id), item.data, { merge: true });
      });
      await batch.commit();
    }
    restoredCount = items.length;
    await bumpQuestionsVersion();
  } else {
    throw new Error('Format de sauvegarde invalide pour cet élément.');
  }

  await deleteDoc(doc(db, 'trash', entry.id));

  await logAdminAction(actor, {
    action: 'restore',
    entityType: entry.entityType,
    entityId: entry.originalId || entry.id,
    summary: `Restauration de « ${entry.title} » (${restoredCount} élément(s)).`,
  });

  return { restoredCount };
}

export async function purgeTrashEntry(entry: TrashEntry, actor: AdminActor): Promise<void> {
  await deleteDoc(doc(db, 'trash', entry.id));
  await logAdminAction(actor, {
    action: 'purge',
    entityType: entry.entityType,
    entityId: entry.originalId || entry.id,
    summary: `Suppression définitive depuis la corbeille : « ${entry.title} ».`,
  });
}

/* ── 3) Full Backup Export (ZIP) & Validated Restore ────────────────────── */
function stripTimestamps(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (
      v &&
      typeof v === 'object' &&
      'seconds' in v &&
      typeof (v as { seconds: number }).seconds === 'number'
    ) {
      out[k] = { __tsSeconds: (v as { seconds: number }).seconds };
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function fetchBackupMeta(): Promise<BackupMeta> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'backup_meta'));
    if (!snap.exists()) {
      return { status: 'never', lastBackupAtMs: null, lastBackupBy: '' };
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      status: d.status === 'error' ? 'error' : d.status === 'ok' ? 'ok' : 'never',
      lastBackupAtMs: typeof d.lastBackupAtMs === 'number' ? d.lastBackupAtMs : null,
      lastBackupBy: typeof d.lastBackupBy === 'string' ? d.lastBackupBy : '',
      counts:
        d.counts && typeof d.counts === 'object' ? (d.counts as BackupCounts) : undefined,
      lastError: typeof d.lastError === 'string' ? d.lastError : undefined,
    };
  } catch {
    return { status: 'never', lastBackupAtMs: null, lastBackupBy: '' };
  }
}

export async function exportFullBackupZip(actor: AdminActor): Promise<BackupMeta> {
  const nowMs = Date.now();
  try {
    const [modSnap, lesSnap, qSnap, quizSnap, examSnap, userSnap] = await Promise.all([
      getDocs(query(collection(db, 'modules'), limit(300))),
      getDocs(query(collection(db, 'lessons'), limit(600))),
      getDocs(query(collection(db, 'questions'), limit(3500))),
      getDocs(query(collection(db, 'quizzes'), limit(400))),
      getDocs(query(collection(db, 'exams'), limit(200))),
      getDocs(query(collection(db, 'users'), limit(500))),
    ]);

    const pack = (docs: typeof modSnap.docs) =>
      docs.map((d) => ({
        id: d.id,
        data: stripTimestamps(d.data() as Record<string, unknown>),
      }));

    const modules = pack(modSnap.docs);
    const lessons = pack(lesSnap.docs);
    const questions = pack(qSnap.docs);
    const quizzes = pack(quizSnap.docs);
    const exams = pack(examSnap.docs);
    const users = pack(userSnap.docs);

    const counts: BackupCounts = {
      modules: modules.length,
      lessons: lessons.length,
      questions: questions.length,
      quizzes: quizzes.length,
      exams: exams.length,
      users: users.length,
    };

    const manifest = {
      app: 'Mon Cahier IPS1',
      formatVersion: 1,
      exportedAt: new Date(nowMs).toISOString(),
      exportedBy: actor.email,
      counts,
      note: 'Les morceaux binaires PDF (chunks) sont exclus pour garder l’archive rapide.',
    };

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    zip.file('modules.json', JSON.stringify(modules));
    zip.file('lessons.json', JSON.stringify(lessons));
    zip.file('questions.json', JSON.stringify(questions));
    zip.file('quizzes.json', JSON.stringify(quizzes));
    zip.file('exams.json', JSON.stringify(exams));
    zip.file('users.json', JSON.stringify(users));

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const dateTag = new Date(nowMs).toISOString().slice(0, 10);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mon-cahier-backup-${dateTag}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);

    const meta: BackupMeta = {
      status: 'ok',
      lastBackupAtMs: nowMs,
      lastBackupBy: actor.email,
      counts,
    };

    await setDoc(
      doc(db, 'app_config', 'backup_meta'),
      {
        status: 'ok',
        lastBackupAtMs: nowMs,
        lastBackupBy: actor.email,
        counts,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await logAdminAction(actor, {
      action: 'backup_export',
      entityType: 'backup',
      summary: `Export ZIP réussi (${counts.modules} modules, ${counts.lessons} cours, ${counts.questions} Q).`,
    });

    return meta;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Erreur export sauvegarde';
    try {
      await setDoc(
        doc(db, 'app_config', 'backup_meta'),
        {
          status: 'error',
          lastError: errMsg.slice(0, 220),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // ignore meta write error
    }
    throw new Error(errMsg);
  }
}

function normalizeCollectionArray(raw: unknown): Array<{ id: string; data: Record<string, unknown> }> {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (x): x is { id: string; data: Record<string, unknown> } =>
      Boolean(
        x &&
          typeof x === 'object' &&
          typeof (x as { id?: unknown }).id === 'string' &&
          (x as { id: string }).id.trim().length > 0 &&
          (x as { data?: unknown }).data &&
          typeof (x as { data: unknown }).data === 'object'
      )
  );
}

export async function parseBackupArchive(file: File): Promise<ParsedBackupBundle> {
  const warnings: string[] = [];
  if (file.size > 30 * 1024 * 1024) {
    throw new Error('Fichier de sauvegarde trop volumineux (> 30 Mo).');
  }

  let modulesRaw: unknown = [];
  let lessonsRaw: unknown = [];
  let questionsRaw: unknown = [];
  let quizzesRaw: unknown = [];
  let examsRaw: unknown = [];
  let exportedAt = '';

  if (file.name.toLowerCase().endsWith('.zip')) {
    const zip = await JSZip.loadAsync(file);
    const readPart = async (name: string): Promise<unknown> => {
      const f = zip.file(name);
      if (!f) return [];
      const text = await f.async('string');
      return JSON.parse(text);
    };
    const manifest = (await readPart('manifest.json')) as { exportedAt?: string; note?: string };
    exportedAt = typeof manifest?.exportedAt === 'string' ? manifest.exportedAt : '';
    if (manifest?.note) warnings.push(manifest.note);

    modulesRaw = await readPart('modules.json');
    lessonsRaw = await readPart('lessons.json');
    questionsRaw = await readPart('questions.json');
    quizzesRaw = await readPart('quizzes.json');
    examsRaw = await readPart('exams.json');
  } else if (file.name.toLowerCase().endsWith('.json')) {
    const text = await file.text();
    const obj = JSON.parse(text) as Record<string, unknown>;
    exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : '';
    modulesRaw = obj.modules;
    lessonsRaw = obj.lessons;
    questionsRaw = obj.questions;
    quizzesRaw = obj.quizzes;
    examsRaw = obj.exams;
  } else {
    throw new Error('Format non supporté. Choisissez un fichier .zip ou .json exporté depuis Admin.');
  }

  const modules = normalizeCollectionArray(modulesRaw);
  const lessons = normalizeCollectionArray(lessonsRaw);
  const questions = normalizeCollectionArray(questionsRaw);
  const quizzes = normalizeCollectionArray(quizzesRaw);
  const exams = normalizeCollectionArray(examsRaw);

  const total = modules.length + lessons.length + questions.length + quizzes.length + exams.length;
  if (total === 0) {
    throw new Error('Cette archive ne contient aucune donnée restaurable.');
  }

  return {
    exportedAt,
    counts: {
      modules: modules.length,
      lessons: lessons.length,
      questions: questions.length,
      quizzes: quizzes.length,
      exams: exams.length,
      users: 0,
    },
    modules,
    lessons,
    questions,
    quizzes,
    exams,
    warnings,
  };
}

function reviveTimestamps(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (
      v &&
      typeof v === 'object' &&
      '__tsSeconds' in v &&
      typeof (v as { __tsSeconds: number }).__tsSeconds === 'number'
    ) {
      out[k] = serverTimestamp();
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function restoreFromParsedBackup(
  bundle: ParsedBackupBundle,
  actor: AdminActor
): Promise<{ restoredDocs: number }> {
  let restoredDocs = 0;
  const writeCollection = async (
    colName: string,
    items: Array<{ id: string; data: Record<string, unknown> }>
  ) => {
    const CHUNK = 400;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = writeBatch(db);
      items.slice(i, i + CHUNK).forEach((item) => {
        batch.set(doc(db, colName, item.id), reviveTimestamps(item.data), { merge: true });
      });
      await batch.commit();
      restoredDocs += Math.min(CHUNK, items.length - i);
    }
  };

  await writeCollection('modules', bundle.modules);
  await writeCollection('lessons', bundle.lessons);
  await writeCollection('questions', bundle.questions);
  await writeCollection('quizzes', bundle.quizzes);
  await writeCollection('exams', bundle.exams);

  if (bundle.questions.length > 0) {
    await bumpQuestionsVersion();
  }

  await logAdminAction(actor, {
    action: 'backup_restore',
    entityType: 'backup',
    summary: `Restauration fusionnée (${bundle.counts.modules} modules, ${bundle.counts.lessons} cours, ${bundle.counts.questions} Q).`,
  });

  return { restoredDocs };
}
