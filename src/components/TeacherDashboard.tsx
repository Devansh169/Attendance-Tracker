import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Crosshair,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  History,
  KeyRound,
  Link2,
  LogOut,
  Maximize2,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  StopCircle,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuditLogEntry,
  LinkedSpreadsheetItem,
  LinkedSpreadsheetsState,
  PublicAttendanceSession,
  QrPayloadResponse,
  SessionDetailResponse,
  SessionStatus,
  TeacherTrackerResponse,
  User,
} from '../../shared/types.ts';
import { api, ApiError, formatDateAndTime, formatTimeShort } from '../lib/api.ts';
import {
  buildSessionTabTitle,
  getGoogleSheetsToken,
  initGoogleSheetsAuth,
  signInWithGoogleSheets,
  syncSessionToNewTab,
} from '../lib/googleSheets.ts';
import { DatabaseInspector } from './DatabaseInspector.tsx';
import { LinkedSheetModal } from './LinkedSheetModal.tsx';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';

type TeacherTab = 'live' | 'tracker' | 'sessions' | 'audit' | 'database';
type RosterFilter = 'all' | 'Present' | 'Absent' | 'Rejected';
type TrackerStandingFilter = 'all' | 'below75' | 'onTrack';

interface TeacherDashboardProps {
  user: User;
  onSignOut: () => void;
}

