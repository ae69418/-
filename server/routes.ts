import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type {
  AttendanceStatus,
  CalendarEventCategory,
  ClassColorKey,
  GeneratedStaffCredential,
  GeneratedStudentCredential,
  HomeworkCheckStatus,
  HomeworkParentRecordItem,
  MessageRecipientType,
  Post,
  ReadReceiptSummary,
  SafeUser,
  TeacherStudentMinimal,
  TuitionStudentSummary,
  UserRole,
} from '../src/types/madrasati.ts';
import {
  decryptVaultText,
  encryptVaultText,
  generateStudentCode,
  generateToken,
  hashSecret,
  hashToken,
  normalizeUsername,
  validateDocumentOrImageDataUrl,
  validateImageDataUrl,
  verifyFirebaseIdToken,
  verifySecret,
} from './security.ts';
import {
  newId,
  store,
  UPLOADS_DIR,
  type MadrasatiDB,
  type StoredUser,
  type VaultSnapshot,
} from './store.ts';
import { createPhase2Router } from './phase2.ts';

const FIREBASE_CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');
const FIREBASE_PROJECT_ID = (() => {
  try {
    const raw = fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8');
    return String((JSON.parse(raw) as { projectId?: string }).projectId || 'galvanic-facet-jc62s');
  } catch {
    return 'galvanic-facet-jc62s';
  }
})();
const BOOTSTRAPPED_ADMIN_EMAIL = 'ae694181@gmail.com';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const CLASS_COLOR_PALETTE: ClassColorKey[] = [
  'blue',
  'emerald',
  'violet',
  'amber',
  'rose',
  'teal',
  'indigo',
  'orange',
];

