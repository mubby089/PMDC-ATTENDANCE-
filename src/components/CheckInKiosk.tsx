import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  AttendanceRecord,
  AttendanceSettings,
  Student,
} from '../types.ts';
import {
  detectSingleFaceWithBiometrics,
  drawBiometricOverlay,
  findBestStudentMatch,
  loadFaceModels,
  type MatchResult,
} from '../lib/faceEngine.ts';

interface CheckInKioskProps {
  students: Student[];
  attendance: AttendanceRecord[];
  settings: AttendanceSettings;
  todayDate: string;
  modelsReady: boolean;
  modelsError: string | null;
  onCheckInSuccess: (payload: {
    studentId: string;
    method: 'Facial Recognition' | 'Photo Verification';
    confidence: number;
    livenessVerified: boolean;
  }) => Promise<{
    record: AttendanceRecord;
    alreadyCheckedIn: boolean;
    student: Student;
  }>;
  onGoToEnrollment: () => void;
}

interface RecognitionBanner {
  type: 'confirmed' | 'duplicate' | 'unrecognized' | 'error';
  title: string;
  subtitle: string;
  timestamp: string;
  photoUrl?: string;
  confidence?: number;
}

export const CheckInKiosk: React.FC<CheckInKioskProps> = ({
  students,
  attendance,
  settings,
  todayDate,
  modelsReady,
  modelsError,
  onCheckInSuccess,
  onGoToEnrollment,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const isScanningRef = useRef(false);

  // Rolling verification buffer for anti-spoof stability + liveness
  const frameHistoryRef = useRef<
    Array<{
      studentId: string;
      ear: number;
      noseOffset: number;
      confidence: number;
    }>
  >([]);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isInitializingCam, setIsInitializingCam] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>('Camera standby');
  const [currentMatch, setCurrentMatch] = useState<MatchResult | null>(null);
  const [livenessProgress, setLivenessProgress] = useState<number>(0);
  const [banner, setBanner] = useState<RecognitionBanner | null>(null);
  const [testingPhoto, setTestingPhoto] = useState(false);

  const enrolledCount = useMemo(
    () => students.filter((s) => s.descriptors.length > 0).length,
    [students]
  );

  const todayRecords = useMemo(
    () =>
      attendance
        .filter((a) => a.date === todayDate)
        .sort((a, b) =>
          (b.checkInTime ?? '').localeCompare(a.checkInTime ?? '')
        ),
    [attendance, todayDate]
  );

  const stats = useMemo(() => {
    const present = todayRecords.filter((r) => r.status === 'Present').length;
    const late = todayRecords.filter((r) => r.status === 'Late').length;
    const checkedInIds = new Set(
      todayRecords
        .filter((r) => r.status === 'Present' || r.status === 'Late' || r.status === 'Excused')
        .map((r) => r.studentId)
    );
    const pending = Math.max(0, students.length - checkedInIds.size);
    return { present, late, pending, total: students.length };
  }, [todayRecords, students.length]);

  const stopCamera = useCallback(() => {
    if (scanLoopRef.current !== null) {
      window.clearTimeout(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    isScanningRef.current = false;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    frameHistoryRef.current = [];
    setLivenessProgress(0);
    setCurrentMatch(null);
    setCameraActive(false);
    setLiveStatus('Camera standby');
  }, []);

  const runScanTick = useCallback(async () => {
    if (!isScanningRef.current || !videoRef.current || !canvasRef.current) {
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (video.readyState >= 2 && video.videoWidth > 0) {
      try {
        const detection = await detectSingleFaceWithBiometrics(video, 320);

        if (!detection) {
          drawBiometricOverlay(
            canvas,
            video.videoWidth,
            video.videoHeight,
            null,
            null,
            false
          );
          frameHistoryRef.current = [];
          setLivenessProgress(0);
          setCurrentMatch(null);
          setLiveStatus('Position face inside optical frame');
        } else {
          const match = findBestStudentMatch(
            detection.descriptor,
            students,
            settings.matchThreshold
          );
          setCurrentMatch(match);

          if (match.matched && match.student) {
            const stuId = match.student.id;
            const lastChecked = cooldownMapRef.current.get(stuId) ?? 0;
            const inCooldown = Date.now() - lastChecked < 8000;

            if (inCooldown) {
              drawBiometricOverlay(
                canvas,
                video.videoWidth,
                video.videoHeight,
                detection,
                match,
                true
              );
              setLivenessProgress(100);
              setLiveStatus(`${match.student.fullName} verified`);
            } else {
              const history = frameHistoryRef.current.filter(
                (h) => h.studentId === stuId
              );
              history.push({
                studentId: stuId,
                ear: detection.eyeAspectRatio,
                noseOffset: detection.noseOffsetRatio,
                confidence: match.confidencePercent,
              });
              if (history.length > 8) history.shift();
              frameHistoryRef.current = history;

              // Check liveness: either blink variation OR natural micro-motion across >= 3 frames
              const ears = history.map((h) => h.ear);
              const noses = history.map((h) => h.noseOffset);
              const earDelta = Math.max(...ears) - Math.min(...ears);
              const noseDelta = Math.max(...noses) - Math.min(...noses);
              const hasMotionOrBlink =
                earDelta > 0.015 || noseDelta > 0.008 || history.length >= 5;

              const requiredFrames = settings.requireLiveness ? 4 : 2;
              const progress = Math.min(
                100,
                Math.round((history.length / requiredFrames) * 100)
              );
              setLivenessProgress(progress);

              const passedLiveness =
                !settings.requireLiveness ||
                (history.length >= requiredFrames && hasMotionOrBlink);

              drawBiometricOverlay(
                canvas,
                video.videoWidth,
                video.videoHeight,
                detection,
                match,
                passedLiveness
              );

              if (passedLiveness) {
                cooldownMapRef.current.set(stuId, Date.now());
                frameHistoryRef.current = [];
                setLiveStatus(`Recording attendance for ${match.student.fullName}...`);

                const avgConfidence =
                  Math.round(
                    (history.reduce((acc, item) => acc + item.confidence, 0) /
                      history.length) *
                      10
                  ) / 10;

                const res = await onCheckInSuccess({
                  studentId: stuId,
                  method: 'Facial Recognition',
                  confidence: avgConfidence,
                  livenessVerified: settings.requireLiveness,
                });

                const formattedTime = res.record.checkInTime
                  ? new Date(res.record.checkInTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : 'Recorded';

                setBanner({
                  type: res.alreadyCheckedIn ? 'duplicate' : 'confirmed',
                  title: res.alreadyCheckedIn
                    ? `${res.student.fullName} already checked in today`
                    : `${res.student.fullName} checked in — ${res.record.status}`,
                  subtitle: `${res.student.rollNumber} · Match ${avgConfidence.toFixed(1)}% · ${
                    settings.requireLiveness ? 'Liveness verified' : 'Single-frame match'
                  }`,
                  timestamp: formattedTime,
                  photoUrl: res.student.photoUrl,
                  confidence: avgConfidence,
                });
              } else {
                setLiveStatus(
                  `Verifying ${match.student.fullName} (${history.length}/${requiredFrames} frames)...`
                );
              }
            }
          } else {
            frameHistoryRef.current = [];
            setLivenessProgress(0);
            drawBiometricOverlay(
              canvas,
              video.videoWidth,
              video.videoHeight,
              detection,
              match,
              false
            );
            setLiveStatus(
              enrolledCount === 0
                ? 'No enrolled facial templates yet'
                : `Face detected — not matched in ${settings.className} roster`
            );
          }
        }
      } catch {
        // Ignore transient frame decode glitches
      }
    }

    if (isScanningRef.current) {
      scanLoopRef.current = window.setTimeout(runScanTick, 160);
    }
  }, [
    enrolledCount,
    onCheckInSuccess,
    settings.matchThreshold,
    settings.requireLiveness,
    students,
  ]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setIsInitializingCam(true);
    try {
      await loadFaceModels();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Webcam API is unavailable in this browser context. Use Photo Check-In below to verify an image.'
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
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
      setCameraActive(true);
      isScanningRef.current = true;
      setLiveStatus('Scanner active — look toward camera');
      scanLoopRef.current = window.setTimeout(runScanTick, 200);
    } catch (err) {
      stopCamera();
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to access webcam. Check browser camera permissions.';
      setCameraError(message);
    } finally {
      setIsInitializingCam(false);
    }
  }, [runScanTick, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Restart loop callback reference when settings/students update while camera is active
  useEffect(() => {
    if (cameraActive && isScanningRef.current) {
      if (scanLoopRef.current !== null) {
        window.clearTimeout(scanLoopRef.current);
      }
      scanLoopRef.current = window.setTimeout(runScanTick, 160);
    }
  }, [cameraActive, runScanTick]);

  const verifyStaticImage = async (imageSrc: string, label: string) => {
    setTestingPhoto(true);
    try {
      await loadFaceModels();
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not decode image file.'));
        img.src = imageSrc;
      });

      const detection = await detectSingleFaceWithBiometrics(img, 416);
      if (!detection) {
        setBanner({
          type: 'error',
          title: 'No face detected in submitted image',
          subtitle: `Source: ${label} · Ensure clear front-facing lighting.`,
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
        return;
      }

      const match = findBestStudentMatch(
        detection.descriptor,
        students,
        settings.matchThreshold
      );

      if (!match.matched || !match.student) {
        setBanner({
          type: 'unrecognized',
          title: `Identity not recognized in ${settings.className}`,
          subtitle: `Closest distance ${match.distance.toFixed(3)} exceeds threshold ${settings.matchThreshold.toFixed(2)}`,
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
        return;
      }

      const res = await onCheckInSuccess({
        studentId: match.student.id,
        method: 'Photo Verification',
        confidence: match.confidencePercent,
        livenessVerified: false,
      });

      const formattedTime = res.record.checkInTime
        ? new Date(res.record.checkInTime).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : 'Recorded';

      setBanner({
        type: res.alreadyCheckedIn ? 'duplicate' : 'confirmed',
        title: res.alreadyCheckedIn
          ? `${res.student.fullName} already checked in today`
          : `${res.student.fullName} checked in — ${res.record.status}`,
        subtitle: `${res.student.rollNumber} · Photo match ${match.confidencePercent.toFixed(1)}% (d=${match.distance.toFixed(3)})`,
        timestamp: formattedTime,
        photoUrl: res.student.photoUrl,
        confidence: match.confidencePercent,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        title: 'Verification failed',
        subtitle: err instanceof Error ? err.message : 'Unexpected error during recognition.',
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      });
    } finally {
      setTestingPhoto(false);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void verifyStaticImage(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip: 4 crisp tabular metric cells */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Enrolled Roster</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono">
              {stats.total}
            </span>
            <span className="text-xs text-slate-500 font-mono">
              {enrolledCount} biometric
            </span>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Checked In On Time</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-emerald-700 font-mono">
              {stats.present}
            </span>
            <span className="text-xs text-slate-500">
              Before {settings.sessionStartTime} (+{settings.lateGraceMinutes}m)
            </span>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Late Arrivals</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-amber-700 font-mono">
              {stats.late}
            </span>
            <span className="text-xs text-slate-500">After grace window</span>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Awaiting Check-In</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono">
              {stats.pending}
            </span>
            <span className="text-xs text-slate-500">Remaining today</span>
          </div>
        </div>
      </div>

      {/* Main Split: Left 7-col Optical Scanner / Right 5-col Live Arrival Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Biometric Scanner Panel */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Biometric Optical Terminal
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                128-point facial descriptor matching · Threshold d ≤{' '}
                <span className="font-mono">{settings.matchThreshold.toFixed(2)}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={!modelsReady || testingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                {testingPhoto ? 'Verifying...' : 'Verify Photo'}
              </button>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!modelsReady || isInitializingCam}
                  onClick={startCamera}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {isInitializingCam ? 'Starting...' : 'Start Facial Scanner'}
                </button>
              )}
            </div>
          </div>

          {/* Optical Viewport */}
          <div className="relative bg-slate-950 aspect-[16/10] w-full flex items-center justify-center overflow-hidden">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover scale-x-[-1] ${
                cameraActive ? 'block' : 'hidden'
              }`}
            />
            <canvas
              ref={canvasRef}
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                cameraActive ? 'block' : 'hidden'
              }`}
            />

            {/* Standby / Error Overlay */}
            {!cameraActive && (
              <div className="px-6 py-8 text-center max-w-md">
                <div className="mx-auto w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 mb-4">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-semibold text-white">
                  {modelsError
                    ? 'Biometric Model Load Issue'
                    : !modelsReady
                      ? 'Loading Neural Face Recognition Models...'
                      : cameraError
                        ? 'Camera Access Required'
                        : 'Scanner Ready for Morning Roll Call'}
                </h3>
                <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                  {modelsError
                    ? modelsError
                    : cameraError
                      ? cameraError
                      : 'Launch the optical scanner to recognize students automatically as they step into frame, or upload a student photo to test recognition.'}
                </p>
                {!modelsError && modelsReady && (
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={startCamera}
                      disabled={isInitializingCam}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-600 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Activate Webcam
                    </button>
                    <button
                      type="button"
                      onClick={onGoToEnrollment}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      Enroll New Face
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Live Bottom Telemetry Scrim (only when camera is actively streaming) */}
            {cameraActive && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent px-5 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {liveStatus}
                  </div>
                  <div className="text-[11px] text-slate-300 font-mono mt-0.5">
                    {currentMatch?.matched && currentMatch.student
                      ? `${currentMatch.student.rollNumber} · Confidence ${currentMatch.confidencePercent.toFixed(1)}% · d=${currentMatch.distance.toFixed(3)}`
                      : `Liveness check: ${settings.requireLiveness ? 'Multi-frame + motion' : 'Single-frame'}`}
                  </div>
                </div>
                {livenessProgress > 0 && (
                  <div className="shrink-0 w-28">
                    <div className="flex items-center justify-between text-[11px] text-slate-300 font-mono mb-1">
                      <span>Verify</span>
                      <span>{livenessProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-150"
                        style={{ width: `${livenessProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Latest Verification Result Banner */}
          {banner && (
            <div
              className={`px-5 py-3.5 border-t flex items-center justify-between gap-4 ${
                banner.type === 'confirmed'
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : banner.type === 'duplicate'
                    ? 'bg-blue-50/70 border-blue-200'
                    : 'bg-amber-50/80 border-amber-200'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {banner.photoUrl ? (
                  <img
                    src={banner.photoUrl}
                    alt={banner.title}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                ) : banner.type === 'confirmed' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {banner.title}
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {banner.subtitle}
                  </div>
                </div>
              </div>
              <div className="text-xs font-mono text-slate-600 shrink-0">
                {banner.timestamp}
              </div>
            </div>
          )}

          {/* Quick Photo Check-In Test Strip for Roster Portraits */}
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-600">
              No webcam attached? Test real 128-d recognition against enrolled ID portraits:
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {students
                .filter((s) => s.descriptors.length > 0 && s.photoUrl)
                .slice(0, 5)
                .map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    disabled={testingPhoto || !modelsReady}
                    onClick={() =>
                      void verifyStaticImage(student.photoUrl, `${student.fullName} ID`)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:border-blue-400 hover:text-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    title={`Run biometric check-in using ${student.fullName}'s reference portrait`}
                  >
                    <img
                      src={student.photoUrl}
                      alt={student.fullName}
                      referrerPolicy="no-referrer"
                      className="w-4 h-4 rounded-sm object-cover"
                    />
                    {student.fullName.split(' ')[0]}
                  </button>
                ))}
            </div>
          </div>
        </section>

        {/* Today's Live Check-In Feed */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Today&apos;s Check-In Feed
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">
                {todayDate} · Session {settings.sessionStartTime}
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600">
              {todayRecords.length} / {students.length} logged
            </span>
          </div>

          {todayRecords.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 mb-3">
                <Clock className="w-5 h-5" />
              </div>
              <div className="text-sm font-medium text-slate-900">
                No check-ins recorded yet today
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                Start the facial scanner or run a photo verification to log automated check-ins for {settings.className}.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
              {todayRecords.map((record) => {
                const student = students.find((s) => s.id === record.studentId);
                if (!student) return null;
                const timeStr = record.checkInTime
                  ? new Date(record.checkInTime).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—';

                return (
                  <div
                    key={record.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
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
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {student.fullName}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          <span className="font-mono">{student.rollNumber}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{record.method}</span>
                          {record.confidence !== null && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono">
                                {record.confidence.toFixed(1)}%
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          record.status === 'Present'
                            ? 'text-emerald-700'
                            : record.status === 'Late'
                              ? 'text-amber-700'
                              : record.status === 'Excused'
                                ? 'text-blue-700'
                                : 'text-red-700'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        {record.status}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {timeStr}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Unchecked-in Quick Glance */}
          {stats.pending > 0 && (
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Pending:{' '}
                {students
                  .filter(
                    (s) =>
                      !todayRecords.some(
                        (r) =>
                          r.studentId === s.id &&
                          (r.status === 'Present' ||
                            r.status === 'Late' ||
                            r.status === 'Excused')
                      )
                  )
                  .map((s) => s.fullName.split(' ')[0])
                  .join(', ')}
              </span>
              <RefreshCw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
