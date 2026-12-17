export type UserRole =
  | 'platform_admin'
  | 'school_admin'
  | 'teacher'
  | 'student'
  | 'parent';

export type SchoolStatus = 'active' | 'suspended';
export type PostType = 'announcement' | 'homework';
export type TargetScope = 'school' | 'class' | 'section';
export type AttendanceStatus = 'present' | 'absent' | 'late';
export type NotificationType =
  | 'post'
  | 'homework'
  | 'grade'
  | 'attendance'
  | 'message'
  | 'behavior'
  | 'exam'
  | 'poll';
export type MessageRecipientType = 'student' | 'parent';
export type ClassColorKey =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'rose'
  | 'teal'
  | 'indigo'
  | 'orange';

export interface School {
  id: string;
  name: string;
  city: string;
  status: SchoolStatus;
  logoUrl?: string;
  createdAt: string;
  stats?: {
    classesCount: number;
    teachersCount: number;
    studentsCount: number;
    postsCount: number;
  };
}

export interface SafeUser {
  id: string;
  schoolId: string | null;
  schoolName?: string;
  role: UserRole;
  name: string;
  username: string;
  parentUsername?: string;
  studentNumber?: string;
  studentPhone?: string;
  parentPhone?: string;
  linkedStudentId?: string;
  classId?: string;
  className?: string;
  classColor?: ClassColorKey;
  sectionId?: string;
  sectionName?: string;
  sectionColor?: ClassColorKey;
  teacherClassIds?: string[];
  teacherSectionIds?: string[];
  teacherSubjects?: string[];
  teacherSubject?: string;
  isActive: boolean;
  createdAt: string;
}

export interface TeacherStudentMinimal {
  id: string;
  name: string;
  studentNumber?: string;
  classId?: string;
  className?: string;
  classColor?: ClassColorKey;
  sectionId?: string;
  sectionName?: string;
  sectionColor?: ClassColorKey;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  order: number;
  color?: ClassColorKey;
  annualFee?: number;
  feeLockedAt?: string;
  feeDueDate?: string;
  feeNotes?: string;
  createdAt: string;
}

export interface Section {
  id: string;
  schoolId: string;
  classId: string;
  name: string;
  color?: ClassColorKey;
  createdAt: string;
}

export type HomeworkSubmissionStatus = 'unsubmitted' | 'submitted' | 'graded';

export interface HomeworkSubmission {
  id: string;
  schoolId: string;
  postId: string;
  studentId: string;
  studentName: string;
  studentNumber?: string;
  classId?: string;
  sectionId?: string;
  fileUrl: string;
  fileName: string;
  mimeType: string;
  note?: string;
  status: 'submitted' | 'graded';
  grade?: number;
  maxScore?: number;
  teacherNote?: string;
  submittedAt: string;
  gradedAt?: string;
  gradedBy?: string;
}

export type HomeworkCheckStatus = 'done' | 'missed';

export interface HomeworkCheckRecord {
  id: string;
  schoolId: string;
  postId: string;
  studentId: string;
  status: HomeworkCheckStatus;
  checkedById: string;
  checkedByName: string;
  updatedAt: string;
  createdAt: string;
}

export interface HomeworkParentRecordItem {
  postId: string;
  title: string;
  subject?: string;
  dueDate?: string;
  createdAt: string;
  status: HomeworkCheckStatus | 'pending';
  checkedAt?: string;
  checkedByName?: string;
}

export interface Post {
  id: string;
  schoolId: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  type: PostType;
  title: string;
  body: string;
  subject?: string;
  dueDate?: string;
  targetScope: TargetScope;
  targetClassId?: string;
  targetClassName?: string;
  targetSectionId?: string;
  targetSectionName?: string;
  images: string[];
  isSaved?: boolean;
  mySubmission?: HomeworkSubmission | null;
  submissionsCount?: number;
  createdAt: string;
}