interface AuthedRequest extends Request {
  auth?: {
    user: StoredUser;
    effectiveRole: UserRole;
    linkedStudentId?: string;
    tokenHash: string;
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

function getBaghdadTodayYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const IRAQI_MONTHS_SERVER = [
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
] as const;

function formatBaghdadDateTimeServer(isoOrDate: Date | string = new Date()): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '');
  const parts = new Intl.DateTimeFormat('en-US-u-ca-gregory', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value || '';
  const year = get('year');
  const monthIdx = Math.max(0, Math.min(11, Number.parseInt(get('month'), 10) - 1));
  const day = get('day');
  const hour = get('hour') || '12';
  const minute = get('minute').padStart(2, '0');
  const period = get('dayPeriod').toUpperCase() === 'AM' ? 'ص' : 'م';
  return `${day} ${IRAQI_MONTHS_SERVER[monthIdx]} ${year} - ${hour}:${minute} ${period}`;
}

function getParentLinkedStudents(db: MadrasatiDB, primaryStudent: StoredUser): StoredUser[] {
  const normParentPhone = normalizePhone(primaryStudent.parentPhone || '');
  return db.users.filter((u) => {
    if (u.schoolId !== primaryStudent.schoolId || u.role !== 'student' || !u.isActive) {
      return false;
    }
    if (u.id === primaryStudent.id) return true;
    if (normParentPhone.length >= 8) {
      return normalizePhone(u.parentPhone || '') === normParentPhone;
    }
    return false;
  });
}

function resolveStudentScopeForRequest(
  req: AuthedRequest,
  db: MadrasatiDB,
): { student: StoredUser } | { error: string; status: 403 } {
  const user = req.auth!.user;
  const role = req.auth!.effectiveRole;
  const requestedStudentId =
    typeof req.query.studentId === 'string' && req.query.studentId.trim()
      ? req.query.studentId.trim()
      : undefined;

  if (role === 'student') {
    if (requestedStudentId && requestedStudentId !== user.id) {
      return { error: 'لا يمكنك الاطلاع على بيانات طالب آخر.', status: 403 };
    }
    return { student: user };
  }

  if (role === 'parent') {
    if (!requestedStudentId) return { student: user };
    const linked = getParentLinkedStudents(db, user);
    const match = linked.find((s) => s.id === requestedStudentId);
    if (!match) {
      return { error: 'لا يمكنك الاطلاع على بيانات طالب غير مرتبط بحسابك.', status: 403 };
    }
    return { student: match };
  }

  return { student: user };
}

function nextReceiptNumber(db: MadrasatiDB, schoolId: string): number {
  if (!db.schoolReceiptSeq || typeof db.schoolReceiptSeq !== 'object') {
    db.schoolReceiptSeq = {};
  }
  const current =
    typeof db.schoolReceiptSeq[schoolId] === 'number' && db.schoolReceiptSeq[schoolId] >= 1001
      ? db.schoolReceiptSeq[schoolId]
      : 1001;
  db.schoolReceiptSeq[schoolId] = current + 1;
  return current;
}

function toSafeUser(
  user: StoredUser,
  db: MadrasatiDB,
  overrideRole?: UserRole,
): SafeUser {
  const school = user.schoolId ? db.schools.find((s) => s.id === user.schoolId) : undefined;
  const cls = user.classId ? db.classes.find((c) => c.id === user.classId) : undefined;
  const sec = user.sectionId ? db.sections.find((s) => s.id === user.sectionId) : undefined;
  const role = overrideRole || user.role;
  return {
    id: role === 'parent' ? `parent_${user.id}` : user.id,
    linkedStudentId: role === 'parent' ? user.id : undefined,
    schoolId: user.schoolId,
    schoolName: school?.name,
    role,
    name: role === 'parent' ? `ولي أمر: ${user.name}` : user.name,
    username: role === 'parent' ? user.parentUsername || user.username : user.username,
    parentUsername: user.parentUsername,
    studentNumber: user.studentNumber,
    studentPhone: user.studentPhone,
    parentPhone: user.parentPhone,
    classId: user.classId,
    className: cls?.name,
    classColor: cls?.color,
    sectionId: user.sectionId,
    sectionName: sec?.name,
    sectionColor: sec?.color,
    teacherClassIds: user.teacherClassIds,
    teacherSectionIds: user.teacherSectionIds,
    teacherSubjects: user.teacherSubjects,
    teacherSubject: user.teacherSubjects?.[0],
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

function getTeacherSubjects(teacher: StoredUser): string[] {
  return (teacher.teacherSubjects || []).map((s) => s.trim()).filter(Boolean);
}

function isTeacherAllowedSubject(teacher: StoredUser, subject: string | undefined): boolean {
  if (!subject) return false;
  const norm = subject.trim();
  if (!norm) return false;
  const allowed = getTeacherSubjects(teacher);
  return allowed.length > 0 && allowed.includes(norm);
}

function isTeacherAllowedStudent(teacher: StoredUser, student: StoredUser): boolean {
  if (teacher.schoolId !== student.schoolId) return false;
  const allowedClasses = teacher.teacherClassIds || [];
  const allowedSections = teacher.teacherSectionIds || [];
  if (allowedSections.length > 0) {
    return Boolean(student.sectionId && allowedSections.includes(student.sectionId));
  }
  return Boolean(student.classId && allowedClasses.includes(student.classId));
}

function isPostVisibleToStudent(post: Post, student: StoredUser): boolean {
  if (post.schoolId !== student.schoolId) return false;
  if (post.targetScope === 'school') return true;
  if (post.targetScope === 'class') return post.targetClassId === student.classId;
  if (post.targetScope === 'section') return post.targetSectionId === student.sectionId;
  return false;
}

function isValidImageUrl(url: string): boolean {
  return (
    typeof url === 'string' &&
    (url.startsWith('/api/uploads/') || url.startsWith('/src/assets/images/')) &&
    !url.includes('..')
  );
}

function isUsernameTaken(candidate: string, db: MadrasatiDB): boolean {
  return db.users.some((u) => u.username === candidate || u.parentUsername === candidate);
}

function generateUniqueUsername(prefix: string, name: string, db: MadrasatiDB): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  const base = cleaned.length >= 2 ? `${prefix}.${cleaned.slice(0, 12)}` : prefix;
  let candidate = `${base}.${crypto.randomInt(100, 999)}`;
  while (isUsernameTaken(candidate, db)) {
    candidate = `${base}.${crypto.randomInt(1000, 9999)}`;
  }
  return candidate;
}

function generateStudentUsername(name: string, db: MadrasatiDB): string {
  return generateUniqueUsername('stu', name, db);
}

function generateParentUsername(studentUsername: string, db: MadrasatiDB): string {
  let candidate = `p.${studentUsername}`;
  while (isUsernameTaken(candidate, db)) {
    candidate = `p.${studentUsername}.${crypto.randomInt(10, 99)}`;
  }
  return candidate;
}

function generateStudentNumber(schoolId: string, db: MadrasatiDB): string {
  const count = db.users.filter((u) => u.schoolId === schoolId && u.role === 'student').length + 1;
  let candidate = `2026${String(count).padStart(2, '0')}`;
  while (db.users.some((u) => u.schoolId === schoolId && u.studentNumber === candidate)) {
    candidate = `2026${crypto.randomInt(100, 999)}`;
  }
  return candidate;
}

function computeStudentTuitionData(
  db: MadrasatiDB,
  schoolId: string,
  studentId: string,
) {
  const student = db.users.find((u) => u.id === studentId && u.schoolId === schoolId);
  const cls = student?.classId
    ? db.classes.find((c) => c.id === student.classId && c.schoolId === schoolId)
    : undefined;
  const acc = db.tuitionAccounts.find(
    (a) => a.schoolId === schoolId && a.studentId === studentId,
  );
  const payments = db.tuitionPayments
    .filter((p) => p.schoolId === schoolId && p.studentId === studentId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.date.localeCompare(a.date));
  const discounts = (db.tuitionDiscounts || [])
    .filter((d) => d.schoolId === schoolId && d.studentId === studentId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const totalFee =
    typeof cls?.annualFee === 'number' && Number.isFinite(cls.annualFee)
      ? Math.max(0, Math.floor(cls.annualFee))
      : acc && typeof acc.totalFee === 'number' && Number.isFinite(acc.totalFee)
        ? Math.max(0, Math.floor(acc.totalFee))
        : 0;
  const paidAmount = payments.reduce((sum, p) => sum + Math.max(0, Math.floor(p.amount)), 0);
  const discountAmount = discounts.reduce(
    (sum, d) => sum + Math.max(0, Math.floor(d.amount)),
    0,
  );
  const netFee = Math.max(0, totalFee - discountAmount);
  const remainingAmount = Math.max(0, Math.min(totalFee, totalFee - paidAmount - discountAmount));
  const dueDate = cls?.feeDueDate || acc?.dueDate;
  const todayStr = getBaghdadTodayYmd();
  const isOverdue = Boolean(remainingAmount > 0 && dueDate && dueDate < todayStr);

  return {
    acc,
    cls,
    payments,
    discounts,
    totalFee,
    paidAmount,
    discountAmount,
    netFee,
    remainingAmount,
    dueDate,
    isOverdue,
  };
}

function buildStudentFilePayload(student: StoredUser, db: MadrasatiDB, viewerRole: UserRole) {
  const schoolId = student.schoolId!;
  const grades = db.grades
    .filter((g) => g.schoolId === schoolId && g.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((g) => ({
      ...g,
      studentName: student.name,
      teacherName: db.users.find((u) => u.id === g.teacherId)?.name || 'المعلم',
    }));

  const attendance = db.attendance
    .filter((a) => a.schoolId === schoolId && a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((a) => ({
      ...a,
      studentName: student.name,
      teacherName: db.users.find((u) => u.id === a.teacherId)?.name || 'الإدارة',
    }));

  const currentYear = getBaghdadTodayYmd().slice(0, 4);
  const absenceDates = attendance
    .filter((a) => a.status === 'absent' && a.date.startsWith(currentYear))
    .map((a) => a.date);

  const behaviorNotes = db.behaviorNotes
    .filter((b) => b.schoolId === schoolId && b.studentId === student.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let messages = db.directMessages
    .filter((m) => m.schoolId === schoolId && m.studentId === student.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (viewerRole === 'student') {
    messages = messages.filter((m) => m.recipientType === 'student');
  } else if (viewerRole === 'parent') {
    messages = messages.filter((m) => m.recipientType === 'parent');
  }

  const schedules = db.schedules
    .filter(
      (s) =>
        s.schoolId === schoolId &&
        s.classId === student.classId &&
        (!s.sectionId || s.sectionId === student.sectionId),
    )
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.periodIndex - b.periodIndex);

  const exams = db.exams
    .filter((e) => e.schoolId === schoolId && e.classId === student.classId)
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
    .map((e) => ({
      ...e,
      className: db.classes.find((c) => c.id === e.classId)?.name,
    }));

  const homeworkRecords: HomeworkParentRecordItem[] = db.posts
    .filter(
      (p) => p.schoolId === schoolId && p.type === 'homework' && isPostVisibleToStudent(p, student),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => {
      const check = (db.homeworkChecks || []).find(
        (c) => c.postId === p.id && c.studentId === student.id,
      );
      return {
        postId: p.id,
        title: p.title,
        subject: p.subject,
        dueDate: p.dueDate,
        createdAt: p.createdAt,
        status: check ? check.status : 'pending',
        checkedAt: check?.updatedAt,
        checkedByName: check?.checkedByName,
      };
    });

  const tuition =
    viewerRole === 'school_admin'
      ? computeStudentTuitionData(db, schoolId, student.id)
      : undefined;

  return {
    student: toSafeUser(student, db, viewerRole === 'parent' ? 'parent' : undefined),
    grades,
    attendance,
    absenceCount: absenceDates.length,
    absenceDates,
    absenceYear: currentYear,
    behaviorNotes,
    messages,
    schedules,
    exams,
    homeworkRecords,
    tuitionSummary: tuition
      ? {
          totalFee: tuition.totalFee,
          paidAmount: tuition.paidAmount,
          discountAmount: tuition.discountAmount,
          netFee: tuition.netFee,
          remainingAmount: tuition.remainingAmount,
          dueDate: tuition.dueDate,
          isOverdue: tuition.isOverdue,
          payments: tuition.payments,
          discounts: tuition.discounts,
        }
      : undefined,
  };
}

function getExamReminderTargets(db: MadrasatiDB, schoolId: string) {
  const now = new Date();
  const todayStr = getBaghdadTodayYmd(now);
  const tomorrowStr = getBaghdadTodayYmd(new Date(now.getTime() + 86_400_000));
  const dueExams = db.exams.filter(
    (e) => e.schoolId === schoolId && (e.date === todayStr || e.date === tomorrowStr),
  );
  const missing: Array<{
    studentId: string;
    relatedId: string;
    title: string;
    message: string;
  }> = [];

  for (const exam of dueExams) {
    const relatedId = `exam_rem_${exam.id}`;
    const targetStudents = db.users.filter(
      (u) => u.schoolId === schoolId && u.role === 'student' && u.classId === exam.classId,
    );
    const dayText = exam.date === todayStr ? 'اليوم' : 'غداً';
    for (const stu of targetStudents) {
      const exists = db.notifications.some(
        (n) => n.userId === stu.id && n.relatedId === relatedId,
      );
      if (!exists) {
        missing.push({
          studentId: stu.id,
          relatedId,
          title: `تذكير: امتحان ${exam.subject} ${dayText}`,
          message: `${exam.title} — الساعة ${exam.time}${exam.notes ? ` (${exam.notes})` : ''}`,
        });
      }
    }
  }
  return missing;
}

async function ensureExamReminders(schoolId: string | null): Promise<void> {
  if (!schoolId) return;
  const db = store.getDB();
  const missing = getExamReminderTargets(db, schoolId);
  if (missing.length === 0) return;

  await store.mutate((mutDb) => {
    const stillMissing = getExamReminderTargets(mutDb, schoolId);
    const nowIso = new Date().toISOString();
    for (const item of stillMissing) {
      mutDb.notifications.unshift({
        id: newId('not'),
        schoolId,
        userId: item.studentId,
        type: 'exam',
        targetAudience: 'both',
        title: item.title,
        message: item.message,
        relatedId: item.relatedId,
        isRead: false,
        parentIsRead: false,
        createdAt: nowIso,
      });
    }
  });
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
    return;
  }
  const rawToken = authHeader.slice('Bearer '.length).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'رمز الجلسة غير صالح.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const db = store.getDB();
  const now = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);

  if (!session) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
    return;
  }

  if (session.expiresAt <= now) {
    await store.mutate((d) => {
      d.sessions = d.sessions.filter((s) => s.tokenHash !== tokenHash);
    });
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
    return;
  }

  const user = db.users.find((u) => u.id === session.userId);
  if (!user || !user.isActive) {
    res.status(401).json({ error: 'الحساب غير نشط أو غير موجود.' });
    return;
  }

  if (user.schoolId) {
    const school = db.schools.find((s) => s.id === user.schoolId);
    if (!school || school.status !== 'active') {
      res.status(403).json({ error: 'تم إيقاف هذه المدرسة مؤقتاً من قِبل إدارة المنصة.' });
      return;
    }
  }

  req.auth = {
    user,
    effectiveRole: session.role,
    linkedStudentId: session.linkedStudentId,
    tokenHash,
  };
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth || !roles.includes(req.auth.effectiveRole)) {
      res.status(403).json({ error: 'ليس لديك صلاحية للوصول إلى هذا الإجراء.' });
      return;
    }
    next();
  };
}

export function createApiRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'madrasati-api' });
  });

  router.use('/v2', createPhase2Router());

  // Platform first-run check
  router.get('/auth/platform-status', (_req, res) => {
    const db = store.getDB();
    const envPass = process.env.PLATFORM_ADMIN_PASSWORD?.trim();
    const platformAdmin = db.users.find((u) => u.role === 'platform_admin');
    const needsSetup = !envPass && (!platformAdmin || !platformAdmin.passwordHash);
    res.json({ needsSetup });
  });

  router.post('/auth/platform-setup', async (req, res) => {
    const { password } = req.body as { password?: string };
    if (!password || typeof password !== 'string' || password.trim().length < 8) {
      res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' });
      return;
    }
    const envPass = process.env.PLATFORM_ADMIN_PASSWORD?.trim();
    if (envPass) {
      res.status(409).json({ error: 'تم إعداد كلمة مرور مدير المنصة مسبقاً.' });
      return;
    }

    const result = await store.mutate((db) => {
      const admin = db.users.find((u) => u.role === 'platform_admin');
      if (!admin) return { error: 'حساب مدير المنصة غير موجود.', status: 500 as const };
      if (admin.passwordHash) {
        return { error: 'تم تعيين كلمة مرور مدير المنصة مسبقاً.', status: 409 as const };
      }
      admin.passwordHash = hashSecret(password.trim());
      const rawToken = generateToken();
      const expiresAt = Date.now() + SESSION_TTL_MS;
      db.sessions.push({
        tokenHash: hashToken(rawToken),
        userId: admin.id,
        role: admin.role,
        schoolId: null,
        expiresAt,
        createdAt: Date.now(),
      });
      return { token: rawToken, expiresAt, user: toSafeUser(admin, db) };
    });

    if ('error' in result && typeof result.status === 'number') {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json(result);
  });

  // Unified Login for Admin, Teacher, Student, and Read-Only Parent (each with unique username + secret/code)
  router.post('/auth/login', async (req, res) => {
    const { username, secret, loginMode } = req.body as {
      username?: string;
      secret?: string;
      loginMode?:
        | 'student'
        | 'parent'
        | 'teacher'
        | 'admin'
        | 'staff'
        | 'platform';
    };

    if ((loginMode as string) === 'accountant') {
      res.status(403).json({ error: 'تم دمج صلاحيات المحاسبة والأقساط داخل حساب إدارة المدرسة.' });
      return;
    }

    if (!username || typeof username !== 'string' || !secret || typeof secret !== 'string') {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم ورمز الدخول أو كلمة المرور.' });
      return;
    }

    const normalized = normalizeUsername(username);
    const normalizedPhone = normalizePhone(username);
    const ip = getClientIp(req);
    const attemptKey = `${ip}:${loginMode || 'any'}:${normalized}`;
    const now = Date.now();

    const db = store.getDB();
    const existingAttempt = db.loginAttempts.find((a) => a.key === attemptKey);
    if (existingAttempt && existingAttempt.lockedUntil && existingAttempt.lockedUntil > now) {
      const minutesLeft = Math.ceil((existingAttempt.lockedUntil - now) / 60_000);
      res.status(429).json({
        error: `تم تجاوز الحد الأقصى لمحاولات الدخول الفاشلة. يرجى المحاولة بعد ${minutesLeft} دقيقة.`,
      });
      return;
    }

    let matchedUser: StoredUser | undefined;
    let effectiveRole: UserRole = 'student';
    let validCredentials = false;

    if (loginMode === 'parent') {
      // Parent login: unique parentUsername (or registered parentPhone) + separate random parentCode
      const candidates = db.users.filter(
        (u) =>
          u.role === 'student' &&
          u.isActive &&
          ((u.parentUsername && u.parentUsername === normalized) ||
            (normalizedPhone.length >= 9 &&
              u.parentPhone &&
              normalizePhone(u.parentPhone) === normalizedPhone)),
      );
      if (candidates.length > 0) {
        matchedUser = candidates.find(
          (u) => Boolean(u.parentCodeHash) && verifySecret(secret.trim(), u.parentCodeHash!),
        );
        validCredentials = Boolean(matchedUser);
        effectiveRole = 'parent';
      }
    } else {
      matchedUser = db.users.find(
        (u) => u.username === normalized && u.isActive && (u.role as string) !== 'accountant',
      );
      if (matchedUser) {
        effectiveRole = matchedUser.role;
        const roleMatchesMode =
          !loginMode ||
          (loginMode === 'student' && matchedUser.role === 'student') ||
          (loginMode === 'teacher' && matchedUser.role === 'teacher') ||
          (loginMode === 'admin' && matchedUser.role === 'school_admin') ||
          (loginMode === 'staff' &&
            (matchedUser.role === 'teacher' || matchedUser.role === 'school_admin')) ||
          (loginMode === 'platform' && matchedUser.role === 'platform_admin');

        if (roleMatchesMode) {
          if (
            matchedUser.role === 'platform_admin' &&
            process.env.PLATFORM_ADMIN_PASSWORD?.trim()
          ) {
            const expectedDigest = crypto
              .createHash('sha256')
              .update(process.env.PLATFORM_ADMIN_PASSWORD.trim())
              .digest();
            const suppliedDigest = crypto.createHash('sha256').update(secret.trim()).digest();
            validCredentials = crypto.timingSafeEqual(expectedDigest, suppliedDigest);
          } else if (matchedUser.role === 'student') {
            validCredentials =
              (matchedUser.studentCodeHash
                ? verifySecret(secret.trim(), matchedUser.studentCodeHash)
                : false) || verifySecret(secret.trim(), matchedUser.passwordHash);
          } else {
            validCredentials = verifySecret(secret.trim(), matchedUser.passwordHash);
          }
        }
      }
    }

    if (!validCredentials || !matchedUser) {
      const updated = await store.mutate((d) => {
        d.loginAttempts = d.loginAttempts.filter(
          (a) =>
            now - a.lastAttemptAt < LOCKOUT_WINDOW_MS ||
            (a.lockedUntil && a.lockedUntil > now),
        );
        let rec = d.loginAttempts.find((a) => a.key === attemptKey);
        if (!rec || now - rec.lastAttemptAt > LOCKOUT_WINDOW_MS) {
          rec = { key: attemptKey, count: 0, lockedUntil: null, lastAttemptAt: now };
          d.loginAttempts.push(rec);
        }
        rec.count += 1;
        rec.lastAttemptAt = now;
        if (rec.count >= MAX_LOGIN_ATTEMPTS) {
          rec.lockedUntil = now + LOCKOUT_WINDOW_MS;
        }
        return { count: rec.count, lockedUntil: rec.lockedUntil };
      }, { markUserData: false });

      if (updated.lockedUntil) {
        res.status(429).json({
          error: 'تم تجاوز الحد الأقصى لمحاولات الدخول (5 محاولات). تم قفل المحاولة لمدة 15 دقيقة.',
        });
        return;
      }

      const remaining = MAX_LOGIN_ATTEMPTS - updated.count;
      res.status(401).json({
        error: `بيانات الدخول غير صحيحة. المحاولات المتبقية: ${remaining}`,
      });
      return;
    }

    if (matchedUser.schoolId) {
      const school = db.schools.find((s) => s.id === matchedUser!.schoolId);
      if (!school || school.status !== 'active') {
        res.status(403).json({ error: 'تم إيقاف هذه المدرسة مؤقتاً من قِبل إدارة المنصة.' });
        return;
      }
    }

    const sessionResult = await store.mutate((d) => {
      d.sessions = d.sessions.filter((s) => s.expiresAt > now);
      d.loginAttempts = d.loginAttempts.filter((a) => a.key !== attemptKey);

      const rawToken = generateToken();
      const expiresAt = now + SESSION_TTL_MS;
      d.sessions.push({
        tokenHash: hashToken(rawToken),
        userId: matchedUser!.id,
        role: effectiveRole,
        schoolId: matchedUser!.schoolId,
        linkedStudentId: effectiveRole === 'parent' ? matchedUser!.id : undefined,
        expiresAt,
        createdAt: now,
      });

      const parentChildren =
        effectiveRole === 'parent'
          ? getParentLinkedStudents(d, matchedUser!).map((child) => toSafeUser(child, d))
          : undefined;

      return {
        token: rawToken,
        expiresAt,
        user: toSafeUser(matchedUser!, d, effectiveRole),
        parentChildren,
      };
    }, { markUserData: false });

    res.json(sessionResult);
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = store.getDB();
    const role = req.auth!.effectiveRole;
    const parentChildren =
      role === 'parent'
        ? getParentLinkedStudents(db, req.auth!.user).map((child) => toSafeUser(child, db))
        : undefined;
    res.json({
      user: toSafeUser(req.auth!.user, db, role),
      parentChildren,
    });
  });

  router.post('/auth/sync-from-cloud', async (req, res) => {
    const { idToken, snapshot } = (req.body || {}) as {
      idToken?: string;
      snapshot?: VaultSnapshot;
    };

    if (!idToken || typeof idToken !== 'string') {
      res.status(401).json({ error: 'رمز تحقق Firebase مطلوب.' });
      return;
    }

    let verified;
    try {
      verified = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'تعذر التحقق من حساب Firebase.',
      });
      return;
    }

    if (!verified.emailVerified || !verified.email) {
      res.status(403).json({ error: 'يجب تأكيد البريد الإلكتروني في حساب Google.' });
      return;
    }

    if (
      !snapshot ||
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.users) ||
      !Array.isArray(snapshot.schools)
    ) {
      res.status(400).json({ error: 'بيانات Firestore المستلمة غير صالحة.' });
      return;
    }

    const db = store.getDB();
    const shouldRestore =
      !db.hasUserChanges ||
      (typeof snapshot.revision === 'number' && snapshot.revision > (db.revision || 0));

    if (shouldRestore) {
      const scope = verified.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
        ? (snapshot.scopeSchoolId ?? null)
        : (snapshot.scopeSchoolId || null);
      const outcome = await store.restoreVaultSnapshot(snapshot, scope);
      res.json({
        restored: true,
        revision: outcome.revision,
        hasUserChanges: true,
      });
      return;
    }

    res.json({
      restored: false,
      revision: db.revision || 0,
      hasUserChanges: Boolean(db.hasUserChanges),
    });
  });

  router.post('/auth/firebase-resume', async (req, res) => {
    const { idToken, snapshot, preferredUserId } = (req.body || {}) as {
      idToken?: string;
      snapshot?: VaultSnapshot | null;
      preferredUserId?: string;
    };

    if (!idToken || typeof idToken !== 'string') {
      res.status(401).json({ error: 'رمز تحقق Firebase مطلوب لاستعادة الجلسة.' });
      return;
    }

    let verified;
    try {
      verified = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'انتهت صلاحية جلسة Firebase.',
      });
      return;
    }

    if (!verified.emailVerified || !verified.email) {
      res.status(403).json({ error: 'حساب Google غير موثق البريد الإلكتروني.' });
      return;
    }

    let restored = false;
    if (
      snapshot &&
      snapshot.version === 1 &&
      Array.isArray(snapshot.users) &&
      Array.isArray(snapshot.schools)
    ) {
      const currentDb = store.getDB();
      if (
        !currentDb.hasUserChanges ||
        (typeof snapshot.revision === 'number' && snapshot.revision > (currentDb.revision || 0))
      ) {
        await store.restoreVaultSnapshot(snapshot, snapshot.scopeSchoolId ?? null);
        restored = true;
      }
    }

    if (verified.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL) {
      res.json({
        needsRoleLogin: true,
        restored,
        email: verified.email,
      });
      return;
    }

    const now = Date.now();
    const sessionResult = await store.mutate(
      (d) => {
        d.sessions = d.sessions.filter((s) => s.expiresAt > now);
        const target =
          (preferredUserId &&
            d.users.find(
              (u) =>
                u.id === preferredUserId &&
                u.isActive &&
                (u.role === 'school_admin' || u.role === 'platform_admin'),
            )) ||
          d.users.find((u) => u.id === 'usr_alnoor_admin' && u.isActive) ||
          d.users.find((u) => u.role === 'school_admin' && u.isActive) ||
          d.users.find((u) => u.role === 'platform_admin' && u.isActive);

        if (!target) {
          return { error: 'لم يتم العثور على حساب إدارة نشط لاستئناف الجلسة.', status: 404 as const };
        }

        const rawToken = generateToken();
        const expiresAt = now + SESSION_TTL_MS;
        d.sessions.push({
          tokenHash: hashToken(rawToken),
          userId: target.id,
          role: target.role,
          schoolId: target.schoolId,
          expiresAt,
          createdAt: now,
        });

        return {
          token: rawToken,
          expiresAt,
          user: toSafeUser(target, d, target.role),
          restored,
        };
      },
      { markUserData: false },
    );

    if ('error' in sessionResult && typeof sessionResult.status === 'number') {
      res.status(sessionResult.status).json({ error: sessionResult.error });
      return;
    }

    res.json(sessionResult);
  });

  router.get(
    '/parent/children',
    requireAuth,
    requireRoles('parent'),
    (req: AuthedRequest, res) => {
      const db = store.getDB();
      const children = getParentLinkedStudents(db, req.auth!.user).map((child) =>
        toSafeUser(child, db),
      );
      res.json({ children });
    },
  );

  router.post('/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    const tokenHash = req.auth!.tokenHash;
    await store.mutate((d) => {
      d.sessions = d.sessions.filter((s) => s.tokenHash !== tokenHash);
    }, { markUserData: false });
    res.json({ ok: true });
  });

  // Image Upload (Admin & Teacher only — compressed image validated with magic bytes)
  router.post(
    '/uploads',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    (req: AuthedRequest, res) => {
      try {
        const { dataUrl } = req.body as { dataUrl?: string };
        const validated = validateImageDataUrl(dataUrl || '');
        const filename = `${crypto.randomUUID()}.${validated.ext}`;
        const dest = path.resolve(UPLOADS_DIR, filename);
        if (!dest.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'مسار الملف غير صالح.' });
          return;
        }
        fs.writeFileSync(dest, validated.buffer);
        res.status(201).json({ url: `/api/uploads/${filename}` });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'تعذر رفع الصورة.';
        res.status(400).json({ error: message });
      }
    },
  );

  // General File Upload (Images JPG/PNG/WebP & PDFs with magic bytes check; student allowed for homework submission)
  router.post(
    '/files/upload',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student'),
    (req: AuthedRequest, res) => {
      try {
        const { dataUrl, fileName } = req.body as { dataUrl?: string; fileName?: string };
        const validated = validateDocumentOrImageDataUrl(dataUrl || '');
        const storedFilename = `${crypto.randomUUID()}.${validated.ext}`;
        const dest = path.resolve(UPLOADS_DIR, storedFilename);
        if (!dest.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'مسار الملف غير صالح.' });
          return;
        }
        fs.writeFileSync(dest, validated.buffer);
        const safeDisplayName =
          typeof fileName === 'string' && fileName.trim()
            ? fileName.trim().slice(0, 120)
            : `file.${validated.ext}`;
        res.status(201).json({
          url: `/api/uploads/${storedFilename}`,
          fileName: safeDisplayName,
          mimeType: validated.mime,
          sizeBytes: validated.buffer.length,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'تعذر رفع الملف.';
        res.status(400).json({ error: message });
      }
    },
  );

  router.get('/uploads/:filename', (req, res) => {
    const { filename } = req.params;
    if (!/^[a-f0-9-]+\.(jpg|png|webp|pdf)$/.test(filename)) {
      res.status(400).json({ error: 'اسم الملف غير صالح.' });
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'الملف غير موجود.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (ext === '.pdf') {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(targetPath);
  });

  // ==================== PLATFORM ADMIN ROUTES ====================
  router.get(
    '/platform/schools',
    requireAuth,
    requireRoles('platform_admin'),
    (_req, res) => {
      const db = store.getDB();
      const schools = db.schools.map((school) => {
        const admins = db.users
          .filter((u) => u.schoolId === school.id && u.role === 'school_admin')
          .map((u) => ({ id: u.id, name: u.name, username: u.username, isActive: u.isActive }));
        return {
          ...school,
          admins,
          stats: {
            classesCount: db.classes.filter((c) => c.schoolId === school.id).length,
            teachersCount: db.users.filter((u) => u.schoolId === school.id && u.role === 'teacher').length,
            studentsCount: db.users.filter((u) => u.schoolId === school.id && u.role === 'student').length,
            postsCount: db.posts.filter((p) => p.schoolId === school.id).length,
          },
        };
      });
      res.json({ schools });
    },
  );

  router.post(
    '/platform/schools',
    requireAuth,
    requireRoles('platform_admin'),
    async (req, res) => {
      const { name, city } = req.body as { name?: string; city?: string };
      if (!name?.trim() || !city?.trim()) {
        res.status(400).json({ error: 'يرجى إدخال اسم المدرسة والمدينة.' });
        return;
      }
      const school = await store.mutate((db) => {
        const newSchool = {
          id: newId('school'),
          name: name.trim(),
          city: city.trim(),
          status: 'active' as const,
          logoUrl: '/src/assets/images/school_emblem_icon_1797298603715.jpg',
          createdAt: new Date().toISOString(),
        };
        db.schools.unshift(newSchool);
        return newSchool;
      });
      res.status(201).json({ school });
    },
  );

  router.patch(
    '/platform/schools/:id/status',
    requireAuth,
    requireRoles('platform_admin'),
    async (req, res) => {
      const { id } = req.params;
      const { status } = req.body as { status?: 'active' | 'suspended' };
      if (status !== 'active' && status !== 'suspended') {
        res.status(400).json({ error: 'حالة المدرسة غير صالحة.' });
        return;
      }
      const updated = await store.mutate((db) => {
        const school = db.schools.find((s) => s.id === id);
        if (!school) return null;
        school.status = status;
        if (status === 'suspended') {
          db.sessions = db.sessions.filter((s) => s.schoolId !== id);
        }
        return school;
      });
      if (!updated) {
        res.status(404).json({ error: 'المدرسة غير موجودة.' });
        return;
      }
      res.json({ school: updated });
    },
  );

  router.post(
    '/platform/schools/:id/admin',
    requireAuth,
    requireRoles('platform_admin'),
    async (req, res) => {
      const { id } = req.params;
      const { name, username, password } = req.body as {
        name?: string;
        username?: string;
        password?: string;
      };
      if (!name?.trim() || !username?.trim() || !password || password.trim().length < 6) {
        res.status(400).json({
          error: 'يرجى إدخال اسم المسؤول واسم المستخدم وكلمة مرور (6 أحرف على الأقل).',
        });
        return;
      }
      const normalized = normalizeUsername(username);
      const outcome = await store.mutate((db) => {
        const school = db.schools.find((s) => s.id === id);
        if (!school) return { error: 'المدرسة غير موجودة.', status: 404 as const };
        if (db.users.some((u) => u.username === normalized)) {
          return { error: 'اسم المستخدم مستخدم بالفعل.', status: 409 as const };
        }
        const adminUser: StoredUser = {
          id: newId('usr'),
          schoolId: school.id,
          role: 'school_admin',
          name: name.trim(),
          username: normalized,
          passwordHash: hashSecret(password.trim()),
          issuedCodeEnc: encryptVaultText(password.trim(), db.vaultKey),
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        db.users.push(adminUser);
        return { admin: toSafeUser(adminUser, db) };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  // ==================== TEACHER MINIMAL ENDPOINT ====================
  // Teacher ONLY gets minimal class + section + student names/numbers for assigned classes/sections & subjects
  router.get(
    '/teacher/classes-students',
    requireAuth,
    requireRoles('teacher', 'school_admin'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const db = store.getDB();

      let classes = db.classes
        .filter((c) => c.schoolId === schoolId)
        .sort((a, b) => a.order - b.order);
      let sections = db.sections.filter((s) => s.schoolId === schoolId);
      if (user.role === 'teacher') {
        const allowedClasses = user.teacherClassIds || [];
        const allowedSections = user.teacherSectionIds || [];
        classes = classes.filter((c) => allowedClasses.includes(c.id));
        if (allowedSections.length > 0) {
          sections = sections.filter((s) => allowedSections.includes(s.id));
        } else {
          sections = sections.filter((s) => allowedClasses.includes(s.classId));
        }
      }

      const rawStudents = db.users.filter((u) => u.schoolId === schoolId && u.role === 'student');
      const allowedStudents =
        user.role === 'teacher'
          ? rawStudents.filter((s) => isTeacherAllowedStudent(user, s))
          : rawStudents;

      const students: TeacherStudentMinimal[] = allowedStudents.map((s) => {
        const cls = db.classes.find((c) => c.id === s.classId);
        const sec = db.sections.find((secItem) => secItem.id === s.sectionId);
        return {
          id: s.id,
          name: s.name,
          studentNumber: s.studentNumber,
          classId: s.classId,
          className: cls?.name,
          classColor: cls?.color,
          sectionId: s.sectionId,
          sectionName: sec?.name,
          sectionColor: sec?.color,
        };
      });

      res.json({
        classes,
        sections,
        students,
        teacherSubjects: user.role === 'teacher' ? getTeacherSubjects(user) : [],
      });
    },
  );

  // ==================== SCHOOL ADMIN ONLY OVERVIEW & STUDENT FILE ====================
  router.get(
    '/school/overview',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const db = store.getDB();

      const school = db.schools.find((s) => s.id === schoolId);
      const classes = db.classes
        .filter((c) => c.schoolId === schoolId)
        .sort((a, b) => a.order - b.order);
      const sections = db.sections.filter((s) => s.schoolId === schoolId);
      const teachers = db.users
        .filter((u) => u.schoolId === schoolId && u.role === 'teacher')
        .map((u) => toSafeUser(u, db));
      const students = db.users
        .filter((u) => u.schoolId === schoolId && u.role === 'student')
        .map((s) => toSafeUser(s, db));

      res.json({
        school,
        classes,
        sections,
        teachers,
        students,
      });
    },
  );

  router.get(
    '/school/students/:id/file',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const db = store.getDB();
      const student = db.users.find(
        (u) => u.id === id && u.schoolId === schoolId && u.role === 'student',
      );
      if (!student) {
        res.status(404).json({ error: 'الطالب غير موجود.' });
        return;
      }
      res.json(buildStudentFilePayload(student, db, 'school_admin'));
    },
  );

  // Student & Read-Only Parent own summary + report card (supports ?studentId for multi-child parents)
  router.get(
    '/student/summary',
    requireAuth,
    requireRoles('student', 'parent'),
    (req: AuthedRequest, res) => {
      const db = store.getDB();
      const scoped = resolveStudentScopeForRequest(req, db);
      if ('error' in scoped) {
        res.status(scoped.status).json({ error: scoped.error });
        return;
      }
      res.json(buildStudentFilePayload(scoped.student, db, req.auth!.effectiveRole));
    },
  );

  router.post(
    '/school/classes',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { name, order, color } = req.body as {
        name?: string;
        order?: number;
        color?: ClassColorKey;
      };
      if (!name?.trim()) {
        res.status(400).json({ error: 'يرجى إدخال اسم الصف الدراسي.' });
        return;
      }
      const created = await store.mutate((db) => {
        const schoolClasses = db.classes.filter((c) => c.schoolId === schoolId);
        const usedColors = new Set(schoolClasses.map((c) => c.color).filter(Boolean));
        const autoColor =
          color && CLASS_COLOR_PALETTE.includes(color)
            ? color
            : CLASS_COLOR_PALETTE.find((c) => !usedColors.has(c)) ||
              CLASS_COLOR_PALETTE[schoolClasses.length % CLASS_COLOR_PALETTE.length];

        const cls = {
          id: newId('cls'),
          schoolId,
          name: name.trim(),
          order: typeof order === 'number' ? order : schoolClasses.length + 1,
          color: autoColor,
          createdAt: new Date().toISOString(),
        };
        db.classes.push(cls);
        return cls;
      });
      res.status(201).json({ schoolClass: created });
    },
  );

  router.patch(
    '/school/classes/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const { name, color } = req.body as { name?: string; color?: ClassColorKey };
      const outcome = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === id && c.schoolId === schoolId);
        if (!cls) return { error: 'الصف غير موجود.', status: 404 as const };
        // One-time color lock: color is chosen only at class creation and cannot be changed afterward
        if (color && cls.color && color !== cls.color) {
          return {
            error: 'لا يمكن تغيير لون الصف بعد إنشائه؛ يُختار اللون مرة واحدة عند الإنشاء فقط.',
            status: 403 as const,
          };
        }
        if (name?.trim()) cls.name = name.trim();
        if (!cls.color && color && CLASS_COLOR_PALETTE.includes(color)) cls.color = color;
        return { schoolClass: cls };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  router.delete(
    '/school/classes/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === id && c.schoolId === schoolId);
        if (!cls) return false;
        db.classes = db.classes.filter((c) => c.id !== id);
        db.sections = db.sections.filter((s) => s.classId !== id);
        db.schedules = db.schedules.filter((sc) => sc.classId !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الصف غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.post(
    '/school/sections',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { classId, name, color } = req.body as {
        classId?: string;
        name?: string;
        color?: ClassColorKey;
      };
      if (!classId || !name?.trim()) {
        res.status(400).json({ error: 'يرجى اختيار الصف وإدخال اسم الشعبة.' });
        return;
      }
      const result = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
        if (!cls) return null;
        const classSections = db.sections.filter((s) => s.classId === classId && s.schoolId === schoolId);
        const usedColors = new Set(classSections.map((s) => s.color).filter(Boolean));
        const chosenColor =
          color && CLASS_COLOR_PALETTE.includes(color)
            ? color
            : CLASS_COLOR_PALETTE.find((c) => !usedColors.has(c) && c !== cls.color) ||
              CLASS_COLOR_PALETTE[(classSections.length + 2) % CLASS_COLOR_PALETTE.length];

        const section = {
          id: newId('sec'),
          schoolId,
          classId,
          name: name.trim(),
          color: chosenColor,
          createdAt: new Date().toISOString(),
        };
        db.sections.push(section);
        return section;
      });
      if (!result) {
        res.status(404).json({ error: 'الصف المختار غير موجود في مدرستك.' });
        return;
      }
      res.status(201).json({ section: result });
    },
  );

  router.delete(
    '/school/sections/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const sec = db.sections.find((s) => s.id === id && s.schoolId === schoolId);
        if (!sec) return false;
        db.sections = db.sections.filter((s) => s.id !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الشعبة غير موجودة.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // Create teacher with assigned classes, sections, and taught subject(s)
  router.post(
    '/school/teachers',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { name, username, password, teacherClassIds, teacherSectionIds, teacherSubjects, teacherSubject } =
        req.body as {
          name?: string;
          username?: string;
          password?: string;
          teacherClassIds?: string[];
          teacherSectionIds?: string[];
          teacherSubjects?: string[];
          teacherSubject?: string;
        };
      if (!name?.trim()) {
        res.status(400).json({ error: 'يرجى إدخال اسم المعلم.' });
        return;
      }

      const rawSubjects = Array.isArray(teacherSubjects)
        ? teacherSubjects
        : teacherSubject
          ? [teacherSubject]
          : [];
      const cleanSubjects = Array.from(
        new Set(rawSubjects.map((s) => String(s || '').trim()).filter(Boolean)),
      ).slice(0, 10);

      if (cleanSubjects.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد المادة الدراسية التي يدرسها المعلم.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const finalUsername = username?.trim()
          ? normalizeUsername(username)
          : generateUniqueUsername('t', name, db);
        if (isUsernameTaken(finalUsername, db)) {
          return { error: 'اسم المستخدم مسجل مسبقاً.', status: 409 as const };
        }
        const plainCode =
          password && password.trim().length >= 6 ? password.trim() : generateStudentCode(8);
        const validClassIds = Array.from(
          new Set(
            (teacherClassIds || []).filter((cid) =>
              db.classes.some((c) => c.id === cid && c.schoolId === schoolId),
            ),
          ),
        );
        if (validClassIds.length === 0) {
          return { error: 'يرجى اختيار صف واحد على الأقل للمعلم.', status: 400 as const };
        }

        let validSectionIds = Array.from(
          new Set(
            (teacherSectionIds || []).filter((sid) =>
              db.sections.some(
                (s) => s.id === sid && s.schoolId === schoolId && validClassIds.includes(s.classId),
              ),
            ),
          ),
        );
        const availableSections = db.sections.filter(
          (s) => s.schoolId === schoolId && validClassIds.includes(s.classId),
        );
        if (availableSections.length > 0 && validSectionIds.length === 0) {
          return { error: 'يرجى اختيار شعبة واحدة على الأقل من الصفوف المحددة.', status: 400 as const };
        }

        const teacher: StoredUser = {
          id: newId('usr'),
          schoolId,
          role: 'teacher',
          name: name.trim(),
          username: finalUsername,
          passwordHash: hashSecret(plainCode),
          issuedCodeEnc: encryptVaultText(plainCode, db.vaultKey),
          teacherClassIds: validClassIds,
          teacherSectionIds: validSectionIds,
          teacherSubjects: cleanSubjects,
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        db.users.push(teacher);
        const credentials: GeneratedStaffCredential = {
          id: teacher.id,
          role: 'teacher',
          name: teacher.name,
          username: teacher.username,
          code: plainCode,
        };
        return { teacher: toSafeUser(teacher, db), credentials };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.patch(
    '/school/teachers/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const { name, teacherClassIds, teacherSectionIds, teacherSubjects } = req.body as {
        name?: string;
        teacherClassIds?: string[];
        teacherSectionIds?: string[];
        teacherSubjects?: string[];
      };
      const outcome = await store.mutate((db) => {
        const teacher = db.users.find(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'teacher',
        );
        if (!teacher) return { error: 'المعلم غير موجود.', status: 404 as const };

        if (name?.trim()) teacher.name = name.trim();
        if (Array.isArray(teacherSubjects)) {
          const clean = Array.from(
            new Set(teacherSubjects.map((s) => String(s || '').trim()).filter(Boolean)),
          ).slice(0, 10);
          if (clean.length === 0) {
            return { error: 'يجب تحديد مادة واحدة على الأقل للمعلم.', status: 400 as const };
          }
          teacher.teacherSubjects = clean;
        }
        if (Array.isArray(teacherClassIds)) {
          const validClasses = Array.from(
            new Set(
              teacherClassIds.filter((cid) =>
                db.classes.some((c) => c.id === cid && c.schoolId === schoolId),
              ),
            ),
          );
          if (validClasses.length === 0) {
            return { error: 'يجب اختيار صف واحد على الأقل للمعلم.', status: 400 as const };
          }
          teacher.teacherClassIds = validClasses;
          const baseSections = Array.isArray(teacherSectionIds)
            ? teacherSectionIds
            : teacher.teacherSectionIds || [];
          const validSections = Array.from(
            new Set(
              baseSections.filter((sid) =>
                db.sections.some(
                  (s) => s.id === sid && s.schoolId === schoolId && validClasses.includes(s.classId),
                ),
              ),
            ),
          );
          const availableSections = db.sections.filter(
            (s) => s.schoolId === schoolId && validClasses.includes(s.classId),
          );
          if (availableSections.length > 0 && validSections.length === 0) {
            return { error: 'يجب اختيار شعبة واحدة على الأقل من الصفوف المحددة.', status: 400 as const };
          }
          teacher.teacherSectionIds = validSections;
        } else if (Array.isArray(teacherSectionIds)) {
          const activeClasses = teacher.teacherClassIds || [];
          const validSections = Array.from(
            new Set(
              teacherSectionIds.filter((sid) =>
                db.sections.some(
                  (s) => s.id === sid && s.schoolId === schoolId && activeClasses.includes(s.classId),
                ),
              ),
            ),
          );
          teacher.teacherSectionIds = validSections;
        }
        return { teacher: toSafeUser(teacher, db) };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  router.post(
    '/school/teachers/:id/regenerate-code',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const outcome = await store.mutate((db) => {
        const teacher = db.users.find(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'teacher',
        );
        if (!teacher) return null;
        const newCode = generateStudentCode(8);
        teacher.passwordHash = hashSecret(newCode);
        teacher.issuedCodeEnc = encryptVaultText(newCode, db.vaultKey);
        db.sessions = db.sessions.filter((s) => s.userId !== teacher.id);
        const credentials: GeneratedStaffCredential = {
          id: teacher.id,
          role: 'teacher',
          name: teacher.name,
          username: teacher.username,
          code: newCode,
        };
        return { credentials };
      });
      if (!outcome) {
        res.status(404).json({ error: 'المعلم غير موجود.' });
        return;
      }
      res.json(outcome);
    },
  );

  router.delete(
    '/school/teachers/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.users.some(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'teacher',
        );
        if (!exists) return false;
        db.users = db.users.filter((u) => u.id !== id);
        db.sessions = db.sessions.filter((s) => s.userId !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'المعلم غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // Add student with separate unique username + random code for BOTH Student AND Parent
  router.post(
    '/school/students',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const {
        name,
        classId,
        sectionId,
        username,
        password,
        studentNumber,
        studentPhone,
        parentPhone,
      } = req.body as {
        name?: string;
        classId?: string;
        sectionId?: string;
        username?: string;
        password?: string;
        studentNumber?: string;
        studentPhone?: string;
        parentPhone?: string;
      };

      if (!name?.trim() || !classId) {
        res.status(400).json({ error: 'يرجى إدخال اسم الطالب واختيار الصف.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
        if (!cls) return { error: 'الصف المختار غير موجود.', status: 404 as const };

        let sec = sectionId
          ? db.sections.find(
              (s) => s.id === sectionId && s.classId === cls.id && s.schoolId === schoolId,
            )
          : db.sections.find((s) => s.classId === cls.id && s.schoolId === schoolId);
        if (!sec) {
          sec = {
            id: newId('sec'),
            schoolId,
            classId: cls.id,
            name: 'شعبة أ',
            createdAt: new Date().toISOString(),
          };
          db.sections.push(sec);
        }

        const finalUsername = username?.trim()
          ? normalizeUsername(username)
          : generateStudentUsername(name, db);
        if (isUsernameTaken(finalUsername, db)) {
          return { error: 'اسم المستخدم هذا مستخدم لحساب آخر.', status: 409 as const };
        }

        const finalParentUsername = generateParentUsername(finalUsername, db);
        const plainCode = generateStudentCode(8);
        let plainParentCode = generateStudentCode(8);
        while (plainParentCode === plainCode) {
          plainParentCode = generateStudentCode(8);
        }
        const plainPassword =
          password && password.trim().length >= 4 ? password.trim() : plainCode;
        const finalStudentNumber =
          studentNumber?.trim() || generateStudentNumber(schoolId, db);

        const student: StoredUser = {
          id: newId('usr'),
          schoolId,
          role: 'student',
          name: name.trim(),
          username: finalUsername,
          passwordHash: hashSecret(plainPassword),
          studentCodeHash: hashSecret(plainCode),
          issuedCodeEnc: encryptVaultText(plainCode, db.vaultKey),
          parentUsername: finalParentUsername,
          parentCodeHash: hashSecret(plainParentCode),
          issuedParentCodeEnc: encryptVaultText(plainParentCode, db.vaultKey),
          studentNumber: finalStudentNumber,
          studentPhone: studentPhone?.trim() || undefined,
          parentPhone: parentPhone?.trim() || undefined,
          classId: cls.id,
          sectionId: sec.id,
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        db.users.push(student);

        if (typeof cls.annualFee === 'number' && cls.annualFee > 0) {
          db.tuitionAccounts.push({
            id: newId('tua'),
            schoolId,
            studentId: student.id,
            totalFee: Math.floor(cls.annualFee),
            discountAmount: 0,
            dueDate: cls.feeDueDate,
            notes: cls.feeNotes,
            updatedAt: new Date().toISOString(),
          });
        }

        const credentials: GeneratedStudentCredential = {
          id: student.id,
          name: student.name,
          studentNumber: finalStudentNumber,
          username: student.username,
          code: plainCode,
          parentUsername: finalParentUsername,
          parentCode: plainParentCode,
          password: plainPassword,
          studentPhone: student.studentPhone,
          parentPhone: student.parentPhone,
          className: cls.name,
          sectionName: sec.name,
        };
        return { student: toSafeUser(student, db), credentials };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.patch(
    '/school/students/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const { name, studentNumber, studentPhone, parentPhone, classId, sectionId } = req.body as {
        name?: string;
        studentNumber?: string;
        studentPhone?: string;
        parentPhone?: string;
        classId?: string;
        sectionId?: string;
      };

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود.', status: 404 as const };
        if (name?.trim()) student.name = name.trim();
        if (studentNumber !== undefined) student.studentNumber = studentNumber.trim() || undefined;
        if (studentPhone !== undefined) student.studentPhone = studentPhone.trim() || undefined;
        if (parentPhone !== undefined) student.parentPhone = parentPhone.trim() || undefined;
        if (classId && classId !== student.classId) {
          const newCls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
          if (newCls) {
            if (typeof newCls.annualFee === 'number') {
              const calc = computeStudentTuitionData(db, schoolId, student.id);
              const committed = calc.paidAmount + calc.discountAmount;
              if (newCls.annualFee < committed) {
                return {
                  error: `لا يمكن نقل الطالب إلى صف قسطه (${newCls.annualFee.toLocaleString('en-US')}) أقل من المدفوعات والخصومات المسجلة (${committed.toLocaleString('en-US')}).`,
                  status: 400 as const,
                };
              }
              let acc = db.tuitionAccounts.find(
                (a) => a.schoolId === schoolId && a.studentId === student.id,
              );
              if (acc) {
                acc.totalFee = newCls.annualFee;
                acc.dueDate = newCls.feeDueDate;
                acc.updatedAt = new Date().toISOString();
              } else {
                db.tuitionAccounts.push({
                  id: newId('tua'),
                  schoolId,
                  studentId: student.id,
                  totalFee: newCls.annualFee,
                  discountAmount: calc.discountAmount,
                  dueDate: newCls.feeDueDate,
                  notes: newCls.feeNotes,
                  updatedAt: new Date().toISOString(),
                });
              }
              recalculateStudentRemainingTimeline(db, schoolId, student.id);
            }
            student.classId = classId;
          }
        }
        if (sectionId && db.sections.some((s) => s.id === sectionId && s.schoolId === schoolId)) {
          student.sectionId = sectionId;
        }
        return { student: toSafeUser(student, db) };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  router.post(
    '/school/students/import',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { rows } = req.body as {
        rows?: Array<{
          name?: string;
          className?: string;
          sectionName?: string;
          studentPhone?: string;
          parentPhone?: string;
        }>;
      };

      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'لا توجد صفوف صالحة للاستيراد.' });
        return;
      }
      if (rows.length > 300) {
        res.status(400).json({ error: 'الحد الأقصى للاستيراد في الدفعة الواحدة 300 طالب.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const credentials: GeneratedStudentCredential[] = [];

        for (const row of rows) {
          const name = row.name?.trim();
          const className = row.className?.trim();
          const sectionName = row.sectionName?.trim() || 'شعبة أ';
          if (!name || !className) continue;

          let cls = db.classes.find(
            (c) => c.schoolId === schoolId && c.name.trim() === className,
          );
          if (!cls) {
            const schoolClasses = db.classes.filter((c) => c.schoolId === schoolId);
            const usedColors = new Set(schoolClasses.map((c) => c.color).filter(Boolean));
            const autoColor =
              CLASS_COLOR_PALETTE.find((c) => !usedColors.has(c)) ||
              CLASS_COLOR_PALETTE[schoolClasses.length % CLASS_COLOR_PALETTE.length];
            cls = {
              id: newId('cls'),
              schoolId,
              name: className,
              order: schoolClasses.length + 1,
              color: autoColor,
              createdAt: new Date().toISOString(),
            };
            db.classes.push(cls);
          }

          let sec = db.sections.find(
            (s) =>
              s.schoolId === schoolId && s.classId === cls!.id && s.name.trim() === sectionName,
          );
          if (!sec) {
            sec = {
              id: newId('sec'),
              schoolId,
              classId: cls.id,
              name: sectionName,
              createdAt: new Date().toISOString(),
            };
            db.sections.push(sec);
          }

          const finalUsername = generateStudentUsername(name, db);
          const finalParentUsername = generateParentUsername(finalUsername, db);
          const plainCode = generateStudentCode(8);
          let plainParentCode = generateStudentCode(8);
          while (plainParentCode === plainCode) {
            plainParentCode = generateStudentCode(8);
          }
          const stuNum = generateStudentNumber(schoolId, db);
          const student: StoredUser = {
            id: newId('usr'),
            schoolId,
            role: 'student',
            name,
            username: finalUsername,
            passwordHash: hashSecret(plainCode),
            studentCodeHash: hashSecret(plainCode),
            issuedCodeEnc: encryptVaultText(plainCode, db.vaultKey),
            parentUsername: finalParentUsername,
            parentCodeHash: hashSecret(plainParentCode),
            issuedParentCodeEnc: encryptVaultText(plainParentCode, db.vaultKey),
            studentNumber: stuNum,
            studentPhone: row.studentPhone?.trim() || undefined,
            parentPhone: row.parentPhone?.trim() || undefined,
            classId: cls.id,
            sectionId: sec.id,
            isActive: true,
            createdAt: new Date().toISOString(),
          };
          db.users.push(student);

          if (typeof cls.annualFee === 'number' && cls.annualFee > 0) {
            db.tuitionAccounts.push({
              id: newId('tua'),
              schoolId,
              studentId: student.id,
              totalFee: Math.floor(cls.annualFee),
              discountAmount: 0,
              dueDate: cls.feeDueDate,
              notes: cls.feeNotes,
              updatedAt: new Date().toISOString(),
            });
          }

          credentials.push({
            id: student.id,
            name: student.name,
            studentNumber: stuNum,
            username: student.username,
            code: plainCode,
            parentUsername: finalParentUsername,
            parentCode: plainParentCode,
            password: plainCode,
            studentPhone: student.studentPhone,
            parentPhone: student.parentPhone,
            className: cls.name,
            sectionName: sec.name,
          });
        }

        return { createdCount: credentials.length, credentials };
      });

      if (outcome.createdCount === 0) {
        res.status(400).json({ error: 'تأكد من وجود عمودي "الاسم" و"الصف" في الملف.' });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.post(
    '/school/students/:id/regenerate-code',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const { target = 'both' } = (req.body || {}) as {
        target?: 'student' | 'parent' | 'both';
      };

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return null;

        let newStudentCode = 'لم يتغير';
        let newParentCode = 'لم يتغير';

        if (!student.parentUsername) {
          student.parentUsername = generateParentUsername(student.username, db);
        }

        if (target === 'student' || target === 'both') {
          newStudentCode = generateStudentCode(8);
          student.passwordHash = hashSecret(newStudentCode);
          student.studentCodeHash = hashSecret(newStudentCode);
          student.issuedCodeEnc = encryptVaultText(newStudentCode, db.vaultKey);
        } else if (student.issuedCodeEnc) {
          const existingCode = decryptVaultText(student.issuedCodeEnc, db.vaultKey);
          if (existingCode) newStudentCode = existingCode;
        }

        if (target === 'parent' || target === 'both') {
          newParentCode = generateStudentCode(8);
          while (newParentCode === newStudentCode) {
            newParentCode = generateStudentCode(8);
          }
          student.parentCodeHash = hashSecret(newParentCode);
          student.issuedParentCodeEnc = encryptVaultText(newParentCode, db.vaultKey);
        } else if (student.issuedParentCodeEnc) {
          const existingParentCode = decryptVaultText(student.issuedParentCodeEnc, db.vaultKey);
          if (existingParentCode) newParentCode = existingParentCode;
        }

        db.sessions = db.sessions.filter((s) => s.userId !== student.id);

        const cls = db.classes.find((c) => c.id === student.classId);
        const sec = db.sections.find((s) => s.id === student.sectionId);

        const credentials: GeneratedStudentCredential = {
          id: student.id,
          name: student.name,
          studentNumber: student.studentNumber || '—',
          username: student.username,
          code: newStudentCode,
          parentUsername: student.parentUsername,
          parentCode: newParentCode,
          studentPhone: student.studentPhone,
          parentPhone: student.parentPhone,
          className: cls?.name || '—',
          sectionName: sec?.name || '—',
        };
        return { credentials };
      });
      if (!outcome) {
        res.status(404).json({ error: 'الطالب غير موجود.' });
        return;
      }
      res.json(outcome);
    },
  );

  router.delete(
    '/school/students/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.users.some(
          (u) => u.id === id && u.schoolId === schoolId && u.role === 'student',
        );
        if (!exists) return false;
        db.users = db.users.filter((u) => u.id !== id);
        db.sessions = db.sessions.filter((s) => s.userId !== id);
        db.grades = db.grades.filter((g) => g.studentId !== id);
        db.attendance = db.attendance.filter((a) => a.studentId !== id);
        db.behaviorNotes = db.behaviorNotes.filter((b) => b.studentId !== id);
        db.directMessages = db.directMessages.filter((m) => m.studentId !== id);
        db.notifications = db.notifications.filter((n) => n.userId !== id);
        db.homeworkChecks = (db.homeworkChecks || []).filter((hc) => hc.studentId !== id);
        db.homeworkSubmissions = db.homeworkSubmissions.filter((hs) => hs.studentId !== id);
        db.readReceipts = db.readReceipts.filter((rr) => rr.studentId !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الطالب غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== POSTS (ANNOUNCEMENTS & HOMEWORK) ====================
  router.get(
    '/posts',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.json({ posts: [] });
        return;
      }
    const db = store.getDB();
    let targetStudent = user;
    if (role === 'student' || role === 'parent') {
      const scoped = resolveStudentScopeForRequest(req, db);
      if ('error' in scoped) {
        res.status(scoped.status).json({ error: scoped.error });
        return;
      }
      targetStudent = scoped.student;
    }

    let posts = db.posts.filter((p) => p.schoolId === user.schoolId);

    if (role === 'student' || role === 'parent') {
      posts = posts.filter((p) => isPostVisibleToStudent(p, targetStudent));
    } else if (role === 'teacher') {
      // Teacher ONLY sees homework they posted
      posts = posts.filter((p) => p.type === 'homework' && p.authorId === user.id);
    }

    const savedSet = new Set(
      db.savedPosts.filter((sp) => sp.userId === targetStudent.id).map((sp) => sp.postId),
    );

    const enriched = posts
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((p) => {
        const cls = p.targetClassId ? db.classes.find((c) => c.id === p.targetClassId) : undefined;
        const sec = p.targetSectionId
          ? db.sections.find((s) => s.id === p.targetSectionId)
          : undefined;
        const mySubmission =
          (role === 'student' || role === 'parent') && p.type === 'homework'
            ? db.homeworkSubmissions.find(
                (s) => s.postId === p.id && s.studentId === targetStudent.id,
              ) || null
            : undefined;
        const submissionsCount =
          (role === 'school_admin' || role === 'teacher') && p.type === 'homework'
            ? db.homeworkSubmissions.filter((s) => s.postId === p.id).length
            : undefined;
        return {
          ...p,
          targetClassName: cls?.name,
          targetSectionName: sec?.name,
          isSaved: savedSet.has(p.id),
          mySubmission,
          submissionsCount,
        };
      });

    res.json({ posts: enriched });
    },
  );

  router.post(
    '/posts',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { type, title, body, subject, dueDate, targetScope, targetClassId, targetSectionId, images } =
        req.body as {
          type?: 'announcement' | 'homework';
          title?: string;
          body?: string;
          subject?: string;
          dueDate?: string;
          targetScope?: 'school' | 'class' | 'section';
          targetClassId?: string;
          targetSectionId?: string;
          images?: string[];
        };

      if (!title?.trim() || !body?.trim() || (type !== 'announcement' && type !== 'homework')) {
        res.status(400).json({ error: 'يرجى إدخال نوع المنشور والعنوان والمحتوى.' });
        return;
      }
      // STRICT SERVER-SIDE TEACHER RESTRICTION: Teachers can ONLY post homework!
      if (user.role === 'teacher' && type !== 'homework') {
        res.status(403).json({ error: 'صلاحية المعلم تقتصر على نشر الواجبات وإدخال الدرجات فقط.' });
        return;
      }
      if (type === 'homework' && (!subject?.trim() || !dueDate?.trim())) {
        res.status(400).json({ error: 'يرجى تحديد المادة وتاريخ التسليم للواجب.' });
        return;
      }
      if (targetScope !== 'school' && targetScope !== 'class' && targetScope !== 'section') {
        res.status(400).json({ error: 'يرجى تحديد الفئة المستهدفة.' });
        return;
      }
      if (user.role === 'teacher' && !isTeacherAllowedSubject(user, subject)) {
        res.status(403).json({
          error: 'يمكن للمعلم نشر الواجبات للمادة الدراسية المخصصة له فقط.',
        });
        return;
      }
      if (user.role === 'teacher' && targetScope === 'school') {
        res.status(403).json({ error: 'يمكن للمعلم النشر لصفوفه وشعبه المخصصة فقط.' });
        return;
      }

      const safeImages = Array.isArray(images) ? images.filter(isValidImageUrl).slice(0, 4) : [];

      const outcome = await store.mutate((db) => {
        if (targetScope === 'class') {
          const cls = db.classes.find((c) => c.id === targetClassId && c.schoolId === schoolId);
          if (!cls) return { error: 'الصف المستهدف غير موجود.', status: 404 as const };
          if (user.role === 'teacher') {
            if (!(user.teacherClassIds || []).includes(cls.id)) {
              return { error: 'هذا الصف غير مخصص لك.', status: 403 as const };
            }
            const allowedSections = user.teacherSectionIds || [];
            if (allowedSections.length > 0) {
              const clsSections = db.sections.filter((s) => s.classId === cls.id && s.schoolId === schoolId);
              if (clsSections.some((s) => !allowedSections.includes(s.id))) {
                return {
                  error: 'أنت مخصص لشعبة محددة في هذا الصف؛ يرجى اختيار الشعبة المخصصة لك.',
                  status: 403 as const,
                };
              }
            }
          }
        }
        if (targetScope === 'section') {
          const sec = db.sections.find((s) => s.id === targetSectionId && s.schoolId === schoolId);
          if (!sec) return { error: 'الشعبة المستهدفة غير موجودة.', status: 404 as const };
          if (user.role === 'teacher') {
            const allowedSections = user.teacherSectionIds || [];
            const isAllowed =
              allowedSections.length > 0
                ? allowedSections.includes(sec.id)
                : (user.teacherClassIds || []).includes(sec.classId);
            if (!isAllowed) {
              return { error: 'هذه الشعبة غير مخصصة لك.', status: 403 as const };
            }
          }
        }

        const secObj =
          targetScope === 'section'
            ? db.sections.find((s) => s.id === targetSectionId && s.schoolId === schoolId)
            : undefined;

        const post: Post = {
          id: newId('post'),
          schoolId,
          authorId: user.id,
          authorName: user.name,
          authorRole: user.role,
          type,
          title: title.trim(),
          body: body.trim(),
          subject: type === 'homework' ? subject?.trim() : undefined,
          dueDate: type === 'homework' ? dueDate?.trim() : undefined,
          targetScope,
          targetClassId:
            targetScope === 'class'
              ? targetClassId
              : targetScope === 'section'
                ? secObj?.classId
                : undefined,
          targetSectionId: targetScope === 'section' ? targetSectionId : undefined,
          images: safeImages,
          createdAt: new Date().toISOString(),
        };
        db.posts.unshift(post);

        const targetStudents = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student' && isPostVisibleToStudent(post, u),
        );
        for (const stu of targetStudents) {
          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: stu.id,
            type: post.type === 'homework' ? 'homework' : 'post',
            targetAudience: 'both',
            title: post.type === 'homework' ? `واجب جديد: ${post.subject}` : 'تبليغ مدرسي جديد',
            message: `${post.authorName}: ${post.title}`,
            relatedId: post.id,
            isRead: false,
            parentIsRead: false,
            createdAt: post.createdAt,
          });
        }

        return { post };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.delete(
    '/posts/:id',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const { id } = req.params;
      const outcome = await store.mutate((db) => {
        const post = db.posts.find((p) => p.id === id && p.schoolId === user.schoolId);
        if (!post) return { error: 'المنشور غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && post.authorId !== user.id) {
          return { error: 'يمكنك حذف واجباتك فقط.', status: 403 as const };
        }
        db.posts = db.posts.filter((p) => p.id !== id);
        db.savedPosts = db.savedPosts.filter((sp) => sp.postId !== id);
        db.homeworkSubmissions = db.homeworkSubmissions.filter((hs) => hs.postId !== id);
        db.homeworkChecks = (db.homeworkChecks || []).filter((hc) => hc.postId !== id);
        db.readReceipts = db.readReceipts.filter((rr) => !(rr.itemType === 'post' && rr.itemId === id));
        return { ok: true };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.post(
    '/posts/:id/save',
    requireAuth,
    requireRoles('school_admin', 'student'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      if (!user.schoolId) {
        res.status(403).json({ error: 'غير متاح لهذا الحساب.' });
        return;
      }
      const { id } = req.params;
      const outcome = await store.mutate((db) => {
        const post = db.posts.find((p) => p.id === id && p.schoolId === user.schoolId);
        if (!post) return { error: 'المنشور غير موجود.', status: 404 as const };
        if (user.role === 'student' && !isPostVisibleToStudent(post, user)) {
          return { error: 'غير مصرح لك بالوصول لهذا المنشور.', status: 403 as const };
        }
        const existing = db.savedPosts.find((sp) => sp.userId === user.id && sp.postId === id);
        if (existing) {
          db.savedPosts = db.savedPosts.filter((sp) => sp.id !== existing.id);
          return { isSaved: false };
        }
        db.savedPosts.push({
          id: newId('sav'),
          userId: user.id,
          schoolId: user.schoolId!,
          postId: id,
          createdAt: new Date().toISOString(),
        });
        return { isSaved: true };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== GRADES (SINGLE & BATCH FOR TEACHER + ADMIN) ====================
  router.get(
    '/grades',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.status(403).json({ error: 'غير متاح لهذا الدور.' });
        return;
      }
    const requestedStudentId =
      typeof req.query.studentId === 'string' ? req.query.studentId.trim() : undefined;

    const db = store.getDB();
    let grades = db.grades.filter((g) => g.schoolId === user.schoolId);

    if (role === 'student' || role === 'parent') {
      const scoped = resolveStudentScopeForRequest(req, db);
      if ('error' in scoped) {
        res.status(scoped.status).json({ error: scoped.error });
        return;
      }
      grades = grades.filter((g) => g.studentId === scoped.student.id);
    } else if (role === 'teacher') {
      grades = grades.filter((g) => {
        const stu = db.users.find((u) => u.id === g.studentId);
        return stu ? isTeacherAllowedStudent(user, stu) && isTeacherAllowedSubject(user, g.subject) : false;
      });
      if (requestedStudentId) {
        const stu = db.users.find(
          (u) => u.id === requestedStudentId && u.schoolId === user.schoolId,
        );
        if (!stu || !isTeacherAllowedStudent(user, stu)) {
          res.status(403).json({ error: 'هذا الطالب ليس ضمن صفوفك وشعبك المخصصة.' });
          return;
        }
        grades = grades.filter((g) => g.studentId === requestedStudentId);
      }
    } else if (requestedStudentId) {
      grades = grades.filter((g) => g.studentId === requestedStudentId);
    }

    const enriched = grades
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((g) => {
        const stu = db.users.find((u) => u.id === g.studentId);
        const teacher = db.users.find((u) => u.id === g.teacherId);
        return {
          ...g,
          studentName: stu?.name || 'طالب',
          classId: stu?.classId,
          sectionId: stu?.sectionId,
          teacherName: teacher?.name || 'المعلم',
        };
      });

    res.json({ grades: enriched });
    },
  );

  // Batch grade save for Teacher ("Class -> Subject -> Student list -> ONE Save button")
  router.post(
    '/grades/batch',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { subject, examType, maxScore, date, entries } = req.body as {
        subject?: string;
        examType?: string;
        maxScore?: number;
        date?: string;
        entries?: Array<{ studentId?: string; score?: number; notes?: string }>;
      };

      if (
        !subject?.trim() ||
        !examType?.trim() ||
        typeof maxScore !== 'number' ||
        maxScore <= 0 ||
        !date?.trim() ||
        !Array.isArray(entries) ||
        entries.length === 0
      ) {
        res.status(400).json({ error: 'يرجى تحديد المادة ونوع التقييم وإدخال درجة واحدة على الأقل.' });
        return;
      }

      if (user.role === 'teacher' && !isTeacherAllowedSubject(user, subject)) {
        res.status(403).json({
          error: `لا يمكنك رصد درجات لمادة "${subject.trim()}". صلاحيتك مقتصرة على المادة المخصصة لك (${getTeacherSubjects(user).join('، ') || 'غير محددة'}).`,
        });
        return;
      }

      const outcome = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        let savedCount = 0;

        for (const item of entries) {
          if (
            !item.studentId ||
            typeof item.score !== 'number' ||
            Number.isNaN(item.score) ||
            item.score < 0 ||
            item.score > maxScore
          ) {
            continue;
          }

          const student = db.users.find(
            (u) => u.id === item.studentId && u.schoolId === schoolId && u.role === 'student',
          );
          if (!student) {
            return { error: 'تم العثور على طالب غير تابع للمدرسة.', status: 403 as const };
          }
          if (user.role === 'teacher' && !isTeacherAllowedStudent(user, student)) {
            return { error: 'لا يمكنك إدخال درجات لطالب خارج صفوفك وشعبك المخصصة.', status: 403 as const };
          }

          const grade = {
            id: newId('grd'),
            schoolId,
            studentId: student.id,
            teacherId: user.id,
            subject: subject.trim(),
            examType: examType.trim(),
            score: item.score,
            maxScore,
            date: date.trim(),
            notes: item.notes?.trim() || undefined,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          db.grades.unshift(grade);

          db.gradeAuditLogs.unshift({
            id: newId('alog'),
            schoolId,
            gradeId: grade.id,
            studentId: student.id,
            studentName: student.name,
            subject: grade.subject,
            action: 'create',
            actorId: user.id,
            actorName: user.name,
            actorRole: user.role,
            newValue: `${item.score} / ${maxScore} (${grade.examType})`,
            timestamp: nowIso,
          });

          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: student.id,
            type: 'grade',
            targetAudience: 'both',
            title: `درجة جديدة في ${grade.subject}`,
            message: `${grade.examType}: ${item.score} من ${maxScore}`,
            relatedId: grade.id,
            isRead: false,
            parentIsRead: false,
            createdAt: nowIso,
          });
          savedCount += 1;
        }

        return { savedCount };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      if (outcome.savedCount === 0) {
        res.status(400).json({ error: 'لم يتم حفظ أي درجة. تأكد أن الدرجات بين 0 والنهاية العظمى.' });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.post(
    '/grades',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { studentId, subject, examType, score, maxScore, date, notes } = req.body as {
        studentId?: string;
        subject?: string;
        examType?: string;
        score?: number;
        maxScore?: number;
        date?: string;
        notes?: string;
      };

      if (
        !studentId ||
        !subject?.trim() ||
        !examType?.trim() ||
        typeof score !== 'number' ||
        typeof maxScore !== 'number' ||
        maxScore <= 0 ||
        score < 0 ||
        score > maxScore ||
        !date?.trim()
      ) {
        res.status(400).json({ error: 'يرجى التحقق من جميع حقول الدرجة.' });
        return;
      }

      if (user.role === 'teacher' && !isTeacherAllowedSubject(user, subject)) {
        res.status(403).json({
          error: `لا يمكنك رصد درجات لمادة "${subject.trim()}". صلاحيتك مقتصرة على المادة المخصصة لك فقط.`,
        });
        return;
      }

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === studentId && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود في مدرستك.', status: 404 as const };
        if (user.role === 'teacher' && !isTeacherAllowedStudent(user, student)) {
          return { error: 'لا يمكنك رصد درجات لطالب خارج صفوفك وشعبك المخصصة.', status: 403 as const };
        }

        const nowIso = new Date().toISOString();
        const grade = {
          id: newId('grd'),
          schoolId,
          studentId: student.id,
          teacherId: user.id,
          subject: subject.trim(),
          examType: examType.trim(),
          score,
          maxScore,
          date: date.trim(),
          notes: notes?.trim() || undefined,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.grades.unshift(grade);

        db.gradeAuditLogs.unshift({
          id: newId('alog'),
          schoolId,
          gradeId: grade.id,
          studentId: student.id,
          studentName: student.name,
          subject: grade.subject,
          action: 'create',
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          newValue: `${score} / ${maxScore} (${grade.examType})`,
          timestamp: nowIso,
        });

        db.notifications.unshift({
          id: newId('not'),
          schoolId,
          userId: student.id,
          type: 'grade',
          targetAudience: 'both',
          title: `تم رصد درجة جديدة في ${grade.subject}`,
          message: `${grade.examType}: ${score} من ${maxScore}`,
          relatedId: grade.id,
          isRead: false,
          parentIsRead: false,
          createdAt: nowIso,
        });

        return {
          grade: {
            ...grade,
            studentName: student.name,
            teacherName: user.name,
          },
        };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.patch(
    '/grades/:id',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { id } = req.params;
      const { score, maxScore, notes } = req.body as {
        score?: number;
        maxScore?: number;
        notes?: string;
      };

      const outcome = await store.mutate((db) => {
        const grade = db.grades.find((g) => g.id === id && g.schoolId === schoolId);
        if (!grade) return { error: 'الدرجة غير موجودة.', status: 404 as const };
        const student = db.users.find((u) => u.id === grade.studentId && u.schoolId === schoolId);
        if (!student) return { error: 'الطالب غير موجود.', status: 404 as const };
        if (user.role === 'teacher') {
          if (!isTeacherAllowedStudent(user, student)) {
            return { error: 'لا يمكنك تعديل درجات طالب خارج صفوفك وشعبك المخصصة.', status: 403 as const };
          }
          if (!isTeacherAllowedSubject(user, grade.subject)) {
            return { error: 'لا يمكنك تعديل درجات مادة غير مخصصة لك.', status: 403 as const };
          }
        }

        const nextMax = typeof maxScore === 'number' ? maxScore : grade.maxScore;
        const nextScore = typeof score === 'number' ? score : grade.score;
        if (nextMax <= 0 || nextScore < 0 || nextScore > nextMax) {
          return { error: 'قيمة الدرجة غير صالحة.', status: 400 as const };
        }

        const prevVal = `${grade.score} / ${grade.maxScore} (${grade.examType})`;
        grade.score = nextScore;
        grade.maxScore = nextMax;
        if (notes !== undefined) grade.notes = notes.trim() || undefined;
        grade.updatedAt = new Date().toISOString();

        db.gradeAuditLogs.unshift({
          id: newId('alog'),
          schoolId,
          gradeId: grade.id,
          studentId: student.id,
          studentName: student.name,
          subject: grade.subject,
          action: 'update',
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          previousValue: prevVal,
          newValue: `${grade.score} / ${grade.maxScore} (${grade.examType})`,
          timestamp: grade.updatedAt,
        });

        return { grade };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  router.delete(
    '/grades/:id',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { id } = req.params;

      const outcome = await store.mutate((db) => {
        const grade = db.grades.find((g) => g.id === id && g.schoolId === schoolId);
        if (!grade) return { error: 'الدرجة غير موجودة.', status: 404 as const };
        const student = db.users.find((u) => u.id === grade.studentId && u.schoolId === schoolId);
        if (user.role === 'teacher') {
          if (!student || !isTeacherAllowedStudent(user, student)) {
            return { error: 'لا يمكنك حذف درجات طالب خارج صفوفك وشعبك المخصصة.', status: 403 as const };
          }
          if (!isTeacherAllowedSubject(user, grade.subject)) {
            return { error: 'لا يمكنك حذف درجات مادة غير مخصصة لك.', status: 403 as const };
          }
        }

        db.grades = db.grades.filter((g) => g.id !== id);
        db.gradeAuditLogs.unshift({
          id: newId('alog'),
          schoolId,
          gradeId: grade.id,
          studentId: grade.studentId,
          studentName: student?.name || 'طالب',
          subject: grade.subject,
          action: 'delete',
          actorId: user.id,
          actorName: user.name,
          actorRole: user.role,
          previousValue: `${grade.score} / ${grade.maxScore} (${grade.examType})`,
          timestamp: new Date().toISOString(),
        });
        return { ok: true };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.get(
    '/grades/audit-logs',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const db = store.getDB();
      const logs = db.gradeAuditLogs.filter((l) => l.schoolId === user.schoolId);
      res.json({ logs: logs.slice(0, 100) });
    },
  );

  // ==================== ATTENDANCE (ADMIN MANAGES, STUDENT/PARENT READS OWN) ====================
  router.get(
    '/attendance',
    requireAuth,
    requireRoles('school_admin', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.status(403).json({ error: 'غير متاح لهذا الدور.' });
        return;
      }
      const requestedStudentId =
        typeof req.query.studentId === 'string' ? req.query.studentId.trim() : undefined;
      const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;

      const db = store.getDB();
      let records = db.attendance.filter((a) => a.schoolId === user.schoolId);

      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        records = records.filter((a) => a.studentId === scoped.student.id);
      } else if (requestedStudentId) {
        records = records.filter((a) => a.studentId === requestedStudentId);
      }

      if (dateFilter) {
        records = records.filter((a) => a.date === dateFilter);
      }

      const enriched = records
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((a) => {
          const stu = db.users.find((u) => u.id === a.studentId);
          const teacher = db.users.find((u) => u.id === a.teacherId);
          return {
            ...a,
            studentName: stu?.name || 'طالب',
            teacherName: teacher?.name || 'الإدارة',
          };
        });

      res.json({ records: enriched });
    },
  );

  router.post(
    '/attendance/bulk',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { date, records } = req.body as {
        date?: string;
        records?: Array<{ studentId?: string; status?: AttendanceStatus; notes?: string }>;
      };

      if (!date?.trim() || !Array.isArray(records) || records.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد التاريخ وقائمة الطلاب.' });
        return;
      }

      const dateStr = date.trim();
      const outcome = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        let savedCount = 0;

        for (const item of records) {
          if (
            !item.studentId ||
            (item.status !== 'present' && item.status !== 'absent' && item.status !== 'late')
          ) {
            continue;
          }
          const student = db.users.find(
            (u) => u.id === item.studentId && u.schoolId === schoolId && u.role === 'student',
          );
          if (!student) {
            return { error: 'تم العثور على طالب غير تابع لمدرستك.', status: 403 as const };
          }

          const existing = db.attendance.find(
            (a) => a.studentId === student.id && a.date === dateStr,
          );
          if (existing) {
            existing.status = item.status;
            existing.method = 'manual';
            existing.notes = item.notes?.trim() || undefined;
            existing.teacherId = user.id;
            existing.updatedAt = nowIso;
          } else {
            db.attendance.unshift({
              id: newId('att'),
              schoolId,
              studentId: student.id,
              classId: student.classId || '',
              sectionId: student.sectionId || '',
              teacherId: user.id,
              date: dateStr,
              status: item.status,
              method: 'manual',
              notes: item.notes?.trim() || undefined,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          const attRelId = `att_${student.id}_${dateStr}`;
          db.notifications = db.notifications.filter(
            (n) => !(n.userId === student.id && n.relatedId === attRelId),
          );

          if (item.status === 'absent' || item.status === 'late') {
            const label = item.status === 'absent' ? 'غائب' : 'متأخر';
            db.notifications.unshift({
              id: newId('not'),
              schoolId,
              userId: student.id,
              type: 'attendance',
              targetAudience: 'parent',
              title: `إشعار حضور للطالب (${label})`,
              message: `تم تسجيل حالة ${student.name} بتاريخ ${dateStr}: ${label}${item.notes ? ` — ${item.notes}` : ''}`,
              relatedId: attRelId,
              isRead: true,
              parentIsRead: false,
              createdAt: nowIso,
            });
          }
          savedCount += 1;
        }

        return { savedCount };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== BEHAVIOR NOTES (ADMIN WRITES, STUDENT/PARENT READS OWN) ====================
  router.get(
    '/behavior',
    requireAuth,
    requireRoles('school_admin', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      const db = store.getDB();
      let notes = db.behaviorNotes.filter((b) => b.schoolId === user.schoolId);
      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        notes = notes.filter((b) => b.studentId === scoped.student.id);
      } else if (typeof req.query.studentId === 'string' && req.query.studentId) {
        notes = notes.filter((b) => b.studentId === req.query.studentId);
      }
      notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ behaviorNotes: notes });
    },
  );

  router.post(
    '/behavior',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { studentId, tag, note, date } = req.body as {
        studentId?: string;
        tag?: string;
        note?: string;
        date?: string;
      };

      if (!studentId || !tag?.trim() || !note?.trim()) {
        res.status(400).json({ error: 'يرجى تحديد التصنيف السلوكي وكتابة الملاحظة.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === studentId && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود.', status: 404 as const };

        const nowIso = new Date().toISOString();
        const entry = {
          id: newId('beh'),
          schoolId,
          studentId: student.id,
          studentName: student.name,
          authorId: user.id,
          authorName: user.name,
          tag: tag.trim(),
          note: note.trim(),
          date: date?.trim() || getBaghdadTodayYmd(),
          createdAt: nowIso,
        };
        db.behaviorNotes.unshift(entry);

        db.notifications.unshift({
          id: newId('not'),
          schoolId,
          userId: student.id,
          type: 'behavior',
          title: `ملاحظة سلوكية: ${entry.tag}`,
          message: entry.note,
          relatedId: entry.id,
          isRead: false,
          createdAt: nowIso,
        });

        return { behaviorNote: entry };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.delete(
    '/behavior/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.behaviorNotes.some((b) => b.id === id && b.schoolId === schoolId);
        if (!exists) return false;
        db.behaviorNotes = db.behaviorNotes.filter((b) => b.id !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الملاحظة غير موجودة.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== DIRECT MESSAGES (ADMIN -> STUDENT OR PARENT SEPARATELY) ====================
  router.get(
    '/messages',
    requireAuth,
    requireRoles('school_admin', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      const db = store.getDB();

      let messages = db.directMessages.filter((m) => m.schoolId === user.schoolId);
      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        const expectedRecipient = role === 'parent' ? 'parent' : 'student';
        messages = messages.filter(
          (m) => m.studentId === scoped.student.id && m.recipientType === expectedRecipient,
        );
      } else if (typeof req.query.studentId === 'string' && req.query.studentId) {
        messages = messages.filter((m) => m.studentId === req.query.studentId);
      }

      messages.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ messages });
    },
  );

  router.post(
    '/messages',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { studentId, recipientType, body } = req.body as {
        studentId?: string;
        recipientType?: MessageRecipientType;
        body?: string;
      };

      if (
        !studentId ||
        (recipientType !== 'student' && recipientType !== 'parent') ||
        !body?.trim()
      ) {
        res.status(400).json({ error: 'يرجى تحديد المستلم وكتابة نص الرسالة.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === studentId && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود.', status: 404 as const };

        const nowIso = new Date().toISOString();
        const message = {
          id: newId('msg'),
          schoolId,
          studentId: student.id,
          studentName: student.name,
          recipientType,
          senderId: user.id,
          senderName: user.name,
          body: body.trim(),
          isRead: false,
          createdAt: nowIso,
        };
        db.directMessages.unshift(message);

        db.notifications.unshift({
          id: newId('not'),
          schoolId,
          userId: student.id,
          type: 'message',
          targetAudience: recipientType,
          title:
            recipientType === 'parent'
              ? 'رسالة موجهة لولي الأمر من إدارة المدرسة'
              : 'رسالة جديدة من إدارة المدرسة',
          message: message.body,
          relatedId: message.id,
          isRead: recipientType === 'parent',
          parentIsRead: recipientType === 'student',
          createdAt: nowIso,
        });

        return { message };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  // ==================== WEEKLY SCHEDULE ====================
  router.get(
    '/schedules',
    requireAuth,
    requireRoles('school_admin', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.status(403).json({ error: 'غير متاح لهذا الدور.' });
        return;
      }
      const db = store.getDB();
      let slots = db.schedules.filter((s) => s.schoolId === user.schoolId);

      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        slots = slots.filter(
          (s) =>
            s.classId === scoped.student.classId &&
            (!s.sectionId || s.sectionId === scoped.student.sectionId),
        );
      } else if (typeof req.query.classId === 'string' && req.query.classId) {
        slots = slots.filter((s) => s.classId === req.query.classId);
      }

      slots.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.periodIndex - b.periodIndex);
      res.json({ schedules: slots });
    },
  );

  router.post(
    '/schedules',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { classId, dayOfWeek, periodIndex, startTime, endTime, subject, teacherName } =
        req.body as {
          classId?: string;
          dayOfWeek?: number;
          periodIndex?: number;
          startTime?: string;
          endTime?: string;
          subject?: string;
          teacherName?: string;
        };

      if (
        !classId ||
        typeof dayOfWeek !== 'number' ||
        dayOfWeek < 0 ||
        dayOfWeek > 4 ||
        typeof periodIndex !== 'number' ||
        periodIndex < 1 ||
        periodIndex > 8 ||
        !startTime?.trim() ||
        !endTime?.trim() ||
        !subject?.trim() ||
        !teacherName?.trim()
      ) {
        res.status(400).json({ error: 'يرجى إكمال جميع بيانات الحصة في الجدول.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
        if (!cls) return null;
        const slot = {
          id: newId('sch'),
          schoolId,
          classId,
          dayOfWeek,
          periodIndex,
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          subject: subject.trim(),
          teacherName: teacherName.trim(),
        };
        db.schedules.push(slot);
        return slot;
      });
      if (!outcome) {
        res.status(404).json({ error: 'الصف غير موجود.' });
        return;
      }
      res.status(201).json({ slot: outcome });
    },
  );

  router.delete(
    '/schedules/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.schedules.some((s) => s.id === id && s.schoolId === schoolId);
        if (!exists) return false;
        db.schedules = db.schedules.filter((s) => s.id !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الحصة غير موجودة.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== IN-APP NOTIFICATIONS ====================
  router.get('/notifications', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.auth!.user;
    const role = req.auth!.effectiveRole;
    if (role === 'teacher') {
      res.json({ notifications: [], unreadCount: 0 });
      return;
    }
    await ensureExamReminders(user.schoolId);
    const db = store.getDB();

    let targetStudentId = user.id;
    if (role === 'student' || role === 'parent') {
      const scoped = resolveStudentScopeForRequest(req, db);
      if ('error' in scoped) {
        res.status(scoped.status).json({ error: scoped.error });
        return;
      }
      targetStudentId = scoped.student.id;
    }

    let notifications = db.notifications.filter((n) => n.userId === targetStudentId);
    if (role === 'parent') {
      notifications = notifications
        .filter((n) => {
          if (n.targetAudience === 'student') return false;
          if (n.type === 'message') {
            const msg = db.directMessages.find((m) => m.id === n.relatedId);
            return msg ? msg.recipientType === 'parent' : n.targetAudience === 'parent';
          }
          return true;
        })
        .map((n) => ({
          ...n,
          isRead: n.parentIsRead !== undefined ? n.parentIsRead : n.isRead,
        }));
    } else if (role === 'student') {
      notifications = notifications.filter((n) => {
        if (n.targetAudience === 'parent') return false;
        if (n.type === 'message') {
          const msg = db.directMessages.find((m) => m.id === n.relatedId);
          return msg ? msg.recipientType === 'student' : true;
        }
        return true;
      });
    }
    notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    res.json({ notifications, unreadCount });
  });

  router.post(
    '/notifications/:id/read',
    requireAuth,
    requireRoles('student', 'parent', 'school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      const { id } = req.params;
      const found = await store.mutate((db) => {
        const allowedUserIds =
          role === 'parent'
            ? new Set(getParentLinkedStudents(db, user).map((s) => s.id))
            : new Set([user.id]);
        const notif = db.notifications.find((n) => n.id === id && allowedUserIds.has(n.userId));
        if (!notif) return false;
        if (role === 'parent') {
          notif.parentIsRead = true;
        } else {
          notif.isRead = true;
        }
        return true;
      });
      if (!found) {
        res.status(404).json({ error: 'الإشعار غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.post(
    '/notifications/read-all',
    requireAuth,
    requireRoles('student', 'parent', 'school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      const requestedStudentId =
        typeof req.query.studentId === 'string' && req.query.studentId.trim()
          ? req.query.studentId.trim()
          : undefined;
      const result = await store.mutate((db) => {
        let allowedUserIds = new Set([user.id]);
        if (role === 'parent') {
          const linked = getParentLinkedStudents(db, user);
          if (requestedStudentId) {
            if (!linked.some((s) => s.id === requestedStudentId)) {
              return { error: 'لا يمكنك تعديل إشعارات طالب غير مرتبط بحسابك.', status: 403 as const };
            }
            allowedUserIds = new Set([requestedStudentId]);
          } else {
            allowedUserIds = new Set(linked.map((s) => s.id));
          }
        }
        for (const n of db.notifications) {
          if (allowedUserIds.has(n.userId)) {
            if (role === 'parent') {
              n.parentIsRead = true;
            } else {
              n.isRead = true;
            }
          }
        }
        return { ok: true };
      });
      if ('error' in result && typeof result.status === 'number') {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== SCHOOL ADMIN: INTEGRATED TUITION & ACCOUNTING ====================
  const computeStudentTuition = (
    db: MadrasatiDB,
    schoolId: string,
    studentId: string,
  ) => computeStudentTuitionData(db, schoolId, studentId);

  const recalculateStudentRemainingTimeline = (
    db: MadrasatiDB,
    schoolId: string,
    studentId: string,
  ) => {
    const stu = db.users.find((u) => u.id === studentId && u.schoolId === schoolId);
    const cls = stu?.classId
      ? db.classes.find((c) => c.id === stu.classId && c.schoolId === schoolId)
      : undefined;
    const acc = db.tuitionAccounts.find(
      (a) => a.schoolId === schoolId && a.studentId === studentId,
    );
    const totalFee =
      typeof cls?.annualFee === 'number'
        ? Math.max(0, Math.floor(cls.annualFee))
        : acc
          ? Math.max(0, Math.floor(acc.totalFee))
          : 0;
    const stuPays = db.tuitionPayments.filter(
      (p) => p.schoolId === schoolId && p.studentId === studentId,
    );
    const stuDiscs = (db.tuitionDiscounts || []).filter(
      (d) => d.schoolId === schoolId && d.studentId === studentId,
    );
    const timeline = [
      ...stuPays.map((p) => ({ item: p, ts: p.createdAt || p.date })),
      ...stuDiscs.map((d) => ({ item: d, ts: d.createdAt })),
    ].sort((a, b) => a.ts.localeCompare(b.ts));

    let rem = totalFee;
    for (const entry of timeline) {
      rem = Math.max(0, rem - Math.max(0, Math.floor(entry.item.amount)));
      entry.item.remainingAfter = rem;
    }

    if (acc) {
      acc.discountAmount = stuDiscs.reduce((sum, d) => sum + Math.max(0, Math.floor(d.amount)), 0);
      acc.discountReason = stuDiscs[0]?.reason;
      acc.updatedAt = new Date().toISOString();
    }
  };

  const validatePositiveDinarInt = (raw: unknown): { ok: true; value: number } | { ok: false; error: string } => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من الصفر.' };
    }
    if (!Number.isInteger(raw)) {
      return { ok: false, error: 'يرجى إدخال مبلغ صحيح بالدينار بدون كسور عشرية.' };
    }
    if (raw <= 0) {
      return { ok: false, error: 'يرجى إدخال مبلغ صحيح أكبر من الصفر.' };
    }
    return { ok: true, value: raw };
  };

  router.get(
    '/school/tuition',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const db = store.getDB();
      const todayStr = getBaghdadTodayYmd();

      const classes = db.classes
        .filter((c) => c.schoolId === schoolId)
        .sort((a, b) => a.order - b.order);
      const sections = db.sections.filter((s) => s.schoolId === schoolId);

      const students = db.users.filter(
        (u) => u.schoolId === schoolId && u.role === 'student',
      );

      const summaries: TuitionStudentSummary[] = students.map((stu) => {
        const calc = computeStudentTuition(db, schoolId, stu.id);
        const dueDate = calc.acc?.dueDate;
        const isOverdue = Boolean(calc.remainingAmount > 0 && dueDate && dueDate < todayStr);
        const cls = db.classes.find((c) => c.id === stu.classId);
        const sec = db.sections.find((s) => s.id === stu.sectionId);

        return {
          student: toSafeUser(stu, db),
          classColor: cls?.color,
          sectionColor: sec?.color,
          totalFee: calc.totalFee,
          discountAmount: calc.discountAmount,
          discountReason: calc.discounts[0]?.reason || calc.acc?.discountReason,
          netFee: calc.netFee,
          paidAmount: calc.paidAmount,
          remainingAmount: calc.remainingAmount,
          dueDate,
          isOverdue,
          notes: calc.acc?.notes,
          payments: calc.payments,
          discounts: calc.discounts,
        };
      });

      res.json({ classes, sections, summaries });
    },
  );

  const handleSetClassTuitionOnce = async (req: AuthedRequest, res: Response) => {
    const schoolId = req.auth!.user.schoolId!;
    const { classId, totalFee, dueDate, notes } = req.body as {
      classId?: string;
      totalFee?: number;
      dueDate?: string;
      notes?: string;
    };

    const parsedFee = validatePositiveDinarInt(totalFee);
    if (!classId || !parsedFee.ok) {
      res.status(400).json({
        error: 'يرجى اختيار الصف وإدخال مبلغ القسط الكلي كرقم صحيح أكبر من الصفر.',
      });
      return;
    }

    const outcome = await store.mutate((db) => {
      const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
      if (!cls) return { error: 'الصف غير موجود.', status: 404 as const };

      if (cls.feeLockedAt || typeof cls.annualFee === 'number') {
        return {
          error: 'تم تحديد القسط لهذا الصف مسبقاً ولا يمكن تعديله أو إضافة قسط آخر.',
          status: 403 as const,
        };
      }

      const classStudents = db.users.filter(
        (u) => u.schoolId === schoolId && u.role === 'student' && u.classId === classId,
      );

      for (const stu of classStudents) {
        const calc = computeStudentTuition(db, schoolId, stu.id);
        const committed = calc.paidAmount + calc.discountAmount;
        if (parsedFee.value < committed) {
          return {
            error: `لا يمكن تعيين قسط أقل من الدفعات والخصومات المسجلة للطالب ${stu.name} (${committed.toLocaleString('en-US')} دينار).`,
            status: 400 as const,
          };
        }
      }

      const nowIso = new Date().toISOString();
      cls.annualFee = parsedFee.value;
      cls.feeLockedAt = nowIso;
      cls.feeDueDate = dueDate?.trim() || undefined;
      cls.feeNotes = notes?.trim() || undefined;

      let updatedCount = 0;
      for (const stu of classStudents) {
        let acc = db.tuitionAccounts.find(
          (a) => a.schoolId === schoolId && a.studentId === stu.id,
        );
        if (acc) {
          acc.totalFee = parsedFee.value;
          if (dueDate !== undefined) acc.dueDate = dueDate.trim() || undefined;
          if (notes !== undefined && notes.trim()) acc.notes = notes.trim();
          acc.updatedAt = nowIso;
        } else {
          acc = {
            id: newId('tua'),
            schoolId,
            studentId: stu.id,
            totalFee: parsedFee.value,
            discountAmount: 0,
            dueDate: dueDate?.trim() || undefined,
            notes: notes?.trim() || undefined,
            updatedAt: nowIso,
          };
          db.tuitionAccounts.push(acc);
        }
        recalculateStudentRemainingTimeline(db, schoolId, stu.id);
        updatedCount += 1;
      }
      return { updatedCount, className: cls.name, schoolClass: cls };
    });

    if ('error' in outcome && typeof outcome.status === 'number') {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json(outcome);
  };

  router.post(
    '/school/tuition/bulk-class',
    requireAuth,
    requireRoles('school_admin'),
    handleSetClassTuitionOnce,
  );

  router.post(
    '/school/tuition/class-fee',
    requireAuth,
    requireRoles('school_admin'),
    handleSetClassTuitionOnce,
  );

  router.put(
    '/school/tuition/:studentId',
    requireAuth,
    requireRoles('school_admin'),
    (_req: AuthedRequest, res) => {
      res.status(403).json({
        error: 'القسط الكلي يتحدد على مستوى الصف فقط ولا يمكن تعديله لطالب منفرد.',
      });
    },
  );

  router.post(
    '/school/tuition/:studentId/payments',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { studentId } = req.params;
      const { amount, date, method, notes } = req.body as {
        amount?: unknown;
        date?: string;
        method?: 'cash' | 'transfer' | 'card';
        notes?: string;
      };

      const parsedAmount = validatePositiveDinarInt(amount);
      if (!parsedAmount.ok) {
        res.status(400).json({ error: parsedAmount.error });
        return;
      }
      if (method !== 'cash' && method !== 'transfer' && method !== 'card') {
        res.status(400).json({ error: 'يرجى اختيار طريقة الدفع بشكل صحيح.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === studentId && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود في هذه المدرسة.', status: 404 as const };

        // Always recompute remaining directly from DB inside serialized transaction
        const calc = computeStudentTuition(db, schoolId, studentId);
        const remainingBefore = calc.remainingAmount;

        if (remainingBefore <= 0) {
          return {
            error: 'الطالب أكمل القسط، لا يوجد مبلغ متبقي',
            status: 400 as const,
          };
        }
        if (parsedAmount.value > remainingBefore) {
          return {
            error: `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${remainingBefore.toLocaleString('en-US')} دينار`,
            status: 400 as const,
          };
        }

        const remainingAfter = Math.max(0, remainingBefore - parsedAmount.value);
        const nowIso = new Date().toISOString();
        const payment = {
          id: newId('pay'),
          receiptNumber: nextReceiptNumber(db, schoolId),
          schoolId,
          studentId,
          amount: parsedAmount.value,
          remainingAfter,
          date: date?.trim() || getBaghdadTodayYmd(),
          method,
          notes: notes?.trim() || undefined,
          recordedById: user.id,
          recordedByName: user.name,
          createdAt: nowIso,
        };
        db.tuitionPayments.unshift(payment);
        return { payment, remainingAfter };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.post(
    '/school/tuition/:studentId/discounts',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { studentId } = req.params;
      const { amount, reason } = req.body as {
        amount?: unknown;
        reason?: string;
      };

      const parsedAmount = validatePositiveDinarInt(amount);
      if (!parsedAmount.ok) {
        res.status(400).json({ error: parsedAmount.error });
        return;
      }

      const outcome = await store.mutate((db) => {
        const student = db.users.find(
          (u) => u.id === studentId && u.schoolId === schoolId && u.role === 'student',
        );
        if (!student) return { error: 'الطالب غير موجود في هذه المدرسة.', status: 404 as const };

        const calc = computeStudentTuition(db, schoolId, studentId);
        const remainingBefore = calc.remainingAmount;

        if (remainingBefore <= 0) {
          return {
            error: 'الطالب أكمل القسط، لا يوجد مبلغ متبقي',
            status: 400 as const,
          };
        }
        if (parsedAmount.value > remainingBefore) {
          return {
            error: `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${remainingBefore.toLocaleString('en-US')} دينار`,
            status: 400 as const,
          };
        }

        const remainingAfter = Math.max(0, remainingBefore - parsedAmount.value);
        const nowIso = new Date().toISOString();

        if (!Array.isArray(db.tuitionDiscounts)) {
          db.tuitionDiscounts = [];
        }

        const discount = {
          id: newId('dsc'),
          schoolId,
          studentId,
          amount: parsedAmount.value,
          reason: reason?.trim() || undefined,
          remainingAfter,
          recordedById: user.id,
          recordedByName: user.name,
          createdAt: nowIso,
        };
        db.tuitionDiscounts.unshift(discount);

        if (calc.acc) {
          calc.acc.discountAmount = calc.discountAmount + parsedAmount.value;
          if (discount.reason) calc.acc.discountReason = discount.reason;
          calc.acc.updatedAt = nowIso;
        }

        return { discount, remainingAfter };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.delete(
    '/school/tuition/payments/:paymentId',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { paymentId } = req.params;
      const deleted = await store.mutate((db) => {
        const target = db.tuitionPayments.find(
          (p) => p.id === paymentId && p.schoolId === schoolId,
        );
        if (!target) return false;
        db.tuitionPayments = db.tuitionPayments.filter((p) => p.id !== paymentId);
        recalculateStudentRemainingTimeline(db, schoolId, target.studentId);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الدفعة غير موجودة.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  router.delete(
    '/school/tuition/discounts/:discountId',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { discountId } = req.params;
      const deleted = await store.mutate((db) => {
        const target = (db.tuitionDiscounts || []).find(
          (d) => d.id === discountId && d.schoolId === schoolId,
        );
        if (!target) return false;
        db.tuitionDiscounts = (db.tuitionDiscounts || []).filter((d) => d.id !== discountId);
        recalculateStudentRemainingTimeline(db, schoolId, target.studentId);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الخصم غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== 2. STUDENT HOMEWORK SUBMISSIONS & TEACHER GRADING ====================
  router.post(
    '/homework/:postId/submit',
    requireAuth,
    requireRoles('student'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { postId } = req.params;
      const { fileUrl, fileName, mimeType, note } = req.body as {
        fileUrl?: string;
        fileName?: string;
        mimeType?: string;
        note?: string;
      };

      if (!fileUrl || !isValidImageUrl(fileUrl)) {
        res.status(400).json({ error: 'يرجى إرفاق ملف أو صورة صالحة للحل.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const post = db.posts.find(
          (p) => p.id === postId && p.schoolId === schoolId && p.type === 'homework',
        );
        if (!post) return { error: 'الواجب غير موجود.', status: 404 as const };
        if (!isPostVisibleToStudent(post, user)) {
          return { error: 'هذا الواجب غير مخصص لصفك.', status: 403 as const };
        }

        const nowIso = new Date().toISOString();
        const existing = db.homeworkSubmissions.find(
          (s) => s.postId === post.id && s.studentId === user.id && s.schoolId === schoolId,
        );
        if (existing) {
          existing.fileUrl = fileUrl;
          existing.fileName = (fileName || 'حل_الواجب').trim().slice(0, 120);
          existing.mimeType = mimeType || 'application/octet-stream';
          existing.note = note?.trim() || undefined;
          existing.status = 'submitted';
          existing.submittedAt = nowIso;
          return { submission: existing };
        }

        const submission = {
          id: newId('hsub'),
          schoolId,
          postId: post.id,
          studentId: user.id,
          studentName: user.name,
          studentNumber: user.studentNumber,
          classId: user.classId,
          sectionId: user.sectionId,
          fileUrl,
          fileName: (fileName || 'حل_الواجب').trim().slice(0, 120),
          mimeType: mimeType || 'application/octet-stream',
          note: note?.trim() || undefined,
          status: 'submitted' as const,
          submittedAt: nowIso,
        };
        db.homeworkSubmissions.unshift(submission);
        return { submission };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.get(
    '/homework/:postId/submissions',
    requireAuth,
    requireRoles('teacher', 'school_admin'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { postId } = req.params;
      const db = store.getDB();

      const post = db.posts.find(
        (p) => p.id === postId && p.schoolId === schoolId && p.type === 'homework',
      );
      if (!post) {
        res.status(404).json({ error: 'الواجب غير موجود.' });
        return;
      }
      if (user.role === 'teacher' && post.authorId !== user.id) {
        res.status(403).json({ error: 'يمكنك متابعة تسليمات واجباتك فقط.' });
        return;
      }

      const targetStudents = db.users.filter((u) => {
        if (u.schoolId !== schoolId || u.role !== 'student') return false;
        if (!isPostVisibleToStudent(post, u)) return false;
        if (user.role === 'teacher') return isTeacherAllowedStudent(user, u);
        return true;
      });

      const subs = db.homeworkSubmissions.filter(
        (s) => s.postId === post.id && s.schoolId === schoolId,
      );
      const subMap = new Map(subs.map((s) => [s.studentId, s]));

      const submitted = subs.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
      const unsubmitted = targetStudents
        .filter((stu) => !subMap.has(stu.id))
        .map((stu) => ({
          id: stu.id,
          name: stu.name,
          studentNumber: stu.studentNumber,
          className: db.classes.find((c) => c.id === stu.classId)?.name,
          sectionName: db.sections.find((sec) => sec.id === stu.sectionId)?.name,
        }));

      res.json({ post, submitted, unsubmitted });
    },
  );

  router.post(
    '/homework/submissions/:id/grade',
    requireAuth,
    requireRoles('teacher', 'school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { id } = req.params;
      const { grade, maxScore, teacherNote } = req.body as {
        grade?: number;
        maxScore?: number;
        teacherNote?: string;
      };

      const outcome = await store.mutate((db) => {
        const sub = db.homeworkSubmissions.find((s) => s.id === id && s.schoolId === schoolId);
        if (!sub) return { error: 'التسليم غير موجود.', status: 404 as const };

        const post = db.posts.find((p) => p.id === sub.postId && p.schoolId === schoolId);
        if (!post) return { error: 'الواجب غير موجود.', status: 404 as const };

        const stu = db.users.find((u) => u.id === sub.studentId && u.schoolId === schoolId);
        if (user.role === 'teacher') {
          if (post.authorId !== user.id || !stu || !isTeacherAllowedStudent(user, stu)) {
            return { error: 'ليس لديك صلاحية تقييم هذا الواجب.', status: 403 as const };
          }
        }

        const effectiveMax = typeof maxScore === 'number' && maxScore > 0 ? maxScore : 10;
        if (typeof grade === 'number' && (Number.isNaN(grade) || grade < 0 || grade > effectiveMax)) {
          return { error: 'الدرجة المدخلة غير صالحة.', status: 400 as const };
        }

        const nowIso = new Date().toISOString();
        sub.status = 'graded';
        if (typeof grade === 'number') {
          sub.grade = grade;
          sub.maxScore = effectiveMax;
        }
        sub.teacherNote = teacherNote?.trim() || sub.teacherNote;
        sub.gradedAt = nowIso;
        sub.gradedBy = user.name;

        db.notifications.unshift({
          id: newId('not'),
          schoolId,
          userId: sub.studentId,
          type: 'homework',
          targetAudience: 'both',
          title: `تم تصحيح واجب ${post.subject || post.title}`,
          message: `${typeof grade === 'number' ? `الدرجة: ${grade}/${effectiveMax}. ` : ''}${sub.teacherNote || 'أحسنت على التسليم!'}`,
          relatedId: post.id,
          isRead: false,
          parentIsRead: false,
          createdAt: nowIso,
        });

        return { submission: sub };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== HOMEWORK COMPLETION CHECKLIST (DONE / MISSED -> PARENT NOTIFICATION) ====================
  router.get(
    '/homework/:postId/checklist',
    requireAuth,
    requireRoles('teacher', 'school_admin'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { postId } = req.params;
      const db = store.getDB();

      const post = db.posts.find(
        (p) => p.id === postId && p.schoolId === schoolId && p.type === 'homework',
      );
      if (!post) {
        res.status(404).json({ error: 'الواجب غير موجود.' });
        return;
      }
      if (user.role === 'teacher' && post.authorId !== user.id) {
        res.status(403).json({ error: 'يمكنك متابعة واجباتك فقط.' });
        return;
      }

      const targetStudents = db.users
        .filter((u) => {
          if (u.schoolId !== schoolId || u.role !== 'student' || !u.isActive) return false;
          if (!isPostVisibleToStudent(post, u)) return false;
          if (user.role === 'teacher') return isTeacherAllowedStudent(user, u);
          return true;
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

      const checks = (db.homeworkChecks || []).filter(
        (c) => c.postId === post.id && c.schoolId === schoolId,
      );
      const checkMap = new Map(checks.map((c) => [c.studentId, c]));

      const students = targetStudents.map((stu) => {
        const cls = db.classes.find((c) => c.id === stu.classId);
        const sec = db.sections.find((s) => s.id === stu.sectionId);
        const check = checkMap.get(stu.id);
        return {
          studentId: stu.id,
          name: stu.name,
          studentNumber: stu.studentNumber,
          className: cls?.name,
          classColor: cls?.color,
          sectionName: sec?.name,
          sectionColor: sec?.color,
          status: (check?.status ?? null) as HomeworkCheckStatus | null,
          updatedAt: check?.updatedAt,
          checkedByName: check?.checkedByName,
        };
      });

      const clsObj = post.targetClassId ? db.classes.find((c) => c.id === post.targetClassId) : undefined;
      const secObj = post.targetSectionId ? db.sections.find((s) => s.id === post.targetSectionId) : undefined;

      res.json({
        post: {
          ...post,
          targetClassName: clsObj?.name,
          targetSectionName: secObj?.name,
        },
        students,
      });
    },
  );

  router.post(
    '/homework/:postId/checklist',
    requireAuth,
    requireRoles('teacher', 'school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { postId } = req.params;
      const { entries } = req.body as {
        entries?: Array<{ studentId?: string; status?: HomeworkCheckStatus }>;
      };

      if (!Array.isArray(entries) || entries.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد حالة طالب واحد على الأقل.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const post = db.posts.find(
          (p) => p.id === postId && p.schoolId === schoolId && p.type === 'homework',
        );
        if (!post) return { error: 'الواجب غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && post.authorId !== user.id) {
          return { error: 'يمكنك متابعة واجباتك فقط.', status: 403 as const };
        }

        if (!Array.isArray(db.homeworkChecks)) {
          db.homeworkChecks = [];
        }

        const nowIso = new Date().toISOString();
        const baghdadTimeStr = formatBaghdadDateTimeServer(nowIso);
        let savedCount = 0;
        let doneCount = 0;
        let missedCount = 0;

        for (const entry of entries) {
          if (!entry.studentId || (entry.status !== 'done' && entry.status !== 'missed')) {
            continue;
          }
          const stu = db.users.find(
            (u) => u.id === entry.studentId && u.schoolId === schoolId && u.role === 'student',
          );
          if (!stu || !isPostVisibleToStudent(post, stu)) {
            return { error: 'تم العثور على طالب خارج نطاق هذا الواجب.', status: 403 as const };
          }
          if (user.role === 'teacher' && !isTeacherAllowedStudent(user, stu)) {
            return { error: 'لا يمكنك تقييم طالب خارج صفوفك وشعبك المخصصة.', status: 403 as const };
          }

          const existing = db.homeworkChecks.find(
            (c) => c.postId === post.id && c.studentId === stu.id && c.schoolId === schoolId,
          );
          if (existing) {
            existing.status = entry.status;
            existing.checkedById = user.id;
            existing.checkedByName = user.name;
            existing.updatedAt = nowIso;
          } else {
            db.homeworkChecks.unshift({
              id: newId('hwchk'),
              schoolId,
              postId: post.id,
              studentId: stu.id,
              status: entry.status,
              checkedById: user.id,
              checkedByName: user.name,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          const hwRelId = `hw_miss_${post.id}_${stu.id}`;
          db.notifications = db.notifications.filter(
            (n) => !(n.userId === stu.id && n.relatedId === hwRelId),
          );

          if (entry.status === 'missed') {
            missedCount += 1;
            const subjectLabel = post.subject ? `${post.subject} (${post.title})` : post.title;
            db.notifications.unshift({
              id: newId('not'),
              schoolId,
              userId: stu.id,
              type: 'homework',
              targetAudience: 'parent',
              title: `تنبيه واجب غير منجز: ${post.subject || 'الواجب المنزلي'}`,
              message: `ابنك (${stu.name}) اليوم ما سوّى الواجب — ${subjectLabel} (${baghdadTimeStr})`,
              relatedId: hwRelId,
              isRead: true,
              parentIsRead: false,
              createdAt: nowIso,
            });
          } else {
            doneCount += 1;
          }

          savedCount += 1;
        }

        return { savedCount, doneCount, missedCount };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      if (outcome.savedCount === 0) {
        res.status(400).json({ error: 'لم يتم تحديد أي تقييم صالح للطلاب.' });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== 3. READ RECEIPTS (ANNOUNCEMENTS & DIRECT MESSAGES) ====================
  router.post(
    '/read-receipts/mark',
    requireAuth,
    requireRoles('student', 'parent'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const readerRole: 'student' | 'parent' =
        req.auth!.effectiveRole === 'parent' ? 'parent' : 'student';
      const { itemType, itemIds } = req.body as {
        itemType?: 'post' | 'message';
        itemIds?: string[];
      };

      if (
        (itemType !== 'post' && itemType !== 'message') ||
        !Array.isArray(itemIds) ||
        itemIds.length === 0
      ) {
        res.status(400).json({ error: 'بيانات تأكيد القراءة غير صالحة.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const outcome = await store.mutate((db) => {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          return { error: scoped.error, status: scoped.status };
        }
        const targetStudent = scoped.student;
        let count = 0;
        for (const itemId of itemIds.slice(0, 50)) {
          if (typeof itemId !== 'string' || !itemId) continue;
          if (itemType === 'post') {
            const post = db.posts.find((p) => p.id === itemId && p.schoolId === schoolId);
            if (!post || !isPostVisibleToStudent(post, targetStudent)) continue;
          } else {
            const msg = db.directMessages.find(
              (m) =>
                m.id === itemId &&
                m.schoolId === schoolId &&
                m.studentId === targetStudent.id &&
                m.recipientType === readerRole,
            );
            if (!msg) continue;
            msg.isRead = true;
          }
          const exists = db.readReceipts.some(
            (r) =>
              r.itemType === itemType &&
              r.itemId === itemId &&
              r.studentId === targetStudent.id &&
              r.readerRole === readerRole,
          );
          if (!exists) {
            db.readReceipts.push({
              id: newId('rr'),
              schoolId,
              itemType,
              itemId,
              studentId: targetStudent.id,
              readerRole,
              readAt: nowIso,
            });
            count += 1;
          }
        }
        return { recorded: count };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true, recorded: (outcome as { recorded: number }).recorded });
    },
  );

  router.get(
    '/admin/read-receipts',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const itemType = req.query.itemType === 'message' ? 'message' : req.query.itemType === 'post' ? 'post' : null;
      const itemId = typeof req.query.itemId === 'string' ? req.query.itemId.trim() : '';

      if (!itemType || !itemId) {
        res.status(400).json({ error: 'يرجى تحديد نوع ومعرف العنصر.' });
        return;
      }

      const db = store.getDB();
      const targets: Array<{ student: StoredUser; readerRole: 'student' | 'parent' }> = [];

      if (itemType === 'post') {
        const post = db.posts.find((p) => p.id === itemId && p.schoolId === schoolId);
        if (!post) {
          res.status(404).json({ error: 'المنشور غير موجود.' });
          return;
        }
        const students = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student' && isPostVisibleToStudent(post, u),
        );
        for (const stu of students) {
          targets.push({ student: stu, readerRole: 'student' });
          targets.push({ student: stu, readerRole: 'parent' });
        }
      } else {
        const msg = db.directMessages.find((m) => m.id === itemId && m.schoolId === schoolId);
        if (!msg) {
          res.status(404).json({ error: 'الرسالة غير موجودة.' });
          return;
        }
        const stu = db.users.find((u) => u.id === msg.studentId && u.schoolId === schoolId);
        if (stu) {
          targets.push({ student: stu, readerRole: msg.recipientType });
        }
      }

      const receipts = db.readReceipts.filter(
        (r) => r.schoolId === schoolId && r.itemType === itemType && r.itemId === itemId,
      );

      const summary: ReadReceiptSummary = {
        itemType,
        itemId,
        readList: [],
        unreadList: [],
      };

      for (const t of targets) {
        const cls = db.classes.find((c) => c.id === t.student.classId)?.name;
        const rr = receipts.find(
          (r) => r.studentId === t.student.id && r.readerRole === t.readerRole,
        );
        if (rr) {
          summary.readList.push({
            studentId: t.student.id,
            studentName: t.student.name,
            className: cls,
            readerRole: t.readerRole,
            readAt: rr.readAt,
          });
        } else {
          summary.unreadList.push({
            studentId: t.student.id,
            studentName: t.student.name,
            className: cls,
            readerRole: t.readerRole,
          });
        }
      }

      res.json(summary);
    },
  );

  router.post(
    '/admin/read-receipts/remind',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { itemType, itemId } = req.body as {
        itemType?: 'post' | 'message';
        itemId?: string;
      };

      if ((itemType !== 'post' && itemType !== 'message') || !itemId) {
        res.status(400).json({ error: 'بيانات التذكير غير صالحة.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        let remindedCount = 0;

        if (itemType === 'post') {
          const post = db.posts.find((p) => p.id === itemId && p.schoolId === schoolId);
          if (!post) return { error: 'المنشور غير موجود.', status: 404 as const };
          const students = db.users.filter(
            (u) => u.schoolId === schoolId && u.role === 'student' && isPostVisibleToStudent(post, u),
          );
          for (const stu of students) {
            const stuRead = db.readReceipts.some(
              (r) => r.itemType === 'post' && r.itemId === post.id && r.studentId === stu.id && r.readerRole === 'student',
            );
            const parRead = db.readReceipts.some(
              (r) => r.itemType === 'post' && r.itemId === post.id && r.studentId === stu.id && r.readerRole === 'parent',
            );
            if (!stuRead || !parRead) {
              db.notifications.unshift({
                id: newId('not'),
                schoolId,
                userId: stu.id,
                type: post.type === 'homework' ? 'homework' : 'post',
                targetAudience: !stuRead && !parRead ? 'both' : !stuRead ? 'student' : 'parent',
                title: `تذكير بالقراءة: ${post.title}`,
                message: 'يرجى الاطلاع على هذا التبليغ الصادر من إدارة المدرسة.',
                relatedId: post.id,
                isRead: stuRead,
                parentIsRead: parRead,
                createdAt: nowIso,
              });
              remindedCount += (!stuRead ? 1 : 0) + (!parRead ? 1 : 0);
            }
          }
        } else {
          const msg = db.directMessages.find((m) => m.id === itemId && m.schoolId === schoolId);
          if (!msg) return { error: 'الرسالة غير موجودة.', status: 404 as const };
          const alreadyRead = db.readReceipts.some(
            (r) => r.itemType === 'message' && r.itemId === msg.id && r.studentId === msg.studentId,
          );
          if (!alreadyRead) {
            db.notifications.unshift({
              id: newId('not'),
              schoolId,
              userId: msg.studentId,
              type: 'message',
              targetAudience: msg.recipientType,
              title: 'تذكير برسالة غير مقروءة من الإدارة',
              message: msg.body,
              relatedId: msg.id,
              isRead: msg.recipientType === 'parent',
              parentIsRead: msg.recipientType === 'student',
              createdAt: nowIso,
            });
            remindedCount = 1;
          }
        }

        return { remindedCount };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== 4. EXAM SCHEDULE & 1-DAY REMINDERS ====================
  router.get(
    '/exams',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student', 'parent'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.json({ exams: [] });
        return;
      }
      await ensureExamReminders(user.schoolId);
      const db = store.getDB();
      let exams = db.exams.filter((e) => e.schoolId === user.schoolId);
      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        exams = exams.filter((e) => e.classId === scoped.student.classId);
      } else if (role === 'teacher') {
        const allowed = user.teacherClassIds || [];
        exams = exams.filter(
          (e) => allowed.includes(e.classId) && isTeacherAllowedSubject(user, e.subject),
        );
      }
      const enriched = exams
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
        .map((e) => ({
          ...e,
          className: db.classes.find((c) => c.id === e.classId)?.name,
        }));
      res.json({ exams: enriched });
    },
  );

  router.post(
    '/exams',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { classId, subject, title, date, time, notes } = req.body as {
        classId?: string;
        subject?: string;
        title?: string;
        date?: string;
        time?: string;
        notes?: string;
      };

      if (!classId || !subject?.trim() || !title?.trim() || !date?.trim() || !time?.trim()) {
        res.status(400).json({ error: 'يرجى إكمال بيانات الامتحان (الصف، المادة، العنوان، التاريخ، الوقت).' });
        return;
      }

      if (user.role === 'teacher' && !isTeacherAllowedSubject(user, subject)) {
        res.status(403).json({ error: 'يمكنك جدولة امتحان للمادة المخصصة لك فقط.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
        if (!cls) return { error: 'الصف غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && !(user.teacherClassIds || []).includes(cls.id)) {
          return { error: 'لا يمكنك جدولة امتحان لصف غير مخصص لك.', status: 403 as const };
        }

        const nowIso = new Date().toISOString();
        const exam = {
          id: newId('exm'),
          schoolId,
          classId: cls.id,
          subject: subject.trim(),
          title: title.trim(),
          date: date.trim(),
          time: time.trim(),
          notes: notes?.trim() || undefined,
          createdById: user.id,
          createdByName: user.name,
          createdAt: nowIso,
        };
        db.exams.push(exam);

        const targetStudents = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student' && u.classId === cls.id,
        );
        for (const stu of targetStudents) {
          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: stu.id,
            type: 'exam',
            targetAudience: 'both',
            title: `موعد امتحان جديد: ${exam.subject}`,
            message: `${exam.title} بتاريخ ${exam.date} الساعة ${exam.time}`,
            relatedId: exam.id,
            isRead: false,
            parentIsRead: false,
            createdAt: nowIso,
          });
        }

        return { exam: { ...exam, className: cls.name } };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      await ensureExamReminders(schoolId);
      res.status(201).json(outcome);
    },
  );

  router.delete(
    '/exams/:id',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const { id } = req.params;
      const outcome = await store.mutate((db) => {
        const exam = db.exams.find((e) => e.id === id && e.schoolId === user.schoolId);
        if (!exam) return { error: 'الامتحان غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && exam.createdById !== user.id) {
          return { error: 'يمكنك حذف الامتحانات التي أضفتها فقط.', status: 403 as const };
        }
        db.exams = db.exams.filter((e) => e.id !== id);
        return { ok: true };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== 7. MANUAL ATTENDANCE (TEACHER & ADMIN) ====================
  router.get(
    '/teacher/attendance',
    requireAuth,
    requireRoles('teacher'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
      const db = store.getDB();

      let records = db.attendance.filter((a) => {
        if (a.schoolId !== schoolId) return false;
        const stu = db.users.find((u) => u.id === a.studentId);
        return stu ? isTeacherAllowedStudent(user, stu) : false;
      });
      if (dateFilter) {
        records = records.filter((a) => a.date === dateFilter);
      }

      const enriched = records
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((a) => ({
          ...a,
          studentName: db.users.find((u) => u.id === a.studentId)?.name || 'طالب',
          teacherName: db.users.find((u) => u.id === a.teacherId)?.name || user.name,
        }));

      res.json({ records: enriched });
    },
  );

  router.post(
    '/teacher/attendance/bulk',
    requireAuth,
    requireRoles('teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { date, records } = req.body as {
        date?: string;
        records?: Array<{ studentId?: string; status?: AttendanceStatus; notes?: string }>;
      };

      if (!date?.trim() || !Array.isArray(records) || records.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد التاريخ وقائمة الطلاب.' });
        return;
      }

      const dateStr = date.trim();
      const outcome = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        let savedCount = 0;

        for (const item of records) {
          if (
            !item.studentId ||
            (item.status !== 'present' && item.status !== 'absent' && item.status !== 'late')
          ) {
            continue;
          }
          const student = db.users.find(
            (u) => u.id === item.studentId && u.schoolId === schoolId && u.role === 'student',
          );
          if (!student || !isTeacherAllowedStudent(user, student)) {
            return { error: 'لا يمكنك تحضير طالب خارج صفوفك المخصصة.', status: 403 as const };
          }

          const existing = db.attendance.find(
            (a) => a.studentId === student.id && a.date === dateStr,
          );
          if (existing) {
            existing.status = item.status;
            existing.method = 'manual';
            existing.notes = item.notes?.trim() || undefined;
            existing.teacherId = user.id;
            existing.updatedAt = nowIso;
          } else {
            db.attendance.unshift({
              id: newId('att'),
              schoolId,
              studentId: student.id,
              classId: student.classId || '',
              sectionId: student.sectionId || '',
              teacherId: user.id,
              date: dateStr,
              status: item.status,
              method: 'manual',
              notes: item.notes?.trim() || undefined,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }

          const attRelId = `att_${student.id}_${dateStr}`;
          db.notifications = db.notifications.filter(
            (n) => !(n.userId === student.id && n.relatedId === attRelId),
          );

          if (item.status === 'absent' || item.status === 'late') {
            const label = item.status === 'absent' ? 'غائب' : 'متأخر';
            db.notifications.unshift({
              id: newId('not'),
              schoolId,
              userId: student.id,
              type: 'attendance',
              targetAudience: 'parent',
              title: `إشعار حضور للطالب (${label})`,
              message: `سجّل المعلم حالة ${student.name} بتاريخ ${dateStr}: ${label}`,
              relatedId: attRelId,
              isRead: true,
              parentIsRead: false,
              createdAt: nowIso,
            });
          }
          savedCount += 1;
        }
        return { savedCount };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  // ==================== 8. SCHOOL CALENDAR (HOLIDAYS, EVENTS & MERGED EXAMS) ====================
  router.get(
    '/calendar',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.json({ events: [] });
        return;
      }
      const db = store.getDB();
      const manual = db.calendarEvents.filter((e) => e.schoolId === user.schoolId);

      let visibleExams = db.exams.filter((e) => e.schoolId === user.schoolId);
      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        visibleExams = visibleExams.filter((e) => e.classId === scoped.student.classId);
      } else if (role === 'teacher') {
        const allowed = user.teacherClassIds || [];
        visibleExams = visibleExams.filter((e) => allowed.includes(e.classId));
      }

      const examEvents = visibleExams.map((ex) => {
        const clsName = db.classes.find((c) => c.id === ex.classId)?.name || '';
        return {
          id: `exam_cal_${ex.id}`,
          schoolId: ex.schoolId,
          title: `امتحان ${ex.subject}${clsName ? ` (${clsName})` : ''}`,
          date: ex.date,
          category: 'exam' as CalendarEventCategory,
          description: `${ex.title} — الساعة ${ex.time}`,
          createdById: ex.createdById,
          createdByName: ex.createdByName,
          isAutoExam: true,
          createdAt: ex.createdAt,
        };
      });

      const events = [...manual, ...examEvents].sort((a, b) => a.date.localeCompare(b.date));
      res.json({ events });
    },
  );

  router.post(
    '/calendar',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { title, date, category, description } = req.body as {
        title?: string;
        date?: string;
        category?: CalendarEventCategory;
        description?: string;
      };

      if (
        !title?.trim() ||
        !date?.trim() ||
        (category !== 'holiday' && category !== 'event' && category !== 'activity')
      ) {
        res.status(400).json({ error: 'يرجى إدخال عنوان الفعالية والتاريخ والنوع.' });
        return;
      }

      const event = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        const item = {
          id: newId('cal'),
          schoolId,
          title: title.trim(),
          date: date.trim(),
          category,
          description: description?.trim() || undefined,
          createdById: user.id,
          createdByName: user.name,
          createdAt: nowIso,
        };
        db.calendarEvents.push(item);

        const students = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student',
        );
        for (const stu of students) {
          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: stu.id,
            type: 'post',
            targetAudience: 'both',
            title: `التقويم المدرسي: ${item.title}`,
            message: `التاريخ: ${item.date}${item.description ? ` — ${item.description}` : ''}`,
            relatedId: item.id,
            isRead: false,
            parentIsRead: false,
            createdAt: nowIso,
          });
        }
        return item;
      });

      res.status(201).json({ event });
    },
  );

  router.delete(
    '/calendar/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.calendarEvents.some((e) => e.id === id && e.schoolId === schoolId);
        if (!exists) return false;
        db.calendarEvents = db.calendarEvents.filter((e) => e.id !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الحدث غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== 9. POLLS & VOTING (ADMIN CREATES, PARENTS VOTE) ====================
  router.get(
    '/polls',
    requireAuth,
    requireRoles('school_admin', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const db = store.getDB();
      const polls = db.polls
        .filter((p) => p.schoolId === user.schoolId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((p) => ({
          ...p,
          myVoteOptionId: p.votesByStudent[user.id] || null,
          totalVotes: p.options.reduce((sum, opt) => sum + opt.votes, 0),
        }));
      res.json({ polls });
    },
  );

  router.post(
    '/polls',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { question, options, closesAt } = req.body as {
        question?: string;
        options?: string[];
        closesAt?: string;
      };

      const cleanOptions = Array.isArray(options)
        ? options.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean)
        : [];
      if (!question?.trim() || cleanOptions.length < 2 || cleanOptions.length > 6) {
        res.status(400).json({ error: 'يرجى كتابة سؤال الاستبيان وإدخال خيارين إلى 6 خيارات.' });
        return;
      }

      const poll = await store.mutate((db) => {
        const nowIso = new Date().toISOString();
        const created = {
          id: newId('poll'),
          schoolId,
          authorId: user.id,
          authorName: user.name,
          question: question.trim(),
          options: cleanOptions.map((label, idx) => ({
            id: `opt_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
            label,
            votes: 0,
          })),
          votesByStudent: {},
          closesAt: closesAt?.trim() || undefined,
          createdAt: nowIso,
        };
        db.polls.unshift(created);

        const students = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student',
        );
        for (const stu of students) {
          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: stu.id,
            type: 'poll',
            targetAudience: 'parent',
            title: 'استبيان جديد لأولياء الأمور',
            message: created.question,
            relatedId: created.id,
            isRead: true,
            parentIsRead: false,
            createdAt: nowIso,
          });
        }
        return { ...created, myVoteOptionId: null, totalVotes: 0 };
      });

      res.status(201).json({ poll });
    },
  );

  router.post(
    '/polls/:id/vote',
    requireAuth,
    requireRoles('parent'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { id } = req.params;
      const { optionId } = req.body as { optionId?: string };

      if (!optionId) {
        res.status(400).json({ error: 'يرجى اختيار أحد الخيارات للتصويت.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const poll = db.polls.find((p) => p.id === id && p.schoolId === schoolId);
        if (!poll) return { error: 'الاستبيان غير موجود.', status: 404 as const };
        if (poll.votesByStudent[user.id]) {
          return { error: 'تم تسجيل تصويتك مسبقاً في هذا الاستبيان.', status: 409 as const };
        }
        const opt = poll.options.find((o) => o.id === optionId);
        if (!opt) return { error: 'الخيار المحدد غير صالح.', status: 400 as const };

        opt.votes += 1;
        poll.votesByStudent[user.id] = opt.id;
        return {
          poll: {
            ...poll,
            myVoteOptionId: opt.id,
            totalVotes: poll.options.reduce((sum, o) => sum + o.votes, 0),
          },
        };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    },
  );

  router.delete(
    '/polls/:id',
    requireAuth,
    requireRoles('school_admin'),
    async (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const { id } = req.params;
      const deleted = await store.mutate((db) => {
        const exists = db.polls.some((p) => p.id === id && p.schoolId === schoolId);
        if (!exists) return false;
        db.polls = db.polls.filter((p) => p.id !== id);
        return true;
      });
      if (!deleted) {
        res.status(404).json({ error: 'الاستبيان غير موجود.' });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== 10. STUDY FILE LIBRARY ====================
  router.get(
    '/library',
    requireAuth,
    requireRoles('school_admin', 'teacher', 'student', 'parent'),
    (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const role = req.auth!.effectiveRole;
      if (!user.schoolId) {
        res.json({ files: [] });
        return;
      }
      const db = store.getDB();
      let files = db.libraryFiles.filter((f) => f.schoolId === user.schoolId);
      if (role === 'student' || role === 'parent') {
        const scoped = resolveStudentScopeForRequest(req, db);
        if ('error' in scoped) {
          res.status(scoped.status).json({ error: scoped.error });
          return;
        }
        files = files.filter((f) => f.classId === scoped.student.classId);
      } else if (role === 'teacher') {
        const allowed = user.teacherClassIds || [];
        files = files.filter(
          (f) => allowed.includes(f.classId) && isTeacherAllowedSubject(user, f.subject),
        );
      }

      const enriched = files
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((f) => ({
          ...f,
          className: db.classes.find((c) => c.id === f.classId)?.name,
        }));

      res.json({ files: enriched });
    },
  );

  router.post(
    '/library',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const schoolId = user.schoolId!;
      const { classId, subject, title, description, fileUrl, fileName, mimeType, sizeBytes } =
        req.body as {
          classId?: string;
          subject?: string;
          title?: string;
          description?: string;
          fileUrl?: string;
          fileName?: string;
          mimeType?: string;
          sizeBytes?: number;
        };

      if (!classId || !subject?.trim() || !title?.trim() || !fileUrl || !isValidImageUrl(fileUrl)) {
        res.status(400).json({ error: 'يرجى إكمال بيانات الملف واختيار الصف والمادة.' });
        return;
      }

      if (user.role === 'teacher' && !isTeacherAllowedSubject(user, subject)) {
        res.status(403).json({ error: 'يمكنك رفع الملفات للمادة المخصصة لك فقط.' });
        return;
      }

      const outcome = await store.mutate((db) => {
        const cls = db.classes.find((c) => c.id === classId && c.schoolId === schoolId);
        if (!cls) return { error: 'الصف غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && !(user.teacherClassIds || []).includes(cls.id)) {
          return { error: 'لا يمكنك رفع ملف لصف غير مخصص لك.', status: 403 as const };
        }

        const nowIso = new Date().toISOString();
        const item = {
          id: newId('lib'),
          schoolId,
          classId: cls.id,
          subject: subject.trim(),
          title: title.trim(),
          description: description?.trim() || undefined,
          fileUrl,
          fileName: (fileName || 'ملخص_دراسي.pdf').trim().slice(0, 120),
          mimeType: mimeType || 'application/pdf',
          sizeBytes: typeof sizeBytes === 'number' && sizeBytes > 0 ? sizeBytes : 0,
          uploadedById: user.id,
          uploadedByName: user.name,
          createdAt: nowIso,
        };
        db.libraryFiles.unshift(item);

        const targetStudents = db.users.filter(
          (u) => u.schoolId === schoolId && u.role === 'student' && u.classId === cls.id,
        );
        for (const stu of targetStudents) {
          db.notifications.unshift({
            id: newId('not'),
            schoolId,
            userId: stu.id,
            type: 'post',
            targetAudience: 'both',
            title: `ملف دراسي جديد في ${item.subject}`,
            message: `${item.title} (${user.name})`,
            relatedId: item.id,
            isRead: false,
            parentIsRead: false,
            createdAt: nowIso,
          });
        }

        return { file: { ...item, className: cls.name } };
      });

      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.status(201).json(outcome);
    },
  );

  router.delete(
    '/library/:id',
    requireAuth,
    requireRoles('school_admin', 'teacher'),
    async (req: AuthedRequest, res) => {
      const user = req.auth!.user;
      const { id } = req.params;
      const outcome = await store.mutate((db) => {
        const file = db.libraryFiles.find((f) => f.id === id && f.schoolId === user.schoolId);
        if (!file) return { error: 'الملف غير موجود.', status: 404 as const };
        if (user.role === 'teacher' && file.uploadedById !== user.id) {
          return { error: 'يمكنك حذف الملفات التي رفعتها فقط.', status: 403 as const };
        }
        db.libraryFiles = db.libraryFiles.filter((f) => f.id !== id);
        return { ok: true };
      });
      if ('error' in outcome && typeof outcome.status === 'number') {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }
      res.json({ ok: true });
    },
  );

  // ==================== PERSISTENT CREDENTIALS & CLOUD VAULT ====================
  router.get(
    '/school/credentials',
    requireAuth,
    requireRoles('school_admin'),
    (req: AuthedRequest, res) => {
      const schoolId = req.auth!.user.schoolId!;
      const db = store.getDB();

      const studentCreds: GeneratedStudentCredential[] = db.users
        .filter((u) => u.schoolId === schoolId && u.role === 'student')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((stu) => {
          const cls = db.classes.find((c) => c.id === stu.classId);
          const sec = db.sections.find((s) => s.id === stu.sectionId);
          const plainCode = decryptVaultText(stu.issuedCodeEnc, db.vaultKey);
          const plainParentCode = decryptVaultText(stu.issuedParentCodeEnc, db.vaultKey);
          return {
            id: stu.id,
            name: stu.name,
            studentNumber: stu.studentNumber || '—',
            username: stu.username,
            code: plainCode || 'أعد التوليد للعرض',
            parentUsername: stu.parentUsername || `p.${stu.username}`,
            parentCode: plainParentCode || 'أعد التوليد للعرض',
            studentPhone: stu.studentPhone,
            parentPhone: stu.parentPhone,
            className: cls?.name || '—',
            sectionName: sec?.name || '—',
          };
        });

      const staffCreds: GeneratedStaffCredential[] = db.users
        .filter((u) => u.schoolId === schoolId && u.role === 'teacher')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((st) => ({
          id: st.id,
          role: 'teacher',
          name: st.name,
          username: st.username,
          code: decryptVaultText(st.issuedCodeEnc, db.vaultKey) || 'أعد التوليد للعرض',
        }));

      res.json({
        students: studentCreds,
        staff: staffCreds,
      });
    },
  );

  router.get('/system/persistence-status', (_req, res) => {
    const db = store.getDB();
    res.json({
      revision: db.revision || 0,
      hasUserChanges: Boolean(db.hasUserChanges),
      schoolsCount: db.schools.length,
      usersCount: db.users.length,
    });
  });

  router.get(
    '/admin/vault/export',
    requireAuth,
    requireRoles('school_admin', 'platform_admin'),
    (req: AuthedRequest, res) => {
      const role = req.auth!.effectiveRole;
      const scopeSchoolId = role === 'platform_admin' ? null : req.auth!.user.schoolId!;
      const snapshot = store.exportVaultSnapshot(scopeSchoolId);
      res.json({ snapshot });
    },
  );

  router.post(
    '/admin/vault/restore',
    requireAuth,
    requireRoles('school_admin', 'platform_admin'),
    async (req: AuthedRequest, res) => {
      const role = req.auth!.effectiveRole;
      const scopeSchoolId = role === 'platform_admin' ? null : req.auth!.user.schoolId!;
      const { snapshot, bumpRevision } = (req.body || {}) as {
        snapshot?: VaultSnapshot;
        bumpRevision?: boolean;
      };

      if (
        !snapshot ||
        snapshot.version !== 1 ||
        !Array.isArray(snapshot.users) ||
        !Array.isArray(snapshot.schools)
      ) {
        res.status(400).json({ error: 'بيانات النسخة الاحتياطية غير مكتملة أو غير صالحة.' });
        return;
      }

      if (
        scopeSchoolId !== null &&
        snapshot.scopeSchoolId &&
        snapshot.scopeSchoolId !== scopeSchoolId
      ) {
        res.status(403).json({ error: 'هذه النسخة الاحتياطية تخص مدرسة أخرى.' });
        return;
      }

      const result = await store.restoreVaultSnapshot(snapshot, scopeSchoolId, {
        bumpRevision: Boolean(bumpRevision),
      });
      res.json({ ok: true, ...result });
    },
  );

  return router;
}

