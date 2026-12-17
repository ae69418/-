import { useEffect, useState } from 'react';
import { signInWithPopup, type User as FirebaseUser } from 'firebase/auth';
import {
  BookOpenCheck,
  Building2,
  Cloud,
  GraduationCap,
  KeyRound,
  Lock,
  Phone,
  ShieldCheck,
  Sparkles,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';
import { apiRequest } from '../lib/api.ts';
import { loadSnapshotFromFirestore, readAuthHint } from '../lib/cloudVault.ts';
import type { SafeUser } from '../types/madrasati.ts';
import { PWAInstallButton } from './PwaHelpers.tsx';
import { ImageWithFallback, ThemeToggleButton } from './UiPrimitives.tsx';

type LoginMode = 'student' | 'parent' | 'teacher' | 'admin' | 'platform';

interface LoginResponse {
  token: string;
  expiresAt: number;
  user: SafeUser;
}

export function LoginScreen({
  darkMode,
  onToggleDarkMode,
  onSuccess,
  firebaseUser,
  onCloudSynced,
}: {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSuccess: (
    token: string,
    user: SafeUser,
    cloudInfo?: { hydratedRevision: number | null },
  ) => void;
  firebaseUser?: FirebaseUser | null;
  onCloudSynced?: (revision: number | null) => void;
}) {
  const [mode, setMode] = useState<LoginMode>('student');
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [shakeError, setShakeError] = useState(false);

  const [platformNeedsSetup, setPlatformNeedsSetup] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  useEffect(() => {
    apiRequest<{ needsSetup: boolean }>('/api/auth/platform-status')
      .then((res) => setPlatformNeedsSetup(res.needsSetup))
      .catch(() => undefined);
  }, []);

  const triggerError = (msg: string) => {
    setInfoMsg('');
    setError(msg);
    setShakeError(false);
    requestAnimationFrame(() => setShakeError(true));
  };

  const syncFirestoreBeforeCredentialLogin = async (): Promise<number | null> => {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) return null;
    const hint = readAuthHint();
    const loadRes = await loadSnapshotFromFirestore(hint?.schoolId ?? null);
    if (loadRes.status === 'loaded') {
      const idToken = await fbUser.getIdToken();
      await apiRequest('/api/auth/sync-from-cloud', {
        method: 'POST',
        body: JSON.stringify({ idToken, snapshot: loadRes.snapshot }),
      });
      onCloudSynced?.(loadRes.snapshot.revision);
      return loadRes.snapshot.revision;
    }
    return null;
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!username.trim()) {
      triggerError(
        mode === 'parent'
          ? 'يرجى إدخال اسم مستخدم ولي الأمر أو رقم الجوال.'
          : 'يرجى إدخال اسم المستخدم.',
      );
      return;
    }
    if (!secret.trim()) {
      triggerError(
        mode === 'student' || mode === 'parent'
          ? 'يرجى إدخال رمز الدخول العشوائي الخاص بك.'
          : 'يرجى إدخال كلمة المرور أو كود الدخول.',
      );
      return;
    }

    setLoading(true);
    try {
      const hydratedRev = await syncFirestoreBeforeCredentialLogin();
      const res = await apiRequest<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          secret: secret.trim(),
          loginMode: mode,
        }),
      });
      onSuccess(
        res.token,
        res.user,
        hydratedRev !== null ? { hydratedRevision: hydratedRev } : undefined,
      );
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setGoogleLoading(true);
    try {
      let fbUser = auth.currentUser;
      if (!fbUser || !fbUser.emailVerified) {
        const cred = await signInWithPopup(auth, googleProvider);
        fbUser = cred.user;
      }
      if (!fbUser.emailVerified) {
        triggerError('يرجى استخدام حساب Google ببريد إلكتروني موثق.');
        return;
      }

      const hint = readAuthHint();
      const loadRes = await loadSnapshotFromFirestore(hint?.schoolId ?? null);
      const snapshot = loadRes.status === 'loaded' ? loadRes.snapshot : null;
      const hydratedRevision = snapshot ? snapshot.revision : null;
      if (snapshot) {
        onCloudSynced?.(snapshot.revision);
      }

      const idToken = await fbUser.getIdToken();
      const resumeRes = await apiRequest<{
        token?: string;
        user?: SafeUser;
        needsRoleLogin?: boolean;
        restored?: boolean;
      }>('/api/auth/firebase-resume', {
        method: 'POST',
        body: JSON.stringify({
          idToken,
          snapshot,
          preferredUserId: hint?.userId,
        }),
      });

      if (resumeRes.token && resumeRes.user) {
        onSuccess(resumeRes.token, resumeRes.user, { hydratedRevision });
        return;
      }

      setInfoMsg(
        resumeRes.restored
          ? 'تمت استعادة بيانات المدرسة من Firestore بنجاح. أدخل اسم المستخدم ورمز الدخول للمتابعة.'
          : 'تم ربط حساب Google بنجاح. أدخل اسم المستخدم ورمز الدخول للمتابعة.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) return;
      triggerError(
        msg || 'تعذر تسجيل الدخول عبر Google أو قراءة البيانات من Firestore.',
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const handlePlatformSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setupPassword.trim().length < 8) {
      triggerError('يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      triggerError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<LoginResponse>('/api/auth/platform-setup', {
        method: 'POST',
        body: JSON.stringify({ password: setupPassword.trim() }),
      });
      setPlatformNeedsSetup(false);
      onSuccess(res.token, res.user);
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'تعذر حفظ كلمة المرور.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col page login-stage">
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3 login-header">
        <div className="flex items-center gap-3">
          <div className="login-brand-mark">
            <img src="/pwa-192x192.png" alt="شعار مدرستي" />
          </div>
          <div className="min-w-0">
            <span className="block text-xl font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              مدرستي
            </span>
            <span className="hidden sm:block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              منظومة المدرسة في مكان واحد
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton compact />
          <ThemeToggleButton darkMode={darkMode} onToggle={onToggleDarkMode} />
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-8 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <section className="lg:col-span-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm flex flex-col justify-between login-panel">
            <div>
              <div className="space-y-2 mb-6">
                <span className="login-eyebrow">
                  <Sparkles className="w-3.5 h-3.5" />
                  بوابتك التعليمية
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
                  تسجيل الدخول
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  اختر صفتك للدخول إلى حسابك في المدرسة.
                </p>
              </div>

              {/* 4 Main Role Tabs */}
              <div
                role="tablist"
                aria-label="نوع الحساب"
                className="grid grid-cols-4 gap-1 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 mb-5"
              >
                {(
                  [
                    { id: 'student', label: 'طالب', icon: GraduationCap },
                    { id: 'parent', label: 'ولي أمر', icon: UsersRound },
                    { id: 'teacher', label: 'معلم', icon: BookOpenCheck },
                    { id: 'admin', label: 'الإدارة', icon: Building2 },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={mode === tab.id}
                      onClick={() => {
                        setMode(tab.id);
                        setError('');
                        setUsername('');
                        setSecret('');
                      }}
                      className={`btn login-role-tab min-h-[62px] px-1 rounded-xl text-[11px] sm:text-sm font-bold transition-all whitespace-nowrap ${
                        mode === tab.id
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {error && (
                <div
                  role="alert"
                  className={`mb-5 rounded-2xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 px-4 py-3 text-sm font-medium text-rose-800 dark:text-rose-200 ${
                    shakeError ? 'shake' : ''
                  }`}
                >
                  {error}
                </div>
              )}

              {infoMsg && (
                <div
                  role="status"
                  className="mb-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-4 py-3 text-sm font-medium text-emerald-800 dark:text-emerald-200"
                >
                  {infoMsg}
                </div>
              )}

              {mode === 'platform' && platformNeedsSetup ? (
                <form onSubmit={handlePlatformSetup} className="space-y-4">
                  <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 p-4 text-sm text-blue-900 dark:text-blue-100">
                    <p className="font-bold mb-1">الإعداد الأول لحساب مدير المنصة</p>
                    <p className="text-xs text-blue-800 dark:text-blue-300">
                      اسم المستخدم: <span className="font-mono font-bold">platform_admin</span>
                    </p>
                  </div>
                  <input
                    type="password"
                    dir="ltr"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="كلمة المرور الجديدة (8 أحرف+)"
                    className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <input
                    type="password"
                    dir="ltr"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="تأكيد كلمة المرور"
                    className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-sm disabled:opacity-60"
                  >
                    {loading ? 'جاري التفعيل...' : 'حفظ كلمة المرور والدخول'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-username"
                      className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {mode === 'parent'
                        ? 'اسم مستخدم ولي الأمر (أو رقم الجوال)'
                        : 'اسم المستخدم'}
                    </label>
                    <div className="relative">
                      {mode === 'parent' ? (
                        <Phone className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      ) : (
                        <UserRound className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                      <input
                        id="login-username"
                        type="text"
                        dir="ltr"
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={
                          mode === 'parent'
                            ? 'p.ahmed.salem'
                            : mode === 'student'
                              ? 'ahmed.salem'
                              : mode === 'teacher'
                                ? 't_sara'
                                : mode === 'admin'
                                  ? 'alnoor_admin'
                                  : 'platform_admin'
                        }
                        className="login-input w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-11 pl-4 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-secret"
                      className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {mode === 'student'
                        ? 'كود الطالب العشوائي'
                        : mode === 'parent'
                          ? 'كود ولي الأمر العشوائي'
                          : mode === 'teacher'
                            ? 'كود المعلم / كلمة المرور'
                            : 'كلمة المرور'}
                    </label>
                    <div className="relative">
                      {mode === 'student' || mode === 'parent' ? (
                        <KeyRound className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      ) : (
                        <Lock className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                      <input
                        id="login-secret"
                        type="password"
                        dir="ltr"
                        autoComplete="current-password"
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder={
                          mode === 'student'
                            ? 'K7M9P2X4'
                            : mode === 'parent'
                              ? 'P7N4X9Q2'
                              : '••••••••'
                        }
                        className="login-input w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-11 pl-4 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || googleLoading}
                    className="btn login-submit w-full min-h-[50px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-sm disabled:opacity-60"
                  >
                    {loading
                      ? 'جاري التحقق...'
                      : mode === 'parent'
                        ? 'دخول ولي الأمر (قراءة فقط)'
                        : 'تسجيل الدخول'}
                  </button>

                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={loading || googleLoading}
                      onClick={handleGoogleSignIn}
                      className="btn w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">
                        {googleLoading
                          ? 'جاري استرجاع البيانات من السحابة...'
                          : firebaseUser?.emailVerified && firebaseUser.email
                            ? `متابعة الدخول بحساب Google (${firebaseUser.email})`
                            : 'الدخول السحابي عبر Google (حفظ دائم في Firestore)'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>الحسابات تُنشأ من إدارة المدرسة فقط.</span>
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === 'platform' ? 'admin' : 'platform');
                    setError('');
                  }}
                  className="text-blue-600 dark:text-blue-400 font-semibold py-2"
                >
                  {mode === 'platform' ? 'عودة لدخول المدرسة' : 'مدير المنصة'}
                </button>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>دخول محمي بصلاحيات منفصلة لكل دور وعزل كامل لبيانات الطلاب.</span>
            </div>
          </section>

          <aside className="lg:col-span-6 rounded-3xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm hidden sm:flex flex-col login-hero">
            <div className="relative flex-1 min-h-[260px]">
              <ImageWithFallback
                src="/src/assets/images/school_campus_banner_1797298604453.jpg"
                alt="المدرسة"
                className="login-hero-image w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent flex flex-col justify-end p-8 text-white">
                <span className="login-hero-badge">
                  <Sparkles className="w-4 h-4" />
                  منظومة تعليمية متكاملة
                </span>
                <h2 className="text-2xl font-extrabold leading-snug">
                  إدارة مدرسية ذكية وتواصل فوري من الجوال
                </h2>
                <p className="mt-2 text-sm text-slate-200 leading-relaxed">
                  متابعة الدرجات والواجبات والحضور والسلوك وكشوف الدرجات PDF في تجربة تطبيق سريعة وآمنة.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {['الدرجات', 'الواجبات', 'الحضور', 'التواصل'].map((feature) => (
                    <span key={feature} className="login-feature-chip">
                      <span className="login-feature-dot" />
                      {feature}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
