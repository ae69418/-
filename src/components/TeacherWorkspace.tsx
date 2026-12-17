import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  BookOpenCheck,
  ClipboardCheck,
  FolderOpen,
  ImagePlus,
  ListChecks,
  Lock,
  Send,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { getBaghdadTodayYmd } from '../lib/baghdadDate.ts';
import { getClassColorTheme } from '../lib/classColors.ts';
import { compressImageFile } from '../lib/imageCompress.ts';
import { OriginExpandPanel, useOriginBackTransition } from '../lib/originTransition.tsx';
import type {
  ExamItem,
  LibraryFileItem,
  Post,
  SafeUser,
  SchoolClass,
  Section,
  TeacherStudentMinimal,
} from '../types/madrasati.ts';
import {
  ExamsSection,
  HomeworkSubmissionsSheet,
  LibrarySection,
} from './AcademicExtrasViews.tsx';
import { HomeworkChecklistPanel } from './HomeworkChecklistSheet.tsx';
import { ManualAttendancePanel } from './ManualAttendancePanel.tsx';
import {
  EmptyState,
  SkeletonFeed,
  SuccessCheckOverlay,
  formatArabicDate,
} from './UiPrimitives.tsx';

type TeacherScreen =
  | 'menu'
  | 'grades'
  | 'homework'
  | 'submissions'
  | 'checklist'
  | 'attendance'
  | 'exams'
  | 'library';

