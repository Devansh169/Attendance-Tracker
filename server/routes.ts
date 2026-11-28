import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import ExcelJS from 'exceljs';
import type {
  AssignedSubject,
  AttendanceRecord,
  AttendanceSession,
  AuditLogEntry,
  DatabaseInspectionResponse,
  IssuedCredentialPreview,
  LinkedSpreadsheetItem,
  MarkAttendanceResponse,
  PublicAttendanceSession,
  QrPayloadResponse,
  RosterRow,
  SessionDetailResponse,
  StudentAttendanceHistoryItem,
  StudentTrackerResponse,
  SubjectAttendanceSummary,
  TeacherTrackerResponse,
  TeacherTrackerStudentRow,
  User,
  UserRole,
  ValidationStepResult,
} from '../shared/types.ts';
import { db } from './db/index.ts';
import {
  createAuthMiddleware,
  generateRotatingToken,
  generateSessionId,
  hashPassword,
  requireRole,
  signAuthToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  calculateDistanceMeters,
  formatTimeDisplay,
  isValidCoordinate,
  parseBrowserInfo,
  sanitizeExcelCell,
} from './geo.ts';

const QR_ROTATION_SECONDS = 30;
const ATTENDANCE_THRESHOLD = 75;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROFESSOR_EMAIL_REGEX = /^[a-z]+(?:\.[a-z]+)+@iiitbhopal\.ac\.in$/i;
const STUDENT_EMAIL_REGEX = /^(\d{2}U\d{2}\d{4})@iiitbhopal\.ac\.in$/i;

function sanitizePublicUser(u: User): User {
  return {
    uid: u.uid,
    name: u.name,
    email: u.email,
    role: u.role,
    scholarId: u.scholarId,
    rollNumber: u.rollNumber ?? u.scholarId,
    assignedSubjects: u.assignedSubjects ? [...u.assignedSubjects] : undefined,
    department: u.department,
    createdAt: u.createdAt,
    passwordChangedAt: u.passwordChangedAt,
  };
}

function getTeacherCourseCodes(user: User): Set<string> {
  return new Set(
    (user.assignedSubjects ?? []).map((s) => s.courseCode.trim().toUpperCase())
  );
}

function teacherOwnsSession(user: User, session: AttendanceSession): boolean {
  const ownedCourses = getTeacherCourseCodes(user);
  if (ownedCourses.size === 0) {
    return session.teacherId === user.uid;
  }
  return ownedCourses.has(session.courseCode.trim().toUpperCase());
}

function calcClassesNeededFor75(attended: number, total: number): number {
  if (total === 0) return 0;
  if ((attended / total) * 100 >= ATTENDANCE_THRESHOLD) return 0;
  return Math.max(0, Math.ceil(3 * total - 4 * attended));
}

function calcSafeSkips(attended: number, total: number): number {
  if (total === 0) return 0;
  if ((attended / total) * 100 < ATTENDANCE_THRESHOLD) return 0;
  // attended / (total + k) >= 0.75 => k <= (4*attended - 3*total) / 3
  return Math.max(0, Math.floor((4 * attended - 3 * total) / 3));
}

function parseSafeOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

function resolveQrOrigin(
  req: express.Request,
  customBaseUrl?: string
): {
  origin: string;
  isDevPreviewOrigin: boolean;
  suggestedSharedOrigin?: string;
} {
  const custom = parseSafeOrigin(customBaseUrl);
  if (custom) {
    const isDev = custom.includes('://ais-dev-');
    return {
      origin: custom,
      isDevPreviewOrigin: isDev,
      suggestedSharedOrigin: isDev ? custom.replace('://ais-dev-', '://ais-pre-') : undefined,
    };
  }

  const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const proto = forwardedProto === 'https' ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const requestOrigin = `${proto}://${safeHost}`;

  if (safeHost.startsWith('ais-dev-')) {
    const sharedOrigin = `https://${safeHost.replace(/^ais-dev-/, 'ais-pre-')}`;
    return {
      origin: sharedOrigin,
      isDevPreviewOrigin: true,
      suggestedSharedOrigin: sharedOrigin,
    };
  }

  return {
    origin: requestOrigin,
    isDevPreviewOrigin: false,
  };
}

function resolveClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
}

async function syncSessionExpiry(session: AttendanceSession): Promise<AttendanceSession> {
  if (session.status === 'active' && Date.now() > new Date(session.endTime).getTime()) {
    const updated = await db.updateSession(session.sessionId, { status: 'ended' });
    return updated ?? { ...session, status: 'ended' };
  }
  return session;
}

async function ensureFreshToken(session: AttendanceSession): Promise<AttendanceSession> {
  const synced = await syncSessionExpiry(session);
  if (synced.status !== 'active') return synced;

  const now = Date.now();
  const expiresAtMs = new Date(synced.tokenExpiresAt).getTime();
  if (Number.isNaN(expiresAtMs) || now >= expiresAtMs) {
    const issuedAt = new Date(now).toISOString();
    const nextExpiry = new Date(now + QR_ROTATION_SECONDS * 1000).toISOString();
    const updated = await db.updateSession(synced.sessionId, {
      token: generateRotatingToken(),
      tokenIssuedAt: issuedAt,
      tokenExpiresAt: nextExpiry,
    });
    return updated ?? synced;
  }
  return synced;
}

async function toPublicSession(session: AttendanceSession): Promise<PublicAttendanceSession> {
  const synced = await syncSessionExpiry(session);
  const [students, records] = await Promise.all([
    db.listStudents(),
    db.listAttendanceBySession(synced.sessionId),
  ]);
  const acceptedStudentIds = new Set(
    records.filter((r) => r.status === 'Accepted').map((r) => r.studentId)
  );
  const presentCount = acceptedStudentIds.size;
  const totalStudents = Math.max(students.length, presentCount);
  const absentCount = Math.max(0, totalStudents - presentCount);

  return {
    sessionId: synced.sessionId,
    subject: synced.subject,
    courseCode: synced.courseCode,
    room: synced.room,
    startTime: synced.startTime,
    endTime: synced.endTime,
    teacherId: synced.teacherId,
    teacherName: synced.teacherName,
    latitude: synced.latitude,
    longitude: synced.longitude,
    radiusMeters: synced.radiusMeters,
    status: synced.status,
    presentCount,
    absentCount,
    totalStudents,
  };
}

