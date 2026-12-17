import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  Download,
  FileSpreadsheet,
  History,
  KeyRound,
  Lock,
  MessageCircle,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  CLASS_COLOR_THEMES,
  SCHOOL_SUBJECT_PRESETS,
  getClassColorTheme,
} from '../lib/classColors.ts';
import {
  downloadCredentialsExcel,
  parseStudentsSpreadsheet,
} from '../lib/excelImport.ts';
import { OriginExpandPanel, useOriginBackTransition } from '../lib/originTransition.tsx';
import { formatThousands } from '../lib/tafqeet.ts';
import type {
  AttendanceRecord,
  ClassColorKey,
  ExamItem,
  GeneratedStaffCredential,
  GeneratedStudentCredential,
  GradeAuditLog,
  LibraryFileItem,
  MessageRecipientType,
  SafeUser,
  ScheduleSlot,
  SchoolCalendarEvent,
  SchoolClass,
  SchoolPoll,
  Section,
  TuitionStudentSummary,
} from '../types/madrasati.ts';
import {
  CalendarSection,
  ExamsSection,
  LibrarySection,
  PollsSection,
} from './AcademicExtrasViews.tsx';
import { SchoolAccountingWorkspace } from './AccountantWorkspace.tsx';
import { AdminStudentFilePanel } from './AdminStudentFilePanel.tsx';
import { ManualAttendancePanel } from './ManualAttendancePanel.tsx';
import {
  BottomSheet,
  ConfirmModal,
  CountUpNumber,
  DAY_NAMES_AR,
  EmptyState,
  SkeletonFeed,
  buildSmsUrl,
  buildWhatsAppUrl,
  formatArabicDateTime,
} from './UiPrimitives.tsx';

