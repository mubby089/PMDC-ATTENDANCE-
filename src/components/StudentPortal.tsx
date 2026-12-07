import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  LogOut,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { AttendanceRecord, AuthUser } from '../types.ts';
import {
  detectSingleFaceWithBiometrics,
  loadFaceModels,
} from '../lib/faceEngine.ts';

interface StudentPortalProps {
  user: AuthUser;
  className: string;
  attendance: AttendanceRecord[];
  modelsReady: boolean;
  onUpdateOwnBiometrics: (payload: {
    photoUrl?: string;
    descriptors: number[][];
  }) => Promise<void>;
  onLogout: () => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  user,
  className,
  attendance,
  modelsReady,
  onUpdateOwnBiometrics,
  onLogout,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [camActive, setCamActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = attendance.length;
    const present = attendance.filter(
      (r) => r.status === 'Present' || r.status === 'Late' || r.status === 'Excused'
    ).length;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, rate };
  }, [attendance]);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  };

  const startCamera = async () => {
    setError(null);
    setFeedback(null);
    try {
      await loadFaceModels();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam unavailable. Upload a portrait photo instead.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch (err) {
      stopCamera();
      setError(err instanceof Error ? err.message : 'Unable to start camera.');
    }
  };

  const captureFaceSample = async () => {
    if (!videoRef.current || !camActive) return;
    setCapturing(true);
    setError(null);
    try {
      const video = videoRef.current;
      const detection = await detectSingleFaceWithBiometrics(video, 416);
      if (!detection) {
        setError('No face detected. Face the camera clearly in good lighting.');
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      let photoUrl = user.photoUrl;
      if (ctx) {
        const minDim = Math.min(video.videoWidth, video.videoHeight);
        const sx = (video.videoWidth - minDim) / 2;
        const sy = (video.videoHeight - minDim) / 2;
        ctx.translate(400, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, sx, sy, minDim, minDim, 0, 0, 400, 400);
        photoUrl = canvas.toDataURL('image/jpeg', 0.88);
      }

      await onUpdateOwnBiometrics({
        photoUrl,
        descriptors: [Array.from(detection.descriptor)],
      });
      setFeedback('Facial biometric template updated successfully.');
      stopCamera();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save facial template.');
    } finally {
      setCapturing(false);
    }
  };

  const handleUploadPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setFeedback(null);
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setCapturing(true);
      try {
        await loadFaceModels();
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not decode image file.'));
          img.src = reader.result as string;
        });
        const detection = await detectSingleFaceWithBiometrics(img, 416);
        if (!detection) {
          setError('No face found in uploaded photo. Choose a clear front-facing photo.');
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 400;
        const ctx = canvas.getContext('2d');
        let finalPhotoUrl = reader.result as string;
        if (ctx) {
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, 400, 400);
          finalPhotoUrl = canvas.toDataURL('image/jpeg', 0.88);
        }

        await onUpdateOwnBiometrics({
          photoUrl: finalPhotoUrl,
          descriptors: [Array.from(detection.descriptor)],
        });
        setFeedback('Facial biometric template saved from portrait photo.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Biometric update failed.');
      } finally {
        setCapturing(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="min-h-screen bg-[#f1f5f9] text-[#172554] flex flex-col">
      <header className="bg-[#101d35] text-white px-6 lg:px-10 py-4 border-b border-white/10">
        <div className="max-w-[1150px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#2878f0] flex items-center justify-center font-display font-bold text-sm text-white shrink-0">
              X1
            </div>
            <span className="font-display text-lg font-bold tracking-tight">
              {className}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs sm:text-sm">
            <span className="text-[#bdcce1]">
              {user.name} · Student
            </span>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onLogout();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1150px] mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Profile & Biometric Status Card */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-4">
              {user.photoUrl ? (
                <img
                  src={user.photoUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-lg font-bold text-slate-600 shrink-0">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {user.name}
                </h2>
                <div className="text-xs text-slate-600 mt-0.5 font-mono">
                  {user.rollNumber || 'No Roll ID'} · {user.section || className}
                </div>
                <div className="text-xs font-medium text-emerald-700 mt-1">
                  Account Approved
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">Facial Biometric Profile</span>
                <span
                  className={`font-semibold ${
                    user.descriptors.length > 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {user.descriptors.length > 0
                    ? `Active (${user.descriptors.length} vector)`
                    : 'Not enrolled yet'}
                </span>
              </div>

              {camActive && (
                <div className="bg-slate-950 rounded-lg overflow-hidden aspect-[4/3]">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadPhoto}
                  className="hidden"
                />
                {camActive ? (
                  <>
                    <button
                      type="button"
                      disabled={capturing}
                      onClick={captureFaceSample}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {capturing ? 'Indexing...' : 'Save Face Sample'}
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <CameraOff className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!modelsReady}
                    onClick={startCamera}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1d4ed8] rounded-lg hover:bg-blue-800 disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {user.descriptors.length > 0
                      ? 'Update Face via Camera'
                      : 'Enroll Face via Camera'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={!modelsReady || capturing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Photo
                </button>
              </div>

              {feedback && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  {feedback}
                </div>
              )}
              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
            </div>
          </section>

          {/* My Attendance Records (7 cols) */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  My Attendance
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verified check-in history for {user.section || className}
                </p>
              </div>
              <div className="text-xs font-mono text-slate-700">
                {stats.present} / {stats.total} attended ({stats.rate}%)
              </div>
            </div>

            {attendance.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="text-sm font-medium text-slate-900">
                  No attendance records yet
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Your attendance check-ins will appear here once recorded in class.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {attendance.map((record) => {
                      const timeStr = record.checkInTime
                        ? new Date(record.checkInTime).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—';
                      return (
                        <tr key={record.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-slate-800">
                            {record.date}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">
                            {timeStr}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {record.method}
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
      </main>
    </div>
  );
};
