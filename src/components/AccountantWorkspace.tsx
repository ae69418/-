import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileDown,
  Layers,
  Lock,
  MessageCircle,
  Percent,
  Plus,
  Printer,
  Receipt,
  Search,
  Share2,
  Trash2,
  Wallet,
} from 'lucide-react';
import schoolEmblemUrl from '../assets/images/school_emblem_icon_1797298603715.jpg';
import { apiRequest } from '../lib/api.ts';
import {
  formatBaghdadDate,
  formatBaghdadDateTime,
  getBaghdadTodayYmd,
} from '../lib/baghdadDate.ts';
import { getClassColorTheme } from '../lib/classColors.ts';
import {
  buildReceiptShareText,
  downloadReceiptPdf,
  generateReceiptPdfBlob,
  type ReceiptPdfPayload,
} from '../lib/receiptPdf.ts';
import {
  formatThousands,
  numberToArabicIraqiDinar,
  parseAmountInput,
  sanitizeDigitsInput,
} from '../lib/tafqeet.ts';
import type {
  SchoolClass,
  TuitionDiscount,
  TuitionPayment,
  TuitionStudentSummary,
} from '../types/madrasati.ts';
import {
  OriginExpandPanel,
  useOriginBackTransition,
  useOriginDialog,
} from '../lib/originTransition.tsx';
import {
  AnimatedProgressBar,
  ConfirmModal,
  CountUpNumber,
  EmptyState,
  SkeletonFeed,
  SuccessCheckOverlay,
  buildWhatsAppUrl,
} from './UiPrimitives.tsx';

interface ReceiptTarget {
  studentName: string;
  studentNumber?: string;
  parentPhone?: string;
  className?: string;
  sectionName?: string;
  remainingAfter: number;
  payment: TuitionPayment;
}

type StudentOperationRow =
  | {
      kind: 'payment';
      id: string;
      amount: number;
      remainingAfter: number;
      createdAt: string;
      recordedByName: string;
      method: 'cash' | 'transfer' | 'card';
      notes?: string;
      receiptNumber?: number;
      payment: TuitionPayment;
    }
  | {
      kind: 'discount';
      id: string;
      amount: number;
      remainingAfter: number;
      createdAt: string;
      recordedByName: string;
      reason?: string;
      discount: TuitionDiscount;
    };

function methodLabel(method: 'cash' | 'transfer' | 'card'): string {
  if (method === 'cash') return 'نقدي';
  if (method === 'transfer') return 'تحويل بنكي';
  return 'بطاقة / شبكة';
}

function AmountInputWithTafqeet({
  label,
  value,
  onChange,
  placeholder = '0',
  inputClassName = 'bg-slate-50 dark:bg-slate-800',
  accent = 'emerald',
  disabled = false,
}: {
  label?: string;
  value: string;
  onChange: (cleanDigits: string) => void;
  placeholder?: string;
  inputClassName?: string;
  accent?: 'emerald' | 'blue' | 'violet';
  disabled?: boolean;
}) {
  const numeric = parseAmountInput(value);
  const words = numeric > 0 ? numberToArabicIraqiDinar(numeric) : '';
  const helperStyles =
    accent === 'violet'
      ? 'bg-violet-50/80 dark:bg-violet-950/30 border-violet-200 dark:border-violet-900/60 text-violet-800 dark:text-violet-200'
      : accent === 'blue'
        ? 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60 text-blue-800 dark:text-blue-200'
        : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200';

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
          {label}
        </label>
      )}
      <input
        type="text"
        inputMode="numeric"
        dir="ltr"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(sanitizeDigitsInput(e.target.value))}
        placeholder={placeholder}
        className={`w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 font-mono font-bold tabular-nums text-left disabled:opacity-60 ${inputClassName}`}
      />
      {numeric > 0 && words && (
        <div
          aria-live="polite"
          className={`rounded-xl border px-3 py-1.5 text-xs leading-relaxed ${helperStyles}`}
        >
          <span className="font-mono font-extrabold tabular-nums" dir="ltr">
            {formatThousands(numeric)}
          </span>
          <span className="mx-1.5 opacity-60">—</span>
          <span className="font-bold">{words}</span>
        </div>
      )}
    </div>
  );
}

