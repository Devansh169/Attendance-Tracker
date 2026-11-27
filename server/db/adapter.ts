import type {
  AttendanceRecord,
  AttendanceSession,
  AuditLogEntry,
  LinkedSpreadsheetsState,
  StoredUser,
  User,
} from '../../shared/types.ts';

/**
 * Pluggable Database Adapter Interface.
 * Matches the Firestore collections structure:
 * - Users (with password hashes + professor assignedSubjects)
 * - AttendanceSessions
 * - Attendance
 * - AuditLogs
 * - LinkedSpreadsheets (multi-sheet list + active selection per professor)
 */
export interface IDatabaseAdapter {
  readonly mode: 'dummy' | 'firestore';
  readonly storageDescription: string;

  // Users collection
  getUserByEmail(email: string): Promise<StoredUser | null>;
  getUserById(uid: string): Promise<StoredUser | null>;
  listUsers(): Promise<User[]>;
  listStoredUsers(): Promise<StoredUser[]>;
  listStudents(): Promise<User[]>;
  createUser(user: StoredUser): Promise<User>;
  updateUserPassword(
    uid: string,
    passwordHash: string,
    passwordSalt: string,
    changedAt: string
  ): Promise<User | null>;

  // AttendanceSessions collection
  createSession(session: AttendanceSession): Promise<AttendanceSession>;
  getSessionById(sessionId: string): Promise<AttendanceSession | null>;
  listSessions(): Promise<AttendanceSession[]>;
  updateSession(
    sessionId: string,
    patch: Partial<AttendanceSession>
  ): Promise<AttendanceSession | null>;

  // Attendance collection
  getAcceptedAttendance(
    studentId: string,
    sessionId: string
  ): Promise<AttendanceRecord | null>;
  createAttendance(record: AttendanceRecord): Promise<AttendanceRecord>;
  listAttendanceBySession(sessionId: string): Promise<AttendanceRecord[]>;
  listAttendanceByStudent(studentId: string): Promise<AttendanceRecord[]>;
  listAllAttendance(): Promise<AttendanceRecord[]>;

  // AuditLogs collection
  createAuditLog(entry: AuditLogEntry): Promise<AuditLogEntry>;
  listAuditLogs(filters?: {
    sessionId?: string;
    status?: 'Accepted' | 'Rejected';
  }): Promise<AuditLogEntry[]>;

  // Multi-Spreadsheet linked list per professor
  getSpreadsheetsState(teacherId: string): Promise<LinkedSpreadsheetsState>;
  saveSpreadsheetsState(
    teacherId: string,
    state: LinkedSpreadsheetsState
  ): Promise<LinkedSpreadsheetsState>;

  // Demo helper
  resetDemoData?(): Promise<void>;
}
