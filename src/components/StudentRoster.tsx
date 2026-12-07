import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { Student } from '../types.ts';
import {
  detectSingleFaceWithBiometrics,
  loadFaceModels,
} from '../lib/faceEngine.ts';

interface StudentRosterProps {
  students: Student[];
  modelsReady: boolean;
  onAddStudent: (payload: {
    rollNumber: string;
    fullName: string;
    section: string;
    email: string;
    guardianContact: string;
    photoUrl: string;
    descriptors: number[][];
  }) => Promise<void>;
  onUpdateStudentBiometrics: (
    studentId: string,
    payload: { photoUrl?: string; descriptors: number[][] }
  ) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  openEnrollTrigger?: number;
}

export const StudentRoster: React.FC<StudentRosterProps> = ({
  students,
  modelsReady,
  onAddStudent,
  onUpdateStudentBiometrics,
  onDeleteStudent,
  openEnrollTrigger,
}) => {
  const [showEnrollPanel, setShowEnrollPanel] = useState(false);
  const [reEnrollTarget, setReEnrollTarget] = useState<Student | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form fields
  const [rollNumber, setRollNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [section, setSection] = useState('PMDC X1A');
  const [email, setEmail] = useState('');
  const [guardianContact, setGuardianContact] = useState('');

  // Biometric capture state
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string>('');
  const [capturedDescriptors, setCapturedDescriptors] = useState<number[][]>([]);
  const [captureFeedback, setCaptureFeedback] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Webcam state for enrollment
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [capturingFrame, setCapturingFrame] = useState(false);

  const suggestNextRoll = useCallback(() => {
    const nextNum = students.length + 1;
    return `X1A-${String(nextNum).padStart(3, '0')}`;
  }, [students.length]);

  const stopEnrollmentCamera = useCallback(() => {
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
  }, []);

  const resetEnrollmentForm = useCallback(() => {
    stopEnrollmentCamera();
    setReEnrollTarget(null);
    setRollNumber(suggestNextRoll());
    setFullName('');
    setSection('PMDC X1A');
    setEmail('');
    setGuardianContact('');
    setCapturedPhotoUrl('');
    setCapturedDescriptors([]);
    setCaptureFeedback('');
    setFormError(null);
    setCamError(null);
  }, [stopEnrollmentCamera, suggestNextRoll]);

  useEffect(() => {
    if (openEnrollTrigger && openEnrollTrigger > 0) {
      resetEnrollmentForm();
      setShowEnrollPanel(true);
    }
  }, [openEnrollTrigger, resetEnrollmentForm]);

  useEffect(() => {
    return () => {
      stopEnrollmentCamera();
    };
  }, [stopEnrollmentCamera]);

  const openNewEnrollment = () => {
    resetEnrollmentForm();
    setShowEnrollPanel(true);
  };

  const openReEnroll = (student: Student) => {
    stopEnrollmentCamera();
    setReEnrollTarget(student);
    setRollNumber(student.rollNumber);
    setFullName(student.fullName);
    setSection(student.section || 'PMDC X1A');
    setEmail(student.email);
    setGuardianContact(student.guardianContact);
    setCapturedPhotoUrl(student.photoUrl);
    setCapturedDescriptors([]);
    setCaptureFeedback('Capture at least 1 clear facial sample to update biometrics.');
    setFormError(null);
    setCamError(null);
    setShowEnrollPanel(true);
  };

  const startEnrollmentCamera = async () => {
    setCamError(null);
    try {
      await loadFaceModels();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Webcam unavailable in this browser context. Upload a portrait photo instead.'
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch (err) {
      stopEnrollmentCamera();
      setCamError(
        err instanceof Error
          ? err.message
          : 'Could not start camera for enrollment.'
      );
    }
  };

  const captureWebcamSample = async () => {
    if (!videoRef.current || !camActive) return;
    setCapturingFrame(true);
    setFormError(null);
    try {
      const video = videoRef.current;
      const detection = await detectSingleFaceWithBiometrics(video, 416);
      if (!detection) {
        setCaptureFeedback(
          'No face detected in frame. Center your face with even lighting and try again.'
        );
        return;
      }

      // Render crisp mirrored JPEG snapshot for profile photo
      const snapCanvas = document.createElement('canvas');
      const size = 400;
      snapCanvas.width = size;
      snapCanvas.height = size;
      const ctx = snapCanvas.getContext('2d');
      if (ctx) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const minDim = Math.min(vw, vh);
        const sx = (vw - minDim) / 2;
        const sy = (vh - minDim) / 2;
        ctx.translate(size, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, sx, sy, minDim, minDim, 0, 0, size, size);
        if (!capturedPhotoUrl || capturedDescriptors.length === 0) {
          setCapturedPhotoUrl(snapCanvas.toDataURL('image/jpeg', 0.88));
        }
      }

      const nextDescriptors = [
        ...capturedDescriptors,
        Array.from(detection.descriptor),
      ];
      setCapturedDescriptors(nextDescriptors);
      setCaptureFeedback(
        `Captured facial sample ${nextDescriptors.length} (detection confidence ${(
          detection.score * 100
        ).toFixed(0)}%). Capture up to 3 samples for multi-angle accuracy.`
      );
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to capture facial sample.'
      );
    } finally {
      setCapturingFrame(false);
    }
  };

  const handleUploadPortrait = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);

    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const dataUrl = reader.result;
      setCapturingFrame(true);
      try {
        await loadFaceModels();
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not read uploaded image.'));
          img.src = dataUrl;
        });

        const detection = await detectSingleFaceWithBiometrics(img, 416);
        if (!detection) {
          setFormError(
            'No clear face found in uploaded photo. Please choose a front-facing portrait.'
          );
          return;
        }

        // Resize to square thumbnail for clean storage
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = 400;
        thumbCanvas.height = 400;
        const ctx = thumbCanvas.getContext('2d');
        let finalPhotoUrl = dataUrl;
        if (ctx) {
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, 400, 400);
          finalPhotoUrl = thumbCanvas.toDataURL('image/jpeg', 0.88);
        }

        setCapturedPhotoUrl(finalPhotoUrl);
        const nextDescriptors = [
          ...capturedDescriptors,
          Array.from(detection.descriptor),
        ];
        setCapturedDescriptors(nextDescriptors);
        setCaptureFeedback(
          `Extracted 128-d biometric template from photo (${nextDescriptors.length} sample${
            nextDescriptors.length > 1 ? 's' : ''
          } ready).`
        );
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : 'Failed to extract facial template.'
        );
      } finally {
        setCapturingFrame(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (capturedDescriptors.length === 0) {
      setFormError(
        'Capture at least one facial biometric sample via camera or photo upload before saving.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (reEnrollTarget) {
        await onUpdateStudentBiometrics(reEnrollTarget.id, {
          photoUrl: capturedPhotoUrl || reEnrollTarget.photoUrl,
          descriptors: capturedDescriptors,
        });
      } else {
        if (!rollNumber.trim() || !fullName.trim()) {
          setFormError('Roll number and full name are required.');
          setSubmitting(false);
          return;
        }
        await onAddStudent({
          rollNumber: rollNumber.trim().toUpperCase(),
          fullName: fullName.trim(),
          section: section.trim() || 'PMDC X1A',
          email: email.trim(),
          guardianContact: guardianContact.trim(),
          photoUrl: capturedPhotoUrl,
          descriptors: capturedDescriptors,
        });
      }
      stopEnrollmentCamera();
      setShowEnrollPanel(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save student record.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Student Management
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {students.length} registered students ·{' '}
            {students.filter((s) => s.descriptors.length > 0).length} active facial
            biometric profiles
          </p>
        </div>
        <button
          type="button"
          onClick={openNewEnrollment}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Enroll Student
        </button>
      </div>

      {/* Enrollment / Re-Enrollment Panel */}
      {showEnrollPanel && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {reEnrollTarget
                  ? `Update Facial Biometrics — ${reEnrollTarget.fullName}`
                  : 'Enroll New PMDC XI-1 Student'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Capture 1–3 facial angles via webcam or upload a clear ID portrait.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                stopEnrollmentCamera();
                setShowEnrollPanel(false);
              }}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
              aria-label="Close enrollment panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          >
            {/* Left 6 cols: Biometric Capture */}
            <div className="lg:col-span-6 space-y-3">
              <div className="relative bg-slate-950 rounded-xl aspect-[4/3] overflow-hidden flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] ${
                    camActive ? 'block' : 'hidden'
                  }`}
                />
                {!camActive && capturedPhotoUrl && (
                  <img
                    src={capturedPhotoUrl}
                    alt="Captured student portrait"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
                {!camActive && !capturedPhotoUrl && (
                  <div className="px-6 text-center">
                    <Camera className="w-8 h-8 text-slate-500 mx-auto mb-2.5" />
                    <div className="text-xs font-medium text-slate-200">
                      Facial Capture Standby
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                      {camError ??
                        'Start the camera to capture facial embeddings, or upload a portrait photo.'}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {camActive ? (
                  <>
                    <button
                      type="button"
                      disabled={capturingFrame || !modelsReady}
                      onClick={captureWebcamSample}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {capturingFrame ? 'Extracting...' : 'Capture Face Sample'}
                    </button>
                    <button
                      type="button"
                      onClick={stopEnrollmentCamera}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <CameraOff className="w-3.5 h-3.5" />
                      Stop Camera
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!modelsReady}
                    onClick={startEnrollmentCamera}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Open Enrollment Camera
                  </button>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadPortrait}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={!modelsReady || capturingFrame}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Portrait
                </button>
              </div>

              {captureFeedback && (
                <div className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{captureFeedback}</span>
                </div>
              )}
            </div>

            {/* Right 6 cols: Student Metadata Fields */}
            <div className="lg:col-span-6 space-y-4">
              {!reEnrollTarget && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="enroll-name"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Full Name
                      </label>
                      <input
                        id="enroll-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Student full name"
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="enroll-roll"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Roll Number
                      </label>
                      <input
                        id="enroll-roll"
                        type="text"
                        required
                        value={rollNumber}
                        onChange={(e) => setRollNumber(e.target.value)}
                        placeholder="X1A-006"
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="enroll-section"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Class / Section
                      </label>
                      <input
                        id="enroll-section"
                        type="text"
                        required
                        value={section}
                        onChange={(e) => setSection(e.target.value)}
                        placeholder="PMDC X1A"
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="enroll-email"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Academic Email
                      </label>
                      <input
                        id="enroll-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="student@pmdc.edu"
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="enroll-guardian"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Guardian Contact
                    </label>
                    <input
                      id="enroll-guardian"
                      type="text"
                      value={guardianContact}
                      onChange={(e) => setGuardianContact(e.target.value)}
                      placeholder="+1 (555) 000-0000"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </>
              )}

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span>Biometric Templates Captured</span>
                <span className="font-mono font-semibold text-slate-900">
                  {capturedDescriptors.length} / 3
                </span>
              </div>

              {formError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    stopEnrollmentCamera();
                    setShowEnrollPanel(false);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || capturedDescriptors.length === 0}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {submitting
                    ? 'Saving Profile...'
                    : reEnrollTarget
                      ? 'Save Updated Biometrics'
                      : 'Complete Enrollment'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Student Roster Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Roll ID</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Section</th>
                <th className="py-3 px-4">Biometric Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {students.map((student) => (
                <tr
                  key={student.id}
                  className="hover:bg-slate-50/80 transition-colors"
                >
                  <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {student.rollNumber}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      {student.photoUrl ? (
                        <img
                          src={student.photoUrl}
                          alt={student.fullName}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-600 shrink-0">
                          {student.fullName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">
                          {student.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {student.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                    {student.section || 'PMDC X1A'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {student.descriptors.length > 0 ? (
                      <span className="text-emerald-700 font-medium">
                        Enrolled ·{' '}
                        <span className="font-mono">
                          {student.descriptors.length} vector
                          {student.descriptors.length > 1 ? 's' : ''}
                        </span>
                      </span>
                    ) : (
                      <span className="text-amber-700 font-medium">
                        Indexing portrait...
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openReEnroll(student)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Update Face
                      </button>
                      {confirmDeleteId === student.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteStudent(student.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(student.id)}
                          aria-label={`Remove ${student.fullName}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
