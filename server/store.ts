import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AppNotification,
  AttendanceRecord,
  BehaviorNote,
  DirectMessage,
  ExamItem,
  Grade,
  GradeAuditLog,
  HomeworkCheckRecord,
  HomeworkSubmission,
  LibraryFileItem as CoreLibraryFileItem,
  Post,
  ReadReceipt,
  ScheduleSlot,
  School,
  SchoolCalendarEvent,
  SchoolClass,
  SchoolPoll as CoreSchoolPoll,
  Section,
  TuitionAccount,
  TuitionDiscount,
  TuitionPayment,
  UserRole,
} from '../src/types/madrasati.ts';
import type {
  BehaviorSkillEntry,
  LibraryFileItem,
  PushSubscriptionRecord,
  SchoolPoll,
  TeacherParentMessage,
  TuitionFeeRecord,
} from '../src/types/phase2.ts';
import {
  decryptVaultText,
  encryptVaultText,
  generateVaultKey,
  hashSecret,
} from './security.ts';

export interface StoredUser {
  id: string;
  schoolId: string | null;
  role: UserRole;
  name: string;
  username: string;
  passwordHash: string;
  studentCodeHash?: string;
  issuedCodeEnc?: string;
  parentUsername?: string;
  parentCodeHash?: string;
  issuedParentCodeEnc?: string;
  studentNumber?: string;
  studentPhone?: string;
  parentPhone?: string;
  classId?: string;
  sectionId?: string;
  teacherClassIds?: string[];
  teacherSectionIds?: string[];
  teacherSubjects?: string[];
  isActive: boolean;
  createdAt: string;
}

export interface StoredSavedPost {
  id: string;
  userId: string;
  schoolId: string;
  postId: string;
  createdAt: string;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  role: UserRole;
  schoolId: string | null;
  linkedStudentId?: string;
  expiresAt: number;
  createdAt: number;
}

export interface LoginAttemptRecord {
  key: string;
  count: number;
  lockedUntil: number | null;
  lastAttemptAt: number;
}

export interface MadrasatiDB {
  vaultKey: string;
  revision: number;
  hasUserChanges: boolean;
  schools: School[];
  users: StoredUser[];
  classes: SchoolClass[];
  sections: Section[];
  posts: Post[];
  savedPosts: StoredSavedPost[];
  homeworkSubmissions: HomeworkSubmission[];
  homeworkChecks: HomeworkCheckRecord[];
  readReceipts: ReadReceipt[];
  exams: ExamItem[];
  calendarEvents: SchoolCalendarEvent[];
  polls: CoreSchoolPoll[];
  libraryFiles: CoreLibraryFileItem[];
  grades: Grade[];
  gradeAuditLogs: GradeAuditLog[];
  attendance: AttendanceRecord[];
  behaviorNotes: BehaviorNote[];
  directMessages: DirectMessage[];
  schedules: ScheduleSlot[];
  notifications: AppNotification[];
  tuitionAccounts: TuitionAccount[];
  tuitionPayments: TuitionPayment[];
  tuitionDiscounts: TuitionDiscount[];
  schoolReceiptSeq: Record<string, number>;
  sessions: StoredSession[];
  loginAttempts: LoginAttemptRecord[];
  phase2: {
    messages: TeacherParentMessage[];
    polls: SchoolPoll[];
    behaviorSkills: BehaviorSkillEntry[];
    libraryFiles: LibraryFileItem[];
    tuitionFees: TuitionFeeRecord[];
    pushSubscriptions: PushSubscriptionRecord[];
  };
}

