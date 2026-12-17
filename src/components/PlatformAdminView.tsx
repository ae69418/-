import { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  PauseCircle,
  Plus,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { School } from '../types/madrasati.ts';
import { ConfirmModal, EmptyState, SkeletonFeed } from './UiPrimitives.tsx';

export interface PlatformSchool extends School {
  admins: Array<{ id: string; name: string; username: string; isActive: boolean }>;
}

export function PlatformAdminView({
  schools,
  loading,
  onReload,
  onNotify,
}: {
  schools: PlatformSchool[];
  loading: boolean;
  onReload: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [schoolName, setSchoolName] = useState('');
  const [city, setCity] = useState('');
  const [creatingSchool, setCreatingSchool] = useState(false);

  const [adminTargetSchool, setAdminTargetSchool] = useState<PlatformSchool | null>(null);
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<PlatformSchool | null>(null);
  const [toggling, setToggling] = useState(false);

  const handleAddSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName.trim() || !city.trim()) {
      onNotify('error', 'يرجى إدخال اسم المدرسة والمدينة.');
      return;
    }
    setCreatingSchool(true);
    try {
      await apiRequest('/api/platform/schools', {
        method: 'POST',
        body: JSON.stringify({ name: schoolName.trim(), city: city.trim() }),
      });
      setSchoolName('');
      setCity('');
      onNotify('success', 'تمت إضافة المدرسة بنجاح.');
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إضافة المدرسة.');
    } finally {
      setCreatingSchool(false);
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminTargetSchool) return;
    if (!adminName.trim() || !adminUsername.trim() || adminPassword.trim().length < 6) {
      onNotify('error', 'يرجى إدخال الاسم واسم المستخدم وكلمة مرور من 6 أحرف على الأقل.');
      return;
    }
    setCreatingAdmin(true);
    try {
      await apiRequest(`/api/platform/schools/${adminTargetSchool.id}/admin`, {
        method: 'POST',
        body: JSON.stringify({
          name: adminName.trim(),
          username: adminUsername.trim(),
          password: adminPassword.trim(),
        }),
      });
      onNotify('success', `تم إنشاء حساب أدمن لمدرسة "${adminTargetSchool.name}".`);
      setAdminTargetSchool(null);
      setAdminName('');
      setAdminUsername('');
      setAdminPassword('');
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر إنشاء حساب الأدمن.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleConfirmToggleStatus = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    const nextStatus = toggleTarget.status === 'active' ? 'suspended' : 'active';
    try {
      await apiRequest(`/api/platform/schools/${toggleTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(
        'success',
        nextStatus === 'suspended'
          ? 'تم إيقاف المدرسة وإلغاء جلساتها النشطة.'
          : 'تم إعادة تفعيل المدرسة بنجاح.',
      );
      setToggleTarget(null);
      await onReload();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحديث حالة المدرسة.');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add School Card */}
      <form
        onSubmit={handleAddSchool}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4"
      >
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          إضافة مدرسة جديدة إلى المنصة
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={schoolName}
            onChange={(e) => setSchoolName(e.target.value)}
            placeholder="اسم المدرسة (مثال: مدرسة البيان الأهلية)"
            className="min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="المدينة (مثال: الدمام)"
            className="min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={creatingSchool}
            className="min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>{creatingSchool ? 'جاري الإضافة...' : 'إضافة مدرسة'}</span>
          </button>
        </div>
      </form>

      {/* Schools List */}
      {loading ? (
        <SkeletonFeed />
      ) : schools.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-7 h-7" />}
          title="لا توجد مدارس مسجلة"
          description="أضف أول مدرسة باستخدام النموذج أعلاه ثم أنشئ لها حساب أدمن."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {schools.map((school) => {
            const isActive = school.status === 'active';
            return (
              <div
                key={school.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {school.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {school.city}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        isActive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {isActive ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <PauseCircle className="w-4 h-4" />
                      )}
                      <span>{isActive ? 'نشطة' : 'موقوفة'}</span>
                    </span>
                  </div>

                  {school.stats && (
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      <span>{school.stats.classesCount} صفوف</span>
                      <span aria-hidden="true">·</span>
                      <span>{school.stats.teachersCount} معلمين</span>
                      <span aria-hidden="true">·</span>
                      <span>{school.stats.studentsCount} طلاب</span>
                      <span aria-hidden="true">·</span>
                      <span>{school.stats.postsCount} منشورات</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      حسابات الأدمن:
                    </span>{' '}
                    {school.admins.length === 0
                      ? 'لم يتم إنشاء حساب أدمن بعد'
                      : school.admins.map((a) => `${a.name} (${a.username})`).join('، ')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAdminTargetSchool(school)}
                    className="min-h-[44px] px-4 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>إنشاء حساب أدمن</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setToggleTarget(school)}
                    className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                      isActive
                        ? 'border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                        : 'border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                    }`}
                  >
                    {isActive ? 'إيقاف المدرسة' : 'تفعيل المدرسة'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create School Admin Modal */}
      {adminTargetSchool && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateAdmin}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                إنشاء حساب أدمن للمدرسة
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {adminTargetSchool.name}
              </p>
            </div>
            <input
              type="text"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="الاسم الكامل (مثال: أ. بندر الدوسري)"
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="text"
              dir="ltr"
              value={adminUsername}
              onChange={(e) => setAdminUsername(e.target.value)}
              placeholder="اسم المستخدم (مثال: bayan_admin)"
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="password"
              dir="ltr"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="كلمة المرور (6 أحرف على الأقل)"
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdminTargetSchool(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingAdmin}
                className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-60"
              >
                {creatingAdmin ? 'جاري الإنشاء...' : 'حفظ الحساب'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'active' ? 'إيقاف المدرسة' : 'تفعيل المدرسة'}
        description={
          toggleTarget?.status === 'active'
            ? `سيتم إيقاف "${toggleTarget?.name}" ومنع جميع حساباتها من تسجيل الدخول حتى إعادة تفعيلها.`
            : `سيتم إعادة تفعيل "${toggleTarget?.name}" والسماح لمستخدميها بتسجيل الدخول.`
        }
        confirmLabel={toggleTarget?.status === 'active' ? 'إيقاف المدرسة' : 'تفعيل المدرسة'}
        destructive={toggleTarget?.status === 'active'}
        loading={toggling}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
