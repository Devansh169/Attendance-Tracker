import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import QRCode from 'qrcode';
import type {
  AssignedSubject,
  AttendanceRecord,
  AttendanceSession,
  AuditLogEntry,
  LinkedSpreadsheetItem,
  LinkedSpreadsheetsState,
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
} from '../../shared/types.ts';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase.ts';
import { formatTimeShort } from './api.ts';

export const ATTENDANCE_THRESHOLD = 75;
export const QR_ROTATION_SECONDS = 30;
export const DEVANSH_SCHOLAR_ID = '26U020013';
export const DEVANSH_NAME = 'Devansh';
export const DEVANSH_EMAIL = '26U020013@iiitbhopal.ac.in';

export interface RosterStudentDoc {
  scholarId: string;
  name: string;
  email: string;
  department: string;
  ownerUid: string;
}

export interface FirestoreSessionDoc {
  sessionId: string;
  courseCode: string;
  subject: string;
  room: string;
  teacherUid: string;
  teacherName: string;
  startTime: string;
  endTime: string;
  tokenIssuedAt: string;
  tokenExpiresAt: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  status: 'active' | 'ended';
}

export interface FirestorePrivateQrDoc {
  teacherUid: string;
  token: string;
  tokenHash: string;
  tokenIssuedAt: string;
  tokenExpiresAt: string;
  tokenExpiresAtTs?: Timestamp;
}

export interface FirestoreAttendanceDoc {
  scholarId: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  sessionId: string;
  courseCode: string;
  subject: string;
  room: string;
  teacherUid: string;
  teacherName: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  submittedTokenHash: string;
  status: 'Accepted';
  time: string;
}

export interface FirestoreAuditLogDoc {
  id: string;
  sessionId: string;
  teacherUid: string;
  studentUid: string;
  scholarId: string;
  studentName: string;
  email: string;
  subject: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  browser: string;
  status: 'Accepted' | 'Rejected';
  reason: string;
  time: string;
}

export const DEFAULT_ASSIGNED_SUBJECTS: AssignedSubject[] = [
  { courseCode: 'CS301', subject: 'Data Structures & Algorithms' },
  { courseCode: 'CS304', subject: 'Operating Systems' },
];

export const DEFAULT_DUMMY_ROSTER: Array<{
  scholarId: string;
  name: string;
  email: string;
  department: string;
}> = [
  { scholarId: '26U020001', name: 'Rahul Verma', email: '26U020001@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020002', name: 'Ananya Iyer', email: '26U020002@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020003', name: 'Kabir Mehta', email: '26U020003@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020004', name: 'Priya Menon', email: '26U020004@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020005', name: 'Rohan Kulkarni', email: '26U020005@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020006', name: 'Sneha Deshmukh', email: '26U020006@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020007', name: 'Vikram Singh', email: '26U020007@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020008', name: 'Diya Chatterjee', email: '26U020008@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020009', name: 'Arjun Reddy', email: '26U020009@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020010', name: 'Neha Gupta', email: '26U020010@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: '26U020011', name: 'Siddharth Joshi', email: '26U020011@iiitbhopal.ac.in', department: 'B.Tech CSE · Batch 02' },
  { scholarId: DEVANSH_SCHOLAR_ID, name: DEVANSH_NAME, email: DEVANSH_EMAIL, department: 'B.Tech CSE · Batch 02' },
];

export function isBootstrapAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
}

export function generateSessionId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateRotatingToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789_-';
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateAuditLogId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `aud_${hex}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function detectBrowserLabel(): string {
  const ua = navigator.userAgent || '';
  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Chrome/')
    ? 'Chrome'
    : ua.includes('Firefox/')
    ? 'Firefox'
    : ua.includes('Safari/')
    ? 'Safari'
    : 'Browser';
  const os = ua.includes('Android')
    ? 'Android'
    : ua.includes('iPhone') || ua.includes('iPad')
    ? 'iOS'
    : ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Mac OS')
    ? 'macOS'
    : 'Linux';
  return `${browser} · ${os}`;
}

export function calcClassesNeededFor75(attended: number, total: number): number {
  if (total === 0) return 0;
  if ((attended / total) * 100 >= ATTENDANCE_THRESHOLD) return 0;
  return Math.max(0, Math.ceil(3 * total - 4 * attended));
}

export function calcSafeSkips(attended: number, total: number): number {
  if (total === 0) return 0;
  if ((attended / total) * 100 < ATTENDANCE_THRESHOLD) return 0;
  return Math.max(0, Math.floor((4 * attended - 3 * total) / 3));
}

function resolveBrowserQrOrigin(customBaseUrl?: string): {
  origin: string;
  isDevPreviewOrigin: boolean;
  suggestedSharedOrigin?: string;
} {
  if (customBaseUrl && customBaseUrl.trim().length > 0) {
    try {
      const parsed = new URL(customBaseUrl.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const isDev = parsed.origin.includes('://ais-dev-');
        return {
          origin: parsed.origin,
          isDevPreviewOrigin: isDev,
          suggestedSharedOrigin: isDev
            ? parsed.origin.replace('://ais-dev-', '://ais-pre-')
            : undefined,
        };
      }
    } catch {
      // Fall back to window.location.origin
    }
  }

  const origin = window.location.origin;
  if (window.location.hostname.startsWith('ais-dev-')) {
    const shared = origin.replace('://ais-dev-', '://ais-pre-');
    return {
      origin: shared,
      isDevPreviewOrigin: true,
      suggestedSharedOrigin: shared,
    };
  }
  return {
    origin,
    isDevPreviewOrigin: false,
  };
}

export async function buildQrPayload(
  session: FirestoreSessionDoc,
  privateQr: FirestorePrivateQrDoc,
  customBaseUrl?: string
): Promise<QrPayloadResponse> {
  const originInfo = resolveBrowserQrOrigin(customBaseUrl);
  const attendanceUrl = `${originInfo.origin}/attendance?session=${encodeURIComponent(
    session.sessionId
  )}&token=${encodeURIComponent(privateQr.token)}`;

  const qrDataUrl = await QRCode.toDataURL(attendanceUrl, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const secondsRemaining =
    session.status === 'active'
      ? Math.max(
          0,
          Math.ceil((new Date(privateQr.tokenExpiresAt).getTime() - Date.now()) / 1000)
        )
      : 0;

  return {
    sessionId: session.sessionId,
    token: privateQr.token,
    tokenIssuedAt: privateQr.tokenIssuedAt,
    tokenExpiresAt: privateQr.tokenExpiresAt,
    secondsRemaining,
    rotationIntervalSeconds: QR_ROTATION_SECONDS,
    attendanceUrl,
    resolvedOrigin: originInfo.origin,
    isDevPreviewOrigin: originInfo.isDevPreviewOrigin,
    suggestedSharedOrigin: originInfo.suggestedSharedOrigin,
    qrDataUrl,
    sessionStatus: session.status,
  };
}

// ============================================================================
// USER PROFILES & ROLE HYDRATION
// ============================================================================

export async function getUserProfile(uid: string): Promise<User | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    const createdAtIso =
      d.createdAt instanceof Timestamp
        ? d.createdAt.toDate().toISOString()
        : new Date().toISOString();
    return {
      uid: String(d.uid || uid),
      name: String(d.name || 'RollCall User'),
      email: String(d.email || ''),
      role: (d.role === 'teacher' ? 'teacher' : 'student') as UserRole,
      scholarId: typeof d.scholarId === 'string' && d.scholarId ? d.scholarId : undefined,
      rollNumber: typeof d.scholarId === 'string' && d.scholarId ? d.scholarId : undefined,
      department: String(d.department || 'IIIT Bhopal'),
      assignedSubjects: Array.isArray(d.assignedSubjects) ? d.assignedSubjects : [],
      createdAt: createdAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function checkFacultyAllowlist(
  email: string
): Promise<{ allowed: boolean; assignedSubjects?: AssignedSubject[]; name?: string }> {
  if (isBootstrapAdminEmail(email)) {
    return { allowed: true, assignedSubjects: DEFAULT_ASSIGNED_SUBJECTS };
  }
  const normalized = email.trim().toLowerCase();
  const path = `facultyAllowlist/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'facultyAllowlist', normalized));
    if (!snap.exists()) return { allowed: false };
    const d = snap.data();
    return {
      allowed: true,
      name: typeof d.name === 'string' ? d.name : undefined,
      assignedSubjects: Array.isArray(d.assignedSubjects) ? d.assignedSubjects : [],
    };
  } catch {
    return { allowed: false };
  }
}

