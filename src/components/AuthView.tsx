import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  KeyRound,
  Lock,
  Mail,
  Plus,
  QrCode,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type { AssignedSubject, IssuedCredentialPreview, User, UserRole } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';

interface AuthViewProps {
  onAuthenticated: (user: User, token: string) => void;
  pendingDeepLink: { sessionId: string; token: string } | null;
}

export function AuthView({ onAuthenticated, pendingDeepLink }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [assignedSubjects, setAssignedSubjects] = useState<AssignedSubject[]>([
    { courseCode: 'CS309', subject: 'Operating Systems' },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [issuedAccounts, setIssuedAccounts] = useState<IssuedCredentialPreview[]>([]);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    api
      .getIssuedCredentials()
      .then((res) => {
        if (res.enabled) {
          setIssuedAccounts(res.accounts);
        }
      })
      .catch(() => {
        // Ignore if issued credentials directory is unavailable
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        onAuthenticated(res.user, res.token);
      } else {
        const cleanedSubjects =
          role === 'teacher'
            ? assignedSubjects
                .map((s) => ({
                  courseCode: s.courseCode.trim().toUpperCase(),
                  subject: s.subject.trim(),
                }))
                .filter((s) => s.courseCode.length >= 2 && s.subject.length >= 2)
            : undefined;

        const res = await api.register({
          name,
          email,
          password,
          role,
          assignedSubjects: cleanedSubjects,
        });
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleFillCredentials = (acct: IssuedCredentialPreview) => {
    setMode('login');
    setEmail(acct.email);
    setPassword(acct.initialPassword ?? '');
    setError(null);
  };

  const handleCopyPassword = async (acct: IssuedCredentialPreview) => {
    if (!acct.initialPassword) return;
    try {
      await navigator.clipboard.writeText(acct.initialPassword);
      setCopiedUid(acct.uid);
      window.setTimeout(() => setCopiedUid(null), 1800);
    } catch {
      // Fallback: fill directly into form
      handleFillCredentials(acct);
    }
  };

  const updateSubjectRow = (index: number, field: keyof AssignedSubject, value: string) => {
    setAssignedSubjects((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const addSubjectRow = () => {
    setAssignedSubjects((prev) => [...prev, { courseCode: '', subject: '' }]);
  };

  const removeSubjectRow = (index: number) => {
    setAssignedSubjects((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const facultyAccounts = issuedAccounts.filter((a) => a.role === 'teacher');
  const studentAccounts = issuedAccounts.filter((a) => a.role === 'student');

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Auth Workspace */}
      <div className="lg:col-span-6 flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16 xl:px-20">
        <header className="flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RollCall
          </span>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            IIIT Bhopal · Attendance Portal
          </span>
        </header>

        <main className="w-full max-w-md mx-auto my-8">
          {pendingDeepLink && (
            <div className="mb-6 p-4 rounded-lg border border-blue-200 bg-blue-50/70 text-slate-900">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-900">
                <QrCode className="w-4 h-4 shrink-0" />
                <span>Attendance QR Link Detected</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                Sign in with your IIIT Bhopal Scholar ID email and password to verify GPS and
                record attendance for session{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {pendingDeepLink.sessionId}
                </span>
                .
              </p>
            </div>
          )}

          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            {mode === 'login' ? 'Sign in to RollCall' : 'Register IIIT Bhopal account'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Use your issued randomized password or your custom password. You can change your
            password anytime after signing in.
          </p>

          {/* Segmented Mode Control */}
          <div
            className="mt-6 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 px-4 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Raghav Gupta"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-role"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Account Role
                  </label>
                  <select
                    id="auth-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  >
                    <option value="student">Student (Scholar_id@iiitbhopal.ac.in)</option>
                    <option value="teacher">Professor (name.surname@iiitbhopal.ac.in)</option>
                  </select>
                </div>

                {role === 'teacher' && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        Assigned Subjects (scopes attendance visibility)
                      </span>
                      <button
                        type="button"
                        onClick={addSubjectRow}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Subject</span>
                      </button>
                    </div>
                    {assignedSubjects.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          required
                          value={row.courseCode}
                          onChange={(e) =>
                            updateSubjectRow(idx, 'courseCode', e.target.value.toUpperCase())
                          }
                          placeholder="CS309"
                          aria-label={`Course code ${idx + 1}`}
                          className="col-span-4 px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                        <input
                          type="text"
                          required
                          value={row.subject}
                          onChange={(e) => updateSubjectRow(idx, 'subject', e.target.value)}
                          placeholder="Operating Systems"
                          aria-label={`Subject name ${idx + 1}`}
                          className="col-span-7 px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                        <button
                          type="button"
                          disabled={assignedSubjects.length <= 1}
                          onClick={() => removeSubjectRow(idx)}
                          aria-label="Remove subject"
                          className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                IIIT Bhopal Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'register' && role === 'teacher'
                      ? 'name.surname@iiitbhopal.ac.in'
                      : 'meera.sharma@iiitbhopal.ac.in or 26U020013@iiitbhopal.ac.in'
                  }
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
              {mode === 'register' && role === 'student' && (
                <p className="mt-1 text-xs text-slate-500">
                  Format: year + U + batch + 4-digit roll (e.g. 26U020013@iiitbhopal.ac.in)
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 4}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'login'
                      ? 'Enter issued or custom password'
                      : 'Minimum 8 characters'
                  }
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>
                {loading
                  ? 'Verifying Credentials...'
                  : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Collapsible Issued Credentials Drawer (Dummy DB Mode Only) */}
          {issuedAccounts.length > 0 && (
            <div className="mt-7 pt-5 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setCredentialsOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-3 py-2 text-left text-xs font-semibold text-slate-800 hover:text-blue-700 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                  <span>Issued Credentials (Dummy DB Reference)</span>
                </span>
                {credentialsOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {credentialsOpen && (
                <div className="mt-2 space-y-3">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Each user starts with a unique randomized password distributed offline. Once a
                    user updates their password inside the portal, their initial password is erased.
                  </p>

                  {/* Professors */}
                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">
                      Faculty ({facultyAccounts.length})
                    </div>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50">
                      {facultyAccounts.map((acct) => (
                        <div
                          key={acct.uid}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{acct.name}</div>
                            <div className="font-mono text-slate-600 truncate">{acct.email}</div>
                            {acct.assignedSubjects && acct.assignedSubjects.length > 0 && (
                              <div className="text-slate-500 mt-0.5 truncate">
                                Subjects:{' '}
                                {acct.assignedSubjects.map((s) => s.courseCode).join(', ')}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {acct.initialPassword ? (
                              <>
                                <code className="font-mono text-xs font-semibold text-slate-900 bg-white border border-slate-200 px-2 py-1 rounded">
                                  {acct.initialPassword}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => handleFillCredentials(acct)}
                                  className="text-blue-700 hover:underline font-medium whitespace-nowrap"
                                >
                                  Fill
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPassword(acct)}
                                  aria-label={`Copy password for ${acct.email}`}
                                  className="p-1 text-slate-500 hover:text-slate-900"
                                >
                                  {copiedUid === acct.uid ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 italic whitespace-nowrap">
                                Password changed
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Students */}
                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">
                      Students ({studentAccounts.length})
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/50">
                      {studentAccounts.map((acct) => (
                        <div
                          key={acct.uid}
                          className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {acct.name}{' '}
                              <span className="font-mono text-slate-500">
                                ({acct.scholarId})
                              </span>
                            </div>
                            <div className="font-mono text-slate-500 truncate">{acct.email}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {acct.initialPassword ? (
                              <>
                                <code className="font-mono text-xs font-semibold text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded">
                                  {acct.initialPassword}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => handleFillCredentials(acct)}
                                  className="text-blue-700 hover:underline font-medium whitespace-nowrap"
                                >
                                  Fill
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPassword(acct)}
                                  aria-label={`Copy password for ${acct.email}`}
                                  className="p-1 text-slate-500 hover:text-slate-900"
                                >
                                  {copiedUid === acct.uid ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 italic whitespace-nowrap">
                                Password changed
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        <footer className="flex items-center justify-between text-xs text-slate-500 pt-4 border-t border-slate-100">
          <span>IIIT Bhopal · Department of CSE</span>
          <span className="font-mono">Salted scrypt Auth · Dummy Firestore</span>
        </footer>
      </div>

      {/* Right Architectural Editorial Visual */}
      <div className="hidden lg:block lg:col-span-6 relative bg-slate-900 overflow-hidden">
        {!imgError ? (
          <img
            src="/src/assets/images/campus_lecture_hall_1795805034795.jpg"
            alt="Modern university lecture hall with tiered oak desks and tall daylight windows"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950" />
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/15" />

        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="text-xs font-medium text-slate-300 tracking-wide">
            IIIT Bhopal · Verified Classroom Presence
          </p>
          <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-white max-w-lg">
            Subject-scoped faculty controls, Safe Skips planning, and automatic per-class Google
            Sheets tabs.
          </h2>
          <div className="mt-6 pt-6 border-t border-white/15 grid grid-cols-3 gap-6 max-w-lg">
            <div>
              <div className="font-mono text-lg font-semibold tabular-nums text-white">30 s</div>
              <div className="mt-0.5 text-xs text-slate-300">Dynamic QR rotation</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold tabular-nums text-white">75%</div>
              <div className="mt-0.5 text-xs text-slate-300">Tracker + Safe Skips</div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold tabular-nums text-white">Tabs</div>
              <div className="mt-0.5 text-xs text-slate-300">New Sheet tab per class</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
