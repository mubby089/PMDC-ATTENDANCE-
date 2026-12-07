import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type {
  AccountStatus,
  AppStateResponse,
  AttendanceRecord,
  AttendanceSettings,
  AttendanceStatus,
  AuthUser,
  CheckInMethod,
  Student,
  TeacherSummary,
  UserRole,
} from './src/types.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'pmdc_x1a_db.json');

// Session signing key: read from env or generate ephemeral in-memory secret
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 1800 * 1000; // 30 minutes (matching 1800s lifetime)

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string | null;
  role: UserRole;
  status: AccountStatus;
  rollNumber: string | null;
  section: string | null;
  guardianContact: string;
  photoUrl: string;
  descriptors: number[][];
  createdAt: string;
}

interface StoredDatabase {
  users: StoredUser[];
  attendance: AttendanceRecord[];
  settings: AttendanceSettings;
}

const DEFAULT_SETTINGS: AttendanceSettings = {
  className: 'PMDC X1A',
  academicTerm: '2026–2027 · Term 2',
  roomNumber: 'Lab 204 · North Wing',
  instructorName: 'Faculty Desk',
  sessionStartTime: '08:30',
  lateGraceMinutes: 10,
  matchThreshold: 0.48,
  requireLiveness: true,
};

const SEED_STUDENT_USERS: StoredUser[] = [
  {
    id: 'stu-x1a-001',
    name: 'Aarav Sharma',
    email: 'aarav.sharma@pmdc.edu',
    passwordHash: null,
    role: 'student',
    status: 'approved',
    rollNumber: 'X1A-001',
    section: 'PMDC X1A',
    guardianContact: '+1 (555) 214-8901',
    photoUrl: '/src/assets/images/student_aarav_sharma_1796627839237.jpg',
    descriptors: [],
    createdAt: '2026-09-01T08:00:00.000Z',
  },
  {
    id: 'stu-x1a-002',
    name: 'Meera Nair',
    email: 'meera.nair@pmdc.edu',
    passwordHash: null,
    role: 'student',
    status: 'approved',
    rollNumber: 'X1A-002',
    section: 'PMDC X1A',
    guardianContact: '+1 (555) 392-4410',
    photoUrl: '/src/assets/images/student_meera_nair_1796627839573.jpg',
    descriptors: [],
    createdAt: '2026-09-01T08:05:00.000Z',
  },
  {
    id: 'stu-x1a-003',
    name: 'Zain Ahmed',
    email: 'zain.ahmed@pmdc.edu',
    passwordHash: null,
    role: 'student',
    status: 'approved',
    rollNumber: 'X1A-003',
    section: 'PMDC X1A',
    guardianContact: '+1 (555) 640-1182',
    photoUrl: '/src/assets/images/student_zain_ahmed_1796627840301.jpg',
    descriptors: [],
    createdAt: '2026-09-01T08:10:00.000Z',
  },
  {
    id: 'stu-x1a-004',
    name: 'Priya Kapoor',
    email: 'priya.kapoor@pmdc.edu',
    passwordHash: null,
    role: 'student',
    status: 'approved',
    rollNumber: 'X1A-004',
    section: 'PMDC X1A',
    guardianContact: '+1 (555) 781-3349',
    photoUrl: '/src/assets/images/student_priya_kapoor_1796627840307.jpg',
    descriptors: [],
    createdAt: '2026-09-01T08:15:00.000Z',
  },
  {
    id: 'stu-x1a-005',
    name: 'Rohan Desai',
    email: 'rohan.desai@pmdc.edu',
    passwordHash: null,
    role: 'student',
    status: 'approved',
    rollNumber: 'X1A-005',
    section: 'PMDC X1A',
    guardianContact: '+1 (555) 904-5523',
    photoUrl: '/src/assets/images/student_rohan_desai_1796627841131.jpg',
    descriptors: [],
    createdAt: '2026-09-01T08:20:00.000Z',
  },
];

function ensureDb(): StoredDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const initial: StoredDatabase = {
      users: SEED_STUDENT_USERS,
      attendance: [],
      settings: DEFAULT_SETTINGS,
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredDatabase>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : SEED_STUDENT_USERS,
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    };
  } catch {
    const fallback: StoredDatabase = {
      users: SEED_STUDENT_USERS,
      attendance: [],
      settings: DEFAULT_SETTINGS,
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
    return fallback;
  }
}

