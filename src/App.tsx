import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { User } from '../shared/types.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import {
  DEVANSH_NAME,
  DEVANSH_SCHOLAR_ID,
  getUserProfile,
  isBootstrapAdminEmail,
} from './lib/firestoreStore.ts';
import { AuthView } from './components/AuthView.tsx';
import { TeacherDashboard } from './components/TeacherDashboard.tsx';
import { StudentPortal } from './components/StudentPortal.tsx';

function readDeepLinkFromLocation(): { sessionId: string; token: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const sessionId = (params.get('session') || '').trim().toUpperCase();
    const token = (params.get('token') || '').trim();
    if (sessionId && token) {
      return { sessionId, token };
    }
    return null;
  } catch {
    return null;
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<User | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [adminStudentPreview, setAdminStudentPreview] = useState(false);

  const [deepLink, setDeepLink] = useState<{ sessionId: string; token: string } | null>(() =>
    readDeepLinkFromLocation()
  );

  useEffect(() => {
    const onPopState = () => {
      const next = readDeepLinkFromLocation();
      if (next) setDeepLink(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      setAdminStudentPreview(false);
      if (!fbUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      try {
        const existing = await getUserProfile(fbUser.uid);
        setProfile(existing);
      } catch (err) {
        console.error('Failed to hydrate user profile:', err);
        setProfile(null);
      } finally {
        setProfileLoading(false);
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const handleClearDeepLink = useCallback(() => {
    setDeepLink(null);
    if (window.location.pathname === '/attendance' || window.location.search.includes('session=')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutFirebase();
    setProfile(null);
    setAdminStudentPreview(false);
  }, []);

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900">
            RollCall
          </div>
          <p className="text-xs text-slate-500">Connecting to IIIT Bhopal Cloud Firestore...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <AuthView
        firebaseUser={firebaseUser}
        pendingDeepLink={deepLink}
        onProfileReady={(created) => setProfile(created)}
      />
    );
  }

  const isAdmin = isBootstrapAdminEmail(profile.email);

  if (profile.role === 'teacher' && !adminStudentPreview) {
    return (
      <TeacherDashboard
        user={profile}
        canPreviewStudent={isAdmin}
        onSwitchToStudentPreview={() => setAdminStudentPreview(true)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  // When bootstrap admin previews Student Portal, bind their preview identity to Devansh (26U020013)
  const effectiveStudentUser: User =
    adminStudentPreview && isAdmin
      ? {
          ...profile,
          name: DEVANSH_NAME,
          role: 'student',
          scholarId: DEVANSH_SCHOLAR_ID,
          rollNumber: DEVANSH_SCHOLAR_ID,
          department: 'B.Tech CSE · Batch 02',
        }
      : profile;

  return (
    <StudentPortal
      user={effectiveStudentUser}
      initialDeepLink={deepLink}
      onClearDeepLink={handleClearDeepLink}
      canReturnToProfessor={adminStudentPreview && isAdmin}
      onReturnToProfessor={() => setAdminStudentPreview(false)}
      onSignOut={() => void handleSignOut()}
    />
  );
}