export function SchoolAccountingWorkspace({
  schoolName = 'المدرسة',
  classes,
  summaries,
  loading,
  onReload,
  onNotify,
}: {
  schoolName?: string;
  classes: SchoolClass[];
  summaries: TuitionStudentSummary[];
  loading: boolean;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'students' | 'ledger'>('students');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'remaining' | 'paid'>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

  // Class-level one-time tuition panel
  const [showClassFeesPanel, setShowClassFeesPanel] = useState(false);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [classFeeInput, setClassFeeInput] = useState('1000000');
  const [classDueDate, setClassDueDate] = useState('');
  const [classFeeNotes, setClassFeeNotes] = useState('');
  const [savingClassFee, setSavingClassFee] = useState(false);

  // Add Discount state
  const [discountInput, setDiscountInput] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const discountInFlightRef = useRef(false);

  // Add Payment state
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => getBaghdadTodayYmd());
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer' | 'card'>('cash');
  const [payNotes, setPayNotes] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [showPaymentSuccess, setShowPaymentSuccess] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const paymentInFlightRef = useRef(false);

  // Ledger filter + Receipt Modal + PDF/Share state + Delete confirm
  const [ledgerMethodFilter, setLedgerMethodFilter] = useState<'all' | 'cash' | 'transfer' | 'card'>('all');
  const [receiptModal, setReceiptModal] = useState<ReceiptTarget | null>(null);
  const lastReceiptRef = useRef<ReceiptTarget | null>(null);
  if (receiptModal) {
    lastReceiptRef.current = receiptModal;
  }
  const receiptDialog = useOriginDialog(Boolean(receiptModal), () => setReceiptModal(null));
  const [exportingPdf, setExportingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'payment' | 'discount';
    id: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { closing, openWithScrollSave, closeWithReverse } = useOriginBackTransition('tuition_list');

  const selectedItem = useMemo(
    () => summaries.find((s) => s.student.id === selectedStudentId) || null,
    [summaries, selectedStudentId],
  );

  const openStudentTuition = (item: TuitionStudentSummary) => {
    setSelectedStudentId(item.student.id);
    setPayAmount(item.remainingAmount > 0 ? String(item.remainingAmount) : '');
    setPayDate(getBaghdadTodayYmd());
    setPayNotes('');
    setPaymentError(null);
    setDiscountInput('');
    setDiscountReason('');
    setDiscountError(null);
  };

  const totals = useMemo(() => {
    const agg = summaries.reduce(
      (acc, item) => {
        const remaining = Math.max(0, item.totalFee - item.paidAmount - item.discountAmount);
        acc.totalFee += item.totalFee;
        acc.discounts += item.discountAmount || 0;
        acc.paid += item.paidAmount;
        acc.remaining += remaining;
        if (item.isOverdue) acc.overdueCount += 1;
        return acc;
      },
      {
        totalFee: 0,
        discounts: 0,
        paid: 0,
        remaining: 0,
        overdueCount: 0,
      },
    );
    const settled = agg.paid + agg.discounts;
    const rate = agg.totalFee > 0 ? Math.min(100, Math.round((settled / agg.totalFee) * 100)) : 0;
    return { ...agg, rate };
  }, [summaries]);

  const filterCounts = useMemo(() => {
    const classScoped =
      classFilter === 'all'
        ? summaries
        : summaries.filter((item) => item.student.classId === classFilter);
    const all = classScoped.length;
    const remaining = classScoped.filter((item) => item.remainingAmount > 0).length;
    const paid = classScoped.filter((item) => item.remainingAmount === 0).length;
    return { all, remaining, paid };
  }, [summaries, classFilter]);

  const classBreakdown = useMemo(() => {
    return classes.map((cls, idx) => {
      const items = summaries.filter((s) => s.student.classId === cls.id);
      const total = items.reduce((a, s) => a + s.totalFee, 0);
      const settled = items.reduce((a, s) => a + s.paidAmount + s.discountAmount, 0);
      const paid = items.reduce((a, s) => a + s.paidAmount, 0);
      const remaining = items.reduce((a, s) => a + s.remainingAmount, 0);
      const pct = total > 0 ? Math.min(100, Math.round((settled / total) * 100)) : 0;
      return {
        cls,
        theme: getClassColorTheme(cls.color, idx),
        count: items.length,
        paid,
        remaining,
        pct,
      };
    });
  }, [classes, summaries]);

  const allLedgerPayments = useMemo(() => {
    const list: Array<{
      payment: TuitionPayment;
      studentName: string;
      studentNumber?: string;
      parentPhone?: string;
      className?: string;
      sectionName?: string;
      remainingAfter: number;
    }> = [];
    for (const s of summaries) {
      for (const p of s.payments) {
        if (ledgerMethodFilter !== 'all' && p.method !== ledgerMethodFilter) continue;
        list.push({
          payment: p,
          studentName: s.student.name,
          studentNumber: s.student.studentNumber,
          parentPhone: s.student.parentPhone,
          className: s.student.className,
          sectionName: s.student.sectionName,
          remainingAfter:
            typeof p.remainingAfter === 'number' ? p.remainingAfter : s.remainingAmount,
        });
      }
    }
    return list.sort(
      (a, b) =>
        b.payment.createdAt.localeCompare(a.payment.createdAt) ||
        b.payment.date.localeCompare(a.payment.date),
    );
  }, [summaries, ledgerMethodFilter]);

  const selectedOperations = useMemo<StudentOperationRow[]>(() => {
    if (!selectedItem) return [];
    const ops: StudentOperationRow[] = [
      ...selectedItem.payments.map((p) => ({
        kind: 'payment' as const,
        id: p.id,
        amount: p.amount,
        remainingAfter:
          typeof p.remainingAfter === 'number'
            ? p.remainingAfter
            : selectedItem.remainingAmount,
        createdAt: p.createdAt || p.date,
        recordedByName: p.recordedByName,
        method: p.method,
        notes: p.notes,
        receiptNumber: p.receiptNumber,
        payment: p,
      })),
      ...(selectedItem.discounts || []).map((d) => ({
        kind: 'discount' as const,
        id: d.id,
        amount: d.amount,
        remainingAfter: d.remainingAfter,
        createdAt: d.createdAt,
        recordedByName: d.recordedByName,
        reason: d.reason,
        discount: d,
      })),
    ];
    return ops.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [selectedItem]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaries.filter((item) => {
      if (classFilter !== 'all' && item.student.classId !== classFilter) return false;
      if (statusFilter === 'remaining' && item.remainingAmount <= 0) return false;
      if (statusFilter === 'paid' && item.remainingAmount !== 0) return false;
      if (!q) return true;
      return (
        item.student.name.toLowerCase().includes(q) ||
        (item.student.studentNumber || '').toLowerCase().includes(q) ||
        (item.student.parentPhone || '').includes(q)
      );
    });
  }, [summaries, classFilter, statusFilter, search]);

  const handleSaveClassFee = async (e: React.FormEvent, cls: SchoolClass) => {
    e.preventDefault();
    if (typeof cls.annualFee === 'number' || cls.feeLockedAt) {
      onNotify('error', 'تم تحديد القسط لهذا الصف مسبقاً ولا يمكن تعديله أو إضافة قسط آخر.');
      return;
    }
    const val = parseAmountInput(classFeeInput);
    if (classFeeInput.trim() === '' || !Number.isInteger(val) || val <= 0) {
      onNotify('error', 'يرجى إدخال قيمة القسط السنوي كرقم صحيح أكبر من الصفر.');
      return;
    }
    setSavingClassFee(true);
    try {
      const res = await apiRequest<{ updatedCount: number; className: string }>(
        '/api/school/tuition/class-fee',
        {
          method: 'POST',
          body: JSON.stringify({
            classId: cls.id,
            totalFee: val,
            dueDate: classDueDate.trim() || undefined,
            notes: classFeeNotes.trim() || undefined,
          }),
        },
      );
      onNotify(
        'success',
        `تم تثبيت القسط (${formatThousands(val)} دينار عراقي) لصف ${res.className} وتطبيقه على ${res.updatedCount} طالب.`,
      );
      setEditingClassId(null);
      setClassFeeInput('1000000');
      setClassDueDate('');
      setClassFeeNotes('');
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحديد قسط الصف.');
    } finally {
      setSavingClassFee(false);
    }
  };

  const handleAddDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || discountInFlightRef.current || savingDiscount) return;
    setDiscountError(null);

    const remaining = Math.max(
      0,
      selectedItem.totalFee - selectedItem.paidAmount - selectedItem.discountAmount,
    );
    if (remaining <= 0) {
      const msg = 'الطالب أكمل القسط، لا يوجد مبلغ متبقي';
      setDiscountError(msg);
      onNotify('error', msg);
      return;
    }

    const amt = parseAmountInput(discountInput);
    if (discountInput.trim() === '' || !Number.isInteger(amt) || amt <= 0) {
      const msg = 'يرجى إدخال مبلغ صحيح أكبر من الصفر.';
      setDiscountError(msg);
      onNotify('error', msg);
      return;
    }

    if (amt > remaining) {
      const msg = `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${formatThousands(remaining)} دينار`;
      setDiscountError(msg);
      onNotify('error', msg);
      return;
    }

    discountInFlightRef.current = true;
    setSavingDiscount(true);
    try {
      const res = await apiRequest<{ discount: TuitionDiscount; remainingAfter: number }>(
        `/api/school/tuition/${selectedItem.student.id}/discounts`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: amt,
            reason: discountReason.trim() || undefined,
          }),
        },
      );
      setDiscountInput('');
      setDiscountReason('');
      setDiscountError(null);
      onNotify(
        'success',
        res.remainingAfter === 0
          ? 'تم تسجيل الخصم وإكمال القسط بالكامل.'
          : `تم تسجيل الخصم (${formatThousands(amt)} د.ع). المتبقي: ${formatThousands(res.remainingAfter)} د.ع.`,
      );
      await onReload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الخصم.';
      setDiscountError(msg);
      onNotify('error', msg);
      await onReload();
    } finally {
      discountInFlightRef.current = false;
      setSavingDiscount(false);
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || paymentInFlightRef.current || savingPayment) return;
    setPaymentError(null);

    const remaining = Math.max(
      0,
      selectedItem.totalFee - selectedItem.paidAmount - selectedItem.discountAmount,
    );
    if (remaining <= 0) {
      const msg = 'الطالب أكمل القسط، لا يوجد مبلغ متبقي';
      setPaymentError(msg);
      onNotify('error', msg);
      return;
    }

    const amt = parseAmountInput(payAmount);
    if (payAmount.trim() === '' || !Number.isInteger(amt) || amt <= 0) {
      const msg = 'يرجى إدخال مبلغ صحيح أكبر من الصفر.';
      setPaymentError(msg);
      onNotify('error', msg);
      return;
    }

    if (amt > remaining) {
      const msg = `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${formatThousands(remaining)} دينار`;
      setPaymentError(msg);
      onNotify('error', msg);
      return;
    }

    paymentInFlightRef.current = true;
    setSavingPayment(true);
    try {
      const res = await apiRequest<{ payment: TuitionPayment; remainingAfter: number }>(
        `/api/school/tuition/${selectedItem.student.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: amt,
            date: payDate || getBaghdadTodayYmd(),
            method: payMethod,
            notes: payNotes.trim() || undefined,
          }),
        },
      );
      setPayAmount('');
      setPayNotes('');
      setPaymentError(null);
      setShowPaymentSuccess(true);
      window.setTimeout(() => setShowPaymentSuccess(false), 1100);
      onNotify('success', 'تم تسجيل الدفعة وإصدار وصل القبض بنجاح.');
      await onReload();
      setReceiptModal({
        studentName: selectedItem.student.name,
        studentNumber: selectedItem.student.studentNumber,
        parentPhone: selectedItem.student.parentPhone,
        className: selectedItem.student.className,
        sectionName: selectedItem.student.sectionName,
        remainingAfter: res.remainingAfter,
        payment: res.payment,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدفعة.';
      setPaymentError(msg);
      onNotify('error', msg);
      await onReload();
    } finally {
      paymentInFlightRef.current = false;
      setSavingPayment(false);
    }
  };

  const handleDeleteOperation = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'payment') {
        await apiRequest(`/api/school/tuition/payments/${deleteTarget.id}`, {
          method: 'DELETE',
        });
        onNotify('success', 'تم حذف الدفعة وإعادة احتساب المتبقي.');
      } else {
        await apiRequest(`/api/school/tuition/discounts/${deleteTarget.id}`, {
          method: 'DELETE',
        });
        onNotify('success', 'تم حذف الخصم وإعادة احتساب المتبقي.');
      }
      setDeleteTarget(null);
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حذف العملية.');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'اسم الطالب',
      'الرقم الطلابي',
      'الصف',
      'الشعبة',
      'القسط الكلي',
      'مجموع الدفعات',
      'مجموع الخصومات',
      'المتبقي',
      'تاريخ الاستحقاق',
      'الحالة',
    ];
    const rows = summaries.map((s) => [
      s.student.name,
      s.student.studentNumber || '',
      s.student.className || '',
      s.student.sectionName || '',
      String(s.totalFee),
      String(s.paidAmount),
      String(s.discountAmount),
      String(s.remainingAmount),
      s.dueDate ? formatBaghdadDate(s.dueDate) : '',
      s.remainingAmount === 0
        ? 'أكمل القسط'
        : s.isOverdue
          ? 'متأخر السداد'
          : 'لم يكمل',
    ]);
    const csv =
      '\uFEFF' +
      [header, ...rows]
        .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `تقرير_الأقساط_${getBaghdadTodayYmd()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('success', 'تم تصدير التقرير المالي بصيغة CSV/Excel.');
  };

  const buildPdfPayload = (target: ReceiptTarget): ReceiptPdfPayload => ({
    schoolName,
    schoolLogoUrl: schoolEmblemUrl,
    receiptNumber: target.payment.receiptNumber ?? target.payment.id.toUpperCase(),
    dateIso: target.payment.createdAt || target.payment.date,
    studentName: target.studentName,
    studentNumber: target.studentNumber,
    className: target.className,
    sectionName: target.sectionName,
    paidAmount: target.payment.amount,
    remainingAfter: target.remainingAfter,
    methodLabel: methodLabel(target.payment.method),
    notes: target.payment.notes,
    recordedByName: target.payment.recordedByName,
    receiptTitle: 'وصل قبض',
  });

  const handleDownloadPdf = async (target: ReceiptTarget) => {
    setExportingPdf(true);
    try {
      const fileName = await downloadReceiptPdf(buildPdfPayload(target));
      onNotify('success', `تم تحميل ملف الوصل (${fileName}) بنجاح.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleNativeSharePdf = async (target: ReceiptTarget) => {
    setSharingPdf(true);
    try {
      const payload = buildPdfPayload(target);
      const text = buildReceiptShareText(payload);
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const { blob, fileName } = await generateReceiptPdfBlob(payload);
        const file = new File([blob], fileName, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `وصل قبض #${payload.receiptNumber} - ${payload.studentName}`,
            text,
            files: [file],
          });
          return;
        }
        await navigator.share({
          title: `وصل قبض #${payload.receiptNumber} - ${payload.studentName}`,
          text,
        });
        return;
      }
      await downloadReceiptPdf(payload);
      onNotify('success', 'تم تحميل ملف PDF، يمكنك مشاركته الآن عبر واتساب أو البريد.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify('error', err instanceof Error ? err.message : 'تعذر مشاركة الوصل.');
    } finally {
      setSharingPdf(false);
    }
  };

  if (loading) return <SkeletonFeed />;

  const renderReceiptModal = () => {
    const activeReceipt = receiptModal || lastReceiptRef.current;
    if (!receiptDialog.rendered || !activeReceipt) return null;
    const payload = buildPdfPayload(activeReceipt);
    const receiptNo = payload.receiptNumber;
    const baghdadDateTime = formatBaghdadDateTime(payload.dateIso);
    const amountWords = numberToArabicIraqiDinar(activeReceipt.payment.amount);
    const waShareText = buildReceiptShareText(payload);
    const waDirectUrl =
      buildWhatsAppUrl(activeReceipt.parentPhone, waShareText) ||
      `https://wa.me/?text=${encodeURIComponent(waShareText)}`;

    return (
      <div
        className={`fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto ${
          receiptDialog.closing ? 'backdrop-exit' : 'backdrop'
        }`}
        onClick={receiptDialog.requestClose}
      >
        <div
          style={receiptDialog.style}
          className={`print-only-card w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 shadow-2xl space-y-4 my-auto ${
            receiptDialog.closing ? 'origin-modal-exit' : 'origin-modal-enter'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Center: School Logo + Large Prominent School Name + "وصل قبض" */}
          <div className="text-center space-y-2 border-b border-slate-200 dark:border-slate-800 pb-4">
            <img
              src={schoolEmblemUrl}
              alt={schoolName}
              loading="lazy"
              decoding="async"
              className="w-16 h-16 rounded-full object-cover mx-auto border-2 border-blue-100 dark:border-slate-700 shadow-sm"
            />
            <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {schoolName}
            </h3>
            <div className="inline-block px-5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-base font-extrabold">
              وصل قبض
            </div>
          </div>

          {/* Receipt Number + Baghdad Gregorian Date & Time */}
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-extrabold text-slate-800 dark:text-slate-100" dir="ltr">
              #{receiptNo}
            </span>
            <span className="font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {baghdadDateTime}
            </span>
          </div>

          {/* Single Horizontal Row: اسم الطالب | المبلغ المدفوع | المتبقي عليه */}
          <div className="grid grid-cols-3 rounded-2xl border border-slate-300 dark:border-slate-700 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-700 overflow-hidden text-center">
            <div className="p-2.5 sm:p-3 bg-white dark:bg-slate-900">
              <span className="block text-[11px] font-bold text-slate-500">اسم الطالب</span>
              <span className="block text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-1 break-words">
                {activeReceipt.studentName}
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-emerald-50/40 dark:bg-emerald-950/20">
              <span className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                المبلغ المدفوع
              </span>
              <span className="block font-mono text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                {formatThousands(activeReceipt.payment.amount)} د.ع
              </span>
            </div>
            <div className="p-2.5 sm:p-3 bg-rose-50/40 dark:bg-rose-950/20">
              <span className="block text-[11px] font-bold text-rose-700 dark:text-rose-400">
                المتبقي عليه
              </span>
              <span
                className={`block font-mono text-xs sm:text-sm font-extrabold mt-1 tabular-nums ${
                  activeReceipt.remainingAfter > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatThousands(activeReceipt.remainingAfter)} د.ع
              </span>
            </div>
          </div>

          {/* Digits + Arabic Tafqeet Box */}
          <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 p-3 space-y-1">
            <span className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
              المبلغ بالأرقام والحروف:
            </span>
            <p className="text-xs sm:text-sm font-extrabold text-emerald-900 dark:text-emerald-100 leading-relaxed">
              <span className="font-mono tabular-nums" dir="ltr">
                {formatThousands(activeReceipt.payment.amount)}
              </span>{' '}
              دينار عراقي{amountWords ? ` — ${amountWords}` : ''}
            </p>
          </div>

          {/* Details */}
          <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 px-1">
            <div className="flex justify-between">
              <span className="text-slate-500">الصف والشعبة:</span>
              <span className="font-bold">
                {activeReceipt.className || '—'} - {activeReceipt.sectionName || '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">طريقة الدفع:</span>
              <span className="font-bold">{methodLabel(activeReceipt.payment.method)}</span>
            </div>
            {activeReceipt.payment.notes && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">البيان:</span>
                <span className="font-semibold text-left">{activeReceipt.payment.notes}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">الموظف المستلم:</span>
              <span className="font-semibold">{activeReceipt.payment.recordedByName}</span>
            </div>
          </div>

          {/* Two Signature Boxes Side-by-Side */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 text-center">
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                توقيع الإدارة
              </span>
              <div className="h-12" />
              <div className="border-t border-slate-400 dark:border-slate-600 mx-2" />
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 text-center">
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                توقيع المستلم
              </span>
              <div className="h-12" />
              <div className="border-t border-slate-400 dark:border-slate-600 mx-2" />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1 no-print">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => handleDownloadPdf(activeReceipt)}
              className="btn min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <FileDown className="w-4 h-4" />
              <span>{exportingPdf ? 'جاري التجهيز...' : 'تحميل PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="btn min-h-[46px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة وصل القبض</span>
            </button>
            <a
              href={waDirectUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span>مشاركة واتساب</span>
            </a>
            <button
              type="button"
              disabled={sharingPdf}
              onClick={() => handleNativeSharePdf(activeReceipt)}
              className="btn min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-4 h-4" />
              <span>{sharingPdf ? 'جاري...' : 'مشاركة ملف PDF'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={receiptDialog.requestClose}
            className="btn w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 no-print"
          >
            إغلاق
          </button>
        </div>
      </div>
    );
  };

  if (selectedItem) {
    const clsIdx = classes.findIndex((c) => c.id === selectedItem.student.classId);
    const theme = getClassColorTheme(selectedItem.classColor, Math.max(0, clsIdx));
    const secTheme = getClassColorTheme(selectedItem.sectionColor, 2);
    const remaining = Math.max(
      0,
      selectedItem.totalFee - selectedItem.paidAmount - selectedItem.discountAmount,
    );
    const isCompleted = remaining === 0;
    const settled = selectedItem.paidAmount + selectedItem.discountAmount;
    const pct =
      selectedItem.totalFee > 0
        ? Math.min(100, Math.round((settled / selectedItem.totalFee) * 100))
        : 100;

    const waReminder = buildWhatsAppUrl(
      selectedItem.student.parentPhone,
      `السلام عليكم ولي أمر الطالب ${selectedItem.student.name}، نود تذكيركم بأن القسط الكلي هو ${formatThousands(selectedItem.totalFee)} دينار عراقي، المدفوع ${formatThousands(selectedItem.paidAmount)} دينار، الخصم ${formatThousands(selectedItem.discountAmount)} دينار، والمبلغ المتبقي للسداد هو ${formatThousands(remaining)} دينار عراقي${selectedItem.dueDate ? ` (تاريخ الاستحقاق: ${formatBaghdadDate(selectedItem.dueDate)})` : ''}.`,
    );

    const parsedPayAmt = parseAmountInput(payAmount);
    const payOverWarning =
      isCompleted
        ? 'الطالب أكمل القسط، لا يوجد مبلغ متبقي'
        : parsedPayAmt > remaining
          ? `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${formatThousands(remaining)} دينار`
          : paymentError;

    const parsedDiscountAmt = parseAmountInput(discountInput);
    const discountOverWarning =
      isCompleted
        ? 'الطالب أكمل القسط، لا يوجد مبلغ متبقي'
        : parsedDiscountAmt > remaining
          ? `المبلغ أكبر من المتبقي على الطالب. المتبقي: ${formatThousands(remaining)} دينار`
          : discountError;

    const studentClass = classes.find((c) => c.id === selectedItem.student.classId);
    const classFeeLocked =
      Boolean(studentClass?.feeLockedAt) || typeof studentClass?.annualFee === 'number';

    return (
      <OriginExpandPanel
        transitionKey={`tuition_${selectedItem.student.id}`}
        scrollRestoreKey="tuition_list"
        closing={closing}
        className="space-y-5"
      >
        <SuccessCheckOverlay visible={showPaymentSuccess} label="تم تسجيل الدفعة بنجاح" />
        {renderReceiptModal()}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => closeWithReverse(() => setSelectedStudentId(null))}
            className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold inline-flex items-center gap-2"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة لقائمة الأقساط</span>
          </button>

          {waReminder && remaining > 0 && (
            <a
              href={waReminder}
              target="_blank"
              rel="noopener noreferrer"
              className="btn min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              <span>تذكير ولي الأمر واتساب</span>
            </a>
          )}
        </div>

        {/* Tuition Overview Card */}
        <div
          className={`rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${theme.borderAccentClass} p-5 sm:p-6 shadow-sm space-y-4`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {selectedItem.student.name}
                </h2>
                {isCompleted ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>أكمل القسط</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-xs font-bold">
                    <Clock className="w-3.5 h-3.5" />
                    <span>لم يكمل</span>
                  </span>
                )}
                {selectedItem.isOverdue && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-xs font-bold">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>متأخر السداد</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                رقم الطالب: {selectedItem.student.studentNumber || '—'} · جوال ولي الأمر:{' '}
                <span className="font-mono" dir="ltr">
                  {selectedItem.student.parentPhone || '—'}
                </span>
                {selectedItem.dueDate ? ` · الاستحقاق: ${formatBaghdadDate(selectedItem.dueDate)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${theme.badgeClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                <span>{selectedItem.student.className}</span>
              </span>
              {selectedItem.student.sectionName && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${secTheme.badgeClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                  <span>{selectedItem.student.sectionName}</span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
              <span className="text-[11px] text-slate-500 block">القسط الكلي</span>
              <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                <CountUpNumber value={selectedItem.totalFee} />
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-center">
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 block">
                مجموع الدفعات
              </span>
              <p className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                <CountUpNumber value={selectedItem.paidAmount} />
              </p>
            </div>
            <div className="rounded-2xl bg-violet-50/70 dark:bg-violet-950/30 p-3 text-center">
              <span className="text-[11px] text-violet-700 dark:text-violet-300 block">
                مجموع الخصومات
              </span>
              <p className="text-base sm:text-lg font-extrabold text-violet-700 dark:text-violet-300 mt-0.5">
                <CountUpNumber value={selectedItem.discountAmount} />
              </p>
            </div>
            <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 p-3 text-center">
              <span className="text-[11px] text-rose-700 dark:text-rose-400 block">
                المتبقي
              </span>
              <p className="text-base sm:text-lg font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
                <CountUpNumber value={remaining} />
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs font-semibold text-slate-500">
              <span>نسبة إنجاز القسط (الدفعات + الخصومات)</span>
              <span className="font-mono font-bold tabular-nums">{pct}%</span>
            </div>
            <AnimatedProgressBar
              percent={pct}
              colorClass={pct >= 100 ? 'bg-emerald-600' : pct >= 50 ? 'bg-blue-600' : 'bg-amber-500'}
            />
          </div>
        </div>

        {/* Add Payment & Add Discount Forms */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleAddPayment}
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" />
                <span>تسجيل دفعة مستلمة</span>
              </h3>
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPayAmount(String(remaining));
                    setPaymentError(null);
                  }}
                  className="text-xs font-bold text-emerald-700 dark:text-emerald-400 underline"
                >
                  سداد المتبقي ({formatThousands(remaining)})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
              <AmountInputWithTafqeet
                label="مبلغ الدفعة (دينار عراقي)"
                value={payAmount}
                onChange={(clean) => {
                  setPayAmount(clean);
                  setPaymentError(null);
                }}
                placeholder="مثال: 1000000"
                accent="emerald"
                disabled={isCompleted || savingPayment}
              />
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1.5">التاريخ</label>
                <input
                  type="date"
                  disabled={isCompleted || savingPayment}
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                disabled={isCompleted || savingPayment}
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'cash' | 'transfer' | 'card')}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 disabled:opacity-60"
              >
                <option value="cash">نقدي</option>
                <option value="transfer">تحويل بنكي</option>
                <option value="card">بطاقة / شبكة</option>
              </select>
              <input
                type="text"
                disabled={isCompleted || savingPayment}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="بيان أو مرجع التحويل"
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 disabled:opacity-60"
              />
            </div>

            {payOverWarning && (
              <div
                role="alert"
                className={`rounded-2xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 ${
                  isCompleted
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'shake bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {isCompleted ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{payOverWarning}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingPayment || isCompleted || parsedPayAmt > remaining}
              className="btn w-full min-h-[50px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold shadow-sm"
            >
              {savingPayment ? 'جاري التسجيل...' : 'تسجيل الدفعة وإصدار وصل القبض'}
            </button>
          </form>

          <form
            onSubmit={handleAddDiscount}
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Percent className="w-5 h-5 text-violet-600" />
                <span>إضافة خصم على المتبقي</span>
              </h3>
              <span className="text-xs font-bold text-slate-500 tabular-nums">
                المتبقي: {formatThousands(remaining)} د.ع
              </span>
            </div>

            <AmountInputWithTafqeet
              label="مبلغ الخصم (دينار عراقي)"
              value={discountInput}
              onChange={(clean) => {
                setDiscountInput(clean);
                setDiscountError(null);
              }}
              placeholder="مثال: 150000"
              accent="violet"
              disabled={isCompleted || savingDiscount}
            />

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                سبب الخصم (اختياري)
              </label>
              <input
                type="text"
                disabled={isCompleted || savingDiscount}
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="منحة تفوق / خصم أخوة"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 disabled:opacity-60"
              />
            </div>

            {discountOverWarning && (
              <div
                role="alert"
                className={`rounded-2xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 ${
                  isCompleted
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'shake bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {isCompleted ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{discountOverWarning}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingDiscount || isCompleted || parsedDiscountAmt > remaining}
              className="btn w-full min-h-[50px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold shadow-sm"
            >
              {savingDiscount ? 'جاري تسجيل الخصم...' : 'تسجيل الخصم'}
            </button>
          </form>
        </div>

        {/* Read-only Class-Locked Total Fee Info */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Banknote className="w-5 h-5 text-blue-600" />
              <span>القسط الكلي للصف الدراسي (محدّد على مستوى الصف)</span>
            </h3>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold ${
                classFeeLocked || selectedItem.totalFee > 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {classFeeLocked || selectedItem.totalFee > 0
                  ? 'تم تحديد القسط'
                  : 'لم يُحدد قسط للصف بعد'}
              </span>
            </span>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="block text-xs text-slate-500">القسط السنوي المعتمد لصف {selectedItem.student.className}</span>
              <p className="text-lg font-extrabold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                <span className="font-mono" dir="ltr">{formatThousands(selectedItem.totalFee)}</span> دينار عراقي
              </p>
              {selectedItem.totalFee > 0 && (
                <p className="text-xs font-bold text-blue-700 dark:text-blue-300 mt-0.5">
                  {numberToArabicIraqiDinar(selectedItem.totalFee)}
                </p>
              )}
            </div>
            {(selectedItem.dueDate || selectedItem.notes) && (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                {selectedItem.dueDate && (
                  <p className="tabular-nums">
                    <span className="text-slate-400">تاريخ الاستحقاق: </span>
                    {formatBaghdadDate(selectedItem.dueDate)}
                  </p>
                )}
                {selectedItem.notes && (
                  <p>
                    <span className="text-slate-400">ملاحظة: </span>
                    {selectedItem.notes}
                  </p>
                )}
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            يتم تعيين القسط الكلي مرة واحدة لكل صف دراسي فقط ويرثه جميع طلاب الصف تلقائياً دون تعديل فردي.
          </p>
        </div>

        {/* Unified Operations Ledger (Payments + Discounts) */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3">
          <h3 className="text-base font-extrabold">
            سجل العمليات ({selectedOperations.length})
          </h3>
          {selectedOperations.length === 0 ? (
            <p className="text-sm text-slate-500">لم تُسجل أي دفعات أو خصومات لهذا الطالب بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {selectedOperations.map((op) => (
                <div
                  key={`${op.kind}_${op.id}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-xs font-extrabold ${
                          op.kind === 'payment'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                        }`}
                      >
                        {op.kind === 'payment' ? 'دفعة' : 'خصم'}
                      </span>
                      <span
                        className={`font-mono ${
                          op.kind === 'payment'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-violet-600 dark:text-violet-400'
                        }`}
                        dir="ltr"
                      >
                        {formatThousands(op.amount)} د.ع
                      </span>
                      {op.kind === 'payment' && (
                        <span className="text-xs font-semibold text-slate-500">
                          · {methodLabel(op.method)}
                          {op.receiptNumber ? ` · وصل #${op.receiptNumber}` : ''}
                        </span>
                      )}
                      {op.kind === 'discount' && op.reason && (
                        <span className="text-xs font-semibold text-slate-500">· {op.reason}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 tabular-nums">
                      المتبقي بعدها:{' '}
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {formatThousands(op.remainingAfter)} د.ع
                      </span>
                      {' · '}
                      {formatBaghdadDateTime(op.createdAt)}
                      {op.kind === 'payment' && op.notes ? ` · ${op.notes}` : ''}
                      {' · '}
                      المحاسب: {op.recordedByName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {op.kind === 'payment' && (
                      <button
                        type="button"
                        onClick={() =>
                          setReceiptModal({
                            studentName: selectedItem.student.name,
                            studentNumber: selectedItem.student.studentNumber,
                            parentPhone: selectedItem.student.parentPhone,
                            className: selectedItem.student.className,
                            sectionName: selectedItem.student.sectionName,
                            remainingAfter: op.remainingAfter,
                            payment: op.payment,
                          })
                        }
                        aria-label="طباعة وصل القبض"
                        className="btn min-h-[44px] px-3 rounded-xl border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1.5"
                      >
                        <Receipt className="w-4 h-4" />
                        <span>طباعة وصل القبض</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: op.kind, id: op.id })}
                      aria-label={op.kind === 'payment' ? 'حذف الدفعة' : 'حذف الخصم'}
                      className="btn min-h-[44px] min-w-[44px] rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <ConfirmModal
          open={Boolean(deleteTarget)}
          title={deleteTarget?.kind === 'discount' ? 'حذف الخصم' : 'حذف الدفعة المالية'}
          description={
            deleteTarget?.kind === 'discount'
              ? 'سيتم حذف هذا الخصم وإعادة احتساب المبلغ المتبقي على الطالب.'
              : 'سيتم حذف هذه الدفعة وإعادة احتساب المبلغ المتبقي على الطالب.'
          }
          confirmLabel="تأكيد الحذف"
          destructive={true}
          loading={deleting}
          onConfirm={handleDeleteOperation}
          onCancel={() => setDeleteTarget(null)}
        />
      </OriginExpandPanel>
    );
  }

  return (
    <div className="space-y-5 page">
      <SuccessCheckOverlay visible={showPaymentSuccess} label="تم تسجيل الدفعة بنجاح" />
      {renderReceiptModal()}

      {/* Financial Overview Strip + Collection Rate */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <Wallet className="w-5 h-5 text-emerald-600" />
              <span>نظام المحاسبة والأقساط المدرسية</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              إدارة الأقساط والدفعات والخصومات ووصولات القبض بتوقيت بغداد الميلادي
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowClassFeesPanel((v) => !v)}
              className="btn min-h-[44px] px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Layers className="w-4 h-4" />
              <span>أقساط الصفوف الدراسية</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>تصدير مالي CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
              <Banknote className="w-4 h-4 text-blue-600" />
              <span>إجمالي الأقساط</span>
            </div>
            <p className="text-xl font-extrabold mt-1 text-slate-900 dark:text-slate-100">
              <CountUpNumber value={totals.totalFee} />
            </p>
          </div>

          <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>المحصّل الفعلي</span>
            </div>
            <p className="text-xl font-extrabold mt-1 text-emerald-700 dark:text-emerald-400">
              <CountUpNumber value={totals.paid} />
            </p>
          </div>

          <div className="rounded-2xl bg-violet-50/70 dark:bg-violet-950/30 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-300">
              <Percent className="w-4 h-4" />
              <span>إجمالي الخصومات</span>
            </div>
            <p className="text-xl font-extrabold mt-1 text-violet-700 dark:text-violet-300">
              <CountUpNumber value={totals.discounts} />
            </p>
          </div>

          <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-400">
              <CreditCard className="w-4 h-4" />
              <span>المتبقي للتحصيل ({totals.overdueCount} متأخر)</span>
            </div>
            <p className="text-xl font-extrabold mt-1 text-rose-600 dark:text-rose-400">
              <CountUpNumber value={totals.remaining} />
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
            <span>نسبة إنجاز الأقساط للمدرسة</span>
            <span className="font-mono tabular-nums">{totals.rate}%</span>
          </div>
          <AnimatedProgressBar
            percent={totals.rate}
            colorClass={
              totals.rate >= 80
                ? 'bg-emerald-600'
                : totals.rate >= 50
                  ? 'bg-blue-600'
                  : 'bg-amber-500'
            }
          />
        </div>

        {classBreakdown.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {classBreakdown.map((item) => (
              <div
                key={item.cls.id}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-full ${item.theme.dotClass}`} />
                    {item.cls.name} ({item.count})
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {item.pct}%
                  </span>
                </div>
                <AnimatedProgressBar percent={item.pct} colorClass={item.theme.dotClass} />
                <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>مدفوع: {formatThousands(item.paid)}</span>
                  <span>متبقي: {formatThousands(item.remaining)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Class-Level One-Time Locked Tuition Panel */}
      {showClassFeesPanel && (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/80 p-4 sm:p-5 shadow-sm space-y-3 origin-expand">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>أقساط الصفوف الدراسية (تُحدد مرة واحدة لكل صف)</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                بعد تحديد قسط الصف، يستلمه كل طلاب الصف القدامى والجدد تلقائياً ولا يمكن تعديله أو إضافة قسط ثانٍ.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowClassFeesPanel(false);
                setEditingClassId(null);
              }}
              className="btn min-h-[40px] px-3 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
            >
              إغلاق
            </button>
          </div>

          {classes.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">لا توجد صفوف مسجلة حالياً.</p>
          ) : (
            <div className="space-y-2.5">
              {classes.map((cls, idx) => {
                const theme = getClassColorTheme(cls.color, idx);
                const isLocked = typeof cls.annualFee === 'number' || Boolean(cls.feeLockedAt);
                const lockedFee = cls.annualFee ?? 0;
                const isEditingThis = !isLocked && editingClassId === cls.id;
                const classStudentCount = summaries.filter((s) => s.student.classId === cls.id).length;

                return (
                  <div
                    key={cls.id}
                    className={`rounded-2xl border p-3.5 space-y-3 ${
                      isLocked
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                        : 'border-blue-200 dark:border-blue-800/80 bg-blue-50/40 dark:bg-blue-950/20'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-3 h-3 rounded-full shrink-0 ${theme.dotClass}`} />
                        <div>
                          <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                            {cls.name}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            عدد الطلاب: {classStudentCount}
                            {cls.feeDueDate ? ` · الاستحقاق: ${formatBaghdadDate(cls.feeDueDate)}` : ''}
                          </p>
                        </div>
                      </div>

                      {isLocked ? (
                        <div className="text-left space-y-0.5">
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                            <Lock className="w-3.5 h-3.5" />
                            <span>تم تحديد القسط</span>
                          </div>
                          <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                            <span className="font-mono" dir="ltr">{formatThousands(lockedFee)}</span> د.ع
                          </p>
                          {lockedFee > 0 && (
                            <p className="text-[11px] font-bold text-slate-500">
                              {numberToArabicIraqiDinar(lockedFee)}
                            </p>
                          )}
                        </div>
                      ) : !isEditingThis ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClassId(cls.id);
                            setClassFeeInput('1000000');
                            setClassDueDate('');
                            setClassFeeNotes('');
                          }}
                          className="btn min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                        >
                          <Plus className="w-4 h-4" />
                          <span>تحديد القسط</span>
                        </button>
                      ) : null}
                    </div>

                    {isEditingThis && (
                      <form
                        onSubmit={(e) => handleSaveClassFee(e, cls)}
                        className="pt-2 border-t border-blue-200/70 dark:border-blue-800/60 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
                          <AmountInputWithTafqeet
                            label="مبلغ القسط الكلي (دينار عراقي)"
                            value={classFeeInput}
                            onChange={setClassFeeInput}
                            placeholder="1000000"
                            inputClassName="bg-white dark:bg-slate-900"
                            accent="blue"
                          />
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                              تاريخ الاستحقاق (اختياري)
                            </label>
                            <input
                              type="date"
                              value={classDueDate}
                              onChange={(e) => setClassDueDate(e.target.value)}
                              className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 mb-1.5">
                              ملاحظات (اختياري)
                            </label>
                            <input
                              type="text"
                              value={classFeeNotes}
                              onChange={(e) => setClassFeeNotes(e.target.value)}
                              placeholder="قسط العام الدراسي"
                              className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={savingClassFee}
                            className="btn min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold"
                          >
                            {savingClassFee ? 'جاري التثبيت...' : 'تثبيت القسط للصف'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingClassId(null)}
                            className="btn min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                          >
                            إلغاء
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-view Switcher */}
      <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setViewMode('students')}
          className={`btn min-h-[46px] rounded-xl text-xs sm:text-sm font-bold ${
            viewMode === 'students'
              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          حسابات الطلاب ({summaries.length})
        </button>
        <button
          type="button"
          onClick={() => setViewMode('ledger')}
          className={`btn min-h-[46px] rounded-xl text-xs sm:text-sm font-bold ${
            viewMode === 'ledger'
              ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          سجل حركات الصندوق ({allLedgerPayments.length})
        </button>
      </div>

      {viewMode === 'ledger' ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold">جميع الدفعات المستلمة في المدرسة</h4>
            <select
              value={ledgerMethodFilter}
              onChange={(e) =>
                setLedgerMethodFilter(e.target.value as 'all' | 'cash' | 'transfer' | 'card')
              }
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-bold"
            >
              <option value="all">كل طرق الدفع</option>
              <option value="cash">نقدي</option>
              <option value="transfer">تحويل بنكي</option>
              <option value="card">بطاقة / شبكة</option>
            </select>
          </div>
          {allLedgerPayments.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title="لا توجد دفعات مالية"
              description="ستظهر هنا كل الدفعات المسجلة للطلاب مع إمكانية طباعة وصل قبض فوري."
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {allLedgerPayments.map((row) => (
                <div
                  key={row.payment.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {row.studentName}{' '}
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        +{formatThousands(row.payment.amount)} د.ع
                      </span>
                      {row.payment.receiptNumber ? (
                        <span className="mr-1.5 font-mono text-xs text-slate-400" dir="ltr">
                          #{row.payment.receiptNumber}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {row.className || '—'} - {row.sectionName || '—'} ·{' '}
                      {methodLabel(row.payment.method)} · المتبقي بعدها:{' '}
                      {formatThousands(row.remainingAfter)} د.ع ·{' '}
                      {formatBaghdadDateTime(row.payment.createdAt || row.payment.date)} · المحاسب:{' '}
                      {row.payment.recordedByName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setReceiptModal({
                        studentName: row.studentName,
                        studentNumber: row.studentNumber,
                        parentPhone: row.parentPhone,
                        className: row.className,
                        sectionName: row.sectionName,
                        remainingAfter: row.remainingAfter,
                        payment: row.payment,
                      })
                    }
                    className="btn min-h-[42px] px-3 rounded-xl border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1.5"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>طباعة وصل القبض</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Filters: Search + 3-Tab Tuition Completion Filter + Class Filter */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم الطالب، الرقم الطلابي أو جوال ولي الأمر..."
                className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-3.5"
              />
            </div>

            {/* 3 Explicit Tuition Filter Tabs with Live Counts */}
            <div
              role="tablist"
              aria-label="فلتر حالة القسط"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
                className={`btn min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold tabular-nums ${
                  statusFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                الكل ({filterCounts.all})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'remaining'}
                onClick={() => setStatusFilter('remaining')}
                className={`btn min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold tabular-nums ${
                  statusFilter === 'remaining'
                    ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                لم يكملوا القسط ({filterCounts.remaining})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'paid'}
                onClick={() => setStatusFilter('paid')}
                className={`btn min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold tabular-nums ${
                  statusFilter === 'paid'
                    ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                أكملوا القسط ({filterCounts.paid})
              </button>
            </div>

            {/* Color-Coded Class Filter Bar */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setClassFilter('all')}
                className={`btn min-h-[42px] px-3.5 rounded-xl text-xs font-bold border whitespace-nowrap shrink-0 ${
                  classFilter === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                كل الصفوف
              </button>
              {classes.map((cls, i) => {
                const theme = getClassColorTheme(cls.color, i);
                const active = classFilter === cls.id;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setClassFilter(cls.id)}
                    className={`btn min-h-[42px] px-3.5 rounded-xl text-xs font-bold border inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                      active
                        ? `${theme.badgeClass} ring-2 ring-offset-1 ring-blue-500/40`
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${theme.dotClass}`} />
                    <span>{cls.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Student Tuition Cards */}
          {filtered.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-7 h-7" />}
              title="لا توجد نتائج مطابقة"
              description="جرّب تغيير البحث أو تصفية حالة القسط أو الصف."
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((item, idx) => {
                const clsIdx = classes.findIndex((c) => c.id === item.student.classId);
                const theme = getClassColorTheme(item.classColor, Math.max(0, clsIdx));
                const secTheme = getClassColorTheme(item.sectionColor, 2);
                const remaining = Math.max(
                  0,
                  item.totalFee - item.paidAmount - item.discountAmount,
                );
                const settled = item.paidAmount + item.discountAmount;
                const pct =
                  item.totalFee > 0
                    ? Math.min(100, Math.round((settled / item.totalFee) * 100))
                    : 100;

                return (
                  <button
                    key={item.student.id}
                    type="button"
                    data-origin-card="true"
                    onClick={(e) => openWithScrollSave(e, () => openStudentTuition(item))}
                    style={{ '--i': idx } as React.CSSProperties}
                    className={`item btn w-full text-right rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${theme.borderAccentClass} hover:border-blue-400 p-4 sm:p-5 shadow-sm space-y-3`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                            {item.student.name}
                          </h3>
                          {remaining === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>أكمل القسط</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
                              <Clock className="w-3 h-3" />
                              <span>لم يكمل</span>
                            </span>
                          )}
                          {item.isOverdue && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[11px] font-bold">
                              <AlertTriangle className="w-3 h-3" />
                              <span>متأخر</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          رقم: {item.student.studentNumber || '—'} · ولي الأمر:{' '}
                          <span className="font-mono" dir="ltr">
                            {item.student.parentPhone || '—'}
                          </span>
                          {item.discountAmount > 0
                            ? ` · خصم: ${formatThousands(item.discountAmount)}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${theme.badgeClass}`}
                        >
                          <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                          <span>{item.student.className}</span>
                        </span>
                        {item.student.sectionName && (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold ${secTheme.badgeClass}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${secTheme.dotClass}`} />
                            <span>{item.student.sectionName}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5">
                        <span className="text-slate-500 block">القسط الكلي</span>
                        <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatThousands(item.totalFee)}
                        </span>
                      </div>
                      <div className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 p-2.5">
                        <span className="text-emerald-700 dark:text-emerald-400 block">المدفوع</span>
                        <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatThousands(item.paidAmount)}
                        </span>
                      </div>
                      <div className="rounded-xl bg-rose-50/60 dark:bg-rose-950/30 p-2.5">
                        <span className="text-rose-700 dark:text-rose-400 block">المتبقي</span>
                        <span className="font-mono font-extrabold text-sm text-rose-600 dark:text-rose-400 tabular-nums">
                          {formatThousands(remaining)}
                        </span>
                      </div>
                    </div>

                    <AnimatedProgressBar
                      percent={pct}
                      colorClass={
                        pct >= 100
                          ? 'bg-emerald-600'
                          : pct >= 50
                            ? 'bg-blue-600'
                            : 'bg-amber-500'
                      }
                    />
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const AccountantWorkspace = SchoolAccountingWorkspace;