function saveDb(db: StoredDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

// ==========================================
// PASSWORD HASHING & SIGNED BEARER TOKENS
// ==========================================

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

interface TokenPayload {
  sub: string;
  role: UserRole;
  exp: number;
}

function signSessionToken(userId: string, role: UserRole): string {
  const payload: TokenPayload = {
    sub: userId,
    role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8')
    ) as TokenPayload;
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ==========================================
// IN-MEMORY RATE LIMITER
// ==========================================

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function createRateLimiter(maxRequests: number, windowMs: number, label: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${label}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

const loginLimiter = createRateLimiter(10, 60 * 1000, 'login');
const registerLimiter = createRateLimiter(10, 60 * 60 * 1000, 'register');

// ==========================================
// SANITIZATION & RBAC MIDDLEWARE
// ==========================================

function toAuthUser(u: StoredUser): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    rollNumber: u.rollNumber,
    section: u.section,
    photoUrl: u.photoUrl,
    descriptors: u.descriptors,
    createdAt: u.createdAt,
  };
}

function toStudent(u: StoredUser): Student {
  return {
    id: u.id,
    rollNumber: u.rollNumber ?? '',
    fullName: u.name,
    section: u.section ?? 'PMDC X1A',
    email: u.email,
    guardianContact: u.guardianContact,
    status: u.status,
    photoUrl: u.photoUrl,
    descriptors: u.descriptors,
    enrolledAt: u.createdAt,
  };
}

function toTeacherSummary(u: StoredUser): TeacherSummary {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    className: u.section ?? 'PMDC X1A',
    status: u.status,
    createdAt: u.createdAt,
  };
}

function validateDescriptors(descriptors: unknown): number[][] {
  if (!Array.isArray(descriptors)) return [];
  return descriptors
    .slice(0, 5)
    .filter(
      (vec): vec is number[] =>
        Array.isArray(vec) &&
        vec.length === 128 &&
        vec.every((n) => typeof n === 'number' && Number.isFinite(n))
    );
}

