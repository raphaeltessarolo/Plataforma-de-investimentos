import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { useQuotes } from './QuotesContext';
import {
  Asset,
  AssetCategory,
  AssetCurrency,
  Broker,
  ConsolidatedPosition,
  Dividend,
  DividendType,
  EmergencyExpense,
  FundamentalWatchItem,
  PlannedIncome,
  Transaction,
  UserSettings,
} from '../types';
import { runAssetConsolidation } from '../utils/assetConsolidation';
import { computeConsolidatedPositions, PortfolioSummaryMetrics } from '../utils/performanceUtils';
import {
  DEFAULT_SETTINGS,
  SAMPLE_ASSETS,
  SAMPLE_BROKERS,
  SAMPLE_DIVIDENDS,
  SAMPLE_EMERGENCY_EXPENSES,
  SAMPLE_FUNDAMENTALS,
  SAMPLE_PLANNED_INCOMES,
  SAMPLE_TRANSACTIONS,
} from '../utils/sampleData';
import { uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';

const LOCAL_STORE_PREFIX = 'investdash_portfolio_v2_';

export interface FirestoreSyncStats {
  source: 'firestore' | 'demo-local';
  assets: number;
  transactions: number;
  brokers: number;
  dividends: number;
  emergencyExpenses: number;
  plannedIncomes: number;
  fundamentals: number;
  synthesizedAssets?: number;
  sampleTxKeys?: string[];
  sampleAssetKeys?: string[];
  lastLoadedAt: string | null;
}

function parseLocalizedNumber(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/[R$\s]/g, '');
    // Handle Brazilian format "1.234,56" vs US "1234.56"
    const normalized =
      cleaned.includes(',') && cleaned.includes('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function normalizeAssetDoc(docId: string, raw: any): { asset: Asset; aliasKeys: string[] } {
  const ticker = String(raw.ticker || raw.symbol || raw.code || raw.codigo || raw.name || docId)
    .trim()
    .toUpperCase();
  const category = (raw.category || raw.categoria || 'Ações') as AssetCategory;
  const currency = (String(raw.currency || raw.moeda || 'BRL').toUpperCase() === 'USD'
    ? 'USD'
    : 'BRL') as AssetCurrency;

  const asset: Asset = {
    id: docId,
    ticker,
    name: String(raw.name || raw.nome || ticker),
    type: String(raw.type || raw.tipo || category),
    category,
    sector: inferAssetSector(ticker, category, raw.sector || raw.setor),
    isEmergencyReserve: Boolean(
      raw.isEmergencyReserve ?? raw.is_emergency_reserve ?? category === 'Reserva de Emergência'
    ),
    currency,
    currentPrice: parseLocalizedNumber(raw.currentPrice ?? raw.current_price ?? raw.price ?? raw.preco ?? 0),
    ceilingPrice:
      raw.ceilingPrice !== undefined || raw.ceiling_price !== undefined
        ? parseLocalizedNumber(raw.ceilingPrice ?? raw.ceiling_price) || undefined
        : undefined,
    indexer: raw.indexer || undefined,
    indexerRate:
      raw.indexerRate !== undefined || raw.indexer_rate !== undefined
        ? parseLocalizedNumber(raw.indexerRate ?? raw.indexer_rate)
        : undefined,
    issueDate: raw.issueDate ?? raw.issue_date ?? undefined,
    maturityDate: raw.maturityDate ?? raw.maturity_date ?? undefined,
    taxExempt: raw.taxExempt ?? raw.tax_exempt ?? undefined,
    institution: raw.institution ?? undefined,
    tesouroTitle: raw.tesouroTitle ?? raw.tesouro_title ?? undefined,
    manualPriceOverride: Boolean(raw.manualPriceOverride ?? raw.manual_price_override ?? false),
    createdAt: raw.createdAt ?? raw.created_at ?? undefined,
  };

  const aliasKeys = [
    docId,
    raw.id !== undefined && raw.id !== null ? String(raw.id) : '',
    raw.asset_id !== undefined && raw.asset_id !== null ? String(raw.asset_id) : '',
    raw.sqliteId !== undefined && raw.sqliteId !== null ? String(raw.sqliteId) : '',
    ticker,
    ticker.replace(/\.SA$/, ''),
  ].filter(Boolean);

  return { asset, aliasKeys };
}

function normalizeDateField(rawDate: any): string {
  if (!rawDate) return new Date().toISOString().slice(0, 10);
  if (typeof rawDate === 'object' && typeof rawDate.toDate === 'function') {
    return rawDate.toDate().toISOString().slice(0, 10);
  }
  const str = String(rawDate).trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    const [d, m, y] = str.split('/');
    return `${y}-${m}-${d}`;
  }
  return str.slice(0, 10);
}

