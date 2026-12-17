import {
  Cloud,
  CloudUpload,
  Download,
  HardDrive,
  LogOut,
  Moon,
  RotateCw,
  ShieldCheck,
  Sun,
  Upload,
  UserRound,
} from 'lucide-react';
import type { SafeUser } from '../types/madrasati.ts';
import { PWAInstallButton, PushPermissionButton } from './PwaHelpers.tsx';
import { formatArabicDateTime, roleLabelAr } from './UiPrimitives.tsx';

export interface CloudSyncControlProps {
  connectedEmail: string | null;
  isVerified: boolean;
  syncing: boolean;
  restoring: boolean;
  lastSyncAt: string | null;
  lastRevision: number | null;
  onConnectGoogle: () => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onBackupNow: () => Promise<void>;
  onRestoreCloud: () => Promise<void>;
  onDownloadFile: () => Promise<void>;
  onImportFile: (file: File) => Promise<void>;
}

export function SettingsView({
  user,
  darkMode,
  onToggleDarkMode,
  onLogout,
  cloudSync,
}: {
  user: SafeUser;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLogout: () => void;
  cloudSync?: CloudSyncControlProps;
}) {
  return (
    <div className="space-y-5 max-w-2xl page">
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <UserRound className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {user.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {roleLabelAr(user.role)}
              {user.schoolName ? ` · ${user.schoolName}` : ''}
              {user.className ? ` · ${user.className}` : ''}
              {user.sectionName ? ` - ${user.sectionName}` : ''}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-sm">
          <span className="text-slate-500 dark:text-slate-400">اسم المستخدم</span>
          <span className="font-mono font-medium text-slate-900 dark:text-slate-100" dir="ltr">
            @{user.username}
          </span>
        </div>
      </div>

      {cloudSync && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-900/70 p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Cloud className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  الحفظ السحابي الدائم في Firestore
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  يتم حفظ واسترجاع جميع الحسابات والطلاب والأقساط والدفعات والدرجات والحضور مباشرة من قاعدة بيانات Firestore المحمية بصلاحيات الأدوار.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 flex items-center gap-2.5 border border-slate-200/70 dark:border-slate-700/70">
              <HardDrive className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-200">ذاكرة Firestore دون اتصال</p>
                <p className="text-slate-500 dark:text-slate-400">
                  {cloudSync.lastRevision !== null
                    ? `مزامن · آخر نسخة رقم ${cloudSync.lastRevision}`
                    : 'مفعّلة للمزامنة الفورية'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 flex items-center gap-2.5 border border-slate-200/70 dark:border-slate-700/70">
              <CloudUpload
                className={`w-4 h-4 shrink-0 ${
                  cloudSync.connectedEmail && cloudSync.isVerified
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-amber-500'
                }`}
              />
              <div className="min-w-0">
                <p className="font-bold text-slate-800 dark:text-slate-200">
                  {cloudSync.connectedEmail && cloudSync.isVerified
                    ? 'مرتبط بسحابة Firebase'
                    : 'السحابة غير مرتبطة'}
                </p>
                <p className="text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                  {cloudSync.connectedEmail || 'اربط Google للحفظ عبر الأجهزة'}
                </p>
              </div>
            </div>
          </div>

          {cloudSync.lastSyncAt && (
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
              آخر مزامنة سحابية ناجحة: {formatArabicDateTime(cloudSync.lastSyncAt)}
            </p>
          )}

          <div className="flex flex-wrap gap-2.5">
            {!cloudSync.connectedEmail || !cloudSync.isVerified ? (
              <button
                type="button"
                onClick={cloudSync.onConnectGoogle}
                className="btn min-h-[48px] flex-1 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm"
              >
                <Cloud className="w-4 h-4" />
                <span>ربط حساب Google للحفظ السحابي</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={cloudSync.syncing || cloudSync.restoring}
                  onClick={cloudSync.onBackupNow}
                  className="btn min-h-[48px] flex-1 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>{cloudSync.syncing ? 'جاري الحفظ...' : 'حفظ نسخة احتياطية الآن'}</span>
                </button>
                <button
                  type="button"
                  disabled={cloudSync.syncing || cloudSync.restoring}
                  onClick={cloudSync.onRestoreCloud}
                  className="btn min-h-[48px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>{cloudSync.restoring ? 'جاري الاستعادة...' : 'استعادة من السحابة'}</span>
                </button>
              </>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={cloudSync.onDownloadFile}
                className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل نسخة احتياطية</span>
              </button>
              <label className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>استعادة من ملف</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) cloudSync.onImportFile(file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
            {cloudSync.connectedEmail && (
              <button
                type="button"
                onClick={cloudSync.onDisconnectGoogle}
                className="btn min-h-[40px] px-2.5 text-xs font-semibold text-slate-500 hover:text-rose-600"
              >
                فصل حساب Google
              </button>
            )}
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {darkMode ? (
            <Moon className="w-5 h-5 text-blue-400 shrink-0" />
          ) : (
            <Sun className="w-5 h-5 text-amber-500 shrink-0" />
          )}
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مظهر التطبيق
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {darkMode ? 'الوضع الليلي مفعّل لراحة العين' : 'الوضع الفاتح مفعّل'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="btn min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
        >
          {darkMode ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الليلي'}
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <PWAInstallButton />
        <PushPermissionButton />
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
            حماية الجلسة والخصوصية
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            جلستك الحالية مؤمنة برمز تحقق صالح ومقيّد بصلاحيات حسابك فقط. عند الانتهاء من استخدام جهاز مشترك، يُنصح بتسجيل الخروج.
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onLogout}
        className="btn w-full min-h-[50px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
      >
        <LogOut className="w-4 h-4" />
        <span>تسجيل الخروج</span>
      </button>
    </div>
  );
}
