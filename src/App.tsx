import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '../shared/types.ts';
import { setAuthToken } from './lib/api.ts';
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
  const [user, setUser] = useState<User | null>(null);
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

  const handleAuthenticated = useCallback((authenticatedUser: User, token: string) => {
    setAuthToken(token);
    setUser(authenticatedUser);
  }, []);

  const handleClearDeepLink = useCallback(() => {
    setDeepLink(null);
    if (window.location.pathname === '/attendance' || window.location.search.includes('session=')) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const handleSignOut = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);

  if (!user) {
    return <AuthView onAuthenticated={handleAuthenticated} pendingDeepLink={deepLink} />;
  }

  if (user.role === 'teacher') {
    return <TeacherDashboard user={user} onSignOut={handleSignOut} />;
  }

  return (
    <StudentPortal
      user={user}
      initialDeepLink={deepLink}
      onClearDeepLink={handleClearDeepLink}
      onSignOut={handleSignOut}
    />
  );
}