function normalizeTxDoc(
  id: string,
  raw: any,
  assetLookup: Map<string, string>,
  brokerLookup: Map<string, string>
): { tx: Transaction; rawTickerHint?: string; rawNameHint?: string; rawCategoryHint?: AssetCategory } {
  const rawType = String(raw.type ?? raw.tipo ?? raw.operation ?? 'buy').toLowerCase();
  const rawAssetRef = raw.asset_id ?? raw.assetId ?? raw.asset ?? raw.ativo_id ?? raw.ticker ?? raw.symbol ?? '';
  const refStr = String(rawAssetRef).trim();
  const refUpper = refStr.toUpperCase();
  const resolvedAssetId =
    assetLookup.get(refStr) ||
    assetLookup.get(refUpper) ||
    assetLookup.get(refUpper.replace(/\.SA$/, '')) ||
    (raw.ticker ? assetLookup.get(String(raw.ticker).trim().toUpperCase()) : undefined) ||
    refStr ||
    `unknown_${id}`;

  const rawBrokerRef = String(raw.broker_id ?? raw.brokerId ?? raw.broker ?? raw.corretora_id ?? '').trim();
  const resolvedBrokerId =
    brokerLookup.get(rawBrokerRef) || brokerLookup.get(rawBrokerRef.toLowerCase()) || rawBrokerRef;

  const isSell = rawType === 'sell' || rawType.includes('vend') || rawType === 'v' || rawType === 'resgate';

  return {
    tx: {
      id,
      date: normalizeDateField(raw.date ?? raw.data ?? raw.createdAt),
      asset_id: resolvedAssetId,
      broker_id: resolvedBrokerId,
      type: isSell ? 'sell' : 'buy',
      quantity: parseLocalizedNumber(raw.quantity ?? raw.qty ?? raw.quantidade ?? raw.qtd ?? 0),
      price: parseLocalizedNumber(raw.price ?? raw.unitPrice ?? raw.preco ?? raw.valorUnitario ?? 0),
      costs: parseLocalizedNumber(raw.costs ?? raw.fees ?? raw.tax ?? raw.custos ?? raw.taxas ?? 0),
      ...(raw.externalId ? { externalId: String(raw.externalId) } : {}),
    },
    rawTickerHint: raw.ticker || raw.symbol || raw.ativo || (refUpper && !/^\d+$/.test(refUpper) ? refUpper : undefined),
    rawNameHint: raw.assetName || raw.asset_name || raw.nome,
    rawCategoryHint: (raw.category || raw.categoria) as AssetCategory | undefined,
  };
}

function normalizeDividendDoc(id: string, raw: any, assetLookup: Map<string, string>): Dividend {
  const rawType = String(raw.type ?? raw.tipo ?? 'Dividendo');
  const dType: DividendType = rawType.toUpperCase().includes('JCP')
    ? 'JCP'
    : rawType.toLowerCase().includes('rend')
    ? 'Rendimento'
    : 'Dividendo';
  const rawAssetRef = String(raw.asset_id ?? raw.assetId ?? raw.ticker ?? '').trim();
  const resolvedAssetId =
    assetLookup.get(rawAssetRef) ||
    assetLookup.get(rawAssetRef.toUpperCase()) ||
    rawAssetRef;

  const parsedDataCom = raw.dataCom ? normalizeDateField(raw.dataCom) : undefined;
  const parsedPerShare =
    raw.perShare !== undefined && raw.perShare !== null ? parseLocalizedNumber(raw.perShare) : undefined;
  const parsedSource =
    raw.source === 'manual' || raw.source === 'import' || raw.source === 'auto'
      ? raw.source
      : undefined;

  return {
    id,
    asset_id: resolvedAssetId,
    date: normalizeDateField(raw.date ?? raw.data),
    type: dType,
    value: parseLocalizedNumber(raw.value ?? raw.amount ?? raw.total ?? raw.valor ?? 0),
    ...(parsedDataCom ? { dataCom: parsedDataCom } : {}),
    ...(parsedPerShare && parsedPerShare > 0 ? { perShare: parsedPerShare } : {}),
    ...(parsedSource ? { source: parsedSource } : {}),
    ...(raw.eventKey ? { eventKey: String(raw.eventKey) } : {}),
  };
}

