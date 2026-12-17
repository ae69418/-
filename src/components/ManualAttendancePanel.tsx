import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock, UserCheck, Users, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatBaghdadDateFull, getBaghdadTodayYmd } from '../lib/baghdadDate.ts';
import { getClassColorTheme } from '../lib/classColors.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  SafeUser,
  SchoolClass,
  Section,
  TeacherStudentMinimal,
} from '../types/madrasati.ts';

export function ManualAttendancePanel({
  mode,
  classes,
  sections,
  students,
  onToast,
  onSaved,
}: {
  mode: 'admin' | 'teacher';
  classes: SchoolClass[];
  sections: Section[];
  students: Array<SafeUser | TeacherStudentMinimal>;
  onToast: (type: 'success' | 'error', text: string) => void;
  onSaved?: () => void;
}) {
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || '');
  const classSections = useMemo(
    () => sections.filter((s) => s.classId === selectedClassId),
    [sections, selectedClassId],
  );
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [date, setDate] = useState(getBaghdadTodayYmd());
  const [statusByStudent, setStatusByStudent] = useState<Record<string, AttendanceStatus>>({});
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (classSections.length === 0) {
      setSelectedSectionId('');
    } else if (!classSections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(classSections[0].id);
    }
  }, [classSections, selectedSectionId]);

  const targetStudents = useMemo(
    () =>
      students
        .filter((stu) => {
          if (selectedClassId && stu.classId !== selectedClassId) return false;
          if (selectedSectionId && stu.sectionId !== selectedSectionId) return false;
          return true;
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    [students, selectedClassId, selectedSectionId],
  );

  const loadExistingForDate = useCallback(async () => {
    if (!date) return;
    setLoadingExisting(true);
    try {
      const endpoint =
        mode === 'teacher'
          ? `/api/teacher/attendance?date=${encodeURIComponent(date)}`
          : `/api/attendance?date=${encodeURIComponent(date)}`;
      const res = await apiRequest<{ records: AttendanceRecord[] }>(endpoint);
      const nextMap: Record<string, AttendanceStatus> = {};
      for (const rec of res.records || []) {
        nextMap[rec.studentId] = rec.status;
      }
      setStatusByStudent(nextMap);
    } catch {
      // Keep default status if load fails
    } finally {
      setLoadingExisting(false);
    }
  }, [date, mode]);

  useEffect(() => {
    void loadExistingForDate();
  }, [loadExistingForDate]);

  const getStatus = (studentId: string): AttendanceStatus =>
    statusByStudent[studentId] || 'present';

  const setStudentStatus = (studentId: string, status: AttendanceStatus) => {
    setStatusByStudent((prev) => ({ ...prev, [studentId]: status }));
  };

  const markAllPresent = () => {
    const next: Record<string, AttendanceStatus> = { ...statusByStudent };
    for (const s of targetStudents) {
      next[s.id] = 'present';
    }
    setStatusByStudent(next);
  };

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const s of targetStudents) {
      const st = statusByStudent[s.id] || 'present';
      if (st === 'absent') absent += 1;
      else if (st === 'late') late += 1;
      else present += 1;
    }
    return { present, absent, late };
  }, [targetStudents, statusByStudent]);

  const handleSave = async () => {
    if (!date || targetStudents.length === 0) {
      onToast('error', 'لا يوجد طلاب في الشعبة المحددة لتسجيل حضورهم.');
      return;
    }
    setSaving(true);
    try {
      const endpoint = mode === 'teacher' ? '/api/teacher/attendance/bulk' : '/api/attendance/bulk';
      const records = targetStudents.map((s) => ({
        studentId: s.id,
        status: getStatus(s.id),
      }));
      const res = await apiRequest<{ savedCount: number }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ date, records }),
      });
      onToast('success', `تم حفظ سجل الحضور والغياب (${res.savedCount} طالب) بدون تكرار.`);
      await loadExistingForDate();
      onSaved?.();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'تعذر حفظ الحضور.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              تسجيل الحضور والغياب اليدوي
            </h3>
            <p className="text-xs text-slate-500">
              اختر الصف والشعبة والتاريخ ثم حدّد حضور أو غياب كل طالب
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={markAllPresent}
          disabled={targetStudents.length === 0}
          className="btn min-h-[42px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold disabled:opacity-50"
        >
          تحديد الكل حاضر
        </button>
      </div>

      {/* Filters: Class, Section, Date */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">الصف</label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm font-bold"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">الشعبة</label>
          <select
            value={selectedSectionId}
            onChange={(e) => setSelectedSectionId(e.target.value)}
            disabled={classSections.length === 0}
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm font-bold disabled:opacity-60"
          >
            {classSections.length === 0 ? (
              <option value="">كل الشعب</option>
            ) : (
              classSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">التاريخ (توقيت بغداد)</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm font-mono font-bold"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3.5 py-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
          <CalendarDays className="w-4 h-4 text-blue-600" />
          {formatBaghdadDateFull(date)}
        </span>
        <div className="flex flex-wrap items-center gap-2 font-bold">
          <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            حاضر: {counts.present}
          </span>
          <span className="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            غائب: {counts.absent}
          </span>
          <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            متأخر: {counts.late}
          </span>
        </div>
      </div>

      {/* Student Roster */}
      {loadingExisting ? (
        <div className="py-8 text-center text-xs font-semibold text-slate-500">
          جاري تحميل سجل اليوم...
        </div>
      ) : targetStudents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center space-y-1.5">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            لا يوجد طلاب في هذا الصف / الشعبة
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {targetStudents.map((stu, idx) => {
            const current = getStatus(stu.id);
            const secTheme = getClassColorTheme(stu.sectionColor || stu.classColor);
            return (
              <div
                key={stu.id}
                style={{ '--i': Math.min(idx, 10) } as React.CSSProperties}
                className="item rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${secTheme.dotClass}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {stu.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      رقم الطالب: <span className="font-mono">{stu.studentNumber || '—'}</span>
                      {stu.sectionName ? ` · ${stu.sectionName}` : ''}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:w-auto w-full shrink-0">
                  <button
                    type="button"
                    onClick={() => setStudentStatus(stu.id, 'present')}
                    className={`btn min-h-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 border transition ${
                      current === 'present'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>حاضر</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentStatus(stu.id, 'absent')}
                    className={`btn min-h-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 border transition ${
                      current === 'absent'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>غائب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentStatus(stu.id, 'late')}
                    className={`btn min-h-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 border transition ${
                      current === 'late'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>متأخر</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-1">
        <button
          type="button"
          disabled={saving || targetStudents.length === 0}
          onClick={handleSave}
          className="btn w-full min-h-[50px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-sm disabled:opacity-50"
        >
          {saving ? 'جاري حفظ الحضور...' : `حفظ الحضور (${targetStudents.length} طالب)`}
        </button>
        <p className="text-[11px] text-slate-500 text-center mt-2">
          يصل إشعار فوري لولي الأمر عند تسجيل الغياب أو التأخير، ويُحدّث السجل لنفس اليوم بدون تكرار.
        </p>
      </div>
    </div>
  );
}