export interface VaultSnapshot {
  version: 1;
  scopeSchoolId: string | null;
  vaultKey: string;
  revision: number;
  exportedAt: string;
  schools: School[];
  users: StoredUser[];
  classes: SchoolClass[];
  sections: Section[];
  posts: Post[];
  savedPosts: StoredSavedPost[];
  homeworkSubmissions: HomeworkSubmission[];
  homeworkChecks?: HomeworkCheckRecord[];
  readReceipts: ReadReceipt[];
  exams: ExamItem[];
  calendarEvents: SchoolCalendarEvent[];
  polls: CoreSchoolPoll[];
  libraryFiles: CoreLibraryFileItem[];
  grades: Grade[];
  gradeAuditLogs: GradeAuditLog[];
  attendance: AttendanceRecord[];
  behaviorNotes: BehaviorNote[];
  directMessages: DirectMessage[];
  schedules: ScheduleSlot[];
  notifications: AppNotification[];
  tuitionAccounts: TuitionAccount[];
  tuitionPayments: TuitionPayment[];
  tuitionDiscounts?: TuitionDiscount[];
  schoolReceiptSeq?: Record<string, number>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'madrasati.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureDataDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

const DEMO_MATH_PDF = '11111111-1111-4111-8111-111111111111.pdf';
const DEMO_SCIENCE_PDF = '22222222-2222-4222-8222-222222222222.pdf';

function buildMinimalPdfBuffer(heading: string): Buffer {
  const safeText = heading.replace(/[^\x20-\x7E]/g, '-');
  const streamContent = `BT /F1 18 Tf 60 720 Td (${safeText}) Tj 0 -30 Td (Madrasati Study Summary Document) Tj ET`;
  const pdf = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length ${streamContent.length} >> stream\n${streamContent}\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\nxref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000240 00000 n \n0000000380 00000 n \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n450\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function ensureDemoUploadFiles(): void {
  ensureDataDirs();
  const mathPath = path.join(UPLOADS_DIR, DEMO_MATH_PDF);
  if (!fs.existsSync(mathPath)) {
    fs.writeFileSync(mathPath, buildMinimalPdfBuffer('Grade 5 Mathematics - Geometry Summary'));
  }
  const sciPath = path.join(UPLOADS_DIR, DEMO_SCIENCE_PDF);
  if (!fs.existsSync(sciPath)) {
    fs.writeFileSync(sciPath, buildMinimalPdfBuffer('Grade 5 Science - Matter & Energy Notes'));
  }
}

function createInitialDemoDB(): MadrasatiDB {
  ensureDemoUploadFiles();
  const now = new Date();
  const iso = (offsetMinutes = 0) =>
    new Date(now.getTime() + offsetMinutes * 60_000).toISOString();
  const todayStr = now.toISOString().slice(0, 10);
  const tomorrowStr = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  const fourDaysLaterStr = new Date(now.getTime() + 4 * 86_400_000).toISOString().slice(0, 10);
  const sevenDaysLaterStr = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10);
  const yesterdayStr = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const twoDaysAgoStr = new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
  const tenDaysAgoStr = new Date(now.getTime() - 10 * 86_400_000).toISOString().slice(0, 10);
  const twentyDaysAgoStr = new Date(now.getTime() - 20 * 86_400_000).toISOString().slice(0, 10);

  const schoolAlnoorId = 'school_alnoor';
  const schoolFutureId = 'school_future';

  const class5Id = 'cls_alnoor_5';
  const class6Id = 'cls_alnoor_6';
  const classFuture4Id = 'cls_future_4';

  const sec5aId = 'sec_alnoor_5a';
  const sec5bId = 'sec_alnoor_5b';
  const sec6aId = 'sec_alnoor_6a';
  const secFuture4aId = 'sec_future_4a';

  const platformAdminId = 'usr_platform_admin';
  const alnoorAdminId = 'usr_alnoor_admin';
  const futureAdminId = 'usr_future_admin';
  const teacherSaraId = 'usr_teacher_sara';

  const studentAhmedId = 'usr_stu_ahmed';
  const studentLinaId = 'usr_stu_lina';
  const studentOmarId = 'usr_stu_omar';
  const studentMariamId = 'usr_stu_mariam';
  const studentYousefId = 'usr_stu_yousef';
  const studentZiadFutureId = 'usr_stu_ziad_future';

  const platformEnvPass = process.env.PLATFORM_ADMIN_PASSWORD?.trim();
  const demoTeacherCred = 'Teacher@2026';
  const demoAlnoorAdminCred = 'Alnoor@2026';
  const demoFutureAdminCred = 'Future@2026';

  const demoStudentCodes = {
    ahmed: 'K7M9P2X4',
    lina: 'R4T8N3W6',
    omar: 'H5V2Q9J7',
    mariam: 'B6Z4L8C3',
    yousef: 'D9F3Y7M5',
    ziad: 'X8P4K2N9',
  };

  const demoParentCodes = {
    ahmed: 'P7N4X9Q2',
    lina: 'M3W8K5Z7',
    omar: 'T9R2V6J4',
    mariam: 'C4H7L2B8',
    yousef: 'Y6D5F9N3',
    ziad: 'Q2M8P4W7',
  };

  const post1Id = 'post_welcome_alnoor';
  const post2Id = 'post_math_hw_5';

  const grade1Id = 'grd_ahmed_math';
  const grade2Id = 'grd_ahmed_science';
  const grade3Id = 'grd_ahmed_arabic';
  const grade4Id = 'grd_lina_math';
  const grade5Id = 'grd_mariam_arabic';

  const vaultKey = generateVaultKey();

  const db: MadrasatiDB = {
    vaultKey,
    revision: 0,
    hasUserChanges: false,
    schools: [
      {
        id: schoolAlnoorId,
        name: 'مدرسة النور النموذجية',
        city: 'الرياض',
        status: 'active',
        logoUrl: '/src/assets/images/school_emblem_icon_1797298603715.jpg',
        createdAt: iso(-10080),
      },
      {
        id: schoolFutureId,
        name: 'مدرسة المستقبل الأهلية',
        city: 'جدة',
        status: 'active',
        logoUrl: '/src/assets/images/school_emblem_icon_1797298603715.jpg',
        createdAt: iso(-5040),
      },
    ],
    users: [
      {
        id: platformAdminId,
        schoolId: null,
        role: 'platform_admin',
        name: 'إدارة المنصة',
        username: 'platform_admin',
        passwordHash: platformEnvPass ? hashSecret(platformEnvPass) : '',
        isActive: true,
        createdAt: iso(-10080),
      },
      {
        id: alnoorAdminId,
        schoolId: schoolAlnoorId,
        role: 'school_admin',
        name: 'أ. خالد العتيبي',
        username: 'alnoor_admin',
        passwordHash: hashSecret(demoAlnoorAdminCred),
        issuedCodeEnc: encryptVaultText(demoAlnoorAdminCred, vaultKey),
        isActive: true,
        createdAt: iso(-9900),
      },
      {
        id: futureAdminId,
        schoolId: schoolFutureId,
        role: 'school_admin',
        name: 'أ. فيصل الزهراني',
        username: 'future_admin',
        passwordHash: hashSecret(demoFutureAdminCred),
        issuedCodeEnc: encryptVaultText(demoFutureAdminCred, vaultKey),
        isActive: true,
        createdAt: iso(-4900),
      },
      {
        id: teacherSaraId,
        schoolId: schoolAlnoorId,
        role: 'teacher',
        name: 'أ. سارة الحربي',
        username: 't_sara',
        passwordHash: hashSecret(demoTeacherCred),
        issuedCodeEnc: encryptVaultText(demoTeacherCred, vaultKey),
        teacherClassIds: [class5Id, class6Id],
        teacherSectionIds: [sec5aId, sec5bId, sec6aId],
        teacherSubjects: ['الرياضيات'],
        isActive: true,
        createdAt: iso(-8000),
      },
      {
        id: studentAhmedId,
        schoolId: schoolAlnoorId,
        role: 'student',
        name: 'أحمد محمد السالم',
        username: 'ahmed.salem',
        passwordHash: hashSecret(demoStudentCodes.ahmed),
        studentCodeHash: hashSecret(demoStudentCodes.ahmed),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.ahmed, vaultKey),
        parentUsername: 'p.ahmed.salem',
        parentCodeHash: hashSecret(demoParentCodes.ahmed),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.ahmed, vaultKey),
        studentNumber: '202601',
        studentPhone: '0551110001',
        parentPhone: '0509990001',
        classId: class5Id,
        sectionId: sec5aId,
        isActive: true,
        createdAt: iso(-7000),
      },
      {
        id: studentLinaId,
        schoolId: schoolAlnoorId,
        role: 'student',
        name: 'لينا فهد الدوسري',
        username: 'lina.fahad',
        passwordHash: hashSecret(demoStudentCodes.lina),
        studentCodeHash: hashSecret(demoStudentCodes.lina),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.lina, vaultKey),
        parentUsername: 'p.lina.fahad',
        parentCodeHash: hashSecret(demoParentCodes.lina),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.lina, vaultKey),
        studentNumber: '202602',
        studentPhone: '0551110002',
        parentPhone: '0509990002',
        classId: class5Id,
        sectionId: sec5aId,
        isActive: true,
        createdAt: iso(-6900),
      },
      {
        id: studentOmarId,
        schoolId: schoolAlnoorId,
        role: 'student',
        name: 'عمر عبدالله القحطاني',
        username: 'omar.abdullah',
        passwordHash: hashSecret(demoStudentCodes.omar),
        studentCodeHash: hashSecret(demoStudentCodes.omar),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.omar, vaultKey),
        parentUsername: 'p.omar.abdullah',
        parentCodeHash: hashSecret(demoParentCodes.omar),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.omar, vaultKey),
        studentNumber: '202603',
        studentPhone: '0551110003',
        parentPhone: '0509990003',
        classId: class5Id,
        sectionId: sec5bId,
        isActive: true,
        createdAt: iso(-6800),
      },
      {
        id: studentMariamId,
        schoolId: schoolAlnoorId,
        role: 'student',
        name: 'مريم ناصر الشمري',
        username: 'mariam.nasser',
        passwordHash: hashSecret(demoStudentCodes.mariam),
        studentCodeHash: hashSecret(demoStudentCodes.mariam),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.mariam, vaultKey),
        parentUsername: 'p.mariam.nasser',
        parentCodeHash: hashSecret(demoParentCodes.mariam),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.mariam, vaultKey),
        studentNumber: '202604',
        studentPhone: '0551110004',
        parentPhone: '0509990004',
        classId: class6Id,
        sectionId: sec6aId,
        isActive: true,
        createdAt: iso(-6700),
      },
      {
        id: studentYousefId,
        schoolId: schoolAlnoorId,
        role: 'student',
        name: 'يوسف طارق الغامدي',
        username: 'yousef.tariq',
        passwordHash: hashSecret(demoStudentCodes.yousef),
        studentCodeHash: hashSecret(demoStudentCodes.yousef),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.yousef, vaultKey),
        parentUsername: 'p.yousef.tariq',
        parentCodeHash: hashSecret(demoParentCodes.yousef),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.yousef, vaultKey),
        studentNumber: '202605',
        studentPhone: '0551110005',
        parentPhone: '0509990005',
        classId: class6Id,
        sectionId: sec6aId,
        isActive: true,
        createdAt: iso(-6600),
      },
      {
        id: studentZiadFutureId,
        schoolId: schoolFutureId,
        role: 'student',
        name: 'زياد ماجد الحازمي',
        username: 'ziad.future',
        passwordHash: hashSecret(demoStudentCodes.ziad),
        studentCodeHash: hashSecret(demoStudentCodes.ziad),
        issuedCodeEnc: encryptVaultText(demoStudentCodes.ziad, vaultKey),
        parentUsername: 'p.ziad.future',
        parentCodeHash: hashSecret(demoParentCodes.ziad),
        issuedParentCodeEnc: encryptVaultText(demoParentCodes.ziad, vaultKey),
        studentNumber: '202699',
        studentPhone: '0558880099',
        parentPhone: '0508880099',
        classId: classFuture4Id,
        sectionId: secFuture4aId,
        isActive: true,
        createdAt: iso(-4000),
      },
    ],
    classes: [
      {
        id: class5Id,
        schoolId: schoolAlnoorId,
        name: 'الصف الخامس الابتدائي',
        order: 5,
        color: 'blue',
        annualFee: 12000,
        feeLockedAt: iso(-3000),
        feeDueDate: sevenDaysLaterStr,
        feeNotes: 'القسط السنوي للصف الخامس',
        createdAt: iso(-9000),
      },
      {
        id: class6Id,
        schoolId: schoolAlnoorId,
        name: 'الصف السادس الابتدائي',
        order: 6,
        color: 'emerald',
        annualFee: 13500,
        feeLockedAt: iso(-3000),
        feeDueDate: sevenDaysLaterStr,
        feeNotes: 'القسط السنوي للصف السادس',
        createdAt: iso(-8900),
      },
      { id: classFuture4Id, schoolId: schoolFutureId, name: 'الصف الرابع الابتدائي', order: 4, color: 'violet', createdAt: iso(-4500) },
    ],
    sections: [
      { id: sec5aId, schoolId: schoolAlnoorId, classId: class5Id, name: 'شعبة أ', color: 'teal', createdAt: iso(-8800) },
      { id: sec5bId, schoolId: schoolAlnoorId, classId: class5Id, name: 'شعبة ب', color: 'amber', createdAt: iso(-8700) },
      { id: sec6aId, schoolId: schoolAlnoorId, classId: class6Id, name: 'شعبة أ', color: 'indigo', createdAt: iso(-8600) },
      { id: secFuture4aId, schoolId: schoolFutureId, classId: classFuture4Id, name: 'شعبة أ', color: 'rose', createdAt: iso(-4400) },
    ],
    posts: [
      {
        id: post2Id,
        schoolId: schoolAlnoorId,
        authorId: teacherSaraId,
        authorName: 'أ. سارة الحربي',
        authorRole: 'teacher',
        type: 'homework',
        title: 'واجب الهندسة: أنواع المثلثات وقياس الزوايا',
        body: 'أعزائي طلاب وطالبات الصف الخامس، يرجى حل التمارين من رقم 1 إلى 6 في كراسة الرياضيات صفحة 48 حول تصنيف المثلثات حسب أطوال أضلاعها وقياس زواياها.\n\nتأكدوا من استخدام المسطرة والمنقلة لرسم المثلث القائم والمثلث المنفرج الزاوية بدقة، مع كتابة خطوات الحل كاملة بخط واضح ومرتب.',
        subject: 'الرياضيات',
        dueDate: new Date(now.getTime() + 3 * 86_400_000).toISOString().slice(0, 10),
        targetScope: 'class',
        targetClassId: class5Id,
        images: ['/src/assets/images/math_homework_desk_1797298604197.jpg'],
        createdAt: iso(-120),
      },
      {
        id: post1Id,
        schoolId: schoolAlnoorId,
        authorId: alnoorAdminId,
        authorName: 'أ. خالد العتيبي',
        authorRole: 'school_admin',
        type: 'announcement',
        title: 'انطلاق الفصل الدراسي الجديد واستقبال الطلاب',
        body: 'يسر إدارة مدرسة النور النموذجية أن ترحب بأبنائنا الطلاب وبأولياء الأمور الكرام مع بداية الفصل الدراسي الجديد. نأمل الالتزام بالحضور قبل الطابور الصباحي الساعة السابعة صباحاً، وإحضار الكتب المدرسية وفق الجدول الأسبوعي المعتمد في حساب الطالب.',
        targetScope: 'school',
        images: ['/src/assets/images/school_campus_banner_1797298604453.jpg'],
        createdAt: iso(-720),
      },
    ],
    savedPosts: [],
    homeworkSubmissions: [
      {
        id: 'hsub_lina_1',
        schoolId: schoolAlnoorId,
        postId: post2Id,
        studentId: studentLinaId,
        studentName: 'لينا فهد الدوسري',
        studentNumber: '202602',
        classId: class5Id,
        sectionId: sec5aId,
        fileUrl: '/src/assets/images/math_homework_desk_1797298604197.jpg',
        fileName: 'حل_واجب_المثلثات_لينا.jpg',
        mimeType: 'image/jpeg',
        note: 'تم رسم المثلثات بالمسطرة والمنقلة وحل التمارين 1 إلى 6.',
        status: 'graded',
        grade: 10,
        maxScore: 10,
        teacherNote: 'عمل متقن ومرتب جداً يا لينا، أحسنتِ!',
        submittedAt: iso(-90),
        gradedAt: iso(-45),
        gradedBy: 'أ. سارة الحربي',
      },
    ],
    homeworkChecks: [
      {
        id: 'hwchk_ahmed_post2',
        schoolId: schoolAlnoorId,
        postId: post2Id,
        studentId: studentAhmedId,
        status: 'done',
        checkedById: teacherSaraId,
        checkedByName: 'أ. سارة الحربي',
        createdAt: iso(-60),
        updatedAt: iso(-60),
      },
      {
        id: 'hwchk_lina_post2',
        schoolId: schoolAlnoorId,
        postId: post2Id,
        studentId: studentLinaId,
        status: 'done',
        checkedById: teacherSaraId,
        checkedByName: 'أ. سارة الحربي',
        createdAt: iso(-60),
        updatedAt: iso(-60),
      },
    ],
    readReceipts: [
      {
        id: 'rr_1',
        schoolId: schoolAlnoorId,
        itemType: 'post',
        itemId: post1Id,
        studentId: studentLinaId,
        readerRole: 'parent',
        readAt: iso(-300),
      },
    ],
    exams: [
      {
        id: 'exm_math_5',
        schoolId: schoolAlnoorId,
        classId: class5Id,
        subject: 'الرياضيات',
        title: 'اختبار الوحدة الثالثة: الهندسة والقياس',
        date: tomorrowStr,
        time: '08:30',
        notes: 'إحضار المسطرة والمنقلة',
        createdById: teacherSaraId,
        createdByName: 'أ. سارة الحربي',
        createdAt: iso(-1200),
      },
      {
        id: 'exm_sci_5',
        schoolId: schoolAlnoorId,
        classId: class5Id,
        subject: 'العلوم',
        title: 'اختبار الفصل: المادة والطاقة',
        date: fourDaysLaterStr,
        time: '09:15',
        notes: 'مراجعة ملخص الوحدة في مكتبة الملفات',
        createdById: alnoorAdminId,
        createdByName: 'أ. خالد العتيبي',
        createdAt: iso(-800),
      },
      {
        id: 'exm_math_6',
        schoolId: schoolAlnoorId,
        classId: class6Id,
        subject: 'الرياضيات',
        title: 'اختبار الكسور والنسب المئوية',
        date: fourDaysLaterStr,
        time: '08:30',
        createdById: teacherSaraId,
        createdByName: 'أ. سارة الحربي',
        createdAt: iso(-700),
      },
    ],
    calendarEvents: [
      {
        id: 'cal_1',
        schoolId: schoolAlnoorId,
        title: 'يوم النشاط العلمي والمختبرات المفتوحة',
        date: tomorrowStr,
        category: 'activity',
        description: 'معرض تجارب العلوم لطلاب الصفين الخامس والسادس في الساحة الداخلية.',
        createdById: alnoorAdminId,
        createdByName: 'أ. خالد العتيبي',
        createdAt: iso(-2400),
      },
      {
        id: 'cal_2',
        schoolId: schoolAlnoorId,
        title: 'إجازة منتصف الفصل الدراسي',
        date: sevenDaysLaterStr,
        category: 'holiday',
        description: 'عطلة رسمية لجميع طلاب ومنسوبي المدرسة.',
        createdById: alnoorAdminId,
        createdByName: 'أ. خالد العتيبي',
        createdAt: iso(-2300),
      },
      {
        id: 'cal_3',
        schoolId: schoolAlnoorId,
        title: 'لقاء أولياء الأمور والمعلمين',
        date: fourDaysLaterStr,
        category: 'event',
        description: 'استقبال أولياء الأمور لمناقشة المستوى الدراسي من 4:00 إلى 6:00 مساءً.',
        createdById: alnoorAdminId,
        createdByName: 'أ. خالد العتيبي',
        createdAt: iso(-2200),
      },
    ],
    polls: [
      {
        id: 'poll_1',
        schoolId: schoolAlnoorId,
        authorId: alnoorAdminId,
        authorName: 'أ. خالد العتيبي',
        question: 'ما هو الموعد الأنسب برأيكم لإقامة الرحلة العلمية المدرسية هذا الشهر؟',
        options: [
          { id: 'opt_1', label: 'يوم الثلاثاء صباحاً', votes: 2 },
          { id: 'opt_2', label: 'يوم الخميس صباحاً', votes: 1 },
          { id: 'opt_3', label: 'يوم السبت (نشاط عائلي)', votes: 0 },
        ],
        votesByStudent: {
          [studentLinaId]: 'opt_1',
          [studentOmarId]: 'opt_1',
          [studentMariamId]: 'opt_2',
        },
        createdAt: iso(-1500),
      },
    ],
    libraryFiles: [
      {
        id: 'lib_1',
        schoolId: schoolAlnoorId,
        classId: class5Id,
        subject: 'الرياضيات',
        title: 'ملخص وحدة الهندسة والمثلثات (PDF)',
        description: 'شرح مصور لأنواع المثلثات وطريقة استخدام المنقلة مع أمثلة محلولة.',
        fileUrl: `/api/uploads/${DEMO_MATH_PDF}`,
        fileName: 'ملخص_الهندسة_الصف_الخامس.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 184200,
        uploadedById: teacherSaraId,
        uploadedByName: 'أ. سارة الحربي',
        createdAt: iso(-1100),
      },
      {
        id: 'lib_2',
        schoolId: schoolAlnoorId,
        classId: class5Id,
        subject: 'العلوم',
        title: 'مراجعة وحدة المادة والطاقة',
        description: 'بطاقات مراجعة شاملة قبل اختبار العلوم القادم.',
        fileUrl: `/api/uploads/${DEMO_SCIENCE_PDF}`,
        fileName: 'مراجعة_العلوم_الخامس.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 142500,
        uploadedById: alnoorAdminId,
        uploadedByName: 'أ. خالد العتيبي',
        createdAt: iso(-950),
      },
    ],
    grades: [
      {
        id: 'grd_ahmed_math_0',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: teacherSaraId,
        subject: 'الرياضيات',
        examType: 'تشخيصي بداية الفصل',
        score: 14,
        maxScore: 20,
        date: twentyDaysAgoStr,
        notes: 'بداية جيدة ويحتاج تركيزاً في الكسور',
        createdAt: iso(-28000),
        updatedAt: iso(-28000),
      },
      {
        id: 'grd_ahmed_math_1',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: teacherSaraId,
        subject: 'الرياضيات',
        examType: 'نشاط تطبيقي',
        score: 16,
        maxScore: 20,
        date: tenDaysAgoStr,
        notes: 'تحسن ملحوظ',
        createdAt: iso(-14000),
        updatedAt: iso(-14000),
      },
      {
        id: grade1Id,
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: teacherSaraId,
        subject: 'الرياضيات',
        examType: 'اختبار قصير 1',
        score: 18,
        maxScore: 20,
        date: yesterdayStr,
        notes: 'ممتاز في حل مسائل الزوايا',
        createdAt: iso(-1400),
        updatedAt: iso(-1400),
      },
      {
        id: 'grd_ahmed_sci_0',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: teacherSaraId,
        subject: 'العلوم',
        examType: 'اختبار قصير 1',
        score: 8,
        maxScore: 10,
        date: tenDaysAgoStr,
        createdAt: iso(-13000),
        updatedAt: iso(-13000),
      },
      {
        id: grade2Id,
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: teacherSaraId,
        subject: 'العلوم',
        examType: 'نشاط عملي',
        score: 9.5,
        maxScore: 10,
        date: todayStr,
        notes: 'مشاركة متميزة في المختبر',
        createdAt: iso(-300),
        updatedAt: iso(-300),
      },
      {
        id: 'grd_ahmed_arabic_0',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: alnoorAdminId,
        subject: 'اللغة العربية',
        examType: 'إملاء وقراءة',
        score: 24,
        maxScore: 30,
        date: twentyDaysAgoStr,
        createdAt: iso(-27000),
        updatedAt: iso(-27000),
      },
      {
        id: grade3Id,
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        teacherId: alnoorAdminId,
        subject: 'اللغة العربية',
        examType: 'اختبار منتصف الفصل',
        score: 27,
        maxScore: 30,
        date: twoDaysAgoStr,
        notes: 'خط جميل وإملاء سليم',
        createdAt: iso(-2200),
        updatedAt: iso(-2200),
      },
      {
        id: grade4Id,
        schoolId: schoolAlnoorId,
        studentId: studentLinaId,
        teacherId: teacherSaraId,
        subject: 'الرياضيات',
        examType: 'اختبار قصير 1',
        score: 20,
        maxScore: 20,
        date: yesterdayStr,
        notes: 'درجة كاملة ما شاء الله',
        createdAt: iso(-1380),
        updatedAt: iso(-1380),
      },
      {
        id: grade5Id,
        schoolId: schoolAlnoorId,
        studentId: studentMariamId,
        teacherId: teacherSaraId,
        subject: 'الرياضيات',
        examType: 'اختبار منتصف الفصل',
        score: 27,
        maxScore: 30,
        date: yesterdayStr,
        createdAt: iso(-1300),
        updatedAt: iso(-1300),
      },
    ],
    gradeAuditLogs: [
      {
        id: 'alog_1',
        schoolId: schoolAlnoorId,
        gradeId: grade1Id,
        studentId: studentAhmedId,
        studentName: 'أحمد محمد السالم',
        subject: 'الرياضيات',
        action: 'create',
        actorId: teacherSaraId,
        actorName: 'أ. سارة الحربي',
        actorRole: 'teacher',
        newValue: '18 / 20 (اختبار قصير 1)',
        timestamp: iso(-1400),
      },
    ],
    attendance: [
      {
        id: 'att_1',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        classId: class5Id,
        sectionId: sec5aId,
        teacherId: alnoorAdminId,
        date: twoDaysAgoStr,
        status: 'absent',
        notes: 'غياب بعذر عائلي',
        createdAt: iso(-2800),
        updatedAt: iso(-2800),
      },
      {
        id: 'att_2',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        classId: class5Id,
        sectionId: sec5aId,
        teacherId: alnoorAdminId,
        date: yesterdayStr,
        status: 'present',
        createdAt: iso(-1500),
        updatedAt: iso(-1500),
      },
      {
        id: 'att_3',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        classId: class5Id,
        sectionId: sec5aId,
        teacherId: alnoorAdminId,
        date: todayStr,
        status: 'present',
        createdAt: iso(-240),
        updatedAt: iso(-240),
      },
      {
        id: 'att_4',
        schoolId: schoolAlnoorId,
        studentId: studentLinaId,
        classId: class5Id,
        sectionId: sec5aId,
        teacherId: alnoorAdminId,
        date: todayStr,
        status: 'late',
        notes: 'تأخر 10 دقائق عن الطابور',
        createdAt: iso(-240),
        updatedAt: iso(-240),
      },
      {
        id: 'att_5',
        schoolId: schoolAlnoorId,
        studentId: studentOmarId,
        classId: class5Id,
        sectionId: sec5bId,
        teacherId: alnoorAdminId,
        date: todayStr,
        status: 'absent',
        notes: 'غياب بعذر طبي',
        createdAt: iso(-240),
        updatedAt: iso(-240),
      },
    ],
    behaviorNotes: [
      {
        id: 'beh_1',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        studentName: 'أحمد محمد السالم',
        authorId: alnoorAdminId,
        authorName: 'أ. خالد العتيبي',
        tag: 'سلوك متميز',
        note: 'ملتزم بالنظام داخل الفصل ومتعاون مع زملائه.',
        date: yesterdayStr,
        createdAt: iso(-1100),
      },
      {
        id: 'beh_2',
        schoolId: schoolAlnoorId,
        studentId: studentOmarId,
        studentName: 'عمر عبدالله القحطاني',
        authorId: alnoorAdminId,
        authorName: 'أ. خالد العتيبي',
        tag: 'مشاغب',
        note: 'تحدث أثناء شرح المعلم وتم توجيهه ودياً.',
        date: yesterdayStr,
        createdAt: iso(-1050),
      },
    ],
    directMessages: [
      {
        id: 'msg_1',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        studentName: 'أحمد محمد السالم',
        recipientType: 'parent',
        senderId: alnoorAdminId,
        senderName: 'أ. خالد العتيبي',
        body: 'ولي أمر الطالب أحمد حفظكم الله، نشكر لكم متابعتكم المستمرة لانتظام الطالب وحرصه على واجباته.',
        isRead: false,
        createdAt: iso(-400),
      },
      {
        id: 'msg_2',
        schoolId: schoolAlnoorId,
        studentId: studentAhmedId,
        studentName: 'أحمد محمد السالم',
        recipientType: 'student',
        senderId: alnoorAdminId,
        senderName: 'أ. خالد العتيبي',
        body: 'أهلاً يا أحمد، أحسنت في نشاط العلوم اليوم! استمر على هذا التفوق.',
        isRead: false,
        createdAt: iso(-200),
      },
    ],
    schedules: [
      { id: 'sch_1', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 0, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'الرياضيات', teacherName: 'أ. سارة الحربي' },
      { id: 'sch_2', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 0, periodIndex: 2, startTime: '08:20', endTime: '09:05', subject: 'اللغة العربية', teacherName: 'أ. عبدالله المنصور' },
      { id: 'sch_3', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 0, periodIndex: 3, startTime: '09:25', endTime: '10:10', subject: 'العلوم', teacherName: 'أ. نورة الشهري' },
      { id: 'sch_4', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 1, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'اللغة الإنجليزية', teacherName: 'أ. ريم السبيعي' },
      { id: 'sch_5', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 1, periodIndex: 2, startTime: '08:20', endTime: '09:05', subject: 'الرياضيات', teacherName: 'أ. سارة الحربي' },
      { id: 'sch_6', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 2, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'التربية الإسلامية', teacherName: 'أ. فهد المطيري' },
      { id: 'sch_7', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 3, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'الدراسات الاجتماعية', teacherName: 'أ. عبدالله المنصور' },
      { id: 'sch_8', schoolId: schoolAlnoorId, classId: class5Id, dayOfWeek: 4, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'الحاسب والمهارات الرقمية', teacherName: 'أ. سارة الحربي' },
      { id: 'sch_9', schoolId: schoolAlnoorId, classId: class6Id, dayOfWeek: 0, periodIndex: 1, startTime: '07:30', endTime: '08:15', subject: 'العلوم', teacherName: 'أ. نورة الشهري' },
      { id: 'sch_10', schoolId: schoolAlnoorId, classId: class6Id, dayOfWeek: 0, periodIndex: 2, startTime: '08:20', endTime: '09:05', subject: 'الرياضيات', teacherName: 'أ. سارة الحربي' },
    ],
    notifications: [
      {
        id: 'not_1',
        schoolId: schoolAlnoorId,
        userId: studentAhmedId,
        type: 'homework',
        targetAudience: 'both',
        title: 'واجب جديد في الرياضيات',
        message: 'نشرت أ. سارة الحربي واجب الهندسة: أنواع المثلثات وقياس الزوايا',
        relatedId: post2Id,
        isRead: false,
        parentIsRead: false,
        createdAt: iso(-120),
      },
      {
        id: 'not_2',
        schoolId: schoolAlnoorId,
        userId: studentAhmedId,
        type: 'grade',
        targetAudience: 'both',
        title: 'تم رصد درجة جديدة',
        message: 'حصلت على 9.5 من 10 في العلوم (نشاط عملي)',
        relatedId: grade2Id,
        isRead: false,
        parentIsRead: false,
        createdAt: iso(-300),
      },
      {
        id: 'not_3',
        schoolId: schoolAlnoorId,
        userId: studentAhmedId,
        type: 'message',
        targetAudience: 'student',
        title: 'رسالة جديدة من إدارة المدرسة',
        message: 'أهلاً يا أحمد، أحسنت في نشاط العلوم اليوم!',
        relatedId: 'msg_2',
        isRead: false,
        parentIsRead: true,
        createdAt: iso(-200),
      },
      {
        id: 'not_4',
        schoolId: schoolAlnoorId,
        userId: studentAhmedId,
        type: 'message',
        targetAudience: 'parent',
        title: 'رسالة موجهة لولي الأمر من إدارة المدرسة',
        message: 'ولي أمر الطالب أحمد حفظكم الله، نشكر لكم متابعتكم المستمرة لانتظام الطالب.',
        relatedId: 'msg_1',
        isRead: true,
        parentIsRead: false,
        createdAt: iso(-400),
      },
      {
        id: 'not_5',
        schoolId: schoolAlnoorId,
        userId: studentAhmedId,
        type: 'poll',
        targetAudience: 'parent',
        title: 'استبيان جديد لأولياء الأمور',
        message: 'ما هو الموعد الأنسب برأيكم لإقامة الرحلة العلمية المدرسية هذا الشهر؟',
        relatedId: 'poll_1',
        isRead: true,
        parentIsRead: false,
        createdAt: iso(-1500),
      },
    ],
    tuitionAccounts: [
      { id: 'tua_ahmed', schoolId: schoolAlnoorId, studentId: studentAhmedId, totalFee: 12000, discountAmount: 0, dueDate: sevenDaysLaterStr, notes: 'خطة تقسيط على 3 دفعات', updatedAt: iso(-3000) },
      { id: 'tua_lina', schoolId: schoolAlnoorId, studentId: studentLinaId, totalFee: 12000, discountAmount: 1500, discountReason: 'منحة تفوق دراسي', dueDate: sevenDaysLaterStr, notes: 'سداد كامل مع خصم التفوق', updatedAt: iso(-3000) },
      { id: 'tua_omar', schoolId: schoolAlnoorId, studentId: studentOmarId, totalFee: 12000, discountAmount: 0, dueDate: twoDaysAgoStr, notes: 'متأخر القسط الثاني', updatedAt: iso(-3000) },
      { id: 'tua_mariam', schoolId: schoolAlnoorId, studentId: studentMariamId, totalFee: 13500, discountAmount: 500, discountReason: 'خصم الأخوة', dueDate: sevenDaysLaterStr, notes: 'رسوم الصف السادس', updatedAt: iso(-3000) },
      { id: 'tua_yousef', schoolId: schoolAlnoorId, studentId: studentYousefId, totalFee: 13500, discountAmount: 0, dueDate: fourDaysLaterStr, updatedAt: iso(-3000) },
    ],
    tuitionPayments: [
      { id: 'pay_1', receiptNumber: 1001, schoolId: schoolAlnoorId, studentId: studentAhmedId, amount: 5000, remainingAfter: 7000, date: twoDaysAgoStr, method: 'transfer', notes: 'القسط الأول', recordedById: alnoorAdminId, recordedByName: 'أ. خالد العتيبي', createdAt: iso(-2800) },
      { id: 'pay_2', receiptNumber: 1002, schoolId: schoolAlnoorId, studentId: studentAhmedId, amount: 3000, remainingAfter: 4000, date: yesterdayStr, method: 'cash', notes: 'دفعة ثانية', recordedById: alnoorAdminId, recordedByName: 'أ. خالد العتيبي', createdAt: iso(-1200) },
      { id: 'pay_3', receiptNumber: 1003, schoolId: schoolAlnoorId, studentId: studentLinaId, amount: 10500, remainingAfter: 0, date: twoDaysAgoStr, method: 'card', notes: 'سداد سنوي كامل بعد الخصم', recordedById: alnoorAdminId, recordedByName: 'أ. خالد العتيبي', createdAt: iso(-2700) },
      { id: 'pay_4', receiptNumber: 1004, schoolId: schoolAlnoorId, studentId: studentOmarId, amount: 4000, remainingAfter: 8000, date: twoDaysAgoStr, method: 'cash', notes: 'دفعة التسجيل', recordedById: alnoorAdminId, recordedByName: 'أ. خالد العتيبي', createdAt: iso(-2600) },
      { id: 'pay_5', receiptNumber: 1005, schoolId: schoolAlnoorId, studentId: studentMariamId, amount: 9000, remainingAfter: 4500, date: yesterdayStr, method: 'transfer', notes: 'تحويل بنكي', recordedById: alnoorAdminId, recordedByName: 'أ. خالد العتيبي', createdAt: iso(-1100) },
    ],
    tuitionDiscounts: [
      {
        id: 'dsc_lina_1',
        schoolId: schoolAlnoorId,
        studentId: studentLinaId,
        amount: 1500,
        reason: 'منحة تفوق دراسي',
        remainingAfter: 10500,
        recordedById: alnoorAdminId,
        recordedByName: 'أ. خالد العتيبي',
        createdAt: iso(-2900),
      },
      {
        id: 'dsc_mariam_1',
        schoolId: schoolAlnoorId,
        studentId: studentMariamId,
        amount: 500,
        reason: 'خصم الأخوة',
        remainingAfter: 4000,
        recordedById: alnoorAdminId,
        recordedByName: 'أ. خالد العتيبي',
        createdAt: iso(-1050),
      },
    ],
    schoolReceiptSeq: {
      [schoolAlnoorId]: 1006,
      [schoolFutureId]: 1001,
    },
    sessions: [],
    loginAttempts: [],
    phase2: {
      messages: [],
      polls: [],
      behaviorSkills: [],
      libraryFiles: [],
      tuitionFees: [],
      pushSubscriptions: [],
    },
  };

  return db;
}

