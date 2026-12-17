import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Banknote,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  KeyRound,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatBaghdadDate, formatBaghdadDateTime, getBaghdadTodayYmd } from '../lib/baghdadDate.ts';
import { getClassColorTheme } from '../lib/classColors.ts';
import { OriginExpandPanel } from '../lib/originTransition.tsx';
import { formatThousands, numberToArabicIraqiDinar } from '../lib/tafqeet.ts';
import type {
  AttendanceStatus,
  GeneratedStudentCredential,
  Grade,
  MessageRecipientType,
  SafeUser,
  SchoolClass,
  Section,
  StudentFilePayload,
} from '../types/madrasati.ts';
import { ReadReceiptsSheet } from './AcademicExtrasViews.tsx';
import { GradesProgressChart } from './GradesProgressChart.tsx';
import {
  AnimatedProgressBar,
  BottomSheet,
  ConfirmModal,
  CountUpNumber,
  ReportCardPdfModal,
  SkeletonFeed,
  buildSmsUrl,
  buildWhatsAppUrl,
  formatArabicDate,
  formatArabicDateTime,
} from './UiPrimitives.tsx';

const BEHAVIOR_QUICK_TAGS = [
  'سلوك متميز',
  'مشاغب',
  'مشارك',
  'متعاون',
  'عدم إحضار الأدوات',
  'ملاحظة عامة',
];

