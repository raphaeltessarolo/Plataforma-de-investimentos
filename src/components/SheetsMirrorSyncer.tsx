import { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { buildSheetsMirrorPayload } from '../utils/sheetsMirrorBuilder';

const AUTO_MIRROR_DEBOUNCE_MS = 15_000;
const LAST_SIG_PREFIX = 'investdash_sheets_mirror_sig_v2_';

export function markSheetsMirrorSignatureSynced(uid: string | undefined, sig: string) {
  if (!uid) return;
  try {
    localStorage.setItem(`${LAST_SIG_PREFIX}${uid}`, sig);
  } catch {
    // ignore storage quota
  }
}

/**
 * Headless background syncer: when the user enables `autoMirrorSheets`,
 * automatically mirrors Carteira_InvestDash + Distribuicao_SmartAporte to Google Sheets
 * 15 seconds after any structural change in holdings, average price, fixed income, or Smart Aporte targets.
 */
export function SheetsMirrorSyncer() {
  const { user } = useAuth();
  const { loading, assets, activePositions, brokers, summary, settings, effectiveExchangeRate } = usePortfolio();
  const { quotes, tesouroTitles, fixedIncomeRates } = useQuotes();
  const { notify } = useUI();

  const autoEnabled = Boolean(settings.targets.autoMirrorSheets);
  const inFlightRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mirrorPayload = useMemo(() => {
    if (!autoEnabled || loading || !user || user.isDemo) return null;
    return buildSheetsMirrorPayload({
      assets,
      activePositions,
      brokers,
      summary,
      settings,
      quotes,
      tesouroTitles,
      fixedIncomeRates,
      effectiveExchangeRate,
    });
  }, [
    autoEnabled,
    loading,
    user,
    assets,
    activePositions,
    brokers,
    summary,
    settings,
    quotes,
    tesouroTitles,
    fixedIncomeRates,
    effectiveExchangeRate,
  ]);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!autoEnabled || !mirrorPayload || !user || user.isDemo || mirrorPayload.rows.length === 0) {
      return;
    }

    const storageKey = `${LAST_SIG_PREFIX}${user.uid}`;
    let lastSyncedSig = '';
    try {
      lastSyncedSig = localStorage.getItem(storageKey) || '';
    } catch {
      // ignore
    }

    if (lastSyncedSig === mirrorPayload.structuralSignature) {
      return;
    }

    timerRef.current = setTimeout(async () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const resp = await fetch('/api/elder/export-portfolio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sheetName: mirrorPayload.sheetName,
            distributionSheetName: mirrorPayload.distributionSheetName,
            exportedAt: new Date().toISOString(),
            summary: mirrorPayload.summary,
            rows: mirrorPayload.rows,
            distribution: mirrorPayload.distribution,
          }),
        });
        const json = await resp.json().catch(() => null);
        if (resp.ok && json?.ok) {
          markSheetsMirrorSignatureSynced(user.uid, mirrorPayload.structuralSignature);
          notify(
            `Espelho automático atualizado no Google Sheets (${mirrorPayload.rows.length} ativos + distribuição).`,
            'success'
          );
        }
      } catch {
        // silent background retry on next change; manual button surfaces full error
      } finally {
        inFlightRef.current = false;
      }
    }, AUTO_MIRROR_DEBOUNCE_MS);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [autoEnabled, mirrorPayload, user, notify]);

  return null;
}
