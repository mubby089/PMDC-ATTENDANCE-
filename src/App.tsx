import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanFace,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppStateResponse,
  AttendanceRecord,
  AttendanceSettings,
  AttendanceStatus,
  AuthBootstrapResponse,
  AuthUser,
  Student,
  TeacherSummary,
} from './types.ts';
import {
  extractDescriptorFromImageUrl,
  loadFaceModels,
} from './lib/faceEngine.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { StudentPortal } from './components/StudentPortal.tsx';
import { AdminControlsView } from './components/AdminControlsView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { CheckInKiosk } from './components/CheckInKiosk.tsx';
import { AttendanceLedger } from './components/AttendanceLedger.tsx';
import { StudentRoster } from './components/StudentRoster.tsx';
import { SessionSettings } from './components/SessionSettings.tsx';

type ActiveTab =
  | 'dashboard'
  | 'approvals'
  | 'students'
  | 'attendance'
  | 'scanner'
  | 'settings';

function getLocalDateIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  // Auth token stored strictly in React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [portalClassName, setPortalClassName] = useState('PMDC X1A');

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [pendingStudents, setPendingStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<TeacherSummary[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [settings, setSettings] = useState<AttendanceSettings>({
    className: 'PMDC X1A',
    academicTerm: '2026–2027 · Term 2',
    roomNumber: 'Lab 204 · North Wing',
    instructorName: 'Faculty Desk',
    sessionStartTime: '08:30',
    lateGraceMinutes: 10,
    matchThreshold: 0.48,
    requireLiveness: true,
  });

  const [loadingState, setLoadingState] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getLocalDateIso);
  const [enrollTrigger, setEnrollTrigger] = useState(0);

  const todayDate = useMemo(() => getLocalDateIso(), []);

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    setAuthUser(null);
    setStudents([]);
    setPendingStudents([]);
    setTeachers([]);
    setAttendance([]);
    setActiveTab('dashboard');
  }, []);

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers);
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      if (options.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...options, headers });
      if (res.status === 401) {
        handleLogout();
        throw new Error('Session expired. Please log in again.');
      }
      return res;
    },
    [authToken, handleLogout]
  );

  // Check bootstrap status & load facial models in background
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/bootstrap');
        if (res.ok) {
          const data = (await res.json()) as AuthBootstrapResponse;
          if (!cancelled) {
            setHasAdmin(data.hasAdmin);
            setPortalClassName(data.className);
          }
        }
      } finally {
        if (!cancelled) setBootstrapLoading(false);
      }

      try {
        await loadFaceModels();
        if (!cancelled) setModelsReady(true);
      } catch (err) {
        if (!cancelled) {
          setModelsError(
            err instanceof Error
              ? err.message
              : 'Could not load facial recognition model weights.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchScopedState = useCallback(async () => {
    if (!authToken) return null;
    setLoadingState(true);
    try {
      const res = await apiFetch('/api/state');
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      const data = (await res.json()) as AppStateResponse;
      setAuthUser(data.user);
      setStudents(data.students);
      setPendingStudents(data.pendingStudents);
      setTeachers(data.teachers);
      setAttendance(data.attendance);
      setSettings(data.settings);
      setLoadError(null);
      return data;
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Failed to load attendance workspace.'
      );
      return null;
    } finally {
      setLoadingState(false);
    }
  }, [apiFetch, authToken]);

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    (async () => {
      const state = await fetchScopedState();
      if (
        !cancelled &&
        state &&
        modelsReady &&
        (state.user.role === 'admin' || state.user.role === 'teacher')
      ) {
        const unindexed = state.students.filter(
          (s) => s.descriptors.length === 0 && s.photoUrl
        );
        if (unindexed.length > 0) {
          const updates: Array<{ id: string; descriptors: number[][] }> = [];
          for (const student of unindexed) {
            const descriptor = await extractDescriptorFromImageUrl(
              student.photoUrl
            );
            if (descriptor) {
              updates.push({ id: student.id, descriptors: [descriptor] });
            }
          }
          if (!cancelled && updates.length > 0) {
            await apiFetch('/api/students/seed-descriptors', {
              method: 'POST',
              body: JSON.stringify({ updates }),
            });
            await fetchScopedState();
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiFetch, authToken, fetchScopedState, modelsReady]);

  const handleCheckInSuccess = useCallback(
    async (payload: {
      studentId: string;
      method: 'Facial Recognition' | 'Photo Verification';
      confidence: number;
      livenessVerified: boolean;
    }) => {
      const res = await apiFetch('/api/attendance/checkin', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          date: todayDate,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || 'Failed to record attendance.');
      }
      const result = (await res.json()) as {
        record: AttendanceRecord;
        alreadyCheckedIn: boolean;
        student: Student;
      };
      setAttendance((prev) => {
        const filtered = prev.filter((a) => a.id !== result.record.id);
        return [result.record, ...filtered];
      });
      return result;
    },
    [apiFetch, todayDate]
  );

  const handleManualStatusUpdate = useCallback(
    async (
      studentId: string,
      date: string,
      status: AttendanceStatus,
      existingRecord?: AttendanceRecord
    ) => {
      if (existingRecord) {
        const res = await apiFetch(`/api/attendance/${existingRecord.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            status,
            method: 'Manual Override',
          }),
        });
        if (!res.ok) throw new Error('Failed to update attendance record.');
        const updated = (await res.json()) as AttendanceRecord;
        setAttendance((prev) =>
          prev.map((a) => (a.id === updated.id ? updated : a))
        );
      } else {
        const res = await apiFetch('/api/attendance/checkin', {
          method: 'POST',
          body: JSON.stringify({
            studentId,
            date,
            status,
            method: 'Manual Override',
            confidence: null,
            livenessVerified: false,
            allowUpdate: true,
          }),
        });
        if (!res.ok) throw new Error('Failed to record manual attendance.');
        const result = (await res.json()) as { record: AttendanceRecord };
        setAttendance((prev) => [result.record, ...prev]);
      }
    },
    [apiFetch]
  );

  const handleMarkRemainingAbsent = useCallback(
    async (date: string) => {
      const res = await apiFetch('/api/attendance/mark-absent', {
        method: 'POST',
        body: JSON.stringify({ date }),
      });
      if (!res.ok) throw new Error('Failed to close roll.');
      const data = (await res.json()) as { attendance: AttendanceRecord[] };
      setAttendance(data.attendance);
    },
    [apiFetch]
  );

  const handleAddStudent = useCallback(
    async (payload: {
      rollNumber: string;
      fullName: string;
      section: string;
      email: string;
      guardianContact: string;
      photoUrl: string;
      descriptors: number[][];
    }) => {
      const res = await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || 'Could not enroll student.');
      }
      const created = (await res.json()) as Student;
      setStudents((prev) => [...prev, created]);
    },
    [apiFetch]
  );

  const handleUpdateStudentBiometrics = useCallback(
    async (
      studentId: string,
      payload: { photoUrl?: string; descriptors: number[][] }
    ) => {
      const res = await apiFetch(`/api/students/${studentId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Could not update facial biometrics.');
      const updated = (await res.json()) as Student;
      setStudents((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s))
      );
      if (authUser && authUser.id === studentId) {
        setAuthUser((prev) =>
          prev
            ? {
                ...prev,
                photoUrl: updated.photoUrl,
                descriptors: updated.descriptors,
              }
            : prev
        );
      }
    },
    [apiFetch, authUser]
  );

  const handleDeleteStudent = useCallback(
    async (studentId: string) => {
      const res = await apiFetch(`/api/students/${studentId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Could not remove student.');
      setStudents((prev) => prev.filter((s) => s.id !== studentId));
      setAttendance((prev) => prev.filter((a) => a.studentId !== studentId));
    },
    [apiFetch]
  );

  const handleApproveOrRejectStudent = useCallback(
    async (studentId: string, action: 'approve' | 'reject') => {
      const res = await apiFetch(`/api/admin/students/${studentId}/${action}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || 'Action failed.');
      }
      const data = (await res.json()) as { student: Student };
      setPendingStudents((prev) => prev.filter((s) => s.id !== studentId));
      if (action === 'approve') {
        setStudents((prev) => [...prev, data.student]);
      }
    },
    [apiFetch]
  );

  const handleCreateTeacher = useCallback(
    async (payload: {
      name: string;
      email: string;
      className: string;
      password: string;
    }) => {
      const res = await apiFetch('/api/admin/teachers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error || 'Could not create teacher.');
      }
      const created = (await res.json()) as TeacherSummary;
      setTeachers((prev) => [...prev, created]);
    },
    [apiFetch]
  );

  const handleSaveSettings = useCallback(
    async (next: AttendanceSettings) => {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error('Failed to save settings.');
      const saved = (await res.json()) as AttendanceSettings;
      setSettings(saved);
    },
    [apiFetch]
  );

  const handleResetSession = useCallback(
    async (date: string) => {
      const res = await apiFetch(`/api/attendance/session/${date}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to reset session.');
      setAttendance((prev) => prev.filter((a) => a.date !== date));
    },
    [apiFetch]
  );

  if (bootstrapLoading) {
    return (
      <div className="min-h-screen bg-[#f1f5f9] flex items-center justify-center text-sm text-slate-600">
        Loading PMDC X1A Portal...
      </div>
    );
  }

  if (!authToken || !authUser) {
    return (
      <AuthPortal
        hasAdmin={hasAdmin}
        className={portalClassName}
        modelsReady={modelsReady}
        onAuthSuccess={(token, user) => {
          setAuthToken(token);
          setAuthUser(user);
          setHasAdmin(true);
        }}
      />
    );
  }

  // Student Role Portal
  if (authUser.role === 'student') {
    return (
      <StudentPortal
        user={authUser}
        className={settings.className}
        attendance={attendance}
        modelsReady={modelsReady}
        onUpdateOwnBiometrics={(payload) =>
          handleUpdateStudentBiometrics(authUser.id, payload)
        }
        onLogout={handleLogout}
      />
    );
  }

  // Teacher & Admin Navigation Items
  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(authUser.role === 'admin'
      ? [
          {
            id: 'approvals' as ActiveTab,
            label:
              pendingStudents.length > 0
                ? `Approvals (${pendingStudents.length})`
                : 'Approvals & Faculty',
            icon: ShieldCheck,
          },
        ]
      : []),
    { id: 'students', label: 'Students', icon: Users },
    { id: 'attendance', label: 'Attendance', icon: ClipboardList },
    { id: 'scanner', label: 'Face Scanner', icon: ScanFace },
    ...(authUser.role === 'admin'
      ? [{ id: 'settings' as ActiveTab, label: 'Settings', icon: Settings }]
      : []),
  ];

  const pageTitleMap: Record<ActiveTab, string> = {
    dashboard:
      authUser.role === 'teacher'
        ? `Teacher Dashboard · ${authUser.section || settings.className}`
        : 'Admin Control Panel',
    approvals: 'Approvals & Faculty',
    students: 'Student Management',
    attendance: 'Attendance Records',
    scanner: 'Face Scanner',
    settings: 'Session Settings',
  };

  return (
    <div className="min-h-screen bg-[#f3f6fc] text-[#17243b] flex">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-slate-950/50 z-30 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[250px] bg-[#101d35] text-white flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#2878f0] flex items-center justify-center font-display font-bold text-sm text-white shrink-0">
              X1
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap truncate">
              {settings.className}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 text-slate-300 hover:text-white"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5">
          <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-[#8295b4]">
            Main Menu
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#2878f0] text-white'
                    : 'text-[#bdcce1] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-5 border-t border-white/10 text-xs text-[#9eb4d4] space-y-2">
          <div>
            <div className="font-medium text-white truncate">{authUser.name}</div>
            <div className="capitalize">
              {authUser.role}
              {authUser.section ? ` · ${authUser.section}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-red-600/90 rounded-lg hover:bg-red-600 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 whitespace-nowrap">
                {settings.className}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">
                {pageTitleMap[activeTab]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('students');
                setEnrollTrigger((c) => c + 1);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2878f0] rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Student
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] w-full mx-auto">
          {loadingState ? (
            <div className="space-y-4">
              <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : loadError ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center max-w-md mx-auto mt-10">
              <div className="text-sm font-semibold text-slate-900">
                Unable to load attendance workspace
              </div>
              <p className="text-xs text-slate-600 mt-1">{loadError}</p>
              <button
                type="button"
                onClick={() => void fetchScopedState()}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  students={students}
                  attendance={attendance}
                  settings={settings}
                  todayDate={todayDate}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'approvals' && authUser.role === 'admin' && (
                <AdminControlsView
                  pendingStudents={pendingStudents}
                  teachers={teachers}
                  defaultClassName={settings.className}
                  onApproveOrRejectStudent={handleApproveOrRejectStudent}
                  onCreateTeacher={handleCreateTeacher}
                />
              )}

              {activeTab === 'scanner' && (
                <CheckInKiosk
                  students={students}
                  attendance={attendance}
                  settings={settings}
                  todayDate={todayDate}
                  modelsReady={modelsReady}
                  modelsError={modelsError}
                  onCheckInSuccess={handleCheckInSuccess}
                  onGoToEnrollment={() => {
                    setActiveTab('students');
                    setEnrollTrigger((c) => c + 1);
                  }}
                />
              )}

              {activeTab === 'attendance' && (
                <AttendanceLedger
                  students={students}
                  attendance={attendance}
                  settings={settings}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  onManualStatusUpdate={handleManualStatusUpdate}
                  onMarkRemainingAbsent={handleMarkRemainingAbsent}
                />
              )}

              {activeTab === 'students' && (
                <StudentRoster
                  students={students}
                  modelsReady={modelsReady}
                  onAddStudent={handleAddStudent}
                  onUpdateStudentBiometrics={handleUpdateStudentBiometrics}
                  onDeleteStudent={handleDeleteStudent}
                  openEnrollTrigger={enrollTrigger}
                />
              )}

              {activeTab === 'settings' && authUser.role === 'admin' && (
                <SessionSettings
                  settings={settings}
                  todayDate={todayDate}
                  onSaveSettings={handleSaveSettings}
                  onResetSession={handleResetSession}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
