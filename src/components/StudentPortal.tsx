import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Crosshair,
  Link2,
  LogOut,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  MarkAttendanceResponse,
  PublicAttendanceSession,
  StudentAttendanceHistoryItem,
  StudentTrackerResponse,
  User,
} from '../../shared/types.ts';
import {
  formatDateAndTime,
  formatTimeShort,
  parseAttendanceDeepLink,
} from '../lib/api.ts';
import {
  fetchStudentHistoryAndTracker,
  submitStudentAttendance,
  subscribeToStudentSessions,
  type FirestoreSessionDoc,
} from '../lib/firestoreStore.ts';
import { QrScannerModal } from './QrScannerModal.tsx';

interface StudentPortalProps {
  user: User;
  initialDeepLink: { sessionId: string; token: string } | null;
  onClearDeepLink: () => void;
  canReturnToProfessor?: boolean;
  onReturnToProfessor?: () => void;
  onSignOut: () => void;
}

type StudentView = 'checkin' | 'tracker' | 'skips' | 'history';

export function StudentPortal({
  user,
  initialDeepLink,
  onClearDeepLink,
  canReturnToProfessor = false,
  onReturnToProfessor,
  onSignOut,
}: StudentPortalProps) {
  const [view, setView] = useState<StudentView>('checkin');
  const [allSessions, setAllSessions] = useState<FirestoreSessionDoc[]>([]);
  const [activeSessions, setActiveSessions] = useState<PublicAttendanceSession[]>([]);
  const [history, setHistory] = useState<StudentAttendanceHistoryItem[]>([]);
  const [tracker, setTracker] = useState<StudentTrackerResponse | null>(null);

  const [sessionId, setSessionId] = useState(initialDeepLink?.sessionId ?? '');
  const [token, setToken] = useState(initialDeepLink?.token ?? '');
  const [linkInput, setLinkInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Interactive What-If skip simulator per courseCode
  const [simulatedSkips, setSimulatedSkips] = useState<Record<string, number>>({});

  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsSource, setGpsSource] = useState<'browser' | 'simulated' | null>(null);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<MarkAttendanceResponse | null>(null);

  const refreshStudentRecords = useCallback(
    async (sessionsList: FirestoreSessionDoc[]) => {
      try {
        const { history: hist, tracker: trk } = await fetchStudentHistoryAndTracker(
          user,
          sessionsList
        );
        setHistory(hist);
        setTracker(trk);
      } catch {
        // Handled by Firestore error boundary if permissions fail
      }
    },
    [user]
  );

  useEffect(() => {
    const unsub = subscribeToStudentSessions((sessionsList) => {
      setAllSessions(sessionsList);
      const now = Date.now();
      const openList: PublicAttendanceSession[] = sessionsList
        .filter((s) => s.status === 'active' && now <= new Date(s.endTime).getTime())
        .map((s) => ({
          sessionId: s.sessionId,
          subject: s.subject,
          courseCode: s.courseCode,
          room: s.room,
          startTime: s.startTime,
          endTime: s.endTime,
          teacherId: s.teacherUid,
          teacherName: s.teacherName,
          latitude: s.latitude,
          longitude: s.longitude,
          radiusMeters: s.radiusMeters,
          status: s.status,
          presentCount: 0,
          absentCount: 0,
          totalStudents: 0,
        }));
      setActiveSessions(openList);
      void refreshStudentRecords(sessionsList);
    });
    return () => unsub();
  }, [refreshStudentRecords]);

  useEffect(() => {
    if (initialDeepLink) {
      setSessionId(initialDeepLink.sessionId);
      setToken(initialDeepLink.token);
      setView('checkin');
    }
  }, [initialDeepLink]);

  const applyScannedOrPastedText = useCallback((rawText: string) => {
    const parsed = parseAttendanceDeepLink(rawText);
    if (parsed) {
      setSessionId(parsed.sessionId);
      setToken(parsed.token);
      setLinkInput('');
      setSubmitError(null);
      return true;
    }
    return false;
  }, []);

  const handleLinkPasteChange = (value: string) => {
    setLinkInput(value);
    const parsed = parseAttendanceDeepLink(value);
    if (parsed) {
      setSessionId(parsed.sessionId);
      setToken(parsed.token);
      setSubmitError(null);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Browser Geolocation API is not supported on this device.');
      return;
    }
    setLocating(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Math.round(pos.coords.latitude * 1000000) / 1000000);
        setLongitude(Math.round(pos.coords.longitude * 1000000) / 1000000);
        setGpsAccuracy(Math.round(pos.coords.accuracy));
        setGpsSource('browser');
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Allow browser location access or use the desktop evaluation preset below.'
            : 'Unable to determine GPS position right now. Try again or use an evaluation preset.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const matchedSession = activeSessions.find(
    (s) => s.sessionId.toUpperCase() === sessionId.trim().toUpperCase()
  );

  const applySimulatedCoords = (insideClassroom: boolean) => {
    const baseLat = matchedSession?.latitude ?? 23.2167;
    const baseLng = matchedSession?.longitude ?? 77.4084;
    if (insideClassroom) {
      setLatitude(Number((baseLat + 0.000045).toFixed(6)));
      setLongitude(Number((baseLng + 0.000038).toFixed(6)));
    } else {
      setLatitude(Number((baseLat + 0.00145).toFixed(6)));
      setLongitude(Number((baseLng + 0.00095).toFixed(6)));
    }
    setGpsAccuracy(5);
    setGpsSource('simulated');
    setGpsError(null);
  };

  const handleSubmitAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!sessionId.trim() || !token.trim()) {
      setSubmitError('Scan the classroom QR code or paste the attendance link first.');
      return;
    }
    if (latitude === null || longitude === null) {
      setSubmitError('Capture your GPS location before submitting attendance.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitStudentAttendance(user, {
        sessionId: sessionId.trim().toUpperCase(),
        token: token.trim(),
        latitude,
        longitude,
      });
      setReceipt(result);
      onClearDeepLink();
      await refreshStudentRecords(allSessions);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to verify attendance in Cloud Firestore.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const adjustSimSkips = (courseCode: string, delta: number) => {
    setSimulatedSkips((prev) => {
      const next = Math.max(0, Math.min(20, (prev[courseCode] ?? 0) + delta));
      return { ...prev, [courseCode]: next };
    });
  };

  const scholarDisplay = user.scholarId || user.rollNumber || 'Student';
  const subjectsWithSkipMargin = tracker
    ? tracker.subjects.filter((s) => s.safeSkips > 0).length
    : 0;
  const hasAnySimulatedSkips = Object.values(simulatedSkips).some((v) => v > 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RollCall
          </span>

          <nav
            className="flex items-center gap-6 text-sm font-medium overflow-x-auto"
            aria-label="Student navigation"
          >
            <button
              type="button"
              onClick={() => setView('checkin')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'checkin'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mark Attendance
            </button>
            <button
              type="button"
              onClick={() => setView('tracker')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'tracker'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Attendance Tracker
            </button>
            <button
              type="button"
              onClick={() => setView('skips')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'skips'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Safe Skips
            </button>
            <button
              type="button"
              onClick={() => setView('history')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'history'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My History ({history.length})
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {canReturnToProfessor && onReturnToProfessor && (
              <button
                type="button"
                onClick={onReturnToProfessor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Professor View</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Clean Unboxed Student Identity Strip */}
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-5 border-b border-slate-200">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {view === 'checkin'
                ? 'Classroom Check-In'
                : view === 'tracker'
                ? 'Subject Attendance Tracker'
                : view === 'skips'
                ? 'Safe Skips Planner (75% Threshold)'
                : 'Attendance History'}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">{user.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-medium text-slate-700">{scholarDisplay}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{user.email}</span>
              <span aria-hidden="true">·</span>
              <span>{user.department}</span>
            </div>
          </div>

          {tracker && tracker.overall.shortageSubjectsCount > 0 && view !== 'tracker' && (
            <button
              type="button"
              onClick={() => setView('tracker')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-800 whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {tracker.overall.shortageSubjectsCount} subject
                {tracker.overall.shortageSubjectsCount > 1 ? 's' : ''} below 75% — View Tracker
              </span>
            </button>
          )}
        </div>

        {/* VIEW 1: MARK ATTENDANCE */}
        {view === 'checkin' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <form
              onSubmit={handleSubmitAttendance}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200"
            >
              {/* Step 1: QR Scan / Deep Link */}
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      01. Scan Dynamic QR Code
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Use your camera or paste the rotating attendance URL shown by your professor.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Scan QR</span>
                  </button>
                </div>

                {initialDeepLink && (
                  <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/70 text-xs text-blue-900">
                    Loaded QR deep-link for session{' '}
                    <span className="font-mono font-semibold">{initialDeepLink.sessionId}</span>.
                    Verify GPS below to complete check-in.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="paste-qr-link"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Paste QR Attendance URL (Quick Entry)
                  </label>
                  <div className="relative">
                    <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="paste-qr-link"
                      type="text"
                      value={linkInput}
                      onChange={(e) => handleLinkPasteChange(e.target.value)}
                      placeholder="https://.../attendance?session=A73HKL91&token=..."
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="stu-session-id"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Session ID
                    </label>
                    <input
                      id="stu-session-id"
                      type="text"
                      required
                      value={sessionId}
                      onChange={(e) => setSessionId(e.target.value.toUpperCase())}
                      placeholder="A73HKL91"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="stu-qr-token"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Rotating 30s Token
                    </label>
                    <input
                      id="stu-qr-token"
                      type="text"
                      required
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Auto-filled by QR scan"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>

                {activeSessions.length > 0 && (
                  <div className="pt-1">
                    <div className="text-xs text-slate-500 mb-1.5">Active sessions right now:</div>
                    <div className="flex flex-wrap gap-2">
                      {activeSessions.map((s) => (
                        <button
                          key={s.sessionId}
                          type="button"
                          onClick={() => setSessionId(s.sessionId)}
                          className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap ${
                            sessionId === s.sessionId
                              ? 'border-blue-700 bg-blue-50 text-blue-900 font-medium'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span className="font-mono font-semibold">{s.sessionId}</span> ·{' '}
                          {s.courseCode} ({s.room})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: GPS Location Check */}
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      02. Verify Classroom GPS
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Server validates you are within{' '}
                      <span className="font-mono font-medium text-slate-700">
                        {matchedSession?.radiusMeters ?? 20} meters
                      </span>{' '}
                      of classroom coordinates.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={locating}
                    onClick={handleCaptureGps}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-blue-700" />
                    <span>{locating ? 'Locating...' : 'Allow & Capture GPS'}</span>
                  </button>
                </div>

                {latitude !== null && longitude !== null ? (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-900 font-mono tabular-nums">
                      <MapPin className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        {latitude.toFixed(6)}, {longitude.toFixed(6)}
                      </span>
                    </div>
                    <span className="text-slate-500">
                      {gpsSource === 'browser'
                        ? `Device GPS · ±${gpsAccuracy ?? 10} m accuracy`
                        : 'Evaluation GPS preset'}
                    </span>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500">
                    GPS coordinates not captured yet. Click &ldquo;Allow &amp; Capture GPS&rdquo;
                    above.
                  </div>
                )}

                {gpsError && (
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
                    {gpsError}
                  </div>
                )}

                <div className="pt-2">
                  <div className="text-xs text-slate-500 mb-2">
                    Desktop Evaluation GPS Presets (test both server-side geofence outcomes):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => applySimulatedCoords(true)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      Simulate Inside Classroom (~6 m)
                    </button>
                    <button
                      type="button"
                      onClick={() => applySimulatedCoords(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      Simulate Outside Campus (~185 m)
                    </button>
                  </div>
                </div>
              </div>

              {/* Step 3: Submit */}
              <div className="p-6 space-y-3">
                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800"
                  >
                    {submitError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>{submitting ? 'Validating on Server...' : 'Mark Attendance'}</span>
                </button>
              </div>
            </form>

            {/* Right: Server Verification Receipt */}
            <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              {receipt ? (
                <div className="space-y-5">
                  <div className="flex items-start gap-3">
                    {receipt.accepted ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-6 h-6 text-red-700 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <h2
                        className={`font-display text-lg font-bold ${
                          receipt.accepted ? 'text-emerald-800' : 'text-red-800'
                        }`}
                      >
                        {receipt.accepted ? 'Attendance Recorded' : 'Attendance Denied'}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        {receipt.message}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 py-4 border-y border-slate-200 text-xs">
                    <div>
                      <div className="text-slate-500">Server Timestamp</div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {formatTimeShort(receipt.serverTime)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Measured Distance</div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {receipt.distanceMeters} m / {receipt.allowedRadiusMeters} m
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 mb-3">
                      Server-Side Validation Breakdown
                    </h3>
                    <ul className="space-y-2.5">
                      {receipt.checks.map((item) => (
                        <li key={item.check} className="flex items-start gap-2.5 text-xs">
                          {item.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <div className="font-medium text-slate-900">{item.check}</div>
                            <div className="text-slate-500 leading-snug">{item.detail}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-slate-900">
                    <ShieldCheck className="w-5 h-5 text-blue-700" />
                    <h2 className="font-display text-base font-semibold">
                      Server Verification Rules
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Every submission is checked independently on the backend before being written
                    to the attendance register and audit log:
                  </p>
                  <ul className="space-y-3 pt-2 border-t border-slate-200 text-xs text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-medium text-slate-900">30-Second Rotating QR</div>
                        <div className="text-slate-500">
                          Tokens expire automatically every 30 seconds to block screenshot sharing.
                        </div>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-medium text-slate-900">20-Meter GPS Geofence</div>
                        <div className="text-slate-500">
                          Haversine distance between your coordinates and classroom must be ≤ 20 m.
                        </div>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <ClipboardCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-medium text-slate-900">
                          Timestamp &amp; Duplicate Check
                        </div>
                        <div className="text-slate-500">
                          Late submissions and repeat attempts in the same session are rejected.
                        </div>
                      </div>
                    </li>
                  </ul>
                </div>
              )}
            </aside>
          </div>
        )}

        {/* VIEW 2: STUDENT ATTENDANCE TRACKER (<75% FLAGGING) */}
        {view === 'tracker' && (
          <div className="space-y-6">
            {!tracker ? (
              <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
            ) : (
              <>
                {/* 3-Column Overall Standing KPI Bar */}
                <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">Overall Attendance</div>
                    <div className="mt-1.5 flex items-baseline gap-2.5">
                      <span
                        className={`font-mono text-3xl font-semibold tabular-nums ${
                          tracker.overall.belowThreshold ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {tracker.overall.percentage.toFixed(1)}%
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          tracker.overall.belowThreshold ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {tracker.overall.belowThreshold ? (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Below 75%</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>On Track</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">Classes Attended</div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
                        {tracker.overall.attended}
                      </span>
                      <span className="text-xs text-slate-500 tabular-nums">
                        / {tracker.overall.total} total classes
                      </span>
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">
                      Subjects Below 75% Minimum
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span
                        className={`font-mono text-3xl font-semibold tabular-nums ${
                          tracker.overall.shortageSubjectsCount > 0
                            ? 'text-red-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {tracker.overall.shortageSubjectsCount}
                      </span>
                      <span className="text-xs text-slate-500">
                        of {tracker.subjects.length} enrolled subjects
                      </span>
                    </div>
                  </div>
                </div>

                {/* Subject-wise Breakdown Table */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Subject-Wise Attendance Breakdown
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Subjects below 75% attendance are marked for academic shortage attention.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setView('skips')}
                      className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                    >
                      Check Safe Skips Margin →
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                          <th className="py-2.5 px-5">Subject</th>
                          <th className="py-2.5 px-4">Faculty</th>
                          <th className="py-2.5 px-4 text-right">Attended</th>
                          <th className="py-2.5 px-4">Percentage</th>
                          <th className="py-2.5 px-5">75% Requirement</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {tracker.subjects.map((sub) => (
                          <tr
                            key={sub.courseCode}
                            className={
                              sub.belowThreshold
                                ? 'bg-red-50/45 hover:bg-red-50/70 transition-colors'
                                : 'hover:bg-slate-50/70 transition-colors'
                            }
                          >
                            <td className="py-3.5 px-5">
                              <div className="font-medium text-slate-900">
                                <span className="font-mono text-xs font-semibold text-slate-700 mr-2">
                                  {sub.courseCode}
                                </span>
                                {sub.subject}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600">
                              {sub.teacherName}
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-right text-slate-800">
                              {sub.attended} / {sub.total}
                            </td>
                            <td className="py-3.5 px-4 w-48">
                              <div className="flex items-center gap-3">
                                <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      sub.belowThreshold ? 'bg-red-600' : 'bg-emerald-600'
                                    }`}
                                    style={{ width: `${Math.min(100, sub.percentage)}%` }}
                                  />
                                </div>
                                <span
                                  className={`font-mono text-xs font-semibold tabular-nums w-12 text-right ${
                                    sub.belowThreshold ? 'text-red-700' : 'text-slate-900'
                                  }`}
                                >
                                  {sub.percentage.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-5">
                              {sub.belowThreshold ? (
                                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    Below 75% · Attend next {sub.classesNeededFor75} class
                                    {sub.classesNeededFor75 === 1 ? '' : 'es'}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    On Track · Can skip {sub.safeSkips} class
                                    {sub.safeSkips === 1 ? '' : 'es'}
                                  </span>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* VIEW 3: SAFE SKIPS PLANNER */}
        {view === 'skips' && (
          <div className="space-y-6">
            {!tracker ? (
              <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
            ) : (
              <>
                {/* 3-Column Hairline KPI Bar */}
                <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">
                      Overall Safe Skips Remaining
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2.5">
                      {tracker.overall.belowThreshold ? (
                        <>
                          <span className="font-mono text-3xl font-semibold tabular-nums text-red-700">
                            0
                          </span>
                          <span className="text-xs font-semibold text-red-700">
                            Attend next {tracker.overall.classesNeededFor75} to reach 75%
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            className={`font-mono text-3xl font-semibold tabular-nums ${
                              tracker.overall.safeSkips > 0
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {tracker.overall.safeSkips}
                          </span>
                          <span className="text-xs text-slate-500">
                            {tracker.overall.safeSkips === 1 ? 'class' : 'classes'} across all
                            subjects
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">
                      Subjects With Skip Margin
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
                        {subjectsWithSkipMargin}
                      </span>
                      <span className="text-xs text-slate-500">
                        of {tracker.subjects.length} subjects
                      </span>
                    </div>
                  </div>

                  <div className="p-5">
                    <div className="text-xs font-medium text-slate-500">
                      Subjects Requiring Recovery
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span
                        className={`font-mono text-3xl font-semibold tabular-nums ${
                          tracker.overall.shortageSubjectsCount > 0
                            ? 'text-red-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {tracker.overall.shortageSubjectsCount}
                      </span>
                      <span className="text-xs text-slate-500">
                        {tracker.overall.shortageSubjectsCount > 0
                          ? 'do not skip these'
                          : 'all subjects ≥ 75%'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-Subject Safe Skip Table + Interactive What-If Simulator */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        How Many Classes Can You Skip Per Subject?
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Calculated strictly against the 75% IIIT Bhopal minimum attendance rule.
                        Use the simulator to preview your percentage if you miss upcoming classes.
                      </p>
                    </div>
                    {hasAnySimulatedSkips && (
                      <button
                        type="button"
                        onClick={() => setSimulatedSkips({})}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Simulator</span>
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                          <th className="py-2.5 px-5">Subject</th>
                          <th className="py-2.5 px-4 text-right">Current Record</th>
                          <th className="py-2.5 px-4 text-right">Current %</th>
                          <th className="py-2.5 px-4">Safe Skips Before &lt;75%</th>
                          <th className="py-2.5 px-5">What-If Skip Simulator</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {tracker.subjects.map((sub) => {
                          const sim = simulatedSkips[sub.courseCode] ?? 0;
                          const projectedTotal = sub.total + sim;
                          const projectedPct =
                            projectedTotal > 0 ? (sub.attended / projectedTotal) * 100 : 100;
                          const projectedBelow = projectedPct < 75;

                          return (
                            <tr
                              key={sub.courseCode}
                              className={
                                sub.belowThreshold
                                  ? 'bg-red-50/40 hover:bg-red-50/65 transition-colors'
                                  : 'hover:bg-slate-50/70 transition-colors'
                              }
                            >
                              <td className="py-3.5 px-5">
                                <div className="font-medium text-slate-900">
                                  <span className="font-mono text-xs font-semibold text-slate-700 mr-2">
                                    {sub.courseCode}
                                  </span>
                                  {sub.subject}
                                </div>
                                <div className="text-xs text-slate-500">{sub.teacherName}</div>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-right text-slate-800 whitespace-nowrap">
                                {sub.attended} / {sub.total}
                              </td>
                              <td
                                className={`py-3.5 px-4 font-mono text-xs font-semibold tabular-nums text-right whitespace-nowrap ${
                                  sub.belowThreshold ? 'text-red-700' : 'text-slate-900'
                                }`}
                              >
                                {sub.percentage.toFixed(1)}%
                              </td>
                              <td className="py-3.5 px-4">
                                {sub.belowThreshold ? (
                                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Cannot skip · Attend next {sub.classesNeededFor75} class
                                      {sub.classesNeededFor75 === 1 ? '' : 'es'}
                                    </span>
                                  </div>
                                ) : sub.safeSkips > 0 ? (
                                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      Can skip {sub.safeSkips} upcoming class
                                      {sub.safeSkips === 1 ? '' : 'es'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>0 safe skips · Next absence drops below 75%</span>
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-5">
                                <div className="flex items-center gap-3">
                                  <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden">
                                    <button
                                      type="button"
                                      disabled={sim <= 0}
                                      onClick={() => adjustSimSkips(sub.courseCode, -1)}
                                      aria-label={`Decrease simulated skips for ${sub.courseCode}`}
                                      className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900 min-w-[3.5rem] text-center">
                                      +{sim} skip{sim === 1 ? '' : 's'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => adjustSimSkips(sub.courseCode, 1)}
                                      aria-label={`Increase simulated skips for ${sub.courseCode}`}
                                      className="p-1.5 text-slate-600 hover:bg-slate-100"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  {sim > 0 ? (
                                    <span
                                      className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                                        projectedBelow ? 'text-red-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      → {projectedPct.toFixed(1)}%{' '}
                                      {projectedBelow ? '(Shortage)' : '(Safe)'}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-400 whitespace-nowrap">
                                      Adjust to test
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* VIEW 4: MY HISTORY */}
        {view === 'history' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Verified Attendance Records
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {history.length} session{history.length === 1 ? '' : 's'}
              </span>
            </div>

            {history.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-slate-800">No attendance recorded yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Scan your professor&apos;s classroom QR code to record your first check-in.
                </p>
                <button
                  type="button"
                  onClick={() => setView('checkin')}
                  className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                >
                  Mark Attendance
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-5">Session</th>
                      <th className="py-2.5 px-4">Course &amp; Faculty</th>
                      <th className="py-2.5 px-4">Room</th>
                      <th className="py-2.5 px-4">Recorded At</th>
                      <th className="py-2.5 px-4 text-right">GPS Distance</th>
                      <th className="py-2.5 px-5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {history.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900">
                          {item.sessionId}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {item.courseCode} · {item.subject}
                          </div>
                          <div className="text-xs text-slate-500">{item.teacherName}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{item.room}</td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700">
                          {formatDateAndTime(item.time)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-right text-slate-700">
                          {item.distanceMeters} m
                        </td>
                        <td className="py-3 px-5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{item.status}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>

      {scannerOpen && (
        <QrScannerModal
          onClose={() => setScannerOpen(false)}
          onScanSuccess={(decoded) => {
            setScannerOpen(false);
            const ok = applyScannedOrPastedText(decoded);
            if (!ok) {
              setSubmitError('Scanned QR code is not a valid RollCall attendance link.');
            }
          }}
        />
      )}
    </div>
  );
}
