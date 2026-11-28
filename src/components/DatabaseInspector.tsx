import React, { useState } from 'react';
import { Database, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { AuditLogEntry, User } from '../../shared/types.ts';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase.ts';
import {
  clearTeacherSessions,
  DEFAULT_DUMMY_ROSTER,
  DEVANSH_SCHOLAR_ID,
  isBootstrapAdminEmail,
  replaceRosterStudents,
  seedDummyFirestoreData,
  type FirestoreAttendanceDoc,
  type FirestoreSessionDoc,
  type RosterStudentDoc,
} from '../lib/firestoreStore.ts';
import { formatDateAndTime, formatTimeShort } from '../lib/api.ts';

type CollectionKey = 'Roster' | 'Sessions' | 'Attendance' | 'AuditLogs';

interface DatabaseInspectorProps {
  teacher: User;
  roster: RosterStudentDoc[];
  sessions: FirestoreSessionDoc[];
  allAttendance: FirestoreAttendanceDoc[];
  allAuditLogs: AuditLogEntry[];
  onRefresh: () => Promise<void> | void;
}

function parseCsvRosterText(
  raw: string
): Array<{ scholarId: string; name: string; email: string; department: string }> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsed: Array<{ scholarId: string; name: string; email: string; department: string }> = [];
  for (const line of lines) {
    const parts = line.split(/[,\t]/).map((p) => p.trim().replace(/^"|"$/g, ''));
    if (parts.length < 2) continue;
    const firstLower = parts[0].toLowerCase();
    if (firstLower === 'scholarid' || firstLower === 'scholar id' || firstLower === 'roll') {
      continue; // Skip header line
    }
    const scholarId = parts[0].toUpperCase();
    const name = parts[1];
    const email = parts[2] || `${scholarId.toLowerCase()}@iiitbhopal.ac.in`;
    const department = parts[3] || 'B.Tech CSE · IIIT Bhopal';
    parsed.push({ scholarId, name, email, department });
  }
  return parsed;
}

