import React, { useState } from 'react';
import {
  CheckCircle2,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type { Student, TeacherSummary } from '../types.ts';

interface AdminControlsViewProps {
  pendingStudents: Student[];
  teachers: TeacherSummary[];
  defaultClassName: string;
  onApproveOrRejectStudent: (
    studentId: string,
    action: 'approve' | 'reject'
  ) => Promise<void>;
  onCreateTeacher: (payload: {
    name: string;
    email: string;
    className: string;
    password: string;
  }) => Promise<void>;
}

export const AdminControlsView: React.FC<AdminControlsViewProps> = ({
  pendingStudents,
  teachers,
  defaultClassName,
  onApproveOrRejectStudent,
  onCreateTeacher,
}) => {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

  // Create Teacher Form
  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherClass, setTeacherClass] = useState(defaultClassName || 'PMDC X1A');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [teacherSuccess, setTeacherSuccess] = useState<string | null>(null);
  const [creatingTeacher, setCreatingTeacher] = useState(false);

  const handleStudentAction = async (
    studentId: string,
    action: 'approve' | 'reject'
  ) => {
    setProcessingId(studentId);
    setApprovalNotice(null);
    try {
      await onApproveOrRejectStudent(studentId, action);
      setApprovalNotice(
        action === 'approve'
          ? 'Student registration approved.'
          : 'Student registration declined.'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeacherError(null);
    setTeacherSuccess(null);
    setCreatingTeacher(true);
    try {
      await onCreateTeacher({
        name: teacherName,
        email: teacherEmail,
        className: teacherClass,
        password: teacherPassword,
      });
      setTeacherSuccess(`Teacher account created for ${teacherName}.`);
      setTeacherName('');
      setTeacherEmail('');
      setTeacherPassword('');
    } catch (err) {
      setTeacherError(
        err instanceof Error ? err.message : 'Failed to create teacher account.'
      );
    } finally {
      setCreatingTeacher(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Pending Student Approvals */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pending Student Approvals
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Review self-registered students before granting portal and kiosk access.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600">
            {pendingStudents.length} pending
          </span>
        </div>

        {approvalNotice && (
          <div className="mx-5 mt-4 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{approvalNotice}</span>
          </div>
        )}

        {pendingStudents.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No pending student registrations awaiting review.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-4">Roll Number</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Biometrics</th>
                  <th className="py-3 px-4 text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {pendingStudents.map((student) => (
                  <tr key={student.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {student.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {student.email}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">
                      {student.rollNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {student.section}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {student.descriptors.length > 0
                        ? `Captured (${student.descriptors.length})`
                        : 'Pending'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={processingId === student.id}
                          onClick={() =>
                            void handleStudentAction(student.id, 'approve')
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={processingId === student.id}
                          onClick={() =>
                            void handleStudentAction(student.id, 'reject')
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Teacher Account Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-1">
            <UserPlus className="w-4 h-4 text-[#2878f0]" />
            <h2 className="text-base font-semibold text-slate-900">
              Create Teacher Account
            </h2>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Assign faculty to a specific class section for attendance and facial scanning.
          </p>

          <form onSubmit={handleTeacherSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="teacher-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Teacher Full Name
              </label>
              <input
                id="teacher-name"
                type="text"
                required
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="Prof. S. Krishnan"
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-email"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Teacher Email
              </label>
              <input
                id="teacher-email"
                type="email"
                required
                value={teacherEmail}
                onChange={(e) => setTeacherEmail(e.target.value)}
                placeholder="faculty@pmdc.edu"
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-class"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Assigned Class
              </label>
              <input
                id="teacher-class"
                type="text"
                required
                value={teacherClass}
                onChange={(e) => setTeacherClass(e.target.value)}
                placeholder="PMDC X1A"
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Password (10+ characters)
              </label>
              <input
                id="teacher-password"
                type="password"
                required
                minLength={10}
                value={teacherPassword}
                onChange={(e) => setTeacherPassword(e.target.value)}
                placeholder="Minimum 10 characters"
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {teacherError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {teacherError}
              </div>
            )}
            {teacherSuccess && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                {teacherSuccess}
              </div>
            )}

            <button
              type="submit"
              disabled={creatingTeacher}
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#1d4ed8] rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50"
            >
              {creatingTeacher ? 'Creating Account...' : 'Create Teacher'}
            </button>
          </form>
        </section>

        {/* Teachers Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Faculty Directory
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Active teachers with class-scoped attendance permissions
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600">
              {teachers.length} teachers
            </span>
          </div>

          {teachers.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No teacher accounts created yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Teacher</th>
                    <th className="py-3 px-4">Assigned Class</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {teachers.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {t.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.email}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{t.className}</td>
                      <td className="py-3 px-4 font-medium text-emerald-700 capitalize">
                        {t.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
