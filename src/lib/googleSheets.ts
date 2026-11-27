import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User as FirebaseUser,
} from 'firebase/auth';
import type { SessionDetailResponse } from '../../shared/types.ts';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

// Keep Google OAuth access token strictly in memory (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedGoogleEmail: string | null = null;

export function initGoogleSheetsAuth(
  onAuthReady?: (user: FirebaseUser, token: string) => void,
  onAuthCleared?: () => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        cachedGoogleEmail = user.email;
        onAuthReady?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedGoogleEmail = null;
        onAuthCleared?.();
      }
    } else {
      cachedAccessToken = null;
      cachedGoogleEmail = null;
      onAuthCleared?.();
    }
  });
}

export async function signInWithGoogleSheets(): Promise<{
  email: string;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Sheets access token.');
    }
    cachedAccessToken = credential.accessToken;
    cachedGoogleEmail = result.user.email || 'Google Account';
    return {
      email: cachedGoogleEmail,
      accessToken: cachedAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleSheetsToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleSheetsEmail(): string | null {
  return cachedGoogleEmail;
}

export async function signOutGoogleSheets(): Promise<void> {
  cachedAccessToken = null;
  cachedGoogleEmail = null;
  await auth.signOut();
}

export function extractSpreadsheetId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;

  // Match https://docs.google.com/spreadsheets/d/<ID>/...
  const urlMatch = trimmed.match(
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,120})(?:\/|$|\?|#)/
  );
  if (urlMatch) {
    return urlMatch[1];
  }
  return null;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: string[];
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  if (!cachedAccessToken) {
    throw new Error('Please sign in with Google first to inspect this spreadsheet.');
  }
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties(sheetId,title)`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${cachedAccessToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = data?.error?.message || `Google Sheets API error (${res.status})`;
    throw new Error(apiMsg);
  }

  const title = data?.properties?.title || 'Untitled Spreadsheet';
  const sheets: string[] = Array.isArray(data?.sheets)
    ? data.sheets
        .map((s: { properties?: { title?: string } }) => s?.properties?.title)
        .filter((t: unknown): t is string => typeof t === 'string' && t.length > 0)
    : [];

  return { spreadsheetId, title, sheets };
}

function sanitizeSheetCell(val: unknown): string {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function formatTimeCell(iso?: string): string {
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

/**
 * Generates a deterministic, valid Google Sheets tab title per class session,
 * e.g. "CS301 27-Nov A73HKL91" (strips forbidden chars : \ / ? * [ ], max 100 chars).
 */
export function buildSessionTabTitle(
  courseCode: string,
  startTimeIso: string,
  sessionId: string
): string {
  const d = new Date(startTimeIso);
  const datePart = Number.isNaN(d.getTime())
    ? 'Session'
    : d
        .toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
        .replace(/\s+/g, '-');
  const raw = `${courseCode.trim().toUpperCase()} ${datePart} ${sessionId.trim().toUpperCase()}`;
  return raw.replace(/[:\\/?*[\]]/g, '').trim().slice(0, 100);
}

/**
 * Creates a dedicated worksheet tab for a completed class session inside an existing
 * Google Sheet (or updates that session's tab if it already exists) and writes the
 * complete Present / Absent roster with timestamps and GPS distances.
 */
export async function syncSessionToNewTab(
  spreadsheetId: string,
  sessionDetail: SessionDetailResponse,
  preferredTabName?: string
): Promise<{
  tabName: string;
  createdNewTab: boolean;
  presentCount: number;
  absentCount: number;
  totalRows: number;
}> {
  if (!cachedAccessToken) {
    throw new Error('Google Sheets session expired. Please sign in with Google again.');
  }

  const s = sessionDetail.session;
  const tabName = (
    preferredTabName || buildSessionTabTitle(s.courseCode, s.startTime, s.sessionId)
  )
    .replace(/[:\\/?*[\]]/g, '')
    .trim()
    .slice(0, 100);

  // 1. Inspect existing tabs in the spreadsheet
  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  const tabAlreadyExists = meta.sheets.includes(tabName);

  // 2. Create the new worksheet tab via batchUpdate if it does not yet exist
  if (!tabAlreadyExists) {
    const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}:batchUpdate`;
    const batchRes = await fetch(batchUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cachedAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabName,
              },
            },
          },
        ],
      }),
    });
    if (!batchRes.ok) {
      const errData = await batchRes.json().catch(() => ({}));
      throw new Error(
        errData?.error?.message || `Failed to create worksheet tab "${tabName}".`
      );
    }
  }

  // 3. Build sanitized metadata + full Present/Absent roster table
  const dateDisplay = new Date(s.startTime).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });

  let presentCount = 0;
  let absentCount = 0;

  const rosterRows: string[][] = sessionDetail.roster.map((row) => {
    const isPresent = row.status === 'Present';
    if (isPresent) presentCount += 1;
    else absentCount += 1;

    return [
      sanitizeSheetCell(row.scholarId),
      sanitizeSheetCell(row.name),
      sanitizeSheetCell(row.email),
      sanitizeSheetCell(isPresent ? 'Present' : 'Absent'),
      sanitizeSheetCell(isPresent ? formatTimeCell(row.time) : '—'),
      sanitizeSheetCell(
        isPresent && typeof row.distanceMeters === 'number' ? `${row.distanceMeters} m` : '—'
      ),
    ];
  });

  const values: string[][] = [
    [
      sanitizeSheetCell(`${s.courseCode} — ${s.subject}`),
      sanitizeSheetCell(`Session: ${s.sessionId}`),
      sanitizeSheetCell(`Date: ${dateDisplay}`),
      sanitizeSheetCell(`Room: ${s.room}`),
      sanitizeSheetCell(`Faculty: ${s.teacherName}`),
      sanitizeSheetCell(`Present: ${presentCount} / ${presentCount + absentCount}`),
    ],
    [
      sanitizeSheetCell(
        `Window: ${formatTimeCell(s.startTime)} – ${formatTimeCell(s.endTime)}`
      ),
      sanitizeSheetCell(
        `Classroom GPS: ${s.latitude.toFixed(4)}, ${s.longitude.toFixed(4)} (±${s.radiusMeters} m)`
      ),
      sanitizeSheetCell(`Present: ${presentCount}`),
      sanitizeSheetCell(`Absent: ${absentCount}`),
      sanitizeSheetCell(`Status: ${s.status === 'ended' ? 'Completed' : 'In Progress'}`),
      sanitizeSheetCell(`Updated: ${formatTimeCell(new Date().toISOString())}`),
    ],
    ['', '', '', '', '', ''],
    [
      'Scholar ID',
      'Student Name',
      'IIIT Bhopal Email',
      'Attendance Status',
      'Check-in Time',
      'GPS Distance (m)',
    ],
    ...rosterRows,
  ];

  // 4. Write values cleanly to the class tab using PUT (idempotent on re-sync)
  const quotedTab = quoteSheetName(tabName);
  const range = `${quotedTab}!A1:F${values.length}`;
  const putUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;

  const putRes = await fetch(putUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${cachedAccessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      range,
      majorDimension: 'ROWS',
      values,
    }),
  });

  if (!putRes.ok) {
    const errData = await putRes.json().catch(() => ({}));
    throw new Error(
      errData?.error?.message || `Failed to write attendance into tab "${tabName}".`
    );
  }

  return {
    tabName,
    createdNewTab: !tabAlreadyExists,
    presentCount,
    absentCount,
    totalRows: rosterRows.length,
  };
}
