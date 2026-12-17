/**
 * Phase 2 Extension Contracts (Scaffolded for future rollout — inactive in Phase 1).
 * Designed to plug cleanly into Madrasati's multi-tenant schoolId/userId model.
 */

export type Phase2ModuleKey =
  | 'teacher_parent_messaging'
  | 'school_polls'
  | 'report_card_pdf'
  | 'behavior_skills'
  | 'file_library'
  | 'tuition_fees'
  | 'push_notifications';

export interface Phase2ModuleDescriptor {
  key: Phase2ModuleKey;
  titleAr: string;
  enabled: boolean;
  plannedEndpoints: string[];
}

export interface TeacherParentMessage {
  id: string;
  schoolId: string;
  threadId: string;
  studentId: string;
  senderId: string;
  recipientId: string;
  body: string;
  readAt?: string;
  createdAt: string;
}

export interface SchoolPoll {
  id: string;
  schoolId: string;
  authorId: string;
  question: string;
  options: Array<{ id: string; label: string; votes: number }>;
  targetScope: 'school' | 'class' | 'section';
  targetClassId?: string;
  targetSectionId?: string;
  closesAt: string;
  createdAt: string;
}

export interface ReportCardExportJob {
  id: string;
  schoolId: string;
  studentId: string;
  termName: string;
  generatedBy: string;
  status: 'pending' | 'ready';
  createdAt: string;
}

export interface BehaviorSkillEntry {
  id: string;
  schoolId: string;
  studentId: string;
  teacherId: string;
  category: 'discipline' | 'teamwork' | 'participation' | 'creativity';
  points: number;
  note: string;
  date: string;
  createdAt: string;
}

export interface LibraryFileItem {
  id: string;
  schoolId: string;
  classId?: string;
  subject: string;
  title: string;
  fileUrl: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface TuitionFeeRecord {
  id: string;
  schoolId: string;
  studentId: string;
  title: string;
  amount: number;
  currency: string;
  dueDate: string;
  status: 'unpaid' | 'partial' | 'paid';
  paidAt?: string;
}

export interface PushSubscriptionRecord {
  id: string;
  schoolId: string;
  userId: string;
  endpoint: string;
  platform: 'web' | 'ios' | 'android';
  createdAt: string;
}
