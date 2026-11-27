export type UserRole = 'teacher' | 'student';

export interface AssignedSubject {
  courseCode: string;
  subject: string;
}

export interface User {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  /** IIIT Bhopal Scholar ID format: YYUBBRRRR (e.g. 26U020013) */
  scholarId?: string;
  rollNumber?: string;
  /** Subjects owned by this professor (strictly scopes faculty attendance views) */
  assignedSubjects?: AssignedSubject[];
  department: string;
  createdAt: string;
  passwordChangedAt?: string;
}

export interface StoredUser extends User {
  passwordHash: string;
  passwordSalt: string;
  /** Randomized initial password retained in dummy DB only until the user changes it */
  initialPassword?: string;
  isDemoAccount?: boolean;
}

export interface IssuedCredentialPreview {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  scholarId?: string;
  assignedSubjects?: AssignedSubject[];
  initialPassword: string | null;
  passwordChanged: boolean;
}

export type SessionStatus = 'active' | 'ended';

export interface AttendanceSession {
  sessionId: string;
  subject: string;
  courseCode: string;
  room: string;
  startTime: string;
  endTime: string;
  teacherId: string;
  teacherName: string;
  token: string;
  tokenIssuedAt: string;
  tokenExpiresAt: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  status: SessionStatus;
}

export interface PublicAttendanceSession {
  sessionId: string;
  subject: string;
  courseCode: string;
  room: string;
  startTime: string;
  endTime: string;
  teacherId: string;
  teacherName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  status: SessionStatus;
  presentCount: number;
  absentCount: number;
  totalStudents: number;
}

export type AttendanceStatus = 'Accepted' | 'Rejected';

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  scholarId?: string;
  rollNumber?: string;
  sessionId: string;
  time: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  status: AttendanceStatus;
  reason?: string;
}

export interface AuditLogEntry {
  id: string;
  studentId: string;
  studentName: string;
  email: string;
  scholarId?: string;
  rollNumber?: string;
  time: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  browser: string;
  ip: string;
  sessionId: string;
  subject: string;
  status: AttendanceStatus;
  reason: string;
}

export interface QrPayloadResponse {
  sessionId: string;
  token: string;
  tokenIssuedAt: string;
  tokenExpiresAt: string;
  secondsRemaining: number;
  rotationIntervalSeconds: number;
  attendanceUrl: string;
  resolvedOrigin: string;
  isDevPreviewOrigin: boolean;
  suggestedSharedOrigin?: string;
  qrDataUrl: string;
  sessionStatus: SessionStatus;
}

export interface RosterRow {
  uid: string;
  name: string;
  email: string;
  scholarId: string;
  rollNumber: string;
  department: string;
  status: 'Present' | 'Absent' | 'Rejected';
  time?: string;
  distanceMeters?: number;
  latitude?: number;
  longitude?: number;
  reason?: string;
}

export interface SessionDetailResponse {
  session: PublicAttendanceSession;
  roster: RosterRow[];
  records: AttendanceRecord[];
  recentRejected: AuditLogEntry[];
}

export interface ValidationStepResult {
  check: string;
  passed: boolean;
  detail: string;
}

export interface MarkAttendanceResponse {
  accepted: boolean;
  message: string;
  record?: AttendanceRecord;
  auditLog: AuditLogEntry;
  checks: ValidationStepResult[];
  serverTime: string;
  distanceMeters: number;
  allowedRadiusMeters: number;
}

export interface StudentAttendanceHistoryItem {
  id: string;
  sessionId: string;
  subject: string;
  courseCode: string;
  room: string;
  teacherName: string;
  time: string;
  distanceMeters: number;
  status: AttendanceStatus;
  reason?: string;
}

export interface SubjectAttendanceSummary {
  courseCode: string;
  subject: string;
  teacherName: string;
  attended: number;
  total: number;
  percentage: number;
  belowThreshold: boolean;
  classesNeededFor75: number;
  safeSkips: number;
}

export interface StudentTrackerResponse {
  threshold: number;
  overall: {
    attended: number;
    total: number;
    percentage: number;
    belowThreshold: boolean;
    classesNeededFor75: number;
    safeSkips: number;
    shortageSubjectsCount: number;
  };
  subjects: SubjectAttendanceSummary[];
}

export interface TeacherTrackerStudentRow {
  uid: string;
  scholarId: string;
  name: string;
  email: string;
  department: string;
  attended: number;
  total: number;
  percentage: number;
  belowThreshold: boolean;
  classesNeededFor75: number;
  subjects: Array<{
    courseCode: string;
    subject: string;
    attended: number;
    total: number;
    percentage: number;
    belowThreshold: boolean;
  }>;
}

export interface TeacherTrackerResponse {
  threshold: number;
  selectedCourseCode: string | null;
  availableSubjects: Array<{
    courseCode: string;
    subject: string;
    totalSessions: number;
  }>;
  summary: {
    totalStudents: number;
    onTrackCount: number;
    belowThresholdCount: number;
    averagePercentage: number;
  };
  students: TeacherTrackerStudentRow[];
}

export interface LinkedSpreadsheetItem {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  autoSyncEnabled: boolean;
  connectedByEmail?: string;
  connectedAt: string;
  lastSyncedAt?: string;
  lastSyncedTabName?: string;
  /** Maps sessionId -> created worksheet tab title inside this Google Sheet */
  syncedSessions: Record<string, string>;
}

export interface LinkedSpreadsheetsState {
  activeSpreadsheetId: string | null;
  spreadsheets: LinkedSpreadsheetItem[];
}

export interface DatabaseInspectionResponse {
  mode: 'dummy' | 'firestore';
  storagePath: string;
  collections: {
    Users: Array<
      User & {
        passwordStatus: string;
        initialPassword?: string | null;
      }
    >;
    AttendanceSessions: AttendanceSession[];
    Attendance: AttendanceRecord[];
    AuditLogs: AuditLogEntry[];
  };
}