interface PortfolioContextValue {
  loading: boolean;
  firestoreError: string | null;
  syncStats: FirestoreSyncStats;
  reloadPortfolio: () => void;
  assets: Asset[];
  transactions: Transaction[];
  brokers: Broker[];
  dividends: Dividend[];
  emergencyExpenses: EmergencyExpense[];
  plannedIncomes: PlannedIncome[];
  fundamentalsWatchlist: FundamentalWatchItem[];
  settings: UserSettings;
  positions: ConsolidatedPosition[];
  activePositions: ConsolidatedPosition[];
  summary: PortfolioSummaryMetrics;
  effectiveExchangeRate: number;
  // CRUD
  upsertAsset: (asset: Omit<Asset, 'id'> & { id?: string }) => Promise<Asset>;
  bulkUpsertAssets: (items: Asset[]) => Promise<void>;
  deleteAsset: (assetId: string) => Promise<void>;
  upsertTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => Promise<Transaction>;
  bulkAddTransactions: (txs: Array<Omit<Transaction, 'id'>>) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;
  bulkDeleteTransactions: (txIds: string[]) => Promise<void>;
  resetTransactions: (clearAssetsToo?: boolean) => Promise<void>;
  upsertBroker: (broker: Omit<Broker, 'id'> & { id?: string }) => Promise<Broker>;
  deleteBroker: (brokerId: string) => Promise<void>;
  upsertDividend: (div: Omit<Dividend, 'id'> & { id?: string }) => Promise<Dividend>;
  bulkAddDividends: (divs: Array<Omit<Dividend, 'id'>>) => Promise<void>;
  bulkUpsertDividends: (divs: Array<Omit<Dividend, 'id'> & { id?: string }>) => Promise<void>;
  deleteDividend: (divId: string) => Promise<void>;
  bulkDeleteDividends: (divIds: string[]) => Promise<void>;
  upsertEmergencyExpense: (exp: Omit<EmergencyExpense, 'id'> & { id?: string }) => Promise<void>;
  bulkAddEmergencyExpenses: (exps: Array<Omit<EmergencyExpense, 'id'>>) => Promise<void>;
  deleteEmergencyExpense: (id: string) => Promise<void>;
  upsertPlannedIncome: (inc: Omit<PlannedIncome, 'id'> & { id?: string }) => Promise<void>;
  bulkAddPlannedIncomes: (incs: Array<Omit<PlannedIncome, 'id'>>) => Promise<void>;
  deletePlannedIncome: (id: string) => Promise<void>;
  addFundamentalWatch: (ticker: string) => Promise<void>;
  removeFundamentalWatch: (id: string) => Promise<void>;
  updateSettings: (partial: Partial<UserSettings>) => Promise<void>;
  restoreBackup: (backup: any) => Promise<void>;
  resetDemoData: () => void;
  buildAIPortfolioPayload: () => any;
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function PortfolioProvider({ children }: { children: React.ReactNode }) {
  const { user, isFirebaseEnabled } = useAuth();
  const { quotes, usdBrl, fixedIncomeRates, tesouroTitles, refreshQuotes } = useQuotes();

  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [syncStats, setSyncStats] = useState<FirestoreSyncStats>({
    source: 'demo-local',
    assets: 0,
    transactions: 0,
    brokers: 0,
    dividends: 0,
    emergencyExpenses: 0,
    plannedIncomes: 0,
    fundamentals: 0,
    lastLoadedAt: null,
  });

  const [assets, setAssets] = useState<Asset[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [brokers, setBrokers] = useState<Broker[]>([]);
  const [dividends, setDividends] = useState<Dividend[]>([]);
  const [emergencyExpenses, setEmergencyExpenses] = useState<EmergencyExpense[]>([]);
  const [plannedIncomes, setPlannedIncomes] = useState<PlannedIncome[]>([]);
  const [fundamentalsWatchlist, setFundamentalsWatchlist] = useState<FundamentalWatchItem[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  const initialQuotesLoaded = useRef(false);
  const lastLoadSuccessAtRef = useRef<number>(0);
  const useFirestore = Boolean(isFirebaseEnabled && db && user && !user.isDemo);

  const storageKey = `${LOCAL_STORE_PREFIX}${user?.uid || 'anon'}`;
  const firestoreCacheKey = `investdash_fs_cache_v1_${user?.uid || 'anon'}`;

  const saveLocalSnapshot = useCallback(
    (snap: {
      assets: Asset[];
      transactions: Transaction[];
      brokers: Broker[];
      dividends: Dividend[];
      emergencyExpenses: EmergencyExpense[];
      plannedIncomes: PlannedIncome[];
      fundamentalsWatchlist: FundamentalWatchItem[];
      settings: UserSettings;
    }) => {
      if (useFirestore) return;
      try {
        localStorage.setItem(storageKey, JSON.stringify(snap));
      } catch {
        // ignore quota errors
      }
    },
    [storageKey, useFirestore]
  );

  // Auto-recover when iOS/mobile PWA wakes up from background or regains network
  useEffect(() => {
    if (!useFirestore || !user) return;
    const handleResume = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const stale = Date.now() - lastLoadSuccessAtRef.current > 2 * 60 * 1000;
      if (assets.length === 0 || stale) {
        setReloadTick((t) => t + 1);
      }
    };
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted || assets.length === 0) {
        setReloadTick((t) => t + 1);
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [useFirestore, user, assets.length]);

  // Load portfolio data (Firestore with instant local read-through cache, or Demo LocalStorage)
  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    initialQuotesLoaded.current = false;

    // Hydrate last verified Firestore snapshot immediately so mobile PWA never flashes R$ 0,00
    let hydratedFromCache = false;
    if (useFirestore) {
      try {
        const rawCache = localStorage.getItem(firestoreCacheKey);
        if (rawCache) {
          const cached = JSON.parse(rawCache);
          if (cached && (Array.isArray(cached.assets) || Array.isArray(cached.transactions))) {
            setAssets(cached.assets || []);
            setTransactions(cached.transactions || []);
            setBrokers(cached.brokers || []);
            setDividends(cached.dividends || []);
            setEmergencyExpenses(cached.emergencyExpenses || []);
            setPlannedIncomes(cached.plannedIncomes || []);
            setFundamentalsWatchlist(cached.fundamentalsWatchlist || []);
            if (cached.settings) {
              setSettings({
                ...DEFAULT_SETTINGS,
                ...cached.settings,
                targets: {
                  ...DEFAULT_SETTINGS.targets,
                  ...(cached.settings.targets || {}),
                },
              });
            }
            hydratedFromCache = Boolean((cached.assets || []).length > 0 || (cached.transactions || []).length > 0);
          }
        }
      } catch {
        // ignore corrupted cache
      }
    }

    const withTimeout = <T,>(promise: Promise<T>, ms = 15000): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms);
        promise
          .then((v) => {
            clearTimeout(timer);
            resolve(v);
          })
          .catch((e) => {
            clearTimeout(timer);
            reject(e);
          });
      });