export function TeacherDashboard({ user, onSignOut }: TeacherDashboardProps) {
  const assignedSubjects = useMemo(() => user.assignedSubjects ?? [], [user.assignedSubjects]);

  const [activeTab, setActiveTab] = useState<TeacherTab>('live');
  const [sessions, setSessions] = useState<PublicAttendanceSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [qrPayload, setQrPayload] = useState<QrPayloadResponse | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(30);
  const [customQrBaseUrl, setCustomQrBaseUrl] = useState<string>('');
  const [qrUrlEditorOpen, setQrUrlEditorOpen] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [trackerData, setTrackerData] = useState<TeacherTrackerResponse | null>(null);
  const [trackerCourseFilter, setTrackerCourseFilter] = useState<string>('');
  const [trackerStandingFilter, setTrackerStandingFilter] =
    useState<TrackerStandingFilter>('all');
  const [trackerSearch, setTrackerSearch] = useState('');

  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [rosterSearch, setRosterSearch] = useState('');
  const [auditStatusFilter, setAuditStatusFilter] = useState<'all' | 'Accepted' | 'Rejected'>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const [loadingSessions, setLoadingSessions] = useState(true);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportingTracker, setExportingTracker] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [projectorOpen, setProjectorOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Multi-Spreadsheet Google Sheets state
  const [sheetsState, setSheetsState] = useState<LinkedSpreadsheetsState>({
    activeSpreadsheetId: null,
    spreadsheets: [],
  });
  const [googleConnected, setGoogleConnected] = useState<boolean>(() =>
    Boolean(getGoogleSheetsToken())
  );
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [manualSyncConfirmOpen, setManualSyncConfirmOpen] = useState(false);
  const [pendingAutoSyncDetail, setPendingAutoSyncDetail] =
    useState<SessionDetailResponse | null>(null);

  const syncBusyRef = useRef(false);
  const prevSessionStatusRef = useRef<Record<string, SessionStatus>>({});

  // Create session form state (scoped strictly to professor's assignedSubjects)
  const [courseCode, setCourseCode] = useState(assignedSubjects[0]?.courseCode ?? 'CS301');
  const [subject, setSubject] = useState(assignedSubjects[0]?.subject ?? 'Data Structures & Algorithms');
  const [room, setRoom] = useState('NTB-204 · IIIT Bhopal');
  const [durationMinutes, setDurationMinutes] = useState('15');
  const [radiusMeters, setRadiusMeters] = useState('20');
  const [latitude, setLatitude] = useState('23.2167');
  const [longitude, setLongitude] = useState('77.4084');
  const [creating, setCreating] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const activeSheet: LinkedSpreadsheetItem | null = useMemo(() => {
    if (sheetsState.spreadsheets.length === 0) return null;
    return (
      sheetsState.spreadsheets.find(
        (s) => s.spreadsheetId === sheetsState.activeSpreadsheetId
      ) ?? sheetsState.spreadsheets[0]
    );
  }, [sheetsState]);

  // Initialize Google Sheets auth listener & fetch persisted multi-spreadsheet state
  useEffect(() => {
    const unsubscribe = initGoogleSheetsAuth(
      () => setGoogleConnected(true),
      () => setGoogleConnected(false)
    );
    api
      .getLinkedSheets()
      .then((res) => setSheetsState(res))
      .catch(() => {});
    return () => unsubscribe();
  }, []);

  const loadSessions = useCallback(async (preferredId?: string) => {
    try {
      const res = await api.getSessions();
      setSessions(res.sessions);
      setSelectedSessionId((current) => {
        if (preferredId && res.sessions.some((s) => s.sessionId === preferredId)) {
          return preferredId;
        }
        if (current && res.sessions.some((s) => s.sessionId === current)) {
          return current;
        }
        const active = res.sessions.find((s) => s.status === 'active');
        return active?.sessionId ?? res.sessions[0]?.sessionId ?? null;
      });
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  const loadSelectedSession = useCallback(async (sessionId: string) => {
    try {
      const res = await api.getSessionDetail(sessionId);
      setDetail(res);
      return res;
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load session details.');
      return null;
    }
  }, []);

  const loadQr = useCallback(
    async (sessionId: string, overrideBase?: string) => {
      try {
        const base = overrideBase !== undefined ? overrideBase : customQrBaseUrl;
        const qr = await api.getSessionQr(sessionId, base.trim() || undefined);
        setQrPayload(qr);
        setQrSecondsLeft(qr.secondsRemaining);
      } catch {
        // Handled by session detail state
      }
    },
    [customQrBaseUrl]
  );

  const loadAuditLogs = useCallback(async () => {
    try {
      const statusParam = auditStatusFilter === 'all' ? undefined : auditStatusFilter;
      const res = await api.getAuditLogs({ status: statusParam });
      setAuditLogs(res.logs);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load audit logs.');
    }
  }, [auditStatusFilter]);

  const loadTeacherTracker = useCallback(async () => {
    try {
      const res = await api.getTeacherTracker(trackerCourseFilter || undefined);
      setTrackerData(res);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Unable to load attendance tracker.');
    }
  }, [trackerCourseFilter]);

  /**
   * Core per-class Google Sheet tab sync: creates a new worksheet tab inside the
   * currently selected spreadsheet (or updates it cleanly if already created) and
   * persists the mapping so automatic completion doesn't double-fire.
   */
  const executeTabSync = useCallback(
    async (
      sessionDetail: SessionDetailResponse,
      targetSheet: LinkedSpreadsheetItem | null
    ): Promise<boolean> => {
      if (!targetSheet) return false;
      if (!getGoogleSheetsToken()) {
        setPendingAutoSyncDetail(sessionDetail);
        return false;
      }
      if (syncBusyRef.current) return false;

      syncBusyRef.current = true;
      setSyncingSheet(true);
      setBannerError(null);
      try {
        const existingTabName = targetSheet.syncedSessions?.[sessionDetail.session.sessionId];
        const result = await syncSessionToNewTab(
          targetSheet.spreadsheetId,
          sessionDetail,
          existingTabName
        );
        const updatedState = await api.updateLinkedSheet(targetSheet.spreadsheetId, {
          syncedSessionId: sessionDetail.session.sessionId,
          tabName: result.tabName,
        });
        setSheetsState(updatedState);
        setPendingAutoSyncDetail((cur) =>
          cur?.session.sessionId === sessionDetail.session.sessionId ? null : cur
        );
        setBannerNotice(
          `${result.createdNewTab ? 'Created new tab' : 'Updated tab'} "${result.tabName}" in "${
            targetSheet.spreadsheetTitle
          }" (${result.presentCount} Present, ${result.absentCount} Absent).`
        );
        return true;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to update linked Google Sheet.';
        setBannerError(message);
        if (message.toLowerCase().includes('expired') || message.includes('401')) {
          setGoogleConnected(false);
          setPendingAutoSyncDetail(sessionDetail);
        }
        return false;
      } finally {
        setSyncingSheet(false);
        syncBusyRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!selectedSessionId) return;
    loadSelectedSession(selectedSessionId).then((res) => {
      if (res) {
        prevSessionStatusRef.current[res.session.sessionId] = res.session.status;
      }
    });
    loadQr(selectedSessionId);
  }, [selectedSessionId, loadSelectedSession, loadQr]);

  // Live polling for attendance table + AUTOMATIC new-tab creation on timer expiry (active -> ended)
  useEffect(() => {
    if (!selectedSessionId || activeTab !== 'live') return;
    const interval = window.setInterval(async () => {
      const latest = await loadSelectedSession(selectedSessionId);
      loadSessions(selectedSessionId);
      if (!latest) return;

      const sid = latest.session.sessionId;
      const prevStatus = prevSessionStatusRef.current[sid];
      prevSessionStatusRef.current[sid] = latest.session.status;

      // Detect automatic timer expiration (active -> ended) and trigger new-tab creation
      if (
        prevStatus === 'active' &&
        latest.session.status === 'ended' &&
        activeSheet &&
        activeSheet.autoSyncEnabled &&
        !activeSheet.syncedSessions?.[sid]
      ) {
        if (getGoogleSheetsToken()) {
          await executeTabSync(latest, activeSheet);
        } else {
          setPendingAutoSyncDetail(latest);
        }
      }
    }, 3500);
    return () => window.clearInterval(interval);
  }, [selectedSessionId, activeTab, loadSelectedSession, loadSessions, activeSheet, executeTabSync]);

  // 1-second dynamic QR countdown + automatic 30-second rotation fetch
  useEffect(() => {
    if (!selectedSessionId || !qrPayload || qrPayload.sessionStatus !== 'active') return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(qrPayload.tokenExpiresAt).getTime() - Date.now()) / 1000)
      );
      setQrSecondsLeft(remaining);
      if (remaining <= 0) {
        loadQr(selectedSessionId);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [selectedSessionId, qrPayload, loadQr]);

  useEffect(() => {
    if (activeTab === 'audit') {
      loadAuditLogs();
    } else if (activeTab === 'tracker') {
      loadTeacherTracker();
    }
  }, [activeTab, loadAuditLogs, loadTeacherTracker]);

  const handleCopyLink = async () => {
    if (!qrPayload?.attendanceUrl) return;
    try {
      await navigator.clipboard.writeText(qrPayload.attendanceUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setBannerError('Clipboard permission denied. Copy the link directly from the field.');
    }
  };

  const handleForceRotateQr = async () => {
    if (!selectedSessionId) return;
    try {
      await api.rotateSessionQr(selectedSessionId);
      await loadQr(selectedSessionId);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Could not rotate QR code.');
    }
  };

  const handleEndSession = async () => {
    if (!selectedSessionId) return;
    try {
      await api.endSession(selectedSessionId);
      const [, latestDetail] = await Promise.all([
        loadSessions(selectedSessionId),
        loadSelectedSession(selectedSessionId),
        loadQr(selectedSessionId),
      ]);
      if (latestDetail) {
        prevSessionStatusRef.current[latestDetail.session.sessionId] = 'ended';
        // Reliably trigger new worksheet tab creation when attendance completes
        if (activeSheet && activeSheet.autoSyncEnabled) {
          if (getGoogleSheetsToken()) {
            await executeTabSync(latestDetail, activeSheet);
          } else {
            setPendingAutoSyncDetail(latestDetail);
          }
        }
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Could not end session.');
    }
  };

  const handleSelectActiveSheet = async (spreadsheetId: string) => {
    setBannerError(null);
    try {
      const updated = await api.setActiveSheet(spreadsheetId);
      setSheetsState(updated);
      const chosen = updated.spreadsheets.find((s) => s.spreadsheetId === spreadsheetId);
      if (chosen) {
        setBannerNotice(`Selected "${chosen.spreadsheetTitle}" as target Google Sheet.`);
      }
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Could not switch target sheet.');
    }
  };

  const handleReconnectGoogle = async (syncAfterConnect?: SessionDetailResponse | null) => {
    setBannerError(null);
    try {
      await signInWithGoogleSheets();
      setGoogleConnected(true);
      const targetDetail = syncAfterConnect ?? pendingAutoSyncDetail;
      if (targetDetail && activeSheet) {
        await executeTabSync(targetDetail, activeSheet);
      } else {
        setBannerNotice('Google Sheets connected. New class tabs will sync automatically.');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
    }
  };

  const handleExportExcel = async (session: PublicAttendanceSession) => {
    setExportingId(session.sessionId);
    setBannerError(null);
    try {
      await api.downloadExcel(session.sessionId, session.courseCode);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Excel export failed.');
    } finally {
      setExportingId(null);
    }
  };

  const handleExportTrackerExcel = async () => {
    setExportingTracker(true);
    setBannerError(null);
    try {
      await api.downloadTeacherTrackerExcel(trackerCourseFilter || undefined);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : 'Tracker export failed.');
    } finally {
      setExportingTracker(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setCreateError('Geolocation is not supported in this browser.');
      return;
    }
    setLocatingGps(true);
    setCreateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocatingGps(false);
      },
      () => {
        setCreateError('Location permission denied. Enter classroom coordinates manually.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const matched = assignedSubjects.find((s) => s.courseCode === courseCode);
      const res = await api.createSession({
        courseCode,
        subject: matched ? matched.subject : subject,
        room,
        durationMinutes: Number(durationMinutes),
        radiusMeters: Number(radiusMeters),
        latitude: Number(latitude),
        longitude: Number(longitude),
      });
      setCreateModalOpen(false);
      setActiveTab('live');
      prevSessionStatusRef.current[res.session.sessionId] = res.session.status;
      await loadSessions(res.session.sessionId);
      await loadSelectedSession(res.session.sessionId);
      await loadQr(res.session.sessionId);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Could not create session.');
    } finally {
      setCreating(false);
    }
  };

  const filteredRoster = useMemo(() => {
    if (!detail) return [];
    const q = rosterSearch.trim().toLowerCase();
    return detail.roster.filter((row) => {
      if (rosterFilter !== 'all' && row.status !== rosterFilter) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.scholarId.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q)
      );
    });
  }, [detail, rosterFilter, rosterSearch]);

  const filteredTrackerStudents = useMemo(() => {
    if (!trackerData) return [];
    const q = trackerSearch.trim().toLowerCase();
    return trackerData.students.filter((stu) => {
      if (trackerStandingFilter === 'below75' && !stu.belowThreshold) return false;
      if (trackerStandingFilter === 'onTrack' && stu.belowThreshold) return false;
      if (!q) return true;
      return (
        stu.name.toLowerCase().includes(q) ||
        stu.scholarId.toLowerCase().includes(q) ||
        stu.email.toLowerCase().includes(q)
      );
    });
  }, [trackerData, trackerStandingFilter, trackerSearch]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (!q) return true;
      return (
        log.studentName.toLowerCase().includes(q) ||
        (log.scholarId ?? '').toLowerCase().includes(q) ||
        log.email.toLowerCase().includes(q) ||
        log.sessionId.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch]);

  const currentSession = detail?.session ?? null;
  const attendancePct =
    currentSession && currentSession.totalStudents > 0
      ? ((currentSession.presentCount / currentSession.totalStudents) * 100).toFixed(1)
      : '0.0';

  const currentSessionTabName =
    currentSession && activeSheet
      ? activeSheet.syncedSessions?.[currentSession.sessionId] ??
        buildSessionTabTitle(
          currentSession.courseCode,
          currentSession.startTime,
          currentSession.sessionId
        )
      : '';
  const currentSessionAlreadySynced = Boolean(
    currentSession && activeSheet?.syncedSessions?.[currentSession.sessionId]
  );

  const tabTitles: Record<TeacherTab, string> = {
    live: 'Live Session',
    tracker: 'Attendance Tracker (<75%)',
    sessions: 'All Sessions',
    audit: 'Audit Log',
    database: 'Database',
  };

  const navItems: Array<{ id: TeacherTab; label: string; icon: React.ReactNode }> = [
    { id: 'live', label: 'Live Session', icon: <QrCode className="w-4 h-4" /> },
    { id: 'tracker', label: 'Tracker (<75%)', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'sessions', label: 'Sessions', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Log', icon: <History className="w-4 h-4" /> },
    { id: 'database', label: 'Database', icon: <Database className="w-4 h-4" /> },
  ];

  const subjectCodesSummary =
    assignedSubjects.length > 0
      ? assignedSubjects.map((s) => s.courseCode).join(' · ')
      : 'All Assigned';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            RollCall
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Teacher navigation">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-1">
          <div className="px-2 py-1.5">
            <div className="text-sm font-semibold text-slate-900 truncate">{user.name}</div>
            <div className="text-xs font-mono text-slate-500 truncate">{user.email}</div>
            {assignedSubjects.length > 0 && (
              <div className="mt-1 text-xs text-slate-600 truncate">
                Subjects: <span className="font-mono font-medium">{subjectCodesSummary}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setChangePasswordOpen(true)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change Password</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Breadcrumb Bar */}
        <header className="h-16 px-4 sm:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-display font-bold text-slate-900 lg:hidden whitespace-nowrap">
              RollCall
            </span>
            <span className="text-slate-400 lg:hidden">/</span>
            <span className="hidden lg:inline text-slate-500 whitespace-nowrap">
              {subjectCodesSummary}
            </span>
            <span className="hidden lg:inline text-slate-300">/</span>
            <span className="font-semibold text-slate-900 truncate">{tabTitles[activeTab]}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCreateModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Start Attendance</span>
            </button>
            <button
              type="button"
              onClick={() => setChangePasswordOpen(true)}
              aria-label="Change password"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Nav Strip */}
        <div className="lg:hidden px-4 py-2 bg-white border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-blue-50 text-blue-800 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Actionable Banner when a Session Completes without an active Google OAuth token */}
          {pendingAutoSyncDetail && activeSheet && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  Session{' '}
                  <strong className="font-mono">{pendingAutoSyncDetail.session.sessionId}</strong>{' '}
                  completed, but your Google sign-in token needs to be reconnected to add the new
                  class tab to <strong>{activeSheet.spreadsheetTitle}</strong>.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncingSheet}
                  onClick={() => handleReconnectGoogle(pendingAutoSyncDetail)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg whitespace-nowrap"
                >
                  {syncingSheet ? 'Creating Tab...' : 'Reconnect Google & Create Tab'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAutoSyncDetail(null)}
                  className="text-amber-800 hover:text-amber-950 font-medium whitespace-nowrap"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {bannerError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-red-700 hover:text-red-900 font-medium whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {bannerNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-4 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900"
            >
              <span>{bannerNotice}</span>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                className="text-emerald-800 hover:text-emerald-950 font-medium whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* TAB 1: LIVE SESSION */}
          {activeTab === 'live' && (
            <>
              {loadingSessions ? (
                <div className="space-y-4">
                  <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                  <div className="h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
                </div>
              ) : !currentSession ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    No attendance sessions yet for your assigned subjects
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Start a session for {subjectCodesSummary} to generate a rotating 30-second QR
                    code and monitor live check-ins.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Start Attendance Session</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Session Header & Actions */}
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-700">
                          {currentSession.sessionId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{currentSession.room}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {currentSession.status === 'active' ? 'Open for check-in' : 'Closed'}
                        </span>
                      </div>
                      <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900">
                        {currentSession.courseCode} · {currentSession.subject}
                      </h1>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="session-select" className="sr-only">
                        Select attendance session
                      </label>
                      <select
                        id="session-select"
                        value={selectedSessionId ?? ''}
                        onChange={(e) => setSelectedSessionId(e.target.value)}
                        className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      >
                        {sessions.map((s) => (
                          <option key={s.sessionId} value={s.sessionId}>
                            {s.sessionId} · {s.courseCode} (
                            {s.status === 'active' ? 'Active' : 'Ended'})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={exportingId === currentSession.sessionId}
                        onClick={() => handleExportExcel(currentSession)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          {exportingId === currentSession.sessionId
                            ? 'Generating...'
                            : 'Export Excel (.xlsx)'}
                        </span>
                      </button>

                      {currentSession.status === 'active' && (
                        <button
                          type="button"
                          onClick={handleEndSession}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <StopCircle className="w-3.5 h-3.5" />
                          <span>End Session</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Multi-Spreadsheet Selector & Per-Class Tab Sync Bar */}
                  <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs min-w-0">
                      <div className="flex items-center gap-2 shrink-0">
                        <Link2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="font-semibold text-slate-900 whitespace-nowrap">
                          Google Sheet:
                        </span>
                      </div>

                      {sheetsState.spreadsheets.length > 0 && activeSheet ? (
                        <>
                          <label htmlFor="linked-sheet-dropdown" className="sr-only">
                            Select linked Google Spreadsheet
                          </label>
                          <select
                            id="linked-sheet-dropdown"
                            value={activeSheet.spreadsheetId}
                            onChange={(e) => handleSelectActiveSheet(e.target.value)}
                            className="max-w-xs px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          >
                            {sheetsState.spreadsheets.map((item) => (
                              <option key={item.spreadsheetId} value={item.spreadsheetId}>
                                {item.spreadsheetTitle}
                              </option>
                            ))}
                          </select>

                          <span className="text-slate-600">
                            {currentSessionAlreadySynced ? (
                              <span className="text-emerald-700 font-medium">
                                Tab synced:{' '}
                                <span className="font-mono">{currentSessionTabName}</span>
                              </span>
                            ) : activeSheet.autoSyncEnabled ? (
                              googleConnected ? (
                                <span>
                                  Auto-creates tab{' '}
                                  <span className="font-mono text-slate-800">
                                    {currentSessionTabName}
                                  </span>{' '}
                                  when class ends
                                </span>
                              ) : (
                                <span className="text-amber-700 font-medium">
                                  Reconnect Google to auto-create tab on completion
                                </span>
                              )
                            ) : (
                              <span>Manual tab sync</span>
                            )}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-600">
                          Link one or more Google Sheets to automatically add a new Present/Absent
                          tab after every class.
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeSheet && !googleConnected && (
                        <button
                          type="button"
                          onClick={() => handleReconnectGoogle(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                        >
                          Reconnect Google
                        </button>
                      )}
                      {activeSheet && googleConnected && detail && (
                        <button
                          type="button"
                          disabled={syncingSheet}
                          onClick={() => setManualSyncConfirmOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${syncingSheet ? 'animate-spin' : ''}`}
                          />
                          <span>
                            {syncingSheet
                              ? 'Writing Tab...'
                              : currentSessionAlreadySynced
                              ? 'Update Class Tab'
                              : 'Create Class Tab'}
                          </span>
                        </button>
                      )}
                      {activeSheet && (
                        <a
                          href={activeSheet.spreadsheetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                        >
                          <span>Open Sheet</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setSheetModalOpen(true)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {sheetsState.spreadsheets.length > 0
                          ? `Manage Sheets (${sheetsState.spreadsheets.length})`
                          : 'Link Google Sheet'}
                      </button>
                    </div>
                  </div>

                  {/* 4-Column Hairline KPI Bar */}
                  <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Present</div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-semibold tabular-nums text-emerald-700">
                          {currentSession.presentCount}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          / {currentSession.totalStudents} students
                        </span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Absent</div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
                          {currentSession.absentCount}
                        </span>
                        <span className="text-xs text-slate-500">not marked</span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Attendance Rate</div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900">
                          {attendancePct}%
                        </span>
                        <span className="text-xs text-slate-500">verified</span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Window &amp; Geofence</div>
                      <div className="mt-1.5 font-mono text-sm font-medium tabular-nums text-slate-900">
                        {formatTimeShort(currentSession.startTime)} –{' '}
                        {formatTimeShort(currentSession.endTime)}
                      </div>
                      <div className="mt-1 font-mono text-xs tabular-nums text-slate-500">
                        {currentSession.latitude.toFixed(4)}, {currentSession.longitude.toFixed(4)}{' '}
                        · ≤ {currentSession.radiusMeters} m
                      </div>
                    </div>
                  </div>

                  {/* Primary 2-Column Workspace: Dynamic QR + Live Table */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                    {/* Left: Dynamic 30s QR Code Panel */}
                    <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            Dynamic QR Code
                          </h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Auto-rotates every 30 seconds
                          </p>
                        </div>
                        {currentSession.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => setProjectorOpen(true)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Projector</span>
                          </button>
                        )}
                      </div>

                      {currentSession.status === 'active' && qrPayload ? (
                        <div className="mt-5">
                          <div className="flex justify-center p-4 bg-slate-50 border border-slate-200 rounded-lg">
                            <img
                              src={qrPayload.qrDataUrl}
                              alt={`Dynamic attendance QR code for session ${currentSession.sessionId}`}
                              className="w-56 h-56 object-contain"
                            />
                          </div>

                          {/* 30-Second Countdown */}
                          <div className="mt-4">
                            <div className="flex items-center justify-between text-xs mb-1.5">
                              <span className="text-slate-600">Next token rotation</span>
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  qrSecondsLeft <= 7 ? 'text-amber-700' : 'text-slate-900'
                                }`}
                              >
                                {qrSecondsLeft}s
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  qrSecondsLeft <= 7 ? 'bg-amber-600' : 'bg-blue-700'
                                }`}
                                style={{
                                  width: `${Math.min(
                                    100,
                                    (qrSecondsLeft / qrPayload.rotationIntervalSeconds) * 100
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>

                          {/* Active Token & Deep Link */}
                          <div className="mt-5 pt-5 border-t border-slate-200 space-y-3">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-slate-500">Current Token</span>
                              <span className="font-mono font-medium text-slate-900">
                                {qrPayload.token}
                              </span>
                            </div>

                            <div>
                              <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                                <span>Attendance Deep-Link URL</span>
                                <button
                                  type="button"
                                  onClick={() => setQrUrlEditorOpen((v) => !v)}
                                  className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap"
                                >
                                  <Globe className="w-3 h-3" />
                                  <span>
                                    {qrUrlEditorOpen ? 'Hide Base URL' : 'Change Base URL'}
                                  </span>
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  readOnly
                                  value={qrPayload.attendanceUrl}
                                  aria-label="Attendance deep-link URL"
                                  className="flex-1 min-w-0 px-2.5 py-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
                                />
                                <button
                                  type="button"
                                  onClick={handleCopyLink}
                                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                  {copiedLink ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              {qrPayload.isDevPreviewOrigin && (
                                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                                  QR automatically uses your Shareable App URL (
                                  <span className="font-mono text-slate-800">ais-pre-…</span>) so
                                  phones open the login page cleanly.
                                </p>
                              )}

                              {qrUrlEditorOpen && (
                                <div className="mt-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                                  <label
                                    htmlFor="qr-base-url"
                                    className="block text-xs font-medium text-slate-700"
                                  >
                                    Custom Public Base URL (optional)
                                  </label>
                                  <div className="flex items-center gap-2">
                                    <input
                                      id="qr-base-url"
                                      type="url"
                                      value={customQrBaseUrl}
                                      onChange={(e) => setCustomQrBaseUrl(e.target.value)}
                                      placeholder="https://your-deployed-app.vercel.app"
                                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        loadQr(currentSession.sessionId, customQrBaseUrl)
                                      }
                                      className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                                    >
                                      Apply
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={handleForceRotateQr}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Rotate QR Immediately</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-5 p-6 text-center bg-slate-50 border border-slate-200 rounded-lg">
                          <p className="text-sm font-medium text-slate-800">Session Closed</p>
                          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                            QR check-in ended at {formatTimeShort(currentSession.endTime)}. You
                            can inspect records, create/update this class&apos;s Google Sheet tab,
                            or export Excel.
                          </p>
                        </div>
                      )}
                    </section>

                    {/* Right: Live Attendance Table */}
                    <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                          {(
                            [
                              { id: 'all', label: `All (${detail?.roster.length ?? 0})` },
                              { id: 'Present', label: `Present (${currentSession.presentCount})` },
                              { id: 'Absent', label: `Absent (${currentSession.absentCount})` },
                              {
                                id: 'Rejected',
                                label: `Rejected (${
                                  detail?.roster.filter((r) => r.status === 'Rejected').length ?? 0
                                })`,
                              },
                            ] as Array<{ id: RosterFilter; label: string }>
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setRosterFilter(tab.id)}
                              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                                rosterFilter === tab.id
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        <div className="relative w-full sm:w-56">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={rosterSearch}
                            onChange={(e) => setRosterSearch(e.target.value)}
                            placeholder="Search student or Scholar ID..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          />
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                              <th className="py-2.5 px-5">Student</th>
                              <th className="py-2.5 px-4">Scholar ID</th>
                              <th className="py-2.5 px-4">Time</th>
                              <th className="py-2.5 px-4 text-right">GPS</th>
                              <th className="py-2.5 px-5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {filteredRoster.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={5}
                                  className="py-10 px-6 text-center text-sm text-slate-500"
                                >
                                  No students match the current filter.
                                </td>
                              </tr>
                            ) : (
                              filteredRoster.map((row) => (
                                <tr key={row.uid} className="hover:bg-slate-50/70 transition-colors">
                                  <td className="py-2.5 px-5">
                                    <div className="font-medium text-slate-900">{row.name}</div>
                                    <div className="text-xs font-mono text-slate-500">
                                      {row.email}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-700">
                                    {row.scholarId}
                                  </td>
                                  <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-700">
                                    {formatTimeShort(row.time)}
                                  </td>
                                  <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-right text-slate-700">
                                    {typeof row.distanceMeters === 'number'
                                      ? `${row.distanceMeters} m`
                                      : '—'}
                                  </td>
                                  <td className="py-2.5 px-5">
                                    {row.status === 'Present' ? (
                                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>Accepted</span>
                                      </span>
                                    ) : row.status === 'Rejected' ? (
                                      <div>
                                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
                                          <XCircle className="w-3.5 h-3.5" />
                                          <span>Denied</span>
                                        </span>
                                        {row.reason && (
                                          <div className="text-xs text-slate-500 mt-0.5 max-w-xs truncate">
                                            {row.reason}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
                                        <Minus className="w-3.5 h-3.5" />
                                        <span>Absent</span>
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                </>
              )}
            </>
          )}

          {/* TAB 2: PROFESSOR ATTENDANCE TRACKER (<75% SHORTAGE FLAGGING, SUBJECT-SCOPED) */}
          {activeTab === 'tracker' && (
            <div className="space-y-6">
              {!trackerData ? (
                <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                        Student Attendance Tracker
                      </h1>
                      <p className="mt-1 text-xs text-slate-500">
                        Strictly scoped to your assigned subjects ({subjectCodesSummary}). Students
                        below 75% are flagged automatically.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="tracker-subject-filter" className="sr-only">
                        Filter by assigned subject
                      </label>
                      <select
                        id="tracker-subject-filter"
                        value={trackerCourseFilter}
                        onChange={(e) => setTrackerCourseFilter(e.target.value)}
                        className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      >
                        <option value="">All My Subjects ({subjectCodesSummary})</option>
                        {trackerData.availableSubjects.map((sub) => (
                          <option key={sub.courseCode} value={sub.courseCode}>
                            {sub.courseCode} · {sub.subject} ({sub.totalSessions} classes)
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={exportingTracker}
                        onClick={handleExportTrackerExcel}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          {exportingTracker ? 'Exporting...' : 'Export Tracker (.xlsx)'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 4-Column Summary KPI Bar */}
                  <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Total Students</div>
                      <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-900">
                        {trackerData.summary.totalStudents}
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">On Track (≥ 75%)</div>
                      <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-emerald-700">
                        {trackerData.summary.onTrackCount}
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">
                        Below 75% (Flagged)
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-semibold tabular-nums text-red-700">
                          {trackerData.summary.belowThresholdCount}
                        </span>
                        <span className="text-xs text-red-700 font-medium">shortage</span>
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="text-xs font-medium text-slate-500">Class Average</div>
                      <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-slate-900">
                        {trackerData.summary.averagePercentage.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* Tracker Roster Table */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setTrackerStandingFilter('all')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                            trackerStandingFilter === 'all'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          All Students ({trackerData.summary.totalStudents})
                        </button>
                        <button
                          type="button"
                          onClick={() => setTrackerStandingFilter('below75')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                            trackerStandingFilter === 'below75'
                              ? 'bg-white text-red-700 shadow-xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Below 75% ({trackerData.summary.belowThresholdCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setTrackerStandingFilter('onTrack')}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                            trackerStandingFilter === 'onTrack'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          On Track ({trackerData.summary.onTrackCount})
                        </button>
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={trackerSearch}
                          onChange={(e) => setTrackerSearch(e.target.value)}
                          placeholder="Search Scholar ID or name..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                            <th className="py-2.5 px-5">Scholar ID</th>
                            <th className="py-2.5 px-4">Student</th>
                            {!trackerCourseFilter && (
                              <th className="py-2.5 px-4">My Subjects Breakdown</th>
                            )}
                            <th className="py-2.5 px-4 text-right">Attended</th>
                            <th className="py-2.5 px-4">Attendance %</th>
                            <th className="py-2.5 px-5">Standing</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-sm">
                          {filteredTrackerStudents.length === 0 ? (
                            <tr>
                              <td
                                colSpan={trackerCourseFilter ? 5 : 6}
                                className="py-10 px-6 text-center text-sm text-slate-500"
                              >
                                No students match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            filteredTrackerStudents.map((stu) => (
                              <tr
                                key={stu.uid}
                                className={
                                  stu.belowThreshold
                                    ? 'bg-red-50/45 hover:bg-red-50/75 transition-colors'
                                    : 'hover:bg-slate-50/70 transition-colors'
                                }
                              >
                                <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                                  {stu.scholarId}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="font-medium text-slate-900">{stu.name}</div>
                                  <div className="text-xs font-mono text-slate-500">
                                    {stu.email}
                                  </div>
                                </td>
                                {!trackerCourseFilter && (
                                  <td className="py-3 px-4">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                                      {stu.subjects.map((sub) => (
                                        <span
                                          key={sub.courseCode}
                                          className={
                                            sub.belowThreshold
                                              ? 'text-red-700 font-semibold'
                                              : 'text-slate-600'
                                          }
                                        >
                                          {sub.courseCode}: {sub.percentage.toFixed(0)}%
                                        </span>
                                      ))}
                                    </div>
                                  </td>
                                )}
                                <td className="py-3 px-4 font-mono text-xs tabular-nums text-right text-slate-800 whitespace-nowrap">
                                  {stu.attended} / {stu.total}
                                </td>
                                <td className="py-3 px-4 w-44">
                                  <div className="flex items-center gap-2.5">
                                    <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          stu.belowThreshold ? 'bg-red-600' : 'bg-emerald-600'
                                        }`}
                                        style={{ width: `${Math.min(100, stu.percentage)}%` }}
                                      />
                                    </div>
                                    <span
                                      className={`font-mono text-xs font-semibold tabular-nums w-12 text-right ${
                                        stu.belowThreshold ? 'text-red-700' : 'text-slate-900'
                                      }`}
                                    >
                                      {stu.percentage.toFixed(1)}%
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3 px-5 whitespace-nowrap">
                                  {stu.belowThreshold ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      <span>Below 75% · Shortage</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>On Track</span>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: ALL SESSIONS (SUBJECT-SCOPED) */}
          {activeTab === 'sessions' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-base font-semibold text-slate-900">
                    My Subject Sessions ({subjectCodesSummary})
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select any session to monitor live QR attendance, create its Google Sheet tab,
                    or export Excel (.xlsx).
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {sessions.length} total
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-5">Session ID</th>
                      <th className="py-2.5 px-4">Course &amp; Room</th>
                      <th className="py-2.5 px-4">Window</th>
                      <th className="py-2.5 px-4 text-right">Present</th>
                      <th className="py-2.5 px-4 text-right">Absent</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {sessions.map((s) => (
                      <tr key={s.sessionId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900">
                          {s.sessionId}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {s.courseCode} · {s.subject}
                          </div>
                          <div className="text-xs text-slate-500">
                            {s.room} · {s.teacherName}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600">
                          {formatDateAndTime(s.startTime)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-right font-semibold text-emerald-700">
                          {s.presentCount}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-right text-slate-600">
                          {s.absentCount}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          {s.status === 'active' ? (
                            <span className="text-emerald-700">Active</span>
                          ) : (
                            <span className="text-slate-500">Ended</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSessionId(s.sessionId);
                                setActiveTab('live');
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              disabled={exportingId === s.sessionId}
                              onClick={() => handleExportExcel(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>.xlsx</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: AUDIT LOG (SUBJECT-SCOPED) */}
          {activeTab === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-base font-semibold text-slate-900">
                    Attendance Audit Log ({subjectCodesSummary})
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every accepted and rejected check-in attempt for your assigned subjects.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['all', 'Accepted', 'Rejected'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setAuditStatusFilter(status)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          auditStatusFilter === status
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {status === 'all' ? 'All Events' : status}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-52">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter by Scholar ID or session..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Time</th>
                      <th className="py-2.5 px-4">Student &amp; Scholar ID</th>
                      <th className="py-2.5 px-4">Session</th>
                      <th className="py-2.5 px-4">Coordinates</th>
                      <th className="py-2.5 px-4 text-right">Distance</th>
                      <th className="py-2.5 px-4">Browser · IP</th>
                      <th className="py-2.5 px-4">Result &amp; Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 px-6 text-center text-sm text-slate-500">
                          No audit log entries match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatTimeShort(log.time)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">
                              {log.studentName}{' '}
                              {log.scholarId && (
                                <span className="font-mono text-slate-500">({log.scholarId})</span>
                              )}
                            </div>
                            <div className="font-mono text-slate-500">{log.email}</div>
                          </td>
                          <td className="py-3 px-4 font-mono font-medium text-slate-800 whitespace-nowrap">
                            {log.sessionId}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {log.latitude.toFixed(5)}, {log.longitude.toFixed(5)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                            {log.distanceMeters} m
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            <div>{log.browser}</div>
                            <div className="font-mono text-slate-400">{log.ip}</div>
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div
                              className={`font-semibold ${
                                log.status === 'Accepted' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {log.status}
                            </div>
                            <div className="text-slate-600 mt-0.5 leading-snug">{log.reason}</div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: DATABASE INSPECTOR */}
          {activeTab === 'database' && (
            <DatabaseInspector
              onDatabaseReset={() => {
                loadSessions();
                loadTeacherTracker();
              }}
            />
          )}
        </main>
      </div>

      {/* Multi-Spreadsheet Management Modal */}
      {sheetModalOpen && (
        <LinkedSheetModal
          sheetsState={sheetsState}
          onStateUpdated={(nextState, notice) => {
            setSheetsState(nextState);
            setGoogleConnected(Boolean(getGoogleSheetsToken()));
            if (notice) setBannerNotice(notice);
          }}
          onClose={() => setSheetModalOpen(false)}
        />
      )}

      {/* Change Password Modal */}
      {changePasswordOpen && (
        <ChangePasswordModal
          userEmail={user.email}
          onClose={() => setChangePasswordOpen(false)}
        />
      )}

      {/* Explicit Confirmation Modal for Manual Per-Class Sheet Tab Sync */}
      {manualSyncConfirmOpen && activeSheet && detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Google Sheet tab creation"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {currentSessionAlreadySynced ? 'Update' : 'Create'} Class Tab in &ldquo;
              {activeSheet.spreadsheetTitle}&rdquo;?
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will {currentSessionAlreadySynced ? 'refresh' : 'add a new worksheet tab'}{' '}
              named{' '}
              <span className="font-mono font-semibold text-slate-900">
                {currentSessionTabName}
              </span>{' '}
              containing all{' '}
              <span className="font-mono font-semibold text-slate-900">
                {detail.roster.length}
              </span>{' '}
              students ({detail.session.presentCount} Present, {detail.session.absentCount}{' '}
              Absent) for session{' '}
              <span className="font-mono font-semibold text-slate-900">
                {detail.session.sessionId}
              </span>
              . Other tabs in this spreadsheet will not be modified.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualSyncConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={syncingSheet}
                onClick={async () => {
                  setManualSyncConfirmOpen(false);
                  await executeTabSync(detail, activeSheet);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
              >
                {currentSessionAlreadySynced ? 'Confirm & Update Tab' : 'Confirm & Create Tab'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Session Modal (Scoped to Professor's Assigned Subjects) */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Start new attendance session"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Start Attendance Session
              </h2>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSession} className="p-6 space-y-4">
              {assignedSubjects.length > 0 ? (
                <div>
                  <label
                    htmlFor="sess-assigned-subject"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Assigned Subject
                  </label>
                  <select
                    id="sess-assigned-subject"
                    value={courseCode}
                    onChange={(e) => {
                      const nextCode = e.target.value;
                      setCourseCode(nextCode);
                      const found = assignedSubjects.find((s) => s.courseCode === nextCode);
                      if (found) setSubject(found.subject);
                    }}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    {assignedSubjects.map((sub) => (
                      <option key={sub.courseCode} value={sub.courseCode}>
                        {sub.courseCode} · {sub.subject}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="sess-code"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Course Code
                    </label>
                    <input
                      id="sess-code"
                      type="text"
                      required
                      value={courseCode}
                      onChange={(e) => setCourseCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                  <div className="col-span-2">
                    <label
                      htmlFor="sess-subject"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Subject Name
                    </label>
                    <input
                      id="sess-subject"
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label
                    htmlFor="sess-room"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Classroom / Hall
                  </label>
                  <input
                    id="sess-room"
                    type="text"
                    required
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sess-duration"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Window (min)
                  </label>
                  <input
                    id="sess-duration"
                    type="number"
                    min={1}
                    max={240}
                    required
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-900">
                    Classroom GPS Geofence
                  </span>
                  <button
                    type="button"
                    disabled={locatingGps}
                    onClick={handleUseCurrentGps}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>{locatingGps ? 'Locating...' : 'Use Current GPS'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="sess-lat"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Latitude
                    </label>
                    <input
                      id="sess-lat"
                      type="number"
                      step="any"
                      required
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sess-lng"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Longitude
                    </label>
                    <input
                      id="sess-lng"
                      type="number"
                      step="any"
                      required
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sess-radius"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Radius (m)
                    </label>
                    <input
                      id="sess-radius"
                      type="number"
                      min={5}
                      max={500}
                      required
                      value={radiusMeters}
                      onChange={(e) => setRadiusMeters(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>
              </div>

              {createError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                  {createError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {creating ? 'Creating Session...' : 'Start & Generate QR'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Classroom Projector Modal */}
      {projectorOpen && currentSession && qrPayload && (
        <div
          className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col justify-between p-8 sm:p-12"
          role="dialog"
          aria-modal="true"
          aria-label="Classroom QR Projector View"
        >
          <div className="flex items-center justify-between gap-6">
            <div>
              <div className="text-sm text-slate-400">
                {currentSession.courseCode} · {currentSession.room}
              </div>
              <h2 className="font-display text-3xl font-bold tracking-tight mt-1">
                {currentSession.subject}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setProjectorOpen(false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <X className="w-4 h-4" />
              <span>Exit Projector</span>
            </button>
          </div>

          <div className="flex flex-col items-center justify-center my-6">
            <div className="p-6 bg-white rounded-2xl">
              <img
                src={qrPayload.qrDataUrl}
                alt={`Large classroom QR for ${currentSession.sessionId}`}
                className="w-72 h-72 sm:w-96 sm:h-96 object-contain"
              />
            </div>

            <div className="mt-6 w-full max-w-md">
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="text-slate-300">
                  Session{' '}
                  <span className="font-mono font-semibold text-white">
                    {currentSession.sessionId}
                  </span>
                </span>
                <span className="font-mono font-semibold tabular-nums text-white">
                  Refreshes in {qrSecondsLeft}s
                </span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      (qrSecondsLeft / qrPayload.rotationIntervalSeconds) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-800 pt-5 text-sm text-slate-400">
            <span>
              Scan with your phone camera · Must be within {currentSession.radiusMeters} m of
              classroom
            </span>
            <span className="font-mono tabular-nums text-white font-semibold">
              {currentSession.presentCount} / {currentSession.totalStudents} Present
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
