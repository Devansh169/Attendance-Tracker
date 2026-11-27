import type {
  AssignedSubject,
  AuditLogEntry,
  DatabaseInspectionResponse,
  IssuedCredentialPreview,
  LinkedSpreadsheetsState,
  MarkAttendanceResponse,
  PublicAttendanceSession,
  QrPayloadResponse,
  SessionDetailResponse,
  StudentAttendanceHistoryItem,
  StudentTrackerResponse,
  TeacherTrackerResponse,
  User,
  UserRole,
} from '../../shared/types.ts';

// Keep auth token strictly in memory (never in localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.message === 'string' && data.message) ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

async function downloadBlob(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new ApiError('Unable to generate Excel workbook.', res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  getIssuedCredentials: () =>
    apiFetch<{ enabled: boolean; accounts: IssuedCredentialPreview[] }>(
      '/api/auth/issued-credentials'
    ),

  login: (email: string, password: string) =>
    apiFetch<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ updated: boolean; user: User }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    department?: string;
    assignedSubjects?: AssignedSubject[];
  }) =>
    apiFetch<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSessions: () =>
    apiFetch<{ sessions: PublicAttendanceSession[] }>('/api/sessions'),

  createSession: (payload: {
    subject: string;
    courseCode: string;
    room: string;
    durationMinutes: number;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  }) =>
    apiFetch<{ session: PublicAttendanceSession }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSessionDetail: (sessionId: string) =>
    apiFetch<SessionDetailResponse>(`/api/sessions/${encodeURIComponent(sessionId)}`),

  getSessionQr: (sessionId: string, baseUrl?: string) => {
    const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
    return apiFetch<QrPayloadResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/qr${qs}`);
  },

  rotateSessionQr: (sessionId: string) =>
    apiFetch<{ rotated: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/rotate-qr`,
      { method: 'POST' }
    ),

  endSession: (sessionId: string) =>
    apiFetch<{ session: PublicAttendanceSession }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/end`,
      { method: 'POST' }
    ),

  markAttendance: async (payload: {
    sessionId: string;
    token: string;
    latitude: number;
    longitude: number;
  }): Promise<MarkAttendanceResponse> => {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }
    const res = await fetch('/api/attendance/mark', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.status === 201 || res.status === 422) {
      return data as MarkAttendanceResponse;
    }
    throw new ApiError(data?.error || 'Could not submit attendance.', res.status, data);
  },

  getMyAttendance: () =>
    apiFetch<{ history: StudentAttendanceHistoryItem[] }>('/api/attendance/mine'),

  getStudentTracker: () => apiFetch<StudentTrackerResponse>('/api/tracker/student'),

  getTeacherTracker: (courseCode?: string) => {
    const qs = courseCode ? `?courseCode=${encodeURIComponent(courseCode)}` : '';
    return apiFetch<TeacherTrackerResponse>(`/api/tracker/teacher${qs}`);
  },

  downloadTeacherTrackerExcel: (courseCode?: string) => {
    const qs = courseCode ? `?courseCode=${encodeURIComponent(courseCode)}` : '';
    const suffix = courseCode ? courseCode.replace(/[^A-Z0-9_-]/gi, '') : 'ASSIGNED';
    return downloadBlob(`/api/tracker/teacher/export${qs}`, `attendance-tracker-${suffix}.xlsx`);
  },

  getAuditLogs: (params?: { sessionId?: string; status?: 'Accepted' | 'Rejected' }) => {
    const query = new URLSearchParams();
    if (params?.sessionId) query.set('sessionId', params.sessionId);
    if (params?.status) query.set('status', params.status);
    const qs = query.toString();
    return apiFetch<{ logs: AuditLogEntry[] }>(`/api/audit-logs${qs ? `?${qs}` : ''}`);
  },

  getLinkedSheets: () => apiFetch<LinkedSpreadsheetsState>('/api/sheets'),

  addLinkedSheet: (payload: {
    spreadsheetId: string;
    spreadsheetUrl: string;
    spreadsheetTitle: string;
    autoSyncEnabled: boolean;
    connectedByEmail?: string;
  }) =>
    apiFetch<LinkedSpreadsheetsState>('/api/sheets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setActiveSheet: (spreadsheetId: string) =>
    apiFetch<LinkedSpreadsheetsState>('/api/sheets/active', {
      method: 'PATCH',
      body: JSON.stringify({ spreadsheetId }),
    }),

  updateLinkedSheet: (
    spreadsheetId: string,
    patch: {
      autoSyncEnabled?: boolean;
      syncedSessionId?: string;
      tabName?: string;
    }
  ) =>
    apiFetch<LinkedSpreadsheetsState>(
      `/api/sheets/${encodeURIComponent(spreadsheetId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  removeLinkedSheet: (spreadsheetId: string) =>
    apiFetch<LinkedSpreadsheetsState>(
      `/api/sheets/${encodeURIComponent(spreadsheetId)}`,
      { method: 'DELETE' }
    ),

  inspectDatabase: () => apiFetch<DatabaseInspectionResponse>('/api/db/inspect'),

  resetDemoDatabase: () =>
    apiFetch<{ reset: boolean }>('/api/db/reset', { method: 'POST' }),

  downloadExcel: (sessionId: string, courseCode: string) =>
    downloadBlob(
      `/api/sessions/${encodeURIComponent(sessionId)}/export`,
      `attendance-${courseCode.replace(/[^A-Z0-9_-]/gi, '')}-${sessionId}.xlsx`
    ),
};

export function parseAttendanceDeepLink(
  raw: string
): { sessionId: string; token: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const candidate = trimmed.startsWith('/')
      ? new URL(trimmed, window.location.origin)
      : trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? new URL(trimmed)
      : new URL(`https://rollcall.local/attendance?${trimmed.replace(/^\?/, '')}`);

    if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') {
      return null;
    }

    const sessionId = (candidate.searchParams.get('session') || '').trim().toUpperCase();
    const token = (candidate.searchParams.get('token') || '').trim();
    if (sessionId && token) {
      return { sessionId, token };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatTimeShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatDateAndTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}
