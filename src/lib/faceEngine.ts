import * as faceapi from '@vladmandic/face-api';
import type { Student } from '../types.ts';

let modelsPromise: Promise<void> | null = null;

export async function loadFaceModels(): Promise<void> {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      const modelPath = '/models';
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(modelPath),
        faceapi.nets.faceLandmark68Net.loadFromUri(modelPath),
        faceapi.nets.faceRecognitionNet.loadFromUri(modelPath),
      ]);
    })().catch((err) => {
      modelsPromise = null;
      throw err;
    });
  }
  return modelsPromise;
}

export interface FaceDetectionResult {
  box: { x: number; y: number; width: number; height: number };
  landmarks: faceapi.FaceLandmarks68;
  descriptor: Float32Array;
  score: number;
  eyeAspectRatio: number;
  noseOffsetRatio: number;
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function computeEyeAspectRatio(eye: faceapi.Point[]): number {
  if (eye.length < 6) return 0.3;
  const verticalA = dist(eye[1], eye[5]);
  const verticalB = dist(eye[2], eye[4]);
  const horizontal = dist(eye[0], eye[3]);
  if (horizontal <= 0.001) return 0.3;
  return (verticalA + verticalB) / (2.0 * horizontal);
}

export async function detectSingleFaceWithBiometrics(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  inputSize = 320
): Promise<FaceDetectionResult | null> {
  await loadFaceModels();
  const result = await faceapi
    .detectSingleFace(
      input,
      new faceapi.TinyFaceDetectorOptions({
        inputSize,
        scoreThreshold: 0.45,
      })
    )
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!result) return null;

  const leftEar = computeEyeAspectRatio(result.landmarks.getLeftEye());
  const rightEar = computeEyeAspectRatio(result.landmarks.getRightEye());
  const eyeAspectRatio = (leftEar + rightEar) / 2;

  const nosePoints = result.landmarks.getNose();
  const noseTip = nosePoints[3] ?? nosePoints[0];
  const box = result.detection.box;
  const noseOffsetRatio =
    box.width > 0 ? (noseTip.x - box.x) / box.width : 0.5;

  return {
    box: {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    },
    landmarks: result.landmarks,
    descriptor: result.descriptor,
    score: result.detection.score,
    eyeAspectRatio,
    noseOffsetRatio,
  };
}

export async function extractDescriptorFromImageUrl(
  imageUrl: string
): Promise<number[] | null> {
  await loadFaceModels();
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        const detection = await detectSingleFaceWithBiometrics(img, 416);
        resolve(detection ? Array.from(detection.descriptor) : null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export interface MatchResult {
  student: Student | null;
  distance: number;
  confidencePercent: number;
  matched: boolean;
}

export function distanceToConfidence(distance: number): number {
  const clamped = Math.max(0, Math.min(99.8, 100 - distance * 55));
  return Math.round(clamped * 10) / 10;
}

export function findBestStudentMatch(
  descriptor: Float32Array | number[],
  students: Student[],
  threshold: number
): MatchResult {
  let bestStudent: Student | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const student of students) {
    if (!student.descriptors || student.descriptors.length === 0) continue;
    for (const stored of student.descriptors) {
      if (stored.length !== descriptor.length) continue;
      const d = faceapi.euclideanDistance(descriptor, stored);
      if (d < bestDistance) {
        bestDistance = d;
        bestStudent = student;
      }
    }
  }

  if (!bestStudent || !Number.isFinite(bestDistance)) {
    return {
      student: null,
      distance: 1,
      confidencePercent: 0,
      matched: false,
    };
  }

  return {
    student: bestDistance <= threshold ? bestStudent : null,
    distance: bestDistance,
    confidencePercent: distanceToConfidence(bestDistance),
    matched: bestDistance <= threshold,
  };
}

export function drawBiometricOverlay(
  canvas: HTMLCanvasElement,
  videoWidth: number,
  videoHeight: number,
  detection: FaceDetectionResult | null,
  match: MatchResult | null,
  isVerified: boolean,
  mirror = true
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (canvas.width !== videoWidth || canvas.height !== videoHeight) {
    canvas.width = videoWidth;
    canvas.height = videoHeight;
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!detection) return;

  const { box, landmarks } = detection;
  const drawX = mirror ? canvas.width - box.x - box.width : box.x;
  const drawY = box.y;

  const strokeColor = isVerified
    ? '#16A34A'
    : match?.matched
      ? '#2563EB'
      : '#F59E0B';

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.5;

  // Draw precision corner brackets around face
  const corner = Math.min(28, box.width * 0.22, box.height * 0.22);
  ctx.beginPath();
  // Top-left
  ctx.moveTo(drawX, drawY + corner);
  ctx.lineTo(drawX, drawY);
  ctx.lineTo(drawX + corner, drawY);
  // Top-right
  ctx.moveTo(drawX + box.width - corner, drawY);
  ctx.lineTo(drawX + box.width, drawY);
  ctx.lineTo(drawX + box.width, drawY + corner);
  // Bottom-right
  ctx.moveTo(drawX + box.width, drawY + box.height - corner);
  ctx.lineTo(drawX + box.width, drawY + box.height);
  ctx.lineTo(drawX + box.width - corner, drawY + box.height);
  // Bottom-left
  ctx.moveTo(drawX + corner, drawY + box.height);
  ctx.lineTo(drawX, drawY + box.height);
  ctx.lineTo(drawX, drawY + box.height - corner);
  ctx.stroke();

  // Subtle facial landmark points
  ctx.fillStyle = isVerified
    ? 'rgba(22, 163, 74, 0.75)'
    : 'rgba(148, 163, 184, 0.7)';
  for (const pt of landmarks.positions) {
    const px = mirror ? canvas.width - pt.x : pt.x;
    ctx.beginPath();
    ctx.arc(px, pt.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clean floating label above face frame
  const labelText = match?.matched && match.student
    ? `${match.student.fullName} (${match.confidencePercent.toFixed(1)}%)`
    : 'Unregistered Face';

  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  const paddingX = 10;
  const textWidth = ctx.measureText(labelText).width;
  const labelWidth = textWidth + paddingX * 2;
  const labelHeight = 26;
  const labelX = Math.max(8, Math.min(canvas.width - labelWidth - 8, drawX));
  const labelY = Math.max(8, drawY - labelHeight - 8);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.beginPath();
  ctx.roundRect(labelX, labelY, labelWidth, labelHeight, 6);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(labelText, labelX + paddingX, labelY + 17);
}
