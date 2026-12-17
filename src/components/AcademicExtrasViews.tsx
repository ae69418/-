import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Plus,
  Send,
  Trash2,
  Upload,
  Vote,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { prepareDocumentOrImageUpload } from '../lib/imageCompress.ts';
import type {
  CalendarEventCategory,
  ExamItem,
  HomeworkSubmission,
  LibraryFileItem,
  Post,
  ReadReceiptSummary,
  SchoolCalendarEvent,
  SchoolClass,
  SchoolPoll,
  UserRole,
} from '../types/madrasati.ts';
import {
  AnimatedProgressBar,
  BottomSheet,
  EmptyState,
  formatArabicDate,
  formatArabicDateTime,
} from './UiPrimitives.tsx';

// ==================== 4. EXAM SCHEDULE SECTION ====================
export function ExamsSection({
  role,
  exams,
  classes,
  allowedSubjects,
  onNotify,
  onRefresh,
}: {
  role: UserRole;
  exams: ExamItem[];
  classes: SchoolClass[];
  allowedSubjects?: string[];
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const canCreate = role === 'school_admin' || role === 'teacher';
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [subject, setSubject] = useState(allowedSubjects?.[0] || '');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
  );
  const [time, setTime] = useState('08:30');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!classId && classes[0]?.id) setClassId(classes[0].id);
  }, [classId, classes]);

  useEffect(() => {
    if (allowedSubjects && allowedSubjects.length > 0 && !allowedSubjects.includes(subject)) {
      setSubject(allowedSubjects[0]);
    }
  }, [allowedSubjects, subject]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classId || !subject.trim() || !title.trim() || !date || !time) return;
    setSaving(true);
    try {
      await apiRequest('/api/exams', {
        method: 'POST',
        body: JSON.stringify({ classId, subject, title, date, time, notes }),
      });
      setSubject(allowedSubjects?.[0] || '');
      setTitle('');
      setNotes('');
      onNotify('success', 'تمت إضافة الامتحان وإرسال إشعار للطلاب وأولياء الأمور.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إضافة الامتحان.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/exams/${id}`, { method: 'DELETE' });
      onNotify('success', 'تم حذف موعد الامتحان.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حذف الامتحان.');
    }
  };

  return (
    <div className="space-y-4 page">
      {canCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2">
            <BookOpenCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              إضافة امتحان جديد
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {allowedSubjects && allowedSubjects.length === 1 ? (
              <div className="min-h-[48px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3.5 flex items-center justify-between text-sm">
                <span className="font-bold text-blue-700 dark:text-blue-300">{allowedSubjects[0]}</span>
                <span className="text-[11px] font-semibold text-blue-600/80 dark:text-blue-400">
                  مادتك المخصصة
                </span>
              </div>
            ) : allowedSubjects && allowedSubjects.length > 1 ? (
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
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
                placeholder="المادة (مثلاً: الرياضيات)"
                required
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
              />
            )}
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان الامتحان (مثلاً: اختبار منتصف الفصل)"
            required
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              required
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            />
          </div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="ملاحظات إضافية (اختياري)"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <button
            type="submit"
            disabled={saving || classes.length === 0}
            className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'جاري الجدولة...' : 'حفظ وإشعار الطلاب والأهل'}</span>
          </button>
        </form>
      )}

      {exams.length === 0 ? (
        <EmptyState
          icon={<BookOpenCheck className="w-6 h-6" />}
          title="لا توجد امتحانات مجدولة"
          description="ستظهر هنا مواعيد الامتحانات القادمة مع تذكير تلقائي قبل الموعد بيوم."
        />
      ) : (
        <div className="space-y-3">
          {exams.map((ex) => {
            const isToday = ex.date === todayStr;
            const isTomorrow = ex.date === tomorrowStr;
            return (
              <div
                key={ex.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex items-start justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-blue-700 dark:text-blue-300">
                      {ex.subject}
                    </span>
                    {ex.className && (
                      <span className="text-slate-500 dark:text-slate-400">· {ex.className}</span>
                    )}
                    {(isToday || isTomorrow) && (
                      <span className="font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-lg">
                        {isToday ? 'اليوم' : 'غداً · تذكير'}
                      </span>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {ex.title}
                  </h4>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" />
                      {formatArabicDate(ex.date)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono" dir="ltr">
                      <Clock className="w-3.5 h-3.5" />
                      {ex.time}
                    </span>
                  </div>
                  {ex.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{ex.notes}</p>
                  )}
                </div>

                {canCreate && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(ex.id)}
                    aria-label="حذف الامتحان"
                    className="btn min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ==================== 8. SCHOOL CALENDAR SECTION ====================
const MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];
const WEEKDAYS_AR = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

function categoryMeta(cat: CalendarEventCategory) {
  switch (cat) {
    case 'holiday':
      return { label: 'عطلة رسمية', dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-300' };
    case 'activity':
      return { label: 'نشاط مدرسي', dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-300' };
    case 'exam':
      return { label: 'امتحان', dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' };
    default:
      return { label: 'فعالية', dot: 'bg-blue-500', text: 'text-blue-700 dark:text-blue-300' };
  }
}

export function CalendarSection({
  role,
  events,
  onNotify,
  onRefresh,
}: {
  role: UserRole;
  events: SchoolCalendarEvent[];
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const isAdmin = role === 'school_admin';
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState(today.toISOString().slice(0, 10));

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today.toISOString().slice(0, 10));
  const [category, setCategory] = useState<'holiday' | 'event' | 'activity'>('event');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const eventsByDate = useMemo(() => {
    const map = new Map<string, SchoolCalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [events]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const monthEvents = events.filter((e) => e.date.startsWith(monthPrefix));
  const dayEvents = eventsByDate.get(selectedDay) || [];

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) return;
    setSaving(true);
    try {
      await apiRequest('/api/calendar', {
        method: 'POST',
        body: JSON.stringify({ title, date, category, description }),
      });
      setTitle('');
      setDescription('');
      onNotify('success', 'تمت إضافة المناسبة إلى التقويم المدرسي.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إضافة الحدث.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/calendar/${id}`, { method: 'DELETE' });
      onNotify('success', 'تم حذف الحدث من التقويم.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر الحذف.');
    }
  };

  return (
    <div className="space-y-4 page">
      {isAdmin && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              إضافة عطلة أو فعالية للتقويم
            </h3>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان المناسبة أو العطلة"
            required
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as 'holiday' | 'event' | 'activity')}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            >
              <option value="event">فعالية / لقاء</option>
              <option value="activity">نشاط طلابي</option>
              <option value="holiday">عطلة رسمية</option>
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="تفاصيل مختصرة (اختياري)"
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
          >
            {saving ? 'جاري النشر...' : 'إضافة للتقويم المدرسي'}
          </button>
        </form>
      )}

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="الشهر السابق"
            className="btn min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            {MONTHS_AR[viewMonth]} {viewYear}
          </h3>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="الشهر التالي"
            className="btn min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500">
          {WEEKDAYS_AR.map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
            <div key={`pad-${idx}`} className="h-11" />
          ))}
          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const dayNum = idx + 1;
            const ymd = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
            const dayEvs = eventsByDate.get(ymd) || [];
            const isSelected = selectedDay === ymd;
            const isToday = ymd === today.toISOString().slice(0, 10);
            return (
              <button
                key={ymd}
                type="button"
                onClick={() => setSelectedDay(ymd)}
                className={`btn h-12 rounded-xl flex flex-col items-center justify-center gap-1 border text-xs font-mono tabular-nums ${
                  isSelected
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : isToday
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-800'
                      : 'border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-bold">{dayNum}</span>
                {dayEvs.length > 0 && (
                  <span className="flex items-center gap-0.5">
                    {dayEvs.slice(0, 3).map((ev) => (
                      <span
                        key={ev.id}
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-white' : categoryMeta(ev.category).dot
                        }`}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] pt-2 border-t border-slate-100 dark:border-slate-800">
          {(['holiday', 'activity', 'event', 'exam'] as CalendarEventCategory[]).map((c) => {
            const m = categoryMeta(c);
            return (
              <span key={c} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className={`w-2 h-2 rounded-full ${m.dot}`} />
                {m.label}
              </span>
            );
          })}
        </div>
      </div>

      <div className="space-y-2.5">
        <h4 className="text-xs font-bold text-slate-500 px-1">
          {dayEvents.length > 0
            ? `مناسبات يوم ${formatArabicDate(selectedDay)}`
            : `أحداث شهر ${MONTHS_AR[viewMonth]}`}
        </h4>
        {(dayEvents.length > 0 ? dayEvents : monthEvents).length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 text-center text-sm text-slate-500">
            لا توجد فعاليات مسجلة في هذا الشهر.
          </div>
        ) : (
          (dayEvents.length > 0 ? dayEvents : monthEvents).map((ev) => {
            const meta = categoryMeta(ev.category);
            return (
              <div
                key={ev.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
                    <span className={`font-bold ${meta.text}`}>{meta.label}</span>
                    <span className="text-slate-400">· {formatArabicDate(ev.date)}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{ev.title}</p>
                  {ev.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {ev.description}
                    </p>
                  )}
                </div>
                {isAdmin && !ev.isAutoExam && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(ev.id)}
                    aria-label="حذف الحدث"
                    className="btn min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ==================== 9. POLLS & VOTING SECTION ====================
export function PollsSection({
  role,
  polls,
  onNotify,
  onRefresh,
}: {
  role: UserRole;
  polls: SchoolPoll[];
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const isAdmin = role === 'school_admin';
  const isParent = role === 'parent';

  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [creating, setCreating] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || valid.length < 2) {
      onNotify('error', 'يرجى كتابة السؤال وإضافة خيارين على الأقل.');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/polls', {
        method: 'POST',
        body: JSON.stringify({ question, options: valid }),
      });
      setQuestion('');
      setOptions(['', '']);
      onNotify('success', 'تم نشر الاستبيان وإشعار أولياء الأمور.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إنشاء الاستبيان.');
    } finally {
      setCreating(false);
    }
  };

  const handleVote = async (pollId: string, optionId: string) => {
    setVotingId(pollId);
    try {
      await apiRequest(`/api/polls/${pollId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
      onNotify('success', 'شكراً لمشاركتك! تم احتساب صوتك بنجاح.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تسجيل التصويت.');
    } finally {
      setVotingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/polls/${id}`, { method: 'DELETE' });
      onNotify('success', 'تم حذف الاستبيان.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حذف الاستبيان.');
    }
  };

  return (
    <div className="space-y-4 page">
      {isAdmin && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2">
            <Vote className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              إنشاء استبيان لأولياء الأمور
            </h3>
          </div>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="نص سؤال التصويت (مثلاً: رأيكم بموعد الرحلة المدرسية؟)"
            required
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <div className="space-y-2">
            {options.map((opt, idx) => (
              <input
                key={idx}
                type="text"
                value={opt}
                onChange={(e) => {
                  const next = [...options];
                  next[idx] = e.target.value;
                  setOptions(next);
                }}
                placeholder={`الخيار ${idx + 1}`}
                required={idx < 2}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
              />
            ))}
            {options.length < 5 && (
              <button
                type="button"
                onClick={() => setOptions([...options, ''])}
                className="btn min-h-[40px] px-3 rounded-xl text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
              >
                + إضافة خيار آخر
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={creating}
            className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
          >
            {creating ? 'جاري النشر...' : 'نشر الاستبيان'}
          </button>
        </form>
      )}

      {polls.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-6 h-6" />}
          title="لا توجد استبيانات حالياً"
          description="ستظهر هنا الاستبيانات المدرسية لتصويت أولياء الأمور ومتابعة النتائج."
        />
      ) : (
        <div className="space-y-3">
          {polls.map((poll) => {
            const total =
              poll.totalVotes ?? poll.options.reduce((s, o) => s + o.votes, 0);
            const hasVoted = Boolean(poll.myVoteOptionId);
            return (
              <div
                key={poll.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {poll.question}
                    </h4>
                    <p className="text-xs text-slate-500">
                      {poll.authorName} · إجمالي الأصوات:{' '}
                      <span className="font-mono font-bold tabular-nums">{total}</span>
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(poll.id)}
                      aria-label="حذف الاستبيان"
                      className="btn min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {poll.options.map((opt) => {
                    const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0;
                    const chosen = poll.myVoteOptionId === opt.id;
                    if (isParent && !hasVoted) {
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={votingId === poll.id}
                          onClick={() => void handleVote(poll.id, opt.id)}
                          className="btn w-full min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 text-right text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-between"
                        >
                          <span>{opt.label}</span>
                          <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                            تصويت
                          </span>
                        </button>
                      );
                    }
                    return (
                      <div key={opt.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs sm:text-sm">
                          <span
                            className={`font-semibold inline-flex items-center gap-1.5 ${
                              chosen
                                ? 'text-blue-700 dark:text-blue-300 font-bold'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {chosen && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                            {opt.label}
                          </span>
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            {pct}% ({opt.votes})
                          </span>
                        </div>
                        <AnimatedProgressBar
                          percent={pct}
                          colorClass={chosen ? 'bg-blue-600' : 'bg-emerald-500'}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ==================== 10. STUDY FILE LIBRARY SECTION ====================
function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'ملف';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LibrarySection({
  role,
  files,
  classes,
  allowedSubjects,
  onNotify,
  onRefresh,
}: {
  role: UserRole;
  files: LibraryFileItem[];
  classes: SchoolClass[];
  allowedSubjects?: string[];
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const canUpload = role === 'school_admin' || role === 'teacher';
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [subject, setSubject] = useState(allowedSubjects?.[0] || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{
    url: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState('all');

  useEffect(() => {
    if (!classId && classes[0]?.id) setClassId(classes[0].id);
  }, [classId, classes]);

  useEffect(() => {
    if (allowedSubjects && allowedSubjects.length > 0 && !allowedSubjects.includes(subject)) {
      setSubject(allowedSubjects[0]);
    }
  }, [allowedSubjects, subject]);

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const prepared = await prepareDocumentOrImageUpload(file);
      const uploaded = await apiRequest<{
        url: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
      }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify(prepared),
      });
      setUploadedFile(uploaded);
      if (!title.trim()) {
        setTitle(uploaded.fileName.replace(/\.[^.]+$/, ''));
      }
      onNotify('success', 'تم رفع الملف بنجاح، يمكنك الآن حفظه في المكتبة.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر رفع الملف.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classId || !subject.trim() || !title.trim() || !uploadedFile) {
      onNotify('error', 'يرجى إرفاق ملف PDF أو صورة وإكمال البيانات.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/library', {
        method: 'POST',
        body: JSON.stringify({
          classId,
          subject,
          title,
          description,
          fileUrl: uploadedFile.url,
          fileName: uploadedFile.fileName,
          mimeType: uploadedFile.mimeType,
          sizeBytes: uploadedFile.sizeBytes,
        }),
      });
      setSubject(allowedSubjects?.[0] || '');
      setTitle('');
      setDescription('');
      setUploadedFile(null);
      onNotify('success', 'تمت إضافة الملف إلى المكتبة الدراسية.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ الملف.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/library/${id}`, { method: 'DELETE' });
      onNotify('success', 'تم حذف الملف من المكتبة.');
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حذف الملف.');
    }
  };

  const subjects = Array.from(new Set(files.map((f) => f.subject)));
  const visible = files.filter((f) => subjectFilter === 'all' || f.subject === subjectFilter);

  return (
    <div className="space-y-4 page">
      {canUpload && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              رفع ملخص أو ملزمة دراسية (PDF / صورة)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {allowedSubjects && allowedSubjects.length === 1 ? (
              <div className="min-h-[48px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3.5 flex items-center justify-between text-sm">
                <span className="font-bold text-blue-700 dark:text-blue-300">{allowedSubjects[0]}</span>
                <span className="text-[11px] font-semibold text-blue-600/80 dark:text-blue-400">
                  مادتك المخصصة
                </span>
              </div>
            ) : allowedSubjects && allowedSubjects.length > 1 ? (
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm"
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
                placeholder="المادة (مثلاً: العلوم)"
                required
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
              />
            )}
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان الملف أو الملخص"
            required
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="وصف مختصر (اختياري)"
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm"
          />
          <label className="btn w-full min-h-[48px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:border-blue-500">
            <Upload className="w-4 h-4 text-blue-600" />
            <span>
              {uploading
                ? 'جاري رفع الملف...'
                : uploadedFile
                  ? `تم إرفاق: ${uploadedFile.fileName}`
                  : 'اختيار ملف PDF أو صورة'}
            </span>
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                void handleFilePick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="submit"
            disabled={saving || uploading || !uploadedFile}
            className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-50"
          >
            {saving ? 'جاري النشر...' : 'نشر في مكتبة الملفات'}
          </button>
        </form>
      )}

      {subjects.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubjectFilter('all')}
            className={`btn min-h-[40px] px-3 rounded-xl text-xs font-bold ${
              subjectFilter === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            الكل ({files.length})
          </button>
          {subjects.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSubjectFilter(sub)}
              className={`btn min-h-[40px] px-3 rounded-xl text-xs font-bold ${
                subjectFilter === sub
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-6 h-6" />}
          title="مكتبة الملفات فارغة"
          description="ستظهر هنا الملخصات وأوراق العمل والملازم الدراسية حسب الصف والمادة."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((f) => (
            <div
              key={f.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-bold text-blue-700 dark:text-blue-300">{f.subject}</span>
                    {f.className && <span className="text-slate-400">· {f.className}</span>}
                    <span className="text-slate-400 font-mono" dir="ltr">
                      · {formatFileSize(f.sizeBytes)}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {f.title}
                  </h4>
                  {f.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {f.description}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400">
                    بواسطة {f.uploadedByName} · {formatArabicDate(f.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={f.fileUrl}
                  download={f.fileName}
                  target="_blank"
                  rel="noreferrer"
                  className="btn min-h-[44px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>تحميل</span>
                </a>
                {canUpload && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(f.id)}
                    aria-label="حذف الملف"
                    className="btn min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ==================== 2. HOMEWORK SUBMISSIONS SHEET (TEACHER & ADMIN) ====================
export function HomeworkSubmissionsSheet({
  post,
  onClose,
  onNotify,
  onUpdated,
}: {
  post: Post | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onUpdated: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'submitted' | 'unsubmitted'>('submitted');
  const [submitted, setSubmitted] = useState<HomeworkSubmission[]>([]);
  const [unsubmitted, setUnsubmitted] = useState<
    Array<{ id: string; name: string; studentNumber?: string; className?: string; sectionName?: string }>
  >([]);
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { grade: string; note: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!post) return;
    setLoading(true);
    apiRequest<{
      submitted: HomeworkSubmission[];
      unsubmitted: Array<{
        id: string;
        name: string;
        studentNumber?: string;
        className?: string;
        sectionName?: string;
      }>;
    }>(`/api/homework/${post.id}/submissions`)
      .then((res) => {
        setSubmitted(res.submitted);
        setUnsubmitted(res.unsubmitted);
        const drafts: Record<string, { grade: string; note: string }> = {};
        for (const s of res.submitted) {
          drafts[s.id] = {
            grade: s.grade !== undefined ? String(s.grade) : '',
            note: s.teacherNote || '',
          };
        }
        setGradeDrafts(drafts);
      })
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'تعذر تحميل التسليمات.');
      })
      .finally(() => setLoading(false));
  }, [onNotify, post]);

  const handleGradeSubmit = async (subId: string) => {
    const draft = gradeDrafts[subId];
    if (!draft) return;
    setSavingId(subId);
    try {
      const numericGrade = draft.grade.trim() !== '' ? Number(draft.grade) : undefined;
      const res = await apiRequest<{ submission: HomeworkSubmission }>(
        `/api/homework/submissions/${subId}/grade`,
        {
          method: 'POST',
          body: JSON.stringify({
            grade: numericGrade,
            maxScore: 10,
            teacherNote: draft.note,
          }),
        },
      );
      setSubmitted((prev) => prev.map((s) => (s.id === subId ? res.submission : s)));
      onNotify('success', 'تم تصحيح الواجب وإشعار الطالب وولي الأمر.');
      await onUpdated();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ التقييم.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <BottomSheet
      open={Boolean(post)}
      title={post ? `تسليمات: ${post.title}` : ''}
      onClose={onClose}
    >
      {loading ? (
        <div className="space-y-3 py-4">
          <div className="skeleton h-14 w-full" />
          <div className="skeleton h-14 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTab('submitted')}
              className={`btn min-h-[44px] rounded-xl text-xs font-bold ${
                tab === 'submitted'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              المسلّمون ({submitted.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('unsubmitted')}
              className={`btn min-h-[44px] rounded-xl text-xs font-bold ${
                tab === 'unsubmitted'
                  ? 'bg-amber-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              لم يسلّموا ({unsubmitted.length})
            </button>
          </div>

          {tab === 'submitted' ? (
            submitted.length === 0 ? (
              <p className="text-sm text-center text-slate-500 py-6">
                لم يقم أي طالب بتسليم الحل حتى الآن.
              </p>
            ) : (
              <div className="space-y-3">
                {submitted.map((sub) => {
                  const draft = gradeDrafts[sub.id] || { grade: '', note: '' };
                  return (
                    <div
                      key={sub.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {sub.studentName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatArabicDateTime(sub.submittedAt)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                            sub.status === 'graded'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {sub.status === 'graded'
                            ? `تم التصحيح${sub.grade !== undefined ? ` (${sub.grade}/${sub.maxScore || 10})` : ''}`
                            : 'تم التسليم'}
                        </span>
                      </div>

                      {sub.note && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl p-2">
                          {sub.note}
                        </p>
                      )}

                      <a
                        href={sub.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn min-h-[40px] px-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>فتح الحل: {sub.fileName}</span>
                      </a>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.5}
                          value={draft.grade}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, grade: e.target.value },
                            }))
                          }
                          placeholder="الدرجة / 10"
                          className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={draft.note}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, note: e.target.value },
                            }))
                          }
                          placeholder="ملاحظة للطالب..."
                          className="sm:col-span-2 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingId === sub.id}
                        onClick={() => void handleGradeSubmit(sub.id)}
                        className="btn w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        {savingId === sub.id ? 'جاري الحفظ...' : 'حفظ التصحيح وإشعار الطالب'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          ) : unsubmitted.length === 0 ? (
            <p className="text-sm text-center text-emerald-600 font-semibold py-6">
              جميع الطلاب المستهدفين قاموا بتسليم الواجب!
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {unsubmitted.map((stu) => (
                <div key={stu.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{stu.name}</p>
                    <p className="text-xs text-slate-500">
                      {stu.className} {stu.sectionName ? `- ${stu.sectionName}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                    لم يُسلَّم
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

// ==================== 3. READ RECEIPTS SHEET (ADMIN) ====================
export function ReadReceiptsSheet({
  target,
  onClose,
  onNotify,
}: {
  target: { itemType: 'post' | 'message'; itemId: string; title: string } | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [summary, setSummary] = useState<ReadReceiptSummary | null>(null);
  const [tab, setTab] = useState<'unread' | 'read'>('unread');

  useEffect(() => {
    if (!target) {
      setSummary(null);
      return;
    }
    setLoading(true);
    apiRequest<ReadReceiptSummary>(
      `/api/admin/read-receipts?itemType=${target.itemType}&itemId=${encodeURIComponent(target.itemId)}`,
    )
      .then(setSummary)
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'تعذر جلب حالة القراءة.');
      })
      .finally(() => setLoading(false));
  }, [onNotify, target]);

  const handleRemind = async () => {
    if (!target) return;
    setReminding(true);
    try {
      const res = await apiRequest<{ remindedCount: number }>('/api/admin/read-receipts/remind', {
        method: 'POST',
        body: JSON.stringify({ itemType: target.itemType, itemId: target.itemId }),
      });
      onNotify('success', `تم إرسال تذكير بالقراءة (${res.remindedCount} مستلم).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إرسال التذكير.');
    } finally {
      setReminding(false);
    }
  };

  return (
    <BottomSheet
      open={Boolean(target)}
      title={target ? `تأكيد القراءة: ${target.title}` : ''}
      onClose={onClose}
    >
      {loading || !summary ? (
        <div className="space-y-2 py-4">
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-12 w-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTab('unread')}
              className={`btn min-h-[44px] rounded-xl text-xs font-bold ${
                tab === 'unread'
                  ? 'bg-amber-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              لم يقرأوا ({summary.unreadList.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('read')}
              className={`btn min-h-[44px] rounded-xl text-xs font-bold ${
                tab === 'read'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              قرأوا ({summary.readList.length})
            </button>
          </div>

          {tab === 'unread' && summary.unreadList.length > 0 && (
            <button
              type="button"
              disabled={reminding}
              onClick={() => void handleRemind()}
              className="btn w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>{reminding ? 'جاري الإرسال...' : 'إرسال تذكير لمن لم يقرأ'}</span>
            </button>
          )}

          {tab === 'unread' ? (
            summary.unreadList.length === 0 ? (
              <p className="text-sm text-center text-emerald-600 font-semibold py-4">
                تمت القراءة من قبل جميع المستهدفين!
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {summary.unreadList.map((u, idx) => (
                  <div
                    key={`${u.studentId}-${u.readerRole}-${idx}`}
                    className="py-2.5 flex items-center justify-between text-xs sm:text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {u.studentName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {u.readerRole === 'parent' ? 'ولي الأمر' : 'الطالب'} · {u.className || '—'}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-amber-600">بانتظار القراءة</span>
                  </div>
                ))}
              </div>
            )
          ) : summary.readList.length === 0 ? (
            <p className="text-sm text-center text-slate-500 py-4">
              لم يقم أحد بفتح الإشعار أو التبليغ بعد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {summary.readList.map((r, idx) => (
                <div
                  key={`${r.studentId}-${r.readerRole}-${idx}`}
                  className="py-2.5 flex items-center justify-between text-xs sm:text-sm"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">{r.studentName}</p>
                    <p className="text-[11px] text-slate-500">
                      {r.readerRole === 'parent' ? 'ولي الأمر' : 'الطالب'} · {r.className || '—'}
                    </p>
                  </div>
                  <span className="text-[11px] text-emerald-600 font-semibold inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" />
                    {formatArabicDateTime(r.readAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
