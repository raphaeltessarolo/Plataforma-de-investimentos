import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { FixedIncomeRates, QuoteData, TesouroTitle } from '../types';

const CACHE_KEY = 'investdash_quotes_cache_v4';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos

interface QuotesContextValue {
  quotes: Record<string, QuoteData>;
  usdBrl: number;
  fixedIncomeRates: FixedIncomeRates;
  tesouroTitles: TesouroTitle[];
  loading: boolean;
  lastUpdated: string | null;
  status: 'live' | 'cached' | 'syncing' | 'error';
  refreshQuotes: (tickers: string[], force?: boolean) => Promise<void>;
  fetchHistorical: (tickers: string[], rangeMonths?: number) => Promise<Record<string, Array<{ date: string; close: number }>>>;
}

const DEFAULT_RATES: FixedIncomeRates = {
  cdi: 14.15,
  selic: 14.25,
  ipca: 4.85,
  updatedAt: new Date().toISOString(),
  source: 'BCB SGS',
};

const QuotesContext = createContext<QuotesContextValue | null>(null);

export function normalizeB3Ticker(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\.SA$/, '');
  const noFrac = /^[A-Z]{4}\d{1,2}F$/.test(clean) ? clean.slice(0, -1) : clean;
  const aliases: Record<string, string> = {
    ELET6: 'ELET6',
    AXIA6: 'ELET6',
    RRRP3: 'BRAV3',
    ARZZ3: 'AZZA3',
    TRPL4: 'ISAE4',
  };
  return aliases[noFrac] || noFrac;
}

export function QuotesProvider({ children }: { children: React.ReactNode }) {
  const [quotes, setQuotes] = useState<Record<string, QuoteData>>({});
  const [usdBrl, setUsdBrl] = useState<number>(5.75);
  const [fixedIncomeRates, setFixedIncomeRates] = useState<FixedIncomeRates>(DEFAULT_RATES);
  const [tesouroTitles, setTesouroTitles] = useState<TesouroTitle[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [status, setStatus] = useState<'live' | 'cached' | 'syncing' | 'error'>('cached');

  // Hydrate last known quotes/FX immediately from localStorage (prevents flashing R$ 5.75 / R$ 0,00 on mobile wake-up)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.quotes) setQuotes(parsed.quotes);
        if (parsed.usdBrl) setUsdBrl(parsed.usdBrl);
        if (parsed.fixedIncomeRates) setFixedIncomeRates(parsed.fixedIncomeRates);
        if (parsed.tesouroTitles) setTesouroTitles(parsed.tesouroTitles);
        if (parsed.ts) {
          setLastUpdated(new Date(parsed.ts).toISOString());
          setStatus(Date.now() - parsed.ts < CACHE_TTL_MS ? 'cached' : 'syncing');
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const persistCache = (nextQuotes: Record<string, QuoteData>, nextFx: number, nextRates: FixedIncomeRates, nextTesouro: TesouroTitle[]) => {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          ts: Date.now(),
          quotes: nextQuotes,
          usdBrl: nextFx,
          fixedIncomeRates: nextRates,
          tesouroTitles: nextTesouro,
        })
      );
    } catch {
      // ignore
    }
  };

  const refreshQuotes = useCallback(async (tickers: string[], force = false) => {
    setLoading(true);
    setStatus('syncing');
    try {
      const normalized = Array.from(
        new Set([
          'USDBRL=X',
          ...tickers
            .filter((t) => !t.startsWith('TESOURO-') && !t.startsWith('LCA-') && !t.startsWith('LCI-') && !t.startsWith('CDB-'))
            .map(normalizeB3Ticker),
        ])
      );

      const [quotesResp, ratesResp, tesouroResp] = await Promise.all([
        fetch('/api/quotes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tickers: normalized, force }),
        }),
        fetch('/api/fixed-income/rates'),
        fetch(`/api/tesouro-direto/titulos${force ? '?force=true' : ''}`),
      ]);

      let nextQuotes = quotes;
      let nextFx = usdBrl;
      if (quotesResp.ok) {
        const qJson = await quotesResp.json();
        nextQuotes = { ...quotes, ...(qJson.quotes || {}) };
        // Also map original requested tickers
        for (const t of tickers) {
          const upper = t.trim().toUpperCase();
          const norm = normalizeB3Ticker(upper);
          if (nextQuotes[norm]) nextQuotes[upper] = nextQuotes[norm];
        }
        if (nextQuotes['USDBRL=X']?.price > 0) {
          nextFx = nextQuotes['USDBRL=X'].price;
        }
        setQuotes(nextQuotes);
        setUsdBrl(nextFx);
      }

      let nextRates = fixedIncomeRates;
      if (ratesResp.ok) {
        nextRates = await ratesResp.json();
        setFixedIncomeRates(nextRates);
      }

      let nextTesouro = tesouroTitles;
      if (tesouroResp.ok) {
        const tJson = await tesouroResp.json();
        if (Array.isArray(tJson.titulos)) {
          nextTesouro = tJson.titulos;
          setTesouroTitles(nextTesouro);
        }
      }

      const nowIso = new Date().toISOString();
      setLastUpdated(nowIso);
      setStatus('live');
      persistCache(nextQuotes, nextFx, nextRates, nextTesouro);
    } catch {
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [quotes, usdBrl, fixedIncomeRates, tesouroTitles]);

  const fetchHistorical = useCallback(async (tickers: string[], rangeMonths = 12) => {
    const resp = await fetch('/api/historical-quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tickers, rangeMonths }),
    });
    if (!resp.ok) return {};
    const data = await resp.json();
    return data.history || {};
  }, []);

  return (
    <QuotesContext.Provider
      value={{
        quotes,
        usdBrl,
        fixedIncomeRates,
        tesouroTitles,
        loading,
        lastUpdated,
        status,
        refreshQuotes,
        fetchHistorical,
      }}
    >
      {children}
    </QuotesContext.Provider>
  );
}

export function useQuotes() {
  const ctx = useContext(QuotesContext);
  if (!ctx) throw new Error('useQuotes must be used inside QuotesProvider');
  return ctx;
}