export function AdminStudentFilePanel({
  studentId,
  backLabel = 'العودة لقائمة الطلاب',
  scrollRestoreKey = 'admin_students_list',
  closing = false,
  onBack,
  classes,
  sections,
  savedCredentials = [],
  onReload,
  onNotify,
  onOpenAccounting,
}: {
  studentId: string;
  backLabel?: string;
  scrollRestoreKey?: string;
  closing?: boolean;
  onBack: () => void;
  classes: SchoolClass[];
  sections: Section[];
  savedCredentials?: GeneratedStudentCredential[];
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenAccounting?: () => void;
}) {
  const [activeFile, setActiveFile] = useState<StudentFilePayload | null>(null);
  const [loadingFile, setLoadingFile] = useState(true);
  const [latestFileCreds, setLatestFileCreds] = useState<GeneratedStudentCredential | null>(null);

  // Edit Student Info Sheet
  const [showEditStudent, setShowEditStudent] = useState(false);
  const [editName, setEditName] = useState('');
  const [editNumber, setEditNumber] = useState('');
  const [editStuPhone, setEditStuPhone] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editClassId, setEditClassId] = useState('');
  const [editSectionId, setEditSectionId] = useState('');
  const [savingEditStudent, setSavingEditStudent] = useState(false);

  // Add/Edit Grade inside Student File
  const [gradeSubject, setGradeSubject] = useState('الرياضيات');
  const [gradeExamType, setGradeExamType] = useState('اختبار شهري');
  const [gradeScore, setGradeScore] = useState('18');
  const [gradeMax, setGradeMax] = useState('20');
  const [gradeDate, setGradeDate] = useState(() => getBaghdadTodayYmd());
  const [gradeNotes, setGradeNotes] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);
  const [editingGrade, setEditingGrade] = useState<Grade | null>(null);
  const [editGradeScore, setEditGradeScore] = useState('');
  const [editGradeMax, setEditGradeMax] = useState('');
  const [editGradeNotes, setEditGradeNotes] = useState('');

  // Quick Manual Attendance inside Student File
  const [attDate, setAttDate] = useState(() => getBaghdadTodayYmd());
  const [savingAtt, setSavingAtt] = useState(false);

  // Behavior Note inside Student File
  const [behTag, setBehTag] = useState('سلوك متميز');
  const [behNote, setBehNote] = useState('');
  const [savingBehavior, setSavingBehavior] = useState(false);

  // Separate Message Modal (Parent OR Student)
  const [msgTarget, setMsgTarget] = useState<{
    student: SafeUser;
    recipientType: MessageRecipientType;
  } | null>(null);
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // PDF Report Card Modal & Read Receipts
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<{
    itemType: 'post' | 'message';
    itemId: string;
    title: string;
  } | null>(null);

  // Confirm Dialog
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadFile = useCallback(async () => {
    setLoadingFile(true);
    try {
      const payload = await apiRequest<StudentFilePayload>(
        `/api/school/students/${studentId}/file`,
      );
      setActiveFile(payload);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر فتح ملف الطالب.');
    } finally {
      setLoadingFile(false);
    }
  }, [studentId, onNotify]);

  useEffect(() => {
    setLatestFileCreds(null);
    void loadFile();
  }, [loadFile]);

  const activeFileSavedCreds =
    latestFileCreds ||
    (activeFile ? savedCredentials.find((c) => c.id === activeFile.student.id) || null : null);

  const handleSendInAppMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgTarget || !msgBody.trim()) {
      onNotify('error', 'يرجى كتابة نص الرسالة أولاً.');
      return;
    }
    setSendingMsg(true);
    try {
      await apiRequest('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          studentId: msgTarget.student.id,
          recipientType: msgTarget.recipientType,
          body: msgBody.trim(),
        }),
      });
      onNotify(
        'success',
        msgTarget.recipientType === 'parent'
          ? 'تم إرسال الرسالة لولي الأمر داخل التطبيق بنجاح.'
          : 'تم إرسال الرسالة للطالب داخل التطبيق بنجاح.',
      );
      setMsgTarget(null);
      setMsgBody('');
      await loadFile();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSaveStudentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || !editName.trim()) return;
    setSavingEditStudent(true);
    try {
      await apiRequest(`/api/school/students/${activeFile.student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          studentNumber: editNumber.trim(),
          studentPhone: editStuPhone.trim(),
          parentPhone: editParentPhone.trim(),
          classId: editClassId,
          sectionId: editSectionId,
        }),
      });
      setShowEditStudent(false);
      onNotify('success', 'تم تحديث بيانات الطالب بنجاح.');
      await Promise.all([loadFile(), onReload()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحديث البيانات.');
    } finally {
      setSavingEditStudent(false);
    }
  };

  const handleAddGradeInFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile) return;
    const sc = Number(gradeScore);
    const mx = Number(gradeMax);
    if (
      !gradeSubject.trim() ||
      !gradeExamType.trim() ||
      Number.isNaN(sc) ||
      Number.isNaN(mx) ||
      mx <= 0 ||
      sc < 0 ||
      sc > mx
    ) {
      onNotify('error', 'تحقق من قيم الدرجة والنهاية العظمى.');
      return;
    }
    setSavingGrade(true);
    try {
      await apiRequest('/api/grades', {
        method: 'POST',
        body: JSON.stringify({
          studentId: activeFile.student.id,
          subject: gradeSubject.trim(),
          examType: gradeExamType.trim(),
          score: sc,
          maxScore: mx,
          date: gradeDate,
          notes: gradeNotes.trim() || undefined,
        }),
      });
      setGradeNotes('');
      onNotify('success', 'تمت إضافة الدرجة إلى ملف الطالب.');
      await Promise.all([loadFile(), onReload()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ الدرجة.');
    } finally {
      setSavingGrade(false);
    }
  };

  const handleUpdateGradeInFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || !editingGrade) return;
    const sc = Number(editGradeScore);
    const mx = Number(editGradeMax);
    if (Number.isNaN(sc) || Number.isNaN(mx) || mx <= 0 || sc < 0 || sc > mx) {
      onNotify('error', 'قيمة الدرجة غير صالحة.');
      return;
    }
    try {
      await apiRequest(`/api/grades/${editingGrade.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          score: sc,
          maxScore: mx,
          notes: editGradeNotes.trim(),
        }),
      });
      setEditingGrade(null);
      onNotify('success', 'تم تعديل الدرجة بنجاح.');
      await Promise.all([loadFile(), onReload()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تعديل الدرجة.');
    }
  };

  const handleQuickAttendance = async (status: AttendanceStatus) => {
    if (!activeFile || !attDate) return;
    setSavingAtt(true);
    try {
      await apiRequest('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          date: attDate,
          records: [{ studentId: activeFile.student.id, status }],
        }),
      });
      onNotify('success', 'تم تسجيل حالة الحضور في ملف الطالب بدون تكرار.');
      await Promise.all([loadFile(), onReload()]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تسجيل الحضور.');
    } finally {
      setSavingAtt(false);
    }
  };

  const handleAddBehavior = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || !behTag.trim() || !behNote.trim()) {
      onNotify('error', 'يرجى كتابة الملاحظة السلوكية.');
      return;
    }
    setSavingBehavior(true);
    try {
      await apiRequest('/api/behavior', {
        method: 'POST',
        body: JSON.stringify({
          studentId: activeFile.student.id,
          tag: behTag.trim(),
          note: behNote.trim(),
        }),
      });
      setBehNote('');
      onNotify('success', 'تمت إضافة الملاحظة السلوكية وإشعار الطالب.');
      await loadFile();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ الملاحظة.');
    } finally {
      setSavingBehavior(false);
    }
  };

  const targetPhone =
    msgTarget?.recipientType === 'parent'
      ? msgTarget.student.parentPhone
      : msgTarget?.student.studentPhone;
  const whatsappUrl = buildWhatsAppUrl(targetPhone, msgBody);
  const smsUrl = buildSmsUrl(targetPhone, msgBody);

  const clsIdx = activeFile
    ? Math.max(0, classes.findIndex((c) => c.id === activeFile.student.classId))
    : 0;
  const stuTheme = activeFile
    ? getClassColorTheme(activeFile.student.classColor, clsIdx)
    : getClassColorTheme('blue', 0);
  const secTheme = activeFile
    ? getClassColorTheme(
        activeFile.student.sectionColor ||
          sections.find((s) => s.id === activeFile.student.sectionId)?.color,
        0,
      )
    : getClassColorTheme('emerald', 0);

  return (
    <OriginExpandPanel
      transitionKey={`student_file_${studentId}`}
      scrollRestoreKey={scrollRestoreKey}
      closing={closing}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold inline-flex items-center gap-2"
        >
          <ArrowRight className="w-4 h-4" />
          <span>{backLabel}</span>
        </button>

        {activeFile && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const s = activeFile.student;
                setEditName(s.name);
                setEditNumber(s.studentNumber || '');
                setEditStuPhone(s.studentPhone || '');
                setEditParentPhone(s.parentPhone || '');
                setEditClassId(s.classId || classes[0]?.id || '');
                setEditSectionId(s.sectionId || '');
                setShowEditStudent(true);
              }}
              className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <Pencil className="w-4 h-4" />
              <span>تعديل البيانات</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPdfModal(true)}
              className="btn min-h-[48px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm"
            >
              <FileText className="w-4 h-4" />
              <span>كشف الدرجات PDF</span>
            </button>
          </div>
        )}
      </div>

      {loadingFile || !activeFile ? (
        <SkeletonFeed />
      ) : (
        <>
          {/* Student Header & Phones + 2 Separate Messaging Buttons */}
          <div
            className={`rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${stuTheme.borderAccentClass} p-5 sm:p-6 shadow-sm space-y-5`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                    {activeFile.student.name}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${stuTheme.badgeClass}`}
                  >
                    <span className={`w-2 h-2 rounded-full ${stuTheme.dotClass}`} />
                    <span>{activeFile.student.className}</span>
                  </span>
                  {activeFile.student.sectionName && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${secTheme.badgeClass}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                      <span>{activeFile.student.sectionName}</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>
                    الرقم الطلابي:{' '}
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                      {activeFile.student.studentNumber || '—'}
                    </span>
                  </span>
                  <span>
                    الطالب:{' '}
                    <span className="font-mono font-bold text-blue-600 dark:text-blue-400" dir="ltr">
                      @{activeFile.student.username}
                    </span>
                  </span>
                  {activeFile.student.parentUsername && (
                    <span>
                      ولي الأمر:{' '}
                      <span
                        className="font-mono font-bold text-emerald-700 dark:text-emerald-400"
                        dir="ltr"
                      >
                        @{activeFile.student.parentUsername}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start">
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({
                      title: 'إعادة توليد كود الطالب',
                      description: `سيتم إنشاء كود عشوائي جديد للطالب "${activeFile.student.name}" فقط وإلغاء كوده القديم.`,
                      confirmLabel: 'توليد كود الطالب',
                      destructive: false,
                      run: async () => {
                        const res = await apiRequest<{
                          credentials: GeneratedStudentCredential;
                        }>(`/api/school/students/${activeFile.student.id}/regenerate-code`, {
                          method: 'POST',
                          body: JSON.stringify({ target: 'student' }),
                        });
                        setLatestFileCreds(res.credentials);
                        onNotify('success', `كود الطالب الجديد: ${res.credentials.code}`);
                        await onReload();
                      },
                    })
                  }
                  className="btn min-h-[44px] px-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-bold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>توليد كود الطالب</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({
                      title: 'إعادة توليد كود ولي الأمر',
                      description: `سيتم إنشاء كود عشوائي جديد منفصل لولي أمر "${activeFile.student.name}" فقط.`,
                      confirmLabel: 'توليد كود ولي الأمر',
                      destructive: false,
                      run: async () => {
                        const res = await apiRequest<{
                          credentials: GeneratedStudentCredential;
                        }>(`/api/school/students/${activeFile.student.id}/regenerate-code`, {
                          method: 'POST',
                          body: JSON.stringify({ target: 'parent' }),
                        });
                        setLatestFileCreds(res.credentials);
                        onNotify('success', `كود ولي الأمر الجديد: ${res.credentials.parentCode}`);
                        await onReload();
                      },
                    })
                  }
                  className="btn min-h-[44px] px-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>توليد كود ولي الأمر</span>
                </button>
              </div>
            </div>

            {activeFileSavedCreds && (
              <div className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-white dark:bg-slate-900 p-3 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <p className="font-bold text-blue-700 dark:text-blue-400">بيانات دخول الطالب (محفوظة)</p>
                  <div className="flex justify-between">
                    <span className="text-slate-500">اسم المستخدم:</span>
                    <span className="font-mono font-bold" dir="ltr">
                      {activeFileSavedCreds.username}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">كود الطالب:</span>
                    <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400" dir="ltr">
                      {activeFileSavedCreds.code}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-slate-900 p-3 border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400">
                    بيانات دخول ولي الأمر (محفوظة)
                  </p>
                  <div className="flex justify-between">
                    <span className="text-slate-500">اسم المستخدم:</span>
                    <span className="font-mono font-bold" dir="ltr">
                      {activeFileSavedCreds.parentUsername}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">كود ولي الأمر:</span>
                    <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400" dir="ltr">
                      {activeFileSavedCreds.parentCode}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Phones Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <span className="text-[11px] text-slate-500 block">جوال الطالب</span>
                    <span className="text-sm font-mono font-bold tabular-nums" dir="ltr">
                      {activeFile.student.studentPhone || 'غير مسجل'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <span className="text-[11px] text-slate-500 block">جوال ولي الأمر</span>
                    <span className="text-sm font-mono font-bold tabular-nums" dir="ltr">
                      {activeFile.student.parentPhone || 'غير مسجل'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* TWO SEPARATE BUTTONS: Message Parent & Message Student */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setMsgTarget({ student: activeFile.student, recipientType: 'parent' });
                  setMsgBody('');
                }}
                className="btn min-h-[50px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm"
              >
                <MessageSquare className="w-4 h-4" />
                <span>مراسلة ولي الأمر</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMsgTarget({ student: activeFile.student, recipientType: 'student' });
                  setMsgBody('');
                }}
                className="btn min-h-[50px] px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>مراسلة الطالب</span>
              </button>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 text-center">
                <span className="text-[11px] text-slate-500 block">الدرجات</span>
                <p className="text-xl font-extrabold text-blue-600 dark:text-blue-400">
                  <CountUpNumber value={activeFile.grades.length} />
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 text-center">
                <span className="text-[11px] text-slate-500 block">
                  غياب هذه السنة ({activeFile.absenceYear || getBaghdadTodayYmd().slice(0, 4)})
                </span>
                <p className="text-xl font-extrabold text-rose-600 dark:text-rose-400">
                  <CountUpNumber value={activeFile.absenceCount} />
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 text-center">
                <span className="text-[11px] text-slate-500 block">السلوك</span>
                <p className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  <CountUpNumber value={activeFile.behaviorNotes.length} />
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 text-center">
                <span className="text-[11px] text-slate-500 block">المتبقي من القسط</span>
                <p
                  className={`text-base sm:text-lg font-extrabold font-mono tabular-nums mt-0.5 ${
                    (activeFile.tuitionSummary?.remainingAmount ?? 0) === 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                  dir="ltr"
                >
                  {activeFile.tuitionSummary
                    ? formatThousands(activeFile.tuitionSummary.remainingAmount)
                    : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Tuition Summary inside Student File */}
          {activeFile.tuitionSummary && (
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-emerald-600" />
                  <span>الأقساط والدفعات</span>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {activeFile.tuitionSummary.remainingAmount === 0 ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>أكمل القسط</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                      <Clock className="w-3.5 h-3.5" />
                      <span>لم يكمل القسط</span>
                    </span>
                  )}
                  {activeFile.tuitionSummary.isOverdue && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>متأخر السداد</span>
                    </span>
                  )}
                  {onOpenAccounting && (
                    <button
                      type="button"
                      onClick={onOpenAccounting}
                      className="btn min-h-[38px] px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>إدارة الأقساط</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3">
                  <span className="text-[11px] text-slate-500 block">القسط الكلي</span>
                  <p className="font-mono font-extrabold text-sm sm:text-base mt-0.5 tabular-nums">
                    {formatThousands(activeFile.tuitionSummary.totalFee)} د.ع
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">
                    المدفوع
                  </span>
                  <p className="font-mono font-extrabold text-sm sm:text-base text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                    {formatThousands(activeFile.tuitionSummary.paidAmount)} د.ع
                  </p>
                </div>
                <div className="rounded-2xl bg-violet-50/70 dark:bg-violet-950/30 p-3">
                  <span className="text-[11px] text-violet-700 dark:text-violet-300 block">
                    الخصومات
                  </span>
                  <p className="font-mono font-extrabold text-sm sm:text-base text-violet-700 dark:text-violet-300 mt-0.5 tabular-nums">
                    {formatThousands(activeFile.tuitionSummary.discountAmount)} د.ع
                  </p>
                </div>
                <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 p-3">
                  <span className="text-[11px] text-rose-700 dark:text-rose-400 block">المتبقي</span>
                  <p className="font-mono font-extrabold text-sm sm:text-base text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                    {formatThousands(activeFile.tuitionSummary.remainingAmount)} د.ع
                  </p>
                </div>
              </div>

              {activeFile.tuitionSummary.remainingAmount > 0 && (
                <p className="text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/25 rounded-xl px-3 py-2">
                  المبلغ المتبقي كتابةً: {numberToArabicIraqiDinar(activeFile.tuitionSummary.remainingAmount)}
                </p>
              )}

              {activeFile.tuitionSummary.payments.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {activeFile.tuitionSummary.payments.slice(0, 5).map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between text-xs tabular-nums">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        دفعة {p.receiptNumber ? `#${p.receiptNumber}` : ''} ·{' '}
                        {formatBaghdadDate(p.date)}
                      </span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400" dir="ltr">
                        +{formatThousands(p.amount)} د.ع
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Grades Section in Student File */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Award className="w-5 h-5 text-blue-600" />
              <span>الدرجات حسب المادة (إضافة وتعديل)</span>
            </h3>

            <form
              onSubmit={handleAddGradeInFile}
              className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-2xl"
            >
              <input
                type="text"
                value={gradeSubject}
                onChange={(e) => setGradeSubject(e.target.value)}
                placeholder="المادة"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3"
              />
              <input
                type="text"
                value={gradeExamType}
                onChange={(e) => setGradeExamType(e.target.value)}
                placeholder="نوع الاختبار"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3"
              />
              <input
                type="number"
                step="0.5"
                value={gradeScore}
                onChange={(e) => setGradeScore(e.target.value)}
                placeholder="الدرجة"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono tabular-nums"
              />
              <input
                type="number"
                value={gradeMax}
                onChange={(e) => setGradeMax(e.target.value)}
                placeholder="من"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono tabular-nums"
              />
              <input
                type="date"
                value={gradeDate}
                onChange={(e) => setGradeDate(e.target.value)}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2"
              />
              <button
                type="submit"
                disabled={savingGrade}
                className="btn min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"
              >
                {savingGrade ? '...' : 'إضافة درجة'}
              </button>
            </form>

            <GradesProgressChart grades={activeFile.grades} />

            {activeFile.grades.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد درجات مسجلة لهذا الطالب بعد.</p>
            ) : (
              <div className="space-y-2.5">
                {activeFile.grades.map((g, idx) => {
                  const pct = Math.round((g.score / g.maxScore) * 100);
                  return (
                    <div
                      key={g.id}
                      style={{ '--i': idx } as React.CSSProperties}
                      className="item rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {g.subject} — <span className="text-slate-500 font-medium">{g.examType}</span>
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatArabicDate(g.date)} · {g.teacherName}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-extrabold text-base tabular-nums">
                            {g.score} / {g.maxScore}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGrade(g);
                              setEditGradeScore(String(g.score));
                              setEditGradeMax(String(g.maxScore));
                              setEditGradeNotes(g.notes || '');
                            }}
                            aria-label="تعديل الدرجة"
                            className="btn min-h-[44px] min-w-[44px] rounded-xl text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: 'حذف الدرجة',
                                description: `حذف درجة ${g.subject} (${g.score}/${g.maxScore})؟`,
                                confirmLabel: 'حذف',
                                destructive: true,
                                run: async () => {
                                  await apiRequest(`/api/grades/${g.id}`, { method: 'DELETE' });
                                  onNotify('success', 'تم حذف الدرجة.');
                                  await Promise.all([loadFile(), onReload()]);
                                },
                              })
                            }
                            aria-label="حذف الدرجة"
                            className="btn min-h-[44px] min-w-[44px] rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <AnimatedProgressBar
                        percent={pct}
                        colorClass={pct >= 75 ? 'bg-blue-600' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-600'}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Current-Year Absences & Manual Attendance Section */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  سجل الغياب والحضور — غائب {activeFile.absenceCount} أيام هذه السنة (
                  {activeFile.absenceYear || getBaghdadTodayYmd().slice(0, 4)})
                </h3>
                {activeFile.absenceDates.length > 0 ? (
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 tabular-nums font-semibold">
                    تواريخ الغياب: {activeFile.absenceDates.map(formatBaghdadDate).join(' · ')}
                  </p>
                ) : (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-semibold">
                    لا توجد أيام غياب مسجلة هذه السنة.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
                />
                <button
                  type="button"
                  disabled={savingAtt}
                  onClick={() => handleQuickAttendance('present')}
                  className="btn min-h-[44px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>حاضر</span>
                </button>
                <button
                  type="button"
                  disabled={savingAtt}
                  onClick={() => handleQuickAttendance('late')}
                  className="btn min-h-[44px] px-3 rounded-xl bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <Clock className="w-4 h-4" />
                  <span>متأخر</span>
                </button>
                <button
                  type="button"
                  disabled={savingAtt}
                  onClick={() => handleQuickAttendance('absent')}
                  className="btn min-h-[44px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <XCircle className="w-4 h-4" />
                  <span>غائب</span>
                </button>
              </div>
            </div>

            {activeFile.attendance.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                {activeFile.attendance.slice(0, 10).map((rec) => (
                  <div key={rec.id} className="py-2.5 flex items-center justify-between text-sm">
                    <span className="tabular-nums font-medium">{formatBaghdadDate(rec.date)}</span>
                    <span
                      className={`font-bold text-xs ${
                        rec.status === 'present'
                          ? 'text-emerald-600'
                          : rec.status === 'late'
                            ? 'text-amber-600'
                            : 'text-rose-600'
                      }`}
                    >
                      {rec.status === 'present' ? 'حاضر' : rec.status === 'late' ? 'متأخر' : 'غائب'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Homework Completion Records Section */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-3">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-blue-600" />
              <span>سجل الواجبات والمتابعة ({activeFile.homeworkRecords?.length || 0})</span>
            </h3>
            {!activeFile.homeworkRecords || activeFile.homeworkRecords.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد واجبات منشورة لصف هذا الطالب حالياً.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeFile.homeworkRecords.map((hw) => (
                  <div
                    key={hw.postId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {hw.title}
                        {hw.subject ? (
                          <span className="text-xs font-semibold text-slate-500 mr-1.5">
                            — {hw.subject}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {formatBaghdadDateTime(hw.checkedAt || hw.createdAt)}
                        {hw.checkedByName ? ` · بواسطة ${hw.checkedByName}` : ''}
                      </p>
                    </div>
                    {hw.status === 'done' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>مسوّي</span>
                      </span>
                    ) : hw.status === 'missed' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-extrabold">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>غير مسوّي</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
                        <Clock className="w-3.5 h-3.5" />
                        <span>بانتظار المتابعة</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Behavior Notes Section in Student File */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-blue-600" />
              <span>ملاحظات السلوك والانضباط</span>
            </h3>

            <form
              onSubmit={handleAddBehavior}
              className="space-y-3 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl"
            >
              <div className="flex flex-wrap gap-2">
                {BEHAVIOR_QUICK_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setBehTag(tag)}
                    className={`btn min-h-[42px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                      behTag === tag
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={behNote}
                  onChange={(e) => setBehNote(e.target.value)}
                  placeholder="اكتب ملاحظة السلوك بالتفصيل..."
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5"
                />
                <button
                  type="submit"
                  disabled={savingBehavior}
                  className="btn min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"
                >
                  {savingBehavior ? 'جاري الحفظ...' : 'حفظ الملاحظة'}
                </button>
              </div>
            </form>

            {activeFile.behaviorNotes.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد ملاحظات سلوكية مسجلة بعد.</p>
            ) : (
              <div className="space-y-2.5">
                {activeFile.behaviorNotes.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-bold text-blue-600 dark:text-blue-400">{b.tag}</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatArabicDate(b.date)}</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200">{b.note}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: 'حذف الملاحظة السلوكية',
                          description: `حذف ملاحظة "${b.tag}"؟`,
                          confirmLabel: 'حذف',
                          destructive: true,
                          run: async () => {
                            await apiRequest(`/api/behavior/${b.id}`, { method: 'DELETE' });
                            onNotify('success', 'تم حذف الملاحظة.');
                            await loadFile();
                          },
                        })
                      }
                      className="btn min-h-[44px] min-w-[44px] rounded-xl text-rose-600 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Direct Messages History */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-3">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              سجل الرسائل المرسلة
            </h3>
            {activeFile.messages.length === 0 ? (
              <p className="text-sm text-slate-500">لم تُرسل رسائل لهذا الطالب أو ولي أمره بعد.</p>
            ) : (
              <div className="space-y-2.5">
                {activeFile.messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span
                        className={`font-bold ${
                          m.recipientType === 'parent'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {m.recipientType === 'parent' ? 'موجهة لولي الأمر' : 'موجهة للطالب'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">{formatArabicDateTime(m.createdAt)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReceiptTarget({
                              itemType: 'message',
                              itemId: m.id,
                              title:
                                m.recipientType === 'parent'
                                  ? `رسالة ولي أمر ${activeFile.student.name}`
                                  : `رسالة للطالب ${activeFile.student.name}`,
                            })
                          }
                          className="btn min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5 text-blue-600" />
                          <span>تأكيد القراءة</span>
                        </button>
                      </div>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-200">{m.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== SEPARATE MESSAGE SHEET ==================== */}
      <BottomSheet
        open={Boolean(msgTarget)}
        title={
          msgTarget
            ? msgTarget.recipientType === 'parent'
              ? `مراسلة ولي الأمر — ${msgTarget.student.name}`
              : `مراسلة الطالب — ${msgTarget.student.name}`
            : ''
        }
        onClose={() => setMsgTarget(null)}
      >
        {msgTarget && (
          <form onSubmit={handleSendInAppMessage} className="space-y-4">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                {msgTarget.recipientType === 'parent' ? 'رقم ولي الأمر المسجل:' : 'رقم الطالب المسجل:'}
              </span>
              <span className="font-mono font-bold tabular-nums" dir="ltr">
                {targetPhone || 'غير مسجل'}
              </span>
            </div>

            <textarea
              rows={4}
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              placeholder={
                msgTarget.recipientType === 'parent'
                  ? 'اكتب رسالة موجهة لولي الأمر...'
                  : 'اكتب رسالة موجهة للطالب...'
              }
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 leading-relaxed"
            />

            <button
              type="submit"
              disabled={sendingMsg}
              className="btn w-full min-h-[50px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              <span>{sendingMsg ? 'جاري الإرسال...' : 'إرسال رسالة داخل التطبيق'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>فتح واتساب</span>
                </a>
              ) : (
                <span className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 text-xs flex items-center justify-center">
                  واتساب (لا يوجد رقم)
                </span>
              )}

              {smsUrl ? (
                <a
                  href={smsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>رسالة نصية SMS</span>
                </a>
              ) : (
                <span className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 text-xs flex items-center justify-center">
                  SMS (لا يوجد رقم)
                </span>
              )}
            </div>
          </form>
        )}
      </BottomSheet>

      {/* ==================== EDIT STUDENT SHEET ==================== */}
      <BottomSheet
        open={showEditStudent}
        title="تعديل بيانات الطالب"
        onClose={() => setShowEditStudent(false)}
      >
        <form onSubmit={handleSaveStudentEdit} className="space-y-3">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="اسم الطالب"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={editClassId}
              onChange={(e) => setEditClassId(e.target.value)}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={editSectionId}
              onChange={(e) => setEditSectionId(e.target.value)}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            >
              {sections
                .filter((s) => s.classId === editClassId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>
          <input
            type="text"
            value={editNumber}
            onChange={(e) => setEditNumber(e.target.value)}
            placeholder="الرقم الطلابي"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="tel"
              dir="ltr"
              value={editStuPhone}
              onChange={(e) => setEditStuPhone(e.target.value)}
              placeholder="جوال الطالب"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
            <input
              type="tel"
              dir="ltr"
              value={editParentPhone}
              onChange={(e) => setEditParentPhone(e.target.value)}
              placeholder="جوال ولي الأمر"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
          </div>
          <button
            type="submit"
            disabled={savingEditStudent}
            className="btn w-full min-h-[50px] rounded-xl bg-blue-600 text-white font-bold"
          >
            {savingEditStudent ? 'جاري الحفظ...' : 'حفظ التعديلات'}
          </button>
        </form>
      </BottomSheet>

      {/* ==================== EDIT GRADE SHEET ==================== */}
      <BottomSheet
        open={Boolean(editingGrade)}
        title={`تعديل درجة ${editingGrade?.subject || ''}`}
        onClose={() => setEditingGrade(null)}
      >
        <form onSubmit={handleUpdateGradeInFile} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">الدرجة</label>
              <input
                type="number"
                step="0.5"
                value={editGradeScore}
                onChange={(e) => setEditGradeScore(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">الدرجة العظمى</label>
              <input
                type="number"
                value={editGradeMax}
                onChange={(e) => setEditGradeMax(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 font-mono"
              />
            </div>
          </div>
          <input
            type="text"
            value={editGradeNotes}
            onChange={(e) => setEditGradeNotes(e.target.value)}
            placeholder="ملاحظات (اختياري)"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
          />
          <button
            type="submit"
            className="btn w-full min-h-[50px] rounded-xl bg-blue-600 text-white font-bold"
          >
            حفظ الدرجة
          </button>
        </form>
      </BottomSheet>

      <ReportCardPdfModal
        open={showPdfModal}
        data={activeFile}
        onClose={() => setShowPdfModal(false)}
      />

      <ReadReceiptsSheet
        target={receiptTarget}
        onClose={() => setReceiptTarget(null)}
        onNotify={onNotify}
      />

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'تأكيد'}
        destructive={confirmAction?.destructive ?? true}
        loading={confirmBusy}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmBusy(true);
          try {
            await confirmAction.run();
            setConfirmAction(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </OriginExpandPanel>
  );
}
