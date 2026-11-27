import fs from 'node:fs';
import path from 'node:path';
import type {
  AttendanceRecord,
  AttendanceSession,
  AuditLogEntry,
  LinkedSpreadsheetsState,
  StoredUser,
  User,
} from '../../shared/types.ts';
import type { IDatabaseAdapter } from './adapter.ts';
import {
  generateRandomPassword,
  generateRotatingToken,
  hashPassword,
} from '../auth.ts';

const SCHEMA_VERSION = 3; // Randomized user passwords + professor assignedSubjects + multi-spreadsheet state

interface DummyStoreData {
  schemaVersion: number;
  users: StoredUser[];
  sessions: AttendanceSession[];
  attendance: AttendanceRecord[];
  auditLogs: AuditLogEntry[];
  linkedSpreadsheets: Record<string, LinkedSpreadsheetsState>;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'rollcall-data')
  : path.resolve(process.cwd(), '.data');
const DATA_FILE = path.resolve(DATA_DIR, 'dummy-db.json');

function toPublicUser(u: StoredUser): User {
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

function makeSeededUser(base: Omit<StoredUser, 'passwordHash' | 'passwordSalt' | 'initialPassword'>): StoredUser {
  const initialPassword = generateRandomPassword(10);
  const { hash, salt } = hashPassword(initialPassword);
  return {
    ...base,
    passwordHash: hash,
    passwordSalt: salt,
    initialPassword,
    isDemoAccount: true,
  };
}

function buildSeedData(): DummyStoreData {
  const now = Date.now();
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  // IIIT Bhopal accounts — every student and professor gets a unique randomized default password (hashed with scrypt)
  // Professors have explicit assignedSubjects so they only see & manage their own courses.
  const users: StoredUser[] = [
    makeSeededUser({
      uid: 'tch_001',
      name: 'Dr. Meera Sharma',
      email: 'meera.sharma@iiitbhopal.ac.in',
      role: 'teacher',
      assignedSubjects: [
        { courseCode: 'CS301', subject: 'Data Structures & Algorithms' },
        { courseCode: 'CS304', subject: 'Operating Systems' },
      ],
      department: 'Computer Science & Engineering · IIIT Bhopal',
      createdAt: new Date(now - 90 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'tch_002',
      name: 'Prof. Arvind Nair',
      email: 'arvind.nair@iiitbhopal.ac.in',
      role: 'teacher',
      assignedSubjects: [
        { courseCode: 'CS308', subject: 'Database Management Systems' },
        { courseCode: 'CS305', subject: 'Computer Networks' },
      ],
      department: 'Computer Science & Engineering · IIIT Bhopal',
      createdAt: new Date(now - 85 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_001',
      name: 'Rahul Verma',
      email: '26U020001@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020001',
      rollNumber: '26U020001',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_002',
      name: 'Ananya Iyer',
      email: '26U020002@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020002',
      rollNumber: '26U020002',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_003',
      name: 'Kabir Mehta',
      email: '26U020003@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020003',
      rollNumber: '26U020003',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_004',
      name: 'Priya Menon',
      email: '26U020004@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020004',
      rollNumber: '26U020004',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_005',
      name: 'Rohan Kulkarni',
      email: '26U020005@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020005',
      rollNumber: '26U020005',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_006',
      name: 'Sneha Deshmukh',
      email: '26U020006@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020006',
      rollNumber: '26U020006',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_007',
      name: 'Vikram Singh',
      email: '26U020007@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020007',
      rollNumber: '26U020007',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_008',
      name: 'Diya Chatterjee',
      email: '26U020008@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020008',
      rollNumber: '26U020008',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_009',
      name: 'Arjun Reddy',
      email: '26U020009@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020009',
      rollNumber: '26U020009',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_010',
      name: 'Neha Gupta',
      email: '26U020010@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020010',
      rollNumber: '26U020010',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_011',
      name: 'Siddharth Joshi',
      email: '26U020011@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020011',
      rollNumber: '26U020011',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
    makeSeededUser({
      uid: 'stu_013',
      name: 'Tanvi Rao',
      email: '26U020013@iiitbhopal.ac.in',
      role: 'student',
      scholarId: '26U020013',
      rollNumber: '26U020013',
      department: 'B.Tech CSE · Batch 02',
      createdAt: new Date(now - 60 * day).toISOString(),
    }),
  ];

  const campusLat = 23.2167;
  const campusLng = 77.4084;

  const activeSessionStart = now - 8 * minute;
  const activeSessionEnd = now + 50 * minute;

  const sessions: AttendanceSession[] = [
    // Active live session: CS301 (Dr. Meera Sharma)
    {
      sessionId: 'A73HKL91',
      subject: 'Data Structures & Algorithms',
      courseCode: 'CS301',
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(activeSessionStart).toISOString(),
      endTime: new Date(activeSessionEnd).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: generateRotatingToken(),
      tokenIssuedAt: new Date(now).toISOString(),
      tokenExpiresAt: new Date(now + 30 * 1000).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'active',
    },
    // Active live session: CS308 (Prof. Arvind Nair) so both professors have an active session to test!
    {
      sessionId: 'DB904Q17',
      subject: 'Database Management Systems',
      courseCode: 'CS308',
      room: 'Lab-3 · Computing Center',
      startTime: new Date(activeSessionStart).toISOString(),
      endTime: new Date(activeSessionEnd).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: generateRotatingToken(),
      tokenIssuedAt: new Date(now).toISOString(),
      tokenExpiresAt: new Date(now + 30 * 1000).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'active',
    },
    // Past CS301 sessions (Dr. Meera Sharma)
    {
      sessionId: 'DSA101K2',
      subject: 'Data Structures & Algorithms',
      courseCode: 'CS301',
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 2 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 2 * day - hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_DSA_1',
      tokenIssuedAt: new Date(now - 2 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 2 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DSA102P9',
      subject: 'Data Structures & Algorithms',
      courseCode: 'CS301',
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 4 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 4 * day - hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_DSA_2',
      tokenIssuedAt: new Date(now - 4 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 4 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DSA103M4',
      subject: 'Data Structures & Algorithms',
      courseCode: 'CS301',
      room: 'NTB-204 · IIIT Bhopal',
      startTime: new Date(now - 6 * day - 2 * hour).toISOString(),
      endTime: new Date(now - 6 * day - hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_DSA_3',
      tokenIssuedAt: new Date(now - 6 * day - hour).toISOString(),
      tokenExpiresAt: new Date(now - 6 * day - hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    // CS304 Operating Systems (Dr. Meera Sharma — 4 completed sessions)
    {
      sessionId: 'M49PQR22',
      subject: 'Operating Systems',
      courseCode: 'CS304',
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 1 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 1 * day - 2 * hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_OS_1',
      tokenIssuedAt: new Date(now - 1 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 1 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS202W11',
      subject: 'Operating Systems',
      courseCode: 'CS304',
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 3 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 3 * day - 2 * hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_OS_2',
      tokenIssuedAt: new Date(now - 3 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 3 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS203R77',
      subject: 'Operating Systems',
      courseCode: 'CS304',
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 5 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 5 * day - 2 * hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_OS_3',
      tokenIssuedAt: new Date(now - 5 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 5 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'OS204T52',
      subject: 'Operating Systems',
      courseCode: 'CS304',
      room: 'NTB-108 · IIIT Bhopal',
      startTime: new Date(now - 7 * day - 3 * hour).toISOString(),
      endTime: new Date(now - 7 * day - 2 * hour).toISOString(),
      teacherId: 'tch_001',
      teacherName: 'Dr. Meera Sharma',
      token: 'CLOSED_OS_4',
      tokenIssuedAt: new Date(now - 7 * day - 2 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 7 * day - 2 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    // CS308 Database Management Systems (Prof. Arvind Nair)
    {
      sessionId: 'D82VXT64',
      subject: 'Database Management Systems',
      courseCode: 'CS308',
      room: 'Lab-3 · Computing Center',
      startTime: new Date(now - 1 * day - 5 * hour).toISOString(),
      endTime: new Date(now - 1 * day - 4 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_DB_1',
      tokenIssuedAt: new Date(now - 1 * day - 4 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 1 * day - 4 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DB302H81',
      subject: 'Database Management Systems',
      courseCode: 'CS308',
      room: 'Lab-3 · Computing Center',
      startTime: new Date(now - 3 * day - 5 * hour).toISOString(),
      endTime: new Date(now - 3 * day - 4 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_DB_2',
      tokenIssuedAt: new Date(now - 3 * day - 4 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 3 * day - 4 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DB303K39',
      subject: 'Database Management Systems',
      courseCode: 'CS308',
      room: 'Lab-3 · Computing Center',
      startTime: new Date(now - 5 * day - 5 * hour).toISOString(),
      endTime: new Date(now - 5 * day - 4 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_DB_3',
      tokenIssuedAt: new Date(now - 5 * day - 4 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 5 * day - 4 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'DB304L18',
      subject: 'Database Management Systems',
      courseCode: 'CS308',
      room: 'Lab-3 · Computing Center',
      startTime: new Date(now - 8 * day - 5 * hour).toISOString(),
      endTime: new Date(now - 8 * day - 4 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_DB_4',
      tokenIssuedAt: new Date(now - 8 * day - 4 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 8 * day - 4 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    // CS305 Computer Networks (Prof. Arvind Nair)
    {
      sessionId: 'CN401B29',
      subject: 'Computer Networks',
      courseCode: 'CS305',
      room: 'NTB-301 · IIIT Bhopal',
      startTime: new Date(now - 2 * day - 4 * hour).toISOString(),
      endTime: new Date(now - 2 * day - 3 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_CN_1',
      tokenIssuedAt: new Date(now - 2 * day - 3 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 2 * day - 3 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'CN402E44',
      subject: 'Computer Networks',
      courseCode: 'CS305',
      room: 'NTB-301 · IIIT Bhopal',
      startTime: new Date(now - 4 * day - 4 * hour).toISOString(),
      endTime: new Date(now - 4 * day - 3 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_CN_2',
      tokenIssuedAt: new Date(now - 4 * day - 3 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 4 * day - 3 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'CN403G61',
      subject: 'Computer Networks',
      courseCode: 'CS305',
      room: 'NTB-301 · IIIT Bhopal',
      startTime: new Date(now - 6 * day - 4 * hour).toISOString(),
      endTime: new Date(now - 6 * day - 3 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_CN_3',
      tokenIssuedAt: new Date(now - 6 * day - 3 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 6 * day - 3 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
    {
      sessionId: 'CN404J88',
      subject: 'Computer Networks',
      courseCode: 'CS305',
      room: 'NTB-301 · IIIT Bhopal',
      startTime: new Date(now - 9 * day - 4 * hour).toISOString(),
      endTime: new Date(now - 9 * day - 3 * hour).toISOString(),
      teacherId: 'tch_002',
      teacherName: 'Prof. Arvind Nair',
      token: 'CLOSED_CN_4',
      tokenIssuedAt: new Date(now - 9 * day - 3 * hour).toISOString(),
      tokenExpiresAt: new Date(now - 9 * day - 3 * hour).toISOString(),
      latitude: campusLat,
      longitude: campusLng,
      radiusMeters: 20,
      status: 'ended',
    },
  ];

  const attendance: AttendanceRecord[] = [];
  const auditLogs: AuditLogEntry[] = [];

  // Active live session A73HKL91 (CS301): 8 present
  const activePresentSeed: Array<{
    uid: string;
    offsetMin: number;
    dist: number;
    browser: string;
    ip: string;
  }> = [
    { uid: 'stu_001', offsetMin: 1, dist: 16.4, browser: 'Chrome 131 · Android', ip: '10.24.18.42' },
    { uid: 'stu_004', offsetMin: 2, dist: 6.8, browser: 'Safari 18 · iOS', ip: '10.24.18.55' },
    { uid: 'stu_005', offsetMin: 2.5, dist: 9.6, browser: 'Chrome 131 · Android', ip: '10.24.18.61' },
    { uid: 'stu_006', offsetMin: 3, dist: 10.7, browser: 'Safari 18 · iOS', ip: '10.24.18.74' },
    { uid: 'stu_007', offsetMin: 4, dist: 14.7, browser: 'Firefox 132 · Android', ip: '10.24.18.89' },
    { uid: 'stu_008', offsetMin: 5, dist: 3.1, browser: 'Chrome 131 · iOS', ip: '10.24.18.92' },
    { uid: 'stu_009', offsetMin: 6, dist: 15.9, browser: 'Chrome 131 · Android', ip: '10.24.18.104' },
    { uid: 'stu_011', offsetMin: 6.5, dist: 9.4, browser: 'Edge 131 · Windows', ip: '10.24.18.117' },
  ];

  for (const item of activePresentSeed) {
    const stu = users.find((u) => u.uid === item.uid);
    if (!stu) continue;
    const t = new Date(activeSessionStart + item.offsetMin * minute).toISOString();
    const lat = Number((campusLat + 0.00004).toFixed(6));
    const lng = Number((campusLng + 0.00003).toFixed(6));
    attendance.push({
      id: `att_A73HKL91_${stu.uid}`,
      studentId: stu.uid,
      studentName: stu.name,
      studentEmail: stu.email,
      scholarId: stu.scholarId,
      rollNumber: stu.scholarId,
      sessionId: 'A73HKL91',
      time: t,
      latitude: lat,
      longitude: lng,
      distanceMeters: item.dist,
      status: 'Accepted',
    });
    auditLogs.push({
      id: `aud_${stu.uid}_live`,
      studentId: stu.uid,
      studentName: stu.name,
      email: stu.email,
      scholarId: stu.scholarId,
      rollNumber: stu.scholarId,
      time: t,
      latitude: lat,
      longitude: lng,
      distanceMeters: item.dist,
      browser: item.browser,
      ip: item.ip,
      sessionId: 'A73HKL91',
      subject: 'Data Structures & Algorithms',
      status: 'Accepted',
      reason: 'All checks passed (QR, timestamp, 20m geofence)',
    });
  }

  // Active live session DB904Q17 (CS308): 7 present
  const dbActiveUids = ['stu_001', 'stu_002', 'stu_004', 'stu_006', 'stu_008', 'stu_009', 'stu_011'];
  dbActiveUids.forEach((uid, idx) => {
    const stu = users.find((u) => u.uid === uid);
    if (!stu) return;
    const t = new Date(activeSessionStart + (idx + 1) * 40 * 1000).toISOString();
    const lat = Number((campusLat + 0.00003).toFixed(6));
    const lng = Number((campusLng + 0.00002).toFixed(6));
    const dist = Math.round((4.5 + idx * 1.6) * 10) / 10;
    attendance.push({
      id: `att_DB904Q17_${stu.uid}`,
      studentId: stu.uid,
      studentName: stu.name,
      studentEmail: stu.email,
      scholarId: stu.scholarId,
      rollNumber: stu.scholarId,
      sessionId: 'DB904Q17',
      time: t,
      latitude: lat,
      longitude: lng,
      distanceMeters: dist,
      status: 'Accepted',
    });
    auditLogs.push({
      id: `aud_db_${stu.uid}_live`,
      studentId: stu.uid,
      studentName: stu.name,
      email: stu.email,
      scholarId: stu.scholarId,
      rollNumber: stu.scholarId,
      time: t,
      latitude: lat,
      longitude: lng,
      distanceMeters: dist,
      browser: 'Chrome 131 · Android',
      ip: `10.24.19.${30 + idx}`,
      sessionId: 'DB904Q17',
      subject: 'Database Management Systems',
      status: 'Accepted',
      reason: 'All checks passed (QR, timestamp, 20m geofence)',
    });
  });

  // Rejected attempts for audit log visibility (1 in CS301, 1 in CS301, 1 in CS308)
  const kabir = users.find((u) => u.uid === 'stu_003')!;
  const tanvi = users.find((u) => u.uid === 'stu_013')!;
  auditLogs.push(
    {
      id: 'aud_rej_001',
      studentId: kabir.uid,
      studentName: kabir.name,
      email: kabir.email,
      scholarId: kabir.scholarId,
      rollNumber: kabir.scholarId,
      time: new Date(activeSessionStart + 5.5 * minute).toISOString(),
      latitude: 23.2181,
      longitude: 77.4092,
      distanceMeters: 175.4,
      browser: 'Chrome 131 · Android',
      ip: '10.24.22.14',
      sessionId: 'A73HKL91',
      subject: 'Data Structures & Algorithms',
      status: 'Rejected',
      reason: 'GPS distance 175.4 m exceeds allowed 20 m classroom radius',
    },
    {
      id: 'aud_rej_002',
      studentId: tanvi.uid,
      studentName: tanvi.name,
      email: tanvi.email,
      scholarId: tanvi.scholarId,
      rollNumber: tanvi.scholarId,
      time: new Date(activeSessionStart + 7 * minute).toISOString(),
      latitude: campusLat + 0.00002,
      longitude: campusLng + 0.00001,
      distanceMeters: 4.5,
      browser: 'Safari 18 · iOS',
      ip: '10.24.18.128',
      sessionId: 'A73HKL91',
      subject: 'Data Structures & Algorithms',
      status: 'Rejected',
      reason: 'Dynamic QR token expired (30-second window elapsed)',
    },
    {
      id: 'aud_rej_003',
      studentId: kabir.uid,
      studentName: kabir.name,
      email: kabir.email,
      scholarId: kabir.scholarId,
      rollNumber: kabir.scholarId,
      time: new Date(activeSessionStart + 6 * minute).toISOString(),
      latitude: 23.2179,
      longitude: 77.4091,
      distanceMeters: 151.2,
      browser: 'Chrome 131 · Android',
      ip: '10.24.22.14',
      sessionId: 'DB904Q17',
      subject: 'Database Management Systems',
      status: 'Rejected',
      reason: 'GPS distance 151.2 m exceeds allowed 20 m classroom radius',
    }
  );

  // Per-student historical attendance patterns across completed sessions
  const historyMatrix: Record<string, string[]> = {
    stu_001: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39', 'DB304L18',
      'CN401B29', 'CN402E44', 'CN403G61',
    ],
    stu_002: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39',
      'CN401B29', 'CN402E44',
    ],
    stu_003: [
      'DSA101K2', 'DSA103M4',
      'M49PQR22', 'OS203R77',
      'D82VXT64', 'DB303K39',
      'CN401B29', 'CN404J88',
    ],
    stu_004: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39', 'DB304L18',
      'CN401B29', 'CN402E44', 'CN403G61', 'CN404J88',
    ],
    stu_005: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39',
      'CN401B29', 'CN402E44', 'CN403G61',
    ],
    stu_006: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB304L18',
      'CN401B29', 'CN402E44', 'CN403G61', 'CN404J88',
    ],
    stu_007: [
      'DSA101K2', 'DSA102P9',
      'M49PQR22', 'OS202W11',
      'D82VXT64', 'DB302H81', 'DB303K39',
      'CN401B29', 'CN403G61',
    ],
    stu_008: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77',
      'D82VXT64', 'DB302H81', 'DB303K39', 'DB304L18',
      'CN401B29', 'CN402E44', 'CN403G61', 'CN404J88',
    ],
    stu_009: [
      'DSA101K2', 'DSA102P9',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39',
      'CN401B29', 'CN402E44', 'CN404J88',
    ],
    stu_010: [
      'DSA101K2', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS204T52',
      'D82VXT64', 'DB302H81',
      'CN401B29', 'CN402E44', 'CN404J88',
    ],
    stu_011: [
      'DSA101K2', 'DSA102P9', 'DSA103M4',
      'M49PQR22', 'OS202W11', 'OS203R77', 'OS204T52',
      'D82VXT64', 'DB302H81', 'DB303K39',
      'CN401B29', 'CN402E44', 'CN403G61',
    ],
    stu_013: [
      'DSA101K2', 'DSA102P9',
      'M49PQR22', 'OS203R77',
      'D82VXT64', 'DB302H81', 'DB304L18',
      'CN402E44', 'CN404J88',
    ],
  };

  const sessionMap = new Map(sessions.map((s) => [s.sessionId, s]));

  for (const [uid, sessionIds] of Object.entries(historyMatrix)) {
    const stu = users.find((u) => u.uid === uid);
    if (!stu) continue;
    sessionIds.forEach((sid, idx) => {
      const s = sessionMap.get(sid);
      if (!s) return;
      const t = new Date(new Date(s.startTime).getTime() + (idx + 2) * 35 * 1000).toISOString();
      const dist = Math.round((3.8 + ((idx * 3) % 13)) * 10) / 10;
      attendance.push({
        id: `att_${sid}_${stu.uid}`,
        studentId: stu.uid,
        studentName: stu.name,
        studentEmail: stu.email,
        scholarId: stu.scholarId,
        rollNumber: stu.scholarId,
        sessionId: sid,
        time: t,
        latitude: Number((campusLat + 0.00003).toFixed(6)),
        longitude: Number((campusLng + 0.00002).toFixed(6)),
        distanceMeters: dist,
        status: 'Accepted',
      });
    });
  }

  auditLogs.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

  return {
    schemaVersion: SCHEMA_VERSION,
    users,
    sessions,
    attendance,
    auditLogs,
    linkedSpreadsheets: {},
  };
}

export class DummyDatabase implements IDatabaseAdapter {
  public readonly mode = 'dummy' as const;
  public readonly storageDescription = 'Local JSON-backed Dummy Firestore Emulator (.data/dummy-db.json)';
  private store: DummyStoreData;

  constructor() {
    this.store = this.loadFromDisk();
  }

  private assertSafeDataPath(target: string): void {
    const resolved = path.resolve(target);
    if (!resolved.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Invalid storage file path');
    }
  }

  private loadFromDisk(): DummyStoreData {
    try {
      this.assertSafeDataPath(DATA_FILE);
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf8');
        const parsed = JSON.parse(raw) as DummyStoreData;
        if (
          parsed.schemaVersion === SCHEMA_VERSION &&
          Array.isArray(parsed.users) &&
          Array.isArray(parsed.sessions) &&
          Array.isArray(parsed.attendance) &&
          Array.isArray(parsed.auditLogs)
        ) {
          if (!parsed.linkedSpreadsheets || typeof parsed.linkedSpreadsheets !== 'object') {
            parsed.linkedSpreadsheets = {};
          }
          return parsed;
        }
      }
    } catch {
      // Fallback to fresh seed if schema upgraded or corrupted
    }
    const seeded = buildSeedData();
    this.persistToDisk(seeded);
    return seeded;
  }

  private persistToDisk(data: DummyStoreData = this.store): void {
    try {
      this.assertSafeDataPath(DATA_FILE);
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // Keep running in-memory if filesystem is read-only
    }
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = email.trim().toLowerCase();
    return (
      this.store.users.find((u) => u.email.toLowerCase() === normalized) ?? null
    );
  }

  async getUserById(uid: string): Promise<StoredUser | null> {
    return this.store.users.find((u) => u.uid === uid) ?? null;
  }

  async listUsers(): Promise<User[]> {
    return this.store.users.map(toPublicUser);
  }

  async listStoredUsers(): Promise<StoredUser[]> {
    return this.store.users.map((u) => ({ ...u }));
  }

  async listStudents(): Promise<User[]> {
    return this.store.users
      .filter((u) => u.role === 'student')
      .map(toPublicUser)
      .sort((a, b) =>
        (a.scholarId ?? a.rollNumber ?? a.name).localeCompare(
          b.scholarId ?? b.rollNumber ?? b.name
        )
      );
  }

  async createUser(user: StoredUser): Promise<User> {
    this.store.users.push(user);
    this.persistToDisk();
    return toPublicUser(user);
  }

  async updateUserPassword(
    uid: string,
    passwordHash: string,
    passwordSalt: string,
    changedAt: string
  ): Promise<User | null> {
    const idx = this.store.users.findIndex((u) => u.uid === uid);
    if (idx === -1) return null;
    const current = this.store.users[idx];
    this.store.users[idx] = {
      ...current,
      passwordHash,
      passwordSalt,
      passwordChangedAt: changedAt,
      initialPassword: undefined, // Permanently wipe initial credential once user changes password
    };
    this.persistToDisk();
    return toPublicUser(this.store.users[idx]);
  }

  async createSession(session: AttendanceSession): Promise<AttendanceSession> {
    this.store.sessions.unshift(session);
    this.persistToDisk();
    return { ...session };
  }

  async getSessionById(sessionId: string): Promise<AttendanceSession | null> {
    const found = this.store.sessions.find((s) => s.sessionId === sessionId);
    return found ? { ...found } : null;
  }

  async listSessions(): Promise<AttendanceSession[]> {
    return this.store.sessions
      .map((s) => ({ ...s }))
      .sort(
        (a, b) =>
          new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
      );
  }

  async updateSession(
    sessionId: string,
    patch: Partial<AttendanceSession>
  ): Promise<AttendanceSession | null> {
    const idx = this.store.sessions.findIndex((s) => s.sessionId === sessionId);
    if (idx === -1) return null;
    this.store.sessions[idx] = { ...this.store.sessions[idx], ...patch };
    this.persistToDisk();
    return { ...this.store.sessions[idx] };
  }

  async getAcceptedAttendance(
    studentId: string,
    sessionId: string
  ): Promise<AttendanceRecord | null> {
    return (
      this.store.attendance.find(
        (r) =>
          r.studentId === studentId &&
          r.sessionId === sessionId &&
          r.status === 'Accepted'
      ) ?? null
    );
  }

  async createAttendance(record: AttendanceRecord): Promise<AttendanceRecord> {
    this.store.attendance.unshift(record);
    this.persistToDisk();
    return { ...record };
  }

  async listAttendanceBySession(sessionId: string): Promise<AttendanceRecord[]> {
    return this.store.attendance
      .filter((r) => r.sessionId === sessionId)
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }

  async listAttendanceByStudent(studentId: string): Promise<AttendanceRecord[]> {
    return this.store.attendance
      .filter((r) => r.studentId === studentId)
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }

  async listAllAttendance(): Promise<AttendanceRecord[]> {
    return this.store.attendance
      .map((r) => ({ ...r }))
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }

  async createAuditLog(entry: AuditLogEntry): Promise<AuditLogEntry> {
    this.store.auditLogs.unshift(entry);
    this.persistToDisk();
    return { ...entry };
  }

  async listAuditLogs(filters?: {
    sessionId?: string;
    status?: 'Accepted' | 'Rejected';
  }): Promise<AuditLogEntry[]> {
    return this.store.auditLogs
      .filter((log) => {
        if (filters?.sessionId && log.sessionId !== filters.sessionId) {
          return false;
        }
        if (filters?.status && log.status !== filters.status) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }

  async getSpreadsheetsState(teacherId: string): Promise<LinkedSpreadsheetsState> {
    const existing = this.store.linkedSpreadsheets[teacherId];
    if (!existing) {
      return { activeSpreadsheetId: null, spreadsheets: [] };
    }
    return {
      activeSpreadsheetId: existing.activeSpreadsheetId,
      spreadsheets: existing.spreadsheets.map((item) => ({
        ...item,
        syncedSessions: { ...item.syncedSessions },
      })),
    };
  }

  async saveSpreadsheetsState(
    teacherId: string,
    state: LinkedSpreadsheetsState
  ): Promise<LinkedSpreadsheetsState> {
    const cloned: LinkedSpreadsheetsState = {
      activeSpreadsheetId: state.activeSpreadsheetId,
      spreadsheets: state.spreadsheets.map((item) => ({
        ...item,
        syncedSessions: { ...item.syncedSessions },
      })),
    };
    this.store.linkedSpreadsheets[teacherId] = cloned;
    this.persistToDisk();
    return this.getSpreadsheetsState(teacherId);
  }

  async resetDemoData(): Promise<void> {
    this.store = buildSeedData();
    this.persistToDisk();
  }
}
