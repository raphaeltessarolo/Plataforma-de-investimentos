import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, User } from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';

export interface AppUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  isDemo: boolean;
}

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  isFirebaseEnabled: boolean;
  signInWithGoogle: () => Promise<void>;
  enterDemoMode: () => void;
  logout: () => Promise<void>;
  error: string | null;
}

const DEMO_USER: AppUser = {
  uid: 'demo_investor_br',
  displayName: 'Investidor Demo',
  email: 'demo@investdash.app',
  isDemo: true,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(isFirebaseConfigured ? null : DEMO_USER);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setUser(DEMO_USER);
      setLoading(false);
      return;
    }

    const unsub = onAuthStateChanged(auth, (fbUser: User | null) => {
      if (fbUser) {
        setUser({
          uid: fbUser.uid,
          displayName: fbUser.displayName || 'Investidor',
          email: fbUser.email || '',
          photoURL: fbUser.photoURL || undefined,
          isDemo: false,
        });
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    return () => unsub();
  }, []);

  const signInWithGoogle = async () => {
    setError(null);
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      setUser(DEMO_USER);
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setError(err?.message || 'Não foi possível concluir o login com Google.');
    }
  };

  const enterDemoMode = () => {
    setError(null);
    setUser(DEMO_USER);
  };

  const logout = async () => {
    if (isFirebaseConfigured && auth && user && !user.isDemo) {
      await fbSignOut(auth);
    } else {
      setUser(isFirebaseConfigured ? null : DEMO_USER);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isFirebaseEnabled: isFirebaseConfigured,
        signInWithGoogle,
        enterDemoMode,
        logout,
        error,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
