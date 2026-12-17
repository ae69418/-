import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarDays,
  Cloud,
  GraduationCap,
  Home,
  LayoutGrid,
  PlusSquare,
  RotateCw,
  Settings,
  UserRound,
  Users,
} from 'lucide-react';
import type { AdminOperationTab } from './components/AdminWorkspace.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import type { PlatformSchool } from './components/PlatformAdminView.tsx';
import {
  OfflineIndicator,
  PWAInstallButton,
  sendBrowserPushNotification,
} from './components/PwaHelpers.tsx';
import type { CloudSyncControlProps } from './components/SettingsView.tsx';
import type { StudentProfileSubTab } from './components/StudentViews.tsx';
import {
  ImageWithFallback,
  PullToRefreshContainer,
  SkeletonFeed,
  SkeletonWorkspaceShell,
  SplashIntro,
  ThemeToggleButton,
  ToastBanner,
  roleLabelAr,
  type ToastMessage,
} from './components/UiPrimitives.tsx';
import { auth, googleProvider, testFirestoreConnection } from './firebase.ts';
import {
  apiRequest,
  getAuthToken,
  setAuthToken,
  setPostMutationSyncHook,
  setUnauthorizedHandler,
} from './lib/api.ts';
import { getClassColorTheme } from './lib/classColors.ts';
import { initOriginTracker } from './lib/originTransition.tsx';
import {
  loadSnapshotFromFirestore,
  markAuthHintLoggedOut,
  readAuthHint,
  subscribeToVaultLiveUpdates,
  syncSnapshotToFirestore,
  writeAuthHint,
  type ClientVaultSnapshot,
} from './lib/cloudVault.ts';

const CalendarSection = lazy(() =>
  import('./components/AcademicExtrasViews.tsx').then((m) => ({ default: m.CalendarSection })),
);
const ExamsSection = lazy(() =>
  import('./components/AcademicExtrasViews.tsx').then((m) => ({ default: m.ExamsSection })),
);
const LibrarySection = lazy(() =>
  import('./components/AcademicExtrasViews.tsx').then((m) => ({ default: m.LibrarySection })),
);
const PollsSection = lazy(() =>
  import('./components/AcademicExtrasViews.tsx').then((m) => ({ default: m.PollsSection })),
);
const AdminOperationsView = lazy(() =>
  import('./components/AdminWorkspace.tsx').then((m) => ({ default: m.AdminOperationsView })),
);
const AdminStudentsAndFileView = lazy(() =>
  import('./components/AdminWorkspace.tsx').then((m) => ({
    default: m.AdminStudentsAndFileView,
  })),
);
const NewPostView = lazy(() =>
  import('./components/NewPostView.tsx').then((m) => ({ default: m.NewPostView })),
);
const PlatformAdminView = lazy(() =>
  import('./components/PlatformAdminView.tsx').then((m) => ({
    default: m.PlatformAdminView,
  })),
);
const PostsFeedView = lazy(() =>
  import('./components/PostsFeedView.tsx').then((m) => ({ default: m.PostsFeedView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView })),
);
const StudentNotificationsView = lazy(() =>
  import('./components/StudentViews.tsx').then((m) => ({
    default: m.StudentNotificationsView,
  })),
);
const StudentProfileView = lazy(() =>
  import('./components/StudentViews.tsx').then((m) => ({
    default: m.StudentProfileView,
  })),
);
const TeacherWorkspace = lazy(() =>
  import('./components/TeacherWorkspace.tsx').then((m) => ({ default: m.TeacherWorkspace })),
);
import type {
  AppNotification,
  AttendanceRecord,
  ExamItem,
  GeneratedStaffCredential,
  GeneratedStudentCredential,
  GradeAuditLog,
  LibraryFileItem,
  Post,
  SafeUser,
  ScheduleSlot,
  SchoolCalendarEvent,
  SchoolClass,
  SchoolPoll,
  Section,
  StudentFilePayload,
  TeacherStudentMinimal,
  TuitionStudentSummary,
} from './types/madrasati.ts';

