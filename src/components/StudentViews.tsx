import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpenCheck,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  MessageSquare,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatBaghdadDate, formatBaghdadDateTime, getBaghdadTodayYmd } from '../lib/baghdadDate.ts';
import { OriginExpandPanel } from '../lib/originTransition.tsx';
import type {
  AppNotification,
  SafeUser,
  StudentFilePayload,
} from '../types/madrasati.ts';
import { GradesProgressChart } from './GradesProgressChart.tsx';
import {
  AnimatedProgressBar,
  CountUpNumber,
  DAY_NAMES_AR,
  EmptyState,
  ReportCardPdfModal,
  SkeletonFeed,
  formatArabicDate,
  formatArabicDateTime,
} from './UiPrimitives.tsx';

export type StudentProfileSubTab =
  | 'grades'
  | 'homework'
  | 'attendance'
  | 'behavior'
  | 'messages'
  | 'schedule';

export function StudentNotificationsView({
  user,
  selectedChildId,
  notifications,
  loading,
  onNotificationsChange,
  onNavigateFromNotification,
  onNotify,
}: {
  user: SafeUser;
  selectedChildId?: string | null;
  notifications: AppNotification[];
  loading: boolean;
  onNotificationsChange: (next: AppNotification[]) => void;
  onNavigateFromNotification: (type: AppNotification['type'], relatedId?: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const studentQs =
    user.role === 'parent' && selectedChildId
      ? `?studentId=${encodeURIComponent(selectedChildId)}`
      : '';

  const handleMarkRead = async (notif: AppNotification) => {
    if (!notif.isRead) {
      try {
        await apiRequest(`/api/notifications/${notif.id}/read${studentQs}`, {
          method: 'POST',
        });
        onNotificationsChange(
          notifications.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)),
        );
      } catch {
        // Ignore read sync failure during navigation
      }
    }
    onNavigateFromNotification(notif.type, notif.relatedId);
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest(`/api/notifications/read-all${studentQs}`, { method: 'POST' });
      onNotificationsChange(notifications.map((n) => ({ ...n, isRead: true })));
      onNotify('success', 'تم تحديد جميع الإشعارات كمقروءة.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحديث الإشعارات.');
    }
  };

  if (loading) return <SkeletonFeed />;

  return (
    <div className="space-y-4 page">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
            الإشعارات
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {unreadCount > 0
              ? `لديك ${unreadCount} إشعارات غير مقروءة`
              : 'جميع إشعاراتك مقروءة'}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <CheckCheck className="w-4 h-4" />
            <span>قراءة الكل</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="w-7 h-7" />}
          title="لا توجد إشعارات بعد"
          description="ستصلك الإشعارات هنا عند نزول درجة جديدة أو واجب أو غياب أو رسالة."
        />
      ) : (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
          {notifications.map((notif, idx) => (
            <button
              key={notif.id}
              type="button"
              onClick={() => handleMarkRead(notif)}
              style={{ '--i': idx } as React.CSSProperties}
              className={`item w-full text-right p-4 sm:p-5 transition-colors flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                !notif.isRead ? 'bg-blue-50/45 dark:bg-blue-950/25' : ''
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-blue-600 dark:text-blue-400">
                    {notif.type === 'homework'
                      ? 'واجب'
                      : notif.type === 'grade'
                        ? 'درجة'
                        : notif.type === 'attendance'
                          ? 'حضور'
                          : notif.type === 'message'
                            ? 'رسالة'
                            : notif.type === 'behavior'
                              ? 'سلوك'
                              : notif.type === 'exam'
                                ? 'امتحان'
                                : notif.type === 'poll'
                                  ? 'استبيان'
                                  : 'تبليغ'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatArabicDateTime(notif.createdAt)}</span>
                  {!notif.isRead && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-blue-600 dark:text-blue-400">جديد</span>
                    </>
                  )}
                </div>
                <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  {notif.title}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {notif.message}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StudentProfileView({
  user,
  selectedChildId,
  summary,
  loading,
  initialSubTab = 'grades',
}: {
  user: SafeUser;
  selectedChildId?: string | null;
  summary: StudentFilePayload | null;
  loading: boolean;
  initialSubTab?: StudentProfileSubTab;
}) {
  const [subTab, setSubTab] = useState<StudentProfileSubTab>(initialSubTab);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const markedMsgIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    markedMsgIdsRef.current.clear();
  }, [selectedChildId]);

  useEffect(() => {
    if (subTab !== 'messages' || !summary?.messages?.length) return;
    const unreadIds = summary.messages
      .map((m) => m.id)
      .filter((id) => !markedMsgIdsRef.current.has(id));
    if (unreadIds.length === 0) return;
    unreadIds.forEach((id) => markedMsgIdsRef.current.add(id));
    const qs =
      user.role === 'parent' && selectedChildId
        ? `?studentId=${encodeURIComponent(selectedChildId)}`
        : '';
    apiRequest(`/api/read-receipts/mark${qs}`, {
      method: 'POST',
      body: JSON.stringify({ itemType: 'message', itemIds: unreadIds }),
    }).catch(() => undefined);
  }, [selectedChildId, subTab, summary, user.role]);

  if (loading || !summary) return <SkeletonFeed />;

  const {
    grades,
    attendance,
    absenceCount,
    absenceDates,
    behaviorNotes,
    messages,
    schedules,
    homeworkRecords = [],
  } = summary;

  const absenceYear = summary.absenceYear || getBaghdadTodayYmd().slice(0, 4);
  const presentCount = attendance.filter((a) => a.status === 'present').length;
  const lateCount = attendance.filter((a) => a.status === 'late').length;

  const totalScore = grades.reduce((acc, g) => acc + g.score, 0);
  const totalMax = grades.reduce((acc, g) => acc + g.maxScore, 0);
  const avgPct = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

  return (
    <div className="space-y-5 page">
      {user.role === 'parent' && (
        <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-4 py-3 text-xs font-semibold text-blue-800 dark:text-blue-200">
          دخول ولي الأمر — متابعة الدرجات، الغيابات، سجل الواجبات والتصويت في استبيانات المدرسة
        </div>
      )}

      {/* Summary Hero Card with Count-up & PDF Export (Zero QR) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {summary.student.name.replace('ولي أمر: ', '')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {summary.student.className} - {summary.student.sectionName} · رقم الطالب:{' '}
              {summary.student.studentNumber || '—'}
            </p>
          </div>

          <button
            type="button"
            data-origin-card
            onClick={() => setShowPdfModal(true)}
            className="btn min-h-[48px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>كشف الدرجات PDF</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 pt-2">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
            <span className="text-[11px] text-slate-500 block">المعدل العام</span>
            <p className="text-xl font-extrabold text-blue-600 dark:text-blue-400 mt-0.5">
              <CountUpNumber value={avgPct} />%
            </p>
          </div>
          <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/50 p-3 text-center">
            <span className="text-[11px] text-rose-700 dark:text-rose-300 font-bold block">
              الغياب ({absenceYear})
            </span>
            <p className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
              <CountUpNumber value={absenceCount} />
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
            <span className="text-[11px] text-slate-500 block">ملاحظات السلوك</span>
            <p className="text-xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
              <CountUpNumber value={behaviorNotes.length} />
            </p>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div
        role="tablist"
        aria-label="ملف الطالب"
        className="flex items-center gap-1 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 overflow-x-auto"
      >
        {(
          [
            { id: 'grades', label: 'الدرجات' },
            { id: 'homework', label: 'الواجبات' },
            { id: 'attendance', label: 'الغياب والحضور' },
            { id: 'behavior', label: 'السلوك' },
            { id: 'messages', label: 'الرسائل' },
            { id: 'schedule', label: 'الجدول' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            onClick={() => setSubTab(t.id)}
            className={`btn min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 flex-1 ${
              subTab === t.id
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <OriginExpandPanel transitionKey={`profile_${subTab}_${summary.student.id}`}>
        {subTab === 'grades' &&
          (grades.length === 0 ? (
            <EmptyState
              icon={<Award className="w-7 h-7" />}
              title="لا توجد درجات مرصودة بعد"
              description="ستظهر جميع درجات المواد هنا فور اعتمادها."
            />
          ) : (
            <div className="space-y-4">
              <GradesProgressChart grades={grades} />
              <div className="space-y-3">
                {grades.map((g, idx) => {
                  const pct = Math.round((g.score / g.maxScore) * 100);
                  return (
                    <div
                      key={g.id}
                      style={{ '--i': idx } as React.CSSProperties}
                      className="item rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
                            {g.subject} ·{' '}
                            <span className="text-slate-400 font-normal tabular-nums">
                              {formatArabicDate(g.date)}
                            </span>
                          </p>
                          <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                            {g.examType}
                          </h4>
                          {g.notes && (
                            <p className="text-xs text-slate-500 mt-0.5">{g.notes}</p>
                          )}
                        </div>
                        <div className="text-left shrink-0">
                          <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            <CountUpNumber
                              value={g.score}
                              decimals={g.score % 1 === 0 ? 0 : 1}
                            />{' '}
                            <span className="text-sm font-normal text-slate-400">
                              / {g.maxScore}
                            </span>
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-500">
                            {pct}%
                          </p>
                        </div>
                      </div>
                      <AnimatedProgressBar
                        percent={pct}
                        colorClass={
                          pct >= 75
                            ? 'bg-blue-600'
                            : pct >= 50
                              ? 'bg-amber-500'
                              : 'bg-rose-600'
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

        {subTab === 'homework' &&
          (homeworkRecords.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-7 h-7" />}
              title="لا توجد واجبات مسجلة بعد"
              description="سيظهر هنا سجل الواجبات وحالة إنجاز كل واجب (مسوّي أو غير مسوّي)."
            />
          ) : (
            <div className="space-y-3">
              {homeworkRecords.map((hw, idx) => {
                const badge =
                  hw.status === 'done'
                    ? {
                        label: 'مسوّي',
                        cls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
                        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                      }
                    : hw.status === 'missed'
                      ? {
                          label: 'غير مسوّي',
                          cls: 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800',
                          icon: <XCircle className="w-3.5 h-3.5" />,
                        }
                      : {
                          label: 'بانتظار المتابعة',
                          cls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
                          icon: <Clock className="w-3.5 h-3.5" />,
                        };

                return (
                  <div
                    key={hw.postId}
                    style={{ '--i': idx } as React.CSSProperties}
                    className="item rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
                        {hw.subject || 'الواجب المنزلي'}
                        {hw.dueDate ? ` · التسليم: ${formatBaghdadDate(hw.dueDate)}` : ''}
                      </p>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {hw.title}
                      </h4>
                      {hw.checkedAt && (
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          تاريخ المتابعة: {formatBaghdadDateTime(hw.checkedAt)}
                          {hw.checkedByName ? ` · ${hw.checkedByName}` : ''}
                        </p>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-xl border text-xs font-bold inline-flex items-center gap-1 shrink-0 ${badge.cls}`}
                    >
                      {badge.icon}
                      <span>{badge.label}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          ))}

        {subTab === 'attendance' && (
          <div className="space-y-4">
            {/* Highlighted Current-Year Absences Banner */}
            <div className="rounded-2xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-rose-800 dark:text-rose-200 inline-flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>
                    غائب {absenceCount} أيام هذه السنة ({absenceYear})
                  </span>
                </span>
                <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  توقيت بغداد (ميلادي)
                </span>
              </div>
              {absenceDates.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {absenceDates.map((d) => (
                    <span
                      key={d}
                      className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200 tabular-nums"
                    >
                      {formatBaghdadDate(d)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  سجل نظيف — لا توجد أي غيابات مسجلة في سنة {absenceYear}.
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>حاضر</span>
                </div>
                <p className="mt-2 text-2xl font-extrabold">
                  <CountUpNumber value={presentCount} />
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
                  <Clock className="w-4 h-4" />
                  <span>متأخر</span>
                </div>
                <p className="mt-2 text-2xl font-extrabold">
                  <CountUpNumber value={lateCount} />
                </p>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-400">
                  <XCircle className="w-4 h-4" />
                  <span>غائب ({absenceYear})</span>
                </div>
                <p className="mt-2 text-2xl font-extrabold">
                  <CountUpNumber value={absenceCount} />
                </p>
              </div>
            </div>

            {attendance.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-7 h-7" />}
                title="لا يوجد سجل حضور بعد"
                description="سيظهر هنا سجل الحضور والغياب اليومي."
              />
            ) : (
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm">
                {attendance.map((rec) => {
                  const statusInfo =
                    rec.status === 'present'
                      ? {
                          label: 'حاضر',
                          color: 'text-emerald-700 dark:text-emerald-400',
                          icon: <CheckCircle2 className="w-4 h-4" />,
                        }
                      : rec.status === 'late'
                        ? {
                            label: 'متأخر',
                            color: 'text-amber-700 dark:text-amber-400',
                            icon: <Clock className="w-4 h-4" />,
                          }
                        : {
                            label: 'غائب',
                            color: 'text-rose-700 dark:text-rose-400',
                            icon: <XCircle className="w-4 h-4" />,
                          };
                  return (
                    <div key={rec.id} className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold tabular-nums">
                          {formatBaghdadDate(rec.date)}
                        </p>
                        {rec.notes && (
                          <p className="text-xs text-slate-500 mt-0.5">{rec.notes}</p>
                        )}
                      </div>
                      <div
                        className={`inline-flex items-center gap-1.5 text-sm font-bold ${statusInfo.color}`}
                      >
                        {statusInfo.icon}
                        <span>{statusInfo.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {subTab === 'behavior' &&
          (behaviorNotes.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="w-7 h-7" />}
              title="لا توجد ملاحظات سلوكية"
              description="السجل السلوكي نظيف ولم تُسجل أي ملاحظات."
            />
          ) : (
            <div className="space-y-3">
              {behaviorNotes.map((b, idx) => (
                <div
                  key={b.id}
                  style={{ '--i': idx } as React.CSSProperties}
                  className="item rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-bold text-blue-600 dark:text-blue-400">{b.tag}</span>
                    <span className="tabular-nums">{formatArabicDate(b.date)}</span>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {b.note}
                  </p>
                  <p className="text-xs text-slate-400">بواسطة {b.authorName}</p>
                </div>
              ))}
            </div>
          ))}

        {subTab === 'messages' &&
          (messages.length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="w-7 h-7" />}
              title="لا توجد رسائل واردة"
              description="ستظهر هنا الرسائل الموجهة إليك من إدارة المدرسة."
            />
          ) : (
            <div className="space-y-3">
              {messages.map((m, idx) => (
                <div
                  key={m.id}
                  style={{ '--i': idx } as React.CSSProperties}
                  className="item rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-2"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-bold text-blue-600 dark:text-blue-400">
                      {m.senderName} (
                      {m.recipientType === 'parent' ? 'موجهة لولي الأمر' : 'موجهة للطالب'})
                    </span>
                    <span className="tabular-nums">{formatArabicDateTime(m.createdAt)}</span>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {m.body}
                  </p>
                </div>
              ))}
            </div>
          ))}

        {subTab === 'schedule' && (
          <div className="space-y-4">
            {summary.exams && summary.exams.length > 0 && (
              <div className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-4 space-y-2">
                <h3 className="text-sm font-bold text-blue-800 dark:text-blue-300 flex items-center gap-2">
                  <BookOpenCheck className="w-4 h-4" />
                  <span>الامتحانات القادمة لصفك</span>
                </h3>
                <div className="space-y-2">
                  {summary.exams.slice(0, 4).map((ex) => (
                    <div
                      key={ex.id}
                      className="rounded-xl bg-white dark:bg-slate-900 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {ex.subject} — {ex.title}
                        </p>
                        {ex.notes && <p className="text-slate-500 mt-0.5">{ex.notes}</p>}
                      </div>
                      <span
                        className="font-mono text-blue-600 dark:text-blue-400 font-bold shrink-0"
                        dir="ltr"
                      >
                        {ex.date} · {ex.time}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {schedules.length === 0 ? (
              <EmptyState
                icon={<CalendarDays className="w-7 h-7" />}
                title="لم يُضاف الجدول الأسبوعي بعد"
                description="ستظهر الحصص الأسبوعية لصفك فور اعتمادها."
              />
            ) : (
              <div className="space-y-3">
                {DAY_NAMES_AR.map((dayName, dayIdx) => {
                  const daySlots = schedules
                    .filter((s) => s.dayOfWeek === dayIdx)
                    .sort((a, b) => a.periodIndex - b.periodIndex);
                  if (daySlots.length === 0) return null;
                  return (
                    <div
                      key={dayName}
                      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm space-y-2.5"
                    >
                      <h3 className="text-sm font-bold text-blue-600 dark:text-blue-400">
                        {dayName}
                      </h3>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {daySlots.map((slot) => (
                          <div
                            key={slot.id}
                            className="py-2 flex items-center justify-between text-sm"
                          >
                            <div>
                              <p className="font-bold">
                                الحصة {slot.periodIndex}: {slot.subject}
                              </p>
                              <p className="text-xs text-slate-500">{slot.teacherName}</p>
                            </div>
                            <span
                              className="text-xs font-mono tabular-nums text-slate-500"
                              dir="ltr"
                            >
                              {slot.startTime} - {slot.endTime}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </OriginExpandPanel>

      <ReportCardPdfModal
        open={showPdfModal}
        data={summary}
        onClose={() => setShowPdfModal(false)}
      />
    </div>
  );
}
