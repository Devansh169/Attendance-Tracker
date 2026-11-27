import React, { useCallback, useEffect, useState } from 'react';
import { Database, RefreshCw, RotateCcw } from 'lucide-react';
import type { DatabaseInspectionResponse } from '../../shared/types.ts';
import { api, formatDateAndTime, formatTimeShort } from '../lib/api.ts';

type CollectionKey = 'Users' | 'AttendanceSessions' | 'Attendance' | 'AuditLogs';

interface DatabaseInspectorProps {
  onDatabaseReset: () => void;
}

export function DatabaseInspector({ onDatabaseReset }: DatabaseInspectorProps) {
  const [data, setData] = useState<DatabaseInspectionResponse | null>(null);
  const [activeCollection, setActiveCollection] = useState<CollectionKey>('Users');
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.inspectDatabase();
      setData(res);
    } catch {
      setError('Could not inspect database collections.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetDemoDatabase();
      await loadData();
      onDatabaseReset();
    } catch {
      setError('Unable to reset dummy database.');
    } finally {
      setResetting(false);
    }
  };

  const collections: Array<{ key: CollectionKey; label: string; count: number }> = [
    { key: 'Users', label: 'Users', count: data?.collections.Users.length ?? 0 },
    {
      key: 'AttendanceSessions',
      label: 'AttendanceSessions',
      count: data?.collections.AttendanceSessions.length ?? 0,
    },
    {
      key: 'Attendance',
      label: 'Attendance',
      count: data?.collections.Attendance.length ?? 0,
    },
    {
      key: 'AuditLogs',
      label: 'AuditLogs',
      count: data?.collections.AuditLogs.length ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Adapter Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-slate-900">
              <Database className="w-4 h-4 text-blue-700" />
              <h2 className="font-display text-base font-semibold">
                Pluggable Database Adapter
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Active backend:{' '}
              <span className="font-mono text-xs text-slate-900">
                {data?.storagePath || 'Local JSON-backed Dummy Firestore Emulator'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{resetting ? 'Resetting...' : 'Reset Seed Data'}</span>
            </button>
          </div>
        </div>

        {/* Swap to Firestore Guide */}
        <div className="mt-5 pt-5 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs text-slate-600">
          <div>
            <div className="font-semibold text-slate-900 mb-1">1. Keep Same Schema</div>
            <p className="leading-relaxed">
              Collections match Firestore directly:{' '}
              <span className="font-mono text-slate-800">Users</span> (with{' '}
              <span className="font-mono text-slate-800">assignedSubjects</span> &amp; scrypt
              passwords), <span className="font-mono text-slate-800">AttendanceSessions</span>,{' '}
              <span className="font-mono text-slate-800">Attendance</span>, and{' '}
              <span className="font-mono text-slate-800">AuditLogs</span>.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 mb-1">2. Subject-Scoped Queries</div>
            <p className="leading-relaxed">
              Sessions, attendance records, and audit logs shown below are strictly scoped to your
              assigned subjects on the server.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 mb-1">3. Flip Environment Flag</div>
            <p className="leading-relaxed">
              Implement <span className="font-mono text-slate-800">IDatabaseAdapter</span> in{' '}
              <span className="font-mono text-slate-800">server/db/firestoreTemplate.ts</span> and
              set <span className="font-mono text-slate-800">DB_MODE=firestore</span>.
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
          <span className="text-xs text-slate-500">Live collection snapshot</span>
        </div>

        {error && <div className="p-6 text-sm text-red-700">{error}</div>}

        {loading && !data ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : data ? (
          <div className="overflow-x-auto">
            {activeCollection === 'Users' && (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-2.5 px-4">UID</th>
                    <th className="py-2.5 px-4">Name</th>
                    <th className="py-2.5 px-4">Email</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Scholar ID / Assigned Subjects</th>
                    <th className="py-2.5 px-4">Password Status</th>
                    <th className="py-2.5 px-4">Issued Initial Password</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {data.collections.Users.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{u.uid}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{u.name}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{u.email}</td>
                      <td className="py-2.5 px-4 capitalize text-xs text-slate-700">
                        {u.role === 'teacher' ? 'Professor' : 'Student'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                        {u.role === 'teacher'
                          ? u.assignedSubjects?.map((s) => s.courseCode).join(', ') || '—'
                          : u.scholarId || u.rollNumber || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {u.passwordStatus}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {u.initialPassword ? (
                          u.initialPassword
                        ) : (
                          <span className="text-slate-400 font-sans italic">Changed / Hidden</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeCollection === 'AttendanceSessions' && (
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
                  {data.collections.AttendanceSessions.map((s) => (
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
                    <th className="py-2.5 px-4">Doc ID</th>
                    <th className="py-2.5 px-4">Session</th>
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4 text-right">Distance</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {data.collections.Attendance.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{rec.id}</td>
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
                  {data.collections.AuditLogs.map((log) => (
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
        ) : null}
      </div>
    </div>
  );
}