type StudentTab = 'home' | 'school' | 'notifications' | 'profile' | 'settings';
type AdminTab = 'home' | 'compose' | 'students' | 'operations' | 'settings';
type TeacherTab = 'workspace' | 'settings';
type PlatformTab = 'schools' | 'settings';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('madrasati_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const [bootingSession, setBootingSession] = useState<boolean>(true);
  const [cloudFatalError, setCloudFatalError] = useState<string | null>(null);
  const [bootRetryTick, setBootRetryTick] = useState(0);
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudRestoring, setCloudRestoring] = useState(false);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [lastRevision, setLastRevision] = useState<number | null>(null);
  const [dismissCloudBanner, setDismissCloudBanner] = useState(false);

  const [studentTab, setStudentTab] = useState<StudentTab>('home');
  const [studentProfileSubTab, setStudentProfileSubTab] =
    useState<StudentProfileSubTab>('grades');
  const [studentSchoolSubTab, setStudentSchoolSubTab] = useState<
    'exams' | 'calendar' | 'library' | 'polls'
  >('exams');
  const [parentChildren, setParentChildren] = useState<SafeUser[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [adminTab, setAdminTab] = useState<AdminTab>('students');
  const [adminOperationTab, setAdminOperationTab] = useState<AdminOperationTab>('classes');
  const [teacherTab, setTeacherTab] = useState<TeacherTab>('workspace');
  const [platformTab, setPlatformTab] = useState<PlatformTab>('schools');

  // Role Data States
  const [loadingData, setLoadingData] = useState(false);
  const [platformSchools, setPlatformSchools] = useState<PlatformSchool[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [teacherSections, setTeacherSections] = useState<Section[]>([]);
  const [teachers, setTeachers] = useState<SafeUser[]>([]);
  const [students, setStudents] = useState<SafeUser[]>([]);
  const [savedStudentCreds, setSavedStudentCreds] = useState<GeneratedStudentCredential[]>(
    [],
  );
  const [savedStaffCreds, setSavedStaffCreds] = useState<GeneratedStaffCredential[]>([]);
  const [tuitionSummaries, setTuitionSummaries] = useState<TuitionStudentSummary[]>([]);
  const [teacherStudents, setTeacherStudents] = useState<TeacherStudentMinimal[]>([]);
  const [auditLogs, setAuditLogs] = useState<GradeAuditLog[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleSlot[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<SchoolCalendarEvent[]>([]);
  const [polls, setPolls] = useState<SchoolPoll[]>([]);
  const [libraryFiles, setLibraryFiles] = useState<LibraryFileItem[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [studentSummary, setStudentSummary] = useState<StudentFilePayload | null>(null);

  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const cloudHydratedRef = useRef<boolean>(false);
  const lastCloudSyncedRevisionRef = useRef<number | null>(null);
  const lastHandledBootTickRef = useRef<number>(-1);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ id: Date.now(), type, text });
  }, []);

  useEffect(() => {
    const isEditableField = (el: EventTarget | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return ![
          'button',
          'submit',
          'reset',
          'checkbox',
          'radio',
          'file',
          'range',
          'color',
          'hidden',
        ].includes(inputType);
      }
      return false;
    };

    let blurTimer: number | undefined;
    let scrollTimer: number | undefined;

    const handleFocusIn = (e: FocusEvent) => {
      if (!isEditableField(e.target)) return;
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer);
        blurTimer = undefined;
      }
      setKeyboardOpen(true);
      const targetEl = e.target;
      if (scrollTimer !== undefined) {
        window.clearTimeout(scrollTimer);
      }
      scrollTimer = window.setTimeout(() => {
        if (document.activeElement === targetEl) {
          targetEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }, 240);
    };

    const handleFocusOut = () => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        if (!isEditableField(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 110);
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      if (blurTimer !== undefined) window.clearTimeout(blurTimer);
      if (scrollTimer !== undefined) window.clearTimeout(scrollTimer);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('madrasati_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  useEffect(() => {
    initOriginTracker();
    void testFirestoreConnection();
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setFirebaseAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setParentChildren([]);
    setSelectedChildId(null);
    setPosts([]);
    setClasses([]);
    setSections([]);
    setTeacherSections([]);
    setTeachers([]);
    setStudents([]);
    setSavedStudentCreds([]);
    setSavedStaffCreds([]);
    setTuitionSummaries([]);
    setTeacherStudents([]);
    setAuditLogs([]);
    setAttendance([]);
    setSchedules([]);
    setExams([]);
    setCalendarEvents([]);
    setPolls([]);
    setLibraryFiles([]);
    setNotifications([]);
    setStudentSummary(null);
    setPlatformSchools([]);
    seenNotifIdsRef.current = new Set();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
      notify('error', 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.');
    });
  }, [clearSession, notify]);

  // Restore last screen / tab state per user
  const restoreSavedNavigationForUser = useCallback((activeUser: SafeUser) => {
    try {
      const raw = localStorage.getItem(`madrasati_nav_${activeUser.id}`);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        studentTab?: StudentTab;
        studentProfileSubTab?: StudentProfileSubTab;
        studentSchoolSubTab?: 'exams' | 'calendar' | 'library' | 'polls';
        adminTab?: AdminTab;
        adminOperationTab?: AdminOperationTab;
        teacherTab?: TeacherTab;
        platformTab?: PlatformTab;
        selectedChildId?: string | null;
      };
      if (saved.studentTab) setStudentTab(saved.studentTab);
      if (saved.studentProfileSubTab) setStudentProfileSubTab(saved.studentProfileSubTab);
      if (saved.studentSchoolSubTab) setStudentSchoolSubTab(saved.studentSchoolSubTab);
      if (saved.adminTab) setAdminTab(saved.adminTab);
      if (saved.adminOperationTab) setAdminOperationTab(saved.adminOperationTab);
      if (saved.teacherTab) setTeacherTab(saved.teacherTab);
      if (saved.platformTab) setPlatformTab(saved.platformTab);
      if (saved.selectedChildId !== undefined) setSelectedChildId(saved.selectedChildId);
    } catch {
      // Ignore storage error
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    try {
      localStorage.setItem(
        `madrasati_nav_${user.id}`,
        JSON.stringify({
          studentTab,
          studentProfileSubTab,
          studentSchoolSubTab,
          adminTab,
          adminOperationTab,
          teacherTab,
          platformTab,
          selectedChildId,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    user,
    studentTab,
    studentProfileSubTab,
    studentSchoolSubTab,
    adminTab,
    adminOperationTab,
    teacherTab,
    platformTab,
    selectedChildId,
  ]);

  const loadRoleWorkspace = useCallback(
    async (
      activeUser: SafeUser,
      skipAutoSync = false,
      overrideChildId?: string | null,
    ) => {
      setLoadingData(true);
      try {
        if (activeUser.role === 'platform_admin') {
          const res = await apiRequest<{ schools: PlatformSchool[] }>(
            '/api/platform/schools',
          );
          setPlatformSchools(res.schools);
        } else if (activeUser.role === 'teacher') {
          // STRICT TEACHER SCOPED ACCESS: classes/sections/students + own homework posts + exams + library
          const [clsStuRes, postsRes, examsRes, libRes] = await Promise.all([
            apiRequest<{
              classes: SchoolClass[];
              sections?: Section[];
              students: TeacherStudentMinimal[];
            }>('/api/teacher/classes-students'),
            apiRequest<{ posts: Post[] }>('/api/posts'),
            apiRequest<{ exams: ExamItem[] }>('/api/exams'),
            apiRequest<{ files: LibraryFileItem[] }>('/api/library'),
          ]);
          setClasses(clsStuRes.classes);
          setTeacherSections(clsStuRes.sections || []);
          setTeacherStudents(clsStuRes.students);
          setPosts(postsRes.posts);
          setExams(examsRes.exams);
          setLibraryFiles(libRes.files);
        } else if (activeUser.role === 'student' || activeUser.role === 'parent') {
          let activeChildId = '';
          if (activeUser.role === 'parent') {
            try {
              const childrenRes = await apiRequest<{ children: SafeUser[] }>(
                '/api/parent/children',
              );
              const list = childrenRes.children || [];
              setParentChildren(list);
              const preferred = overrideChildId ?? selectedChildId;
              activeChildId =
                (preferred && list.some((c) => c.id === preferred) ? preferred : '') ||
                list[0]?.id ||
                activeUser.linkedStudentId ||
                activeUser.id;
              setSelectedChildId(activeChildId || null);
            } catch {
              activeChildId = overrideChildId || selectedChildId || activeUser.id;
            }
          }
          const qs =
            activeUser.role === 'parent' && activeChildId
              ? `?studentId=${encodeURIComponent(activeChildId)}`
              : '';
          const [postsRes, summaryRes, notifRes, examsRes, calRes, pollsRes, libRes] =
            await Promise.all([
              apiRequest<{ posts: Post[] }>(`/api/posts${qs}`),
              apiRequest<StudentFilePayload>(`/api/student/summary${qs}`),
              apiRequest<{ notifications: AppNotification[] }>(`/api/notifications${qs}`),
              apiRequest<{ exams: ExamItem[] }>(`/api/exams${qs}`),
              apiRequest<{ events: SchoolCalendarEvent[] }>('/api/calendar'),
              apiRequest<{ polls: SchoolPoll[] }>(`/api/polls${qs}`),
              apiRequest<{ files: LibraryFileItem[] }>(`/api/library${qs}`),
            ]);
          setPosts(postsRes.posts);
          setStudentSummary(summaryRes);
          setNotifications(notifRes.notifications);
          setExams(examsRes.exams);
          setCalendarEvents(calRes.events);
          setPolls(pollsRes.polls);
          setLibraryFiles(libRes.files);
          seenNotifIdsRef.current = new Set(notifRes.notifications.map((n) => n.id));
        } else {
          // school_admin
          const [
            overviewRes,
            credsRes,
            tuitionRes,
            postsRes,
            auditRes,
            attRes,
            schedRes,
            examsRes,
            calRes,
            pollsRes,
            libRes,
          ] = await Promise.all([
            apiRequest<{
              classes: SchoolClass[];
              sections: Section[];
              teachers: SafeUser[];
              students: SafeUser[];
            }>('/api/school/overview'),
            apiRequest<{
              students: GeneratedStudentCredential[];
              staff: GeneratedStaffCredential[];
            }>('/api/school/credentials'),
            apiRequest<{
              classes: SchoolClass[];
              summaries: TuitionStudentSummary[];
            }>('/api/school/tuition'),
            apiRequest<{ posts: Post[] }>('/api/posts'),
            apiRequest<{ logs: GradeAuditLog[] }>('/api/grades/audit-logs'),
            apiRequest<{ records: AttendanceRecord[] }>('/api/attendance'),
            apiRequest<{ schedules: ScheduleSlot[] }>('/api/schedules'),
            apiRequest<{ exams: ExamItem[] }>('/api/exams'),
            apiRequest<{ events: SchoolCalendarEvent[] }>('/api/calendar'),
            apiRequest<{ polls: SchoolPoll[] }>('/api/polls'),
            apiRequest<{ files: LibraryFileItem[] }>('/api/library'),
          ]);
          setClasses(overviewRes.classes);
          setSections(overviewRes.sections);
          setTeachers(overviewRes.teachers);
          setStudents(overviewRes.students);
          setSavedStudentCreds(credsRes.students || []);
          setSavedStaffCreds(credsRes.staff || []);
          setTuitionSummaries(tuitionRes.summaries || []);
          setPosts(postsRes.posts);
          setAuditLogs(auditRes.logs);
          setAttendance(attRes.records);
          setSchedules(schedRes.schedules);
          setExams(examsRes.exams);
          setCalendarEvents(calRes.events);
          setPolls(pollsRes.polls);
          setLibraryFiles(libRes.files);
        }

        // Read-only revision indicator update (NEVER seeds or overwrites Firestore during load)
        if (activeUser.role === 'school_admin' || activeUser.role === 'platform_admin') {
          try {
            const statusRes = await apiRequest<{ revision: number }>(
              '/api/system/persistence-status',
            );
            setLastRevision(statusRes.revision);
          } catch {
            // Non-blocking status display
          }
        }
      } catch (err) {
        notify(
          'error',
          err instanceof Error ? err.message : 'تعذر تحميل البيانات من السيرفر.',
        );
      } finally {
        setLoadingData(false);
      }
    },
    [notify, selectedChildId],
  );

  // Strict Firestore sync on every mutation BEFORE showing "تم الحفظ"
  useEffect(() => {
    if (!user || (user.role !== 'school_admin' && user.role !== 'platform_admin')) {
      setPostMutationSyncHook(null);
      return;
    }
    const scopeSchoolId =
      user.role === 'platform_admin' ? null : user.schoolId || null;

    setPostMutationSyncHook(async (basePath, method) => {
      const exportRes = await apiRequest<{ snapshot: ClientVaultSnapshot }>(
        '/api/admin/vault/export',
      );
      setLastRevision(exportRes.snapshot.revision);

      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        return;
      }

      if (!cloudHydratedRef.current) {
        const preCheck = await loadSnapshotFromFirestore(scopeSchoolId);
        if (preCheck.status === 'loaded') {
          cloudHydratedRef.current = true;
          lastCloudSyncedRevisionRef.current = preCheck.snapshot.revision;
          if (preCheck.snapshot.revision > exportRes.snapshot.revision) {
            throw new Error(
              'تم إيقاف الحفظ لوجود بيانات أحدث في Firestore. يرجى إعادة تحميل الصفحة لتجنب الكتابة فوقها.',
            );
          }
        } else if (preCheck.status === 'empty_vault') {
          cloudHydratedRef.current = true;
          lastCloudSyncedRevisionRef.current = null;
        }
      }

      const allowDeletes =
        method === 'DELETE' ||
        method === 'PUT' ||
        basePath.includes('/save') ||
        basePath.includes('/restore');

      const performSync = async () => {
        const res = await syncSnapshotToFirestore(exportRes.snapshot, scopeSchoolId, {
          expectedBaseRevision: lastCloudSyncedRevisionRef.current,
          allowDeletes,
          allowInitialCreate: true,
        });
        lastCloudSyncedRevisionRef.current = res.revision;
        setLastCloudSyncAt(new Date().toISOString());
      };

      if (typeof navigator === 'undefined' || navigator.onLine) {
        await performSync();
      } else {
        // Offline: Firestore persistentLocalCache queues writes natively and syncs on reconnect
        void performSync().catch((err) => {
          notify(
            'error',
            err instanceof Error
              ? err.message
              : 'تعذر جدولة المزامنة مع Firestore.',
          );
        });
      }
    });

    return () => setPostMutationSyncHook(null);
  }, [notify, user]);

  // Real-time Firestore onSnapshot subscription for live multi-tab / multi-device sync
  useEffect(() => {
    if (
      !firebaseAuthReady ||
      !user ||
      (user.role !== 'school_admin' && user.role !== 'platform_admin') ||
      !firebaseUser?.emailVerified
    ) {
      return;
    }
    const scopeSchoolId =
      user.role === 'platform_admin' ? null : user.schoolId || null;
    let debounceTimer: number | null = null;

    const unsub = subscribeToVaultLiveUpdates(
      scopeSchoolId,
      (meta) => {
        if (
          lastCloudSyncedRevisionRef.current !== null &&
          meta.revision <= lastCloudSyncedRevisionRef.current
        ) {
          return;
        }
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(async () => {
          try {
            const loadRes = await loadSnapshotFromFirestore(scopeSchoolId);
            if (loadRes.status !== 'loaded') return;
            const cloudSnap = loadRes.snapshot;
            const status = await apiRequest<{ revision: number }>(
              '/api/system/persistence-status',
            );
            if (cloudSnap.revision > status.revision) {
              await apiRequest('/api/admin/vault/restore', {
                method: 'POST',
                body: JSON.stringify({ snapshot: cloudSnap }),
              });
              cloudHydratedRef.current = true;
              lastCloudSyncedRevisionRef.current = cloudSnap.revision;
              setLastRevision(cloudSnap.revision);
              await loadRoleWorkspace(user, true);
            }
          } catch (err) {
            notify(
              'error',
              err instanceof Error
                ? err.message
                : 'تعذر جلب التحديثات الجديدة من Firestore.',
            );
          }
        }, 450);
      },
      (err) => {
        notify(
          'error',
          err instanceof Error
            ? `تعذر الاتصال الفوري بـ Firestore: ${err.message}`
            : 'تعذر الاتصال الفوري بـ Firestore.',
        );
      },
    );

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      unsub();
    };
  }, [firebaseAuthReady, firebaseUser, loadRoleWorkspace, notify, user]);

  // Firestore-first boot & persistent Firebase session recovery (runs only after firebaseAuthReady)
  useEffect(() => {
    if (!firebaseAuthReady) return;
    if (lastHandledBootTickRef.current === bootRetryTick) return;
    lastHandledBootTickRef.current = bootRetryTick;

    let cancelled = false;
    setBootingSession(true);
    setCloudFatalError(null);

    const runBootSequence = async () => {
      const hint = readAuthHint();
      const token = getAuthToken();
      const fbUser = auth.currentUser;

      // 1) If signed in with Firebase Auth, ALWAYS verify & load from Firestore FIRST
      if (fbUser && fbUser.emailVerified) {
        let loadRes;
        try {
          loadRes = await loadSnapshotFromFirestore(hint?.schoolId ?? null);
        } catch (err) {
          if (cancelled) return;
          cloudHydratedRef.current = false;
          setCloudFatalError(
            err instanceof Error
              ? err.message
              : 'تعذر تحميل البيانات المحفوظة من Firestore. لم يتم حذف أو تصفير أي بيانات.',
          );
          setBootingSession(false);
          return;
        }
        if (cancelled) return;

        if (loadRes.status === 'loaded') {
          const cloudSnap = loadRes.snapshot;
          cloudHydratedRef.current = true;
          lastCloudSyncedRevisionRef.current = cloudSnap.revision;
          setLastRevision(cloudSnap.revision);
          setLastCloudSyncAt(cloudSnap.exportedAt);

          if (token) {
            try {
              const meRes = await apiRequest<{ user: SafeUser }>('/api/auth/me');
              if (cancelled) return;
              const status = await apiRequest<{
                revision: number;
                hasUserChanges: boolean;
              }>('/api/system/persistence-status');
              if (cancelled) return;

              if (
                (!status.hasUserChanges || cloudSnap.revision > status.revision) &&
                (meRes.user.role === 'school_admin' || meRes.user.role === 'platform_admin')
              ) {
                await apiRequest('/api/admin/vault/restore', {
                  method: 'POST',
                  body: JSON.stringify({ snapshot: cloudSnap }),
                });
              } else if (!status.hasUserChanges || cloudSnap.revision > status.revision) {
                const idToken = await fbUser.getIdToken();
                await apiRequest('/api/auth/sync-from-cloud', {
                  method: 'POST',
                  body: JSON.stringify({ idToken, snapshot: cloudSnap }),
                });
              }

              if (cancelled) return;
              setUser(meRes.user);
              writeAuthHint({
                userId: meRes.user.id,
                schoolId: meRes.user.schoolId || null,
                role: meRes.user.role,
                loggedOut: false,
              });
              restoreSavedNavigationForUser(meRes.user);
              await loadRoleWorkspace(meRes.user, true);
              return;
            } catch {
              // Express session expired / container restarted -> recover seamlessly below
            }
          }

          if (cancelled) return;
          try {
            const idToken = await fbUser.getIdToken();
            if (hint?.loggedOut) {
              // Still restore school data into restarted runtime without auto-signing in
              await apiRequest('/api/auth/sync-from-cloud', {
                method: 'POST',
                body: JSON.stringify({ idToken, snapshot: cloudSnap }),
              });
              setAuthToken(null);
              setUser(null);
              return;
            }

            const resumeRes = await apiRequest<{
              token?: string;
              user?: SafeUser;
              needsRoleLogin?: boolean;
            }>('/api/auth/firebase-resume', {
              method: 'POST',
              body: JSON.stringify({
                idToken,
                snapshot: cloudSnap,
                preferredUserId: hint?.userId,
              }),
            });
            if (cancelled) return;
            if (resumeRes.token && resumeRes.user) {
              setAuthToken(resumeRes.token);
              setUser(resumeRes.user);
              writeAuthHint({
                userId: resumeRes.user.id,
                schoolId: resumeRes.user.schoolId || null,
                role: resumeRes.user.role,
                loggedOut: false,
              });
              restoreSavedNavigationForUser(resumeRes.user);
              await loadRoleWorkspace(resumeRes.user, true);
            } else {
              setAuthToken(null);
              setUser(null);
            }
          } catch (err) {
            if (cancelled) return;
            setCloudFatalError(
              err instanceof Error
                ? err.message
                : 'تعذر استعادة جلسة Firebase أو مزامنة البيانات. يرجى المحاولة مجدداً.',
            );
          }
          return;
        }

        // Confirmed empty_vault on Firestore server (brand-new account, no vault saved yet)
        cloudHydratedRef.current = true;
        lastCloudSyncedRevisionRef.current = null;
        if (token) {
          try {
            const meRes = await apiRequest<{ user: SafeUser }>('/api/auth/me');
            if (cancelled) return;
            setUser(meRes.user);
            restoreSavedNavigationForUser(meRes.user);
            await loadRoleWorkspace(meRes.user, true);
            return;
          } catch {
            if (cancelled) return;
            setAuthToken(null);
            setUser(null);
          }
        }
        return;
      }

      // 2) No Firebase user yet: verify standard token session if present
      if (!token) {
        setUser(null);
        return;
      }

      try {
        const meRes = await apiRequest<{ user: SafeUser }>('/api/auth/me');
        if (cancelled) return;
        setUser(meRes.user);
        restoreSavedNavigationForUser(meRes.user);
        await loadRoleWorkspace(meRes.user, true);
      } catch {
        if (cancelled) return;
        setAuthToken(null);
        setUser(null);
      }
    };

    void runBootSequence().finally(() => {
      if (!cancelled) setBootingSession(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    bootRetryTick,
    firebaseAuthReady,
    loadRoleWorkspace,
    restoreSavedNavigationForUser,
  ]);

  // Real-time-like notification polling & browser/in-app push for Student & Parent
  useEffect(() => {
    if (!user || (user.role !== 'student' && user.role !== 'parent')) return;

    const qs =
      user.role === 'parent' && selectedChildId
        ? `?studentId=${encodeURIComponent(selectedChildId)}`
        : '';

    const timer = setInterval(async () => {
      try {
        const res = await apiRequest<{ notifications: AppNotification[] }>(
          `/api/notifications${qs}`,
        );
        const freshUnread = res.notifications.filter(
          (n) => !n.isRead && !seenNotifIdsRef.current.has(n.id),
        );
        if (freshUnread.length > 0) {
          for (const item of freshUnread) {
            seenNotifIdsRef.current.add(item.id);
            sendBrowserPushNotification(item.title, item.message);
          }
          notify('success', `${freshUnread[0].title}: ${freshUnread[0].message}`);
          setNotifications(res.notifications);
          const [postsRes, summaryRes, examsRes, calRes, pollsRes, libRes] = await Promise.all([
            apiRequest<{ posts: Post[] }>(`/api/posts${qs}`),
            apiRequest<StudentFilePayload>(`/api/student/summary${qs}`),
            apiRequest<{ exams: ExamItem[] }>(`/api/exams${qs}`),
            apiRequest<{ events: SchoolCalendarEvent[] }>('/api/calendar'),
            apiRequest<{ polls: SchoolPoll[] }>(`/api/polls${qs}`),
            apiRequest<{ files: LibraryFileItem[] }>(`/api/library${qs}`),
          ]);
          setPosts(postsRes.posts);
          setStudentSummary(summaryRes);
          setExams(examsRes.exams);
          setCalendarEvents(calRes.events);
          setPolls(pollsRes.polls);
          setLibraryFiles(libRes.files);
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 25_000);

    return () => clearInterval(timer);
  }, [user, notify, selectedChildId]);

  const handleLoginSuccess = (
    token: string,
    loggedUser: SafeUser,
    cloudInfo?: { hydratedRevision: number | null },
  ) => {
    setAuthToken(token);
    setUser(loggedUser);
    writeAuthHint({
      userId: loggedUser.id,
      schoolId: loggedUser.schoolId || null,
      role: loggedUser.role,
      loggedOut: false,
    });
    if (cloudInfo && cloudInfo.hydratedRevision !== undefined) {
      cloudHydratedRef.current = true;
      lastCloudSyncedRevisionRef.current = cloudInfo.hydratedRevision;
      if (cloudInfo.hydratedRevision !== null) {
        setLastRevision(cloudInfo.hydratedRevision);
      }
    }
    setStudentTab('home');
    setAdminTab('students');
    setAdminOperationTab('classes');
    setTeacherTab('workspace');
    setPlatformTab('schools');
    restoreSavedNavigationForUser(loggedUser);
    void loadRoleWorkspace(loggedUser);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    markAuthHintLoggedOut();
    clearSession();
    notify('success', 'تم تسجيل الخروج بأمان دون المساس بالبيانات المحفوظة.');
  };

  const handleConnectGoogle = useCallback(async () => {
    if (!user) return;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified) {
        notify('error', 'يرجى استخدام حساب Google ببريد موثق.');
        return;
      }

      const scopeSchoolId = user.role === 'platform_admin' ? null : user.schoolId || null;
      const loadRes = await loadSnapshotFromFirestore(scopeSchoolId);
      if (loadRes.status === 'loaded') {
        cloudHydratedRef.current = true;
        lastCloudSyncedRevisionRef.current = loadRes.snapshot.revision;
        await apiRequest('/api/admin/vault/restore', {
          method: 'POST',
          body: JSON.stringify({ snapshot: loadRes.snapshot }),
        });
        setLastRevision(loadRes.snapshot.revision);
        setLastCloudSyncAt(loadRes.snapshot.exportedAt);
        notify('success', `تم ربط ${cred.user.email} واستعادة البيانات المحفوظة من Firestore.`);
        await loadRoleWorkspace(user, true);
        return;
      }

      cloudHydratedRef.current = true;
      lastCloudSyncedRevisionRef.current = null;

      // Only save to Firestore if the user explicitly created/changed data in this session
      const status = await apiRequest<{ revision: number; hasUserChanges: boolean }>(
        '/api/system/persistence-status',
      );
      if (status.hasUserChanges) {
        const exportRes = await apiRequest<{ snapshot: ClientVaultSnapshot }>(
          '/api/admin/vault/export',
        );
        const syncRes = await syncSnapshotToFirestore(exportRes.snapshot, scopeSchoolId, {
          expectedBaseRevision: null,
          allowDeletes: false,
          allowInitialCreate: true,
        });
        lastCloudSyncedRevisionRef.current = syncRes.revision;
        setLastRevision(syncRes.revision);
        setLastCloudSyncAt(new Date().toISOString());
      }
      notify('success', `تم ربط حساب ${cred.user.email} للحفظ السحابي الدائم في Firestore.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) return;
      notify(
        'error',
        msg || 'تعذر ربط حساب Google أو قراءة Firestore. يرجى السماح بالنوافذ المنبثقة والمحاولة مجدداً.',
      );
    }
  }, [loadRoleWorkspace, notify, user]);

  const handleDisconnectGoogle = useCallback(async () => {
    await signOut(auth);
    cloudHydratedRef.current = false;
    lastCloudSyncedRevisionRef.current = null;
    notify('success', 'تم فصل حساب Google من الجهاز.');
  }, [notify]);

  const handleBackupNow = useCallback(async () => {
    if (!user || (user.role !== 'school_admin' && user.role !== 'platform_admin')) return;
    setCloudSyncing(true);
    try {
      const scopeSchoolId = user.role === 'platform_admin' ? null : user.schoolId || null;
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        notify('error', 'يرجى ربط حساب Google الموثق أولاً للحفظ في Firestore.');
        return;
      }

      const exportRes = await apiRequest<{ snapshot: ClientVaultSnapshot }>(
        '/api/admin/vault/export',
      );

      if (!cloudHydratedRef.current) {
        const checkRes = await loadSnapshotFromFirestore(scopeSchoolId);
        if (checkRes.status === 'loaded') {
          cloudHydratedRef.current = true;
          lastCloudSyncedRevisionRef.current = checkRes.snapshot.revision;
        } else if (checkRes.status === 'empty_vault') {
          cloudHydratedRef.current = true;
          lastCloudSyncedRevisionRef.current = null;
        }
      }

      const res = await syncSnapshotToFirestore(exportRes.snapshot, scopeSchoolId, {
        expectedBaseRevision: lastCloudSyncedRevisionRef.current,
        allowDeletes: true,
        allowInitialCreate: true,
      });
      lastCloudSyncedRevisionRef.current = res.revision;
      setLastRevision(res.revision);
      setLastCloudSyncAt(new Date().toISOString());
      notify('success', `تم حفظ جميع الأسماء والرموز والأقساط في Firestore (${res.syncedCount} سجل).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر إتمام الحفظ في Firestore.');
    } finally {
      setCloudSyncing(false);
    }
  }, [notify, user]);

  const handleRestoreCloud = useCallback(async () => {
    if (!user || (user.role !== 'school_admin' && user.role !== 'platform_admin')) return;
    setCloudRestoring(true);
    try {
      const scopeSchoolId = user.role === 'platform_admin' ? null : user.schoolId || null;
      if (!auth.currentUser || !auth.currentUser.emailVerified) {
        notify('error', 'يرجى تسجيل الدخول بحساب Google الموثق للاستعادة من Firestore.');
        return;
      }
      const loadRes = await loadSnapshotFromFirestore(scopeSchoolId);
      if (loadRes.status !== 'loaded') {
        notify('error', 'لا توجد بيانات محفوظة في Firestore لهذه المدرسة بعد.');
        return;
      }
      const snap = loadRes.snapshot;
      await apiRequest('/api/admin/vault/restore', {
        method: 'POST',
        body: JSON.stringify({ snapshot: snap }),
      });
      cloudHydratedRef.current = true;
      lastCloudSyncedRevisionRef.current = snap.revision;
      setLastRevision(snap.revision);
      notify('success', 'تمت استعادة الأسماء والرموز وقاعدة البيانات من Firestore بنجاح!');
      await loadRoleWorkspace(user, true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر الاستعادة من Firestore.');
    } finally {
      setCloudRestoring(false);
    }
  }, [loadRoleWorkspace, notify, user]);

  const handleDownloadBackupFile = useCallback(async () => {
    try {
      const exportRes = await apiRequest<{ snapshot: ClientVaultSnapshot }>(
        '/api/admin/vault/export',
      );
      const blob = new Blob([JSON.stringify(exportRes.snapshot, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `madrasati-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('success', 'تم تنزيل ملف النسخة الاحتياطية.');
    } catch {
      notify('error', 'تعذر تنزيل النسخة الاحتياطية.');
    }
  }, [notify]);

  const handleImportBackupFile = useCallback(
    async (file: File) => {
      if (!user) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as ClientVaultSnapshot;
        await apiRequest('/api/admin/vault/restore', {
          method: 'POST',
          body: JSON.stringify({ snapshot: parsed, bumpRevision: true }),
        });
        notify('success', 'تمت استعادة البيانات والرموز من الملف بنجاح.');
        await loadRoleWorkspace(user, true);
      } catch (err) {
        notify(
          'error',
          err instanceof Error ? err.message : 'ملف النسخة الاحتياطية غير صالح.',
        );
      }
    },
    [loadRoleWorkspace, notify, user],
  );

  const cloudSyncProps: CloudSyncControlProps | undefined = useMemo(() => {
    if (!user || (user.role !== 'school_admin' && user.role !== 'platform_admin')) {
      return undefined;
    }
    return {
      connectedEmail: firebaseUser?.email || null,
      isVerified: Boolean(firebaseUser?.emailVerified),
      syncing: cloudSyncing,
      restoring: cloudRestoring,
      lastSyncAt: lastCloudSyncAt,
      lastRevision,
      onConnectGoogle: handleConnectGoogle,
      onDisconnectGoogle: handleDisconnectGoogle,
      onBackupNow: handleBackupNow,
      onRestoreCloud: handleRestoreCloud,
      onDownloadFile: handleDownloadBackupFile,
      onImportFile: handleImportBackupFile,
    };
  }, [
    cloudRestoring,
    cloudSyncing,
    firebaseUser,
    handleBackupNow,
    handleConnectGoogle,
    handleDisconnectGoogle,
    handleDownloadBackupFile,
    handleImportBackupFile,
    handleRestoreCloud,
    lastCloudSyncAt,
    lastRevision,
    user,
  ]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{
    id: string;
    label: string;
    icon: typeof Home;
    badge?: number;
  }> = !user
    ? []
    : user.role === 'platform_admin'
      ? [
          { id: 'schools', label: 'المدارس', icon: Building2 },
          { id: 'settings', label: 'الإعدادات', icon: Settings },
        ]
      : user.role === 'teacher'
        ? [
            { id: 'workspace', label: 'بوابة المعلم', icon: GraduationCap },
            { id: 'settings', label: 'الإعدادات', icon: Settings },
          ]
        : user.role === 'student' || user.role === 'parent'
          ? [
              { id: 'home', label: 'الرئيسية', icon: Home },
              { id: 'school', label: 'المدرسة', icon: CalendarDays },
              { id: 'notifications', label: 'الإشعارات', icon: Bell, badge: unreadCount },
              { id: 'profile', label: 'ملفي', icon: UserRound },
              { id: 'settings', label: 'الإعدادات', icon: Settings },
            ]
          : [
              { id: 'students', label: 'الطلاب', icon: Users },
              { id: 'home', label: 'المنشورات', icon: Home },
              { id: 'compose', label: 'نشر جديد', icon: PlusSquare },
              { id: 'operations', label: 'الإدارة', icon: LayoutGrid },
              { id: 'settings', label: 'الإعدادات', icon: Settings },
            ];

  const activeTab = !user
    ? ''
    : user.role === 'platform_admin'
      ? platformTab
      : user.role === 'teacher'
        ? teacherTab
        : user.role === 'student' || user.role === 'parent'
          ? studentTab
          : adminTab;

  const activeIndex = Math.max(
    0,
    navItems.findIndex((i) => i.id === activeTab),
  );

  const selectTab = (id: string) => {
    if (!user) return;
    if (user.role === 'platform_admin') setPlatformTab(id as PlatformTab);
    else if (user.role === 'teacher') setTeacherTab(id as TeacherTab);
    else if (user.role === 'student' || user.role === 'parent') {
      setStudentTab(id as StudentTab);
    } else {
      setAdminTab(id as AdminTab);
    }
  };

  const showCloudPrompt = Boolean(
    user &&
      (user.role === 'school_admin' || user.role === 'platform_admin') &&
      !dismissCloudBanner &&
      (!firebaseUser || !firebaseUser.emailVerified),
  );

  return (
    <div id="app-scroll-root" className="app-shell bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {showSplash && <SplashIntro onDone={() => setShowSplash(false)} />}
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      <OfflineIndicator />

      {bootingSession ? (
        <SkeletonWorkspaceShell />
      ) : cloudFatalError ? (
        <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
          <div className="max-w-md w-full rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 p-6 sm:p-8 shadow-sm text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              تعذر تحميل البيانات من السحابة (Firestore)
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {cloudFatalError}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
              تم إيقاف الفتح المؤقت حمايةً لبياناتك — لم يتم تصفير أو الكتابة فوق أي سجلات.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBootRetryTick((t) => t + 1)}
                className="btn w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <RotateCw className="w-4 h-4" />
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await signOut(auth);
                  setCloudFatalError(null);
                  setBootRetryTick((t) => t + 1);
                }}
                className="btn w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                تبديل حساب Google أو الدخول بالرمز
              </button>
            </div>
          </div>
        </div>
      ) : !user ? (
        <LoginScreen
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onSuccess={handleLoginSuccess}
          firebaseUser={firebaseUser}
          onCloudSynced={(rev) => {
            cloudHydratedRef.current = true;
            lastCloudSyncedRevisionRef.current = rev;
            if (rev !== null) setLastRevision(rev);
          }}
        />
      ) : (
        <>

      {/* Top Sticky App Bar */}
      <header className="app-topbar sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 no-print">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0">
              <ImageWithFallback
                src="/src/assets/images/school_emblem_icon_1797298603715.jpg"
                alt="شعار مدرستي"
                className="w-full h-full object-cover"
              />
            </div>
            <span className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {user.schoolName || 'مدرستي'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs font-medium text-slate-500 dark:text-slate-400">
              {user.name} · {roleLabelAr(user.role)}
            </span>
            <PWAInstallButton compact />
            <ThemeToggleButton
              darkMode={darkMode}
              onToggle={() => setDarkMode((d) => !d)}
            />
          </div>
        </div>
      </header>

      {/* Main Responsive Layout */}
      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 py-5 lg:pb-10 lg:grid lg:grid-cols-12 lg:gap-7 ${
          keyboardOpen ? 'pb-6' : 'pb-24'
        }`}
      >
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block lg:col-span-3 no-print">
          <div className="app-sidebar sticky top-20 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 shadow-sm space-y-1.5">
            <div className="px-3 py-2.5 mb-2 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {user.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {roleLabelAr(user.role)}
                {user.className ? ` · ${user.className}` : ''}
              </p>
            </div>

            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`btn w-full min-h-[48px] px-3.5 rounded-xl flex items-center justify-between text-sm font-bold transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`text-xs font-mono tabular-nums px-2 py-0.5 rounded-full ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Workspace with Pull-To-Refresh */}
        <main className="lg:col-span-9 min-w-0">
          {showCloudPrompt && (
            <div className="mb-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 min-w-0">
                <Cloud className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <p className="text-xs sm:text-sm font-semibold text-blue-900 dark:text-blue-100 leading-snug">
                  اربط حساب Google مرة واحدة لحفظ جميع الأسماء والأكواد وقاعدة البيانات في السحابة تلقائياً بعد أي تحديث.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  className="btn min-h-[42px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  ربط Google الآن
                </button>
                <button
                  type="button"
                  onClick={() => setDismissCloudBanner(true)}
                  className="btn min-h-[42px] px-2.5 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400"
                >
                  لاحقاً
                </button>
              </div>
            </div>
          )}

          {user.role === 'parent' && parentChildren.length > 1 && (
            <div className="mb-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 shadow-sm space-y-2 no-print">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  الأبناء المرتبطون برقمك ({parentChildren.length})
                </p>
                <span className="text-[11px] text-slate-500">
                  اختر الطالب لعرض درجاته وغياباته وواجباته
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                {parentChildren.map((child, cIdx) => {
                  const active = child.id === selectedChildId;
                  const cTheme = getClassColorTheme(child.sectionColor || child.classColor, cIdx);
                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => {
                        if (child.id === selectedChildId) return;
                        setSelectedChildId(child.id);
                        void loadRoleWorkspace(user, false, child.id);
                      }}
                      className={`btn min-h-[46px] px-3.5 rounded-xl border text-right shrink-0 flex items-center gap-2 transition ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          active ? 'bg-white' : cTheme.dotClass
                        }`}
                      />
                      <div className="leading-tight">
                        <span className="text-xs font-extrabold block">{child.name}</span>
                        <span
                          className={`text-[10px] block ${
                            active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {child.className || ''}
                          {child.sectionName ? ` - ${child.sectionName}` : ''}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <PullToRefreshContainer onRefresh={() => loadRoleWorkspace(user)}>
            <Suspense fallback={<SkeletonFeed />}>
            {user.role === 'platform_admin' && (
              <>
                {platformTab === 'schools' && (
                  <PlatformAdminView
                    schools={platformSchools}
                    loading={loadingData}
                    onReload={() => loadRoleWorkspace(user)}
                    onNotify={notify}
                  />
                )}
                {platformTab === 'settings' && (
                  <SettingsView
                    user={user}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((d) => !d)}
                    onLogout={handleLogout}
                    cloudSync={cloudSyncProps}
                  />
                )}
              </>
            )}

            {user.role === 'teacher' && (
              <>
                {teacherTab === 'workspace' && (
                  <TeacherWorkspace
                    user={user}
                    classes={classes}
                    sections={teacherSections}
                    students={teacherStudents}
                    posts={posts}
                    exams={exams}
                    libraryFiles={libraryFiles}
                    loading={loadingData}
                    onNotify={notify}
                    onRefreshAll={() => loadRoleWorkspace(user)}
                  />
                )}
                {teacherTab === 'settings' && (
                  <SettingsView
                    user={user}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((d) => !d)}
                    onLogout={handleLogout}
                  />
                )}
              </>
            )}

            {(user.role === 'student' || user.role === 'parent') && (
              <>
                {studentTab === 'home' && (
                  <PostsFeedView
                    user={user}
                    selectedChildId={selectedChildId}
                    posts={posts}
                    loading={loadingData}
                    onPostsChange={setPosts}
                    onNotify={notify}
                    onRefreshPosts={() => loadRoleWorkspace(user)}
                  />
                )}
                {studentTab === 'school' && (
                  <div className="space-y-5 page">
                    <div
                      role="tablist"
                      aria-label="الأنشطة والمصادر المدرسية"
                      className="flex items-center gap-1 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 overflow-x-auto"
                    >
                      {(
                        [
                          { id: 'exams', label: 'الامتحانات' },
                          { id: 'calendar', label: 'التقويم المدرسي' },
                          { id: 'library', label: 'مكتبة الملفات' },
                          { id: 'polls', label: 'الاستبيانات' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={studentSchoolSubTab === t.id}
                          onClick={() => setStudentSchoolSubTab(t.id)}
                          className={`btn min-h-[48px] px-3.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 flex-1 ${
                            studentSchoolSubTab === t.id
                              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    {studentSchoolSubTab === 'exams' && (
                      <ExamsSection
                        role={user.role}
                        exams={exams}
                        classes={classes}
                        onNotify={notify}
                        onRefresh={() => loadRoleWorkspace(user)}
                      />
                    )}
                    {studentSchoolSubTab === 'calendar' && (
                      <CalendarSection
                        role={user.role}
                        events={calendarEvents}
                        onNotify={notify}
                        onRefresh={() => loadRoleWorkspace(user)}
                      />
                    )}
                    {studentSchoolSubTab === 'library' && (
                      <LibrarySection
                        role={user.role}
                        files={libraryFiles}
                        classes={classes}
                        onNotify={notify}
                        onRefresh={() => loadRoleWorkspace(user)}
                      />
                    )}
                    {studentSchoolSubTab === 'polls' && (
                      <PollsSection
                        role={user.role}
                        polls={polls}
                        onNotify={notify}
                        onRefresh={() => loadRoleWorkspace(user)}
                      />
                    )}
                  </div>
                )}
                {studentTab === 'notifications' && (
                  <StudentNotificationsView
                    user={user}
                    selectedChildId={selectedChildId}
                    notifications={notifications}
                    loading={loadingData}
                    onNotificationsChange={setNotifications}
                    onNotify={notify}
                    onNavigateFromNotification={(type, relatedId) => {
                      if (type === 'grade') {
                        setStudentProfileSubTab('grades');
                        setStudentTab('profile');
                      } else if (type === 'homework' && relatedId?.startsWith('hw_miss_')) {
                        setStudentProfileSubTab('homework');
                        setStudentTab('profile');
                      } else if (type === 'attendance') {
                        setStudentProfileSubTab('attendance');
                        setStudentTab('profile');
                      } else if (type === 'behavior') {
                        setStudentProfileSubTab('behavior');
                        setStudentTab('profile');
                      } else if (type === 'message') {
                        setStudentProfileSubTab('messages');
                        setStudentTab('profile');
                      } else if (type === 'exam') {
                        setStudentSchoolSubTab('exams');
                        setStudentTab('school');
                      } else if (type === 'poll') {
                        setStudentSchoolSubTab('polls');
                        setStudentTab('school');
                      } else {
                        setStudentTab('home');
                      }
                    }}
                  />
                )}
                {studentTab === 'profile' && (
                  <StudentProfileView
                    user={user}
                    selectedChildId={selectedChildId}
                    summary={studentSummary}
                    loading={loadingData}
                    initialSubTab={studentProfileSubTab}
                  />
                )}
                {studentTab === 'settings' && (
                  <SettingsView
                    user={user}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((d) => !d)}
                    onLogout={handleLogout}
                  />
                )}
              </>
            )}

            {user.role === 'school_admin' && (
              <>
                {adminTab === 'students' && (
                  <AdminStudentsAndFileView
                    schoolName={user.schoolName || 'المدرسة'}
                    classes={classes}
                    sections={sections}
                    students={students}
                    attendance={attendance}
                    savedCredentials={savedStudentCreds}
                    loading={loadingData}
                    onReload={() => loadRoleWorkspace(user)}
                    onNotify={notify}
                    onOpenAccounting={() => {
                      setAdminOperationTab('tuition');
                      setAdminTab('operations');
                    }}
                  />
                )}
                {adminTab === 'home' && (
                  <PostsFeedView
                    user={user}
                    posts={posts}
                    loading={loadingData}
                    onPostsChange={setPosts}
                    onNotify={notify}
                    onNavigateCompose={() => setAdminTab('compose')}
                    onRefreshPosts={() => loadRoleWorkspace(user)}
                  />
                )}
                {adminTab === 'compose' && (
                  <NewPostView
                    user={user}
                    classes={classes}
                    sections={sections}
                    onNotify={notify}
                    onCreated={(newPost) => {
                      setPosts((prev) => [newPost, ...prev]);
                      setAdminTab('home');
                      void loadRoleWorkspace(user);
                    }}
                  />
                )}
                {adminTab === 'operations' && (
                  <AdminOperationsView
                    schoolName={user.schoolName || 'المدرسة'}
                    classes={classes}
                    sections={sections}
                    teachers={teachers}
                    savedStaffCreds={savedStaffCreds}
                    students={students}
                    tuitionSummaries={tuitionSummaries}
                    attendance={attendance}
                    schedules={schedules}
                    auditLogs={auditLogs}
                    exams={exams}
                    calendarEvents={calendarEvents}
                    polls={polls}
                    libraryFiles={libraryFiles}
                    loading={loadingData}
                    activeTab={adminOperationTab}
                    onTabChange={setAdminOperationTab}
                    onReload={() => loadRoleWorkspace(user)}
                    onNotify={notify}
                  />
                )}
                {adminTab === 'settings' && (
                  <SettingsView
                    user={user}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((d) => !d)}
                    onLogout={handleLogout}
                    cloudSync={cloudSyncProps}
                  />
                )}
              </>
            )}
            </Suspense>
          </PullToRefreshContainer>
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (auto-hidden when keyboard/input focused on iOS) */}
      <nav
        aria-label="التنقل السفلي"
        aria-hidden={keyboardOpen}
        className={`${
          keyboardOpen ? 'hidden' : 'lg:hidden'
        } app-bottom-nav fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 no-print`}
      >
        <div className="relative h-full">
          {/* Sliding top indicator in RTL */}
          <div
            className="nav-indicator absolute top-0 h-0.5 flex justify-center pointer-events-none"
            style={{
              width: `${100 / navItems.length}%`,
              right: 0,
              transform: `translateX(-${activeIndex * 100}%)`,
            }}
          >
            <div className="w-10 h-full rounded-full bg-blue-600 dark:bg-blue-400" />
          </div>

          <div
            className={`h-full grid ${
              navItems.length === 2
                ? 'grid-cols-2'
                : navItems.length === 4
                  ? 'grid-cols-4'
                  : 'grid-cols-5'
            } items-center`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`btn relative h-full min-h-[48px] flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <div className={`relative ${isActive ? 'nav-icon-active' : ''}`}>
                    <Icon className="w-5 h-5" />
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="absolute -top-1.5 -left-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                        {item.badge > 9 ? '9+' : item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-bold truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
        </>
      )}
    </div>
  );
}