async function buildTeacherTrackerData(
  teacher: User,
  courseCodeFilter?: string
): Promise<TeacherTrackerResponse> {
  const [students, allSessions, allAttendance] = await Promise.all([
    db.listStudents(),
    db.listSessions(),
    db.listAllAttendance(),
  ]);

  // Strictly scope sessions to the logged-in professor's assigned subjects
  const sessions = allSessions.filter((s) => teacherOwnsSession(teacher, s));

  const acceptedSet = new Set<string>();
  for (const rec of allAttendance) {
    if (rec.status === 'Accepted') {
      acceptedSet.add(`${rec.sessionId}::${rec.studentId}`);
    }
  }

  const subjectMap = new Map<
    string,
    { courseCode: string; subject: string; sessionIds: string[] }
  >();
  // Pre-seed professor's assigned subjects even if 0 sessions yet
  for (const assigned of teacher.assignedSubjects ?? []) {
    const code = assigned.courseCode.trim().toUpperCase();
    subjectMap.set(code, {
      courseCode: code,
      subject: assigned.subject,
      sessionIds: [],
    });
  }
  for (const s of sessions) {
    const code = s.courseCode.trim().toUpperCase();
    const existing = subjectMap.get(code);
    if (existing) {
      existing.sessionIds.push(s.sessionId);
    } else {
      subjectMap.set(code, {
        courseCode: code,
        subject: s.subject,
        sessionIds: [s.sessionId],
      });
    }
  }

  const availableSubjects = Array.from(subjectMap.values())
    .map((entry) => ({
      courseCode: entry.courseCode,
      subject: entry.subject,
      totalSessions: entry.sessionIds.length,
    }))
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

  const normalizedFilter =
    courseCodeFilter && subjectMap.has(courseCodeFilter.toUpperCase())
      ? courseCodeFilter.toUpperCase()
      : null;

  const targetSessionIds = normalizedFilter
    ? subjectMap.get(normalizedFilter)!.sessionIds
    : sessions.map((s) => s.sessionId);

  const studentRows: TeacherTrackerStudentRow[] = students.map((stu) => {
    const subjectBreakdowns = Array.from(subjectMap.values())
      .map((entry) => {
        const total = entry.sessionIds.length;
        let attended = 0;
        for (const sid of entry.sessionIds) {
          if (acceptedSet.has(`${sid}::${stu.uid}`)) attended++;
        }
        const pct = total > 0 ? Math.round((attended / total) * 1000) / 10 : 100;
        return {
          courseCode: entry.courseCode,
          subject: entry.subject,
          attended,
          total,
          percentage: pct,
          belowThreshold: total > 0 && pct < ATTENDANCE_THRESHOLD,
        };
      })
      .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

    const total = targetSessionIds.length;
    let attended = 0;
    for (const sid of targetSessionIds) {
      if (acceptedSet.has(`${sid}::${stu.uid}`)) attended++;
    }
    const percentage = total > 0 ? Math.round((attended / total) * 1000) / 10 : 100;
    const belowThreshold = total > 0 && percentage < ATTENDANCE_THRESHOLD;

    return {
      uid: stu.uid,
      scholarId: stu.scholarId || stu.rollNumber || '—',
      name: stu.name,
      email: stu.email,
      department: stu.department,
      attended,
      total,
      percentage,
      belowThreshold,
      classesNeededFor75: calcClassesNeededFor75(attended, total),
      subjects: subjectBreakdowns,
    };
  });

  const belowThresholdCount = studentRows.filter((r) => r.belowThreshold).length;
  const onTrackCount = studentRows.length - belowThresholdCount;
  const averagePercentage =
    studentRows.length > 0
      ? Math.round(
          (studentRows.reduce((acc, r) => acc + r.percentage, 0) / studentRows.length) * 10
        ) / 10
      : 0;

  return {
    threshold: ATTENDANCE_THRESHOLD,
    selectedCourseCode: normalizedFilter,
    availableSubjects,
    summary: {
      totalStudents: studentRows.length,
      onTrackCount,
      belowThresholdCount,
      averagePercentage,
    },
    students: studentRows,
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(async (uid) => {
    const user = await db.getUserById(uid);
    return user ? sanitizePublicUser(user) : null;
  });

  // Health check
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      dbMode: db.mode,
      serverTime: new Date().toISOString(),
    });
  });

  // Dummy DB issued initial credentials reference (only in dummy mode, hides password once user changes it)
  router.get('/auth/issued-credentials', async (_req, res) => {
    if (db.mode !== 'dummy') {
      res.json({ enabled: false, accounts: [] });
      return;
    }
    const stored = await db.listStoredUsers();
    const accounts: IssuedCredentialPreview[] = stored.map((u) => ({
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role,
      scholarId: u.scholarId,
      assignedSubjects: u.assignedSubjects,
      initialPassword: u.initialPassword ?? null,
      passwordChanged: Boolean(u.passwordChangedAt),
    }));
    res.json({ enabled: true, accounts });
  });

  // Real Email + Password sign in (all students & professors verify scrypt hash)
  router.post('/auth/login', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || password.length < 4) {
      res.status(400).json({ error: 'Enter your IIIT Bhopal email and password.' });
      return;
    }

    const stored = await db.getUserByEmail(email);
    if (!stored || !stored.passwordHash || !stored.passwordSalt) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const ok = verifyPassword(password, stored.passwordHash, stored.passwordSalt);
    if (!ok) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const publicUser = sanitizePublicUser(stored);
    const token = signAuthToken(publicUser);
    res.json({ user: publicUser, token });
  });

  // Self-service Change Password for both Students and Professors
  router.post('/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({
        error: 'Current password is required and new password must be at least 8 characters.',
      });
      return;
    }

    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    const stored = await db.getUserById(req.authUser!.uid);
    if (!stored) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const validCurrent = verifyPassword(currentPassword, stored.passwordHash, stored.passwordSalt);
    if (!validCurrent) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    const updated = await db.updateUserPassword(
      stored.uid,
      hash,
      salt,
      new Date().toISOString()
    );
    res.json({
      updated: true,
      user: updated,
    });
  });

  // Account registration enforcing IIIT Bhopal email format & professor assignedSubjects
  router.post('/auth/register', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const emailLower = rawEmail.toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role: UserRole = req.body?.role === 'teacher' ? 'teacher' : 'student';
    const department =
      typeof req.body?.department === 'string' && req.body.department.trim().length > 0
        ? req.body.department.trim().slice(0, 80)
        : role === 'teacher'
        ? 'Computer Science & Engineering · IIIT Bhopal'
        : 'B.Tech CSE · Batch 02';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      return;
    }

    let scholarId: string | undefined;
    let formattedEmail = emailLower;
    let assignedSubjects: AssignedSubject[] | undefined;

    if (role === 'teacher') {
      if (!PROFESSOR_EMAIL_REGEX.test(emailLower)) {
        res.status(400).json({
          error: 'Professor email must follow name.surname@iiitbhopal.ac.in format.',
        });
        return;
      }

      const rawSubjects = Array.isArray(req.body?.assignedSubjects)
        ? req.body.assignedSubjects
        : [];
      const parsedSubjects: AssignedSubject[] = [];
      for (const item of rawSubjects) {
        const cc =
          typeof item?.courseCode === 'string'
            ? item.courseCode.trim().toUpperCase().slice(0, 20)
            : '';
        const subj =
          typeof item?.subject === 'string' ? item.subject.trim().slice(0, 100) : '';
        if (cc.length >= 2 && subj.length >= 2) {
          parsedSubjects.push({ courseCode: cc, subject: subj });
        }
      }
      if (parsedSubjects.length === 0) {
        res.status(400).json({
          error: 'Assign at least one subject (Course Code and Subject Name) for this professor.',
        });
        return;
      }
      assignedSubjects = parsedSubjects;
    } else {
      const match = rawEmail.match(STUDENT_EMAIL_REGEX);
      if (!match) {
        res.status(400).json({
          error:
            'Student email must follow Scholar_id@iiitbhopal.ac.in format (e.g. 26U020013@iiitbhopal.ac.in).',
        });
        return;
      }
      scholarId = match[1].toUpperCase();
      formattedEmail = `${scholarId}@iiitbhopal.ac.in`;
    }

    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const existing = await db.getUserByEmail(emailLower);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const uid = `${role === 'teacher' ? 'tch' : 'stu'}_${crypto.randomBytes(5).toString('hex')}`;

    const created = await db.createUser({
      uid,
      name,
      email: formattedEmail,
      role,
      scholarId,
      rollNumber: scholarId,
      assignedSubjects,
      department,
      createdAt: new Date().toISOString(),
      passwordHash: hash,
      passwordSalt: salt,
      passwordChangedAt: new Date().toISOString(),
      isDemoAccount: false,
    });

    const token = signAuthToken(created);
    res.status(201).json({ user: created, token });
  });

  // Current authenticated profile
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // List sessions (teachers see ONLY their assigned subjects; students see all active campus sessions)
  router.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res) => {
    const all = await db.listSessions();
    if (req.authUser?.role === 'teacher') {
      const owned = all.filter((s) => teacherOwnsSession(req.authUser!, s));
      const summaries = await Promise.all(owned.map((s) => toPublicSession(s)));
      res.json({ sessions: summaries });
      return;
    }

    const summaries = await Promise.all(all.map((s) => toPublicSession(s)));
    res.json({
      sessions: summaries.filter((s) => s.status === 'active'),
    });
  });

  // Create new attendance session (teacher only — restricted to teacher's assigned subjects)
  router.post(
    '/sessions',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const courseCode =
        typeof req.body?.courseCode === 'string' ? req.body.courseCode.trim().toUpperCase() : '';
      const assignedList = req.authUser!.assignedSubjects ?? [];
      const matchedAssigned = assignedList.find(
        (s) => s.courseCode.trim().toUpperCase() === courseCode
      );

      if (assignedList.length > 0 && !matchedAssigned) {
        res.status(403).json({
          error: `You are only authorized to create sessions for your assigned subjects (${assignedList
            .map((s) => s.courseCode)
            .join(', ')}).`,
        });
        return;
      }

      const subject =
        matchedAssigned?.subject ??
        (typeof req.body?.subject === 'string' ? req.body.subject.trim() : '');
      const room = typeof req.body?.room === 'string' ? req.body.room.trim() : '';
      const durationMinutes = Number(req.body?.durationMinutes);
      const latitude = Number(req.body?.latitude);
      const longitude = Number(req.body?.longitude);
      const radiusMeters = Number(req.body?.radiusMeters ?? 20);

      if (subject.length < 2 || subject.length > 100) {
        res.status(400).json({ error: 'Subject name must be between 2 and 100 characters.' });
        return;
      }
      if (courseCode.length < 2 || courseCode.length > 20) {
        res.status(400).json({ error: 'Course code is required (e.g. CS301).' });
        return;
      }
      if (room.length < 2 || room.length > 80) {
        res.status(400).json({ error: 'Classroom location is required (e.g. NTB-204).' });
        return;
      }
      if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 240) {
        res.status(400).json({ error: 'Duration must be between 1 and 240 minutes.' });
        return;
      }
      if (!isValidCoordinate(latitude, longitude)) {
        res.status(400).json({ error: 'Valid classroom latitude and longitude are required.' });
        return;
      }
      if (!Number.isFinite(radiusMeters) || radiusMeters < 5 || radiusMeters > 500) {
        res.status(400).json({ error: 'Geofence radius must be between 5 and 500 meters.' });
        return;
      }

      const now = Date.now();
      const session: AttendanceSession = {
        sessionId: generateSessionId(),
        subject,
        courseCode,
        room,
        startTime: new Date(now).toISOString(),
        endTime: new Date(now + durationMinutes * 60 * 1000).toISOString(),
        teacherId: req.authUser!.uid,
        teacherName: req.authUser!.name,
        token: generateRotatingToken(),
        tokenIssuedAt: new Date(now).toISOString(),
        tokenExpiresAt: new Date(now + QR_ROTATION_SECONDS * 1000).toISOString(),
        latitude: Math.round(latitude * 1000000) / 1000000,
        longitude: Math.round(longitude * 1000000) / 1000000,
        radiusMeters: Math.round(radiusMeters),
        status: 'active',
      };

      await db.createSession(session);
      const summary = await toPublicSession(session);
      res.status(201).json({ session: summary });
    }
  );

  // Get session detail (strictly scoped for teachers)
  router.get('/sessions/:sessionId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.sessionId || '').trim().toUpperCase();
    const raw = await db.getSessionById(sessionId);
    if (!raw) {
      res.status(404).json({ error: `Session ${sessionId} was not found.` });
      return;
    }

    if (req.authUser?.role === 'teacher' && !teacherOwnsSession(req.authUser, raw)) {
      res.status(403).json({
        error: `Access denied: ${raw.courseCode} is not assigned to your faculty profile.`,
      });
      return;
    }

    const summary = await toPublicSession(raw);

    if (req.authUser?.role === 'student') {
      const ownAccepted = await db.getAcceptedAttendance(req.authUser.uid, sessionId);
      res.json({
        session: summary,
        alreadyMarked: Boolean(ownAccepted),
        ownRecord: ownAccepted,
      });
      return;
    }

    const [students, records, rejectedLogs] = await Promise.all([
      db.listStudents(),
      db.listAttendanceBySession(sessionId),
      db.listAuditLogs({ sessionId, status: 'Rejected' }),
    ]);

    const acceptedByStudent = new Map<string, AttendanceRecord>();
    for (const rec of records) {
      if (rec.status === 'Accepted' && !acceptedByStudent.has(rec.studentId)) {
        acceptedByStudent.set(rec.studentId, rec);
      }
    }

    const latestRejectedByStudent = new Map<string, AuditLogEntry>();
    for (const log of rejectedLogs) {
      if (!latestRejectedByStudent.has(log.studentId)) {
        latestRejectedByStudent.set(log.studentId, log);
      }
    }

    const roster: RosterRow[] = students.map((stu) => {
      const sid = stu.scholarId || stu.rollNumber || '—';
      const accepted = acceptedByStudent.get(stu.uid);
      if (accepted) {
        return {
          uid: stu.uid,
          name: stu.name,
          email: stu.email,
          scholarId: sid,
          rollNumber: sid,
          department: stu.department,
          status: 'Present',
          time: accepted.time,
          distanceMeters: accepted.distanceMeters,
          latitude: accepted.latitude,
          longitude: accepted.longitude,
        };
      }
      const rejected = latestRejectedByStudent.get(stu.uid);
      if (rejected) {
        return {
          uid: stu.uid,
          name: stu.name,
          email: stu.email,
          scholarId: sid,
          rollNumber: sid,
          department: stu.department,
          status: 'Rejected',
          time: rejected.time,
          distanceMeters: rejected.distanceMeters,
          latitude: rejected.latitude,
          longitude: rejected.longitude,
          reason: rejected.reason,
        };
      }
      return {
        uid: stu.uid,
        name: stu.name,
        email: stu.email,
        scholarId: sid,
        rollNumber: sid,
        department: stu.department,
        status: 'Absent',
      };
    });

    const payload: SessionDetailResponse = {
      session: summary,
      roster,
      records,
      recentRejected: rejectedLogs.slice(0, 15),
    };
    res.json(payload);
  });

  // Dynamic 30-second QR endpoint (subject-scoped teacher only)
  router.get(
    '/sessions/:sessionId/qr',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const sessionId = String(req.params.sessionId || '').trim().toUpperCase();
      const raw = await db.getSessionById(sessionId);
      if (!raw) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      if (!teacherOwnsSession(req.authUser!, raw)) {
        res.status(403).json({ error: 'You are not assigned to this subject.' });
        return;
      }

      const fresh = await ensureFreshToken(raw);
      const now = Date.now();
      const expiresMs = new Date(fresh.tokenExpiresAt).getTime();
      const secondsRemaining =
        fresh.status === 'active'
          ? Math.max(0, Math.ceil((expiresMs - now) / 1000))
          : 0;

      const customBaseUrl =
        typeof req.query.baseUrl === 'string' ? req.query.baseUrl : undefined;
      const { origin, isDevPreviewOrigin, suggestedSharedOrigin } = resolveQrOrigin(
        req,
        customBaseUrl
      );

      const attendanceUrl = `${origin}/attendance?session=${encodeURIComponent(
        fresh.sessionId
      )}&token=${encodeURIComponent(fresh.token)}`;

      const qrDataUrl = await QRCode.toDataURL(attendanceUrl, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });

      const response: QrPayloadResponse = {
        sessionId: fresh.sessionId,
        token: fresh.token,
        tokenIssuedAt: fresh.tokenIssuedAt,
        tokenExpiresAt: fresh.tokenExpiresAt,
        secondsRemaining,
        rotationIntervalSeconds: QR_ROTATION_SECONDS,
        attendanceUrl,
        resolvedOrigin: origin,
        isDevPreviewOrigin,
        suggestedSharedOrigin,
        qrDataUrl,
        sessionStatus: fresh.status,
      };
      res.json(response);
    }
  );

  // Force-rotate QR token manually (subject-scoped teacher only)
  router.post(
    '/sessions/:sessionId/rotate-qr',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const sessionId = String(req.params.sessionId || '').trim().toUpperCase();
      const raw = await db.getSessionById(sessionId);
      if (!raw) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      if (!teacherOwnsSession(req.authUser!, raw)) {
        res.status(403).json({ error: 'You are not assigned to this subject.' });
        return;
      }
      const synced = await syncSessionExpiry(raw);
      if (synced.status !== 'active') {
        res.status(400).json({ error: 'Cannot rotate QR for an ended session.' });
        return;
      }
      const now = Date.now();
      await db.updateSession(sessionId, {
        token: generateRotatingToken(),
        tokenIssuedAt: new Date(now).toISOString(),
        tokenExpiresAt: new Date(now + QR_ROTATION_SECONDS * 1000).toISOString(),
      });
      res.json({ rotated: true });
    }
  );

  // End an active session (subject-scoped teacher only)
  router.post(
    '/sessions/:sessionId/end',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const sessionId = String(req.params.sessionId || '').trim().toUpperCase();
      const raw = await db.getSessionById(sessionId);
      if (!raw) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      if (!teacherOwnsSession(req.authUser!, raw)) {
        res.status(403).json({ error: 'You are not assigned to this subject.' });
        return;
      }
      const updated = await db.updateSession(sessionId, {
        status: 'ended',
        endTime: new Date().toISOString(),
      });
      const summary = await toPublicSession(updated ?? raw);
      res.json({ session: summary });
    }
  );

  // Export single class session Excel (.xlsx) (subject-scoped teacher only)
  router.get(
    '/sessions/:sessionId/export',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const sessionId = String(req.params.sessionId || '').trim().toUpperCase();
      const raw = await db.getSessionById(sessionId);
      if (!raw) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      if (!teacherOwnsSession(req.authUser!, raw)) {
        res.status(403).json({ error: 'You are not assigned to this subject.' });
        return;
      }

      const [summary, students, records, logs] = await Promise.all([
        toPublicSession(raw),
        db.listStudents(),
        db.listAttendanceBySession(sessionId),
        db.listAuditLogs({ sessionId }),
      ]);

      const acceptedMap = new Map<string, AttendanceRecord>();
      for (const r of records) {
        if (r.status === 'Accepted' && !acceptedMap.has(r.studentId)) {
          acceptedMap.set(r.studentId, r);
        }
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'RollCall — IIIT Bhopal Attendance';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Attendance Summary');
      sheet.columns = [
        { key: 'scholarId', width: 16 },
        { key: 'name', width: 24 },
        { key: 'email', width: 32 },
        { key: 'status', width: 14 },
        { key: 'time', width: 18 },
        { key: 'distance', width: 18 },
        { key: 'coords', width: 26 },
      ];

      sheet.addRow([
        sanitizeExcelCell(`${summary.courseCode} — ${summary.subject}`),
      ]).font = { bold: true, size: 14 };
      sheet.addRow([
        sanitizeExcelCell(
          `Session ID: ${summary.sessionId}  |  Room: ${summary.room}  |  Faculty: ${summary.teacherName}`
        ),
      ]);
      sheet.addRow([
        sanitizeExcelCell(
          `Window: ${formatTimeDisplay(summary.startTime)} – ${formatTimeDisplay(
            summary.endTime
          )}  |  Classroom GPS: ${summary.latitude}, ${summary.longitude} (±${summary.radiusMeters} m)`
        ),
      ]);
      sheet.addRow([
        sanitizeExcelCell(
          `Present: ${summary.presentCount}  |  Absent: ${summary.absentCount}  |  Total Roster: ${summary.totalStudents}`
        ),
      ]).font = { bold: true };
      sheet.addRow([]);

      const headerRow = sheet.addRow([
        'Scholar ID',
        'Student Name',
        'IIIT Bhopal Email',
        'Status',
        'Check-in Time',
        'GPS Distance (m)',
        'Coordinates',
      ]);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };

      for (const stu of students) {
        const rec = acceptedMap.get(stu.uid);
        sheet.addRow({
          scholarId: sanitizeExcelCell(stu.scholarId || stu.rollNumber || '—'),
          name: sanitizeExcelCell(stu.name),
          email: sanitizeExcelCell(stu.email),
          status: rec ? 'Present' : 'Absent',
          time: rec ? formatTimeDisplay(rec.time) : '—',
          distance: rec ? `${rec.distanceMeters} m` : '—',
          coords: rec ? `${rec.latitude.toFixed(5)}, ${rec.longitude.toFixed(5)}` : '—',
        });
      }

      const auditSheet = workbook.addWorksheet('Audit Trail');
      auditSheet.columns = [
        { key: 'time', width: 18 },
        { key: 'scholarId', width: 16 },
        { key: 'name', width: 22 },
        { key: 'email', width: 30 },
        { key: 'status', width: 12 },
        { key: 'distance', width: 16 },
        { key: 'lat', width: 14 },
        { key: 'lng', width: 14 },
        { key: 'browser', width: 22 },
        { key: 'ip', width: 16 },
        { key: 'reason', width: 42 },
      ];
      const auditHeader = auditSheet.addRow([
        'Timestamp',
        'Scholar ID',
        'Student',
        'Email',
        'Status',
        'Distance (m)',
        'Latitude',
        'Longitude',
        'Browser',
        'IP Address',
        'Validation Details',
      ]);
      auditHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      auditHeader.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };

      for (const log of logs) {
        auditSheet.addRow({
          time: formatTimeDisplay(log.time),
          scholarId: sanitizeExcelCell(log.scholarId || log.rollNumber || '—'),
          name: sanitizeExcelCell(log.studentName),
          email: sanitizeExcelCell(log.email),
          status: log.status,
          distance: log.distanceMeters,
          lat: log.latitude,
          lng: log.longitude,
          browser: sanitizeExcelCell(log.browser),
          ip: sanitizeExcelCell(log.ip),
          reason: sanitizeExcelCell(log.reason),
        });
      }

      const safeFilename = `attendance-${summary.courseCode.replace(/[^A-Z0-9_-]/gi, '')}-${summary.sessionId}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);

      await workbook.xlsx.write(res);
      res.end();
    }
  );

  // Student Attendance Tracker + Safe Skips Calculator
  router.get(
    '/tracker/student',
    requireAuth,
    requireRole('student'),
    async (req: AuthenticatedRequest, res) => {
      const studentId = req.authUser!.uid;
      const [sessions, myRecords] = await Promise.all([
        db.listSessions(),
        db.listAttendanceByStudent(studentId),
      ]);

      const acceptedSessionIds = new Set(
        myRecords.filter((r) => r.status === 'Accepted').map((r) => r.sessionId)
      );

      const subjectMap = new Map<
        string,
        {
          courseCode: string;
          subject: string;
          teacherName: string;
          total: number;
          attended: number;
        }
      >();

      for (const s of sessions) {
        const current = subjectMap.get(s.courseCode) ?? {
          courseCode: s.courseCode,
          subject: s.subject,
          teacherName: s.teacherName,
          total: 0,
          attended: 0,
        };
        current.total += 1;
        if (acceptedSessionIds.has(s.sessionId)) {
          current.attended += 1;
        }
        subjectMap.set(s.courseCode, current);
      }

      const subjects: SubjectAttendanceSummary[] = Array.from(subjectMap.values())
        .map((item) => {
          const percentage =
            item.total > 0 ? Math.round((item.attended / item.total) * 1000) / 10 : 100;
          const belowThreshold = item.total > 0 && percentage < ATTENDANCE_THRESHOLD;
          return {
            courseCode: item.courseCode,
            subject: item.subject,
            teacherName: item.teacherName,
            attended: item.attended,
            total: item.total,
            percentage,
            belowThreshold,
            classesNeededFor75: calcClassesNeededFor75(item.attended, item.total),
            safeSkips: calcSafeSkips(item.attended, item.total),
          };
        })
        .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

      const total = subjects.reduce((acc, s) => acc + s.total, 0);
      const attended = subjects.reduce((acc, s) => acc + s.attended, 0);
      const overallPct = total > 0 ? Math.round((attended / total) * 1000) / 10 : 100;

      const payload: StudentTrackerResponse = {
        threshold: ATTENDANCE_THRESHOLD,
        overall: {
          attended,
          total,
          percentage: overallPct,
          belowThreshold: total > 0 && overallPct < ATTENDANCE_THRESHOLD,
          classesNeededFor75: calcClassesNeededFor75(attended, total),
          safeSkips: calcSafeSkips(attended, total),
          shortageSubjectsCount: subjects.filter((s) => s.belowThreshold).length,
        },
        subjects,
      };
      res.json(payload);
    }
  );

  // Professor Attendance Tracker (strictly scoped to professor's assigned subjects)
  router.get(
    '/tracker/teacher',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const courseCode =
        typeof req.query.courseCode === 'string' && req.query.courseCode.trim().length > 0
          ? req.query.courseCode.trim().toUpperCase()
          : undefined;
      const data = await buildTeacherTrackerData(req.authUser!, courseCode);
      res.json(data);
    }
  );

  // Professor Attendance Tracker Excel Export (.xlsx) (strictly scoped)
  router.get(
    '/tracker/teacher/export',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const courseCode =
        typeof req.query.courseCode === 'string' && req.query.courseCode.trim().length > 0
          ? req.query.courseCode.trim().toUpperCase()
          : undefined;
      const data = await buildTeacherTrackerData(req.authUser!, courseCode);

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'RollCall — IIIT Bhopal Attendance';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Attendance Tracker');
      sheet.columns = [
        { key: 'scholarId', width: 16 },
        { key: 'name', width: 24 },
        { key: 'email', width: 32 },
        { key: 'attended', width: 14 },
        { key: 'total', width: 14 },
        { key: 'pct', width: 16 },
        { key: 'standing', width: 24 },
      ];

      sheet.addRow([
        sanitizeExcelCell(
          `IIIT Bhopal Attendance Tracker (${req.authUser!.name}) — ${
            data.selectedCourseCode ? data.selectedCourseCode : 'All Assigned Subjects'
          }`
        ),
      ]).font = { bold: true, size: 14 };
      sheet.addRow([
        sanitizeExcelCell(
          `Total Students: ${data.summary.totalStudents}  |  On Track (>=75%): ${data.summary.onTrackCount}  |  Below 75% Flagged: ${data.summary.belowThresholdCount}  |  Class Average: ${data.summary.averagePercentage}%`
        ),
      ]).font = { bold: true };
      sheet.addRow([]);

      const header = sheet.addRow([
        'Scholar ID',
        'Student Name',
        'IIIT Bhopal Email',
        'Attended',
        'Total Classes',
        'Attendance %',
        '75% Requirement Status',
      ]);
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };

      for (const stu of data.students) {
        const row = sheet.addRow({
          scholarId: sanitizeExcelCell(stu.scholarId),
          name: sanitizeExcelCell(stu.name),
          email: sanitizeExcelCell(stu.email),
          attended: stu.attended,
          total: stu.total,
          pct: `${stu.percentage}%`,
          standing: stu.belowThreshold
            ? `Below 75% (Need ${stu.classesNeededFor75} more)`
            : 'On Track (>= 75%)',
        });
        if (stu.belowThreshold) {
          row.getCell('standing').font = { bold: true, color: { argb: 'FFB91C1C' } };
          row.getCell('pct').font = { bold: true, color: { argb: 'FFB91C1C' } };
        }
      }

      const suffix = data.selectedCourseCode ? data.selectedCourseCode : 'ASSIGNED';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="attendance-tracker-${suffix}.xlsx"`
      );
      await workbook.xlsx.write(res);
      res.end();
    }
  );

  // Multi-Spreadsheet Linked Google Sheets API (teacher only)
  router.get(
    '/sheets',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const state = await db.getSpreadsheetsState(req.authUser!.uid);
      res.json(state);
    }
  );

  router.post(
    '/sheets',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const spreadsheetId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
      const spreadsheetUrl =
        typeof req.body?.spreadsheetUrl === 'string' ? req.body.spreadsheetUrl.trim() : '';
      const spreadsheetTitle =
        typeof req.body?.spreadsheetTitle === 'string'
          ? req.body.spreadsheetTitle.trim().slice(0, 140)
          : 'Linked Spreadsheet';
      const autoSyncEnabled = Boolean(req.body?.autoSyncEnabled ?? true);
      const connectedByEmail =
        typeof req.body?.connectedByEmail === 'string'
          ? req.body.connectedByEmail.trim().slice(0, 120)
          : undefined;

      if (!/^[a-zA-Z0-9_-]{15,120}$/.test(spreadsheetId)) {
        res.status(400).json({ error: 'Invalid Google Spreadsheet ID.' });
        return;
      }
      try {
        const parsedUrl = new URL(spreadsheetUrl);
        if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'docs.google.com') {
          res
            .status(400)
            .json({ error: 'Provide a valid https://docs.google.com spreadsheet URL.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Provide a valid Google Sheets URL.' });
        return;
      }

      const state = await db.getSpreadsheetsState(req.authUser!.uid);
      const existingIdx = state.spreadsheets.findIndex(
        (s) => s.spreadsheetId === spreadsheetId
      );

      if (existingIdx >= 0) {
        state.spreadsheets[existingIdx] = {
          ...state.spreadsheets[existingIdx],
          spreadsheetUrl,
          spreadsheetTitle,
          autoSyncEnabled,
          connectedByEmail: connectedByEmail ?? state.spreadsheets[existingIdx].connectedByEmail,
        };
      } else {
        const newItem: LinkedSpreadsheetItem = {
          spreadsheetId,
          spreadsheetUrl,
          spreadsheetTitle,
          autoSyncEnabled,
          connectedByEmail,
          connectedAt: new Date().toISOString(),
          syncedSessions: {},
        };
        state.spreadsheets.unshift(newItem);
      }

      state.activeSpreadsheetId = spreadsheetId;
      const saved = await db.saveSpreadsheetsState(req.authUser!.uid, state);
      res.status(201).json(saved);
    }
  );

  router.patch(
    '/sheets/active',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const spreadsheetId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
      const state = await db.getSpreadsheetsState(req.authUser!.uid);
      const exists = state.spreadsheets.some((s) => s.spreadsheetId === spreadsheetId);
      if (!exists) {
        res.status(404).json({ error: 'Selected spreadsheet is not linked.' });
        return;
      }
      state.activeSpreadsheetId = spreadsheetId;
      const saved = await db.saveSpreadsheetsState(req.authUser!.uid, state);
      res.json(saved);
    }
  );

  router.patch(
    '/sheets/:spreadsheetId',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const spreadsheetId = String(req.params.spreadsheetId || '').trim();
      const state = await db.getSpreadsheetsState(req.authUser!.uid);
      const idx = state.spreadsheets.findIndex((s) => s.spreadsheetId === spreadsheetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Linked spreadsheet not found.' });
        return;
      }

      const item = state.spreadsheets[idx];
      if (typeof req.body?.autoSyncEnabled === 'boolean') {
        item.autoSyncEnabled = req.body.autoSyncEnabled;
      }
      if (
        typeof req.body?.syncedSessionId === 'string' &&
        typeof req.body?.tabName === 'string'
      ) {
        item.syncedSessions[req.body.syncedSessionId.trim().toUpperCase()] =
          req.body.tabName.trim().slice(0, 100);
        item.lastSyncedAt = new Date().toISOString();
        item.lastSyncedTabName = req.body.tabName.trim().slice(0, 100);
      }

      const saved = await db.saveSpreadsheetsState(req.authUser!.uid, state);
      res.json(saved);
    }
  );

  router.delete(
    '/sheets/:spreadsheetId',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const spreadsheetId = String(req.params.spreadsheetId || '').trim();
      const state = await db.getSpreadsheetsState(req.authUser!.uid);
      state.spreadsheets = state.spreadsheets.filter((s) => s.spreadsheetId !== spreadsheetId);
      if (state.activeSpreadsheetId === spreadsheetId) {
        state.activeSpreadsheetId = state.spreadsheets[0]?.spreadsheetId ?? null;
      }
      const saved = await db.saveSpreadsheetsState(req.authUser!.uid, state);
      res.json(saved);
    }
  );

  // Student Attendance Submission — full 5-point server-side validation
  router.post(
    '/attendance/mark',
    requireAuth,
    requireRole('student'),
    async (req: AuthenticatedRequest, res) => {
      const student = req.authUser!;
      const sessionId =
        typeof req.body?.sessionId === 'string'
          ? req.body.sessionId.trim().toUpperCase()
          : '';
      const token =
        typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const latitude = Number(req.body?.latitude);
      const longitude = Number(req.body?.longitude);

      if (!sessionId || !token) {
        res.status(400).json({ error: 'Session ID and dynamic QR token are required.' });
        return;
      }
      if (!isValidCoordinate(latitude, longitude)) {
        res.status(400).json({ error: 'Valid GPS coordinates are required to mark attendance.' });
        return;
      }

      const rawSession = await db.getSessionById(sessionId);
      if (!rawSession) {
        res.status(404).json({ error: `Session ${sessionId} does not exist.` });
        return;
      }

      const session = await syncSessionExpiry(rawSession);
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const startMs = new Date(session.startTime).getTime();
      const endMs = new Date(session.endTime).getTime();
      const tokenExpiresMs = new Date(session.tokenExpiresAt).getTime();
      const distanceMeters = calculateDistanceMeters(
        latitude,
        longitude,
        session.latitude,
        session.longitude
      );

      const existingAccepted = await db.getAcceptedAttendance(student.uid, session.sessionId);

      const isSessionActive = session.status === 'active';
      const isWithinTimeWindow = now >= startMs && now <= endMs;
      const isTokenValid = token === session.token && now <= tokenExpiresMs;
      const isWithinGeofence = distanceMeters <= session.radiusMeters;
      const isNotDuplicate = !existingAccepted;

      const checks: ValidationStepResult[] = [
        {
          check: 'Session Status',
          passed: isSessionActive,
          detail: isSessionActive
            ? `Session ${session.sessionId} is open`
            : `Session ${session.sessionId} has already ended`,
        },
        {
          check: 'Timestamp Validation',
          passed: isWithinTimeWindow,
          detail: isWithinTimeWindow
            ? `${formatTimeDisplay(nowIso)} is inside ${formatTimeDisplay(
                session.startTime
              )} – ${formatTimeDisplay(session.endTime)}`
            : `${formatTimeDisplay(nowIso)} is outside session window (closed ${formatTimeDisplay(
                session.endTime
              )})`,
        },
        {
          check: 'Dynamic QR Token (30s)',
          passed: isTokenValid,
          detail: isTokenValid
            ? 'Scanned token matches active 30-second window'
            : token !== session.token
            ? 'QR token does not match current rotated code — please scan the latest QR'
            : 'QR token expired (>30s elapsed) — please scan the refreshed QR',
        },
        {
          check: 'GPS Classroom Geofence',
          passed: isWithinGeofence,
          detail: isWithinGeofence
            ? `${distanceMeters} m from classroom (within ${session.radiusMeters} m limit)`
            : `${distanceMeters} m away — exceeds allowed ${session.radiusMeters} m classroom radius`,
        },
        {
          check: 'Single Submission Policy',
          passed: isNotDuplicate,
          detail: isNotDuplicate
            ? 'First verified attendance submission for this session'
            : `Attendance already recorded at ${formatTimeDisplay(existingAccepted!.time)}`,
        },
      ];

      const failedCheck = checks.find((c) => !c.passed);
      const accepted = !failedCheck;
      const reason = accepted
        ? `All checks passed (${distanceMeters} m · ${formatTimeDisplay(nowIso)})`
        : `${failedCheck.check}: ${failedCheck.detail}`;

      const auditLog: AuditLogEntry = {
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        studentId: student.uid,
        studentName: student.name,
        email: student.email,
        scholarId: student.scholarId || student.rollNumber,
        rollNumber: student.scholarId || student.rollNumber,
        time: nowIso,
        latitude: Math.round(latitude * 1000000) / 1000000,
        longitude: Math.round(longitude * 1000000) / 1000000,
        distanceMeters,
        browser: parseBrowserInfo(req.headers['user-agent']),
        ip: resolveClientIp(req),
        sessionId: session.sessionId,
        subject: session.subject,
        status: accepted ? 'Accepted' : 'Rejected',
        reason,
      };
      await db.createAuditLog(auditLog);

      let record: AttendanceRecord | undefined;
      if (accepted) {
        record = await db.createAttendance({
          id: `att_${session.sessionId}_${student.uid}`,
          studentId: student.uid,
          studentName: student.name,
          studentEmail: student.email,
          scholarId: student.scholarId || student.rollNumber,
          rollNumber: student.scholarId || student.rollNumber,
          sessionId: session.sessionId,
          time: nowIso,
          latitude: auditLog.latitude,
          longitude: auditLog.longitude,
          distanceMeters,
          status: 'Accepted',
        });
      }

      const response: MarkAttendanceResponse = {
        accepted,
        message: accepted
          ? `Attendance confirmed for ${session.courseCode} · ${session.subject}.`
          : `Attendance denied — ${failedCheck!.detail}`,
        record,
        auditLog,
        checks,
        serverTime: nowIso,
        distanceMeters,
        allowedRadiusMeters: session.radiusMeters,
      };

      res.status(accepted ? 201 : 422).json(response);
    }
  );

  // Student's own attendance history
  router.get(
    '/attendance/mine',
    requireAuth,
    requireRole('student'),
    async (req: AuthenticatedRequest, res) => {
      const [records, sessions] = await Promise.all([
        db.listAttendanceByStudent(req.authUser!.uid),
        db.listSessions(),
      ]);
      const sessionMap = new Map(sessions.map((s) => [s.sessionId, s]));
      const items: StudentAttendanceHistoryItem[] = records.map((rec) => {
        const s = sessionMap.get(rec.sessionId);
        return {
          id: rec.id,
          sessionId: rec.sessionId,
          subject: s?.subject ?? 'Unknown Course',
          courseCode: s?.courseCode ?? '—',
          room: s?.room ?? '—',
          teacherName: s?.teacherName ?? '—',
          time: rec.time,
          distanceMeters: rec.distanceMeters,
          status: rec.status,
          reason: rec.reason,
        };
      });
      res.json({ history: items });
    }
  );

  // Teacher Audit Logs (strictly scoped to professor's assigned subjects)
  router.get(
    '/audit-logs',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const sessionId =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim().length > 0
          ? req.query.sessionId.trim().toUpperCase()
          : undefined;
      const status =
        req.query.status === 'Accepted' || req.query.status === 'Rejected'
          ? req.query.status
          : undefined;

      const [allSessions, logs] = await Promise.all([
        db.listSessions(),
        db.listAuditLogs({ sessionId, status }),
      ]);
      const ownedSessionIds = new Set(
        allSessions.filter((s) => teacherOwnsSession(req.authUser!, s)).map((s) => s.sessionId)
      );

      res.json({
        logs: logs.filter((log) => ownedSessionIds.has(log.sessionId)),
      });
    }
  );

  // Dummy Database Inspector (teacher only — scoped sessions/attendance/audit logs, strips password hashes)
  router.get(
    '/db/inspect',
    requireAuth,
    requireRole('teacher'),
    async (req: AuthenticatedRequest, res) => {
      const [storedUsers, allSessions, allAttendance, allAuditLogs] = await Promise.all([
        db.listStoredUsers(),
        db.listSessions(),
        db.listAllAttendance(),
        db.listAuditLogs(),
      ]);

      const ownedSessions = allSessions.filter((s) => teacherOwnsSession(req.authUser!, s));
      const ownedSessionIds = new Set(ownedSessions.map((s) => s.sessionId));

      const payload: DatabaseInspectionResponse = {
        mode: db.mode,
        storagePath: db.storageDescription,
        collections: {
          Users: storedUsers.map((u) => ({
            ...sanitizePublicUser(u),
            passwordStatus: u.passwordChangedAt ? 'Custom (scrypt)' : 'Default Random (scrypt)',
            initialPassword: db.mode === 'dummy' ? u.initialPassword ?? null : null,
          })),
          AttendanceSessions: ownedSessions,
          Attendance: allAttendance.filter((r) => ownedSessionIds.has(r.sessionId)),
          AuditLogs: allAuditLogs.filter((l) => ownedSessionIds.has(l.sessionId)),
        },
      };
      res.json(payload);
    }
  );

  // Reset dummy demo data (teacher only, dummy mode only)
  router.post(
    '/db/reset',
    requireAuth,
    requireRole('teacher'),
    async (_req: AuthenticatedRequest, res) => {
      if (db.mode !== 'dummy' || !db.resetDemoData) {
        res.status(403).json({ error: 'Reset is only available in dummy database mode.' });
        return;
      }
      await db.resetDemoData();
      res.json({ reset: true });
    }
  );

  // Stateless Excel export for Firestore-backed session roster (no server DB/session state required)
  router.post('/export/session-xlsx', async (req, res) => {
    try {
      const body = req.body as {
        session?: PublicAttendanceSession;
        roster?: RosterRow[];
      };
      const session = body?.session;
      const roster = Array.isArray(body?.roster) ? body.roster.slice(0, 1000) : [];
      if (!session || typeof session.sessionId !== 'string' || typeof session.courseCode !== 'string') {
        res.status(400).json({ error: 'Valid session metadata is required for Excel export.' });
        return;
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'RollCall — IIIT Bhopal Attendance Platform';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Attendance Register');
      sheet.columns = [
        { header: 'Scholar ID', key: 'scholarId', width: 16 },
        { header: 'Student Name', key: 'name', width: 26 },
        { header: 'IIIT Bhopal Email', key: 'email', width: 32 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Check-In Time', key: 'time', width: 18 },
        { header: 'GPS Distance (m)', key: 'distance', width: 18 },
        { header: 'Remarks', key: 'remarks', width: 38 },
      ];

      sheet.insertRow(1, [
        `${sanitizeExcelCell(session.courseCode)} — ${sanitizeExcelCell(session.subject)}`,
      ]);
      sheet.insertRow(2, [
        `Session ID: ${sanitizeExcelCell(session.sessionId)} | Room: ${sanitizeExcelCell(session.room)} | Faculty: ${sanitizeExcelCell(session.teacherName)}`,
      ]);
      sheet.insertRow(3, [
        `Window: ${formatTimeDisplay(session.startTime)} – ${formatTimeDisplay(session.endTime)} | Geofence: ±${Number(session.radiusMeters) || 20} m | Present: ${Number(session.presentCount) || 0} / ${Number(session.totalStudents) || roster.length}`,
      ]);
      sheet.insertRow(4, []);

      sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
      sheet.getRow(2).font = { size: 10, color: { argb: 'FF475569' } };
      sheet.getRow(3).font = { size: 10, color: { argb: 'FF475569' } };

      const headerRow = sheet.getRow(5);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E40AF' },
      };

      for (const row of roster) {
        const added = sheet.addRow({
          scholarId: sanitizeExcelCell(row.scholarId || row.rollNumber || ''),
          name: sanitizeExcelCell(row.name || ''),
          email: sanitizeExcelCell(row.email || ''),
          status: sanitizeExcelCell(row.status || 'Absent'),
          time: row.time ? formatTimeDisplay(row.time) : '—',
          distance: typeof row.distanceMeters === 'number' ? `${row.distanceMeters} m` : '—',
          remarks: sanitizeExcelCell(
            row.status === 'Present'
              ? 'Verified QR + GPS'
              : row.reason || 'Not recorded in session window'
          ),
        });
        const statusCell = added.getCell('status');
        if (row.status === 'Present') {
          statusCell.font = { bold: true, color: { argb: 'FF047857' } };
        } else if (row.status === 'Rejected') {
          statusCell.font = { bold: true, color: { argb: 'FFB91C1C' } };
        } else {
          statusCell.font = { color: { argb: 'FF64748B' } };
        }
      }

      const safeCourse = session.courseCode.replace(/[^A-Z0-9_-]/gi, '') || 'SESSION';
      const safeId = session.sessionId.replace(/[^A-Z0-9_-]/gi, '') || 'EXPORT';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="attendance-${safeCourse}-${safeId}.xlsx"`
      );
      const buffer = await workbook.xlsx.writeBuffer();
      res.send(Buffer.from(buffer));
    } catch {
      res.status(500).json({ error: 'Unable to generate Excel attendance sheet.' });
    }
  });

  // Stateless Excel export for Firestore-backed <75% attendance tracker
  router.post('/export/tracker-xlsx', async (req, res) => {
    try {
      const body = req.body as {
        tracker?: TeacherTrackerResponse;
        teacherName?: string;
      };
      const tracker = body?.tracker;
      if (!tracker || !Array.isArray(tracker.students)) {
        res.status(400).json({ error: 'Valid tracker data is required for Excel export.' });
        return;
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'RollCall — IIIT Bhopal Attendance Platform';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('75% Attendance Tracker');
      sheet.columns = [
        { header: 'Scholar ID', key: 'scholarId', width: 16 },
        { header: 'Student Name', key: 'name', width: 26 },
        { header: 'IIIT Bhopal Email', key: 'email', width: 32 },
        { header: 'Attended', key: 'attended', width: 12 },
        { header: 'Total Classes', key: 'total', width: 14 },
        { header: 'Attendance %', key: 'pct', width: 15 },
        { header: '75% Standing', key: 'standing', width: 26 },
      ];

      const scopeLabel = tracker.selectedCourseCode || 'All Assigned Subjects';
      sheet.insertRow(1, [`IIIT Bhopal Attendance Tracker — ${sanitizeExcelCell(scopeLabel)}`]);
      sheet.insertRow(2, [
        `Faculty: ${sanitizeExcelCell(body.teacherName || 'Professor')} | Threshold: ${tracker.threshold}% | Below 75%: ${tracker.summary.belowThresholdCount} of ${tracker.summary.totalStudents} students`,
      ]);
      sheet.insertRow(3, []);

      sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
      sheet.getRow(2).font = { size: 10, color: { argb: 'FF475569' } };

      const headerRow = sheet.getRow(4);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E40AF' },
      };

      for (const stu of tracker.students.slice(0, 1000)) {
        const added = sheet.addRow({
          scholarId: sanitizeExcelCell(stu.scholarId),
          name: sanitizeExcelCell(stu.name),
          email: sanitizeExcelCell(stu.email),
          attended: stu.attended,
          total: stu.total,
          pct: `${stu.percentage.toFixed(1)}%`,
          standing: stu.belowThreshold
            ? `Below 75% (Need ${stu.classesNeededFor75})`
            : 'On Track (>= 75%)',
        });
        const standingCell = added.getCell('standing');
        standingCell.font = stu.belowThreshold
          ? { bold: true, color: { argb: 'FFB91C1C' } }
          : { bold: true, color: { argb: 'FF047857' } };
      }

      const suffix = (tracker.selectedCourseCode || 'ASSIGNED').replace(/[^A-Z0-9_-]/gi, '');
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="attendance-tracker-${suffix}.xlsx"`
      );
      const buffer = await workbook.xlsx.writeBuffer();
      res.send(Buffer.from(buffer));
    } catch {
      res.status(500).json({ error: 'Unable to generate Excel tracker report.' });
    }
  });

  return router;
}
