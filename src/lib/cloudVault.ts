import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase.ts';

export type VaultRecordKind =
  | 'school'
  | 'user'
  | 'class'
  | 'section'
  | 'post'
  | 'savedPost'
  | 'homeworkSubmission'
  | 'homeworkCheck'
  | 'readReceipt'
  | 'exam'
  | 'calendarEvent'
  | 'poll'
  | 'libraryFile'
  | 'grade'
  | 'gradeAuditLog'
  | 'attendance'
  | 'behaviorNote'
  | 'directMessage'
  | 'schedule'
  | 'notification'
  | 'tuitionAccount'
  | 'tuitionPayment'
  | 'tuitionDiscount';

export interface ClientVaultSnapshot {
  version: 1;
  scopeSchoolId: string | null;
  vaultKey: string;
  revision: number;
  exportedAt: string;
  schools: Array<Record<string, unknown> & { id: string }>;
  users: Array<Record<string, unknown> & { id: string }>;
  classes: Array<Record<string, unknown> & { id: string }>;
  sections: Array<Record<string, unknown> & { id: string }>;
  posts: Array<Record<string, unknown> & { id: string }>;
  savedPosts: Array<Record<string, unknown> & { id: string }>;
  homeworkSubmissions: Array<Record<string, unknown> & { id: string }>;
  homeworkChecks?: Array<Record<string, unknown> & { id: string }>;
  readReceipts: Array<Record<string, unknown> & { id: string }>;
  exams: Array<Record<string, unknown> & { id: string }>;
  calendarEvents: Array<Record<string, unknown> & { id: string }>;
  polls: Array<Record<string, unknown> & { id: string }>;
  libraryFiles: Array<Record<string, unknown> & { id: string }>;
  grades: Array<Record<string, unknown> & { id: string }>;
  gradeAuditLogs: Array<Record<string, unknown> & { id: string }>;
  attendance: Array<Record<string, unknown> & { id: string }>;
  behaviorNotes: Array<Record<string, unknown> & { id: string }>;
  directMessages: Array<Record<string, unknown> & { id: string }>;
  schedules: Array<Record<string, unknown> & { id: string }>;
  notifications: Array<Record<string, unknown> & { id: string }>;
  tuitionAccounts: Array<Record<string, unknown> & { id: string }>;
  tuitionPayments: Array<Record<string, unknown> & { id: string }>;
  tuitionDiscounts?: Array<Record<string, unknown> & { id: string }>;
  schoolReceiptSeq?: Record<string, number>;
}

const KIND_TO_COLLECTION_KEY: Array<{
  kind: VaultRecordKind;
  key: keyof Omit<
    ClientVaultSnapshot,
    'version' | 'scopeSchoolId' | 'vaultKey' | 'revision' | 'exportedAt' | 'schoolReceiptSeq'
  >;
}> = [
  { kind: 'school', key: 'schools' },
  { kind: 'user', key: 'users' },
  { kind: 'class', key: 'classes' },
  { kind: 'section', key: 'sections' },
  { kind: 'post', key: 'posts' },
  { kind: 'savedPost', key: 'savedPosts' },
  { kind: 'homeworkSubmission', key: 'homeworkSubmissions' },
  { kind: 'homeworkCheck', key: 'homeworkChecks' },
  { kind: 'readReceipt', key: 'readReceipts' },
  { kind: 'exam', key: 'exams' },
  { kind: 'calendarEvent', key: 'calendarEvents' },
  { kind: 'poll', key: 'polls' },
  { kind: 'libraryFile', key: 'libraryFiles' },
  { kind: 'grade', key: 'grades' },
  { kind: 'gradeAuditLog', key: 'gradeAuditLogs' },
  { kind: 'attendance', key: 'attendance' },
  { kind: 'behaviorNote', key: 'behaviorNotes' },
  { kind: 'directMessage', key: 'directMessages' },
  { kind: 'schedule', key: 'schedules' },
  { kind: 'notification', key: 'notifications' },
  { kind: 'tuitionAccount', key: 'tuitionAccounts' },
  { kind: 'tuitionPayment', key: 'tuitionPayments' },
  { kind: 'tuitionDiscount', key: 'tuitionDiscounts' },
];

