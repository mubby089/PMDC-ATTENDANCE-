import React, { useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ScanFace,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceSettings,
  Student,
} from '../types.ts';

interface DashboardViewProps {
  students: Student[];
  attendance: AttendanceRecord[];
  settings: AttendanceSettings;
  todayDate: string;
  onNavigate: (tab: 'dashboard' | 'students' | 'attendance' | 'scanner' | 'settings') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  students,
  attendance,
  settings,
  todayDate,
  onNavigate,
}) => {
  const stats = useMemo(() => {
    const todayRecords = attendance.filter((a) => a.date === todayDate);
    const presentIds = new Set(
      todayRecords
        .filter((r) => r.status === 'Present' || r.status === 'Late' || r.status === 'Excused')
        .map((r) => r.studentId)
    );
    const total = students.length;
    const present = presentIds.size;
    const absent = Math.max(0, total - present);
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    const biometricReady = students.filter((s) => s.descriptors.length > 0).length;

    return { total, present, absent, rate, biometricReady };
  }, [attendance, students, todayDate]);

  const recentRecords = useMemo(() => {
    return [...attendance]
      .sort((a, b) => {
        const aKey = `${a.date}T${a.checkInTime ?? ''}`;
        const bKey = `${b.date}T${b.checkInTime ?? ''}`;
        return bKey.localeCompare(aKey);
      })
      .slice(0, 6);
  }, [attendance]);

  return (
    <div className="space-y-6">
      {/* Welcome Banner matching PMDC X1A structure */}
      <section className="rounded-xl bg-gradient-to-r from-[#1454c5] to-[#2878f0] text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="max-w-xl">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
            Welcome to {settings.className}
          </h2>
          <p className="mt-2 text-sm text-blue-100 leading-relaxed">
            Automated classroom attendance powered by real-time 128-point facial recognition and multi-frame liveness verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-blue-900 bg-white rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ScanFace className="w-4 h-4" />
            Launch Face Scanner
          </button>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-900/40 border border-white/25 rounded-lg hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            Manage Students
          </button>
        </div>
      </section>

      {/* 4 Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Students</div>
          <div className="mt-3 text-3xl font-bold text-[#246fe0] font-mono">
            {stats.total}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {stats.biometricReady} facial profiles active
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Present Today</div>
          <div className="mt-3 text-3xl font-bold text-emerald-700 font-mono">
            {stats.present}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Checked in for {todayDate}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Absent / Pending</div>
          <div className="mt-3 text-3xl font-bold text-slate-900 font-mono">
            {stats.absent}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Not yet marked present
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Attendance Rate</div>
          <div className="mt-3 text-3xl font-bold text-[#246fe0] font-mono">
            {stats.rate}%
          </div>
          <div className="mt-2 text-xs text-slate-500">
            Session start {settings.sessionStartTime}
          </div>
        </div>
      </div>

      {/* Recent Attendance Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Recent Attendance
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest verified biometric and roll-call check-ins
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
          >
            View All
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentRecords.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="text-sm font-medium text-slate-900">
              No attendance records yet
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Open the Face Scanner to run automated facial check-ins for today&apos;s session.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
            >
              <ScanFace className="w-3.5 h-3.5" />
              Open Face Scanner
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Roll Number</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Time</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {recentRecords.map((record) => {
                  const student = students.find((s) => s.id === record.studentId);
                  if (!student) return null;
                  const timeStr = record.checkInTime
                    ? new Date(record.checkInTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '—';

                  return (
                    <tr key={record.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {student.fullName}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {student.rollNumber}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {record.date}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-600">
                        {timeStr}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {record.method}
                        {record.confidence !== null && (
                          <span className="font-mono text-slate-500">
                            {' '}· {record.confidence.toFixed(1)}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            record.status === 'Present'
                              ? 'text-emerald-700'
                              : record.status === 'Late'
                                ? 'text-amber-700'
                                : record.status === 'Excused'
                                  ? 'text-blue-700'
                                  : 'text-red-700'
                          }`}
                        >
                          {record.status === 'Present' && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {record.status === 'Late' && (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {record.status === 'Absent' && (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          {record.status === 'Excused' && (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                          {record.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
