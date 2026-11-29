import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut, User } from 'firebase/auth';
import {
  activeFirebaseConfig,
  auth,
  disconnectLocalFirebase,
  ensureFirebaseInitialized,
  FirebaseClientConfig,
  FirebaseConfigSource,
  firebaseConfigSource,
  googleProvider,
  isFirebaseConfigured,
  reconfigureFirebaseWithLocal,
} from '../lib/firebase';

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
  firebaseConfig: FirebaseClientConfig | null;
  firebaseSource: FirebaseConfigSource;
  signInWithGoogle: () => Promise<void>;
  enterDemoMode: () => void;
  logout: () => Promise<void>;
  connectFirebaseConfig: (cfg: FirebaseClientConfig) => Promise<void>;
  disconnectCustomFirebase: () => Promise<void>;
  firebaseModalOpen: boolean;
  setFirebaseModalOpen: (open: boolean) => void;
  error: string | null;
  clearError: () => void;
}

const DEMO_USER: AppUser = {
  uid: 'demo_investor_br',
  displayName: 'Investidor Demo',
  email: 'demo@investdash.app',
  isDemo: true,
};

const AuthContext = createContext<AuthContextValue | null>(null);

function translateAuthError(err: any): string {
  const code = String(err?.code || '');
  if (code.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `Domínio não autorizado no Firebase (${host}). Adicione "${host}" em Firebase Console → Authentication → Settings → Authorized domains e tente novamente.`;
  }
  if (code.includes('popup-blocked')) {
    return 'O navegador bloqueou o popup de login do Google. Permita popups para este site e tente novamente.';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Janela de login fechada antes da conclusão.';
  }
  if (code.includes('invalid-api-key')) {
    return 'API Key do Firebase inválida. Verifique as credenciais do projeto.';
  }
  return err?.message || 'Não foi possível concluir o login com Google.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [fbReady, setFbReady] = useState<boolean>(false);
  const [fbConfig, setFbConfig] = useState<FirebaseClientConfig | null>(null);
  const [fbSource, setFbSource] = useState<FirebaseConfigSource>('none');
  const [firebaseModalOpen, setFirebaseModalOpen] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [initVersion, setInitVersion] = useState(0);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const boot = async () => {
      setLoading(true);
      const configured = await ensureFirebaseInitialized();
      if (cancelled) return;

      setFbReady(configured && isFirebaseConfigured);
      setFbConfig(activeFirebaseConfig);
      setFbSource(firebaseConfigSource);

      if (!configured || !auth) {
        setUser(DEMO_USER);
        setLoading(false);
        return;
      }

      unsub = onAuthStateChanged(auth, (fbUser: User | null) => {
        if (cancelled) return;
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
    };

    boot();
    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [initVersion]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      setFirebaseModalOpen(true);
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setError(translateAuthError(err));
    }
  }, []);

  const enterDemoMode = useCallback(() => {
    setError(null);
    setUser(DEMO_USER);
  }, []);

  const logout = useCallback(async () => {
    setError(null);
    if (isFirebaseConfigured && auth && user && !user.isDemo) {
      await fbSignOut(auth);
      setUser(null);
    } else if (isFirebaseConfigured) {
      setUser(null);
    } else {
      setFirebaseModalOpen(true);
    }
  }, [user]);

  const connectFirebaseConfig = useCallback(async (cfg: FirebaseClientConfig) => {
    setError(null);
    await reconfigureFirebaseWithLocal(cfg);
    setFirebaseModalOpen(false);
    setUser(null);
    setInitVersion((v) => v + 1);
  }, []);

  const disconnectCustomFirebase = useCallback(async () => {
    setError(null);
    if (auth && user && !user.isDemo) {
      await fbSignOut(auth).catch(() => {});
    }
    await disconnectLocalFirebase();
    setInitVersion((v) => v + 1);
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isFirebaseEnabled: fbReady,
        firebaseConfig: fbConfig,
        firebaseSource: fbSource,
        signInWithGoogle,
        enterDemoMode,
        logout,
        connectFirebaseConfig,
        disconnectCustomFirebase,
        firebaseModalOpen,
        setFirebaseModalOpen,
        error,
        clearError: () => setError(null),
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
