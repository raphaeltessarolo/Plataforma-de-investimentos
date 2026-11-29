import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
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
  lastLoadedAt: string | null;
}

function normalizeAssetDoc(id: string, raw: any): Asset {
  const ticker = String(raw.ticker || raw.symbol || id).trim().toUpperCase();
  const category = (raw.category || 'Ações') as AssetCategory;
  const currency = (raw.currency === 'USD' ? 'USD' : 'BRL') as AssetCurrency;
  return {
    id,
    ticker,
    name: String(raw.name || ticker),
    type: String(raw.type || category),
    category,
    sector: inferAssetSector(ticker, category, raw.sector),
    isEmergencyReserve: Boolean(raw.isEmergencyReserve ?? raw.is_emergency_reserve ?? category === 'Reserva de Emergência'),
    currency,
    currentPrice: Number(raw.currentPrice ?? raw.current_price ?? raw.price ?? 0) || 0,
    ceilingPrice:
      raw.ceilingPrice !== undefined || raw.ceiling_price !== undefined
        ? Number(raw.ceilingPrice ?? raw.ceiling_price) || undefined
        : undefined,
    indexer: raw.indexer || undefined,
    indexerRate:
      raw.indexerRate !== undefined || raw.indexer_rate !== undefined
        ? Number(raw.indexerRate ?? raw.indexer_rate)
        : undefined,
    issueDate: raw.issueDate ?? raw.issue_date ?? undefined,
    maturityDate: raw.maturityDate ?? raw.maturity_date ?? undefined,
    taxExempt: raw.taxExempt ?? raw.tax_exempt ?? undefined,
    institution: raw.institution ?? undefined,
    tesouroTitle: raw.tesouroTitle ?? raw.tesouro_title ?? undefined,
    createdAt: raw.createdAt ?? raw.created_at ?? undefined,
  };
}

