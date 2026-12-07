import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Search,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceSettings,
  AttendanceStatus,
  Student,
} from '../types.ts';

interface AttendanceLedgerProps {
  students: Student[];
  attendance: AttendanceRecord[];
  settings: AttendanceSettings;
  selectedDate: string;
  onDateChange: (date: string) => void;
  onManualStatusUpdate: (
    studentId: string,
    date: string,
    status: AttendanceStatus,
    existingRecord?: AttendanceRecord
  ) => Promise<void>;
  onMarkRemainingAbsent: (date: string) => Promise<void>;
}

type FilterOption = 'All' | AttendanceStatus | 'Unrecorded';

export const AttendanceLedger: React.FC<AttendanceLedgerProps> = ({
  students,
  attendance,
  settings,
  selectedDate,
  onDateChange,
  onManualStatusUpdate,
  onMarkRemainingAbsent,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterOption>('All');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [markingAbsent, setMarkingAbsent] = useState(false);

  const rows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return students
      .map((student) => {
        const record = attendance.find(
          (a) => a.studentId === student.id && a.date === selectedDate
        );
        const effectiveStatus: AttendanceStatus | 'Unrecorded' = record
          ? record.status
          : 'Unrecorded';
        return { student, record, effectiveStatus };
      })
      .filter(({ student, effectiveStatus }) => {
        if (statusFilter !== 'All' && effectiveStatus !== statusFilter) {
          return false;
        }
        if (!query) return true;
        return (
          student.fullName.toLowerCase().includes(query) ||
          student.rollNumber.toLowerCase().includes(query) ||
          student.email.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => a.student.rollNumber.localeCompare(b.student.rollNumber));
  }, [attendance, searchQuery, selectedDate, statusFilter, students]);

  const summary = useMemo(() => {
    const dateRecords = attendance.filter((a) => a.date === selectedDate);
    const present = dateRecords.filter((r) => r.status === 'Present').length;
    const late = dateRecords.filter((r) => r.status === 'Late').length;
    const absent = dateRecords.filter((r) => r.status === 'Absent').length;
    const excused = dateRecords.filter((r) => r.status === 'Excused').length;
    const unrecorded = Math.max(0, students.length - dateRecords.length);
    return { present, late, absent, excused, unrecorded };
  }, [attendance, selectedDate, students.length]);

  const handleStatusChange = async (
    studentId: string,
    nextStatus: AttendanceStatus,
    existingRecord?: AttendanceRecord
  ) => {
    setSavingId(studentId);
    try {
      await onManualStatusUpdate(studentId, selectedDate, nextStatus, existingRecord);
    } finally {
      setSavingId(null);
    }
  };

  const handleCloseRoll = async () => {
    setMarkingAbsent(true);
    try {
      await onMarkRemainingAbsent(selectedDate);
    } finally {
      setMarkingAbsent(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Class',
      'Roll Number',
      'Student Name',
      'Status',
      'Check-In Time',
      'Method',
      'Confidence (%)',
      'Liveness Verified',
    ];

    const csvRows = rows.map(({ student, record, effectiveStatus }) => {
      const timeStr = record?.checkInTime
        ? new Date(record.checkInTime).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : '';
      return [
        selectedDate,
        settings.className,
        student.rollNumber,
        `"${student.fullName.replace(/"/g, '""')}"`,
        effectiveStatus,
        timeStr,
        record?.method ?? '',
        record?.confidence !== null && record?.confidence !== undefined
          ? record.confidence.toFixed(1)
          : '',
        record?.livenessVerified ? 'Yes' : 'No',
      ].join(',');
    });

    const csvContent = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${settings.className.replace(/\s+/g, '-')}-Attendance-${selectedDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Toolbar & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label
              htmlFor="ledger-date"
              className="block text-[11px] font-medium text-slate-500 mb-1"
            >
              Session Date
            </label>
            <input
              id="ledger-date"
              type="date"
              value={selectedDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="min-w-[220px] flex-1 sm:flex-initial">
            <label
              htmlFor="ledger-search"
              className="block text-[11px] font-medium text-slate-500 mb-1"
            >
              Search Roster
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="ledger-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name or Roll ID..."
                className="w-full pl-8 pr-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.unrecorded > 0 && (
            <button
              type="button"
              disabled={markingAbsent}
              onClick={handleCloseRoll}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <UserX className="w-3.5 h-3.5" />
              {markingAbsent
                ? 'Closing Roll...'
                : `Mark ${summary.unrecorded} Remaining Absent`}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Segmented Status Filter + Compact Summary Line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              'All',
              'Present',
              'Late',
              'Absent',
              'Excused',
              'Unrecorded',
            ] as FilterOption[]
          ).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setStatusFilter(option)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === option
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-600 flex items-center gap-2 font-mono">
          <span>{summary.present} Present</span>
          <span aria-hidden="true">·</span>
          <span>{summary.late} Late</span>
          <span aria-hidden="true">·</span>
          <span>{summary.absent} Absent</span>
          <span aria-hidden="true">·</span>
          <span>{summary.unrecorded} Unrecorded</span>
        </div>
      </div>

      {/* High-Density Attendance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="text-sm font-medium text-slate-900">
              No matching student records
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Adjust your search filter or switch session date to inspect records.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Roll ID</th>
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Check-In Time</th>
                  <th className="py-3 px-4">Verification Method</th>
                  <th className="py-3 px-4 text-right">Match</th>
                  <th className="py-3 px-4 text-right">Update Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {rows.map(({ student, record, effectiveStatus }) => {
                  const timeDisplay = record?.checkInTime
                    ? new Date(record.checkInTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : '—';

                  return (
                    <tr
                      key={student.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {student.rollNumber}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {student.photoUrl ? (
                            <img
                              src={student.photoUrl}
                              alt={student.fullName}
                              referrerPolicy="no-referrer"
                              className="w-7 h-7 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-semibold text-slate-600 shrink-0">
                              {student.fullName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {student.fullName}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {student.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            effectiveStatus === 'Present'
                              ? 'text-emerald-700'
                              : effectiveStatus === 'Late'
                                ? 'text-amber-700'
                                : effectiveStatus === 'Absent'
                                  ? 'text-red-700'
                                  : effectiveStatus === 'Excused'
                                    ? 'text-blue-700'
                                    : 'text-slate-500'
                          }`}
                        >
                          {effectiveStatus === 'Present' && (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          {effectiveStatus === 'Late' && (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {effectiveStatus === 'Absent' && (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          {effectiveStatus === 'Excused' && (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                          {effectiveStatus}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                        {timeDisplay}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {record ? (
                          <span>
                            {record.method}
                            {record.livenessVerified ? ' · Liveness' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Awaiting scan</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                        {record?.confidence !== null &&
                        record?.confidence !== undefined
                          ? `${record.confidence.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <select
                          aria-label={`Attendance status for ${student.fullName}`}
                          disabled={savingId === student.id}
                          value={record?.status ?? ''}
                          onChange={(e) => {
                            const val = e.target.value as AttendanceStatus;
                            if (val) {
                              void handleStatusChange(student.id, val, record);
                            }
                          }}
                          className="px-2.5 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:opacity-50"
                        >
                          <option value="" disabled>
                            Set status...
                          </option>
                          <option value="Present">Present</option>
                          <option value="Late">Late</option>
                          <option value="Excused">Excused</option>
                          <option value="Absent">Absent</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
