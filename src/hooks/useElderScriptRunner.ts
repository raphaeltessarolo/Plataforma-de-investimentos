import { useCallback, useEffect, useRef, useState } from 'react';

export interface ElderScriptStatus {
  configured: boolean;
  status: 'idle' | 'running' | 'completed' | 'error';
  jobId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  elapsedSec: number;
  durationSec: number | null;
  message: string | null;
  error: string | null;
}

interface UseElderScriptRunnerOptions {
  onCompleted: () => Promise<void> | void;
  notify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

export function useElderScriptRunner({ onCompleted, notify }: UseElderScriptRunnerOptions) {
  const [scriptStatus, setScriptStatus] = useState<ElderScriptStatus | null>(null);
  const [starting, setStarting] = useState(false);
  const [localElapsedSec, setLocalElapsedSec] = useState(0);

  const handledJobIdRef = useRef<string | null>(null);
  const onCompletedRef = useRef(onCompleted);
  const notifyRef = useRef(notify);
  onCompletedRef.current = onCompleted;
  notifyRef.current = notify;

  const isRunning = scriptStatus?.status === 'running' || starting;
  const isConfigured = Boolean(scriptStatus?.configured);

  const fetchStatus = useCallback(async (isPolling = false) => {
    try {
      const resp = await fetch('/api/elder/script-status', { cache: 'no-store' });
      if (!resp.ok) return null;
      const json: ElderScriptStatus = await resp.json();
      setScriptStatus(json);
      if (json.status === 'running') {
        setLocalElapsedSec(json.elapsedSec || 0);
      }

      // Trigger completion callback once per job when polling sees it finish
      if (isPolling && json.jobId && handledJobIdRef.current !== json.jobId) {
        if (json.status === 'completed') {
          handledJobIdRef.current = json.jobId;
          await onCompletedRef.current();
          notifyRef.current(
            json.durationSec
              ? `Script concluído em ${json.durationSec}s e dados importados da planilha!`
              : json.message || 'Planilha recalculada e dados importados!',
            'success'
          );
        } else if (json.status === 'error') {
          handledJobIdRef.current = json.jobId;
          notifyRef.current(json.error || 'Erro ao executar o script da planilha.', 'error');
        }
      } else if (!isPolling && json.jobId && (json.status === 'completed' || json.status === 'error')) {
        // Already finished before this page mounted — don't replay old toast
        handledJobIdRef.current = json.jobId;
      }

      return json;
    } catch {
      return null;
    }
  }, []);

  // Check status on mount (resumes live banner if script is already running from another tab)
  useEffect(() => {
    fetchStatus(false);
  }, [fetchStatus]);

  // Smooth 1s elapsed timer + 3s status polling while running
  useEffect(() => {
    if (scriptStatus?.status !== 'running') return;

    const tickInterval = setInterval(() => {
      setLocalElapsedSec((s) => s + 1);
    }, 1000);

    const pollInterval = setInterval(() => {
      fetchStatus(true);
    }, 3000);

    return () => {
      clearInterval(tickInterval);
      clearInterval(pollInterval);
    };
  }, [scriptStatus?.status, fetchStatus]);

  const triggerScript = useCallback(async () => {
    setStarting(true);
    try {
      const resp = await fetch('/api/elder/run-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json: ElderScriptStatus = await resp.json();
      setScriptStatus(json);
      if (!resp.ok || !json.configured || json.status === 'error') {
        notifyRef.current(
          json.error || 'Script remoto ainda não configurado no Render (GOOGLE_APPS_SCRIPT_URL).',
          'error'
        );
        return false;
      }
      setLocalElapsedSec(json.elapsedSec || 0);
      notifyRef.current(
        'Script da planilha iniciado no Google Drive (~1 min). Os dados serão importados automaticamente ao concluir!',
        'info'
      );
      return true;
    } catch (err: any) {
      notifyRef.current(err?.message || 'Erro de rede ao disparar script da planilha.', 'error');
      return false;
    } finally {
      setStarting(false);
    }
  }, []);

  return {
    scriptStatus,
    isRunning,
    isConfigured,
    elapsedSec: scriptStatus?.status === 'running' ? Math.max(localElapsedSec, scriptStatus.elapsedSec) : 0,
    triggerScript,
  };
}