    const load = async () => {
      setLoading(true);
      setFirestoreError(null);
      try {
        if (useFirestore && db) {
          const userCol = (name: string) => collection(db!, 'users', user.uid, name);

          const fetchAllFromFirestore = async () => {
            const deniedCols: string[] = [];
            const otherErrors: string[] = [];

            const safeGetDocs = async (colName: string) => {
              try {
                return await withTimeout(getDocs(userCol(colName)), 15000);
              } catch (err: any) {
                const code = String(err?.code || '');
                if (code.includes('permission-denied')) {
                  deniedCols.push(colName);
                } else {
                  otherErrors.push(`${colName}: ${err?.message || code}`);
                }
                return null;
              }
            };

            const safeGetSettingsGeneral = async () => {
              try {
                const snap = await withTimeout(getDoc(doc(db!, 'users', user.uid, 'settings', 'general')), 15000);
                return snap.exists() ? snap.data() : null;
              } catch (err: any) {
                const code = String(err?.code || '');
                if (code.includes('permission-denied')) {
                  deniedCols.push('settings/general');
                } else {
                  otherErrors.push(`settings/general: ${err?.message || code}`);
                }
                return null;
              }
            };

            const [aSnap, tSnap, bSnap, dSnap, eSnap, iSnap, fSnap, generalSettings] = await Promise.all([
              safeGetDocs('assets'),
              safeGetDocs('transactions'),
              safeGetDocs('brokers'),
              safeGetDocs('dividends'),
              safeGetDocs('emergency_expenses'),
              safeGetDocs('planned_incomes'),
              safeGetDocs('fundamentals'),
              safeGetSettingsGeneral(),
            ]);

            return { aSnap, tSnap, bSnap, dSnap, eSnap, iSnap, fSnap, generalSettings, deniedCols, otherErrors };
          };

          let result = await fetchAllFromFirestore();
          // Automatic retry once if mobile wake-up caused transient timeout/network error on both core collections
          if (!cancelled && !result.aSnap && !result.tSnap && result.deniedCols.length === 0 && result.otherErrors.length > 0) {
            await new Promise((r) => setTimeout(r, 1500));
            if (!cancelled) {
              result = await fetchAllFromFirestore();
            }
          }

          const { aSnap, tSnap, bSnap, dSnap, eSnap, iSnap, fSnap, generalSettings, deniedCols, otherErrors } = result;

          // Safety guard: never wipe valid cached portfolio with empty state on transient network failure
          if (!aSnap && !tSnap && otherErrors.length > 0 && hydratedFromCache) {
            if (!cancelled) {
              setFirestoreError(
                `Conexão instável com o Cloud Firestore (${otherErrors[0]}). Exibindo último snapshot salvo; toque em Recarregar para tentar novamente.`
              );
            }
            return;
          }

          const parsedAssets = aSnap ? aSnap.docs.map((d) => normalizeAssetDoc(d.id, d.data())) : [];
          const loadedAssets: Asset[] = parsedAssets.map((p) => p.asset);
          const assetLookup = new Map<string, string>();
          for (const p of parsedAssets) {
            for (const key of p.aliasKeys) {
              if (!assetLookup.has(key)) assetLookup.set(key, p.asset.id);
            }
          }

          const brokerLookup = new Map<string, string>();
          const loadedBrokers: Broker[] = bSnap
            ? bSnap.docs.map((d) => {
                const raw: any = d.data();
                const name = String(raw.name || raw.nome || d.id);
                brokerLookup.set(d.id, d.id);
                if (raw.id !== undefined && raw.id !== null) brokerLookup.set(String(raw.id), d.id);
                brokerLookup.set(name.toLowerCase(), d.id);
                return { id: d.id, name };
              })
            : [];

          const parsedTxs = tSnap
            ? tSnap.docs.map((d) => normalizeTxDoc(d.id, d.data(), assetLookup, brokerLookup))
            : [];
          const loadedTxs: Transaction[] = parsedTxs.map((p) => p.tx);

          // Auto-recover assets for any orphan transactions so invested capital never disappears
          const existingAssetIds = new Set(loadedAssets.map((a) => a.id));
          let synthesizedAssets = 0;
          for (const item of parsedTxs) {
            const aid = item.tx.asset_id;
            if (!existingAssetIds.has(aid)) {
              const ticker = (item.rawTickerHint || aid).trim().toUpperCase();
              const cat: AssetCategory =
                item.rawCategoryHint ||
                (ticker.endsWith('11') ? 'FIIs' : ticker.includes('TESOURO') || ticker.includes('CDB') ? 'Renda Fixa' : 'Ações');
              loadedAssets.push({
                id: aid,
                ticker,
                name: item.rawNameHint || ticker,
                type: cat,
                category: cat,
                sector: inferAssetSector(ticker, cat),
                isEmergencyReserve: cat === 'Reserva de Emergência',
                currency: 'BRL',
                currentPrice: item.tx.price || 0,
              });
              existingAssetIds.add(aid);
              assetLookup.set(aid, aid);
              assetLookup.set(ticker, aid);
              synthesizedAssets += 1;
            }
          }

          const loadedDivs = dSnap
            ? dSnap.docs.map((d) => normalizeDividendDoc(d.id, d.data(), assetLookup))
            : [];

          const loadedExp = eSnap
            ? (eSnap.docs.map((d) => {
                const data: any = d.data();
                return {
                  id: d.id,
                  description: String(data.description || data.descricao || ''),
                  value: parseLocalizedNumber(data.value ?? data.amount ?? data.valor ?? 0),
                  date: normalizeDateField(data.date ?? data.data),
                  paid: Boolean(data.paid ?? data.pago),
                };
              }) as EmergencyExpense[])
            : [];
          const loadedInc = iSnap
            ? (iSnap.docs.map((d) => {
                const data: any = d.data();
                return {
                  id: d.id,
                  description: String(data.description || data.descricao || ''),
                  value: parseLocalizedNumber(data.value ?? data.amount ?? data.valor ?? 0),
                  date: normalizeDateField(data.date ?? data.data),
                  received: Boolean(data.received ?? data.recebido),
                };
              }) as PlannedIncome[])
            : [];
          const loadedFund = fSnap
            ? (fSnap.docs.map((d) => {
                const data: any = d.data();
                return {
                  id: d.id,
                  ticker: String(data.ticker || d.id).toUpperCase(),
                  createdAt: String(data.createdAt || new Date().toISOString()),
                };
              }) as FundamentalWatchItem[])
            : [];

          let loadedSettingsData: any = generalSettings;
          if (!loadedSettingsData && !deniedCols.includes('settings/general')) {
            try {
              const allSettings = await withTimeout(getDocs(userCol('settings')), 10000);
              if (!allSettings.empty) loadedSettingsData = allSettings.docs[0].data();
            } catch {
              // ignore if list permission is restricted on settings
            }
          }

          const consolidated = runAssetConsolidation(loadedAssets, loadedTxs, loadedDivs);

          const sampleAssetKeys = aSnap && !aSnap.empty ? Object.keys(aSnap.docs[0].data()) : [];
          const sampleTxKeys = tSnap && !tSnap.empty ? Object.keys(tSnap.docs[0].data()) : [];
          const mergedSettings: UserSettings = loadedSettingsData
            ? {
                ...DEFAULT_SETTINGS,
                ...loadedSettingsData,
                targets: {
                  ...DEFAULT_SETTINGS.targets,
                  ...(loadedSettingsData.targets || {}),
                },
              }
            : DEFAULT_SETTINGS;

          if (!cancelled) {
            setAssets(consolidated.assets);
            setTransactions(consolidated.transactions);
            setBrokers(loadedBrokers);
            setDividends(consolidated.dividends);
            setEmergencyExpenses(loadedExp);
            setPlannedIncomes(loadedInc);
            setFundamentalsWatchlist(loadedFund);
            setSettings(mergedSettings);
            setSyncStats({
              source: 'firestore',
              assets: consolidated.assets.length,
              transactions: consolidated.transactions.length,
              brokers: loadedBrokers.length,
              dividends: consolidated.dividends.length,
              emergencyExpenses: loadedExp.length,
              plannedIncomes: loadedInc.length,
              fundamentals: loadedFund.length,
              synthesizedAssets,
              sampleAssetKeys,
              sampleTxKeys,
              lastLoadedAt: new Date().toISOString(),
            });

            if (deniedCols.length === 0 && otherErrors.length === 0) {
              lastLoadSuccessAtRef.current = Date.now();
              // Save read-through local snapshot for instant next mobile PWA launch
              try {
                localStorage.setItem(
                  firestoreCacheKey,
                  JSON.stringify({
                    ts: Date.now(),
                    assets: consolidated.assets,
                    transactions: consolidated.transactions,
                    brokers: loadedBrokers,
                    dividends: consolidated.dividends,
                    emergencyExpenses: loadedExp,
                    plannedIncomes: loadedInc,
                    fundamentalsWatchlist: loadedFund,
                    settings: mergedSettings,
                  })
                );
              } catch {
                // ignore quota errors
              }
            }

            if (deniedCols.length > 0) {
              setFirestoreError(
                `Permissão negada no Cloud Firestore nas coleções: ${deniedCols.join(', ')}. Atualize as Regras do Firestore em dash-investimento para liberar users/{userId}/** ao usuário autenticado (isOwner(userId)).`
              );
            } else if (otherErrors.length > 0) {
              setFirestoreError(`Erro ao ler Firestore (${otherErrors[0]}).`);
            }
          }
        } else {
          const raw = localStorage.getItem(storageKey);
          let parsed: any = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = null;
            }
          }

          const rawAssets = parsed?.assets || SAMPLE_ASSETS;
          const rawTxs = parsed?.transactions || SAMPLE_TRANSACTIONS;
          const rawDivs = parsed?.dividends || SAMPLE_DIVIDENDS;
          const consolidated = runAssetConsolidation(rawAssets, rawTxs, rawDivs);

          if (!cancelled) {
            setAssets(consolidated.assets);
            setTransactions(consolidated.transactions);
            setBrokers(parsed?.brokers || SAMPLE_BROKERS);
            setDividends(consolidated.dividends);
            setEmergencyExpenses(parsed?.emergencyExpenses || SAMPLE_EMERGENCY_EXPENSES);
            setPlannedIncomes(parsed?.plannedIncomes || SAMPLE_PLANNED_INCOMES);
            setFundamentalsWatchlist(parsed?.fundamentalsWatchlist || SAMPLE_FUNDAMENTALS);
            setSettings(parsed?.settings ? { ...DEFAULT_SETTINGS, ...parsed.settings } : DEFAULT_SETTINGS);
            setSyncStats({
              source: 'demo-local',
              assets: consolidated.assets.length,
              transactions: consolidated.transactions.length,
              brokers: (parsed?.brokers || SAMPLE_BROKERS).length,
              dividends: consolidated.dividends.length,
              emergencyExpenses: (parsed?.emergencyExpenses || SAMPLE_EMERGENCY_EXPENSES).length,
              plannedIncomes: (parsed?.plannedIncomes || SAMPLE_PLANNED_INCOMES).length,
              fundamentals: (parsed?.fundamentalsWatchlist || SAMPLE_FUNDAMENTALS).length,
              lastLoadedAt: new Date().toISOString(),
            });
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          const code = String(err?.code || '');
          if (code.includes('permission-denied')) {
            setFirestoreError(
              'Permissão negada ao ler o Cloud Firestore. Verifique as regras de segurança (isOwner(userId)) ou se o Database ID do projeto está correto.'
            );
          } else if (code.includes('not-found')) {
            setFirestoreError(
              'Banco Cloud Firestore não encontrado. Verifique se o Database ID (ex: "(default)" ou o ID nomeado do AI Studio) está preenchido corretamente.'
            );
          } else {
            setFirestoreError(`Erro ao carregar dados do Firestore: ${err?.message || 'falha de conexão'}`);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [user, useFirestore, storageKey, firestoreCacheKey, reloadTick]);

  // Persist local changes when in Demo/Local mode
  useEffect(() => {
    if (loading || !user || useFirestore) return;
    saveLocalSnapshot({
      assets,
      transactions,
      brokers,
      dividends,
      emergencyExpenses,
      plannedIncomes,
      fundamentalsWatchlist,
      settings,
    });
  }, [
    loading,
    user,
    useFirestore,
    assets,
    transactions,
    brokers,
    dividends,
    emergencyExpenses,
    plannedIncomes,
    fundamentalsWatchlist,
    settings,
    saveLocalSnapshot,
  ]);

  // Keep Firestore read-through snapshot updated after mutations (deletes, imports, reconciliations)
  // so mobile PWA launches never flash stale pre-edit balances
  useEffect(() => {
    if (loading || !user || !useFirestore || lastLoadSuccessAtRef.current === 0) return;
    try {
      localStorage.setItem(
        firestoreCacheKey,
        JSON.stringify({
          ts: Date.now(),
          assets,
          transactions,
          brokers,
          dividends,
          emergencyExpenses,
          plannedIncomes,
          fundamentalsWatchlist,
          settings,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [
    loading,
    user,
    useFirestore,
    firestoreCacheKey,
    assets,
    transactions,
    brokers,
    dividends,
    emergencyExpenses,
    plannedIncomes,
    fundamentalsWatchlist,
    settings,
  ]);

  // Auto-fetch quotes once portfolio assets load
  useEffect(() => {
    if (!loading && assets.length > 0 && !initialQuotesLoaded.current) {
      initialQuotesLoaded.current = true;
      refreshQuotes(assets.map((a) => a.ticker));
    }
  }, [loading, assets, refreshQuotes]);

  const effectiveExchangeRate =
    settings.autoExchangeRate !== false && usdBrl > 0 ? usdBrl : settings.exchangeRate || 5.75;

  const { positions, summary } = useMemo(
    () =>
      computeConsolidatedPositions({
        assets,
        transactions,
        dividends,
        quotes,
        tesouroTitles,
        exchangeRate: effectiveExchangeRate,
        fixedIncomeRates,
        ceilingPrices: settings.targets.ceilingPrices,
      }),
    [assets, transactions, dividends, quotes, tesouroTitles, effectiveExchangeRate, fixedIncomeRates, settings.targets.ceilingPrices]
  );

  const activePositions = useMemo(() => positions.filter((p) => p.quantity > 0.000001), [positions]);

  // Firestore helpers (including chunked writeBatch for fast 800+ row B3 imports & resets)
  const stripUndefined = (obj: Record<string, any>) => {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) clean[k] = v;
    }
    return clean;
  };
  const fsSet = async (colName: string, id: string, data: any) => {
    if (useFirestore && db && user) {
      await setDoc(doc(db, 'users', user.uid, colName, id), stripUndefined(data), { merge: true });
    }
  };
  const fsDel = async (colName: string, id: string) => {
    if (useFirestore && db && user) {
      await deleteDoc(doc(db, 'users', user.uid, colName, id));
    }
  };
  const fsBatchSet = async (colName: string, items: Array<{ id: string; [k: string]: any }>) => {
    if (!useFirestore || !db || !user || items.length === 0) return;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + 400)) {
        batch.set(doc(db, 'users', user.uid, colName, item.id), stripUndefined(item), { merge: true });
      }
      await batch.commit();
    }
  };
  const fsBatchDel = async (colName: string, ids: string[]) => {
    if (!useFirestore || !db || !user || ids.length === 0) return;
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', user.uid, colName, id));
      }
      await batch.commit();
    }
  };

