export type UserRole = 'student' | 'teacher' | 'admin';

export type AccountStatus = 'pending' | 'approved' | 'rejected';

export type AttendanceStatus = 'Present' | 'Late' | 'Absent' | 'Excused';

export type CheckInMethod = 'Facial Recognition' | 'Photo Verification' | 'Manual Override';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  rollNumber: string | null;
  section: string | null; // class_name
  photoUrl: string;
  descriptors: number[][];
  createdAt: string;
}

export interface Student {
  id: string;
  rollNumber: string;
  fullName: string;
  section: string;
  email: string;
  guardianContact: string;
  status: AccountStatus;
  photoUrl: string;
  descriptors: number[][];
  enrolledAt: string;
}

export interface TeacherSummary {
  id: string;
  name: string;
  email: string;
  className: string;
  status: AccountStatus;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  markedBy: string | null;
  date: string; // YYYY-MM-DD
  checkInTime: string | null; // ISO timestamp or null if Absent
  status: AttendanceStatus;
  method: CheckInMethod;
  confidence: number | null; // 0 - 100 percentage
  livenessVerified: boolean;
  note?: string;
}

export interface AttendanceSettings {
  className: string;
  academicTerm: string;
  roomNumber: string;
  instructorName: string;
  sessionStartTime: string; // HH:mm 24h
  lateGraceMinutes: number;
  matchThreshold: number; // Euclidean distance threshold (e.g. 0.48)
  requireLiveness: boolean;
}

export interface AppStateResponse {
  user: AuthUser;
  students: Student[];
  pendingStudents: Student[];
  teachers: TeacherSummary[];
  attendance: AttendanceRecord[];
  settings: AttendanceSettings;
}

export interface AuthBootstrapResponse {
  hasAdmin: boolean;
  className: string;
}
