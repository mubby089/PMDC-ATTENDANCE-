import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, Save } from 'lucide-react';
import type { AttendanceSettings } from '../types.ts';

interface SessionSettingsProps {
  settings: AttendanceSettings;
  todayDate: string;
  onSaveSettings: (next: AttendanceSettings) => Promise<void>;
  onResetSession: (date: string) => Promise<void>;
}

export const SessionSettings: React.FC<SessionSettingsProps> = ({
  settings,
  todayDate,
  onSaveSettings,
  onResetSession,
}) => {
  const [draft, setDraft] = useState<AttendanceSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveSettings(draft);
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const handleResetToday = async () => {
    setResetting(true);
    try {
      await onResetSession(todayDate);
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200"
      >
        <div className="px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Class Session &amp; Recognition Parameters
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure roll-call timing cutoffs and facial vector matching sensitivity for PMDC XI-1.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="set-class"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Section Name
              </label>
              <input
                id="set-class"
                type="text"
                value={draft.className}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, className: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="set-term"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Academic Term
              </label>
              <input
                id="set-term"
                type="text"
                value={draft.academicTerm}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, academicTerm: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="set-room"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Room / Wing
              </label>
              <input
                id="set-room"
                type="text"
                value={draft.roomNumber}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, roomNumber: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="set-instructor"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Homeroom Faculty
              </label>
              <input
                id="set-instructor"
                type="text"
                value={draft.instructorName}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    instructorName: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="set-start-time"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Morning Roll-Call Start Time
              </label>
              <input
                id="set-start-time"
                type="time"
                value={draft.sessionStartTime}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    sessionStartTime: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="set-grace"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                On-Time Grace Window (Minutes)
              </label>
              <input
                id="set-grace"
                type="number"
                min={0}
                max={120}
                value={draft.lateGraceMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    lateGraceMinutes: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <label
                  htmlFor="set-threshold"
                  className="block text-xs font-medium text-slate-700"
                >
                  Euclidean Match Distance Threshold
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Lower values require stricter facial geometry similarity (recommended: 0.45 – 0.50).
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-900">
                d ≤ {draft.matchThreshold.toFixed(2)}
              </span>
            </div>
            <input
              id="set-threshold"
              type="range"
              min={0.35}
              max={0.6}
              step={0.01}
              value={draft.matchThreshold}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  matchThreshold: Number(e.target.value),
                }))
              }
              className="w-full accent-blue-700"
            />
            <div className="flex justify-between text-[11px] text-slate-500 font-mono">
              <span>0.35 (Strict)</span>
              <span>0.48 (Balanced)</span>
              <span>0.60 (Permissive)</span>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-900">
                Multi-Frame Liveness Verification
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Requires consecutive frame agreement and natural eye/pose micro-motion before confirming webcam check-in.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.requireLiveness}
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  requireLiveness: !prev.requireLiveness,
                }))
              }
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                draft.requireLiveness ? 'bg-blue-700' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  draft.requireLiveness ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-xs text-emerald-700 flex items-center gap-1.5">
            {savedNotice && (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Settings saved</span>
              </>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>

      {/* Session Roll Reset */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Clear Today&apos;s Attendance Session
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Removes all recorded check-ins for <span className="font-mono">{todayDate}</span> so you can run a fresh roll call.
          </p>
        </div>
        {confirmReset ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={resetting}
              onClick={handleResetToday}
              className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {resetting ? 'Clearing...' : 'Confirm Reset'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Today&apos;s Roll
          </button>
        )}
      </div>
    </div>
  );
};
