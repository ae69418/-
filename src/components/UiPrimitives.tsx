import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  GraduationCap,
  Moon,
  Printer,
  Sun,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatBaghdadDate,
  formatBaghdadDateTime,
} from '../lib/baghdadDate.ts';
import { getAppScrollTop, useOriginDialog } from '../lib/originTransition.tsx';
import type { StudentFilePayload } from '../types/madrasati.ts';

export interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

export function SuccessCheckSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" opacity="0.25" />
      <path
        d="M7.5 12.5 L10.5 15.5 L16.5 9"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="check-path"
      />
    </svg>
  );
}

export function SplashIntro({ onDone }: { onDone: () => void }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      onDone();
      return;
    }
    const fadeTimer = window.setTimeout(() => setExiting(true), 1450);
    const doneTimer = window.setTimeout(() => onDone(), 1780);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-[70] bg-gradient-to-b from-blue-600 via-blue-700 to-slate-900 text-white flex flex-col items-center justify-center p-6 no-print ${
        exiting ? 'splash-fade-out pointer-events-none' : ''
      }`}
      aria-label="مدرستي"
    >
      <div className="splash-emblem flex flex-col items-center gap-4 text-center">
        <div className="w-24 h-24 rounded-3xl bg-white/95 p-1.5 shadow-2xl border border-white/40 overflow-hidden">
          <img
            src="/src/assets/images/school_emblem_icon_1797298603715.jpg"
            alt="شعار مدرستي"
            className="w-full h-full object-cover rounded-2xl"
          />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight">مدرستي</h1>
          <p className="text-xs sm:text-sm font-semibold text-blue-100/90">
            منظومة الإدارة المدرسية والدرجات والأقساط
          </p>
        </div>
        <div className="mt-2 w-10 h-1 rounded-full bg-white/40 overflow-hidden">
          <div className="h-full w-full bg-white rounded-full animate-pulse" />
        </div>
      </div>
    </div>
  );
}

export function SuccessCheckOverlay({
  visible,
  label = 'تم الحفظ بنجاح',
}: {
  visible: boolean;
  label?: string;
}) {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[65] pointer-events-none flex items-center justify-center p-4 no-print"
    >
      <div className="origin-modal-enter rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-emerald-200 dark:border-emerald-800 shadow-2xl px-6 py-5 flex flex-col items-center gap-2.5 text-emerald-700 dark:text-emerald-300">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/80 flex items-center justify-center">
          <SuccessCheckSvg className="w-9 h-9 text-emerald-600 dark:text-emerald-400" />
        </div>
        <span className="text-sm font-extrabold">{label}</span>
      </div>
    </div>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const isSuccess = toast.type === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-4 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-md z-50 toast no-print"
    >
      <div
        className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 shadow-lg border ${
          isSuccess
            ? 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
            : 'bg-rose-50 dark:bg-rose-950/95 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100 shake'
        }`}
      >
        <div className="flex items-center gap-2.5 text-sm font-semibold">
          {isSuccess ? (
            <SuccessCheckSvg className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <XCircle className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" />
          )}
          <span>{toast.text}</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق التنبيه"
          className="btn min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function CountUpNumber({
  value,
  decimals = 0,
  className = '',
}: {
  value: number;
  decimals?: number;
  className?: string;
}) {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [display, setDisplay] = useState(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const duration = 680;
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [prefersReduced, value]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString('en-US');

  return <span className={`tabular-nums font-mono ${className}`}>{formatted}</span>;
}

export function AnimatedProgressBar({
  percent,
  colorClass = 'bg-blue-600',
}: {
  percent: number;
  colorClass?: string;
}) {
  const [ratio, setRatio] = useState(0);
  const clamped = Math.max(0, Math.min(100, percent));

  useEffect(() => {
    const t = requestAnimationFrame(() => setRatio(clamped / 100));
    return () => cancelAnimationFrame(t);
  }, [clamped]);

  return (
    <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
      <div
        className={`w-full h-full rounded-full progress-fill ${colorClass}`}
        style={{ transform: `scaleX(${ratio})` }}
      />
    </div>
  );
}

export function BottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const { rendered, closing, style, requestClose } = useOriginDialog(open, onClose);

  if (!rendered) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    const el = sheetScrollRef.current;
    if (el && el.scrollTop > 4) {
      startYRef.current = null;
      return;
    }
    startYRef.current = e.touches[0].clientY;
    setDragging(true);
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null) return;
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 0) setDragY(delta);
  };
  const handleTouchEnd = () => {
    setDragging(false);
    if (dragY > 88) {
      setDragY(0);
      requestClose();
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  };

  const backdropAlpha = dragY > 0 ? Math.max(0.12, 0.42 * (1 - dragY / 280)) : undefined;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 no-print ${
        closing ? 'backdrop-exit' : 'backdrop'
      }`}
      style={
        backdropAlpha !== undefined
          ? { backgroundColor: `rgba(15, 23, 42, ${backdropAlpha.toFixed(2)})` }
          : undefined
      }
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={sheetScrollRef}
        className={`w-full sm:max-w-lg max-h-[90vh] overflow-y-auto overscroll-y-contain bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl sm:rounded-3xl p-5 sm:p-6 space-y-4 ${
          closing ? 'sheet-exit' : 'sheet'
        }`}
        style={{
          ...style,
          transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
          transition: dragging ? 'none' : 'transform .22s var(--ease)',
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="w-11 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden cursor-grab" />
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <button
            type="button"
            onClick={requestClose}
            aria-label="إغلاق"
            className="btn min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PullToRefreshContainer({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [pullDist, setPullDist] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const startY = useRef<number | null>(null);
  const isTracking = useRef(false);

  const onTouchStart = (e: React.TouchEvent) => {
    if (getAppScrollTop() <= 2 && !refreshing && e.touches.length === 1) {
      startY.current = e.touches[0].clientY;
      isTracking.current = true;
    } else {
      startY.current = null;
      isTracking.current = false;
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!isTracking.current || startY.current === null || refreshing) return;
    if (getAppScrollTop() > 2) {
      startY.current = null;
      isTracking.current = false;
      setPullDist(0);
      return;
    }
    const diff = e.touches[0].clientY - startY.current;
    if (diff > 6) {
      // Smooth rubber-band damping
      const damped = Math.min(82, Math.pow(diff, 0.85) * 0.72);
      setPullDist(damped);
    } else if (diff < 0) {
      setPullDist(0);
    }
  };
  const onTouchEnd = async () => {
    isTracking.current = false;
    startY.current = null;
    if (pullDist >= 52 && !refreshing) {
      setRefreshing(true);
      setPullDist(48);
      try {
        await onRefresh();
        setJustDone(true);
        window.setTimeout(() => setJustDone(false), 750);
      } finally {
        setRefreshing(false);
        setPullDist(0);
      }
    } else {
      setPullDist(0);
    }
  };

  const progress = Math.min(1, pullDist / 56);
  const circumference = 2 * Math.PI * 9;
  const strokeDashoffset = circumference * (1 - progress);
  const showIndicator = pullDist > 10 || refreshing || justDone;

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className="relative"
    >
      <div
        className="overflow-hidden flex items-center justify-center no-print"
        style={{
          height: showIndicator ? (refreshing || justDone ? 46 : Math.round(pullDist * 0.65)) : 0,
          opacity: showIndicator ? 1 : 0,
          transition: isTracking.current ? 'none' : 'height .24s var(--ease), opacity .2s var(--ease)',
        }}
      >
        <div className="inline-flex items-center gap-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 shadow-sm text-xs font-bold text-blue-600 dark:text-blue-400">
          {justDone ? (
            <>
              <SuccessCheckSvg className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-emerald-700 dark:text-emerald-300">تم تحديث البيانات</span>
            </>
          ) : (
            <>
              <svg
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                style={{
                  transform: refreshing ? undefined : `rotate(${Math.round(progress * 270)}deg)`,
                }}
              >
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  strokeOpacity="0.2"
                  strokeWidth="2.5"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={refreshing ? circumference * 0.35 : strokeDashoffset}
                />
              </svg>
              <span>
                {refreshing
                  ? 'جاري المزامنة والتحديث...'
                  : pullDist >= 52
                    ? 'أفلت للتحديث'
                    : 'اسحب للتحديث'}
              </span>
            </>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  destructive = true,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { rendered, closing, style, requestClose } = useOriginDialog(open, onCancel);
  if (!rendered) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 no-print ${
        closing ? 'backdrop-exit' : 'backdrop'
      }`}
      role="dialog"
      aria-modal="true"
    >
      <div
        style={style}
        className={`w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl rounded-3xl ${
          closing ? 'origin-modal-exit' : 'origin-modal-enter'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              destructive
                ? 'bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400'
                : 'bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={requestClose}
            className="btn min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-300"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`btn min-h-[48px] px-5 rounded-xl text-sm font-semibold text-white disabled:opacity-60 ${
              destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {loading ? 'جاري التنفيذ...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-8 text-center shadow-sm page">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn mt-5 min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function SkeletonFeed() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="جاري التحميل">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[1, 2, 3].map((k) => (
          <div
            key={k}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
          >
            <div className="skeleton h-3 w-16" />
            <div className="skeleton h-6 w-20" />
          </div>
        ))}
      </div>
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
        >
          <div className="skeleton h-3.5 w-36" />
          <div className="skeleton h-5 w-3/4" />
          <div className="skeleton h-3.5 w-full" />
          <div className="skeleton h-3.5 w-5/6" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonWorkspaceShell() {
  return (
    <div
      className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 space-y-5"
      aria-busy="true"
      aria-label="جاري استعادة جلستك"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="skeleton w-9 h-9 rounded-xl" />
          <div className="skeleton h-5 w-32" />
        </div>
        <div className="skeleton h-10 w-24 rounded-xl" />
      </div>
      <div className="max-w-7xl mx-auto">
        <SkeletonFeed />
      </div>
    </div>
  );
}

