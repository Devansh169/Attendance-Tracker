import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowRight,
  LogOut,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type { AssignedSubject, User, UserRole } from '../../shared/types.ts';
import { signInWithGooglePopup, signOutFirebase } from '../lib/firebase.ts';
import {
  checkFacultyAllowlist,
  createUserProfile,
  DEFAULT_ASSIGNED_SUBJECTS,
  DEVANSH_NAME,
  DEVANSH_SCHOLAR_ID,
  isBootstrapAdminEmail,
} from '../lib/firestoreStore.ts';
import { GoogleSignInButton } from './LinkedSheetModal.tsx';

interface AuthViewProps {
  firebaseUser: FirebaseUser | null;
  pendingDeepLink: { sessionId: string; token: string } | null;
  onProfileReady: (profile: User) => void;
}

export function AuthView({
  firebaseUser,
  pendingDeepLink,
  onProfileReady,
}: AuthViewProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  // Onboarding profile state (shown only on first Google sign-in before users/{uid} exists)
  const [canBeTeacher, setCanBeTeacher] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);
  const [role, setRole] = useState<UserRole>('student');
  const [name, setName] = useState('');
  const [scholarId, setScholarId] = useState('');
  const [department, setDepartment] = useState('B.Tech CSE · Batch 02');
  const [assignedSubjects, setAssignedSubjects] = useState<AssignedSubject[]>(
    DEFAULT_ASSIGNED_SUBJECTS
  );

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    const email = (firebaseUser.email || '').trim().toLowerCase();
    const isAdmin = isBootstrapAdminEmail(email);

    // Pre-fill sensible defaults from Google account or IIIT Bhopal Scholar ID email
    const scholarMatch = email.match(/^(\d{2}u\d{2}\d{4})@iiitbhopal\.ac\.in$/i);
    if (scholarMatch) {
      setScholarId(scholarMatch[1].toUpperCase());
    } else if (isAdmin) {
      setScholarId(DEVANSH_SCHOLAR_ID);
    }

    setName(isAdmin ? DEVANSH_NAME : firebaseUser.displayName || '');

    setCheckingRole(true);
    checkFacultyAllowlist(email)
      .then((res) => {
        if (!active) return;
        setCanBeTeacher(res.allowed);
        if (res.allowed) {
          setRole('teacher');
          setDepartment('Computer Science & Engineering · IIIT Bhopal');
          if (res.assignedSubjects && res.assignedSubjects.length > 0) {
            setAssignedSubjects(res.assignedSubjects);
          }
        } else {
          setRole('student');
        }
      })
      .finally(() => {
        if (active) setCheckingRole(false);
      });

    return () => {
      active = false;
    };
  }, [firebaseUser]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.';
      setError(
        msg.includes('popup-closed')
          ? 'Sign-in popup was closed. Please click Continue with Google again.'
          : msg.includes('unauthorized-domain')
          ? 'This domain is not yet added to Firebase Authorized Domains. Add your Vercel domain in Firebase Console → Authentication → Settings → Authorized domains.'
          : msg
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError(null);

    if (name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }

    if (role === 'student') {
      const cleanId = scholarId.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,24}$/.test(cleanId)) {
        setError('Enter a valid IIIT Bhopal Scholar ID (e.g. 26U020013).');
        return;
      }
    }

    const cleanedSubjects =
      role === 'teacher'
        ? assignedSubjects
            .map((s) => ({
              courseCode: s.courseCode.trim().toUpperCase(),
              subject: s.subject.trim(),
            }))
            .filter((s) => s.courseCode.length >= 2 && s.subject.length >= 2)
        : [];

    if (role === 'teacher' && cleanedSubjects.length === 0) {
      setError('Add at least one assigned subject (course code and title).');
      return;
    }

    setSavingProfile(true);
    try {
      const profile = await createUserProfile(firebaseUser, {
        name: name.trim(),
        role,
        scholarId: role === 'student' ? scholarId.trim().toUpperCase() : '',
        department: department.trim() || 'IIIT Bhopal',
        assignedSubjects: cleanedSubjects,
      });
      onProfileReady(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your RollCall profile.');
    } finally {
      setSavingProfile(false);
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
                Sign in with Google to verify your classroom GPS and record attendance for session{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {pendingDeepLink.sessionId}
                </span>
                .
              </p>
            </div>
          )}

          {!firebaseUser ? (
            <>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                Sign in to RollCall
              </h1>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                Verified classroom attendance for IIIT Bhopal backed by Firebase Authentication and
                Cloud Firestore. Sign in with your Google account to open your faculty or student
                workspace.
              </p>

              <div className="mt-7 space-y-4">
                <div className="flex">
                  <GoogleSignInButton
                    onClick={handleGoogleSignIn}
                    disabled={signingIn}
                    label={signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 leading-relaxed"
                  >
                    {error}
                  </div>
                )}

                <div className="pt-5 border-t border-slate-200 space-y-2.5 text-xs text-slate-600">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-900">
                        Persistent Cloud Firestore Backend
                      </span>
                      <p className="mt-0.5 leading-relaxed">
                        Sessions, rotating 30-second QR hashes, 20 m GPS geofence logs, and student
                        rosters stay synced in real time across devices and deployments.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  Complete Your Profile
                </h1>
                <button
                  type="button"
                  onClick={() => void signOutFirebase()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                Signed in as{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {firebaseUser.email}
                </span>
                . Confirm your RollCall details once to initialize your Firestore profile.
              </p>

              {checkingRole ? (
                <div className="mt-6 space-y-3">
                  <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                </div>
              ) : (
                <form onSubmit={handleCreateProfile} className="mt-6 space-y-4">
                  {canBeTeacher && (
                    <div>
                      <label
                        htmlFor="setup-role"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Workspace Role
                      </label>
                      <select
                        id="setup-role"
                        value={role}
                        onChange={(e) => {
                          const next = e.target.value as UserRole;
                          setRole(next);
                          setDepartment(
                            next === 'teacher'
                              ? 'Computer Science & Engineering · IIIT Bhopal'
                              : 'B.Tech CSE · Batch 02'
                          );
                        }}
                        className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      >
                        <option value="teacher">
                          Professor / Admin (Manage Sessions, Roster &amp; Google Sheets)
                        </option>
                        <option value="student">
                          Student (Scan QR, 75% Tracker &amp; Safe Skips)
                        </option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="setup-name"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Devansh"
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                  </div>

                  {role === 'student' && (
                    <div>
                      <label
                        htmlFor="setup-scholar"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        IIIT Bhopal Scholar ID
                      </label>
                      <input
                        id="setup-scholar"
                        type="text"
                        required
                        value={scholarId}
                        onChange={(e) => setScholarId(e.target.value.toUpperCase())}
                        placeholder="26U020013"
                        className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="setup-dept"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Department / Batch
                    </label>
                    <input
                      id="setup-dept"
                      type="text"
                      required
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder="B.Tech CSE · Batch 02"
                      className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                    />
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
                            placeholder="CS301"
                            aria-label={`Course code ${idx + 1}`}
                            className="col-span-4 px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          />
                          <input
                            type="text"
                            required
                            value={row.subject}
                            onChange={(e) => updateSubjectRow(idx, 'subject', e.target.value)}
                            placeholder="Data Structures & Algorithms"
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
                    disabled={savingProfile}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>
                      {savingProfile ? 'Saving Profile...' : 'Continue to RollCall'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}
            </>
          )}
        </main>

        {/* Homepage Developer Attribution Footer */}
        <footer className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500 pt-4 border-t border-slate-100">
          <div className="text-slate-700">
            Developed by <span className="font-semibold text-slate-900">{DEVANSH_NAME}</span> ·
            Scholar ID{' '}
            <span className="font-mono font-semibold text-slate-900">{DEVANSH_SCHOLAR_ID}</span> ·
            IIIT Bhopal
          </div>
          <span className="font-mono text-slate-500 whitespace-nowrap">
            Firebase Auth · Cloud Firestore
          </span>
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
              <div className="font-mono text-lg font-semibold tabular-nums text-white">Cloud</div>
              <div className="mt-0.5 text-xs text-slate-300">Live Firestore sync</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