  const upsertAsset = async (input: Omit<Asset, 'id'> & { id?: string }) => {
    const id = input.id || uid('ast');
    const cleanTicker = input.ticker.trim().toUpperCase();
    const asset: Asset = {
      ...input,
      id,
      ticker: cleanTicker,
      sector: inferAssetSector(cleanTicker, input.category, input.sector),
    };
    setAssets((prev) => {
      const idx = prev.findIndex((a) => a.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = asset;
        return copy;
      }
      return [...prev, asset];
    });
    await fsSet('assets', id, asset);
    return asset;
  };

  const bulkUpsertAssets = async (items: Asset[]) => {
    if (items.length === 0) return;
    setAssets((prev) => {
      const map = new Map(prev.map((a) => [a.id, a]));
      for (const item of items) map.set(item.id, item);
      return Array.from(map.values());
    });
    await fsBatchSet('assets', items);
  };

  const deleteAsset = async (assetId: string) => {
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
    await fsDel('assets', assetId);
  };

  const upsertTransaction = async (input: Omit<Transaction, 'id'> & { id?: string }) => {
    const id = input.id || uid('tx');
    const tx: Transaction = { ...input, id };
    setTransactions((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = tx;
        return copy;
      }
      return [...prev, tx];
    });
    await fsSet('transactions', id, tx);
    return tx;
  };

  const bulkAddTransactions = async (txs: Array<Omit<Transaction, 'id'>>) => {
    if (txs.length === 0) return;
    const withIds = txs.map((t) => ({ ...t, id: uid('tx') }));
    setTransactions((prev) => [...prev, ...withIds]);
    await fsBatchSet('transactions', withIds);
  };

  const deleteTransaction = async (txId: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== txId));
    await fsDel('transactions', txId);
  };

  const bulkDeleteTransactions = async (txIds: string[]) => {
    if (txIds.length === 0) return;
    const idSet = new Set(txIds);
    setTransactions((prev) => prev.filter((t) => !idSet.has(t.id)));
    await fsBatchDel('transactions', txIds);
  };

  const resetTransactions = async (clearAssetsToo = false) => {
    const oldTxIds = transactions.map((t) => t.id);
    const oldAssetIds = clearAssetsToo ? assets.map((a) => a.id) : [];
    setTransactions([]);
    if (clearAssetsToo) setAssets([]);
    await fsBatchDel('transactions', oldTxIds);
    if (clearAssetsToo && oldAssetIds.length > 0) {
      await fsBatchDel('assets', oldAssetIds);
    }
  };

  const upsertBroker = async (input: Omit<Broker, 'id'> & { id?: string }) => {
    const id = input.id || uid('brk');
    const broker: Broker = { ...input, id };
    setBrokers((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = broker;
        return copy;
      }
      return [...prev, broker];
    });
    await fsSet('brokers', id, broker);
    return broker;
  };

  const deleteBroker = async (brokerId: string) => {
    setBrokers((prev) => prev.filter((b) => b.id !== brokerId));
    await fsDel('brokers', brokerId);
  };

  const upsertDividend = async (input: Omit<Dividend, 'id'> & { id?: string }) => {
    const id = input.id || uid('div');
    const divItem: Dividend = { ...input, id };
    setDividends((prev) => {
      const idx = prev.findIndex((d) => d.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = divItem;
        return copy;
      }
      return [...prev, divItem];
    });
    await fsSet('dividends', id, divItem);
    return divItem;
  };

  const bulkAddDividends = async (divs: Array<Omit<Dividend, 'id'>>) => {
    if (divs.length === 0) return;
    const withIds = divs.map((d) => ({ ...d, id: uid('div') }));
    setDividends((prev) => [...prev, ...withIds]);
    await fsBatchSet('dividends', withIds);
  };

  const bulkUpsertDividends = async (divs: Array<Omit<Dividend, 'id'> & { id?: string }>) => {
    if (divs.length === 0) return;
    const prepared: Dividend[] = divs.map((d) => ({ ...d, id: d.id || uid('div') }));
    const byId = new Map(prepared.map((d) => [d.id, d]));
    setDividends((prev) => {
      const updated = prev.map((existing) => (byId.has(existing.id) ? byId.get(existing.id)! : existing));
      const existingIds = new Set(prev.map((d) => d.id));
      const inserted = prepared.filter((d) => !existingIds.has(d.id));
      return [...updated, ...inserted];
    });
    await fsBatchSet('dividends', prepared);
  };

  const deleteDividend = async (divId: string) => {
    setDividends((prev) => prev.filter((d) => d.id !== divId));
    await fsDel('dividends', divId);
  };

  const bulkDeleteDividends = async (divIds: string[]) => {
    if (divIds.length === 0) return;
    const idSet = new Set(divIds);
    setDividends((prev) => prev.filter((d) => !idSet.has(d.id)));
    await fsBatchDel('dividends', divIds);
  };

  const upsertEmergencyExpense = async (input: Omit<EmergencyExpense, 'id'> & { id?: string }) => {
    const id = input.id || uid('exp');
    const item: EmergencyExpense = { ...input, id };
    setEmergencyExpenses((prev) => {
      const idx = prev.findIndex((e) => e.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = item;
        return copy;
      }
      return [...prev, item];
    });
    await fsSet('emergency_expenses', id, item);
  };

  const bulkAddEmergencyExpenses = async (items: Array<Omit<EmergencyExpense, 'id'>>) => {
    const withIds = items.map((e) => ({ ...e, id: uid('exp') }));
    setEmergencyExpenses((prev) => [...prev, ...withIds]);
    if (useFirestore) await Promise.all(withIds.map((e) => fsSet('emergency_expenses', e.id, e)));
  };

  const deleteEmergencyExpense = async (id: string) => {
    setEmergencyExpenses((prev) => prev.filter((e) => e.id !== id));
    await fsDel('emergency_expenses', id);
  };

  const upsertPlannedIncome = async (input: Omit<PlannedIncome, 'id'> & { id?: string }) => {
    const id = input.id || uid('inc');
    const item: PlannedIncome = { ...input, id };
    setPlannedIncomes((prev) => {
      const idx = prev.findIndex((e) => e.id === id);
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = item;
        return copy;
      }
      return [...prev, item];
    });
    await fsSet('planned_incomes', id, item);
  };

  const bulkAddPlannedIncomes = async (items: Array<Omit<PlannedIncome, 'id'>>) => {
    const withIds = items.map((e) => ({ ...e, id: uid('inc') }));
    setPlannedIncomes((prev) => [...prev, ...withIds]);
    if (useFirestore) await Promise.all(withIds.map((e) => fsSet('planned_incomes', e.id, e)));
  };

  const deletePlannedIncome = async (id: string) => {
    setPlannedIncomes((prev) => prev.filter((e) => e.id !== id));
    await fsDel('planned_incomes', id);
  };

  const addFundamentalWatch = async (ticker: string) => {
    const clean = ticker.trim().toUpperCase();
    if (!clean || fundamentalsWatchlist.some((f) => f.ticker === clean)) return;
    const item: FundamentalWatchItem = { id: uid('fnd'), ticker: clean, createdAt: new Date().toISOString() };
    setFundamentalsWatchlist((prev) => [item, ...prev]);
    await fsSet('fundamentals', item.id, item);
  };

  const removeFundamentalWatch = async (id: string) => {
    setFundamentalsWatchlist((prev) => prev.filter((f) => f.id !== id));
    await fsDel('fundamentals', id);
  };

  const updateSettings = async (partial: Partial<UserSettings>) => {
    setSettings((prev) => {
      const merged: UserSettings = {
        ...prev,
        ...partial,
        targets: partial.targets ? { ...prev.targets, ...partial.targets } : prev.targets,
      };
      if (useFirestore && db && user) {
        setDoc(doc(db, 'users', user.uid, 'settings', 'general'), stripUndefined(merged)).catch(() => {});
      }
      return merged;
    });
  };

  const restoreBackup = async (backup: any) => {
    const consolidated = runAssetConsolidation(
      backup.assets || [],
      backup.transactions || [],
      backup.dividends || []
    );
    setAssets(consolidated.assets);
    setTransactions(consolidated.transactions);
    setBrokers(backup.brokers || []);
    setDividends(consolidated.dividends);
    setEmergencyExpenses(backup.emergencyExpenses || []);
    setPlannedIncomes(backup.plannedIncomes || []);
    setFundamentalsWatchlist(backup.fundamentalsWatchlist || []);
    if (backup.settings) setSettings({ ...DEFAULT_SETTINGS, ...backup.settings });
  };

  const resetDemoData = () => {
    localStorage.removeItem(storageKey);
    setAssets(SAMPLE_ASSETS);
    setTransactions(SAMPLE_TRANSACTIONS);
    setBrokers(SAMPLE_BROKERS);
    setDividends(SAMPLE_DIVIDENDS);
    setEmergencyExpenses(SAMPLE_EMERGENCY_EXPENSES);
    setPlannedIncomes(SAMPLE_PLANNED_INCOMES);
    setFundamentalsWatchlist(SAMPLE_FUNDAMENTALS);
    setSettings(DEFAULT_SETTINGS);
  };

  const buildAIPortfolioPayload = useCallback(() => {
    return {
      totalNetWorthBRL: Number(summary.totalNetWorthBRL.toFixed(2)),
      totalInvestedBRL: Number(summary.totalInvestedBRL.toFixed(2)),
      totalReturnPercent: Number(summary.totalReturnPercent.toFixed(2)),
      totalDividendsBRL: Number(summary.totalDividendsBRL.toFixed(2)),
      totalUSDAssetsValueBRL: Number(summary.totalUSDAssetsValueBRL.toFixed(2)),
      emergencyReserveBRL: Number(summary.emergencyReserveBRL.toFixed(2)),
      exchangeRate: effectiveExchangeRate,
      categoryTotals: summary.categoryTotals,
      targets: settings.targets,
      positions: activePositions.map((p) => ({
        assetId: p.asset.id,
        ticker: p.asset.ticker,
        name: p.asset.name,
        category: p.asset.category,
        sector: p.asset.sector,
        currency: p.asset.currency,
        isEmergencyReserve: p.asset.isEmergencyReserve,
        quantity: p.quantity,
        averagePrice: Number(p.averagePrice.toFixed(2)),
        currentPriceOriginal: Number(p.currentPriceOriginal.toFixed(2)),
        ceilingPrice: p.ceilingPrice ?? null,
        currentValueBRL: Number(p.currentValueBRL.toFixed(2)),
        weightPercent: Number(p.weightPercent.toFixed(2)),
        unrealizedPnlPercent: Number(p.unrealizedPnlPercent.toFixed(2)),
        dividendsReceivedBRL: Number(p.dividendsReceivedBRL.toFixed(2)),
      })),
    };
  }, [summary, effectiveExchangeRate, settings.targets, activePositions]);

  const liveSyncStats = useMemo<FirestoreSyncStats>(
    () => ({
      ...syncStats,
      assets: assets.length,
      transactions: transactions.length,
      brokers: brokers.length,
      dividends: dividends.length,
      emergencyExpenses: emergencyExpenses.length,
      plannedIncomes: plannedIncomes.length,
      fundamentals: fundamentalsWatchlist.length,
    }),
    [
      syncStats,
      assets.length,
      transactions.length,
      brokers.length,
      dividends.length,
      emergencyExpenses.length,
      plannedIncomes.length,
      fundamentalsWatchlist.length,
    ]
  );

  return (
    <PortfolioContext.Provider
      value={{
        loading,
        firestoreError,
        syncStats: liveSyncStats,
        reloadPortfolio: () => setReloadTick((t) => t + 1),
        assets,
        transactions,
        brokers,
        dividends,
        emergencyExpenses,
        plannedIncomes,
        fundamentalsWatchlist,
        settings,
        positions,
        activePositions,
        summary,
        effectiveExchangeRate,
        upsertAsset,
        bulkUpsertAssets,
        deleteAsset,
        upsertTransaction,
        bulkAddTransactions,
        deleteTransaction,
        bulkDeleteTransactions,
        resetTransactions,
        upsertBroker,
        deleteBroker,
        upsertDividend,
        bulkAddDividends,
        bulkUpsertDividends,
        deleteDividend,
        bulkDeleteDividends,
        upsertEmergencyExpense,
        bulkAddEmergencyExpenses,
        deleteEmergencyExpense,
        upsertPlannedIncome,
        bulkAddPlannedIncomes,
        deletePlannedIncome,
        addFundamentalWatch,
        removeFundamentalWatch,
        updateSettings,
        restoreBackup,
        resetDemoData,
        buildAIPortfolioPayload,
      }}
    >
      {children}
    </PortfolioContext.Provider>
  );
}

export function usePortfolio() {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used inside PortfolioProvider');
  return ctx;
}