export type FirestoreVaultLoadResult =
  | { status: 'loaded'; snapshot: ClientVaultSnapshot; vaultId: string }
  | { status: 'empty_vault'; vaultId: string }
  | { status: 'unauthenticated' };

export interface SyncSnapshotOptions {
  /** Revision last confirmed from Firestore (null if confirmed empty_vault on server) */
  expectedBaseRevision: number | null;
  /** Whether deletions of missing items should propagate to Firestore */
  allowDeletes?: boolean;
  /** Allow creating vault doc for the first time */
  allowInitialCreate?: boolean;
}

export interface AuthSessionHint {
  userId: string;
  schoolId: string | null;
  role: string;
  loggedOut?: boolean;
}

const AUTH_HINT_KEY = 'madrasati_auth_hint';

export function readAuthHint(): AuthSessionHint | null {
  try {
    const raw = localStorage.getItem(AUTH_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionHint;
    if (!parsed || typeof parsed.userId !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeAuthHint(hint: AuthSessionHint): void {
  try {
    localStorage.setItem(AUTH_HINT_KEY, JSON.stringify(hint));
  } catch {
    // Ignore storage restriction
  }
}

export function markAuthHintLoggedOut(): void {
  try {
    const existing = readAuthHint();
    if (existing) {
      localStorage.setItem(
        AUTH_HINT_KEY,
        JSON.stringify({ ...existing, loggedOut: true }),
      );
    }
  } catch {
    // Ignore storage restriction
  }
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : 'rec_unknown';
}

function cleanFirestoreValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    if (val.startsWith('data:') && val.length > 150_000) return '';
    return val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val
      .map((entry) => cleanFirestoreValue(entry))
      .filter((entry) => entry !== undefined);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const cleaned = cleanFirestoreValue(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

function buildItemPayload(record: Record<string, unknown>): Record<string, unknown> {
  const cleaned = cleanFirestoreValue(record) as Record<string, unknown>;
  const entries = Object.entries(cleaned || {}).slice(0, 40);
  return Object.fromEntries(entries);
}

export function resolveVaultId(
  firebaseUser: User,
  scopeSchoolId: string | null,
): string {
  if (firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return scopeSchoolId ? sanitizeId(`vault_${scopeSchoolId}`) : 'primary_school_vault';
  }
  return sanitizeId(firebaseUser.uid);
}

export async function ensureBootstrappedAdminMarker(): Promise<void> {
  const current = auth.currentUser;
  if (
    !current ||
    !current.emailVerified ||
    current.email?.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  ) {
    return;
  }
  const path = `admins/${current.uid}`;
  try {
    const adminRef = doc(db, 'admins', current.uid);
    const snap = await getDoc(adminRef);
    if (!snap.exists()) {
      await setDoc(adminRef, {
        uid: current.uid,
        email: current.email,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function loadVaultById(
  vaultId: string,
  scopeSchoolId: string | null,
): Promise<
  | { exists: true; snapshot: ClientVaultSnapshot }
  | { exists: false }
> {
  const vaultPath = `vaults/${vaultId}`;
  let vaultData: Record<string, unknown> | null = null;

  try {
    const snap = await getDoc(doc(db, 'vaults', vaultId));
    if (!snap.exists()) {
      if (snap.metadata.fromCache) {
        throw new Error(
          'تعذر التحقق من بيانات المدرسة من Firestore بسبب عدم توفر اتصال نشط. لم يتم حذف أو تصفير أي بيانات.',
        );
      }
      return { exists: false };
    }
    vaultData = snap.data() as Record<string, unknown>;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, vaultPath);
  }

  const snapshot: ClientVaultSnapshot = {
    version: 1,
    scopeSchoolId,
    vaultKey: String(vaultData?.vaultKey || ''),
    revision: Number(vaultData?.revision || 0),
    exportedAt: new Date().toISOString(),
    schools: [],
    users: [],
    classes: [],
    sections: [],
    posts: [],
    savedPosts: [],
    homeworkSubmissions: [],
    homeworkChecks: [],
    readReceipts: [],
    exams: [],
    calendarEvents: [],
    polls: [],
    libraryFiles: [],
    grades: [],
    gradeAuditLogs: [],
    attendance: [],
    behaviorNotes: [],
    directMessages: [],
    schedules: [],
    notifications: [],
    tuitionAccounts: [],
    tuitionPayments: [],
    tuitionDiscounts: [],
  };

  const kindMap = new Map(KIND_TO_COLLECTION_KEY.map((e) => [e.kind, e.key]));
  const itemsColPath = `${vaultPath}/items`;

  try {
    const itemsSnap = await getDocs(collection(db, 'vaults', vaultId, 'items'));
    const expectedCount = Number(vaultData?.recordCount || 0);
    if (expectedCount > 0 && itemsSnap.size === 0) {
      throw new Error(
        'تعذر قراءة سجلات المدرسة المحفوظة في Firestore رغم وجودها. تم إيقاف التحميل لحماية البيانات.',
      );
    }
    itemsSnap.forEach((docSnap) => {
      const data = docSnap.data() as {
        kind?: VaultRecordKind;
        payload?: Record<string, unknown> & { id?: string };
      };
      if (!data.kind || !data.payload) return;
      const collectionKey = kindMap.get(data.kind);
      if (!collectionKey) return;
      (snapshot[collectionKey] as Array<Record<string, unknown>>).push(data.payload);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, itemsColPath);
  }

  if (snapshot.users.length === 0 && snapshot.schools.length === 0) {
    if (Number(vaultData?.revision || 0) > 0) {
      throw new Error(
        'البيانات المقروءة من Firestore غير مكتملة. تم منع التصفير لحماية السجلات.',
      );
    }
    return { exists: false };
  }

  return { exists: true, snapshot };
}

/**
 * Strictly loads authoritative data from Firestore.
 * NEVER catches errors silently and NEVER returns empty data on network/permission errors.
 */
export async function loadSnapshotFromFirestore(
  scopeSchoolId: string | null,
): Promise<FirestoreVaultLoadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    return { status: 'unauthenticated' };
  }

  const primaryVaultId = resolveVaultId(currentUser, scopeSchoolId);
  const firstAttempt = await loadVaultById(primaryVaultId, scopeSchoolId);
  if (firstAttempt.exists) {
    return {
      status: 'loaded',
      snapshot: firstAttempt.snapshot,
      vaultId: primaryVaultId,
    };
  }

  // Fallback search ONLY for bootstrapped admin if looking under a different scope ID
  if (currentUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    const fallbackCandidates: Array<{ vaultId: string; scope: string | null }> = [];
    if (primaryVaultId !== 'vault_sch_alnoor') {
      fallbackCandidates.push({ vaultId: 'vault_sch_alnoor', scope: 'sch_alnoor' });
    }
    if (primaryVaultId !== 'primary_school_vault') {
      fallbackCandidates.push({ vaultId: 'primary_school_vault', scope: null });
    }
    for (const candidate of fallbackCandidates) {
      const res = await loadVaultById(candidate.vaultId, candidate.scope);
      if (res.exists) {
        return {
          status: 'loaded',
          snapshot: res.snapshot,
          vaultId: candidate.vaultId,
        };
      }
    }
  }

  return { status: 'empty_vault', vaultId: primaryVaultId };
}

export async function syncSnapshotToFirestore(
  snapshot: ClientVaultSnapshot,
  scopeSchoolId: string | null,
  options: SyncSnapshotOptions,
): Promise<{ vaultId: string; syncedCount: number; revision: number }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || !currentUser.email) {
    throw new Error('يرجى تسجيل الدخول بحساب Google الموثق أولاً للمزامنة السحابية.');
  }

  await ensureBootstrappedAdminMarker();

  const vaultId = resolveVaultId(currentUser, scopeSchoolId);
  const vaultPath = `vaults/${vaultId}`;
  const vaultRef = doc(db, 'vaults', vaultId);

  const flatItems: Array<{
    itemId: string;
    kind: VaultRecordKind;
    recordId: string;
    payload: Record<string, unknown>;
  }> = [];

  for (const { kind, key } of KIND_TO_COLLECTION_KEY) {
    const arr = snapshot[key];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      const recordId = sanitizeId(String(item.id || ''));
      const itemId = sanitizeId(`${kind}__${recordId}`);
      flatItems.push({
        itemId,
        kind,
        recordId,
        payload: buildItemPayload(item),
      });
    }
  }

  if (snapshot.schools.length === 0 || snapshot.users.length === 0) {
    throw new Error('تم إيقاف الحفظ لأن نسخة البيانات لا تحتوي على بيانات مدرسة أو حسابات.');
  }

  const vaultKey =
    snapshot.vaultKey && snapshot.vaultKey.length >= 16
      ? snapshot.vaultKey.slice(0, 256)
      : '0000000000000000';

  let remoteCount = 0;
  let remoteExists = false;
  let remoteRevision = 0;

  try {
    const existingVaultSnap = await getDoc(vaultRef);
    remoteExists = existingVaultSnap.exists();

    if (!remoteExists) {
      if (existingVaultSnap.metadata.fromCache && !options.allowInitialCreate) {
        throw new Error(
          'تعذر التحقق من الخادم قبل الحفظ. أعد الاتصال بالإنترنت لحماية بياناتك السابقة في Firestore.',
        );
      }
      if (options.allowInitialCreate === false) {
        throw new Error('لا يُسمح بإنشاء نسخة جديدة أثناء القراءة الأولية.');
      }
      await setDoc(vaultRef, {
        ownerId: currentUser.uid,
        ownerEmail: currentUser.email,
        vaultKey,
        revision: snapshot.revision,
        schoolCount: snapshot.schools.length,
        userCount: snapshot.users.length,
        recordCount: flatItems.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingVaultSnap.data() as {
        revision?: number;
        recordCount?: number;
      };
      remoteRevision = Number(existingData.revision || 0);
      remoteCount = Number(existingData.recordCount || 0);

      // Guard 1: Block writing if cloud has newer revision or unhydrated local snapshot
      if (snapshot.revision === 0 && remoteRevision > 0) {
        throw new Error(
          'تم إيقاف المزامنة تلقائياً لحماية البيانات الموجودة في Firestore من الاستبدال ببيانات ابتدائية.',
        );
      }
      if (remoteRevision > snapshot.revision) {
        throw new Error(
          `توجد نسخة أحدث محفوظة في Firestore (تحديث رقم ${remoteRevision}). تم إيقاف الكتابة لحماية البيانات، يرجى إعادة تحميل التطبيق.`,
        );
      }
      if (
        options.expectedBaseRevision !== null &&
        remoteRevision > options.expectedBaseRevision
      ) {
        throw new Error(
          'تم تحديث قاعدة البيانات في Firestore من جلسة أخرى. يرجى إعادة التحميل أولاً حتى لا تضيع أي بيانات.',
        );
      }
      if (
        remoteCount > 0 &&
        flatItems.length < Math.floor(remoteCount * 0.25) &&
        remoteCount - flatItems.length > 5
      ) {
        throw new Error(
          'تم اكتشاف انخفاض كبير مفاجئ في عدد السجلات — تم إيقاف المزامنة لحماية بيانات Firestore من المسح.',
        );
      }

      await updateDoc(vaultRef, {
        vaultKey,
        revision: snapshot.revision,
        schoolCount: snapshot.schools.length,
        userCount: snapshot.users.length,
        recordCount: flatItems.length,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('تم إيقاف') ||
        err.message.includes('توجد نسخة أحدث') ||
        err.message.includes('تم تحديث قاعدة البيانات') ||
        err.message.includes('تم اكتشاف انخفاض') ||
        err.message.includes('لا يُسمح') ||
        err.message.includes('تعذر التحقق'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, vaultPath);
  }

  const itemsColPath = `${vaultPath}/items`;
  const existingPayloads = new Map<string, string>();
  try {
    const existingItemsSnap = await getDocs(collection(db, 'vaults', vaultId, 'items'));
    existingItemsSnap.forEach((docSnap) => {
      const data = docSnap.data();
      existingPayloads.set(docSnap.id, JSON.stringify(data.payload || {}));
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, itemsColPath);
  }

  const desiredIds = new Set(flatItems.map((i) => i.itemId));
  const pendingOps: Array<(batch: WriteBatch) => void> = [];

  for (const item of flatItems) {
    const itemRef = doc(db, 'vaults', vaultId, 'items', item.itemId);
    const serialized = JSON.stringify(item.payload);
    const prevSerialized = existingPayloads.get(item.itemId);
    if (prevSerialized === undefined) {
      pendingOps.push((batch) =>
        batch.set(itemRef, {
          ownerId: currentUser.uid,
          kind: item.kind,
          recordId: item.recordId,
          payload: item.payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
    } else if (prevSerialized !== serialized) {
      pendingOps.push((batch) =>
        batch.update(itemRef, {
          payload: item.payload,
          updatedAt: serverTimestamp(),
        }),
      );
    }
  }

  // Only propagate deletions if explicitly permitted and verified against remote state
  if (options.allowDeletes) {
    for (const oldId of existingPayloads.keys()) {
      if (!desiredIds.has(oldId)) {
        const oldRef = doc(db, 'vaults', vaultId, 'items', oldId);
        pendingOps.push((batch) => batch.delete(oldRef));
      }
    }
  }

  try {
    const BATCH_LIMIT = 400;
    for (let i = 0; i < pendingOps.length; i += BATCH_LIMIT) {
      const slice = pendingOps.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const op of slice) op(batch);
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, itemsColPath);
  }

  // Mirror live school records into /schools/{schoolId}/records for RBAC onSnapshot queries
  const targetSchoolId = scopeSchoolId || String(snapshot.schools[0]?.id || '');
  if (targetSchoolId) {
    const schoolId = sanitizeId(targetSchoolId);
    const schoolPath = `schools/${schoolId}`;
    const schoolRef = doc(db, 'schools', schoolId);
    const schoolObj =
      snapshot.schools.find((s) => String(s.id) === targetSchoolId) || snapshot.schools[0];
    const schoolName = String(schoolObj?.name || 'مدرستي').slice(0, 160) || 'مدرستي';

    try {
      const schoolSnap = await getDoc(schoolRef);
      if (!schoolSnap.exists()) {
        await setDoc(schoolRef, {
          ownerId: currentUser.uid,
          name: schoolName,
          revision: snapshot.revision,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const schoolRemoteRev = Number(schoolSnap.data()?.revision || 0);
        if (snapshot.revision >= schoolRemoteRev) {
          await updateDoc(schoolRef, {
            name: schoolName,
            revision: snapshot.revision,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const existingSchoolPayloads = new Map<string, string>();
      const existingSchoolSnap = await getDocs(
        collection(db, 'schools', schoolId, 'records'),
      );
      existingSchoolSnap.forEach((docSnap) => {
        const d = docSnap.data();
        existingSchoolPayloads.set(docSnap.id, JSON.stringify(d.payload || {}));
      });

      const schoolPendingOps: Array<(batch: WriteBatch) => void> = [];
      for (const item of flatItems) {
        const recSchoolId = String(item.payload.schoolId || targetSchoolId);
        if (recSchoolId !== targetSchoolId && item.kind !== 'school') continue;
        const recRef = doc(db, 'schools', schoolId, 'records', item.itemId);
        const serialized = JSON.stringify(item.payload);
        const prevSerialized = existingSchoolPayloads.get(item.itemId);
        const rawStudentId =
          typeof item.payload.studentId === 'string'
            ? item.payload.studentId
            : item.kind === 'user' && item.payload.role === 'student'
              ? String(item.payload.id || '')
              : undefined;
        const studentId = rawStudentId ? rawStudentId.slice(0, 128) : undefined;

        if (prevSerialized === undefined) {
          schoolPendingOps.push((batch) => {
            const docBody: Record<string, unknown> = {
              schoolId,
              ownerId: currentUser.uid,
              authorId: currentUser.uid,
              kind: item.kind,
              recordId: item.recordId,
              payload: item.payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (studentId) docBody.studentId = studentId;
            batch.set(recRef, docBody);
          });
        } else if (prevSerialized !== serialized) {
          schoolPendingOps.push((batch) =>
            batch.update(recRef, {
              payload: item.payload,
              updatedAt: serverTimestamp(),
            }),
          );
        }
      }

      if (options.allowDeletes) {
        const schoolDesiredIds = new Set(
          flatItems
            .filter(
              (i) =>
                String(i.payload.schoolId || targetSchoolId) === targetSchoolId ||
                i.kind === 'school',
            )
            .map((i) => i.itemId),
        );
        for (const oldId of existingSchoolPayloads.keys()) {
          if (!schoolDesiredIds.has(oldId)) {
            schoolPendingOps.push((batch) =>
              batch.delete(doc(db, 'schools', schoolId, 'records', oldId)),
            );
          }
        }
      }

      const BATCH_LIMIT = 400;
      for (let i = 0; i < schoolPendingOps.length; i += BATCH_LIMIT) {
        const slice = schoolPendingOps.slice(i, i + BATCH_LIMIT);
        const batch = writeBatch(db);
        for (const op of slice) op(batch);
        await batch.commit();
      }
      void schoolPath;
    } catch {
      // Do not fail vault sync if secondary school mirror hits permission mismatch on multi-school admin
    }
  }

  return {
    vaultId,
    syncedCount: flatItems.length,
    revision: snapshot.revision,
  };
}

/**
 * Read-only Firestore onSnapshot listener keeping live tabs/sessions synchronized
 * without ever mutating Firestore from inside the snapshot callback.
 */
export function subscribeToVaultLiveUpdates(
  scopeSchoolId: string | null,
  onRemoteUpdate: (meta: { revision: number; recordCount: number }) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    return () => {};
  }

  const vaultId = resolveVaultId(currentUser, scopeSchoolId);
  const unsubVault = onSnapshot(
    doc(db, 'vaults', vaultId),
    { includeMetadataChanges: false },
    (docSnap) => {
      if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
      const data = docSnap.data() as { revision?: number; recordCount?: number };
      onRemoteUpdate({
        revision: Number(data.revision || 0),
        recordCount: Number(data.recordCount || 0),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `vaults/${vaultId}`);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  let unsubSchoolRecords: Unsubscribe = () => {};
  if (scopeSchoolId) {
    const safeSchoolId = sanitizeId(scopeSchoolId);
    const recordsQuery = query(
      collection(db, 'schools', safeSchoolId, 'records'),
      limit(200),
    );
    unsubSchoolRecords = onSnapshot(
      recordsQuery,
      { includeMetadataChanges: false },
      () => {
        // Real-time cache kept warm automatically by Firestore persistentLocalCache
      },
      () => {
        // Secondary mirror listener stays non-blocking
      },
    );
  }

  return () => {
    unsubVault();
    unsubSchoolRecords();
  };
}