export function DatabaseInspector({
  teacher,
  roster,
  sessions,
  allAttendance,
  allAuditLogs,
  onRefresh,
}: DatabaseInspectorProps) {
  const [activeCollection, setActiveCollection] = useState<CollectionKey>('Roster');
  const [seeding, setSeeding] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSeedDummy = async () => {
    setSeeding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await seedDummyFirestoreData(teacher);
      await onRefresh();
      setNotice(
        `Seeded ${res.rosterCount} IIIT Bhopal students (including Devansh · ${DEVANSH_SCHOLAR_ID}) and ${res.sessionsCount} sample sessions into Cloud Firestore.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to seed dummy Firestore data.');
    } finally {
      setSeeding(false);
    }
  };

  const handleLoadSampleTemplate = () => {
    const header = 'ScholarID, Name, Email, Department';
    const rows = DEFAULT_DUMMY_ROSTER.map(
      (s) => `${s.scholarId}, ${s.name}, ${s.email}, ${s.department}`
    );
    setCsvText([header, ...rows].join('\n'));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleReplaceRoster = async () => {
    setError(null);
    setNotice(null);
    const rows = parseCsvRosterText(csvText);
    if (rows.length === 0) {
      setError('Paste at least one student row in the format: ScholarID, Name, Email, Department');
      return;
    }
    setImporting(true);
    try {
      const count = await replaceRosterStudents(
        teacher.uid,
        isBootstrapAdminEmail(teacher.email),
        rows
      );
      await onRefresh();
      setNotice(`Replaced Cloud Firestore student roster with ${count} students.`);
      setImportOpen(false);
      setCsvText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to replace roster in Firestore.');
    } finally {
      setImporting(false);
    }
  };

  const handleClearSessions = async () => {
    setClearing(true);
    setError(null);
    setNotice(null);
    try {
      const count = await clearTeacherSessions(teacher.uid);
      await onRefresh();
      setNotice(
        `Cleared ${count} session${count === 1 ? '' : 's'} and their attendance records from Cloud Firestore.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear sessions.');
    } finally {
      setClearing(false);
    }
  };

  const collections: Array<{ key: CollectionKey; label: string; count: number }> = [
    { key: 'Roster', label: 'roster', count: roster.length },
    { key: 'Sessions', label: 'sessions', count: sessions.length },
    { key: 'Attendance', label: 'attendance', count: allAttendance.length },
    { key: 'AuditLogs', label: 'auditLogs', count: allAuditLogs.length },
  ];

  return (
    <div className="space-y-6">
      {/* Live Cloud Firestore Summary & Data Management Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-slate-900">
              <Database className="w-4 h-4 text-blue-700" />
              <h2 className="font-display text-base font-semibold">
                Firebase Cloud Firestore Manager
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Project:{' '}
              <span className="font-mono text-slate-900">{FIREBASE_PROJECT_ID}</span> · Database:{' '}
              <span className="font-mono text-slate-900">{FIRESTORE_DATABASE_ID}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setImportOpen((v) => !v);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Replace Roster (CSV)</span>
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDummy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{seeding ? 'Seeding...' : 'Seed Dummy Data'}</span>
            </button>
            <button
              type="button"
              disabled={clearing || sessions.length === 0}
              onClick={handleClearSessions}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{clearing ? 'Clearing...' : 'Clear Sessions'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
            {notice}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        {/* Replace Roster CSV Drawer */}
        {importOpen && (
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Replace Dummy Roster with Real IIIT Bhopal Student Data
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload a CSV or paste one student per line:{' '}
                  <span className="font-mono text-slate-700">
                    ScholarID, Full Name, Email, Department
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadSampleTemplate}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  Load Current Template
                </button>
                <label className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap">
                  <span>Choose .CSV File</span>
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`ScholarID, Name, Email, Department\n26U020013, Devansh, 26U020013@iiitbhopal.ac.in, B.Tech CSE · Batch 02\n26U020014, Aarav Sharma, 26U020014@iiitbhopal.ac.in, B.Tech CSE · Batch 02`}
              className="w-full p-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing || !csvText.trim()}
                onClick={handleReplaceRoster}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
              >
                {importing ? 'Replacing in Firestore...' : 'Save Real Roster to Firestore'}
              </button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs text-slate-600">
          <div>
            <div className="font-semibold text-slate-900 mb-1">1. Live Cloud Persistence</div>
            <p className="leading-relaxed">
              Every session, QR token hash, check-in, and linked Google Sheet is stored in Cloud
              Firestore — zero cold-start session expiry on Vercel.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 mb-1">2. Easy Real-Data Swap</div>
            <p className="leading-relaxed">
              Start with dummy IIIT Bhopal records (including{' '}
              <span className="font-mono text-slate-900">Devansh · 26U020013</span>) and click{' '}
              <strong>Replace Roster (CSV)</strong> anytime to import real students.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 mb-1">3. Hardened Security Rules</div>
            <p className="leading-relaxed">
              Raw 30-second QR tokens and SHA-256 hashes stay isolated in{' '}
              <span className="font-mono text-slate-800">sessions/*/private/qr</span>, invisible to
              student reads.
            </p>
          </div>
        </div>
      </div>

      {/* Live Collection Explorer */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {collections.map((col) => (
              <button
                key={col.key}
                type="button"
                onClick={() => setActiveCollection(col.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  activeCollection === col.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {col.label} ({col.count})
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">Live Firestore snapshot</span>
        </div>

        <div className="overflow-x-auto">
          {activeCollection === 'Roster' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Scholar ID</th>
                  <th className="py-2.5 px-4">Student Name</th>
                  <th className="py-2.5 px-4">IIIT Bhopal Email</th>
                  <th className="py-2.5 px-4">Department</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {roster.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-xs text-slate-500">
                      No roster records in Firestore yet. Click &ldquo;Seed Dummy Data&rdquo; or
                      &ldquo;Replace Roster (CSV)&rdquo; above.
                    </td>
                  </tr>
                ) : (
                  roster.map((stu) => (
                    <tr
                      key={stu.scholarId}
                      className={
                        stu.scholarId === DEVANSH_SCHOLAR_ID
                          ? 'bg-blue-50/40 hover:bg-blue-50/70'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">
                        {stu.scholarId}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{stu.name}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{stu.email}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{stu.department}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeCollection === 'Sessions' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Session ID</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Start</th>
                  <th className="py-2.5 px-4">End</th>
                  <th className="py-2.5 px-4">Classroom GPS</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sessions.map((s) => (
                  <tr key={s.sessionId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">
                      {s.sessionId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">
                      {s.courseCode} · {s.subject}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {formatDateAndTime(s.startTime)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {formatDateAndTime(s.endTime)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {s.latitude.toFixed(4)}, {s.longitude.toFixed(4)} ({s.radiusMeters} m)
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium capitalize text-slate-700">
                      {s.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'Attendance' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Scholar ID</th>
                  <th className="py-2.5 px-4">Session</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4 text-right">Distance</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {allAttendance.map((rec) => (
                  <tr
                    key={`${rec.sessionId}_${rec.scholarId}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                      {rec.scholarId}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-900">
                      {rec.sessionId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">{rec.studentName}</td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {formatTimeShort(rec.time)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-right text-slate-700">
                      {rec.distanceMeters} m
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-emerald-700">
                      {rec.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeCollection === 'AuditLogs' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Session</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4 text-right">Distance</th>
                  <th className="py-2.5 px-4">Browser</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {allAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {formatTimeShort(log.time)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-900">
                      {log.sessionId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">{log.studentName}</td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-right text-slate-700">
                      {log.distanceMeters} m
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{log.browser}</td>
                    <td
                      className={`py-2.5 px-4 text-xs font-medium ${
                        log.status === 'Accepted' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {log.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
