import React, { useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { AuthUser } from '../types.ts';
import {
  detectSingleFaceWithBiometrics,
  loadFaceModels,
} from '../lib/faceEngine.ts';

interface AuthPortalProps {
  hasAdmin: boolean;
  className: string;
  modelsReady: boolean;
  onAuthSuccess: (token: string, user: AuthUser) => void;
}

export const AuthPortal: React.FC<AuthPortalProps> = ({
  hasAdmin,
  className,
  modelsReady,
  onAuthSuccess,
}) => {
  // First-Run Admin Setup
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSubmitting, setAdminSubmitting] = useState(false);

  // Login Form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Student Registration Form
  const [regName, setRegName] = useState('');
  const [regRoll, setRegRoll] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regSection, setRegSection] = useState(className || 'PMDC X1A');
  const [regPassword, setRegPassword] = useState('');
  const [regPhotoUrl, setRegPhotoUrl] = useState('');
  const [regDescriptors, setRegDescriptors] = useState<number[][]>([]);
  const [regCaptureNote, setRegCaptureNote] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);
  const [regSubmitting, setRegSubmitting] = useState(false);

  // Registration Webcam
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [camActive, setCamActive] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const stopRegCam = () => {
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

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    setAdminSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: adminName,
          email: adminEmail,
          password: adminPassword,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Could not create admin account.');
      }
      stopRegCam();
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Admin setup failed.'
      );
    } finally {
      setAdminSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Invalid credentials.');
      }
      stopRegCam();
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoginSubmitting(false);
    }
  };

  const startRegCamera = async () => {
    setRegError(null);
    try {
      await loadFaceModels();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam unavailable. Upload a front-facing photo instead.');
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
      stopRegCam();
      setRegError(
        err instanceof Error ? err.message : 'Could not open camera.'
      );
    }
  };

  const captureRegFace = async () => {
    if (!videoRef.current || !camActive) return;
    setCapturing(true);
    setRegError(null);
    try {
      const video = videoRef.current;
      const detection = await detectSingleFaceWithBiometrics(video, 416);
      if (!detection) {
        setRegError('No face detected. Face the camera clearly and retry.');
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const minDim = Math.min(video.videoWidth, video.videoHeight);
        const sx = (video.videoWidth - minDim) / 2;
        const sy = (video.videoHeight - minDim) / 2;
        ctx.translate(360, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, sx, sy, minDim, minDim, 0, 0, 360, 360);
        setRegPhotoUrl(canvas.toDataURL('image/jpeg', 0.85));
      }
      setRegDescriptors([Array.from(detection.descriptor)]);
      setRegCaptureNote('Facial biometric sample captured.');
      stopRegCam();
    } catch (err) {
      setRegError(
        err instanceof Error ? err.message : 'Could not capture face.'
      );
    } finally {
      setCapturing(false);
    }
  };

  const handleUploadRegPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRegError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setCapturing(true);
      try {
        await loadFaceModels();
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not load selected image.'));
          img.src = reader.result as string;
        });
        const detection = await detectSingleFaceWithBiometrics(img, 416);
        if (!detection) {
          setRegError('No clear face detected in uploaded photo.');
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = 360;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        let finalUrl = reader.result as string;
        if (ctx) {
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, 360, 360);
          finalUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        setRegPhotoUrl(finalUrl);
        setRegDescriptors([Array.from(detection.descriptor)]);
        setRegCaptureNote('128-d facial profile indexed from photo.');
      } catch (err) {
        setRegError(
          err instanceof Error ? err.message : 'Failed to extract facial template.'
        );
      } finally {
        setCapturing(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegSuccess(null);
    setRegSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName,
          rollNumber: regRoll,
          email: regEmail,
          section: regSection,
          password: regPassword,
          photoUrl: regPhotoUrl,
          descriptors: regDescriptors,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Registration failed.');
      }
      setRegSuccess(
        data.message ||
          'Registration submitted. Wait for Admin approval before logging in.'
      );
      setRegName('');
      setRegRoll('');
      setRegEmail('');
      setRegPassword('');
      setRegPhotoUrl('');
      setRegDescriptors([]);
      setRegCaptureNote('');
      stopRegCam();
    } catch (err) {
      setRegError(
        err instanceof Error ? err.message : 'Registration failed.'
      );
    } finally {
      setRegSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f1f5f9] text-[#172554] flex flex-col">
      {/* Portal Top Header */}
      <header className="bg-[#101d35] text-white px-6 lg:px-12 py-5 border-b border-white/10">
        <div className="max-w-[1150px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#2878f0] flex items-center justify-center font-display font-bold text-sm text-white shrink-0">
              X1
            </div>
            <span className="font-display text-xl font-bold tracking-tight">
              {className}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#bdcce1]">
            Secure College Facial Attendance Portal
          </p>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1150px] mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* First-Run Admin Claim Form (disappears once Admin account exists) */}
        {!hasAdmin && (
          <section className="bg-white border border-blue-200 rounded-xl p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Initial Administrator Setup
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  No administrator account has been configured yet. Claim the primary Admin role to manage approvals, teachers, and facial attendance.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSetupAdmin}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label
                  htmlFor="setup-admin-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Admin Name
                </label>
                <input
                  id="setup-admin-name"
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="setup-admin-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Admin Email
                </label>
                <input
                  id="setup-admin-email"
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@pmdc.edu"
                  className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="setup-admin-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Password (12+ chars)
                </label>
                <input
                  id="setup-admin-password"
                  type="password"
                  required
                  minLength={12}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                  className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={adminSubmitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#102a56] rounded-lg hover:bg-slate-900 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {adminSubmitting ? 'Creating Admin...' : 'Claim Admin Account'}
              </button>
            </form>

            {adminError && (
              <div className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {adminError}
              </div>
            )}
          </section>
        )}

        {/* Two-Column Login + Student Registration */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Secure Login Card (5 cols) */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2.5 mb-1">
              <Lock className="w-4 h-4 text-[#2878f0]" />
              <h2 className="text-lg font-semibold text-slate-900">
                Secure Login
              </h2>
            </div>
            <p className="text-xs text-slate-500 mb-5">
              Sign in as Student, Teacher, or Administrator.
            </p>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="you@pmdc.edu"
                  className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              {loginError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1d4ed8] rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50"
              >
                {loginSubmitting ? 'Verifying...' : 'Login to Dashboard'}
              </button>
            </form>
          </section>

          {/* Student Registration Card (7 cols) */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2.5 mb-1">
              <UserPlus className="w-4 h-4 text-[#2878f0]" />
              <h2 className="text-lg font-semibold text-slate-900">
                Student Registration
              </h2>
            </div>
            <p className="text-xs text-slate-500 mb-5">
              Admin approval is required before login. You may optionally enroll your facial profile now.
            </p>

            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-roll"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    College Roll Number
                  </label>
                  <input
                    id="reg-roll"
                    type="text"
                    required
                    value={regRoll}
                    onChange={(e) => setRegRoll(e.target.value)}
                    placeholder="X1A-006"
                    className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="student@pmdc.edu"
                    className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reg-section"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Class / Section
                  </label>
                  <input
                    id="reg-section"
                    type="text"
                    required
                    value={regSection}
                    onChange={(e) => setRegSection(e.target.value)}
                    placeholder="PMDC X1A"
                    className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Password (10+ characters)
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={10}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimum 10 characters"
                  className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              {/* Optional Facial Biometric Enrollment at Registration */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Facial Biometric Profile (Optional)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadRegPhoto}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={!modelsReady || capturing}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Photo
                    </button>
                    {camActive ? (
                      <>
                        <button
                          type="button"
                          disabled={capturing}
                          onClick={captureRegFace}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          {capturing ? 'Indexing...' : 'Capture'}
                        </button>
                        <button
                          type="button"
                          onClick={stopRegCam}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          <CameraOff className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={!modelsReady}
                        onClick={startRegCamera}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Use Camera
                      </button>
                    )}
                  </div>
                </div>

                {camActive && (
                  <div className="bg-slate-950 rounded-lg overflow-hidden aspect-[16/9] max-w-xs">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover scale-x-[-1]"
                    />
                  </div>
                )}

                {regCaptureNote && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{regCaptureNote}</span>
                  </div>
                )}
              </div>

              {regError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
                  {regError}
                </div>
              )}

              {regSuccess && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5">
                  {regSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={regSubmitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1d4ed8] rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50"
              >
                {regSubmitting ? 'Submitting...' : 'Submit Registration'}
              </button>
            </form>
          </section>
        </div>
      </main>

      <footer className="text-center py-6 text-xs text-slate-500 border-t border-slate-200 bg-white">
        {className} · College Attendance Management System
      </footer>
    </div>
  );
};