export function ThemeToggleButton({
  darkMode,
  onToggle,
}: {
  darkMode: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={darkMode ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الليلي'}
      className="btn min-h-[48px] min-w-[48px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap shrink-0"
    >
      {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-600" />}
      <span className="hidden sm:inline">{darkMode ? 'فاتح' : 'ليلي'}</span>
    </button>
  );
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  onClick,
}: {
  src: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-blue-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400 p-4 ${className}`}
      >
        <GraduationCap className="w-7 h-7 text-blue-600 dark:text-blue-400" />
        <span className="text-xs font-medium text-center">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      onClick={onClick}
      className={className}
    />
  );
}

export function ReportCardPdfModal({
  open,
  data,
  onClose,
}: {
  open: boolean;
  data: StudentFilePayload | null;
  onClose: () => void;
}) {
  const { rendered, closing, style, requestClose } = useOriginDialog(
    Boolean(open && data),
    onClose,
  );
  if (!rendered || !data) return null;

  const { student, grades, absenceCount, absenceDates, behaviorNotes } = data;
  const totalScore = grades.reduce((acc, g) => acc + g.score, 0);
  const totalMax = grades.reduce((acc, g) => acc + g.maxScore, 0);
  const avgPct = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto ${
        closing ? 'backdrop-exit' : 'backdrop'
      }`}
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        style={style}
        className={`w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 print-only-card ${
          closing ? 'origin-modal-exit' : 'origin-modal-enter'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <ImageWithFallback
              src="/src/assets/images/school_emblem_icon_1797298603715.jpg"
              alt="شعار المدرسة"
              className="w-12 h-12 rounded-xl object-cover shrink-0"
            />
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                كشف الدرجات والتقويم الدراسي
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {student.schoolName || 'مدرستي'} · {formatArabicDate(new Date().toISOString())}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn min-h-[48px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>حفظ / طباعة PDF</span>
            </button>
            <button
              type="button"
              onClick={requestClose}
              aria-label="إغلاق"
              className="btn min-h-[48px] min-w-[48px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4">
          <div>
            <span className="text-xs text-slate-500 block">اسم الطالب</span>
            <span className="font-bold">{student.name.replace('ولي أمر: ', '')}</span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">الرقم الطلابي</span>
            <span className="font-mono font-bold tabular-nums">{student.studentNumber || '—'}</span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">الصف والشعبة</span>
            <span className="font-bold">
              {student.className} - {student.sectionName}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">المعدل العام</span>
            <span className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
              {avgPct}%
            </span>
          </div>
        </div>

        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">
            الدرجات المسجلة
          </h4>
          {grades.length === 0 ? (
            <p className="text-sm text-slate-500">لا توجد درجات مرصودة بعد.</p>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <table className="w-full text-sm text-right">
                <thead className="bg-slate-50 dark:bg-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">المادة</th>
                    <th className="py-2.5 px-3">التقييم</th>
                    <th className="py-2.5 px-3">الدرجة</th>
                    <th className="py-2.5 px-3">النسبة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {grades.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2.5 px-3 font-semibold">{g.subject}</td>
                      <td className="py-2.5 px-3 text-slate-500">{g.examType}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {g.score} / {g.maxScore}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {Math.round((g.score / g.maxScore) * 100)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
            <span className="text-xs text-slate-500 block">ملخص الغياب</span>
            <span className="text-base font-bold font-mono tabular-nums block">
              {absenceCount} أيام غياب
            </span>
            {absenceDates.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                التواريخ: {absenceDates.slice(0, 6).map(formatArabicDate).join(' · ')}
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
            <span className="text-xs text-slate-500 block">السلوك والملاحظات</span>
            {behaviorNotes.length === 0 ? (
              <span className="text-sm font-semibold">سلوك منضبط</span>
            ) : (
              <div className="space-y-1">
                {behaviorNotes.slice(0, 3).map((b) => (
                  <p key={b.id} className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    <span className="font-bold">{b.tag}:</span> {b.note}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('07') && digits.length === 11) {
    digits = `964${digits.slice(1)}`;
  } else if (digits.startsWith('05') && digits.length === 10) {
    digits = `966${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildSmsUrl(phone: string | undefined, message: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return null;
  return `sms:${digits}?body=${encodeURIComponent(message)}`;
}

export function formatArabicDate(isoOrYmd: string): string {
  return formatBaghdadDate(isoOrYmd);
}

export function formatArabicDateTime(iso: string): string {
  return formatBaghdadDateTime(iso);
}

export const DAY_NAMES_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];

export function roleLabelAr(role: string): string {
  switch (role) {
    case 'platform_admin':
      return 'مدير المنصة';
    case 'school_admin':
      return 'إدارة المدرسة';
    case 'teacher':
      return 'معلم';
    case 'student':
      return 'طالب';
    case 'parent':
      return 'ولي أمر (قراءة فقط)';
    default:
      return role;
  }
}
