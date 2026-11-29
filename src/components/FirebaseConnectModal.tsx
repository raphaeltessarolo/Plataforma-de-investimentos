import React, { useState } from 'react';
import { Flame, X, CheckCircle2, ClipboardPaste, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { FirebaseClientConfig, parseFirebaseConfigInput } from '../lib/firebase';

export function FirebaseConnectModal() {
  const { firebaseModalOpen, setFirebaseModalOpen, firebaseConfig, connectFirebaseConfig } = useAuth();

  const [pasteText, setPasteText] = useState('');
  const [apiKey, setApiKey] = useState(firebaseConfig?.apiKey || '');
  const [authDomain, setAuthDomain] = useState(firebaseConfig?.authDomain || '');
  const [projectId, setProjectId] = useState(firebaseConfig?.projectId || '');
  const [storageBucket, setStorageBucket] = useState(firebaseConfig?.storageBucket || '');
  const [messagingSenderId, setMessagingSenderId] = useState(firebaseConfig?.messagingSenderId || '');
  const [appId, setAppId] = useState(firebaseConfig?.appId || '');
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState(firebaseConfig?.firestoreDatabaseId || '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!firebaseModalOpen) return null;

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const handleSmartParse = (value: string) => {
    setPasteText(value);
    setError(null);
    const parsed = parseFirebaseConfigInput(value);
    if (parsed) {
      setApiKey(parsed.apiKey);
      setAuthDomain(parsed.authDomain);
      setProjectId(parsed.projectId);
      setStorageBucket(parsed.storageBucket || '');
      setMessagingSenderId(parsed.messagingSenderId || '');
      setAppId(parsed.appId || '');
      if (parsed.firestoreDatabaseId) setFirestoreDatabaseId(parsed.firestoreDatabaseId);
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || !projectId.trim()) {
      setError('Informe ao menos apiKey e projectId do seu projeto Firebase.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cfg: FirebaseClientConfig = {
        apiKey: apiKey.trim(),
        authDomain: authDomain.trim() || `${projectId.trim()}.firebaseapp.com`,
        projectId: projectId.trim(),
        storageBucket: storageBucket.trim(),
        messagingSenderId: messagingSenderId.trim(),
        appId: appId.trim(),
        firestoreDatabaseId: firestoreDatabaseId.trim(),
      };
      await connectFirebaseConfig(cfg);
    } catch (err: any) {
      setError(err?.message || 'Erro ao conectar configuração Firebase.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Conectar sua Base Real do Firebase</h2>
              <p className="text-xs text-slate-500">
                Cole o JSON do seu projeto Firebase (ou <code>firebase-applet-config.json</code>) para carregar seus dados da conta Google
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFirebaseModalOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleConnect} className="flex-1 space-y-4 overflow-y-auto p-6">
          {/* Quick Smart Paste */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
            <label className="flex items-center gap-1.5 text-xs font-bold text-teal-900">
              <ClipboardPaste className="h-4 w-4 text-teal-600" />
              Colagem Rápida (cole o bloco <code>firebaseConfig</code> ou <code>firebase-applet-config.json</code>)
            </label>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => handleSmartParse(e.target.value)}
              placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "seu-projeto.firebaseapp.com",\n  "projectId": "seu-projeto",\n  "firestoreDatabaseId": "(opcional - se veio do AI Studio)"\n}`}
              className="mt-2 w-full rounded-lg border border-teal-200 bg-white p-2.5 font-mono-num text-[11px] text-slate-800 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              {error}
            </div>
          )}

          {/* Individual fields */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Project ID *</label>
              <input
                required
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="ex: meu-investdash-123"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">API Key *</label>
              <input
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIzaSy..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Auth Domain *</label>
              <input
                required
                value={authDomain}
                onChange={(e) => setAuthDomain(e.target.value)}
                placeholder="seu-projeto.firebaseapp.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">
                Firestore Database ID <span className="font-normal text-slate-400">(se veio do AI Studio)</span>
              </label>
              <input
                value={firestoreDatabaseId}
                onChange={(e) => setFirestoreDatabaseId(e.target.value)}
                placeholder="(default) ou ex: ai-studio-xxxx"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">App ID</label>
              <input
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder="1:123456:web:abcdef"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600">Storage Bucket</label>
              <input
                value={storageBucket}
                onChange={(e) => setStorageBucket(e.target.value)}
                placeholder="seu-projeto.firebasestorage.app"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-[11px] leading-relaxed text-amber-950">
            <strong>Importante para o Login Google funcionar:</strong> No Firebase Console, acesse{' '}
            <strong>Authentication → Settings → Authorized domains</strong> e confirme que o domínio atual (
            <code className="rounded bg-white px-1 py-0.5 font-mono-num font-bold">{currentHost || 'seu-app.onrender.com'}</code>
            ) está autorizado. Para conectar permanentemente no Render para todos os dispositivos, cadastre essas mesmas
            variáveis (<code>VITE_FIREBASE_*</code>) na aba <strong>Environment</strong> do seu serviço no Render.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFirebaseModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              Conectar & Ir para Login Google
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