export async function createUserProfile(
  fbUser: FirebaseUser,
  input: {
    name: string;
    role: UserRole;
    scholarId?: string;
    department: string;
    assignedSubjects?: AssignedSubject[];
  }
): Promise<User> {
  const path = `users/${fbUser.uid}`;
  const cleanName = input.name.trim().slice(0, 80);
  const cleanEmail = (fbUser.email || '').trim().toLowerCase();
  const cleanScholarId =
    input.role === 'student'
      ? (input.scholarId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24)
      : '';
  const cleanDept = input.department.trim().slice(0, 100) || 'IIIT Bhopal';
  const cleanSubjects: AssignedSubject[] =
    input.role === 'teacher'
      ? (input.assignedSubjects && input.assignedSubjects.length > 0
          ? input.assignedSubjects
          : DEFAULT_ASSIGNED_SUBJECTS
        ).map((s) => ({
          courseCode: s.courseCode.trim().toUpperCase().slice(0, 20),
          subject: s.subject.trim().slice(0, 100),
        }))
      : [];

  try {
    await setDoc(doc(db, 'users', fbUser.uid), {
      uid: fbUser.uid,
      name: cleanName.length >= 2 ? cleanName : 'RollCall User',
      email: cleanEmail,
      role: input.role,
      scholarId: cleanScholarId,
      department: cleanDept.length >= 2 ? cleanDept : 'IIIT Bhopal',
      assignedSubjects: cleanSubjects,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: fbUser.uid,
      name: cleanName.length >= 2 ? cleanName : 'RollCall User',
      email: cleanEmail,
      role: input.role,
      scholarId: cleanScholarId || undefined,
      rollNumber: cleanScholarId || undefined,
      department: cleanDept,
      assignedSubjects: cleanSubjects,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ============================================================================
// DUMMY SEEDING & EASY REAL-DATA REPLACEMENT
// ============================================================================

export async function seedDummyFirestoreData(teacher: User): Promise<{
  rosterCount: number;
  sessionsCount: number;
}> {
  const now = Date.now();
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const campusLat = 23.2167;
  const campusLng = 77.4084;

  // 1. Seed 12 IIIT Bhopal students (including Devansh 26U020013)
  try {
    const batch = writeBatch(db);
    for (const stu of DEFAULT_DUMMY_ROSTER) {
      const ref = doc(db, 'roster', stu.scholarId);
      batch.set(ref, {
        scholarId: stu.scholarId,
        name: stu.name,
        email: stu.email,
        department: stu.department,
        ownerUid: teacher.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'roster');
  }

  // 2. Seed active + historical sessions for the professor's assigned subjects
  const subj1 = teacher.assignedSubjects?.[0] ?? DEFAULT_ASSIGNED_SUBJECTS[0];
  const subj2 = teacher.assignedSubjects?.[1] ?? DEFAULT_ASSIGNED_SUBJECTS[1];

  const activeStart = new Date(now - 8 * minute).toISOString();
  const activeEnd = new Date(now + 50 * minute).toISOString();
  const tokenIssued = new Date(now).toISOString();
  const tokenExpiresMs = now + QR_ROTATION_SECONDS * 1000;
  const tokenExpires = new Date(tokenExpiresMs).toISOString();

  const seedSessions: Array<Omit<FirestoreSessionDoc, 'teacherUid' | 'teacherName'>> = [
    {
      sessionId: 'A73HKL91',
      courseCode: subj1.courseCode,
      subject: subj1.subject,
      room: 'NTB-204 · IIIT Bhopal',
      startTime: activeStart,
      endTime: activeEnd,
      tokenIssuedAt: tokenIssued,
      tokenExpiresAt: tokenExpires,
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'active',
    },
    {
      sessionId: 'DSA101K2',
      courseCode: subj1.courseCode,
      subject: subj1.subject,
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 2 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 2 * day - hour).toISOString(),
      tokenIssuedAt: new Date(now - 2 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 2 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DSA102P9',
      courseCode: subj1.courseCode,
      subject: subj1.subject,
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 4 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 4 * day - hour).toISOString(),
      tokenIssuedAt: new Date(now - 4 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 4 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DSA103M4',
      courseCode: subj1.courseCode,
      subject: subj1.subject,
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 6 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 6 * day - hour).toISOString(),
      tokenIssuedAt: new Date(now - 6 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 6 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'M49PQR22',
      courseCode: subj2.courseCode,
      subject: subj2.subject,
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 1 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 1 * day - 2 * hour).toISOString(),
      tokenIssuedAt: new Date(now - 1 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 1 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS202W11',
      courseCode: subj2.courseCode,
      subject: subj2.subject,
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 3 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 3 * day - 2 * hour).toISOString(),
      tokenIssuedAt: new Date(now - 3 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 3 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS203R77',
      courseCode: subj2.courseCode,
      subject: subj2.subject,
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 5 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 5 * day - 2 * hour).toISOString(),
      tokenIssuedAt: new Date(now - 5 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 5 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS204T52',
      courseCode: subj2.courseCode,
      subject: subj2.subject,
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 7 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 7 * day - 2 * hour).toISOString(),
      tokenIssuedAt: new Date(now - 7 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 7 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
  ];

  // Create session parent documents first
  try {
    const sessBatch = writeBatch(db);
    for (const s of seedSessions) {
      sessBatch.set(doc(db, 'sessions', s.sessionId), {
        ...s,
        teacherUid: teacher.uid,
        teacherName: teacher.name,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await sessBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sessions');
  }

  // Create private/qr document for active session A73HKL91
  const liveToken = generateRotatingToken();
  const liveTokenHash = await sha256Hex(`A73HKL91:${liveToken}`);
  try {
    await setDoc(doc(db, 'sessions', 'A73HKL91', 'private', 'qr'), {
      teacherUid: teacher.uid,
      token: liveToken,
      tokenHash: liveTokenHash,
      tokenIssuedAt: tokenIssued,
      tokenExpiresAt: tokenExpires,
      tokenExpiresAtTs: Timestamp.fromMillis(tokenExpiresMs),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'sessions/A73HKL91/private/qr');
  }

  // 3. Seed realistic attendance patterns (Devansh 26U020013 gets realistic data across subjects)
  const attendanceMap: Record<string, string[]> = {
    '26U020001': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    '26U020002': ['DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    '26U020003': ['DSA101K2', 'DSA103M4', 'M49PQR22', 'OS203R77'],
    '26U020004': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    '26U020005': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS204T52'],
    '26U020006': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    '26U020007': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'M49PQR22', 'OS202W11'],
    '26U020008': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77'],
    '26U020009': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    '26U020010': ['DSA101K2', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS204T52'],
    '26U020011': ['A73HKL91', 'DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52'],
    [DEVANSH_SCHOLAR_ID]: ['DSA101K2', 'DSA102P9', 'DSA103M4', 'M49PQR22', 'OS203R77'],
  };

  const sessionLookup = new Map(seedSessions.map((s) => [s.sessionId, s]));
  const rosterLookup = new Map(DEFAULT_DUMMY_ROSTER.map((r) => [r.scholarId, r]));

  try {
    const attBatch = writeBatch(db);
    let idx = 0;
    for (const [scholarId, sids] of Object.entries(attendanceMap)) {
      const stu = rosterLookup.get(scholarId);
      if (!stu) continue;
      // Tie Devansh's seeded records to the admin's UID so Student Preview shows Devansh's real stats!
      const studentUid =
        scholarId === DEVANSH_SCHOLAR_ID ? teacher.uid : `seed_${scholarId}`;
      for (const sid of sids) {
        const s = sessionLookup.get(sid);
        if (!s) continue;
        idx += 1;
        const t = new Date(
          new Date(s.startTime).getTime() + ((idx % 6) + 1) * 45 * 1000
        ).toISOString();
        const dist = Math.round((4.2 + (idx % 12) * 1.1) * 10) / 10;
        attBatch.set(doc(db, 'sessions', sid, 'attendance', scholarId), {
          scholarId,
          studentUid,
          studentName: stu.name,
          studentEmail: stu.email,
          sessionId: sid,
          courseCode: s.courseCode,
          subject: s.subject,
          room: s.room,
          teacherUid: teacher.uid,
          teacherName: teacher.name,
          latitude: Number((campusLat + 0.00003).toFixed(6)),
          longitude: Number((campusLng + 0.00002).toFixed(6)),
          distanceMeters: dist,
          submittedTokenHash: liveTokenHash,
          status: 'Accepted',
          time: t,
          createdAt: serverTimestamp(),
        });

        if (sid === 'A73HKL91') {
          const logId = `aud_live_${scholarId}`;
          attBatch.set(doc(db, 'sessions', sid, 'auditLogs', logId), {
            id: logId,
            sessionId: sid,
            teacherUid: teacher.uid,
            studentUid,
            scholarId,
            studentName: stu.name,
            email: stu.email,
            subject: s.subject,
            latitude: Number((campusLat + 0.00003).toFixed(6)),
            longitude: Number((campusLng + 0.00002).toFixed(6)),
            distanceMeters: dist,
            browser: 'Chrome · Android',
            status: 'Accepted',
            reason: `All checks passed (${dist} m · verified QR & 20 m geofence)`,
            time: t,
            createdAt: serverTimestamp(),
          });
        }
      }
    }

    // Add 2 rejected audit logs on A73HKL91 for realism
    const kabir = rosterLookup.get('26U020003')!;
    const devansh = rosterLookup.get(DEVANSH_SCHOLAR_ID)!;
    attBatch.set(doc(db, 'sessions', 'A73HKL91', 'auditLogs', 'aud_rej_001'), {
      id: 'aud_rej_001',
      sessionId: 'A73HKL91',
      teacherUid: teacher.uid,
      studentUid: 'seed_26U020003',
      scholarId: kabir.scholarId,
      studentName: kabir.name,
      email: kabir.email,
      subject: subj1.subject,
      latitude: 23.2181,
      longitude: 77.4092,
      distanceMeters: 175.4,
      browser: 'Chrome · Android',
      status: 'Rejected',
      reason: 'GPS distance 175.4 m exceeds allowed 20 m classroom radius',
      time: new Date(now - 3 * minute).toISOString(),
      createdAt: serverTimestamp(),
    });
    attBatch.set(doc(db, 'sessions', 'A73HKL91', 'auditLogs', 'aud_rej_002'), {
      id: 'aud_rej_002',
      sessionId: 'A73HKL91',
      teacherUid: teacher.uid,
      studentUid: teacher.uid,
      scholarId: devansh.scholarId,
      studentName: devansh.name,
      email: devansh.email,
      subject: subj1.subject,
      latitude: Number((campusLat + 0.00002).toFixed(6)),
      longitude: Number((campusLng + 0.00001).toFixed(6)),
      distanceMeters: 4.5,
      browser: 'Safari · iOS',
      status: 'Rejected',
      reason: 'Dynamic QR token expired (30-second window elapsed)',
      time: new Date(now - 1 * minute).toISOString(),
      createdAt: serverTimestamp(),
    });

    await attBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sessions/*/attendance');
  }

  return {
    rosterCount: DEFAULT_DUMMY_ROSTER.length,
    sessionsCount: seedSessions.length,
  };
}

export async function replaceRosterStudents(
  ownerUid: string,
  isAdmin: boolean,
  students: Array<{ scholarId: string; name: string; email: string; department: string }>
): Promise<number> {
  if (students.length === 0) {
    throw new Error('Provide at least one valid student row before replacing the roster.');
  }
  try {
    // Delete existing roster entries owned by this professor (or all if admin)
    const q = isAdmin
      ? query(collection(db, 'roster'))
      : query(collection(db, 'roster'), where('ownerUid', '==', ownerUid));
    const existingSnap = await getDocs(q);

    // Process in chunks of 400 to stay under Firestore 500-op batch limit
    const existingDocs = existingSnap.docs;
    for (let i = 0; i < existingDocs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of existingDocs.slice(i, i + 400)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }

    const deduped = new Map<
      string,
      { scholarId: string; name: string; email: string; department: string }
    >();
    for (const row of students) {
      const cleanId = row.scholarId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
      const cleanName = row.name.trim().slice(0, 80);
      const cleanEmail =
        row.email.trim().toLowerCase().slice(0, 120) ||
        `${cleanId}@iiitbhopal.ac.in`.toLowerCase();
      const cleanDept = row.department.trim().slice(0, 100) || 'B.Tech CSE · IIIT Bhopal';
      if (cleanId.length >= 4 && cleanName.length >= 2 && cleanEmail.length >= 5) {
        deduped.set(cleanId, {
          scholarId: cleanId,
          name: cleanName,
          email: cleanEmail,
          department: cleanDept,
        });
      }
    }

    const validRows = Array.from(deduped.values());
    if (validRows.length === 0) {
      throw new Error('No valid rows found. Format each line as: ScholarID, Name, Email, Department');
    }

    for (let i = 0; i < validRows.length; i += 400) {
      const batch = writeBatch(db);
      for (const row of validRows.slice(i, i + 400)) {
        batch.set(doc(db, 'roster', row.scholarId), {
          ...row,
          ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return validRows.length;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No valid rows')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'roster');
  }
}

export async function clearTeacherSessions(teacherUid: string): Promise<number> {
  try {
    const q = query(collection(db, 'sessions'), where('teacherUid', '==', teacherUid));
    const snap = await getDocs(q);
    let count = 0;

    for (const sessDoc of snap.docs) {
      const sid = sessDoc.id;
      const [attSnap, logSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'sessions', sid, 'attendance'), where('teacherUid', '==', teacherUid))
        ),
        getDocs(
          query(collection(db, 'sessions', sid, 'auditLogs'), where('teacherUid', '==', teacherUid))
        ),
      ]);

      const batch = writeBatch(db);
      attSnap.docs.forEach((d) => batch.delete(d.ref));
      logSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(doc(db, 'sessions', sid, 'private', 'qr'));
      batch.delete(sessDoc.ref);
      await batch.commit();
      count += 1;
    }

    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'sessions');
  }
}

// ============================================================================
// REAL-TIME SUBSCRIPTIONS & SESSION MANAGEMENT
// ============================================================================

export function subscribeToRoster(
  user: User,
  onData: (students: RosterStudentDoc[]) => void
): Unsubscribe {
  const isAdmin = isBootstrapAdminEmail(user.email);
  const q = isAdmin
    ? query(collection(db, 'roster'))
    : query(collection(db, 'roster'), where('ownerUid', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as RosterStudentDoc)
        .sort((a, b) => a.scholarId.localeCompare(b.scholarId));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'roster');
    }
  );
}

export function subscribeToTeacherSessions(
  teacherUid: string,
  onData: (sessions: FirestoreSessionDoc[]) => void
): Unsubscribe {
  const q = query(collection(db, 'sessions'), where('teacherUid', '==', teacherUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as FirestoreSessionDoc)
        .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'sessions');
    }
  );
}

export function subscribeToStudentSessions(
  onData: (sessions: FirestoreSessionDoc[]) => void
): Unsubscribe {
  const q = query(collection(db, 'sessions'), where('status', 'in', ['active', 'ended']));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as FirestoreSessionDoc)
        .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'sessions');
    }
  );
}

export function subscribeToSessionAttendanceForTeacher(
  sessionId: string,
  teacherUid: string,
  isAdmin: boolean,
  onData: (records: FirestoreAttendanceDoc[]) => void
): Unsubscribe {
  const path = `sessions/${sessionId}/attendance`;
  const q = isAdmin
    ? query(collection(db, 'sessions', sessionId, 'attendance'))
    : query(
        collection(db, 'sessions', sessionId, 'attendance'),
        where('teacherUid', '==', teacherUid)
      );

  return onSnapshot(
    q,
    (snap) => {
      const records = snap.docs
        .map((d) => d.data() as FirestoreAttendanceDoc)
        .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
      onData(records);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToSessionAuditLogsForTeacher(
  sessionId: string,
  teacherUid: string,
  isAdmin: boolean,
  onData: (logs: FirestoreAuditLogDoc[]) => void
): Unsubscribe {
  const path = `sessions/${sessionId}/auditLogs`;
  const q = isAdmin
    ? query(collection(db, 'sessions', sessionId, 'auditLogs'))
    : query(
        collection(db, 'sessions', sessionId, 'auditLogs'),
        where('teacherUid', '==', teacherUid)
      );

  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs
        .map((d) => d.data() as FirestoreAuditLogDoc)
        .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
      onData(logs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function getSessionPrivateQr(
  sessionId: string
): Promise<FirestorePrivateQrDoc | null> {
  const path = `sessions/${sessionId}/private/qr`;
  try {
    const snap = await getDoc(doc(db, 'sessions', sessionId, 'private', 'qr'));
    if (!snap.exists()) return null;
    return snap.data() as FirestorePrivateQrDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createAttendanceSession(
  teacher: User,
  payload: {
    courseCode: string;
    subject: string;
    room: string;
    durationMinutes: number;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  }
): Promise<{ session: FirestoreSessionDoc; privateQr: FirestorePrivateQrDoc }> {
  const sessionId = generateSessionId();
  const now = Date.now();
  const clampedDuration = Math.max(1, Math.min(240, Math.round(payload.durationMinutes || 15)));
  const clampedRadius = Math.max(5, Math.min(500, Math.round(payload.radiusMeters || 20)));
  const startTime = new Date(now).toISOString();
  const endTime = new Date(now + clampedDuration * 60 * 1000).toISOString();

  const token = generateRotatingToken();
  const tokenHash = await sha256Hex(`${sessionId}:${token}`);
  const tokenIssuedAt = startTime;
  const tokenExpiresMs = now + QR_ROTATION_SECONDS * 1000;
  const tokenExpiresAt = new Date(tokenExpiresMs).toISOString();

  const sessionDoc: FirestoreSessionDoc = {
    sessionId,
    courseCode: payload.courseCode.trim().toUpperCase().slice(0, 20),
    subject: payload.subject.trim().slice(0, 120),
    room: payload.room.trim().slice(0, 80) || 'IIIT Bhopal Classroom',
    teacherUid: teacher.uid,
    teacherName: teacher.name,
    startTime,
    endTime,
    tokenIssuedAt,
    tokenExpiresAt,
    latitude: Number(payload.latitude.toFixed(6)),
    longitude: Number(payload.longitude.toFixed(6)),
    radiusMeters: clampedRadius,
    status: 'active',
  };

  // Write session parent document first (private/qr rule checks exists(sessions/{sessionId}))
  try {
    await setDoc(doc(db, 'sessions', sessionId), {
      ...sessionDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sessions/${sessionId}`);
  }

  const privateQr: FirestorePrivateQrDoc = {
    teacherUid: teacher.uid,
    token,
    tokenHash,
    tokenIssuedAt,
    tokenExpiresAt,
    tokenExpiresAtTs: Timestamp.fromMillis(tokenExpiresMs),
  };

  try {
    await setDoc(doc(db, 'sessions', sessionId, 'private', 'qr'), {
      ...privateQr,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sessions/${sessionId}/private/qr`);
  }

  return { session: sessionDoc, privateQr };
}

export async function rotateSessionQrToken(
  sessionId: string,
  teacherUid: string
): Promise<FirestorePrivateQrDoc> {
  const now = Date.now();
  const token = generateRotatingToken();
  const tokenHash = await sha256Hex(`${sessionId}:${token}`);
  const tokenIssuedAt = new Date(now).toISOString();
  const tokenExpiresMs = now + QR_ROTATION_SECONDS * 1000;
  const tokenExpiresAt = new Date(tokenExpiresMs).toISOString();

  const qrRef = doc(db, 'sessions', sessionId, 'private', 'qr');
  const sessRef = doc(db, 'sessions', sessionId);

  try {
    const existingQr = await getDoc(qrRef);
    if (existingQr.exists()) {
      await updateDoc(qrRef, {
        token,
        tokenHash,
        tokenIssuedAt,
        tokenExpiresAt,
        tokenExpiresAtTs: Timestamp.fromMillis(tokenExpiresMs),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(qrRef, {
        teacherUid,
        token,
        tokenHash,
        tokenIssuedAt,
        tokenExpiresAt,
        tokenExpiresAtTs: Timestamp.fromMillis(tokenExpiresMs),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(sessRef, {
      tokenIssuedAt,
      tokenExpiresAt,
      updatedAt: serverTimestamp(),
    });

    return {
      teacherUid,
      token,
      tokenHash,
      tokenIssuedAt,
      tokenExpiresAt,
      tokenExpiresAtTs: Timestamp.fromMillis(tokenExpiresMs),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${sessionId}/private/qr`);
  }
}

export async function endAttendanceSession(sessionId: string): Promise<void> {
  const path = `sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'sessions', sessionId), {
      status: 'ended',
      endTime: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// STUDENT CHECK-IN (5-POINT VERIFICATION + FIRESTORE RULE ENFORCEMENT)
// ============================================================================

export async function submitStudentAttendance(
  student: User,
  payload: {
    sessionId: string;
    token: string;
    latitude: number;
    longitude: number;
  }
): Promise<MarkAttendanceResponse> {
  const sessionId = payload.sessionId.trim().toUpperCase();
  const token = payload.token.trim();
  const scholarId = (student.scholarId || student.rollNumber || '').trim().toUpperCase();
  if (!scholarId || !/^[A-Z0-9]{4,24}$/.test(scholarId)) {
    throw new Error('Your student profile requires a valid Scholar ID (e.g. 26U020013) before checking in.');
  }

  let sessionSnap;
  try {
    sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sessions/${sessionId}`);
  }

  if (!sessionSnap.exists()) {
    throw new Error(`Attendance session "${sessionId}" does not exist.`);
  }
  const session = sessionSnap.data() as FirestoreSessionDoc;

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const startMs = new Date(session.startTime).getTime();
  const endMs = new Date(session.endTime).getTime();

  const isSessionActive = session.status === 'active' && now <= endMs;
  const isWithinTimeWindow = now >= startMs - 60_000 && now <= endMs;

  const distanceMeters = calculateDistanceMeters(
    payload.latitude,
    payload.longitude,
    session.latitude,
    session.longitude
  );
  const isWithinGeofence = distanceMeters <= session.radiusMeters;

  // Check duplicate submission for this student in this session
  let existingRecord: FirestoreAttendanceDoc | null = null;
  try {
    const dupQuery = query(
      collection(db, 'sessions', sessionId, 'attendance'),
      where('studentUid', '==', student.uid)
    );
    const dupSnap = await getDocs(dupQuery);
    const matched = dupSnap.docs.find((d) => d.id === scholarId || d.data().scholarId === scholarId);
    if (matched) {
      existingRecord = matched.data() as FirestoreAttendanceDoc;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `sessions/${sessionId}/attendance`);
  }
  const isNotDuplicate = !existingRecord;

  const submittedTokenHash = await sha256Hex(`${sessionId}:${token}`);

  // If bootstrap admin is previewing Student View, manually verify private/qr so admin can test expired/wrong QR too
  let tokenValid = true;
  let tokenFailureReason = 'QR token does not match current rotated code — please scan the latest QR';

  if (isBootstrapAdminEmail(student.email)) {
    const qrSnap = await getDoc(doc(db, 'sessions', sessionId, 'private', 'qr'));
    if (!qrSnap.exists()) {
      tokenValid = false;
      tokenFailureReason = 'Session QR code is no longer active';
    } else {
      const qrData = qrSnap.data() as FirestorePrivateQrDoc;
      if (qrData.tokenHash !== submittedTokenHash) {
        tokenValid = false;
        tokenFailureReason = 'QR token does not match current rotated code — please scan the latest QR';
      } else if (now > new Date(qrData.tokenExpiresAt).getTime()) {
        tokenValid = false;
        tokenFailureReason = 'QR token expired (>30s elapsed) — please scan the refreshed QR';
      }
    }
  }

  let writtenRecord: AttendanceRecord | undefined;
  const preliminaryPassed =
    isSessionActive && isWithinTimeWindow && isWithinGeofence && isNotDuplicate && tokenValid;

  if (preliminaryPassed) {
    const attDoc: FirestoreAttendanceDoc = {
      scholarId,
      studentUid: student.uid,
      studentName: student.name,
      studentEmail: student.email,
      sessionId: session.sessionId,
      courseCode: session.courseCode,
      subject: session.subject,
      room: session.room,
      teacherUid: session.teacherUid,
      teacherName: session.teacherName,
      latitude: Math.round(payload.latitude * 1000000) / 1000000,
      longitude: Math.round(payload.longitude * 1000000) / 1000000,
      distanceMeters,
      submittedTokenHash,
      status: 'Accepted',
      time: nowIso,
    };

    try {
      await setDoc(doc(db, 'sessions', sessionId, 'attendance', scholarId), {
        ...attDoc,
        createdAt: serverTimestamp(),
      });
      writtenRecord = {
        id: `att_${sessionId}_${scholarId}`,
        studentId: student.uid,
        studentName: student.name,
        studentEmail: student.email,
        scholarId,
        rollNumber: scholarId,
        sessionId,
        time: nowIso,
        latitude: attDoc.latitude,
        longitude: attDoc.longitude,
        distanceMeters,
        status: 'Accepted',
      };
    } catch (err) {
      // Firestore Security Rules rejected the create — most commonly mismatched or expired 30s QR tokenHash!
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('insufficient')) {
        tokenValid = false;
        tokenFailureReason =
          'QR token rejected by Firestore Security Rules (invalid or >30s expired) — please scan the latest QR';
      } else {
        handleFirestoreError(err, OperationType.CREATE, `sessions/${sessionId}/attendance/${scholarId}`);
      }
    }
  }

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
        ? `${formatTimeShort(nowIso)} is inside ${formatTimeShort(
            session.startTime
          )} – ${formatTimeShort(session.endTime)}`
        : `${formatTimeShort(nowIso)} is outside session window (closed ${formatTimeShort(
            session.endTime
          )})`,
    },
    {
      check: 'Dynamic QR Token (30s)',
      passed: tokenValid,
      detail: tokenValid
        ? 'Verified cryptographically against isolated Firestore QR hash'
        : tokenFailureReason,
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
        : `Attendance already recorded at ${formatTimeShort(existingRecord!.time)}`,
    },
  ];

  const failedCheck = checks.find((c) => !c.passed);
  const accepted = !failedCheck && Boolean(writtenRecord);
  const reason = accepted
    ? `All checks passed (${distanceMeters} m · ${formatTimeShort(nowIso)})`
    : `${failedCheck!.check}: ${failedCheck!.detail}`;

  const logId = generateAuditLogId();
  const auditEntry: AuditLogEntry = {
    id: logId,
    studentId: student.uid,
    studentName: student.name,
    email: student.email,
    scholarId,
    rollNumber: scholarId,
    time: nowIso,
    latitude: Math.round(payload.latitude * 1000000) / 1000000,
    longitude: Math.round(payload.longitude * 1000000) / 1000000,
    distanceMeters,
    browser: detectBrowserLabel(),
    ip: 'Cloud Firestore',
    sessionId: session.sessionId,
    subject: session.subject,
    status: accepted ? 'Accepted' : 'Rejected',
    reason,
  };

  try {
    await setDoc(doc(db, 'sessions', sessionId, 'auditLogs', logId), {
      id: logId,
      sessionId: session.sessionId,
      teacherUid: session.teacherUid,
      studentUid: student.uid,
      scholarId,
      studentName: student.name,
      email: student.email,
      subject: session.subject,
      latitude: auditEntry.latitude,
      longitude: auditEntry.longitude,
      distanceMeters,
      browser: auditEntry.browser,
      status: auditEntry.status,
      reason: auditEntry.reason.slice(0, 240),
      time: nowIso,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sessions/${sessionId}/auditLogs/${logId}`);
  }

  return {
    accepted,
    message: accepted
      ? `Attendance confirmed for ${session.courseCode} · ${session.subject}.`
      : `Attendance denied — ${failedCheck!.detail}`,
    record: writtenRecord,
    auditLog: auditEntry,
    checks,
    serverTime: nowIso,
    distanceMeters,
    allowedRadiusMeters: session.radiusMeters,
  };
}

// ============================================================================
// TRACKER, HISTORY & AGGREGATION HELPERS
// ============================================================================

export async function fetchAllTeacherAttendanceAndLogs(
  sessions: FirestoreSessionDoc[],
  teacherUid: string,
  isAdmin: boolean
): Promise<{
  attendanceBySession: Map<string, FirestoreAttendanceDoc[]>;
  allAuditLogs: AuditLogEntry[];
}> {
  const attendanceBySession = new Map<string, FirestoreAttendanceDoc[]>();
  const allAuditLogs: AuditLogEntry[] = [];

  await Promise.all(
    sessions.map(async (s) => {
      const attPath = `sessions/${s.sessionId}/attendance`;
      const logPath = `sessions/${s.sessionId}/auditLogs`;
      try {
        const attQ = isAdmin
          ? query(collection(db, 'sessions', s.sessionId, 'attendance'))
          : query(
              collection(db, 'sessions', s.sessionId, 'attendance'),
              where('teacherUid', '==', teacherUid)
            );
        const logQ = isAdmin
          ? query(collection(db, 'sessions', s.sessionId, 'auditLogs'))
          : query(
              collection(db, 'sessions', s.sessionId, 'auditLogs'),
              where('teacherUid', '==', teacherUid)
            );

        const [attSnap, logSnap] = await Promise.all([getDocs(attQ), getDocs(logQ)]);
        attendanceBySession.set(
          s.sessionId,
          attSnap.docs.map((d) => d.data() as FirestoreAttendanceDoc)
        );
        for (const d of logSnap.docs) {
          const l = d.data() as FirestoreAuditLogDoc;
          allAuditLogs.push({
            id: l.id,
            studentId: l.studentUid,
            studentName: l.studentName,
            email: l.email,
            scholarId: l.scholarId,
            rollNumber: l.scholarId,
            time: l.time,
            latitude: l.latitude,
            longitude: l.longitude,
            distanceMeters: l.distanceMeters,
            browser: l.browser,
            ip: 'Firestore',
            sessionId: l.sessionId,
            subject: l.subject,
            status: l.status,
            reason: l.reason,
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `${attPath} | ${logPath}`);
      }
    })
  );

  allAuditLogs.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  return { attendanceBySession, allAuditLogs };
}

export function buildPublicSession(
  session: FirestoreSessionDoc,
  rosterCount: number,
  records: FirestoreAttendanceDoc[]
): PublicAttendanceSession {
  const presentCount = new Set(records.map((r) => r.scholarId)).size;
  const totalStudents = Math.max(rosterCount, presentCount);
  const absentCount = Math.max(0, totalStudents - presentCount);
  return {
    sessionId: session.sessionId,
    subject: session.subject,
    courseCode: session.courseCode,
    room: session.room,
    startTime: session.startTime,
    endTime: session.endTime,
    teacherId: session.teacherUid,
    teacherName: session.teacherName,
    latitude: session.latitude,
    longitude: session.longitude,
    radiusMeters: session.radiusMeters,
    status: session.status,
    presentCount,
    absentCount,
    totalStudents,
  };
}

export function buildSessionDetail(
  session: FirestoreSessionDoc,
  rosterStudents: RosterStudentDoc[],
  records: FirestoreAttendanceDoc[],
  auditLogs: FirestoreAuditLogDoc[]
): SessionDetailResponse {
  const recordByScholar = new Map(records.map((r) => [r.scholarId, r]));
  const rejectedByScholar = new Map<string, FirestoreAuditLogDoc>();
  for (const log of auditLogs) {
    if (log.status === 'Rejected' && log.scholarId && !rejectedByScholar.has(log.scholarId)) {
      rejectedByScholar.set(log.scholarId, log);
    }
  }

  const seenScholars = new Set<string>();
  const rosterRows: RosterRow[] = [];

  for (const stu of rosterStudents) {
    seenScholars.add(stu.scholarId);
    const rec = recordByScholar.get(stu.scholarId);
    const rej = rejectedByScholar.get(stu.scholarId);
    if (rec) {
      rosterRows.push({
        uid: rec.studentUid,
        name: stu.name,
        email: stu.email,
        scholarId: stu.scholarId,
        rollNumber: stu.scholarId,
        department: stu.department,
        status: 'Present',
        time: rec.time,
        distanceMeters: rec.distanceMeters,
        latitude: rec.latitude,
        longitude: rec.longitude,
      });
    } else if (rej) {
      rosterRows.push({
        uid: rej.studentUid,
        name: stu.name,
        email: stu.email,
        scholarId: stu.scholarId,
        rollNumber: stu.scholarId,
        department: stu.department,
        status: 'Rejected',
        time: rej.time,
        distanceMeters: rej.distanceMeters,
        latitude: rej.latitude,
        longitude: rej.longitude,
        reason: rej.reason,
      });
    } else {
      rosterRows.push({
        uid: stu.scholarId,
        name: stu.name,
        email: stu.email,
        scholarId: stu.scholarId,
        rollNumber: stu.scholarId,
        department: stu.department,
        status: 'Absent',
      });
    }
  }

  // Include any student who checked in via QR even if not yet listed in the roster
  for (const rec of records) {
    if (!seenScholars.has(rec.scholarId)) {
      rosterRows.push({
        uid: rec.studentUid,
        name: rec.studentName,
        email: rec.studentEmail,
        scholarId: rec.scholarId,
        rollNumber: rec.scholarId,
        department: 'IIIT Bhopal',
        status: 'Present',
        time: rec.time,
        distanceMeters: rec.distanceMeters,
        latitude: rec.latitude,
        longitude: rec.longitude,
      });
    }
  }

  rosterRows.sort((a, b) => a.scholarId.localeCompare(b.scholarId));

  const publicSession = buildPublicSession(session, rosterStudents.length, records);

  return {
    session: publicSession,
    roster: rosterRows,
    records: records.map((r) => ({
      id: `att_${r.sessionId}_${r.scholarId}`,
      studentId: r.studentUid,
      studentName: r.studentName,
      studentEmail: r.studentEmail,
      scholarId: r.scholarId,
      rollNumber: r.scholarId,
      sessionId: r.sessionId,
      time: r.time,
      latitude: r.latitude,
      longitude: r.longitude,
      distanceMeters: r.distanceMeters,
      status: 'Accepted',
    })),
    recentRejected: auditLogs
      .filter((l) => l.status === 'Rejected')
      .map((l) => ({
        id: l.id,
        studentId: l.studentUid,
        studentName: l.studentName,
        email: l.email,
        scholarId: l.scholarId,
        rollNumber: l.scholarId,
        time: l.time,
        latitude: l.latitude,
        longitude: l.longitude,
        distanceMeters: l.distanceMeters,
        browser: l.browser,
        ip: 'Firestore',
        sessionId: l.sessionId,
        subject: l.subject,
        status: 'Rejected',
        reason: l.reason,
      })),
  };
}

export function computeTeacherTracker(
  teacher: User,
  rosterStudents: RosterStudentDoc[],
  sessions: FirestoreSessionDoc[],
  attendanceBySession: Map<string, FirestoreAttendanceDoc[]>,
  courseCodeFilter?: string
): TeacherTrackerResponse {
  const acceptedSet = new Set<string>();
  for (const [sid, list] of attendanceBySession.entries()) {
    for (const r of list) {
      acceptedSet.add(`${sid}::${r.scholarId}`);
    }
  }

  const subjectMap = new Map<
    string,
    { courseCode: string; subject: string; sessionIds: string[] }
  >();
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
    .map((v) => ({
      courseCode: v.courseCode,
      subject: v.subject,
      totalSessions: v.sessionIds.length,
    }))
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

  const normalizedFilter =
    courseCodeFilter && courseCodeFilter.trim().length > 0
      ? courseCodeFilter.trim().toUpperCase()
      : null;

  const activeSubjectList = normalizedFilter
    ? Array.from(subjectMap.values()).filter((s) => s.courseCode === normalizedFilter)
    : Array.from(subjectMap.values());

  const studentRows: TeacherTrackerStudentRow[] = rosterStudents.map((stu) => {
    let totalAttended = 0;
    let totalHeld = 0;

    const perSubject = activeSubjectList.map((sub) => {
      const total = sub.sessionIds.length;
      let attended = 0;
      for (const sid of sub.sessionIds) {
        if (acceptedSet.has(`${sid}::${stu.scholarId}`)) {
          attended += 1;
        }
      }
      totalAttended += attended;
      totalHeld += total;
      const pct = total > 0 ? Math.round((attended / total) * 1000) / 10 : 100;
      return {
        courseCode: sub.courseCode,
        subject: sub.subject,
        attended,
        total,
        percentage: pct,
        belowThreshold: total > 0 && pct < ATTENDANCE_THRESHOLD,
      };
    });

    const overallPct =
      totalHeld > 0 ? Math.round((totalAttended / totalHeld) * 1000) / 10 : 100;
    const belowThreshold = totalHeld > 0 && overallPct < ATTENDANCE_THRESHOLD;

    return {
      uid: stu.scholarId,
      scholarId: stu.scholarId,
      name: stu.name,
      email: stu.email,
      department: stu.department,
      attended: totalAttended,
      total: totalHeld,
      percentage: overallPct,
      belowThreshold,
      classesNeededFor75: calcClassesNeededFor75(totalAttended, totalHeld),
      subjects: perSubject,
    };
  });

  studentRows.sort((a, b) => {
    if (a.belowThreshold !== b.belowThreshold) return a.belowThreshold ? -1 : 1;
    return a.percentage - b.percentage;
  });

  const belowCount = studentRows.filter((s) => s.belowThreshold).length;
  const avgPct =
    studentRows.length > 0
      ? Math.round(
          (studentRows.reduce((acc, s) => acc + s.percentage, 0) / studentRows.length) * 10
        ) / 10
      : 0;

  return {
    threshold: ATTENDANCE_THRESHOLD,
    selectedCourseCode: normalizedFilter,
    availableSubjects,
    summary: {
      totalStudents: studentRows.length,
      onTrackCount: studentRows.length - belowCount,
      belowThresholdCount: belowCount,
      averagePercentage: avgPct,
    },
    students: studentRows,
  };
}

export async function fetchStudentHistoryAndTracker(
  student: User,
  allSessions: FirestoreSessionDoc[]
): Promise<{
  history: StudentAttendanceHistoryItem[];
  tracker: StudentTrackerResponse;
}> {
  const isAdmin = isBootstrapAdminEmail(student.email);
  const targetScholarId = (student.scholarId || student.rollNumber || '').trim().toUpperCase();

  const attendedBySession = new Map<string, FirestoreAttendanceDoc>();
  const history: StudentAttendanceHistoryItem[] = [];

  await Promise.all(
    allSessions.map(async (s) => {
      const path = `sessions/${s.sessionId}/attendance`;
      try {
        const q =
          isAdmin && targetScholarId
            ? query(
                collection(db, 'sessions', s.sessionId, 'attendance'),
                where('scholarId', '==', targetScholarId)
              )
            : query(
                collection(db, 'sessions', s.sessionId, 'attendance'),
                where('studentUid', '==', student.uid)
              );
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          const rec = d.data() as FirestoreAttendanceDoc;
          attendedBySession.set(s.sessionId, rec);
          history.push({
            id: `att_${s.sessionId}_${rec.scholarId}`,
            sessionId: s.sessionId,
            subject: s.subject,
            courseCode: s.courseCode,
            room: s.room,
            teacherName: s.teacherName,
            time: rec.time,
            distanceMeters: rec.distanceMeters,
            status: 'Accepted',
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    })
  );

  history.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

  const subjectMap = new Map<
    string,
    { courseCode: string; subject: string; teacherName: string; total: number; attended: number }
  >();

  for (const s of allSessions) {
    const code = s.courseCode.trim().toUpperCase();
    const cur = subjectMap.get(code) ?? {
      courseCode: code,
      subject: s.subject,
      teacherName: s.teacherName,
      total: 0,
      attended: 0,
    };
    cur.total += 1;
    if (attendedBySession.has(s.sessionId)) {
      cur.attended += 1;
    }
    subjectMap.set(code, cur);
  }

  let overallAttended = 0;
  let overallTotal = 0;

  const subjects: SubjectAttendanceSummary[] = Array.from(subjectMap.values())
    .map((sub) => {
      overallAttended += sub.attended;
      overallTotal += sub.total;
      const pct = sub.total > 0 ? Math.round((sub.attended / sub.total) * 1000) / 10 : 100;
      return {
        courseCode: sub.courseCode,
        subject: sub.subject,
        teacherName: sub.teacherName,
        attended: sub.attended,
        total: sub.total,
        percentage: pct,
        belowThreshold: sub.total > 0 && pct < ATTENDANCE_THRESHOLD,
        classesNeededFor75: calcClassesNeededFor75(sub.attended, sub.total),
        safeSkips: calcSafeSkips(sub.attended, sub.total),
      };
    })
    .sort((a, b) => a.percentage - b.percentage);

  const overallPct =
    overallTotal > 0 ? Math.round((overallAttended / overallTotal) * 1000) / 10 : 100;
  const shortageSubjectsCount = subjects.filter((s) => s.belowThreshold).length;

  return {
    history,
    tracker: {
      threshold: ATTENDANCE_THRESHOLD,
      overall: {
        attended: overallAttended,
        total: overallTotal,
        percentage: overallPct,
        belowThreshold: overallTotal > 0 && overallPct < ATTENDANCE_THRESHOLD,
        classesNeededFor75: calcClassesNeededFor75(overallAttended, overallTotal),
        safeSkips: calcSafeSkips(overallAttended, overallTotal),
        shortageSubjectsCount,
      },
      subjects,
    },
  };
}

// ============================================================================
// LINKED GOOGLE SHEETS CONFIG (PERSISTED IN FIRESTORE teacherSheets/{uid})
// ============================================================================

export async function getTeacherSheetsConfig(
  teacherUid: string
): Promise<LinkedSpreadsheetsState> {
  const path = `teacherSheets/${teacherUid}`;
  try {
    const snap = await getDoc(doc(db, 'teacherSheets', teacherUid));
    if (!snap.exists()) {
      return { activeSpreadsheetId: null, spreadsheets: [] };
    }
    const d = snap.data();
    return {
      activeSpreadsheetId:
        typeof d.activeSpreadsheetId === 'string' && d.activeSpreadsheetId.length > 0
          ? d.activeSpreadsheetId
          : null,
      spreadsheets: Array.isArray(d.spreadsheets)
        ? (d.spreadsheets as LinkedSpreadsheetItem[])
        : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTeacherSheetsConfig(
  teacherUid: string,
  state: LinkedSpreadsheetsState
): Promise<LinkedSpreadsheetsState> {
  const path = `teacherSheets/${teacherUid}`;
  try {
    await setDoc(doc(db, 'teacherSheets', teacherUid), {
      teacherUid,
      activeSpreadsheetId: state.activeSpreadsheetId ?? '',
      spreadsheets: state.spreadsheets.slice(0, 25),
      updatedAt: serverTimestamp(),
    });
    return state;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// STATELESS EXCEL DOWNLOAD HELPERS (WORKS ON LOCAL DEV + VERCEL SERVERLESS)
// ============================================================================

export async function downloadSessionExcelFromData(
  session: PublicAttendanceSession,
  roster: RosterRow[]
): Promise<void> {
  const res = await fetch('/api/export/session-xlsx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, roster }),
  });
  if (!res.ok) {
    throw new Error('Unable to generate Excel attendance workbook.');
  }
  const blob = await res.blob();
  const safeCourse = session.courseCode.replace(/[^A-Z0-9_-]/gi, '') || 'SESSION';
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = `attendance-${safeCourse}-${session.sessionId}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function downloadTrackerExcelFromData(
  tracker: TeacherTrackerResponse,
  teacherName: string
): Promise<void> {
  const res = await fetch('/api/export/tracker-xlsx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tracker, teacherName }),
  });
  if (!res.ok) {
    throw new Error('Unable to generate Excel attendance tracker.');
  }
  const blob = await res.blob();
  const suffix = (tracker.selectedCourseCode || 'ASSIGNED').replace(/[^A-Z0-9_-]/gi, '');
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = `attendance-tracker-${suffix}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export function toLegacyAttendanceSession(s: FirestoreSessionDoc): AttendanceSession {
  return {
    sessionId: s.sessionId,
    subject: s.subject,
    courseCode: s.courseCode,
    room: s.room,
    startTime: s.startTime,
    endTime: s.endTime,
    teacherId: s.teacherUid,
    teacherName: s.teacherName,
    token: '***',
    tokenIssuedAt: s.tokenIssuedAt,
    tokenExpiresAt: s.tokenExpiresAt,
    latitude: s.latitude,
    longitude: s.longitude,
    radiusMeters: s.radiusMeters,
    status: s.status,
  };
}