export interface Grade {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  classId?: string;
  sectionId?: string;
  teacherId: string;
  teacherName?: string;
  subject: string;
  examType: string;
  score: number;
  maxScore: number;
  date: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GradeAuditLog {
  id: string;
  schoolId: string;
  gradeId: string;
  studentId: string;
  studentName: string;
  subject: string;
  action: 'create' | 'update' | 'delete';
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  previousValue?: string;
  newValue?: string;
  timestamp: string;
}

export interface AttendanceRecord {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  classId: string;
  sectionId: string;
  teacherId: string;
  teacherName?: string;
  date: string;
  status: AttendanceStatus;
  notes?: string;
  method?: 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface BehaviorNote {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  authorId: string;
  authorName: string;
  tag: string;
  note: string;
  date: string;
  createdAt: string;
}

export interface DirectMessage {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  recipientType: MessageRecipientType;
  senderId: string;
  senderName: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface ReadReceipt {
  id: string;
  schoolId: string;
  itemType: 'post' | 'message';
  itemId: string;
  studentId: string;
  readerRole: 'student' | 'parent';
  readAt: string;
}

export interface ReadReceiptSummary {
  itemType: 'post' | 'message';
  itemId: string;
  readList: Array<{
    studentId: string;
    studentName: string;
    className?: string;
    readerRole: 'student' | 'parent';
    readAt: string;
  }>;
  unreadList: Array<{
    studentId: string;
    studentName: string;
    className?: string;
    readerRole: 'student' | 'parent';
  }>;
}

export interface ScheduleSlot {
  id: string;
  schoolId: string;
  classId: string;
  sectionId?: string;
  dayOfWeek: number;
  periodIndex: number;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
}

export interface ExamItem {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  title: string;
  date: string;
  time: string;
  notes?: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export type CalendarEventCategory = 'holiday' | 'event' | 'activity' | 'exam';

export interface SchoolCalendarEvent {
  id: string;
  schoolId: string;
  title: string;
  date: string;
  category: CalendarEventCategory;
  description?: string;
  createdById: string;
  createdByName?: string;
  isAutoExam?: boolean;
  createdAt: string;
}

export interface PollOption {
  id: string;
  label: string;
  votes: number;
}

export interface SchoolPoll {
  id: string;
  schoolId: string;
  authorId: string;
  authorName: string;
  question: string;
  options: PollOption[];
  votesByStudent: Record<string, string>;
  myVoteOptionId?: string | null;
  totalVotes?: number;
  closesAt?: string;
  createdAt: string;
}

export interface LibraryFileItem {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  title: string;
  description?: string;
  fileUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  schoolId: string;
  userId: string;
  type: NotificationType;
  targetAudience?: 'student' | 'parent' | 'both';
  title: string;
  message: string;
  relatedId: string;
  isRead: boolean;
  parentIsRead?: boolean;
  createdAt: string;
}

export interface GeneratedStudentCredential {
  id: string;
  name: string;
  studentNumber: string;
  username: string;
  code: string;
  parentUsername: string;
  parentCode: string;
  password?: string;
  studentPhone?: string;
  parentPhone?: string;
  className: string;
  sectionName: string;
}

export interface GeneratedStaffCredential {
  id: string;
  role: 'teacher';
  name: string;
  username: string;
  code: string;
}

export interface TuitionAccount {
  id: string;
  schoolId: string;
  studentId: string;
  totalFee: number;
  discountAmount?: number;
  discountReason?: string;
  dueDate?: string;
  notes?: string;
  updatedAt: string;
}

export interface TuitionPayment {
  id: string;
  receiptNumber?: number;
  schoolId: string;
  studentId: string;
  amount: number;
  remainingAfter?: number;
  date: string;
  method: 'cash' | 'transfer' | 'card';
  notes?: string;
  recordedById: string;
  recordedByName: string;
  createdAt: string;
}

export interface TuitionDiscount {
  id: string;
  schoolId: string;
  studentId: string;
  amount: number;
  reason?: string;
  remainingAfter: number;
  recordedById: string;
  recordedByName: string;
  createdAt: string;
}

export interface TuitionStudentSummary {
  student: SafeUser;
  classColor?: ClassColorKey;
  sectionColor?: ClassColorKey;
  totalFee: number;
  discountAmount: number;
  discountReason?: string;
  netFee: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate?: string;
  isOverdue: boolean;
  notes?: string;
  payments: TuitionPayment[];
  discounts: TuitionDiscount[];
}

export type AccountantStudentSummary = TuitionStudentSummary;

export interface StudentFilePayload {
  student: SafeUser;
  grades: Grade[];
  attendance: AttendanceRecord[];
  absenceCount: number;
  absenceDates: string[];
  absenceYear?: string;
  behaviorNotes: BehaviorNote[];
  messages: DirectMessage[];
  schedules: ScheduleSlot[];
  exams?: ExamItem[];
  homeworkRecords?: HomeworkParentRecordItem[];
  tuitionSummary?: {
    totalFee: number;
    paidAmount: number;
    discountAmount: number;
    netFee: number;
    remainingAmount: number;
    dueDate?: string;
    isOverdue: boolean;
    payments: TuitionPayment[];
    discounts: TuitionDiscount[];
  };
}