function validateSafePhotoUrl(photoUrl: unknown): string {
  if (typeof photoUrl !== 'string') return '';
  const trimmed = photoUrl.trim();
  if (
    trimmed.startsWith('/src/assets/images/') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  ) {
    return trimmed;
  }
  return '';
}

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please log in again.' });
    return;
  }
  const db = ensureDb();
  const user = db.users.find((u) => u.id === payload.sub);
  if (!user || user.status !== 'approved') {
    res.status(403).json({ error: 'Account is not authorized.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}

function computeAutoStatus(checkInIso: string, settings: AttendanceSettings): AttendanceStatus {
  const [startHourStr, startMinStr] = settings.sessionStartTime.split(':');
  const startHour = Number(startHourStr) || 8;
  const startMin = Number(startMinStr) || 30;
  const now = new Date(checkInIso);
  const cutoff = new Date(now);
  cutoff.setHours(startHour, startMin + settings.lateGraceMinutes, 0, 0);
  return now.getTime() <= cutoff.getTime() ? 'Present' : 'Late';
}

function buildScopedState(db: StoredDatabase, user: StoredUser): AppStateResponse {
  if (user.role === 'student') {
    return {
      user: toAuthUser(user),
      students: [toStudent(user)],
      pendingStudents: [],
      teachers: [],
      attendance: db.attendance.filter((a) => a.studentId === user.id),
      settings: db.settings,
    };
  }

  if (user.role === 'teacher') {
    const className = (user.section || db.settings.className).trim();
    const classStudents = db.users
      .filter(
        (u) =>
          u.role === 'student' &&
          u.status === 'approved' &&
          (u.section || '').toLowerCase() === className.toLowerCase()
      )
      .map(toStudent);
    const allowedIds = new Set(classStudents.map((s) => s.id));
    return {
      user: toAuthUser(user),
      students: classStudents,
      pendingStudents: [],
      teachers: [],
      attendance: db.attendance.filter((a) => allowedIds.has(a.studentId)),
      settings: db.settings,
    };
  }

  // Admin sees full college portal
  const approvedStudents = db.users
    .filter((u) => u.role === 'student' && u.status !== 'pending')
    .map(toStudent);
  const pendingStudents = db.users
    .filter((u) => u.role === 'student' && u.status === 'pending')
    .map(toStudent);
  const teachers = db.users
    .filter((u) => u.role === 'teacher')
    .map(toTeacherSummary);

  return {
    user: toAuthUser(user),
    students: approvedStudents,
    pendingStudents,
    teachers,
    attendance: db.attendance,
    settings: db.settings,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Security headers (preserve iframe embedding in preview; never set X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public bootstrap check: tells login screen whether first-run Admin setup is needed
  app.get('/api/auth/bootstrap', (_req, res) => {
    const db = ensureDb();
    const hasAdmin = db.users.some((u) => u.role === 'admin' && u.status === 'approved');
    res.json({
      hasAdmin,
      className: db.settings.className,
    });
  });

  // One-time first-run Admin creation (locks permanently once an Admin exists)
  app.post('/api/auth/setup-admin', loginLimiter, (req, res) => {
    const db = ensureDb();
    const hasAdmin = db.users.some((u) => u.role === 'admin');
    if (hasAdmin) {
      res.status(409).json({ error: 'Administrator account already exists.' });
      return;
    }

    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    const cleanName = name?.trim() ?? '';
    const cleanEmail = email?.trim().toLowerCase() ?? '';
    if (!cleanName || !cleanEmail || !password) {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }
    if (password.length < 12) {
      res.status(400).json({ error: 'Admin password must be at least 12 characters.' });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'This email is already registered.' });
      return;
    }

    const adminUser: StoredUser = {
      id: `adm-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: 'admin',
      status: 'approved',
      rollNumber: null,
      section: null,
      guardianContact: '',
      photoUrl: '',
      descriptors: [],
      createdAt: new Date().toISOString(),
    };

    db.users.push(adminUser);
    saveDb(db);

    const token = signSessionToken(adminUser.id, adminUser.role);
    res.status(201).json({
      token,
      user: toAuthUser(adminUser),
    });
  });

  // Student self-registration (always created as pending student; requires Admin approval)
  app.post('/api/auth/register', registerLimiter, (req, res) => {
    const db = ensureDb();
    const { name, rollNumber, email, section, password, photoUrl, descriptors } = req.body as {
      name?: string;
      rollNumber?: string;
      email?: string;
      section?: string;
      password?: string;
      photoUrl?: string;
      descriptors?: number[][];
    };

    const cleanName = name?.trim() ?? '';
    const cleanRoll = rollNumber?.trim().toUpperCase() ?? '';
    const cleanEmail = email?.trim().toLowerCase() ?? '';
    const cleanSection = section?.trim() || db.settings.className;

    if (!cleanName || !cleanRoll || !cleanEmail || !password) {
      res.status(400).json({ error: 'Complete all registration fields.' });
      return;
    }
    if (password.length < 10) {
      res.status(400).json({ error: 'Password must contain at least 10 characters.' });
      return;
    }

    const duplicate = db.users.find(
      (u) =>
        u.email.toLowerCase() === cleanEmail ||
        (u.rollNumber && u.rollNumber.toUpperCase() === cleanRoll)
    );
    if (duplicate) {
      res.status(409).json({ error: 'Email or roll number already exists.' });
      return;
    }

    const newStudent: StoredUser = {
      id: `stu-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: 'student',
      status: 'pending',
      rollNumber: cleanRoll,
      section: cleanSection,
      guardianContact: 'Not provided',
      photoUrl: validateSafePhotoUrl(photoUrl),
      descriptors: validateDescriptors(descriptors),
      createdAt: new Date().toISOString(),
    };

    db.users.push(newStudent);
    saveDb(db);

    res.status(201).json({
      message: 'Registration submitted. Wait for Admin approval before logging in.',
    });
  });

  // Email + Password login
  app.post('/api/auth/login', loginLimiter, (req, res) => {
    const db = ensureDb();
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = email?.trim().toLowerCase() ?? '';
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status !== 'approved') {
      res.status(403).json({
        error:
          user.status === 'rejected'
            ? 'Your registration was declined by the administrator.'
            : 'Your account is pending Admin approval.',
      });
      return;
    }

    const token = signSessionToken(user.id, user.role);
    res.json({
      token,
      user: toAuthUser(user),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: toAuthUser(req.authUser!) });
  });

  // Scoped workspace state
  app.get('/api/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = ensureDb();
    res.json(buildScopedState(db, req.authUser!));
  });

  // Admin: Approve or Reject pending student
  app.post(
    '/api/admin/students/:id/:action',
    requireAuth,
    requireRoles('admin'),
    (req, res) => {
      const db = ensureDb();
      const student = db.users.find(
        (u) => u.id === req.params.id && u.role === 'student'
      );
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      if (req.params.action === 'approve') {
        student.status = 'approved';
      } else if (req.params.action === 'reject') {
        student.status = 'rejected';
      } else {
        res.status(400).json({ error: 'Invalid approval action.' });
        return;
      }

      saveDb(db);
      res.json({ student: toStudent(student) });
    }
  );

  // Admin: Create Teacher account
  app.post(
    '/api/admin/teachers',
    requireAuth,
    requireRoles('admin'),
    (req, res) => {
      const db = ensureDb();
      const { name, email, className, password } = req.body as {
        name?: string;
        email?: string;
        className?: string;
        password?: string;
      };

      const cleanName = name?.trim() ?? '';
      const cleanEmail = email?.trim().toLowerCase() ?? '';
      const cleanClass = className?.trim() ?? '';

      if (!cleanName || !cleanEmail || !cleanClass || !password) {
        res.status(400).json({ error: 'Complete all teacher fields.' });
        return;
      }
      if (password.length < 10) {
        res.status(400).json({ error: 'Password must be at least 10 characters.' });
        return;
      }
      if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        res.status(409).json({ error: 'Email already exists.' });
        return;
      }

      const teacher: StoredUser = {
        id: `tch-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        name: cleanName,
        email: cleanEmail,
        passwordHash: hashPassword(password),
        role: 'teacher',
        status: 'approved',
        rollNumber: null,
        section: cleanClass,
        guardianContact: '',
        photoUrl: '',
        descriptors: [],
        createdAt: new Date().toISOString(),
      };

      db.users.push(teacher);
      saveDb(db);
      res.status(201).json(toTeacherSummary(teacher));
    }
  );

  // Admin/Teacher: Enroll new student directly (approved)
  app.post(
    '/api/students',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const db = ensureDb();
      const actor = req.authUser!;
      const { rollNumber, fullName, section, email, guardianContact, photoUrl, descriptors } =
        req.body as {
          rollNumber?: string;
          fullName?: string;
          section?: string;
          email?: string;
          guardianContact?: string;
          photoUrl?: string;
          descriptors?: number[][];
        };

      if (!rollNumber?.trim() || !fullName?.trim()) {
        res.status(400).json({ error: 'Roll number and full name are required.' });
        return;
      }

      const normalizedRoll = rollNumber.trim().toUpperCase();
      const targetSection =
        actor.role === 'teacher'
          ? actor.section || db.settings.className
          : section?.trim() || db.settings.className;

      const cleanEmail =
        email?.trim().toLowerCase() ||
        `${normalizedRoll.toLowerCase().replace(/[^a-z0-9]/g, '')}@pmdc.edu`;

      const duplicate = db.users.find(
        (u) =>
          (u.rollNumber && u.rollNumber.toUpperCase() === normalizedRoll) ||
          u.email.toLowerCase() === cleanEmail
      );
      if (duplicate) {
        res.status(409).json({
          error: `Roll number ${normalizedRoll} or email is already enrolled.`,
        });
        return;
      }

      const newStudent: StoredUser = {
        id: `stu-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        name: fullName.trim(),
        email: cleanEmail,
        passwordHash: null,
        role: 'student',
        status: 'approved',
        rollNumber: normalizedRoll,
        section: targetSection,
        guardianContact: guardianContact?.trim() || 'Not provided',
        photoUrl: validateSafePhotoUrl(photoUrl),
        descriptors: validateDescriptors(descriptors),
        createdAt: new Date().toISOString(),
      };

      db.users.push(newStudent);
      saveDb(db);
      res.status(201).json(toStudent(newStudent));
    }
  );

  // Update student biometrics (Admin, Teacher for own class, or Student for self)
  app.put('/api/students/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = ensureDb();
    const actor = req.authUser!;
    const target = db.users.find(
      (u) => u.id === req.params.id && u.role === 'student'
    );
    if (!target) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const isSelf = actor.role === 'student' && actor.id === target.id;
    const isTeacherOfClass =
      actor.role === 'teacher' &&
      (target.section || '').toLowerCase() === (actor.section || '').toLowerCase();

    if (actor.role !== 'admin' && !isSelf && !isTeacherOfClass) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const body = req.body as Partial<Student>;
    if (body.photoUrl !== undefined) {
      target.photoUrl = validateSafePhotoUrl(body.photoUrl);
    }
    if (body.descriptors !== undefined) {
      target.descriptors = validateDescriptors(body.descriptors);
    }
    if (actor.role === 'admin' || isTeacherOfClass) {
      if (body.fullName !== undefined && body.fullName.trim()) {
        target.name = body.fullName.trim();
      }
      if (body.guardianContact !== undefined) {
        target.guardianContact = body.guardianContact.trim();
      }
    }

    saveDb(db);
    res.json(toStudent(target));
  });

  // Index descriptors for seeded portraits (Admin or Teacher only)
  app.post(
    '/api/students/seed-descriptors',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req, res) => {
      const db = ensureDb();
      const updates = req.body?.updates as
        | Array<{ id: string; descriptors: number[][] }>
        | undefined;
      if (!Array.isArray(updates)) {
        res.status(400).json({ error: 'Invalid updates payload.' });
        return;
      }

      let changed = false;
      for (const item of updates) {
        const user = db.users.find((u) => u.id === item.id && u.role === 'student');
        const valid = validateDescriptors(item.descriptors);
        if (user && user.descriptors.length === 0 && valid.length > 0) {
          user.descriptors = valid;
          changed = true;
        }
      }
      if (changed) {
        saveDb(db);
      }
      res.json({ ok: true });
    }
  );

  // Admin or Teacher (own class): Delete student
  app.delete(
    '/api/students/:id',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const db = ensureDb();
      const actor = req.authUser!;
      const target = db.users.find(
        (u) => u.id === req.params.id && u.role === 'student'
      );
      if (!target) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      if (
        actor.role === 'teacher' &&
        (target.section || '').toLowerCase() !== (actor.section || '').toLowerCase()
      ) {
        res.status(403).json({ error: 'You can only manage students in your assigned class.' });
        return;
      }

      db.users = db.users.filter((u) => u.id !== target.id);
      db.attendance = db.attendance.filter((a) => a.studentId !== target.id);
      saveDb(db);
      res.json({ ok: true });
    }
  );

  // Record attendance check-in (Admin or Teacher for approved students in scope)
  app.post(
    '/api/attendance/checkin',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const db = ensureDb();
      const actor = req.authUser!;
      const {
        studentId,
        date,
        status,
        method,
        confidence,
        livenessVerified,
        note,
        allowUpdate,
      } = req.body as {
        studentId?: string;
        date?: string;
        status?: AttendanceStatus;
        method?: CheckInMethod;
        confidence?: number | null;
        livenessVerified?: boolean;
        note?: string;
        allowUpdate?: boolean;
      };

      if (!studentId || !date) {
        res.status(400).json({ error: 'studentId and date are required.' });
        return;
      }

      const student = db.users.find(
        (u) =>
          u.id === studentId &&
          u.role === 'student' &&
          u.status === 'approved'
      );
      if (!student) {
        res.status(404).json({ error: 'Approved student not found.' });
        return;
      }

      if (
        actor.role === 'teacher' &&
        (student.section || '').toLowerCase() !== (actor.section || '').toLowerCase()
      ) {
        res.status(403).json({ error: 'Student is not assigned to your class.' });
        return;
      }

      const existingIdx = db.attendance.findIndex(
        (a) => a.studentId === studentId && a.date === date
      );

      if (existingIdx !== -1 && !allowUpdate) {
        res.json({
          record: db.attendance[existingIdx],
          alreadyCheckedIn: true,
          student: toStudent(student),
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const resolvedStatus: AttendanceStatus =
        status ?? computeAutoStatus(nowIso, db.settings);

      const record: AttendanceRecord = {
        id:
          existingIdx !== -1
            ? db.attendance[existingIdx].id
            : `att-${date}-${studentId}`,
        studentId,
        markedBy: actor.id,
        date,
        checkInTime: resolvedStatus === 'Absent' ? null : nowIso,
        status: resolvedStatus,
        method: method ?? 'Facial Recognition',
        confidence: confidence ?? null,
        livenessVerified: Boolean(livenessVerified),
        note: note?.trim() || undefined,
      };

      if (existingIdx !== -1) {
        db.attendance[existingIdx] = record;
      } else {
        db.attendance.unshift(record);
      }

      saveDb(db);
      res.status(existingIdx !== -1 ? 200 : 201).json({
        record,
        alreadyCheckedIn: false,
        student: toStudent(student),
      });
    }
  );

  // Update attendance status
  app.put(
    '/api/attendance/:id',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const db = ensureDb();
      const actor = req.authUser!;
      const idx = db.attendance.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }

      const current = db.attendance[idx];
      const student = db.users.find((u) => u.id === current.studentId);
      if (
        actor.role === 'teacher' &&
        student &&
        (student.section || '').toLowerCase() !== (actor.section || '').toLowerCase()
      ) {
        res.status(403).json({ error: 'Student is not assigned to your class.' });
        return;
      }

      const body = req.body as Partial<AttendanceRecord>;
      const nextStatus = body.status ?? current.status;
      db.attendance[idx] = {
        ...current,
        markedBy: actor.id,
        status: nextStatus,
        checkInTime:
          nextStatus === 'Absent'
            ? null
            : current.checkInTime ?? new Date().toISOString(),
        method: body.method ?? 'Manual Override',
        note: body.note !== undefined ? body.note : current.note,
      };
      saveDb(db);
      res.json(db.attendance[idx]);
    }
  );

  // Mark remaining unrecorded students absent
  app.post(
    '/api/attendance/mark-absent',
    requireAuth,
    requireRoles('admin', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const db = ensureDb();
      const actor = req.authUser!;
      const date = (req.body?.date as string) || new Date().toISOString().slice(0, 10);

      const scopedStudents = db.users.filter(
        (u) =>
          u.role === 'student' &&
          u.status === 'approved' &&
          (actor.role === 'admin' ||
            (u.section || '').toLowerCase() === (actor.section || '').toLowerCase())
      );

      let added = 0;
      for (const student of scopedStudents) {
        const hasRecord = db.attendance.some(
          (a) => a.studentId === student.id && a.date === date
        );
        if (!hasRecord) {
          db.attendance.push({
            id: `att-${date}-${student.id}`,
            studentId: student.id,
            markedBy: actor.id,
            date,
            checkInTime: null,
            status: 'Absent',
            method: 'Manual Override',
            confidence: null,
            livenessVerified: false,
            note: 'Marked absent at roll close',
          });
          added += 1;
        }
      }

      if (added > 0) {
        saveDb(db);
      }

      const scopedIds = new Set(scopedStudents.map((s) => s.id));
      res.json({
        added,
        attendance:
          actor.role === 'admin'
            ? db.attendance
            : db.attendance.filter((a) => scopedIds.has(a.studentId)),
      });
    }
  );

  app.delete(
    '/api/attendance/session/:date',
    requireAuth,
    requireRoles('admin'),
    (req, res) => {
      const db = ensureDb();
      const targetDate = req.params.date;
      db.attendance = db.attendance.filter((a) => a.date !== targetDate);
      saveDb(db);
      res.json({ ok: true });
    }
  );

  app.put(
    '/api/settings',
    requireAuth,
    requireRoles('admin'),
    (req, res) => {
      const db = ensureDb();
      const body = req.body as Partial<AttendanceSettings>;
      db.settings = {
        ...db.settings,
        ...body,
        lateGraceMinutes: Math.max(
          0,
          Math.min(120, Number(body.lateGraceMinutes ?? db.settings.lateGraceMinutes))
        ),
        matchThreshold: Math.max(
          0.32,
          Math.min(0.65, Number(body.matchThreshold ?? db.settings.matchThreshold))
        ),
      };
      saveDb(db);
      res.json(db.settings);
    }
  );

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PMDC X1A server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
