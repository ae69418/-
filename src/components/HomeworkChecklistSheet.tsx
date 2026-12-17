import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatBaghdadDate, formatBaghdadDateTime } from '../lib/baghdadDate.ts';
import { getClassColorTheme } from '../lib/classColors.ts';
import type {
  ClassColorKey,
  HomeworkCheckStatus,
  Post,
} from '../types/madrasati.ts';
import { BottomSheet, EmptyState } from './UiPrimitives.tsx';

interface ChecklistStudentRow {
  studentId: string;
  name: string;
  studentNumber?: string;
  className?: string;
  classColor?: ClassColorKey;
  sectionName?: string;
  sectionColor?: ClassColorKey;
  status: HomeworkCheckStatus | null;
  updatedAt?: string;
  checkedByName?: string;
}

interface ChecklistPayload {
  post: Post;
  students: ChecklistStudentRow[];
}

export function HomeworkChecklistPanel({
  post,
  onNotify,
  onSaved,
}: {
  post: Post;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onSaved?: () => void;
}) {
  const [rows, setRows] = useState<ChecklistStudentRow[]>([]);
  const [draftStatus, setDraftStatus] = useState<Record<string, HomeworkCheckStatus | null>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'done' | 'missed'>('all');
  const [query, setQuery] = useState('');

  const loadChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ChecklistPayload>(`/api/homework/${post.id}/checklist`);
      setRows(res.students || []);
      const map: Record<string, HomeworkCheckStatus | null> = {};
      for (const s of res.students || []) {
        map[s.studentId] = s.status;
      }
      setDraftStatus(map);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحميل قائمة طلاب الواجب.');
    } finally {
      setLoading(false);
    }
  }, [onNotify, post.id]);

  useEffect(() => {
    void loadChecklist();
  }, [loadChecklist]);

  const counts = useMemo(() => {
    let done = 0;
    let missed = 0;
    let pending = 0;
    for (const r of rows) {
      const st = draftStatus[r.studentId] ?? null;
      if (st === 'done') done += 1;
      else if (st === 'missed') missed += 1;
      else pending += 1;
    }
    return { done, missed, pending, total: rows.length };
  }, [draftStatus, rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const st = draftStatus[r.studentId] ?? null;
      if (filter === 'done' && st !== 'done') return false;
      if (filter === 'missed' && st !== 'missed') return false;
      if (filter === 'pending' && st !== null) return false;
      if (q) {
        const hay = `${r.name} ${r.studentNumber || ''} ${r.sectionName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [draftStatus, filter, query, rows]);

  const setStudentStatus = (studentId: string, next: HomeworkCheckStatus) => {
    setDraftStatus((prev) => ({
      ...prev,
      [studentId]: prev[studentId] === next ? null : next,
    }));
  };

  const markAllDone = () => {
    const next: Record<string, HomeworkCheckStatus | null> = {};
    for (const r of rows) next[r.studentId] = 'done';
    setDraftStatus(next);
  };

  const handleSave = async () => {
    const entries = rows
      .map((r) => {
        const st = draftStatus[r.studentId];
        if (st !== 'done' && st !== 'missed') return null;
        return { studentId: r.studentId, status: st };
      })
      .filter((x): x is { studentId: string; status: HomeworkCheckStatus } => x !== null);

    if (entries.length === 0) {
      onNotify('error', 'يرجى تحديد حالة طالب واحد على الأقل (سوّى أو ما سوّى).');
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{
        savedCount: number;
        doneCount: number;
        missedCount: number;
      }>(`/api/homework/${post.id}/checklist`, {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      const notifMsg =
        res.missedCount > 0
          ? `تم حفظ المتابعة (${res.doneCount} سوّى، ${res.missedCount} ما سوّى) وإرسال إشعار فوري لأولياء الأمور.`
          : `تم حفظ متابعة الواجب (${res.doneCount} طالب سوّى الواجب).`;
      onNotify('success', notifMsg);
      await loadChecklist();
      onSaved?.();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حفظ متابعة الواجب.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-3.5 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
            {post.subject || 'الواجب المنزلي'}
            {post.targetClassName ? ` · ${post.targetClassName}` : ''}
            {post.targetSectionName ? ` - ${post.targetSectionName}` : ''}
          </p>
          {post.dueDate && (
            <span className="text-[11px] text-slate-500 tabular-nums">
              موعد التسليم: {formatBaghdadDate(post.dueDate)}
            </span>
          )}
        </div>
        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
          {post.title}
        </h3>
      </div>

      {/* Live Counters + Mark All Done */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
            سوّى: {counts.done}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300">
            ما سوّى: {counts.missed}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            بانتظار التقييم: {counts.pending}
          </span>
        </div>

        <button
          type="button"
          disabled={rows.length === 0 || loading}
          onClick={markAllDone}
          className="btn min-h-[42px] px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <CheckCheck className="w-4 h-4" />
          <span>تحديد الكل سوّى</span>
        </button>
      </div>

      {/* Filter Tabs & Search */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {(
            [
              { id: 'all', label: `الكل (${counts.total})` },
              { id: 'pending', label: `غير مقيم (${counts.pending})` },
              { id: 'done', label: `سوّى (${counts.done})` },
              { id: 'missed', label: `ما سوّى (${counts.missed})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`btn min-h-[40px] px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-colors ${
                filter === f.id
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث باسم الطالب أو رقمه..."
            className="w-full min-h-[46px] pr-10 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="py-10 text-center text-xs font-semibold text-slate-500">
          جاري تحميل قائمة طلاب الواجب...
        </div>
      ) : filteredRows.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="w-7 h-7" />}
          title="لا يوجد طلاب مطابقون"
          description={
            rows.length === 0
              ? 'لا يوجد طلاب مسجلون ضمن الصف أو الشعبة المستهدفة لهذا الواجب.'
              : 'جرّب تغيير الفلتر أو البحث باسم طالب آخر.'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filteredRows.map((stu, idx) => {
            const current = draftStatus[stu.studentId] ?? null;
            const secTheme = getClassColorTheme(stu.sectionColor || stu.classColor, idx);
            return (
              <div
                key={stu.studentId}
                style={{ '--i': Math.min(idx, 10) } as React.CSSProperties}
                className="item rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1.5 ${secTheme.dotClass}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {stu.name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {stu.sectionName || stu.className || 'طالب'}
                      {stu.studentNumber ? ` · رقم ${stu.studentNumber}` : ''}
                    </p>
                    {stu.updatedAt && (
                      <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                        آخر تحديث: {formatBaghdadDateTime(stu.updatedAt)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:w-auto w-full shrink-0">
                  <button
                    type="button"
                    onClick={() => setStudentStatus(stu.studentId, 'done')}
                    className={`btn min-h-[46px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 border transition ${
                      current === 'done'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>سوّى الواجب</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStudentStatus(stu.studentId, 'missed')}
                    className={`btn min-h-[46px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 border transition ${
                      current === 'missed'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    <span>ما سوّى الواجب</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-1 space-y-2">
        <button
          type="button"
          disabled={saving || loading || rows.length === 0}
          onClick={() => void handleSave()}
          className="btn w-full min-h-[50px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span>{saving ? 'جاري الحفظ وإرسال التنبيهات...' : 'حفظ المتابعة وإشعار ولي الأمر'}</span>
        </button>
        <p className="text-[11px] text-slate-500 text-center leading-relaxed">
          عند اختيار «ما سوّى الواجب» يصل إشعار فوري لولي الأمر بالتاريخ والوقت بتوقيت بغداد، وعند تعديله إلى «سوّى الواجب» يُلغى التنبيه.
        </p>
      </div>
    </div>
  );
}

export function HomeworkChecklistSheet({
  post,
  onClose,
  onNotify,
  onSaved,
}: {
  post: Post | null;
  onClose: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onSaved?: () => void;
}) {
  return (
    <BottomSheet
      open={Boolean(post)}
      title={post ? `متابعة إنجاز الواجب: ${post.title}` : ''}
      onClose={onClose}
    >
      {post && (
        <HomeworkChecklistPanel
          post={post}
          onNotify={onNotify}
          onSaved={() => {
            onSaved?.();
          }}
        />
      )}
    </BottomSheet>
  );
}
