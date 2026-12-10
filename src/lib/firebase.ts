import { initializeApp, getApps, deleteApp, FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, Auth } from 'firebase/auth';
import { initializeFirestore, Firestore } from 'firebase/firestore';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

export type FirebaseConfigSource = 'env' | 'server' | 'local' | 'none';

const LOCAL_FIREBASE_CFG_KEY = 'investdash_firebase_config_v1';

export let app: FirebaseApp | null = null;
export let auth: Auth | null = null;
export let db: Firestore | null = null;
export let googleProvider: GoogleAuthProvider | null = null;
export let isFirebaseConfigured = false;
export let activeFirebaseConfig: FirebaseClientConfig | null = null;
export let firebaseConfigSource: FirebaseConfigSource = 'none';

function readBuildEnvConfig(): FirebaseClientConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '';
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '';
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '';
  if (!apiKey || !authDomain || !projectId) return null;

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
    firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() || '',
  };
}

export function readLocalFirebaseConfig(): FirebaseClientConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_FIREBASE_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.apiKey && parsed?.authDomain && parsed?.projectId) {
      return parsed as FirebaseClientConfig;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveLocalFirebaseConfig(cfg: FirebaseClientConfig) {
  localStorage.setItem(LOCAL_FIREBASE_CFG_KEY, JSON.stringify(cfg));
}

export function clearLocalFirebaseConfig() {
  localStorage.removeItem(LOCAL_FIREBASE_CFG_KEY);
}

/**
 * Extrai um FirebaseClientConfig mesmo se o usuário colar o objeto JS completo do Console Firebase
 * ou o arquivo firebase-applet-config.json.
 */
export function parseFirebaseConfigInput(rawText: string): FirebaseClientConfig | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Try strict JSON first
  try {
    const obj = JSON.parse(trimmed);
    if (obj?.apiKey && obj?.projectId) {
      return {
        apiKey: String(obj.apiKey).trim(),
        authDomain: String(obj.authDomain || `${obj.projectId}.firebaseapp.com`).trim(),
        projectId: String(obj.projectId).trim(),
        storageBucket: obj.storageBucket ? String(obj.storageBucket).trim() : '',
        messagingSenderId: obj.messagingSenderId ? String(obj.messagingSenderId).trim() : '',
        appId: obj.appId ? String(obj.appId).trim() : '',
        firestoreDatabaseId: obj.firestoreDatabaseId
          ? String(obj.firestoreDatabaseId).trim()
          : obj.databaseId
          ? String(obj.databaseId).trim()
          : '',
      };
    }
  } catch {
    // fall through to JS snippet regex parser
  }

  const extract = (key: string): string => {
    const re = new RegExp(`["']?${key}["']?\\s*[:=]\\s*["']([^"']+)["']`);
    const m = trimmed.match(re);
    return m ? m[1].trim() : '';
  };

  const apiKey = extract('apiKey');
  const projectId = extract('projectId');
  const authDomain = extract('authDomain') || (projectId ? `${projectId}.firebaseapp.com` : '');
  if (!apiKey || !projectId) return null;

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: extract('storageBucket'),
    messagingSenderId: extract('messagingSenderId'),
    appId: extract('appId'),
    firestoreDatabaseId: extract('firestoreDatabaseId') || extract('databaseId'),
  };
}

async function applyFirebaseConfig(cfg: FirebaseClientConfig, source: FirebaseConfigSource) {
  // Clean up existing app if reconfiguring
  for (const existing of getApps()) {
    try {
      await deleteApp(existing);
    } catch {
      // ignore
    }
  }

  const fbOptions = {
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain,
    projectId: cfg.projectId,
    storageBucket: cfg.storageBucket || undefined,
    messagingSenderId: cfg.messagingSenderId || undefined,
    appId: cfg.appId || undefined,
  };

  app = initializeApp(fbOptions);
  auth = getAuth(app);

  const dbId = cfg.firestoreDatabaseId?.trim();
  const isIOSOrStandalone =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true)));
  const firestoreSettings = isIOSOrStandalone
    ? { experimentalForceLongPolling: true }
    : { experimentalAutoDetectLongPolling: true };

  db =
    dbId && dbId !== '(default)'
      ? initializeFirestore(app, firestoreSettings, dbId)
      : initializeFirestore(app, firestoreSettings);

  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  isFirebaseConfigured = true;
  activeFirebaseConfig = cfg;
  firebaseConfigSource = source;
}

const SERVER_FIREBASE_CACHE_KEY = 'investdash_firebase_server_cache_v1';

function readCachedServerFirebaseConfig(): FirebaseClientConfig | null {
  try {
    const raw = localStorage.getItem(SERVER_FIREBASE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.apiKey && parsed?.authDomain && parsed?.projectId) {
      return parsed as FirebaseClientConfig;
    }
  } catch {
    // ignore
  }
  return null;
}

let initPromise: Promise<boolean> | null = null;

/**
 * Inicializa Firebase priorizando:
 * 1. Variáveis de build (VITE_FIREBASE_*)
 * 2. Endpoint runtime do backend (/api/config/firebase — Render / firebase-applet-config.json)
 * 3. Configuração salva no navegador pelo usuário ou cache do último boot do servidor
 */
export function ensureFirebaseInitialized(forceReload = false): Promise<boolean> {
  if (initPromise && !forceReload) return initPromise;

  initPromise = (async () => {
    const buildCfg = readBuildEnvConfig();
    if (buildCfg) {
      await applyFirebaseConfig(buildCfg, 'env');
      return true;
    }

    const localCfg = readLocalFirebaseConfig();
    const cachedServerCfg = readCachedServerFirebaseConfig();

    try {
      const controller = new AbortController();
      // If we already have a cached config, don't wait 30s for Render cold-start before booting Firebase
      const timeoutMs = localCfg || cachedServerCfg ? 3500 : 12000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const resp = await fetch('/api/config/firebase', {
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json = await resp.json();
        if (json?.configured && json?.config) {
          try {
            localStorage.setItem(SERVER_FIREBASE_CACHE_KEY, JSON.stringify(json.config));
          } catch {
            // ignore
          }
          await applyFirebaseConfig(json.config as FirebaseClientConfig, 'server');
          return true;
        }
      }
    } catch {
      // fallback to cached server or local config
    }

    if (localCfg) {
      await applyFirebaseConfig(localCfg, 'local');
      return true;
    }

    if (cachedServerCfg) {
      await applyFirebaseConfig(cachedServerCfg, 'server');
      return true;
    }

    isFirebaseConfigured = false;
    activeFirebaseConfig = null;
    firebaseConfigSource = 'none';
    app = null;
    auth = null;
    db = null;
    googleProvider = null;
    return false;
  })();

  return initPromise;
}

export async function reconfigureFirebaseWithLocal(cfg: FirebaseClientConfig): Promise<boolean> {
  saveLocalFirebaseConfig(cfg);
  return ensureFirebaseInitialized(true);
}

export async function disconnectLocalFirebase(): Promise<void> {
  clearLocalFirebaseConfig();
  await ensureFirebaseInitialized(true);
}