const DEMO_CODES_BY_USER_ID: Record<string, { code: string; parentCode?: string }> = {
  usr_alnoor_admin: { code: 'Alnoor@2026' },
  usr_future_admin: { code: 'Future@2026' },
  usr_teacher_sara: { code: 'Teacher@2026' },
  usr_stu_ahmed: { code: 'K7M9P2X4', parentCode: 'P7N4X9Q2' },
  usr_stu_lina: { code: 'R4T8N3W6', parentCode: 'M3W8K5Z7' },
  usr_stu_omar: { code: 'H5V2Q9J7', parentCode: 'T9R2V6J4' },
  usr_stu_mariam: { code: 'B6Z4L8C3', parentCode: 'C4H7L2B8' },
  usr_stu_yousef: { code: 'D9F3Y7M5', parentCode: 'Y6D5F9N3' },
  usr_stu_ziad_future: { code: 'X8P4K2N9', parentCode: 'Q2M8P4W7' },
};

function sanitizeSafeRecordId(id: string, fallbackPrefix: string): string {
  const cleaned = String(id || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : newId(fallbackPrefix);
}

function sanitizePostForSnapshot(post: Post): Post {
  return {
    ...post,
    id: sanitizeSafeRecordId(post.id, 'post'),
    images: (post.images || []).filter(
      (img) => typeof img === 'string' && (!img.startsWith('data:') || img.length <= 150_000),
    ),
  };
}

class StoreManager {
  private db: MadrasatiDB | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  public getDB(): MadrasatiDB {
    if (this.db) return this.db;
    ensureDataDirs();
    if (!fs.existsSync(DB_PATH)) {
      this.db = createInitialDemoDB();
      this.writeSync(this.db);
      return this.db;
    }
    try {
      ensureDemoUploadFiles();
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as MadrasatiDB;
      let migrated = false;

      if (!parsed.vaultKey || parsed.vaultKey.length !== 64) {
        parsed.vaultKey = generateVaultKey();
        migrated = true;
      }
      if (typeof parsed.revision !== 'number') {
        parsed.revision = 0;
        migrated = true;
      }
      if (typeof parsed.hasUserChanges !== 'boolean') {
        parsed.hasUserChanges = parsed.users.length > 11 || parsed.schools.length > 2;
        migrated = true;
      }

      if (!Array.isArray(parsed.behaviorNotes)) parsed.behaviorNotes = [];
      if (!Array.isArray(parsed.directMessages)) parsed.directMessages = [];
      if (!Array.isArray(parsed.tuitionAccounts)) parsed.tuitionAccounts = [];
      if (!Array.isArray(parsed.tuitionPayments)) parsed.tuitionPayments = [];
      if (!Array.isArray(parsed.tuitionDiscounts)) {
        parsed.tuitionDiscounts = [];
        migrated = true;
      }
      if ('walletTransactions' in (parsed as unknown as Record<string, unknown>)) {
        delete (parsed as unknown as Record<string, unknown>).walletTransactions;
        migrated = true;
      }
      if (!parsed.schoolReceiptSeq || typeof parsed.schoolReceiptSeq !== 'object') {
        parsed.schoolReceiptSeq = {};
        migrated = true;
      }
      for (const acc of parsed.tuitionAccounts) {
        if ('walletBalance' in (acc as unknown as Record<string, unknown>)) {
          delete (acc as unknown as Record<string, unknown>).walletBalance;
          migrated = true;
        }
        const existingDiscounts = parsed.tuitionDiscounts.filter(
          (d) => d.schoolId === acc.schoolId && d.studentId === acc.studentId,
        );
        if (
          existingDiscounts.length === 0 &&
          typeof acc.discountAmount === 'number' &&
          acc.discountAmount > 0
        ) {
          parsed.tuitionDiscounts.push({
            id: newId('dsc'),
            schoolId: acc.schoolId,
            studentId: acc.studentId,
            amount: Math.floor(acc.discountAmount),
            reason: acc.discountReason || 'خصم مسجل',
            remainingAfter: 0,
            recordedById: 'system',
            recordedByName: 'إدارة المدرسة',
            createdAt: acc.updatedAt || new Date().toISOString(),
          });
          migrated = true;
        }
      }
      // Ensure chronological remainingAfter is populated on all payments & discounts
      for (const acc of parsed.tuitionAccounts) {
        const stuPays = parsed.tuitionPayments.filter(
          (p) => p.schoolId === acc.schoolId && p.studentId === acc.studentId,
        );
        const stuDiscs = parsed.tuitionDiscounts.filter(
          (d) => d.schoolId === acc.schoolId && d.studentId === acc.studentId,
        );
        const needsRemaining =
          stuPays.some((p) => typeof p.remainingAfter !== 'number') ||
          stuDiscs.some((d) => typeof d.remainingAfter !== 'number' || d.remainingAfter === 0);
        if (needsRemaining) {
          const timeline = [
            ...stuPays.map((p) => ({ kind: 'p' as const, item: p, ts: p.createdAt || p.date })),
            ...stuDiscs.map((d) => ({ kind: 'd' as const, item: d, ts: d.createdAt })),
          ].sort((a, b) => a.ts.localeCompare(b.ts));
          let rem = Math.max(0, Math.floor(acc.totalFee || 0));
          for (const entry of timeline) {
            rem = Math.max(0, rem - Math.max(0, Math.floor(entry.item.amount || 0)));
            entry.item.remainingAfter = rem;
          }
          migrated = true;
        }
      }
      // Backfill sequential receiptNumber on legacy payments chronologically per school
      const paymentsChrono = [...parsed.tuitionPayments].sort((a, b) =>
        (a.createdAt || a.date).localeCompare(b.createdAt || b.date),
      );
      for (const p of paymentsChrono) {
        const sid = p.schoolId;
        if (typeof parsed.schoolReceiptSeq[sid] !== 'number' || parsed.schoolReceiptSeq[sid] < 1001) {
          parsed.schoolReceiptSeq[sid] = 1001;
        }
        if (typeof p.receiptNumber !== 'number' || p.receiptNumber <= 0) {
          p.receiptNumber = parsed.schoolReceiptSeq[sid];
          parsed.schoolReceiptSeq[sid] += 1;
          migrated = true;
        } else if (p.receiptNumber >= parsed.schoolReceiptSeq[sid]) {
          parsed.schoolReceiptSeq[sid] = p.receiptNumber + 1;
          migrated = true;
        }
      }
      if (!Array.isArray(parsed.homeworkSubmissions)) parsed.homeworkSubmissions = [];
      if (!Array.isArray(parsed.homeworkChecks)) {
        parsed.homeworkChecks = [];
        migrated = true;
      }
      if (!Array.isArray(parsed.readReceipts)) parsed.readReceipts = [];
      if (!Array.isArray(parsed.exams)) parsed.exams = [];
      if (!Array.isArray(parsed.calendarEvents)) parsed.calendarEvents = [];
      if (!Array.isArray(parsed.polls)) parsed.polls = [];
      if (!Array.isArray(parsed.libraryFiles)) parsed.libraryFiles = [];
      const filteredUsers = parsed.users.filter((u) => (u.role as string) !== 'accountant');
      if (filteredUsers.length !== parsed.users.length) {
        parsed.users = filteredUsers;
        migrated = true;
      }
      const defaultSecColors = ['teal', 'amber', 'indigo', 'rose', 'blue', 'emerald', 'violet', 'orange'] as const;
      parsed.sections.forEach((sec, idx) => {
        if (!sec.color) {
          sec.color = defaultSecColors[idx % defaultSecColors.length];
          migrated = true;
        }
      });
      for (const u of parsed.users) {
        if ('qrToken' in u && u.qrToken !== undefined) {
          delete u.qrToken;
          migrated = true;
        }
        if (u.id === 'usr_teacher_sara' && (!Array.isArray(u.teacherSubjects) || u.teacherSubjects.length === 0)) {
          u.teacherSubjects = ['الرياضيات'];
          migrated = true;
        }
        const demoEntry = DEMO_CODES_BY_USER_ID[u.id];
        if (demoEntry) {
          if (!u.issuedCodeEnc && demoEntry.code) {
            u.issuedCodeEnc = encryptVaultText(demoEntry.code, parsed.vaultKey);
            migrated = true;
          }
          if (!u.issuedParentCodeEnc && demoEntry.parentCode) {
            u.issuedParentCodeEnc = encryptVaultText(demoEntry.parentCode, parsed.vaultKey);
            migrated = true;
          }
        }
      }
      // Deduplicate attendance per (studentId, date) keeping latest updatedAt & enforce manual method
      const attMap = new Map<string, AttendanceRecord>();
      for (const rec of parsed.attendance) {
        const cleanRec: AttendanceRecord = { ...rec, method: 'manual' };
        if (rec.method !== 'manual') migrated = true;
        const key = `${cleanRec.studentId}__${cleanRec.date}`;
        const prev = attMap.get(key);
        if (!prev || (cleanRec.updatedAt || cleanRec.createdAt) >= (prev.updatedAt || prev.createdAt)) {
          if (prev) migrated = true;
          attMap.set(key, cleanRec);
        } else {
          migrated = true;
        }
      }
      parsed.attendance = Array.from(attMap.values());
      // Backfill locked class-level tuition for legacy classes that already had positive fees on accounts
      for (const cls of parsed.classes) {
        if (typeof cls.annualFee !== 'number' || !cls.feeLockedAt) {
          const classStudentIds = new Set(
            parsed.users
              .filter((u) => u.schoolId === cls.schoolId && u.role === 'student' && u.classId === cls.id)
              .map((u) => u.id),
          );
          const classFees = parsed.tuitionAccounts
            .filter((acc) => acc.schoolId === cls.schoolId && classStudentIds.has(acc.studentId) && acc.totalFee > 0)
            .map((acc) => acc.totalFee);
          if (classFees.length > 0) {
            const feeValue = Math.max(...classFees);
            cls.annualFee = feeValue;
            cls.feeLockedAt = cls.createdAt || new Date().toISOString();
            migrated = true;
          }
        }
      }
      this.db = parsed;
      if (migrated) {
        this.writeSync(this.db);
      }
      return this.db;
    } catch (err) {
      const backupPath = `${DB_PATH}.corrupt-${Date.now()}`;
      try {
        if (fs.existsSync(DB_PATH)) {
          fs.copyFileSync(DB_PATH, backupPath);
        }
      } catch {
        // Ignore backup copy failure
      }
      throw new Error(
        `تعذر قراءة قاعدة البيانات دون إتلافها (${err instanceof Error ? err.message : 'خطأ غير معروف'}).`,
      );
    }
  }

  private writeSync(db: MadrasatiDB): void {
    ensureDataDirs();
    const tmpPath = `${DB_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  }

  public async mutate<T>(
    fn: (db: MadrasatiDB) => T | Promise<T>,
    options?: { markUserData?: boolean },
  ): Promise<T> {
    const run = async (): Promise<T> => {
      const db = this.getDB();
      const result = await fn(db);
      if (options?.markUserData !== false) {
        db.revision = (db.revision || 0) + 1;
        db.hasUserChanges = true;
      }
      this.writeSync(db);
      return result;
    };
    const next = this.writeQueue.then(run, run);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public exportVaultSnapshot(scopeSchoolId: string | null): VaultSnapshot {
    const db = this.getDB();
    const inScope = <T extends { schoolId?: string | null }>(items: T[]) =>
      scopeSchoolId === null
        ? items.map((item) => ({ ...item }))
        : items.filter((item) => item.schoolId === scopeSchoolId).map((item) => ({ ...item }));

    return {
      version: 1,
      scopeSchoolId,
      vaultKey: db.vaultKey,
      revision: db.revision || 0,
      exportedAt: new Date().toISOString(),
      schools:
        scopeSchoolId === null
          ? db.schools.map((s) => ({ ...s }))
          : db.schools.filter((s) => s.id === scopeSchoolId).map((s) => ({ ...s })),
      users: inScope(db.users),
      classes: inScope(db.classes),
      sections: inScope(db.sections),
      posts: inScope(db.posts).map(sanitizePostForSnapshot),
      savedPosts: inScope(db.savedPosts),
      homeworkSubmissions: inScope(db.homeworkSubmissions).map((s) => ({
        ...s,
        fileUrl:
          typeof s.fileUrl === 'string' && s.fileUrl.startsWith('data:') && s.fileUrl.length > 150_000
            ? ''
            : s.fileUrl,
      })),
      homeworkChecks: inScope(db.homeworkChecks || []),
      readReceipts: inScope(db.readReceipts),
      exams: inScope(db.exams),
      calendarEvents: inScope(db.calendarEvents),
      polls: inScope(db.polls),
      libraryFiles: inScope(db.libraryFiles).map((f) => ({
        ...f,
        fileUrl:
          typeof f.fileUrl === 'string' && f.fileUrl.startsWith('data:') && f.fileUrl.length > 150_000
            ? ''
            : f.fileUrl,
      })),
      grades: inScope(db.grades),
      gradeAuditLogs: inScope(db.gradeAuditLogs),
      attendance: inScope(db.attendance),
      behaviorNotes: inScope(db.behaviorNotes),
      directMessages: inScope(db.directMessages),
      schedules: inScope(db.schedules),
      notifications: inScope(db.notifications),
      tuitionAccounts: inScope(db.tuitionAccounts),
      tuitionPayments: inScope(db.tuitionPayments),
      tuitionDiscounts: inScope(db.tuitionDiscounts),
      schoolReceiptSeq:
        scopeSchoolId === null
          ? { ...(db.schoolReceiptSeq || {}) }
          : { [scopeSchoolId]: db.schoolReceiptSeq?.[scopeSchoolId] || 1001 },
    };
  }

  public async restoreVaultSnapshot(
    snapshot: VaultSnapshot,
    scopeSchoolId: string | null,
    options?: { bumpRevision?: boolean },
  ): Promise<{ restoredRecords: number; revision: number }> {
    return this.mutate(
      (db) => {
        const snapKey =
          typeof snapshot.vaultKey === 'string' && snapshot.vaultKey.length === 64
            ? snapshot.vaultKey
            : db.vaultKey;

        if (scopeSchoolId === null) {
          if (snapKey && snapKey.length === 64) {
            db.vaultKey = snapKey;
          }
          if (Array.isArray(snapshot.schools) && snapshot.schools.length > 0) {
            db.schools = snapshot.schools;
          }
          if (Array.isArray(snapshot.users) && snapshot.users.length > 0) {
            const hasPlatformAdmin = snapshot.users.some((u) => u.role === 'platform_admin');
            const existingPlatformAdmins = db.users.filter((u) => u.role === 'platform_admin');
            db.users = hasPlatformAdmin
              ? snapshot.users
              : [...existingPlatformAdmins, ...snapshot.users];
          }
          db.classes = Array.isArray(snapshot.classes) ? snapshot.classes : [];
          db.sections = Array.isArray(snapshot.sections) ? snapshot.sections : [];
          db.posts = Array.isArray(snapshot.posts) ? snapshot.posts : [];
          db.savedPosts = Array.isArray(snapshot.savedPosts) ? snapshot.savedPosts : [];
          db.homeworkSubmissions = Array.isArray(snapshot.homeworkSubmissions)
            ? snapshot.homeworkSubmissions
            : [];
          db.homeworkChecks = Array.isArray(snapshot.homeworkChecks) ? snapshot.homeworkChecks : [];
          db.readReceipts = Array.isArray(snapshot.readReceipts) ? snapshot.readReceipts : [];
          db.exams = Array.isArray(snapshot.exams) ? snapshot.exams : [];
          db.calendarEvents = Array.isArray(snapshot.calendarEvents) ? snapshot.calendarEvents : [];
          db.polls = Array.isArray(snapshot.polls) ? snapshot.polls : [];
          db.libraryFiles = Array.isArray(snapshot.libraryFiles) ? snapshot.libraryFiles : [];
          db.grades = Array.isArray(snapshot.grades) ? snapshot.grades : [];
          db.gradeAuditLogs = Array.isArray(snapshot.gradeAuditLogs) ? snapshot.gradeAuditLogs : [];
          db.attendance = Array.isArray(snapshot.attendance) ? snapshot.attendance : [];
          db.behaviorNotes = Array.isArray(snapshot.behaviorNotes) ? snapshot.behaviorNotes : [];
          db.directMessages = Array.isArray(snapshot.directMessages) ? snapshot.directMessages : [];
          db.schedules = Array.isArray(snapshot.schedules) ? snapshot.schedules : [];
          db.notifications = Array.isArray(snapshot.notifications) ? snapshot.notifications : [];
          db.tuitionAccounts = Array.isArray(snapshot.tuitionAccounts) ? snapshot.tuitionAccounts : [];
          db.tuitionPayments = Array.isArray(snapshot.tuitionPayments) ? snapshot.tuitionPayments : [];
          db.tuitionDiscounts = Array.isArray(snapshot.tuitionDiscounts)
            ? snapshot.tuitionDiscounts
            : [];
          if (snapshot.schoolReceiptSeq && typeof snapshot.schoolReceiptSeq === 'object') {
            db.schoolReceiptSeq = { ...snapshot.schoolReceiptSeq };
          }
        } else {
          // Tenant-scoped restore ONLY for scopeSchoolId
          const replaceForSchool = <T extends { schoolId?: string | null }>(
            existing: T[],
            incoming: T[] | undefined,
          ): T[] => {
            const others = existing.filter((x) => x.schoolId !== scopeSchoolId);
            const scopedIncoming = (Array.isArray(incoming) ? incoming : [])
              .filter((x) => x.schoolId === scopeSchoolId)
              .map((x) => ({ ...x }));
            return [...others, ...scopedIncoming];
          };

          const incomingSchool = (snapshot.schools || []).find((s) => s.id === scopeSchoolId);
          if (incomingSchool) {
            const existsInDb = db.schools.some((s) => s.id === scopeSchoolId);
            db.schools = existsInDb
              ? db.schools.map((s) => (s.id === scopeSchoolId ? incomingSchool : s))
              : [...db.schools, incomingSchool];
          }

          const incomingUsers = (Array.isArray(snapshot.users) ? snapshot.users : [])
            .filter((u) => u.schoolId === scopeSchoolId)
            .map((u) => {
              const copy = { ...u };
              if (snapKey !== db.vaultKey) {
                if (copy.issuedCodeEnc) {
                  const plain = decryptVaultText(copy.issuedCodeEnc, snapKey);
                  if (plain) copy.issuedCodeEnc = encryptVaultText(plain, db.vaultKey);
                }
                if (copy.issuedParentCodeEnc) {
                  const plainParent = decryptVaultText(copy.issuedParentCodeEnc, snapKey);
                  if (plainParent) {
                    copy.issuedParentCodeEnc = encryptVaultText(plainParent, db.vaultKey);
                  }
                }
              }
              return copy;
            });

          if (incomingUsers.length > 0) {
            const hasSchoolAdmin = incomingUsers.some((u) => u.role === 'school_admin');
            const currentSchoolAdmins = db.users.filter(
              (u) => u.schoolId === scopeSchoolId && u.role === 'school_admin',
            );
            const otherSchoolUsers = db.users.filter((u) => u.schoolId !== scopeSchoolId);
            db.users = [
              ...otherSchoolUsers,
              ...(hasSchoolAdmin ? [] : currentSchoolAdmins),
              ...incomingUsers,
            ];
          }

          db.classes = replaceForSchool(db.classes, snapshot.classes);
          db.sections = replaceForSchool(db.sections, snapshot.sections);
          db.posts = replaceForSchool(db.posts, snapshot.posts);
          db.savedPosts = replaceForSchool(db.savedPosts, snapshot.savedPosts);
          db.homeworkSubmissions = replaceForSchool(
            db.homeworkSubmissions,
            snapshot.homeworkSubmissions,
          );
          db.homeworkChecks = replaceForSchool(
            db.homeworkChecks || [],
            snapshot.homeworkChecks,
          );
          db.readReceipts = replaceForSchool(db.readReceipts, snapshot.readReceipts);
          db.exams = replaceForSchool(db.exams, snapshot.exams);
          db.calendarEvents = replaceForSchool(db.calendarEvents, snapshot.calendarEvents);
          db.polls = replaceForSchool(db.polls, snapshot.polls);
          db.libraryFiles = replaceForSchool(db.libraryFiles, snapshot.libraryFiles);
          db.grades = replaceForSchool(db.grades, snapshot.grades);
          db.gradeAuditLogs = replaceForSchool(db.gradeAuditLogs, snapshot.gradeAuditLogs);
          db.attendance = replaceForSchool(db.attendance, snapshot.attendance);
          db.behaviorNotes = replaceForSchool(db.behaviorNotes, snapshot.behaviorNotes);
          db.directMessages = replaceForSchool(db.directMessages, snapshot.directMessages);
          db.schedules = replaceForSchool(db.schedules, snapshot.schedules);
          db.notifications = replaceForSchool(db.notifications, snapshot.notifications);
          db.tuitionAccounts = replaceForSchool(db.tuitionAccounts, snapshot.tuitionAccounts);
          db.tuitionPayments = replaceForSchool(db.tuitionPayments, snapshot.tuitionPayments);
          db.tuitionDiscounts = replaceForSchool(
            db.tuitionDiscounts,
            snapshot.tuitionDiscounts,
          );
          if (snapshot.schoolReceiptSeq?.[scopeSchoolId]) {
            db.schoolReceiptSeq[scopeSchoolId] = snapshot.schoolReceiptSeq[scopeSchoolId];
          }
        }

        const targetRevision =
          typeof snapshot.revision === 'number' && snapshot.revision >= 0
            ? snapshot.revision
            : db.revision || 0;
        db.revision = options?.bumpRevision
          ? Math.max(db.revision || 0, targetRevision) + 1
          : Math.max(db.revision || 0, targetRevision);
        db.hasUserChanges = true;

        const restoredRecords =
          db.schools.length +
          db.users.length +
          db.classes.length +
          db.sections.length +
          db.posts.length +
          db.grades.length +
          db.attendance.length +
          db.exams.length +
          db.tuitionAccounts.length +
          db.tuitionPayments.length;

        return { restoredRecords, revision: db.revision };
      },
      { markUserData: false },
    );
  }
}

export const store = new StoreManager();