export function AdminStudentsAndFileView({
  schoolName,
  classes,
  sections,
  students,
  attendance,
  savedCredentials = [],
  loading,
  onReload,
  onNotify,
  onOpenAccounting,
}: {
  schoolName: string;
  classes: SchoolClass[];
  sections: Section[];
  students: SafeUser[];
  attendance: AttendanceRecord[];
  savedCredentials?: GeneratedStudentCredential[];
  loading: boolean;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenAccounting?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [showSavedVault, setShowSavedVault] = useState(false);

  // Add Student Sheet
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [stuName, setStuName] = useState('');
  const [stuNumber, setStuNumber] = useState('');
  const [stuClassId, setStuClassId] = useState(classes[0]?.id || '');
  const [stuSectionId, setStuSectionId] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [stuParentPhone, setStuParentPhone] = useState('');
  const [stuUsername, setStuUsername] = useState('');
  const [stuPassword, setStuPassword] = useState('');
  const [addingStudent, setAddingStudent] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [issuedCards, setIssuedCards] = useState<GeneratedStudentCredential[]>([]);

  // Active Student File ID (rendered by reusable AdminStudentFilePanel)
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const { closing, openWithScrollSave, closeWithReverse } = useOriginBackTransition(
    'admin_students_list',
  );

  // Separate Message Modal (Parent OR Student)
  const [msgTarget, setMsgTarget] = useState<{
    student: SafeUser;
    recipientType: MessageRecipientType;
  } | null>(null);
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Confirm Dialog
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const effectiveAddClassId = stuClassId || classes[0]?.id || '';
  const availableAddSections = useMemo(
    () => sections.filter((s) => s.classId === effectiveAddClassId),
    [sections, effectiveAddClassId],
  );

  const absenceCountByStudent = useMemo(() => {
    const map: Record<string, number> = {};
    for (const rec of attendance) {
      if (rec.status === 'absent') {
        map[rec.studentId] = (map[rec.studentId] || 0) + 1;
      }
    }
    return map;
  }, [attendance]);

  const classThemeById = useMemo(() => {
    const map: Record<string, ReturnType<typeof getClassColorTheme>> = {};
    classes.forEach((cls, idx) => {
      map[cls.id] = getClassColorTheme(cls.color, idx);
    });
    return map;
  }, [classes]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (classFilter !== 'all' && st.classId !== classFilter) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.username.toLowerCase().includes(q) ||
        (st.studentNumber || '').toLowerCase().includes(q) ||
        (st.parentPhone || '').includes(q) ||
        (st.studentPhone || '').includes(q)
      );
    });
  }, [students, classFilter, search]);

  const openMessageSheet = (student: SafeUser, recipientType: MessageRecipientType) => {
    setMsgTarget({ student, recipientType });
    setMsgBody('');
  };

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
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stuName.trim() || !effectiveAddClassId) {
      onNotify('error', 'يرجى إدخال اسم الطالب واختيار الصف.');
      return;
    }
    setAddingStudent(true);
    try {
      const res = await apiRequest<{
        student: SafeUser;
        credentials: GeneratedStudentCredential;
      }>('/api/school/students', {
        method: 'POST',
        body: JSON.stringify({
          name: stuName.trim(),
          studentNumber: stuNumber.trim() || undefined,
          classId: effectiveAddClassId,
          sectionId: stuSectionId || availableAddSections[0]?.id,
          studentPhone: stuPhone.trim() || undefined,
          parentPhone: stuParentPhone.trim() || undefined,
          username: stuUsername.trim() || undefined,
          password: stuPassword.trim() || undefined,
        }),
      });
      setIssuedCards((prev) => [res.credentials, ...prev]);
      setStuName('');
      setStuNumber('');
      setStuPhone('');
      setStuParentPhone('');
      setStuUsername('');
      setStuPassword('');
      setShowAddSheet(false);
      onNotify('success', `تمت إضافة "${res.credentials.name}" وتوليد كود الدخول.`);
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إضافة الطالب.');
    } finally {
      setAddingStudent(false);
    }
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(true);
    try {
      const rows = await parseStudentsSpreadsheet(file);
      const res = await apiRequest<{
        createdCount: number;
        credentials: GeneratedStudentCredential[];
      }>('/api/school/students/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setIssuedCards((prev) => [...res.credentials, ...prev]);
      onNotify('success', `تم استيراد ${res.createdCount} طالب وتوليد بطاقات دخولهم.`);
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر قراءة الملف.');
    } finally {
      setImportingExcel(false);
      e.target.value = '';
    }
  };

  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      await confirmAction.run();
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  if (loading) return <SkeletonFeed />;

  // Separate Message BottomSheet (shared across list)
  const targetPhone =
    msgTarget?.recipientType === 'parent'
      ? msgTarget.student.parentPhone
      : msgTarget?.student.studentPhone;
  const whatsappUrl = buildWhatsAppUrl(targetPhone, msgBody);
  const smsUrl = buildSmsUrl(targetPhone, msgBody);

  return (
    <div className="space-y-5 page">
      {selectedStudentId ? (
        <AdminStudentFilePanel
          studentId={selectedStudentId}
          backLabel="العودة لقائمة الطلاب"
          scrollRestoreKey="admin_students_list"
          closing={closing}
          onBack={() => closeWithReverse(() => setSelectedStudentId(null))}
          classes={classes}
          sections={sections}
          savedCredentials={savedCredentials}
          onReload={onReload}
          onNotify={onNotify}
          onOpenAccounting={onOpenAccounting}
        />
      ) : (
        /* ==================== ADMIN STUDENT DIRECTORY ==================== */
        <div className="space-y-5">
          {/* Animated KPI Strip */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 no-print">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
              <span className="text-[11px] font-semibold text-slate-500 block">إجمالي الطلاب</span>
              <span className="text-xl sm:text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">
                <CountUpNumber value={students.length} />
              </span>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
              <span className="text-[11px] font-semibold text-slate-500 block">الصفوف</span>
              <span className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 block">
                <CountUpNumber value={classes.length} />
              </span>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
              <span className="text-[11px] font-semibold text-slate-500 block">الشعب</span>
              <span className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5 block">
                <CountUpNumber value={sections.length} />
              </span>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  الطلاب وملفاتهم ({filteredStudents.length})
                </h2>
                <p className="text-xs text-slate-500">
                  اضغط على أي طالب لفتح ملفه الكامل أو راسل ولي الأمر والطالب مباشرة
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onOpenAccounting && (
                  <button
                    type="button"
                    onClick={onOpenAccounting}
                    className="btn min-h-[48px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>الأقساط والمحاسبة</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowSavedVault((v) => !v)}
                  className={`btn min-h-[48px] px-4 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-2 ${
                    showSavedVault
                      ? 'bg-emerald-600 text-white border-transparent shadow-sm'
                      : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  <KeyRound className="w-4 h-4" />
                  <span>سجل الأسماء والرموز ({savedCredentials.length})</span>
                </button>

                <label className="btn min-h-[48px] px-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>{importingExcel ? 'جاري الاستيراد...' : 'استيراد Excel'}</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    disabled={importingExcel}
                    onChange={handleExcelImport}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowAddSheet(true)}
                  className="btn min-h-[48px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>إضافة طالب</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث بالاسم، الرقم الطلابي، اسم المستخدم أو الجوال..."
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-3.5"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              >
                <option value="all">كل الصفوف</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {classes.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setClassFilter('all')}
                  className={`btn min-h-[40px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 ${
                    classFilter === 'all'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كل الصفوف ({students.length})
                </button>
                {classes.map((c, cIdx) => {
                  const theme = getClassColorTheme(c.color, cIdx);
                  const active = classFilter === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setClassFilter(c.id)}
                      className={`btn min-h-[40px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                        active
                          ? `${theme.badgeClass} ring-2 ring-offset-1 ring-blue-500/40`
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 bg-slate-50/60 dark:bg-slate-800/40'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${theme.dotClass}`} />
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Persistent Saved Credentials Vault (Always preserved across updates & refreshes) */}
          {showSavedVault && savedCredentials.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    السجل الدائم لأسماء المستخدمين والأكواد ({savedCredentials.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    جميع بيانات دخول الطلاب وأولياء الأمور محفوظة بشكل دائم ولا تضيع مع التحديثات.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadCredentialsExcel(savedCredentials, schoolName)}
                    className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>تصدير Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn min-h-[44px] px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة السجل</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {savedCredentials
                  .filter((card) => {
                    const q = search.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      card.name.toLowerCase().includes(q) ||
                      card.username.toLowerCase().includes(q) ||
                      card.parentUsername.toLowerCase().includes(q) ||
                      card.studentNumber.toLowerCase().includes(q)
                    );
                  })
                  .map((card) => (
                    <div
                      key={`saved-${card.id}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          {card.name}
                        </p>
                        <p className="text-slate-500">
                          {card.className} - {card.sectionName} · رقم: {card.studentNumber}
                        </p>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-blue-100 dark:border-blue-900/60 space-y-1">
                        <p className="font-bold text-[11px] text-blue-700 dark:text-blue-400">
                          دخول الطالب
                        </p>
                        <div className="flex justify-between">
                          <span>اسم المستخدم:</span>
                          <span className="font-mono font-bold" dir="ltr">
                            {card.username}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>كود الطالب:</span>
                          <span className="font-mono font-bold text-blue-600 dark:text-blue-400" dir="ltr">
                            {card.code}
                          </span>
                        </div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-emerald-100 dark:border-emerald-900/60 space-y-1">
                        <p className="font-bold text-[11px] text-emerald-700 dark:text-emerald-400">
                          دخول ولي الأمر
                        </p>
                        <div className="flex justify-between">
                          <span>اسم المستخدم:</span>
                          <span className="font-mono font-bold" dir="ltr">
                            {card.parentUsername}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>كود ولي الأمر:</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400" dir="ltr">
                            {card.parentCode}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Issued Printable / Exportable Cards (Student + Separate Parent Credentials) */}
          {issuedCards.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    بطاقات الدخول الصادرة ({issuedCards.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    كل طالب وولي أمر له اسم مستخدم وكود عشوائي منفصل تماماً — احفظها قبل المغادرة.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadCredentialsExcel(issuedCards, schoolName)}
                    className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>تصدير Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn min-h-[44px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {issuedCards.map((card, cIdx) => (
                  <div
                    key={`${card.id}-${card.code}-${card.parentCode}-${cIdx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 bg-slate-50 dark:bg-slate-800/50 space-y-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {card.name}
                      </p>
                      <p className="text-slate-500">
                        {card.className} - {card.sectionName} · رقم: {card.studentNumber}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-blue-100 dark:border-blue-900/60 space-y-1">
                      <p className="font-bold text-[11px] text-blue-700 dark:text-blue-400">
                        دخول الطالب
                      </p>
                      <div className="flex justify-between">
                        <span>اسم المستخدم:</span>
                        <span className="font-mono font-bold" dir="ltr">
                          {card.username}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>كود الطالب:</span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400" dir="ltr">
                          {card.code}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-emerald-100 dark:border-emerald-900/60 space-y-1">
                      <p className="font-bold text-[11px] text-emerald-700 dark:text-emerald-400">
                        دخول ولي الأمر (منفصل)
                      </p>
                      <div className="flex justify-between">
                        <span>اسم المستخدم:</span>
                        <span className="font-mono font-bold" dir="ltr">
                          {card.parentUsername}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>كود ولي الأمر:</span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400" dir="ltr">
                          {card.parentCode}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Student List with Tap-to-File + TWO SEPARATE Message Buttons */}
          {filteredStudents.length === 0 ? (
            <EmptyState
              icon={<Users className="w-7 h-7" />}
              title="لا يوجد طلاب مطابقون"
              description="أضف طالباً جديداً أو عدّل كلمة البحث."
            />
          ) : (
            <div className="space-y-3 no-print">
              {filteredStudents.map((stu, idx) => {
                const absCount = absenceCountByStudent[stu.id] || 0;
                const stuTheme =
                  (stu.classId && classThemeById[stu.classId]) ||
                  getClassColorTheme(stu.classColor, idx);
                const secTheme = getClassColorTheme(
                  stu.sectionColor || sections.find((s) => s.id === stu.sectionId)?.color,
                  idx,
                );
                return (
                  <div
                    key={stu.id}
                    data-origin-card="true"
                    style={{ '--i': idx } as React.CSSProperties}
                    onClick={(e) => openWithScrollSave(e, () => setSelectedStudentId(stu.id))}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        openWithScrollSave(undefined, () => setSelectedStudentId(stu.id));
                      }
                    }}
                    className={`item cursor-pointer rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${stuTheme.borderAccentClass} hover:border-blue-400 p-4 sm:p-5 shadow-sm transition-colors space-y-3`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                            {stu.name}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${stuTheme.badgeClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${stuTheme.dotClass}`} />
                            <span>{stu.className}</span>
                          </span>
                          {stu.sectionName && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${secTheme.badgeClass}`}
                            >
                              <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                              <span>{stu.sectionName}</span>
                            </span>
                          )}
                          {absCount > 0 && (
                            <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                              · {absCount} غياب
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          رقم {stu.studentNumber || '—'} · طالب:{' '}
                          <span className="font-mono font-semibold" dir="ltr">
                            @{stu.username}
                          </span>
                          {stu.parentUsername && (
                            <>
                              {' '}
                              · ولي أمر:{' '}
                              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400" dir="ltr">
                                @{stu.parentUsername}
                              </span>
                            </>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          ولي الأمر: <span className="font-mono" dir="ltr">{stu.parentPhone || '—'}</span> · الطالب:{' '}
                          <span className="font-mono" dir="ltr">{stu.studentPhone || '—'}</span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmAction({
                            title: 'حذف الطالب',
                            description: `هل أنت متأكد من حذف الطالب "${stu.name}" وجميع سجلاته؟`,
                            confirmLabel: 'حذف',
                            destructive: true,
                            run: async () => {
                              await apiRequest(`/api/school/students/${stu.id}`, {
                                method: 'DELETE',
                              });
                              onNotify('success', 'تم حذف الطالب.');
                              await onReload();
                            },
                          });
                        }}
                        aria-label={`حذف ${stu.name}`}
                        className="btn min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* TWO SEPARATE BUTTONS IN LIST: Message Parent & Message Student */}
                    <div
                      className="grid grid-cols-2 gap-2.5 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openMessageSheet(stu, 'parent')}
                        className="btn min-h-[48px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>مراسلة ولي الأمر</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openMessageSheet(stu, 'student')}
                        className="btn min-h-[48px] px-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>مراسلة الطالب</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== ADD STUDENT BOTTOM SHEET ==================== */}
      <BottomSheet
        open={showAddSheet}
        title="إضافة طالب جديد"
        onClose={() => setShowAddSheet(false)}
      >
        <form onSubmit={handleAddStudent} className="space-y-3">
          <input
            type="text"
            value={stuName}
            onChange={(e) => setStuName(e.target.value)}
            placeholder="اسم الطالب الكامل *"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={effectiveAddClassId}
              onChange={(e) => {
                setStuClassId(e.target.value);
                setStuSectionId('');
              }}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={stuSectionId || availableAddSections[0]?.id || ''}
              onChange={(e) => setStuSectionId(e.target.value)}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            >
              {availableAddSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={stuNumber}
              onChange={(e) => setStuNumber(e.target.value)}
              placeholder="الرقم الطلابي (تلقائي إذا فارغ)"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
            <input
              type="tel"
              dir="ltr"
              value={stuParentPhone}
              onChange={(e) => setStuParentPhone(e.target.value)}
              placeholder="جوال ولي الأمر (05...)"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="tel"
              dir="ltr"
              value={stuPhone}
              onChange={(e) => setStuPhone(e.target.value)}
              placeholder="جوال الطالب (05...)"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
            <input
              type="text"
              dir="ltr"
              value={stuUsername}
              onChange={(e) => setStuUsername(e.target.value)}
              placeholder="username (اختياري)"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
            />
          </div>
          <input
            type="text"
            dir="ltr"
            value={stuPassword}
            onChange={(e) => setStuPassword(e.target.value)}
            placeholder="كلمة مرور مخصصة (أو يُستخدم الكود التلقائي)"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
          />
          <button
            type="submit"
            disabled={addingStudent}
            className="btn w-full min-h-[50px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold"
          >
            {addingStudent ? 'جاري الحفظ...' : 'إضافة الطالب وتوليد الكود'}
          </button>
        </form>
      </BottomSheet>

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

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'تأكيد'}
        destructive={confirmAction?.destructive ?? true}
        loading={confirmBusy}
        onConfirm={runConfirmedAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

export type AdminOperationTab =
  | 'classes'
  | 'teachers'
  | 'tuition'
  | 'attendance'
  | 'exams'
  | 'calendar'
  | 'polls'
  | 'library'
  | 'schedule'
  | 'audit';

export function AdminOperationsView({
  schoolName = 'المدرسة',
  classes,
  sections,
  teachers,
  savedStaffCreds = [],
  students,
  tuitionSummaries = [],
  schedules,
  auditLogs,
  exams = [],
  calendarEvents = [],
  polls = [],
  libraryFiles = [],
  loading,
  activeTab,
  onTabChange,
  onReload,
  onNotify,
}: {
  schoolName?: string;
  classes: SchoolClass[];
  sections: Section[];
  teachers: SafeUser[];
  savedStaffCreds?: GeneratedStaffCredential[];
  students: SafeUser[];
  tuitionSummaries?: TuitionStudentSummary[];
  attendance: AttendanceRecord[];
  schedules: ScheduleSlot[];
  auditLogs: GradeAuditLog[];
  exams?: ExamItem[];
  calendarEvents?: SchoolCalendarEvent[];
  polls?: SchoolPoll[];
  libraryFiles?: LibraryFileItem[];
  loading: boolean;
  activeTab?: AdminOperationTab;
  onTabChange?: (tab: AdminOperationTab) => void;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [internalTab, setInternalTab] = useState<AdminOperationTab>('classes');
  const tab = activeTab ?? internalTab;
  const setTab = (next: AdminOperationTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  // Classes & Sections (one-time color picked ONLY during creation)
  const [newClassName, setNewClassName] = useState('');
  const [newClassColor, setNewClassColor] = useState<ClassColorKey>('blue');
  const [sectionClassId, setSectionClassId] = useState(classes[0]?.id || '');
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionColor, setNewSectionColor] = useState<ClassColorKey>('emerald');

  // Section -> Student Drill-Down inside "الصفوف والشعب"
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [sectionSearch, setSectionSearch] = useState('');
  const [sectionStudentId, setSectionStudentId] = useState<string | null>(null);
  const sectionNav = useOriginBackTransition('admin_classes_sections');
  const sectionStudentNav = useOriginBackTransition('admin_section_students');

  // Teachers (multi-class, multi-section, specific subjects + auto credentials)
  const [teacherName, setTeacherName] = useState('');
  const [teacherUsername, setTeacherUsername] = useState('');
  const [teacherClassIds, setTeacherClassIds] = useState<string[]>([]);
  const [teacherSectionIds, setTeacherSectionIds] = useState<string[]>([]);
  const [teacherSubjects, setTeacherSubjects] = useState<string[]>(['الرياضيات']);
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [issuedTeacherCards, setIssuedTeacherCards] = useState<GeneratedStaffCredential[]>([]);

  // Edit Teacher Assignment Sheet
  const [editingTeacher, setEditingTeacher] = useState<SafeUser | null>(null);
  const [editTeacherClassIds, setEditTeacherClassIds] = useState<string[]>([]);
  const [editTeacherSectionIds, setEditTeacherSectionIds] = useState<string[]>([]);
  const [editTeacherSubjects, setEditTeacherSubjects] = useState<string[]>([]);
  const [editCustomSubject, setEditCustomSubject] = useState('');
  const [savingTeacherEdit, setSavingTeacherEdit] = useState(false);

  // Schedule
  const [schedClassId, setSchedClassId] = useState(classes[0]?.id || '');
  const [schedDay, setSchedDay] = useState(0);
  const [schedPeriod, setSchedPeriod] = useState(1);
  const [schedStart, setSchedStart] = useState('07:30');
  const [schedEnd, setSchedEnd] = useState('08:15');
  const [schedSubject, setSchedSubject] = useState('');
  const [schedTeacher, setSchedTeacher] = useState('');

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedSectionId) || null,
    [sections, selectedSectionId],
  );
  const selectedSectionClass = useMemo(
    () => (selectedSection ? classes.find((c) => c.id === selectedSection.classId) || null : null),
    [classes, selectedSection],
  );
  const sectionStudents = useMemo(() => {
    if (!selectedSection) return [];
    const q = sectionSearch.trim().toLowerCase();
    return students
      .filter((st) => st.sectionId === selectedSection.id)
      .filter((st) => {
        if (!q) return true;
        return (
          st.name.toLowerCase().includes(q) ||
          st.username.toLowerCase().includes(q) ||
          (st.studentNumber || '').toLowerCase().includes(q) ||
          (st.parentPhone || '').includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [students, selectedSection, sectionSearch]);

  if (loading) return <SkeletonFeed />;

  const toggleTeacherSubject = (sub: string, isEdit = false) => {
    const clean = sub.trim();
    if (!clean) return;
    if (isEdit) {
      setEditTeacherSubjects((prev) =>
        prev.includes(clean) ? prev.filter((s) => s !== clean) : [...prev, clean],
      );
    } else {
      setTeacherSubjects((prev) =>
        prev.includes(clean) ? prev.filter((s) => s !== clean) : [...prev, clean],
      );
    }
  };

  return (
    <div className="space-y-5 page">
      <div
        role="tablist"
        aria-label="أدوات الإدارة"
        className="flex items-center gap-1 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 overflow-x-auto"
      >
        {(
          [
            { id: 'classes', label: 'الصفوف والشعب' },
            { id: 'teachers', label: 'المعلمون' },
            { id: 'tuition', label: 'المحاسبة والأقساط' },
            { id: 'attendance', label: 'الحضور والغياب' },
            { id: 'exams', label: 'الامتحانات' },
            { id: 'calendar', label: 'التقويم' },
            { id: 'polls', label: 'الاستبيانات' },
            { id: 'library', label: 'المكتبة' },
            { id: 'schedule', label: 'الجدول' },
            { id: 'audit', label: 'سجل الدرجات' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`btn min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'classes' && (
        sectionStudentId && selectedSection ? (
          <AdminStudentFilePanel
            studentId={sectionStudentId}
            backLabel={`العودة إلى ${selectedSection.name}`}
            scrollRestoreKey="admin_section_students"
            closing={sectionStudentNav.closing}
            onBack={() => sectionStudentNav.closeWithReverse(() => setSectionStudentId(null))}
            classes={classes}
            sections={sections}
            onReload={onReload}
            onNotify={onNotify}
            onOpenAccounting={() => {
              setSectionStudentId(null);
              setSelectedSectionId(null);
              setTab('tuition');
            }}
          />
        ) : selectedSection ? (
          <OriginExpandPanel
            transitionKey={`section_${selectedSection.id}`}
            scrollRestoreKey="admin_classes_sections"
            closing={sectionNav.closing}
            className="space-y-4"
          >
            {(() => {
              const clsIdx = Math.max(
                0,
                classes.findIndex((c) => c.id === selectedSection.classId),
              );
              const clsTheme = getClassColorTheme(selectedSectionClass?.color, clsIdx);
              const secTheme = getClassColorTheme(selectedSection.color, 2);
              const totalInSection = students.filter(
                (st) => st.sectionId === selectedSection.id,
              ).length;

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        sectionNav.closeWithReverse(() => {
                          setSelectedSectionId(null);
                          setSectionSearch('');
                        })
                      }
                      className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold inline-flex items-center gap-2"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>العودة إلى الصفوف والشعب</span>
                    </button>
                  </div>

                  <div
                    className={`rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${secTheme.borderAccentClass} p-5 shadow-sm space-y-4`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                            {selectedSectionClass?.name} — {selectedSection.name}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-bold ${clsTheme.badgeClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${clsTheme.dotClass}`} />
                            <span>{selectedSectionClass?.name}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-xs font-bold ${secTheme.badgeClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                            <span>{selectedSection.name}</span>
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums">
                          إجمالي طلاب الشعبة: <strong className="text-slate-900 dark:text-slate-100">{totalInSection}</strong> طالب
                          {typeof selectedSectionClass?.annualFee === 'number'
                            ? ` · القسط المعتمد للصف: ${formatThousands(selectedSectionClass.annualFee)} د.ع`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={sectionSearch}
                        onChange={(e) => setSectionSearch(e.target.value)}
                        placeholder="ابحث داخل الشعبة باسم الطالب أو الرقم الطلابي..."
                        className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-3.5"
                      />
                    </div>
                  </div>

                  {sectionStudents.length === 0 ? (
                    <EmptyState
                      icon={<Users className="w-7 h-7" />}
                      title="لا يوجد طلاب في هذه الشعبة"
                      description="أضف طلاباً لهذه الشعبة من تبويب الطلاب أو عدّل نص البحث."
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {sectionStudents.map((stu, idx) => (
                        <button
                          key={stu.id}
                          type="button"
                          data-origin-card="true"
                          style={{ '--i': idx } as React.CSSProperties}
                          onClick={(e) =>
                            sectionStudentNav.openWithScrollSave(e, () =>
                              setSectionStudentId(stu.id),
                            )
                          }
                          className={`item btn w-full text-right rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${secTheme.borderAccentClass} hover:border-blue-400 p-4 shadow-sm flex items-center justify-between gap-3`}
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                              {stu.name}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              رقم الطالب: <span className="font-mono font-bold">{stu.studentNumber || '—'}</span>
                              {' · '}
                              المستخدم: <span className="font-mono" dir="ltr">@{stu.username}</span>
                              {stu.parentPhone ? (
                                <>
                                  {' · '}ولي الأمر:{' '}
                                  <span className="font-mono" dir="ltr">
                                    {stu.parentPhone}
                                  </span>
                                </>
                              ) : null}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0">
                            <span>ملف الطالب</span>
                            <ChevronLeft className="w-4 h-4" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </OriginExpandPanel>
        ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newClassName.trim()) return;
                try {
                  await apiRequest('/api/school/classes', {
                    method: 'POST',
                    body: JSON.stringify({
                      name: newClassName.trim(),
                      color: newClassColor,
                    }),
                  });
                  setNewClassName('');
                  onNotify('success', 'تمت إضافة الصف بلونه الثابت بنجاح.');
                  await onReload();
                } catch (err) {
                  onNotify('error', err instanceof Error ? err.message : 'خطأ في الإضافة.');
                }
              }}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
            >
              <div>
                <h3 className="text-base font-bold">إضافة صف دراسي جديد</h3>
                <p className="text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>يُحدد اللون مرة واحدة عند إنشاء الصف فقط ولا يتغير لاحقاً</span>
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="مثال: الصف الرابع"
                  className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
                />
                <button
                  type="submit"
                  className="btn min-h-[48px] px-4 rounded-xl bg-blue-600 text-white font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-slate-500">لون الصف:</span>
                {CLASS_COLOR_THEMES.map((theme) => (
                  <button
                    key={theme.key}
                    type="button"
                    aria-label={theme.label}
                    onClick={() => setNewClassColor(theme.key)}
                    className={`w-7 h-7 rounded-full ${theme.dotClass} transition-transform ${
                      newClassColor === theme.key
                        ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const clsId = sectionClassId || classes[0]?.id;
                if (!clsId || !newSectionName.trim()) return;
                try {
                  await apiRequest('/api/school/sections', {
                    method: 'POST',
                    body: JSON.stringify({
                      classId: clsId,
                      name: newSectionName.trim(),
                      color: newSectionColor,
                    }),
                  });
                  setNewSectionName('');
                  onNotify('success', 'تمت إضافة الشعبة بلونها الثابت بنجاح.');
                  await onReload();
                } catch (err) {
                  onNotify('error', err instanceof Error ? err.message : 'خطأ في الإضافة.');
                }
              }}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
            >
              <div>
                <h3 className="text-base font-bold">إضافة شعبة بلون مخصص</h3>
                <p className="text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>يُختار لون الشعبة عند الإنشاء فقط ويثبت لتمييزها</span>
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={sectionClassId || classes[0]?.id || ''}
                  onChange={(e) => setSectionClassId(e.target.value)}
                  className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  placeholder="شعبة ج"
                  className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
                />
                <button
                  type="submit"
                  className="btn min-h-[48px] rounded-xl bg-blue-600 text-white font-bold"
                >
                  إضافة
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-slate-500">لون الشعبة:</span>
                {CLASS_COLOR_THEMES.map((theme) => (
                  <button
                    key={`sec-${theme.key}`}
                    type="button"
                    aria-label={`لون الشعبة ${theme.label}`}
                    onClick={() => setNewSectionColor(theme.key)}
                    className={`w-7 h-7 rounded-full ${theme.dotClass} transition-transform ${
                      newSectionColor === theme.key
                        ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-110'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
            </form>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {classes.map((cls, cIdx) => {
              const clsSections = sections.filter((s) => s.classId === cls.id);
              const theme = getClassColorTheme(cls.color, cIdx);
              const classStuCount = students.filter((st) => st.classId === cls.id).length;
              return (
                <div
                  key={cls.id}
                  className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${theme.borderAccentClass} p-5 shadow-sm space-y-3`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`w-3.5 h-3.5 rounded-full ${theme.dotClass}`} />
                        <h4 className="font-bold text-base">{cls.name}</h4>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border inline-flex items-center gap-1 ${theme.badgeClass}`}
                        >
                          <Lock className="w-3 h-3" />
                          <span>{theme.label}</span>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {classStuCount} طالب
                        {typeof cls.annualFee === 'number'
                          ? ` · القسط المحدد: ${formatThousands(cls.annualFee)} د.ع`
                          : ' · لم يُحدد القسط بعد'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: 'حذف الصف',
                          description: `حذف "${cls.name}" وجميع شعبه؟`,
                          confirmLabel: 'حذف',
                          run: async () => {
                            await apiRequest(`/api/school/classes/${cls.id}`, {
                              method: 'DELETE',
                            });
                            onNotify('success', 'تم حذف الصف.');
                            await onReload();
                          },
                        })
                      }
                      className="btn min-h-[44px] min-w-[44px] rounded-xl text-rose-600 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    {clsSections.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">لا توجد شعب مضافة لهذا الصف بعد.</p>
                    ) : (
                      clsSections.map((sec, sIdx) => {
                        const secTheme = getClassColorTheme(sec.color, sIdx);
                        const secCount = students.filter((st) => st.sectionId === sec.id).length;
                        return (
                          <div
                            key={sec.id}
                            data-origin-card="true"
                            role="button"
                            tabIndex={0}
                            onClick={(e) =>
                              sectionNav.openWithScrollSave(e, () => {
                                setSelectedSectionId(sec.id);
                                setSectionSearch('');
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                sectionNav.openWithScrollSave(undefined, () => {
                                  setSelectedSectionId(sec.id);
                                  setSectionSearch('');
                                });
                              }
                            }}
                            className="cursor-pointer rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-blue-400 px-3 py-2.5 flex items-center justify-between gap-2 text-sm transition-colors"
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className={`w-3 h-3 rounded-full shrink-0 ${secTheme.dotClass}`} />
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {sec.name}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${secTheme.badgeClass}`}
                              >
                                {secTheme.label}
                              </span>
                              <span className="text-xs text-slate-500 tabular-nums">
                                ({secCount} طالب)
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5">
                                <span>عرض</span>
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmAction({
                                    title: 'حذف الشعبة',
                                    description: `حذف "${sec.name}"؟`,
                                    confirmLabel: 'حذف',
                                    run: async () => {
                                      await apiRequest(`/api/school/sections/${sec.id}`, {
                                        method: 'DELETE',
                                      });
                                      onNotify('success', 'تم حذف الشعبة.');
                                      await onReload();
                                    },
                                  });
                                }}
                                className="text-xs text-rose-600 min-h-[36px] px-2"
                              >
                                حذف
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        )
      )}

      {tab === 'teachers' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!teacherName.trim()) {
                onNotify('error', 'يرجى إدخال اسم المعلم.');
                return;
              }
              if (teacherClassIds.length === 0) {
                onNotify('error', 'يرجى اختيار صف واحد على الأقل للمعلم.');
                return;
              }
              const availableSectionsForSelected = sections.filter((s) =>
                teacherClassIds.includes(s.classId),
              );
              if (availableSectionsForSelected.length > 0 && teacherSectionIds.length === 0) {
                onNotify('error', 'يرجى اختيار شعبة واحدة على الأقل من الصفوف المختارة.');
                return;
              }
              if (teacherSubjects.length === 0) {
                onNotify('error', 'يرجى اختيار المادة التي يدرّسها المعلم.');
                return;
              }
              try {
                const res = await apiRequest<{
                  teacher: SafeUser;
                  credentials: GeneratedStaffCredential;
                }>('/api/school/teachers', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: teacherName.trim(),
                    username: teacherUsername.trim() || undefined,
                    teacherClassIds,
                    teacherSectionIds,
                    teacherSubjects,
                  }),
                });
                setIssuedTeacherCards((prev) => [res.credentials, ...prev]);
                setTeacherName('');
                setTeacherUsername('');
                setTeacherClassIds([]);
                setTeacherSectionIds([]);
                setTeacherSubjects(['الرياضيات']);
                setCustomSubjectInput('');
                onNotify('success', `تم إنشاء حساب المعلم وتوليد الكود: ${res.credentials.code}`);
                await onReload();
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'تعذر إضافة المعلم.');
              }
            }}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4"
          >
            <div>
              <h3 className="text-base font-bold">إضافة معلم وتحديد صفوفه وشعبه ومادته</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                لن يتمكن المعلم إلا من إدخال الدرجات ونشر الواجبات لصفوفه وشعبه والمادة المخصصة له فقط.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="اسم المعلم الكامل *"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
              />
              <input
                type="text"
                dir="ltr"
                value={teacherUsername}
                onChange={(e) => setTeacherUsername(e.target.value)}
                placeholder="username مخصص (اختياري — يتولد تلقائياً)"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
              />
            </div>

            {/* Step 1: Select Classes */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                1) اختر الصفوف التي يدرّسها المعلم (يمكن اختيار أكثر من صف):
              </p>
              <div className="flex flex-wrap gap-2">
                {classes.map((c, cIdx) => {
                  const checked = teacherClassIds.includes(c.id);
                  const theme = getClassColorTheme(c.color, cIdx);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setTeacherClassIds((prev) =>
                          checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                        );
                        const secIds = sections.filter((s) => s.classId === c.id).map((s) => s.id);
                        setTeacherSectionIds((prev) =>
                          checked
                            ? prev.filter((id) => !secIds.includes(id))
                            : Array.from(new Set([...prev, ...secIds])),
                        );
                      }}
                      className={`btn min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                        checked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${checked ? 'bg-white' : theme.dotClass}`}
                      />
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Fine-tune Sections per Selected Class */}
            {teacherClassIds.length > 0 && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    2) اختر الشعب داخل الصفوف المحددة (يمكن اختيار أكثر من شعبة):
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const allSecIds = sections
                        .filter((s) => teacherClassIds.includes(s.classId))
                        .map((s) => s.id);
                      setTeacherSectionIds(allSecIds);
                    }}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400"
                  >
                    تحديد كل الشعب
                  </button>
                </div>
                <div className="space-y-2.5">
                  {teacherClassIds.map((cId) => {
                    const cls = classes.find((c) => c.id === cId);
                    const clsSections = sections.filter((s) => s.classId === cId);
                    if (!cls || clsSections.length === 0) return null;
                    return (
                      <div key={`tsec-${cId}`} className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-500 min-w-[90px]">
                          {cls.name}:
                        </span>
                        {clsSections.map((sec, sIdx) => {
                          const active = teacherSectionIds.includes(sec.id);
                          const secTheme = getClassColorTheme(sec.color, sIdx);
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() =>
                                setTeacherSectionIds((prev) =>
                                  active ? prev.filter((id) => id !== sec.id) : [...prev, sec.id],
                                )
                              }
                              className={`btn min-h-[38px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                                active
                                  ? `${secTheme.badgeClass} ring-2 ring-blue-500/40`
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <span className={`w-2.5 h-2.5 rounded-full ${secTheme.dotClass}`} />
                              <span>{sec.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 3: Select Teacher Subject(s) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                <span>3) اختر المادة التي يدرّسها المعلم (يمنع من التقييم بغيرها):</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...SCHOOL_SUBJECT_PRESETS, ...teacherSubjects])).map((sub) => {
                  const active = teacherSubjects.includes(sub);
                  return (
                    <button
                      key={`sub-${sub}`}
                      type="button"
                      onClick={() => toggleTeacherSubject(sub)}
                      className={`btn min-h-[38px] px-3 rounded-xl border text-xs font-bold ${
                        active
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSubjectInput}
                  onChange={(e) => setCustomSubjectInput(e.target.value)}
                  placeholder="أو اكتب اسم مادة أخرى واضغط إضافة..."
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = customSubjectInput.trim();
                    if (!clean) return;
                    setTeacherSubjects((prev) =>
                      prev.includes(clean) ? prev : [...prev, clean],
                    );
                    setCustomSubjectInput('');
                  }}
                  className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  إضافة مادة
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn min-h-[48px] px-6 rounded-xl bg-blue-600 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <KeyRound className="w-4 h-4" />
              <span>إنشاء المعلم وتوليد الكود</span>
            </button>
          </form>

          {issuedTeacherCards.length > 0 && (
            <div className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-4 space-y-3">
              <p className="text-sm font-bold text-blue-800 dark:text-blue-300">
                بيانات دخول المعلمين الصادرة (احفظها أو أرسلها للمعلم):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {issuedTeacherCards.map((c, idx) => (
                  <div
                    key={`${c.id}-${c.code}-${idx}`}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-blue-100 dark:border-blue-900 p-3.5 text-xs space-y-1.5"
                  >
                    <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{c.name}</p>
                    <div className="flex justify-between">
                      <span className="text-slate-500">اسم المستخدم:</span>
                      <span className="font-mono font-bold" dir="ltr">{c.username}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">كود المعلم:</span>
                      <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400" dir="ltr">
                        {c.code}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm divide-y divide-slate-100 dark:divide-slate-800">
            {teachers.map((t) => {
              const savedCred = savedStaffCreds.find((c) => c.id === t.id);
              const tSubjects =
                t.teacherSubjects && t.teacherSubjects.length > 0
                  ? t.teacherSubjects
                  : t.teacherSubject
                    ? [t.teacherSubject]
                    : [];
              const tSections = sections.filter((s) => (t.teacherSectionIds || []).includes(s.id));
              const tClasses = classes.filter((c) => (t.teacherClassIds || []).includes(c.id));
              return (
              <div key={t.id} className="py-3.5 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <p className="text-sm font-bold">{t.name}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500 font-mono" dir="ltr">
                      @{t.username}
                    </span>
                    {savedCred?.code && (
                      <span
                        className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-mono font-bold border border-blue-100 dark:border-blue-900"
                        dir="ltr"
                      >
                        {savedCred.code}
                      </span>
                    )}
                    {tSubjects.map((sub) => (
                      <span
                        key={`${t.id}-${sub}`}
                        className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold"
                      >
                        {sub}
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {tSections.length > 0
                      ? tSections.map((sec, sIdx) => {
                          const cls = classes.find((c) => c.id === sec.classId);
                          const secTheme = getClassColorTheme(sec.color, sIdx);
                          return (
                            <span
                              key={sec.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${secTheme.badgeClass}`}
                            >
                              <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                              <span>
                                {cls?.name ? `${cls.name} - ` : ''}
                                {sec.name}
                              </span>
                            </span>
                          );
                        })
                      : tClasses.map((cls, cIdx) => {
                          const theme = getClassColorTheme(cls.color, cIdx);
                          return (
                            <span
                              key={cls.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${theme.badgeClass}`}
                            >
                              <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                              <span>{cls.name}</span>
                            </span>
                          );
                        })}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTeacher(t);
                      setEditTeacherClassIds(t.teacherClassIds || []);
                      setEditTeacherSectionIds(t.teacherSectionIds || []);
                      setEditTeacherSubjects(
                        tSubjects.length > 0 ? tSubjects : ['الرياضيات'],
                      );
                      setEditCustomSubject('');
                    }}
                    className="btn min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>تعديل الصلاحيات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction({
                        title: 'إعادة توليد كود المعلم',
                        description: `توليد كود عشوائي جديد للمعلم "${t.name}" وإلغاء الكود السابق؟`,
                        confirmLabel: 'توليد كود جديد',
                        run: async () => {
                          const res = await apiRequest<{
                            credentials: GeneratedStaffCredential;
                          }>(`/api/school/teachers/${t.id}/regenerate-code`, {
                            method: 'POST',
                          });
                          setIssuedTeacherCards((prev) => [res.credentials, ...prev]);
                          onNotify('success', `كود المعلم الجديد: ${res.credentials.code}`);
                          await onReload();
                        },
                      })
                    }
                    className="btn min-h-[44px] px-3 rounded-xl border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>توليد كود</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction({
                        title: 'حذف المعلم',
                        description: `حذف حساب المعلم "${t.name}"؟`,
                        confirmLabel: 'حذف',
                        run: async () => {
                          await apiRequest(`/api/school/teachers/${t.id}`, { method: 'DELETE' });
                          onNotify('success', 'تم حذف المعلم.');
                          await onReload();
                        },
                      })
                    }
                    className="btn min-h-[44px] px-3 text-xs font-bold text-rose-600"
                  >
                    حذف
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          <BottomSheet
            open={Boolean(editingTeacher)}
            title={`تعديل صفوف ومادة ${editingTeacher?.name || ''}`}
            onClose={() => setEditingTeacher(null)}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingTeacher) return;
                if (editTeacherClassIds.length === 0 || editTeacherSubjects.length === 0) {
                  onNotify('error', 'يجب تحديد صف واحد ومادة واحدة على الأقل.');
                  return;
                }
                const availSecs = sections.filter((s) => editTeacherClassIds.includes(s.classId));
                if (availSecs.length > 0 && editTeacherSectionIds.length === 0) {
                  onNotify('error', 'يرجى تحديد شعبة واحدة على الأقل.');
                  return;
                }
                setSavingTeacherEdit(true);
                try {
                  await apiRequest(`/api/school/teachers/${editingTeacher.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({
                      teacherClassIds: editTeacherClassIds,
                      teacherSectionIds: editTeacherSectionIds,
                      teacherSubjects: editTeacherSubjects,
                    }),
                  });
                  setEditingTeacher(null);
                  onNotify('success', 'تم تحديث صفوف وشعب ومادة المعلم بنجاح.');
                  await onReload();
                } catch (err) {
                  onNotify('error', err instanceof Error ? err.message : 'تعذر التحديث.');
                } finally {
                  setSavingTeacherEdit(false);
                }
              }}
              className="space-y-4"
            >
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">الصفوف:</p>
                <div className="flex flex-wrap gap-2">
                  {classes.map((c, cIdx) => {
                    const checked = editTeacherClassIds.includes(c.id);
                    const theme = getClassColorTheme(c.color, cIdx);
                    return (
                      <button
                        key={`edit-${c.id}`}
                        type="button"
                        onClick={() => {
                          setEditTeacherClassIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                          );
                          const secIds = sections.filter((s) => s.classId === c.id).map((s) => s.id);
                          setEditTeacherSectionIds((prev) =>
                            checked
                              ? prev.filter((id) => !secIds.includes(id))
                              : Array.from(new Set([...prev, ...secIds])),
                          );
                        }}
                        className={`btn min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                          checked
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${checked ? 'bg-white' : theme.dotClass}`} />
                        <span>{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {editTeacherClassIds.length > 0 && (
                <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">الشعب:</p>
                  <div className="flex flex-wrap gap-2">
                    {sections
                      .filter((s) => editTeacherClassIds.includes(s.classId))
                      .map((sec, sIdx) => {
                        const cls = classes.find((c) => c.id === sec.classId);
                        const active = editTeacherSectionIds.includes(sec.id);
                        const secTheme = getClassColorTheme(sec.color, sIdx);
                        return (
                          <button
                            key={`edit-sec-${sec.id}`}
                            type="button"
                            onClick={() =>
                              setEditTeacherSectionIds((prev) =>
                                active ? prev.filter((id) => id !== sec.id) : [...prev, sec.id],
                              )
                            }
                            className={`btn min-h-[38px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                              active
                                ? `${secTheme.badgeClass} ring-2 ring-blue-500/40`
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                            <span>
                              {cls?.name ? `${cls.name} - ` : ''}
                              {sec.name}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">المادة:</p>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(new Set([...SCHOOL_SUBJECT_PRESETS, ...editTeacherSubjects])).map((sub) => {
                    const active = editTeacherSubjects.includes(sub);
                    return (
                      <button
                        key={`edit-sub-${sub}`}
                        type="button"
                        onClick={() => toggleTeacherSubject(sub, true)}
                        className={`btn min-h-[36px] px-2.5 rounded-xl border text-xs font-bold ${
                          active
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {sub}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editCustomSubject}
                    onChange={(e) => setEditCustomSubject(e.target.value)}
                    placeholder="مادة مخصصة..."
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = editCustomSubject.trim();
                      if (!clean) return;
                      setEditTeacherSubjects((prev) =>
                        prev.includes(clean) ? prev : [...prev, clean],
                      );
                      setEditCustomSubject('');
                    }}
                    className="btn min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
                  >
                    إضافة
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingTeacherEdit}
                className="btn w-full min-h-[48px] rounded-xl bg-blue-600 text-white text-sm font-bold"
              >
                {savingTeacherEdit ? 'جاري الحفظ...' : 'حفظ صلاحيات المعلم'}
              </button>
            </form>
          </BottomSheet>
        </div>
      )}

      {tab === 'tuition' && (
        <SchoolAccountingWorkspace
          schoolName={schoolName}
          classes={classes}
          summaries={tuitionSummaries}
          loading={loading}
          onReload={onReload}
          onNotify={onNotify}
        />
      )}

      {tab === 'attendance' && (
        <ManualAttendancePanel
          mode="admin"
          classes={classes}
          sections={sections}
          students={students}
          onToast={onNotify}
          onSaved={() => void onReload()}
        />
      )}

      {tab === 'exams' && (
        <ExamsSection
          role="school_admin"
          exams={exams}
          classes={classes}
          onNotify={onNotify}
          onRefresh={onReload}
        />
      )}

      {tab === 'calendar' && (
        <CalendarSection
          role="school_admin"
          events={calendarEvents}
          onNotify={onNotify}
          onRefresh={onReload}
        />
      )}

      {tab === 'polls' && (
        <PollsSection
          role="school_admin"
          polls={polls}
          onNotify={onNotify}
          onRefresh={onReload}
        />
      )}

      {tab === 'library' && (
        <LibrarySection
          role="school_admin"
          files={libraryFiles}
          classes={classes}
          onNotify={onNotify}
          onRefresh={onReload}
        />
      )}

      {tab === 'schedule' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const clsId = schedClassId || classes[0]?.id;
              if (!clsId || !schedSubject.trim() || !schedTeacher.trim()) return;
              try {
                await apiRequest('/api/schedules', {
                  method: 'POST',
                  body: JSON.stringify({
                    classId: clsId,
                    dayOfWeek: schedDay,
                    periodIndex: schedPeriod,
                    startTime: schedStart,
                    endTime: schedEnd,
                    subject: schedSubject.trim(),
                    teacherName: schedTeacher.trim(),
                  }),
                });
                setSchedSubject('');
                onNotify('success', 'تمت إضافة الحصة.');
                await onReload();
              } catch (err) {
                onNotify('error', err instanceof Error ? err.message : 'خطأ في الحفظ.');
              }
            }}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
          >
            <h3 className="text-base font-bold">إضافة حصة في الجدول الأسبوعي</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={schedClassId || classes[0]?.id || ''}
                onChange={(e) => setSchedClassId(e.target.value)}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={schedDay}
                onChange={(e) => setSchedDay(Number(e.target.value))}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              >
                {DAY_NAMES_AR.map((day, idx) => (
                  <option key={day} value={idx}>
                    {day}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={8}
                value={schedPeriod}
                onChange={(e) => setSchedPeriod(Number(e.target.value))}
                placeholder="الحصة"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              />
              <input
                type="text"
                value={schedSubject}
                onChange={(e) => setSchedSubject(e.target.value)}
                placeholder="المادة"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              />
              <input
                type="text"
                value={schedTeacher}
                onChange={(e) => setSchedTeacher(e.target.value)}
                placeholder="المعلم"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={schedStart}
                  onChange={(e) => setSchedStart(e.target.value)}
                  className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2"
                />
                <input
                  type="time"
                  value={schedEnd}
                  onChange={(e) => setSchedEnd(e.target.value)}
                  className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2"
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn min-h-[48px] px-6 rounded-xl bg-blue-600 text-white text-sm font-bold"
            >
              إضافة للجدول
            </button>
          </form>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-2">
            {schedules.filter((s) => s.classId === (schedClassId || classes[0]?.id)).length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="w-7 h-7" />}
                title="لا توجد حصص مسجلة"
                description="أضف الحصص من النموذج أعلاه."
              />
            ) : (
              schedules
                .filter((s) => s.classId === (schedClassId || classes[0]?.id))
                .map((slot) => (
                  <div
                    key={slot.id}
                    className="py-2.5 flex items-center justify-between border-b last:border-0 border-slate-100 dark:border-slate-800 text-sm"
                  >
                    <div>
                      <p className="font-bold">
                        {DAY_NAMES_AR[slot.dayOfWeek]} · الحصة {slot.periodIndex}: {slot.subject}
                      </p>
                      <p className="text-xs text-slate-500">
                        {slot.teacherName} · {slot.startTime} - {slot.endTime}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmAction({
                          title: 'حذف الحصة',
                          description: `حذف حصة ${slot.subject}؟`,
                          confirmLabel: 'حذف',
                          run: async () => {
                            await apiRequest(`/api/schedules/${slot.id}`, { method: 'DELETE' });
                            onNotify('success', 'تم حذف الحصة.');
                            await onReload();
                          },
                        })
                      }
                      className="btn min-h-[44px] px-3 text-xs font-bold text-rose-600"
                    >
                      حذف
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3">
          <h3 className="text-base font-bold flex items-center gap-2">
            <History className="w-5 h-5 text-blue-600" />
            <span>سجل تغييرات الدرجات</span>
          </h3>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-slate-500">لا توجد عمليات مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-3 text-sm space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-bold text-blue-600">
                      {log.action === 'create'
                        ? 'إضافة درجة'
                        : log.action === 'update'
                          ? 'تعديل درجة'
                          : 'حذف درجة'}
                    </span>
                    <span className="tabular-nums">{formatArabicDateTime(log.timestamp)}</span>
                  </div>
                  <p className="font-semibold">
                    {log.studentName} · {log.subject}
                  </p>
                  <p className="text-xs text-slate-500">
                    بواسطة: {log.actorName} {log.newValue ? `— ${log.newValue}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        confirmLabel={confirmAction?.confirmLabel || 'تأكيد'}
        destructive={true}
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
    </div>
  );
}