export function TeacherWorkspace({
  user,
  classes,
  sections = [],
  students,
  posts = [],
  exams = [],
  libraryFiles = [],
  loading,
  onNotify,
  onRefreshAll,
}: {
  user?: SafeUser;
  classes: SchoolClass[];
  sections?: Section[];
  students: TeacherStudentMinimal[];
  posts?: Post[];
  exams?: ExamItem[];
  libraryFiles?: LibraryFileItem[];
  loading: boolean;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshAll?: () => Promise<void>;
}) {
  const [screen, setScreen] = useState<TeacherScreen>('menu');
  const { closing, openWithScrollSave, closeWithReverse } =
    useOriginBackTransition('teacher_menu');

  const allowedSubjects = useMemo(() => {
    const list =
      user?.teacherSubjects && user.teacherSubjects.length > 0
        ? user.teacherSubjects
        : user?.teacherSubject
          ? [user.teacherSubject]
          : [];
    return Array.from(new Set(list.map((s) => s.trim()).filter(Boolean)));
  }, [user]);

  // Grades Flow: Class -> Section -> Subject -> Student List -> ONE Save button
  const [gradeClassId, setGradeClassId] = useState(classes[0]?.id || '');
  const [gradeSectionId, setGradeSectionId] = useState('all');
  const [subject, setSubject] = useState(allowedSubjects[0] || '');
  const [examType, setExamType] = useState('اختبار قصير');
  const [maxScore, setMaxScore] = useState('20');
  const [gradeDate, setGradeDate] = useState(() => getBaghdadTodayYmd());
  const [scoresMap, setScoresMap] = useState<Record<string, string>>({});
  const [savingGrades, setSavingGrades] = useState(false);
  const [showGradeSuccess, setShowGradeSuccess] = useState(false);

  // Homework Flow: Class -> Section -> Subject -> Title -> Text + Image -> Save -> Checklist
  const [hwClassId, setHwClassId] = useState(classes[0]?.id || '');
  const [hwSectionId, setHwSectionId] = useState('all');
  const [hwSubject, setHwSubject] = useState(allowedSubjects[0] || '');
  const [hwTitle, setHwTitle] = useState('');
  const [hwDueDate, setHwDueDate] = useState(() =>
    getBaghdadTodayYmd(new Date(Date.now() + 2 * 86_400_000)),
  );
  const [hwBody, setHwBody] = useState('');
  const [hwImages, setHwImages] = useState<string[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [postingHw, setPostingHw] = useState(false);

  // Submissions & Checklist state
  const [activeSubPost, setActiveSubPost] = useState<Post | null>(null);
  const [checklistPost, setChecklistPost] = useState<Post | null>(null);

  useEffect(() => {
    if (allowedSubjects.length > 0) {
      if (!allowedSubjects.includes(subject)) setSubject(allowedSubjects[0]);
      if (!allowedSubjects.includes(hwSubject)) setHwSubject(allowedSubjects[0]);
    }
  }, [allowedSubjects, subject, hwSubject]);

  const effectiveGradeClassId = gradeClassId || classes[0]?.id || '';
  const effectiveHwClassId = hwClassId || classes[0]?.id || '';

  const gradeClassSections = useMemo(
    () => sections.filter((s) => s.classId === effectiveGradeClassId),
    [sections, effectiveGradeClassId],
  );

  const hwClassSections = useMemo(
    () => sections.filter((s) => s.classId === effectiveHwClassId),
    [sections, effectiveHwClassId],
  );

  const classStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          s.classId === effectiveGradeClassId &&
          (gradeSectionId === 'all' || s.sectionId === gradeSectionId),
      ),
    [students, effectiveGradeClassId, gradeSectionId],
  );

  const openScreen = (target: TeacherScreen, e?: React.MouseEvent<HTMLElement>) => {
    openWithScrollSave(e, () => setScreen(target));
  };

  const handleBackToMenu = () => {
    closeWithReverse(() => {
      setChecklistPost(null);
      setScreen('menu');
    });
  };

  const handleBatchSaveGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxNum = Number(maxScore);
    if (!subject.trim() || !examType.trim() || Number.isNaN(maxNum) || maxNum <= 0) {
      onNotify('error', 'يرجى إدخال المادة والدرجة العظمى بشكل صحيح.');
      return;
    }

    const entries = classStudents
      .map((stu) => {
        const raw = scoresMap[stu.id]?.trim();
        if (!raw) return null;
        const val = Number(raw);
        if (Number.isNaN(val) || val < 0 || val > maxNum) return null;
        return { studentId: stu.id, score: val };
      })
      .filter((x): x is { studentId: string; score: number } => x !== null);

    if (entries.length === 0) {
      onNotify('error', `يرجى إدخال درجة صحيحة (من 0 إلى ${maxNum}) لطالب واحد على الأقل.`);
      return;
    }

    setSavingGrades(true);
    try {
      const res = await apiRequest<{ savedCount: number }>('/api/grades/batch', {
        method: 'POST',
        body: JSON.stringify({
          subject: subject.trim(),
          examType: examType.trim(),
          maxScore: maxNum,
          date: gradeDate,
          entries,
        }),
      });
      setScoresMap({});
      setShowGradeSuccess(true);
      window.setTimeout(() => setShowGradeSuccess(false), 1200);
      onNotify('success', `تم حفظ درجات ${res.savedCount} طالب بنجاح.`);
      handleBackToMenu();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ الدرجات.');
    } finally {
      setSavingGrades(false);
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (hwImages.length + files.length > 3) {
      onNotify('error', 'الحد الأقصى 3 صور للواجب.');
      e.target.value = '';
      return;
    }
    setCompressing(true);
    try {
      const next: string[] = [];
      for (const file of files) {
        next.push(await compressImageFile(file));
      }
      setHwImages((prev) => [...prev, ...next]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر معالجة الصورة.');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handlePostHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveHwClassId || !hwSubject.trim() || !hwTitle.trim() || !hwBody.trim()) {
      onNotify('error', 'يرجى إكمال الصف والمادة والعنوان ونص الواجب.');
      return;
    }
    setPostingHw(true);
    try {
      const uploadedUrls: string[] = [];
      for (const dataUrl of hwImages) {
        const up = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        uploadedUrls.push(up.url);
      }

      const targetSecId =
        hwSectionId !== 'all'
          ? hwSectionId
          : hwClassSections.length === 1
            ? hwClassSections[0].id
            : '';

      const createdRes = await apiRequest<{ post: Post }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          type: 'homework',
          title: hwTitle.trim(),
          body: hwBody.trim(),
          subject: hwSubject.trim(),
          dueDate: hwDueDate,
          targetScope: targetSecId ? 'section' : 'class',
          targetClassId: effectiveHwClassId,
          targetSectionId: targetSecId || undefined,
          images: uploadedUrls,
        }),
      });

      setHwTitle('');
      setHwBody('');
      setHwImages([]);
      onNotify('success', 'تم نشر الواجب! يمكنك الآن تحديد من سوّى أو ما سوّى الواجب.');
      if (onRefreshAll) await onRefreshAll();
      if (createdRes?.post) {
        setChecklistPost(createdRes.post);
        setScreen('checklist');
      } else {
        handleBackToMenu();
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر نشر الواجب.');
    } finally {
      setPostingHw(false);
    }
  };

  if (loading) return <SkeletonFeed />;

  const renderHeader = (title: string, subtitle: string, onBack = handleBackToMenu) => (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="العودة لبوابة المعلم"
        className="btn min-h-[48px] min-w-[48px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center"
      >
        <ArrowRight className="w-5 h-5" />
      </button>
      <div>
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">{title}</h2>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
    </div>
  );

  if (screen === 'menu') {
    return (
      <div className="max-w-2xl mx-auto space-y-5 page pt-2">
        <SuccessCheckOverlay visible={showGradeSuccess} label="تم حفظ الدرجات بنجاح" />
        <div className="text-center space-y-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            بوابة المعلم
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            اختر الإجراء المطلوب لصفوفك وشعبك المخصصة
          </p>
          {(allowedSubjects.length > 0 || classes.length > 0 || sections.length > 0) && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 text-right space-y-2 shadow-sm">
              {allowedSubjects.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-500 inline-flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-blue-600" />
                    <span>المادة المخصصة:</span>
                  </span>
                  {allowedSubjects.map((sub) => (
                    <span
                      key={sub}
                      className="px-2.5 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold"
                    >
                      {sub}
                    </span>
                  ))}
                </div>
              )}
              {sections.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-500">الصفوف والشعب:</span>
                  {sections.map((sec, sIdx) => {
                    const cls = classes.find((c) => c.id === sec.classId);
                    const secTheme = getClassColorTheme(sec.color || cls?.color, sIdx);
                    return (
                      <span
                        key={sec.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold ${secTheme.badgeClass}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                        <span>
                          {cls?.name ? `${cls.name} - ` : ''}
                          {sec.name}
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('grades', e)}
            className="btn item min-h-[152px] rounded-3xl bg-blue-600 hover:bg-blue-700 text-white p-6 shadow-md flex flex-col items-center justify-center gap-3 text-center"
            style={{ '--i': 0 } as React.CSSProperties}
          >
            <div className="w-14 h-14 rounded-2xl bg-white/15 flex items-center justify-center">
              <Award className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xl font-extrabold block">إدخال الدرجات</span>
              <span className="text-xs text-blue-100 mt-1 block">
                اختر الصف والمادة واحفظ درجات الطلاب دفعة واحدة
              </span>
            </div>
          </button>

          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('homework', e)}
            className="btn item min-h-[152px] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-slate-900 dark:text-slate-100 p-6 shadow-sm flex flex-col items-center justify-center gap-3 text-center"
            style={{ '--i': 1 } as React.CSSProperties}
          >
            <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <BookOpen className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xl font-extrabold block">نشر واجب</span>
              <span className="text-xs text-slate-500 dark:text-slate-400 mt-1 block">
                اكتب نص الواجب وتابع إنجاز الطلاب مباشرة
              </span>
            </div>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('submissions', e)}
            className="btn rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col items-start gap-2 text-right"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                متابعة وتسليم الواجبات
              </span>
              <span className="text-[11px] text-slate-500">
                سوّى / ما سوّى وتقييم الحلول ({posts.filter((p) => p.type === 'homework').length})
              </span>
            </div>
          </button>

          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('attendance', e)}
            className="btn rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col items-start gap-2 text-right"
          >
            <div className="w-10 h-10 rounded-xl bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                الحضور والغياب
              </span>
              <span className="text-[11px] text-slate-500">
                تسجيل حضور وغياب الصف يدوياً
              </span>
            </div>
          </button>

          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('exams', e)}
            className="btn rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col items-start gap-2 text-right"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <BookOpenCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                جدول الامتحانات
              </span>
              <span className="text-[11px] text-slate-500">
                إضافة ومواعيد الامتحانات ({exams.length})
              </span>
            </div>
          </button>

          <button
            type="button"
            data-origin-card
            onClick={(e) => openScreen('library', e)}
            className="btn rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col items-start gap-2 text-right"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 block">
                مكتبة الملفات
              </span>
              <span className="text-[11px] text-slate-500">
                رفع ملخصات PDF ({libraryFiles.length})
              </span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'checklist' && checklistPost) {
    return (
      <OriginExpandPanel
        transitionKey={`checklist_${checklistPost.id}`}
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto space-y-4"
      >
        {renderHeader(
          'متابعة إنجاز الواجب (سوّى / ما سوّى)',
          'حدّد الطلاب المنجزين والغير منجزين مع إشعار ولي الأمر',
          () => closeWithReverse(() => {
            setChecklistPost(null);
            setScreen('submissions');
          }),
        )}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm">
          <HomeworkChecklistPanel
            post={checklistPost}
            onNotify={onNotify}
            onSaved={() => {
              if (onRefreshAll) void onRefreshAll();
            }}
          />
        </div>
      </OriginExpandPanel>
    );
  }

  if (screen === 'submissions') {
    const myHomework = posts.filter((p) => p.type === 'homework');
    return (
      <OriginExpandPanel
        transitionKey="submissions"
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto space-y-4"
      >
        {renderHeader('متابعة وتسليم الواجبات', 'سجّل من سوّى الواجب أو اطّلع على حلول الطلاب المرفوعة')}
        {myHomework.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="w-7 h-7" />}
            title="لا توجد واجبات منشورة"
            description="انشر واجباً لصفوفك لتتمكن من متابعة إنجاز الطلاب وتصحيح الحلول هنا."
            actionLabel="نشر واجب الآن"
            onAction={() => openScreen('homework')}
          />
        ) : (
          <div className="space-y-3">
            {myHomework.map((hw) => (
              <div
                key={hw.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
                    {hw.subject} · {hw.targetClassName || 'الصف'}
                    {hw.targetSectionName ? ` - ${hw.targetSectionName}` : ''}
                  </p>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {hw.title}
                  </h4>
                  {hw.dueDate && (
                    <p className="text-xs text-slate-500">
                      التسليم: {formatArabicDate(hw.dueDate)}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-origin-card
                    onClick={(e) => {
                      openWithScrollSave(e, () => {
                        setChecklistPost(hw);
                        setScreen('checklist');
                      });
                    }}
                    className="btn min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ListChecks className="w-4 h-4" />
                    <span>سوّى / ما سوّى</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubPost(hw)}
                    className="btn min-h-[44px] px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold"
                  >
                    الحلول ({hw.submissionsCount ?? 0})
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <HomeworkSubmissionsSheet
          post={activeSubPost}
          onClose={() => setActiveSubPost(null)}
          onNotify={onNotify}
          onUpdated={async () => {
            if (onRefreshAll) await onRefreshAll();
          }}
        />
      </OriginExpandPanel>
    );
  }

  if (screen === 'attendance') {
    return (
      <OriginExpandPanel
        transitionKey="attendance"
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto space-y-4"
      >
        {renderHeader('الحضور والغياب اليدوي لصفوفك', 'اختر الصف والشعبة وسجل الحضور والغياب بدون تكرار')}
        <ManualAttendancePanel
          mode="teacher"
          classes={classes}
          sections={sections}
          students={students}
          onToast={onNotify}
          onSaved={() => {
            if (onRefreshAll) void onRefreshAll();
          }}
        />
      </OriginExpandPanel>
    );
  }

  if (screen === 'exams') {
    return (
      <OriginExpandPanel
        transitionKey="exams"
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto space-y-4"
      >
        {renderHeader('جدول الامتحانات', 'أضف مواعيد الامتحانات لصفوفك ومادتك المخصصة')}
        <ExamsSection
          role="teacher"
          exams={exams}
          classes={classes}
          allowedSubjects={allowedSubjects}
          onNotify={onNotify}
          onRefresh={async () => {
            if (onRefreshAll) await onRefreshAll();
          }}
        />
      </OriginExpandPanel>
    );
  }

  if (screen === 'library') {
    return (
      <OriginExpandPanel
        transitionKey="library"
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto space-y-4"
      >
        {renderHeader('مكتبة الملفات والملخصات', 'ارفع ملفات PDF وصور الشرح لصفوفك ومادتك')}
        <LibrarySection
          role="teacher"
          files={libraryFiles}
          classes={classes}
          allowedSubjects={allowedSubjects}
          onNotify={onNotify}
          onRefresh={async () => {
            if (onRefreshAll) await onRefreshAll();
          }}
        />
      </OriginExpandPanel>
    );
  }

  if (screen === 'grades') {
    return (
      <OriginExpandPanel
        transitionKey="grades"
        scrollRestoreKey="teacher_menu"
        closing={closing}
        className="max-w-2xl mx-auto"
      >
        <form onSubmit={handleBatchSaveGrades} className="space-y-5">
          {renderHeader('إدخال الدرجات', 'اختر الصف والمادة ثم أدخل الدرجات')}

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">الصف</label>
              <select
                value={effectiveGradeClassId}
                onChange={(e) => {
                  setGradeClassId(e.target.value);
                  setGradeSectionId('all');
                  setScoresMap({});
                }}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">المادة المسموحة</label>
              {allowedSubjects.length === 1 ? (
                <div className="w-full min-h-[48px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3.5 flex items-center justify-between text-sm">
                  <span className="font-bold text-blue-700 dark:text-blue-300">{allowedSubjects[0]}</span>
                  <Lock className="w-4 h-4 text-blue-500" />
                </div>
              ) : allowedSubjects.length > 1 ? (
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
                >
                  {allowedSubjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="اسم المادة"
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
                />
              )}
            </div>
            {gradeClassSections.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                  الشعبة المخصصة
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setGradeSectionId('all')}
                    className={`btn min-h-[40px] px-3 rounded-xl border text-xs font-bold ${
                      gradeSectionId === 'all'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    كل شعبي في الصف ({gradeClassSections.length})
                  </button>
                  {gradeClassSections.map((sec, sIdx) => {
                    const secTheme = getClassColorTheme(sec.color, sIdx);
                    const active = gradeSectionId === sec.id;
                    return (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => setGradeSectionId(sec.id)}
                        className={`btn min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                          active
                            ? `${secTheme.badgeClass} ring-2 ring-blue-500/40`
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${secTheme.dotClass}`} />
                        <span>{sec.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">نوع التقييم</label>
              <input
                type="text"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">الدرجة من</label>
                <input
                  type="number"
                  min={1}
                  value={maxScore}
                  onChange={(e) => setMaxScore(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">التاريخ</label>
                <input
                  type="date"
                  value={gradeDate}
                  onChange={(e) => setGradeDate(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2"
                />
              </div>
            </div>
          </div>

          {classStudents.length === 0 ? (
            <EmptyState
              icon={<Award className="w-7 h-7" />}
              title="لا يوجد طلاب في هذا الاختيار"
              description="اختر صفاً أو شعبة أخرى من القائمة أعلاه."
            />
          ) : (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm">
              {classStudents.map((stu, idx) => {
                const secTheme = getClassColorTheme(stu.sectionColor || stu.classColor, idx);
                return (
                  <div
                    key={stu.id}
                    className="item p-4 flex items-center justify-between gap-3"
                    style={{ '--i': idx } as React.CSSProperties}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {stu.name}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums inline-flex items-center gap-1.5 mt-0.5">
                        <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                        <span>
                          {stu.sectionName} {stu.studentNumber ? `· رقم ${stu.studentNumber}` : ''}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={Number(maxScore) || 100}
                        placeholder="الدرجة"
                        value={scoresMap[stu.id] || ''}
                        onChange={(e) =>
                          setScoresMap((prev) => ({ ...prev, [stu.id]: e.target.value }))
                        }
                        className="w-24 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-center font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        / {maxScore}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {classStudents.length > 0 && (
            <button
              type="submit"
              disabled={savingGrades}
              className="btn w-full min-h-[52px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-base font-bold shadow-md disabled:opacity-60"
            >
              {savingGrades ? 'جاري الحفظ...' : 'حفظ جميع الدرجات'}
            </button>
          )}
        </form>
      </OriginExpandPanel>
    );
  }

  return (
    <OriginExpandPanel
      transitionKey="homework"
      scrollRestoreKey="teacher_menu"
      closing={closing}
      className="max-w-2xl mx-auto"
    >
      <form onSubmit={handlePostHomework} className="space-y-4">
        {renderHeader('نشر واجب مدرسي', 'اكتب الواجب وبعد النشر تفتح قائمة المتابعة (سوّى / ما سوّى)')}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">الصف</label>
              <select
                value={effectiveHwClassId}
                onChange={(e) => {
                  setHwClassId(e.target.value);
                  setHwSectionId('all');
                }}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">المادة المسموحة</label>
              {allowedSubjects.length === 1 ? (
                <div className="w-full min-h-[48px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3.5 flex items-center justify-between text-sm">
                  <span className="font-bold text-blue-700 dark:text-blue-300">{allowedSubjects[0]}</span>
                  <Lock className="w-4 h-4 text-blue-500" />
                </div>
              ) : allowedSubjects.length > 1 ? (
                <select
                  value={hwSubject}
                  onChange={(e) => setHwSubject(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3"
                >
                  {allowedSubjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={hwSubject}
                  onChange={(e) => setHwSubject(e.target.value)}
                  placeholder="اسم المادة"
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
                />
              )}
            </div>
          </div>

          {hwClassSections.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                الشعبة المستهدفة
              </label>
              <div className="flex flex-wrap gap-2">
                {hwClassSections.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setHwSectionId('all')}
                    className={`btn min-h-[40px] px-3 rounded-xl border text-xs font-bold ${
                      hwSectionId === 'all'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    كل شعبي المخصصة في الصف
                  </button>
                )}
                {hwClassSections.map((sec, sIdx) => {
                  const secTheme = getClassColorTheme(sec.color, sIdx);
                  const active =
                    hwSectionId === sec.id ||
                    (hwClassSections.length === 1 && hwSectionId === 'all');
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setHwSectionId(sec.id)}
                      className={`btn min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                        active
                          ? `${secTheme.badgeClass} ring-2 ring-blue-500/40`
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${secTheme.dotClass}`} />
                      <span>{sec.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">عنوان الواجب</label>
              <input
                type="text"
                value={hwTitle}
                onChange={(e) => setHwTitle(e.target.value)}
                placeholder="مثال: حل تمارين صفحة 24"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">تاريخ التسليم</label>
              <input
                type="date"
                value={hwDueDate}
                onChange={(e) => setHwDueDate(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">تفاصيل الواجب</label>
            <textarea
              rows={4}
              value={hwBody}
              onChange={(e) => setHwBody(e.target.value)}
              placeholder="اكتب التعليمات للطلاب..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 leading-relaxed"
            />
          </div>

          <div className="space-y-3">
            <label className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer">
              <ImagePlus className="w-4 h-4 text-blue-600" />
              <span>{compressing ? 'جاري ضغط الصورة...' : 'إرفاق صورة للواجب'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={compressing}
                onChange={handlePickImage}
                className="sr-only"
              />
            </label>

            {hwImages.length > 0 && (
              <div className="grid grid-cols-3 gap-2.5">
                {hwImages.map((src, i) => (
                  <div
                    key={`hw-${i}`}
                    className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700"
                  >
                    <img
                      src={src}
                      alt="معاينة"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setHwImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="btn absolute top-1 left-1 min-h-[36px] min-w-[36px] rounded-full bg-slate-950/75 text-white flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={postingHw || compressing}
          className="btn w-full min-h-[52px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-base font-bold inline-flex items-center justify-center gap-2 shadow-md disabled:opacity-60"
        >
          <Send className="w-4 h-4" />
          <span>{postingHw ? 'جاري النشر...' : 'نشر الواجب والانتقال للمتابعة'}</span>
        </button>
      </form>
    </OriginExpandPanel>
  );
}