function normalizeTxDoc(id: string, raw: any): Transaction {
  const rawType = String(raw.type || 'buy').toLowerCase();
  return {
    id,
    date: String(raw.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    asset_id: String(raw.asset_id ?? raw.assetId ?? ''),
    broker_id: String(raw.broker_id ?? raw.brokerId ?? ''),
    type: rawType === 'sell' || rawType.includes('vend') ? 'sell' : 'buy',
    quantity: Number(raw.quantity ?? raw.qty ?? 0) || 0,
    price: Number(raw.price ?? raw.unitPrice ?? 0) || 0,
    costs: Number(raw.costs ?? raw.fees ?? raw.tax ?? 0) || 0,
  };
}

function normalizeDividendDoc(id: string, raw: any): Dividend {
  const rawType = String(raw.type || 'Dividendo');
  const dType: DividendType = rawType.toUpperCase().includes('JCP')
    ? 'JCP'
    : rawType.toLowerCase().includes('rend')
    ? 'Rendimento'
    : 'Dividendo';
  return {
    id,
    asset_id: String(raw.asset_id ?? raw.assetId ?? ''),
    date: String(raw.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    type: dType,
    value: Number(raw.value ?? raw.amount ?? raw.total ?? 0) || 0,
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
  deleteAsset: (assetId: string) => Promise<void>;
  upsertTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => Promise<Transaction>;
  bulkAddTransactions: (txs: Array<Omit<Transaction, 'id'>>) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;
  resetTransactions: () => Promise<void>;
  upsertBroker: (broker: Omit<Broker, 'id'> & { id?: string }) => Promise<Broker>;
  deleteBroker: (brokerId: string) => Promise<void>;
  upsertDividend: (div: Omit<Dividend, 'id'> & { id?: string }) => Promise<Dividend>;
  bulkAddDividends: (divs: Array<Omit<Dividend, 'id'>>) => Promise<void>;
  deleteDividend: (divId: string) => Promise<void>;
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
  const { quotes, usdBrl, fixedIncomeRates, refreshQuotes } = useQuotes();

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
  const useFirestore = Boolean(isFirebaseEnabled && db && user && !user.isDemo);

  const storageKey = `${LOCAL_STORE_PREFIX}${user?.uid || 'anon'}`;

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

  // Load portfolio data (Firestore or LocalStorage seeded with Demo data)
  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    initialQuotesLoaded.current = false;

    const load = async () => {
      setLoading(true);
      setFirestoreError(null);
      try {
        if (useFirestore && db) {
          const userCol = (name: string) => collection(db!, 'users', user.uid, name);
          const deniedCols: string[] = [];
          const otherErrors: string[] = [];

          const safeGetDocs = async (colName: string) => {
            try {
              return await getDocs(userCol(colName));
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
              const snap = await getDoc(doc(db!, 'users', user.uid, 'settings', 'general'));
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

          const loadedAssets = aSnap ? aSnap.docs.map((d) => normalizeAssetDoc(d.id, d.data())) : [];
          const loadedTxs = tSnap ? tSnap.docs.map((d) => normalizeTxDoc(d.id, d.data())) : [];
          const loadedDivs = dSnap ? dSnap.docs.map((d) => normalizeDividendDoc(d.id, d.data())) : [];
          const loadedBrokers = bSnap
            ? (bSnap.docs.map((d) => ({ id: d.id, name: String((d.data() as any).name || d.id) })) as Broker[])
            : [];
          const loadedExp = eSnap
            ? (eSnap.docs.map((d) => {
                const data: any = d.data();
                return {
                  id: d.id,
                  description: String(data.description || ''),
                  value: Number(data.value ?? data.amount ?? 0) || 0,
                  date: String(data.date || '').slice(0, 10),
                  paid: Boolean(data.paid),
                };
              }) as EmergencyExpense[])
            : [];
          const loadedInc = iSnap
            ? (iSnap.docs.map((d) => {
                const data: any = d.data();
                return {
                  id: d.id,
                  description: String(data.description || ''),
                  value: Number(data.value ?? data.amount ?? 0) || 0,
                  date: String(data.date || '').slice(0, 10),
                  received: Boolean(data.received),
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
              const allSettings = await getDocs(userCol('settings'));
              if (!allSettings.empty) loadedSettingsData = allSettings.docs[0].data();
            } catch {
              // ignore if list permission is restricted on settings
            }
          }

          const consolidated = runAssetConsolidation(loadedAssets, loadedTxs, loadedDivs);

          if (!cancelled) {
            setAssets(consolidated.assets);
            setTransactions(consolidated.transactions);
            setBrokers(loadedBrokers);
            setDividends(consolidated.dividends);
            setEmergencyExpenses(loadedExp);
            setPlannedIncomes(loadedInc);
            setFundamentalsWatchlist(loadedFund);
            setSettings(
              loadedSettingsData
                ? {
                    ...DEFAULT_SETTINGS,
                    ...loadedSettingsData,
                    targets: {
                      ...DEFAULT_SETTINGS.targets,
                      ...(loadedSettingsData.targets || {}),
                    },
                  }
                : DEFAULT_SETTINGS
            );
            setSyncStats({
              source: 'firestore',
              assets: consolidated.assets.length,
              transactions: consolidated.transactions.length,
              brokers: loadedBrokers.length,
              dividends: consolidated.dividends.length,
              emergencyExpenses: loadedExp.length,
              plannedIncomes: loadedInc.length,
              fundamentals: loadedFund.length,
              lastLoadedAt: new Date().toISOString(),
            });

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
  }, [user, useFirestore, storageKey, reloadTick]);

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
        exchangeRate: effectiveExchangeRate,
        fixedIncomeRates,
        ceilingPrices: settings.targets.ceilingPrices,
      }),
    [assets, transactions, dividends, quotes, effectiveExchangeRate, fixedIncomeRates, settings.targets.ceilingPrices]
  );

  const activePositions = useMemo(() => positions.filter((p) => p.quantity > 0.000001), [positions]);

  // Firestore helper
  const fsSet = async (colName: string, id: string, data: any) => {
    if (useFirestore && db && user) {
      await setDoc(doc(db, 'users', user.uid, colName, id), data, { merge: true });
    }
  };
  const fsDel = async (colName: string, id: string) => {
    if (useFirestore && db && user) {
      await deleteDoc(doc(db, 'users', user.uid, colName, id));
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
    const withIds = txs.map((t) => ({ ...t, id: uid('tx') }));
    setTransactions((prev) => [...prev, ...withIds]);
    if (useFirestore) {
      await Promise.all(withIds.map((t) => fsSet('transactions', t.id, t)));
    }
  };

  const deleteTransaction = async (txId: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== txId));
    await fsDel('transactions', txId);
  };

  const resetTransactions = async () => {
    const oldIds = transactions.map((t) => t.id);
    setTransactions([]);
    if (useFirestore) {
      await Promise.all(oldIds.map((id) => fsDel('transactions', id)));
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
    const withIds = divs.map((d) => ({ ...d, id: uid('div') }));
    setDividends((prev) => [...prev, ...withIds]);
    if (useFirestore) {
      await Promise.all(withIds.map((d) => fsSet('dividends', d.id, d)));
    }
  };

  const deleteDividend = async (divId: string) => {
    setDividends((prev) => prev.filter((d) => d.id !== divId));
    await fsDel('dividends', divId);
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
        setDoc(doc(db, 'users', user.uid, 'settings', 'general'), merged, { merge: true }).catch(() => {});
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

  return (
    <PortfolioContext.Provider
      value={{
        loading,
        firestoreError,
        syncStats,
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
        deleteAsset,
        upsertTransaction,
        bulkAddTransactions,
        deleteTransaction,
        resetTransactions,
        upsertBroker,
        deleteBroker,
        upsertDividend,
        bulkAddDividends,
        deleteDividend,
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
