import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Landmark,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Plus,
  Trash2,
  Search,
  CheckSquare,
  Square,
  SlidersHorizontal,
  Save,
  Shield,
  CalendarRange,
  ArrowDownLeft,
  ArrowUpRight,
  Layers,
  ListChecks,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  Asset,
  PluggyExtraItem,
  PluggyInvestmentGroup,
  PluggyPreferences,
  PluggySyncMode,
  PluggyTxPeriodPreset,
  Transaction,
} from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, todayISO, uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';
import {
  getEligibleInvestmentsForTransactions,
  normalizePluggyPreferences,
  PLUGGY_GROUPS,
  PluggyNormalizedInvestment,
  PluggyNormalizedTransaction,
  ReconciledPluggyInvestment,
  reconcilePluggyInvestments,
  reconcilePluggyTransactions,
  resolvePluggyTxDateRange,
  setVisibleSelectionPreference,
  toggleEmergencyReservePreference,
  toggleGroupPreference,
  toggleInvestmentPreference,
} from '../utils/pluggySync';

interface PluggySyncModalProps {
  open: boolean;
  onClose: () => void;
}

interface PluggyStatusResponse {
  configuredViaEnv: boolean;
  envItems: Array<{ itemId: string; label?: string; source: 'env' | 'app' }>;
}

interface PluggyItemSummary {
  itemId: string;
  label?: string;
  source: 'env' | 'app';
  institutionName: string;
  connectorImageUrl?: string;
  status: string;
  lastUpdatedAt?: string;
  investmentCount: number;
  error?: string;
}

const TX_PERIOD_PRESETS: Array<{ id: PluggyTxPeriodPreset; label: string }> = [
  { id: '30d', label: '30 dias' },
  { id: '3m', label: '3 meses' },
  { id: '6m', label: '6 meses' },
  { id: '12m', label: '12 meses' },
  { id: 'custom', label: 'Personalizado' },
];

export function PluggySyncModal({ open, onClose }: PluggySyncModalProps) {
  const {
    assets,
    brokers,
    transactions,
    activePositions,
    settings,
    upsertBroker,
    bulkUpsertAssets,
    bulkAddTransactions,
    updateSettings,
  } = usePortfolio();
  const { refreshQuotes } = useQuotes();
  const { maskCurrency, notify } = useUI();

  const today = todayISO();
  const prefs = useMemo(
    () => normalizePluggyPreferences(settings.pluggyPreferences),
    [settings.pluggyPreferences]
  );
  const syncMode: PluggySyncMode = prefs.syncMode || 'positions';
  const txDateRange = useMemo(() => resolvePluggyTxDateRange(prefs, today), [prefs, today]);

  const [serverStatus, setServerStatus] = useState<PluggyStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);

  // Investments preview state
  const [itemsSummary, setItemsSummary] = useState<PluggyItemSummary[]>([]);
  const [rawInvestments, setRawInvestments] = useState<PluggyNormalizedInvestment[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  // Transactions preview state
  const [loadingTxs, setLoadingTxs] = useState(false);
  const [rawPluggyTxs, setRawPluggyTxs] = useState<PluggyNormalizedTransaction[]>([]);
  const [txPerInvCounts, setTxPerInvCounts] = useState<Record<string, number>>({});
  const [txWarnings, setTxWarnings] = useState<string[]>([]);
  const [txErrorMsg, setTxErrorMsg] = useState<string | null>(null);
  const [txFetchedRange, setTxFetchedRange] = useState<{ dateFrom: string; dateTo: string } | null>(null);
  const [txExcludedIds, setTxExcludedIds] = useState<Record<string, boolean>>({});
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | 'new' | 'dup'>('all');
  const [txSearchQuery, setTxSearchQuery] = useState('');
  const [showTxAssetFilter, setShowTxAssetFilter] = useState(false);

  // Add extra Item ID form (saved in Firestore via pluggyPreferences.extraItems)
  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemId, setNewItemId] = useState('');
  const [newItemLabel, setNewItemLabel] = useState('');

  // Positions preview UI filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'diff' | 'selected'>('all');

  const persistPrefs = useCallback(
    (next: PluggyPreferences) => {
      void updateSettings({ pluggyPreferences: next });
    },
    [updateSettings]
  );

  const runPreview = useCallback(
    async (extraItemsOverride?: PluggyExtraItem[]) => {
      setSyncing(true);
      setErrorMsg(null);
      setWarnings([]);
      try {
        const resp = await fetch('/api/pluggy/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            extraItems: extraItemsOverride ?? prefs.extraItems,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data?.ok) {
          setErrorMsg(data?.error || 'Não foi possível consultar os investimentos no Pluggy.');
          setItemsSummary(Array.isArray(data?.items) ? data.items : []);
          return;
        }
        setItemsSummary(Array.isArray(data.items) ? data.items : []);
        setRawInvestments(Array.isArray(data.investments) ? data.investments : []);
        setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        setFetchedAt(data.fetchedAt || new Date().toISOString());
      } catch {
        setErrorMsg('Erro de rede ao conectar no servidor InvestDash para consultar o Pluggy.');
      } finally {
        setSyncing(false);
      }
    },
    [prefs.extraItems]
  );

  // Load status and auto-fetch investments preview when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingStatus(true);
    setErrorMsg(null);

    fetch('/api/pluggy/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PluggyStatusResponse | null) => {
        if (!active) return;
        setServerStatus(data);
        setLoadingStatus(false);
        const totalItems = (data?.envItems?.length || 0) + prefs.extraItems.length;
        if (data?.configuredViaEnv && totalItems > 0 && rawInvestments.length === 0) {
          void runPreview(prefs.extraItems);
        }
      })
      .catch(() => {
        if (active) setLoadingStatus(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reconciled = useMemo(
    () =>
      reconcilePluggyInvestments({
        investments: rawInvestments,
        assets,
        activePositions,
        preferences: prefs,
      }),
    [rawInvestments, assets, activePositions, prefs]
  );

  const eligibleForTx = useMemo(
    () => getEligibleInvestmentsForTransactions(reconciled, prefs),
    [reconciled, prefs]
  );

  const fetchTransactionsForPeriod = useCallback(
    async (rangeOverride?: { dateFrom: string; dateTo: string }) => {
      const range = rangeOverride || txDateRange;
      if (eligibleForTx.length === 0) {
        notify('Selecione pelo menos uma classe ou ativo para buscar transações.', 'info');
        return;
      }
      setLoadingTxs(true);
      setTxErrorMsg(null);
      setTxWarnings([]);
      setTxExcludedIds({});
      try {
        const resp = await fetch('/api/pluggy/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateFrom: range.dateFrom,
            dateTo: range.dateTo,
            targets: eligibleForTx.map((r) => ({
              id: r.inv.id,
              ticker: r.inv.ticker,
              name: r.inv.name,
              institutionName: r.inv.institutionName,
              isFixedUnitPosition: r.inv.isFixedUnitPosition,
              unitPrice: r.inv.unitPrice,
            })),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data?.ok) {
          setTxErrorMsg(data?.error || 'Não foi possível carregar as transações do Pluggy.');
          return;
        }
        setRawPluggyTxs(Array.isArray(data.transactions) ? data.transactions : []);
        setTxPerInvCounts(data.perInvestmentCounts || {});
        setTxWarnings(Array.isArray(data.warnings) ? data.warnings : []);
        setTxFetchedRange({
          dateFrom: data.dateFrom || range.dateFrom,
          dateTo: data.dateTo || range.dateTo,
        });
      } catch {
        setTxErrorMsg('Erro de rede ao consultar transações no Pluggy.');
      } finally {
        setLoadingTxs(false);
      }
    },
    [eligibleForTx, notify, txDateRange]
  );

  // Counts per Pluggy group
  const groupCounts = useMemo(() => {
    const counts: Record<PluggyInvestmentGroup, number> = {
      acoes: 0,
      fiis: 0,
      etfs_bdrs: 0,
      tesouro: 0,
      renda_fixa: 0,
      fundos: 0,
      previdencia: 0,
      outros: 0,
    };
    for (const r of reconciled) {
      if (prefs.ignoreZeroBalance && r.status === 'zero') continue;
      counts[r.inv.group] = (counts[r.inv.group] || 0) + 1;
    }
    return counts;
  }, [reconciled, prefs.ignoreZeroBalance]);

  // Positions preview derived lists
  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return reconciled.filter((r) => {
      if (prefs.ignoreZeroBalance && r.status === 'zero') return false;
      if (statusFilter === 'new' && r.status !== 'new') return false;
      if (statusFilter === 'diff' && r.status !== 'diff') return false;
      if (statusFilter === 'selected' && !r.selected) return false;
      if (
        q &&
        !r.inv.ticker.toUpperCase().includes(q) &&
        !r.inv.name.toUpperCase().includes(q) &&
        !r.inv.institutionName.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [reconciled, prefs.ignoreZeroBalance, statusFilter, searchQuery]);

  const groupedByInstitution = useMemo(() => {
    const map = new Map<string, ReconciledPluggyInvestment[]>();
    for (const r of visibleItems) {
      const key = r.inv.institutionName || 'Pluggy';
      const arr = map.get(key) || [];
      arr.push(r);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [visibleItems]);

  const selectedItems = useMemo(() => reconciled.filter((r) => r.selected), [reconciled]);
  const summaryStats = useMemo(() => {
    let newCount = 0;
    let diffCount = 0;
    let syncedCount = 0;
    let selectedBalance = 0;
    for (const r of reconciled) {
      if (r.status === 'new') newCount += 1;
      else if (r.status === 'diff') diffCount += 1;
      else if (r.status === 'synced') syncedCount += 1;
      if (r.selected) selectedBalance += r.inv.balance;
    }
    return { newCount, diffCount, syncedCount, selectedBalance };
  }, [reconciled]);

  // Transactions preview derived lists
  const reconciledTxs = useMemo(
    () =>
      reconcilePluggyTransactions({
        pluggyTransactions: rawPluggyTxs,
        investments: rawInvestments,
        assets,
        existingTransactions: transactions,
      }),
    [rawPluggyTxs, rawInvestments, assets, transactions]
  );

  const visibleTxs = useMemo(() => {
    const q = txSearchQuery.trim().toUpperCase();
    return reconciledTxs.filter((r) => {
      if (txStatusFilter === 'new' && r.status !== 'new') return false;
      if (txStatusFilter === 'dup' && r.status === 'new') return false;
      if (
        q &&
        !r.tx.ticker.toUpperCase().includes(q) &&
        !r.tx.assetName.toUpperCase().includes(q) &&
        !r.tx.institutionName.toUpperCase().includes(q) &&
        !(r.tx.description || '').toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [reconciledTxs, txStatusFilter, txSearchQuery]);

  const selectedTxs = useMemo(
    () => reconciledTxs.filter((r) => r.selectable && !txExcludedIds[r.tx.id]),
    [reconciledTxs, txExcludedIds]
  );

  const txStats = useMemo(() => {
    let newCount = 0;
    let dupCount = 0;
    let selectedVolume = 0;
    for (const r of reconciledTxs) {
      if (r.status === 'new') newCount += 1;
      else dupCount += 1;
      if (r.selectable && !txExcludedIds[r.tx.id]) {
        selectedVolume += r.tx.amount || r.tx.quantity * r.tx.price;
      }
    }
    return { newCount, dupCount, selectedVolume };
  }, [reconciledTxs, txExcludedIds]);

  const emptyTxInvestments = useMemo(() => {
    if (!txFetchedRange) return [];
    return eligibleForTx.filter((r) => (txPerInvCounts[r.inv.id] ?? 0) === 0);
  }, [eligibleForTx, txPerInvCounts, txFetchedRange]);

  const handleAddExtraItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newItemId.trim();
    if (!cleanId) return;

    const alreadyInEnv = serverStatus?.envItems?.some((i) => i.itemId === cleanId);
    const alreadyInApp = prefs.extraItems.some((i) => i.itemId === cleanId);
    if (alreadyInEnv || alreadyInApp) {
      notify('Este Item ID já está cadastrado.', 'info');
      return;
    }

    const nextExtra: PluggyExtraItem[] = [
      ...prefs.extraItems,
      { itemId: cleanId, ...(newItemLabel.trim() ? { label: newItemLabel.trim() } : {}) },
    ];
    const nextPrefs: PluggyPreferences = { ...prefs, extraItems: nextExtra };
    persistPrefs(nextPrefs);
    setNewItemId('');
    setNewItemLabel('');
    setShowAddItem(false);
    notify('Item ID salvo no app. Buscando investimentos...', 'success');
    if (serverStatus?.configuredViaEnv) {
      await runPreview(nextExtra);
    }
  };

  const handleRemoveExtraItem = async (itemId: string) => {
    const nextExtra = prefs.extraItems.filter((i) => i.itemId !== itemId);
    persistPrefs({ ...prefs, extraItems: nextExtra });
    setItemsSummary((prev) => prev.filter((i) => i.itemId !== itemId));
    setRawInvestments((prev) => prev.filter((inv) => inv.itemId !== itemId));
    notify('Item ID removido das conexões extras.', 'info');
  };

  const buildAssetRecord = useCallback(
    (
      inv: PluggyNormalizedInvestment,
      matchedAsset: Asset | null,
      isEmergencyReserve: boolean
    ): Asset => {
      const effectiveCategory = isEmergencyReserve ? 'Reserva de Emergência' : inv.suggestedCategory;
      const isManualBalanceAsset =
        inv.isFixedUnitPosition ||
        inv.group === 'fundos' ||
        inv.group === 'previdencia' ||
        inv.group === 'outros';

      if (matchedAsset) {
        return {
          ...matchedAsset,
          externalId: matchedAsset.externalId || `pluggy:${inv.id}`,
          currentPrice:
            inv.isFixedUnitPosition && inv.balance > 0
              ? inv.balance
              : inv.unitPrice > 0
              ? inv.unitPrice
              : matchedAsset.currentPrice,
          ...(isEmergencyReserve
            ? { isEmergencyReserve: true, category: 'Reserva de Emergência' as const }
            : {}),
          ...(inv.indexer && !matchedAsset.indexer ? { indexer: inv.indexer } : {}),
          ...(inv.indexerRate !== undefined && matchedAsset.indexerRate === undefined
            ? { indexerRate: inv.indexerRate }
            : {}),
          ...(inv.issueDate && !matchedAsset.issueDate ? { issueDate: inv.issueDate } : {}),
          ...(inv.dueDate && !matchedAsset.maturityDate ? { maturityDate: inv.dueDate } : {}),
          ...(inv.issuer && !matchedAsset.institution ? { institution: inv.issuer } : {}),
          ...(inv.taxExempt !== undefined && matchedAsset.taxExempt === undefined
            ? { taxExempt: inv.taxExempt }
            : {}),
          ...(inv.isFixedUnitPosition ? { manualPriceOverride: true } : {}),
        };
      }

      return {
        id: uid('ast'),
        ticker: inv.ticker,
        name: inv.name,
        type: inv.suggestedType,
        category: effectiveCategory,
        sector:
          inv.group === 'acoes' || inv.group === 'fiis' || inv.group === 'etfs_bdrs'
            ? inferAssetSector(inv.ticker, effectiveCategory)
            : inv.suggestedType,
        isEmergencyReserve,
        currency: inv.currency,
        currentPrice: inv.isFixedUnitPosition ? inv.balance : inv.unitPrice,
        ...(inv.indexer ? { indexer: inv.indexer } : {}),
        ...(inv.indexerRate !== undefined ? { indexerRate: inv.indexerRate } : {}),
        ...(inv.issueDate ? { issueDate: inv.issueDate } : {}),
        ...(inv.dueDate ? { maturityDate: inv.dueDate } : {}),
        ...(inv.issuer ? { institution: inv.issuer } : {}),
        ...(inv.taxExempt !== undefined ? { taxExempt: inv.taxExempt } : {}),
        ...(isManualBalanceAsset ? { manualPriceOverride: true } : {}),
        externalId: `pluggy:${inv.id}`,
        createdAt: new Date().toISOString(),
      };
    },
    []
  );

  const handleImportSelectedPositions = async () => {
    if (selectedItems.length === 0) return;
    setImporting(true);
    try {
      const existingBrokerMap = new Map(brokers.map((b) => [b.name.trim().toLowerCase(), b]));
      const existingTxExternalIds = new Set(
        transactions.map((t) => t.externalId).filter(Boolean) as string[]
      );

      const assetsToUpsert: Asset[] = [];
      const txsToAdd: Array<Omit<Transaction, 'id'>> = [];
      const tickersToRefresh: string[] = [];

      let importedNew = 0;
      let adjustedDiff = 0;
      let updatedBalanceOnly = 0;

      for (const item of selectedItems) {
        const { inv, status, matchedAsset, isEmergencyReserve, deltaQty } = item;

        const brokerName = inv.institutionName || 'Pluggy';
        let broker = existingBrokerMap.get(brokerName.toLowerCase());
        if (!broker) {
          broker = await upsertBroker({ name: brokerName });
          existingBrokerMap.set(broker.name.toLowerCase(), broker);
        }

        const nextAsset = buildAssetRecord(inv, matchedAsset, isEmergencyReserve);
        assetsToUpsert.push(nextAsset);
        if (inv.group === 'acoes' || inv.group === 'fiis' || inv.group === 'etfs_bdrs') {
          tickersToRefresh.push(nextAsset.ticker);
        }

        if (status === 'new') {
          const extTxId = `pluggy:${inv.id}:init`;
          if (!existingTxExternalIds.has(extTxId)) {
            const qty = inv.isFixedUnitPosition ? 1 : inv.quantity;
            let unitCost = inv.unitPrice;
            if (inv.isFixedUnitPosition) {
              unitCost = inv.amountOriginal > 0 ? inv.amountOriginal : inv.balance;
            } else if (inv.amountOriginal > 0 && qty > 0) {
              const inferredAvg = inv.amountOriginal / qty;
              if (inv.unitPrice <= 0 || Math.abs(inferredAvg - inv.unitPrice) / inv.unitPrice < 0.85) {
                unitCost = inferredAvg;
              }
            }
            if (qty > 0 && unitCost > 0) {
              txsToAdd.push({
                date: inv.issueDate || todayISO(),
                asset_id: nextAsset.id,
                broker_id: broker.id,
                type: 'buy',
                quantity: Number(qty.toFixed(6)),
                price: Number(unitCost.toFixed(6)),
                costs: 0,
                externalId: extTxId,
              });
              existingTxExternalIds.add(extTxId);
              importedNew += 1;
            }
          }
        } else if (status === 'diff') {
          if (inv.isFixedUnitPosition) {
            updatedBalanceOnly += 1;
          } else if (Math.abs(deltaQty) > 0.0001) {
            const extTxId = `pluggy:${inv.id}:adj:${todayISO()}:${inv.quantity.toFixed(6)}`;
            if (!existingTxExternalIds.has(extTxId)) {
              txsToAdd.push({
                date: todayISO(),
                asset_id: nextAsset.id,
                broker_id: broker.id,
                type: deltaQty > 0 ? 'buy' : 'sell',
                quantity: Number(Math.abs(deltaQty).toFixed(6)),
                price: Number((inv.unitPrice > 0 ? inv.unitPrice : matchedAsset?.currentPrice || 0).toFixed(6)),
                costs: 0,
                externalId: extTxId,
              });
              existingTxExternalIds.add(extTxId);
              adjustedDiff += 1;
            }
          }
        }
      }

      if (assetsToUpsert.length > 0) await bulkUpsertAssets(assetsToUpsert);
      if (txsToAdd.length > 0) await bulkAddTransactions(txsToAdd);

      const syncedAt = new Date().toISOString();
      await updateSettings({
        lastTransactionsImport: syncedAt,
        pluggyPreferences: { ...prefs, lastSyncedAt: syncedAt },
      });

      if (tickersToRefresh.length > 0) {
        void refreshQuotes(Array.from(new Set(tickersToRefresh)), true);
      }

      const summaryParts: string[] = [];
      if (importedNew > 0) summaryParts.push(`${importedNew} novo(s) importado(s)`);
      if (adjustedDiff > 0) summaryParts.push(`${adjustedDiff} ajuste(s) de diferença aplicado(s)`);
      if (updatedBalanceOnly > 0) summaryParts.push(`${updatedBalanceOnly} saldo(s) de RF/Fundo atualizado(s)`);

      notify(
        summaryParts.length > 0
          ? `Pluggy sincronizado: ${summaryParts.join(' · ')}. Preferências salvas.`
          : 'Nenhum novo lançamento necessário.',
        'success'
      );
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Erro ao gravar investimentos do Pluggy.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleImportSelectedTransactions = async () => {
    if (selectedTxs.length === 0) return;
    setImporting(true);
    try {
      const existingBrokerMap = new Map(brokers.map((b) => [b.name.trim().toLowerCase(), b]));
      const existingTxExternalIds = new Set(
        transactions.map((t) => t.externalId).filter(Boolean) as string[]
      );
      const reserveSet = new Set(prefs.emergencyReserveIds);

      const assetByInvId = new Map<string, Asset>();
      const assetsToUpsertMap = new Map<string, Asset>();
      const txsToAdd: Array<Omit<Transaction, 'id'>> = [];
      const tickersToRefresh: string[] = [];

      for (const row of selectedTxs) {
        const { tx, investment, matchedAsset } = row;
        const extTxId = `pluggy_tx:${tx.id}`;
        if (existingTxExternalIds.has(extTxId)) continue;

        const brokerName = tx.institutionName || investment?.institutionName || 'Pluggy';
        let broker = existingBrokerMap.get(brokerName.toLowerCase());
        if (!broker) {
          broker = await upsertBroker({ name: brokerName });
          existingBrokerMap.set(broker.name.toLowerCase(), broker);
        }

        let targetAsset = assetByInvId.get(tx.investmentId);
        if (!targetAsset) {
          if (investment) {
            const isReserve =
              reserveSet.has(investment.id) ||
              Boolean(
                matchedAsset?.isEmergencyReserve ||
                  matchedAsset?.category === 'Reserva de Emergência'
              );
            targetAsset = buildAssetRecord(investment, matchedAsset, isReserve);
          } else if (matchedAsset) {
            targetAsset = matchedAsset;
          } else {
            targetAsset = {
              id: uid('ast'),
              ticker: tx.ticker,
              name: tx.assetName || tx.ticker,
              type: 'Ação',
              category: 'Ações',
              sector: inferAssetSector(tx.ticker, 'Ações'),
              isEmergencyReserve: false,
              currency: 'BRL',
              currentPrice: tx.price,
              externalId: `pluggy:${tx.investmentId}`,
              createdAt: new Date().toISOString(),
            };
          }
          assetByInvId.set(tx.investmentId, targetAsset);
          assetsToUpsertMap.set(targetAsset.id, targetAsset);

          if (
            investment &&
            (investment.group === 'acoes' ||
              investment.group === 'fiis' ||
              investment.group === 'etfs_bdrs')
          ) {
            tickersToRefresh.push(targetAsset.ticker);
          }
        }

        txsToAdd.push({
          date: tx.date,
          asset_id: targetAsset.id,
          broker_id: broker.id,
          type: tx.type,
          quantity: tx.quantity,
          price: tx.price,
          costs: tx.costs,
          externalId: extTxId,
        });
        existingTxExternalIds.add(extTxId);
      }

      const assetsToUpsert = Array.from(assetsToUpsertMap.values());
      if (assetsToUpsert.length > 0) await bulkUpsertAssets(assetsToUpsert);
      if (txsToAdd.length > 0) await bulkAddTransactions(txsToAdd);

      const syncedAt = new Date().toISOString();
      await updateSettings({
        lastTransactionsImport: syncedAt,
        pluggyPreferences: { ...prefs, lastSyncedAt: syncedAt },
      });

      if (tickersToRefresh.length > 0) {
        void refreshQuotes(Array.from(new Set(tickersToRefresh)), true);
      }

      notify(
        txsToAdd.length > 0
          ? `Pluggy: ${txsToAdd.length} transação(ões) importada(s) com sucesso (${formatDateBR(txDateRange.dateFrom)} a ${formatDateBR(txDateRange.dateTo)}).`
          : 'Nenhuma transação nova para importar.',
        'success'
      );
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Erro ao gravar transações do Pluggy.', 'error');
    } finally {
      setImporting(false);
    }
  };

  if (!open) return null;

  const envItemCount = serverStatus?.envItems?.length || 0;
  const totalConfiguredItems = envItemCount + prefs.extraItems.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">Pluggy · Open Finance</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <Save className="h-3 w-3" /> Preferências salvas automaticamente
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Importe posições consolidadas ou transações individuais (período configurável dentro dos últimos 12 meses)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Status + Connections bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {loadingStatus ? (
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Verificando configuração no Render...
                  </span>
                ) : serverStatus?.configuredViaEnv ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Credenciais Pluggy ativas ({totalConfiguredItems} conexão(ões))
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Configure PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS no Render
                  </span>
                )}
                {fetchedAt && (
                  <span className="text-[11px] text-slate-500">
                    Atualizado às {new Date(fetchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddItem((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-600" />
                  Adicionar Item ID
                </button>
                <button
                  type="button"
                  onClick={() => runPreview()}
                  disabled={syncing || !serverStatus?.configuredViaEnv || totalConfiguredItems === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  {syncing ? 'Consultando...' : 'Atualizar Ativos'}
                </button>
              </div>
            </div>

            {/* Connected Item Badges */}
            {(itemsSummary.length > 0 || (serverStatus?.envItems?.length || 0) > 0 || prefs.extraItems.length > 0) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {itemsSummary.length > 0
                  ? itemsSummary.map((it) => (
                      <div
                        key={it.itemId}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${
                          it.error
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <span className="font-semibold">{it.institutionName}</span>
                        <span className="text-[10px] text-slate-400">
                          ({it.source === 'env' ? 'Render' : 'App'} · {it.investmentCount})
                        </span>
                        {it.source === 'app' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveExtraItem(it.itemId)}
                            title="Remover Item ID extra"
                            className="ml-0.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))
                  : [
                      ...(serverStatus?.envItems || []),
                      ...prefs.extraItems.map((e) => ({ ...e, source: 'app' as const })),
                    ].map((it) => (
                      <div
                        key={it.itemId}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600"
                      >
                        <span className="font-mono-num font-semibold">
                          {it.label || `${it.itemId.slice(0, 8)}...`}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          ({it.source === 'env' ? 'Render' : 'App'})
                        </span>
                        {it.source === 'app' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveExtraItem(it.itemId)}
                            className="ml-0.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
              </div>
            )}

            {/* Collapsible Add Extra Item ID form */}
            {showAddItem && (
              <form
                onSubmit={handleAddExtraItem}
                className="mt-3 grid gap-2 rounded-lg border border-teal-200 bg-teal-50/50 p-3 sm:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  value={newItemId}
                  onChange={(e) => setNewItemId(e.target.value)}
                  placeholder="Item ID do Pluggy (UUID)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono-num sm:col-span-3"
                />
                <input
                  type="text"
                  value={newItemLabel}
                  onChange={(e) => setNewItemLabel(e.target.value)}
                  placeholder="Apelido (ex: BTG, XP)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:col-span-1"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <Plus className="h-3.5 w-3.5" /> Salvar
                </button>
              </form>
            )}
          </div>

          {/* Errors / Warnings */}
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>{errorMsg}</div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Mode Selector Tabs (saved in Firestore) */}
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => persistPrefs({ ...prefs, syncMode: 'positions' })}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                syncMode === 'positions'
                  ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/30'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div
                className={`mt-0.5 rounded-lg p-2 ${
                  syncMode === 'positions' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900">Posições Consolidadas</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Importa o saldo/quantidade atual de novos ativos ou aplica ajuste de diferença
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => persistPrefs({ ...prefs, syncMode: 'transactions' })}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                syncMode === 'transactions'
                  ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/30'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div
                className={`mt-0.5 rounded-lg p-2 ${
                  syncMode === 'transactions' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <ListChecks className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Transações Individuais (até 12 meses)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Importa compras, vendas, aplicações e resgates reais no período escolhido, com anti-duplicação
                </div>
              </div>
            </button>
          </div>

          {/* Persistent Class Preferences Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
                Quais tipos de investimento considerar (preferência salva)
              </div>
              <span className="text-[11px] text-slate-400">
                Suas marcações por classe e por ativo permanecem salvas
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PLUGGY_GROUPS.map((g) => {
                const enabled = prefs.enabledGroups.includes(g.id);
                const count = groupCounts[g.id] || 0;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => persistPrefs(toggleGroupPreference(prefs, g.id))}
                    title={g.description}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      enabled
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    {enabled ? (
                      <CheckSquare className="h-3.5 w-3.5 text-teal-600" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{g.label}</span>
                    {rawInvestments.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                          enabled ? 'bg-teal-100 text-teal-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={prefs.ignoreZeroBalance}
                  onChange={(e) =>
                    persistPrefs({ ...prefs, ignoreZeroBalance: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>Ignorar posições zeradas / resgatadas</span>
              </label>

              {syncMode === 'positions' && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={prefs.includeDifferences}
                    onChange={(e) =>
                      persistPrefs({ ...prefs, includeDifferences: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>
                    Marcar automaticamente <strong>ajustes de diferença</strong> em ativos já cadastrados
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* =================================================================
           * MODE A: POSIÇÕES CONSOLIDADAS
           * ================================================================= */}
          {syncMode === 'positions' && (
            <>
              {syncing && rawInvestments.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
                  <span>Consultando investimentos nas instituições conectadas ao Pluggy...</span>
                </div>
              ) : rawInvestments.length > 0 ? (
                <div className="space-y-3">
                  {/* Preview toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                      {[
                        {
                          id: 'all',
                          label: `Todos (${reconciled.filter((r) => !(prefs.ignoreZeroBalance && r.status === 'zero')).length})`,
                        },
                        { id: 'new', label: `Novos (${summaryStats.newCount})` },
                        { id: 'diff', label: `Diferenças (${summaryStats.diffCount})` },
                        { id: 'selected', label: `Selecionados (${selectedItems.length})` },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setStatusFilter(t.id as any)}
                          className={`rounded-md px-2.5 py-1 transition ${
                            statusFilter === t.id
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Filtrar ativo..."
                          className="w-40 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-teal-500 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const ids = visibleItems.filter((r) => r.selectable).map((r) => r.inv.id);
                          persistPrefs(setVisibleSelectionPreference(prefs, ids, true));
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                      >
                        Marcar visíveis
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const ids = visibleItems.filter((r) => r.selectable).map((r) => r.inv.id);
                          persistPrefs(setVisibleSelectionPreference(prefs, ids, false));
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Desmarcar visíveis
                      </button>
                    </div>
                  </div>

                  {/* Grouped rows by institution */}
                  {groupedByInstitution.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
                      Nenhum investimento corresponde aos filtros atuais.
                    </div>
                  ) : (
                    groupedByInstitution.map(([instName, rows]) => (
                      <div
                        key={instName}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                      >
                        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs">
                          <span className="font-bold text-slate-800">{instName}</span>
                          <span className="text-[11px] text-slate-500">{rows.length} ativo(s)</span>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {rows.map((row) => {
                            const {
                              inv,
                              status,
                              selected,
                              selectable,
                              isEmergencyReserve,
                              deltaQty,
                              existingQty,
                              existingValueBRL,
                            } = row;
                            const canMarkReserve = inv.group === 'renda_fixa' || inv.group === 'tesouro';
                            return (
                              <div
                                key={inv.id}
                                className={`flex flex-col gap-2 px-4 py-3 text-xs transition sm:flex-row sm:items-center sm:justify-between ${
                                  selected
                                    ? 'bg-teal-50/40'
                                    : !selectable
                                    ? 'bg-slate-50/50 opacity-75'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    disabled={!selectable}
                                    onChange={(e) =>
                                      persistPrefs(
                                        toggleInvestmentPreference(prefs, inv.id, e.target.checked)
                                      )
                                    }
                                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-teal-600 focus:ring-teal-500 disabled:opacity-40"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-mono-num font-bold text-slate-900">
                                        {inv.ticker}
                                      </span>
                                      <span
                                        className="truncate text-slate-600 max-w-[240px]"
                                        title={inv.name}
                                      >
                                        {inv.name}
                                      </span>
                                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                        {inv.suggestedType}
                                      </span>
                                      {status === 'new' && (
                                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                          Novo
                                        </span>
                                      )}
                                      {status === 'diff' && (
                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                          Diferença
                                        </span>
                                      )}
                                      {status === 'synced' && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                          <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Já sincronizado
                                        </span>
                                      )}
                                      {status === 'zero' && (
                                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                          Zerado
                                        </span>
                                      )}
                                    </div>

                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                                      {!inv.isFixedUnitPosition && (
                                        <span>
                                          Qtd:{' '}
                                          <strong className="font-mono-num text-slate-700">
                                            {formatQuantity(inv.quantity)}
                                          </strong>
                                        </span>
                                      )}
                                      {inv.rateLabel && (
                                        <span className="font-semibold text-teal-700">{inv.rateLabel}</span>
                                      )}
                                      {inv.dueDate && <span>Venc: {formatDateBR(inv.dueDate)}</span>}
                                      {inv.issuer && (
                                        <span className="truncate max-w-[180px]" title={inv.issuer}>
                                          {inv.issuer}
                                        </span>
                                      )}
                                      {inv.taxExempt && (
                                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                          Isento IR
                                        </span>
                                      )}
                                      {canMarkReserve && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            persistPrefs(toggleEmergencyReservePreference(prefs, inv.id))
                                          }
                                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                            isEmergencyReserve
                                              ? 'border-sky-400 bg-sky-50 text-sky-800'
                                              : 'border-slate-200 bg-white text-slate-500 hover:border-sky-300 hover:text-sky-700'
                                          }`}
                                          title="Marcar ou desmarcar este investimento como Reserva de Emergência (preferência salva)"
                                        >
                                          <Shield className="h-3 w-3" />
                                          {isEmergencyReserve
                                            ? 'Reserva de Emergência ✓'
                                            : 'Marcar como Reserva'}
                                        </button>
                                      )}
                                    </div>

                                    {status === 'diff' && (
                                      <div className="mt-1 text-[11px] font-medium text-amber-800">
                                        {inv.isFixedUnitPosition ? (
                                          <>
                                            InvestDash: {maskCurrency(existingValueBRL)} → Pluggy:{' '}
                                            {maskCurrency(inv.balance)} (atualiza saldo atual)
                                          </>
                                        ) : (
                                          <>
                                            InvestDash: {formatQuantity(existingQty)} → Pluggy:{' '}
                                            {formatQuantity(inv.quantity)} (ajuste{' '}
                                            {deltaQty > 0
                                              ? `+${formatQuantity(deltaQty)}`
                                              : formatQuantity(deltaQty)}
                                            )
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="pl-7 text-left sm:pl-0 sm:text-right">
                                  <div className="font-mono-num text-sm font-bold text-slate-900">
                                    {maskCurrency(inv.balance)}
                                  </div>
                                  {inv.amountOriginal > 0 && Math.abs(inv.amountOriginal - inv.balance) > 1 && (
                                    <div className="text-[10px] text-slate-400">
                                      Aplicado:{' '}
                                      <span className="font-mono-num">
                                        {maskCurrency(inv.amountOriginal)}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                !errorMsg &&
                !loadingStatus && (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-10 text-center text-xs text-slate-500">
                    Clique em <strong>Atualizar Ativos</strong> acima para carregar os investimentos conectados na sua conta Pluggy.
                  </div>
                )
              )}
            </>
          )}

          {/* =================================================================
           * MODE B: TRANSAÇÕES INDIVIDUAIS (PERÍODO DENTRO DOS 12 MESES)
           * ================================================================= */}
          {syncMode === 'transactions' && (
            <div className="space-y-4">
              {/* Period Picker (strictly clamped within 12 months) */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <CalendarRange className="h-4 w-4 text-teal-600" />
                      Período das Transações (janela de até 12 meses)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Intervalo selecionado:{' '}
                      <strong className="font-mono-num text-slate-800">
                        {formatDateBR(txDateRange.dateFrom)} até {formatDateBR(txDateRange.dateTo)}
                      </strong>{' '}
                      · Limite Open Finance: a partir de{' '}
                      <span className="font-mono-num">{formatDateBR(txDateRange.minDate)}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => fetchTransactionsForPeriod()}
                    disabled={loadingTxs || syncing || eligibleForTx.length === 0 || !serverStatus?.configuredViaEnv}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
                  >
                    {loadingTxs ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {loadingTxs
                      ? 'Buscando transações...'
                      : `Buscar Transações (${eligibleForTx.length} ativo(s))`}
                  </button>
                </div>

                {/* Preset Pills */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {TX_PERIOD_PRESETS.map((p) => {
                    const active = (prefs.txPeriodPreset || '3m') === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const nextPrefs: PluggyPreferences = {
                            ...prefs,
                            txPeriodPreset: p.id,
                            ...(p.id === 'custom'
                              ? {
                                  txCustomFrom: prefs.txCustomFrom || txDateRange.dateFrom,
                                  txCustomTo: prefs.txCustomTo || txDateRange.dateTo,
                                }
                              : {}),
                          };
                          persistPrefs(nextPrefs);
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'border-teal-600 bg-teal-600 text-white shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Date Inputs (clamped min = 12m ago, max = today) */}
                {(prefs.txPeriodPreset || '3m') === 'custom' && (
                  <div className="mt-3 grid gap-3 rounded-lg border border-teal-200/80 bg-white p-3 sm:grid-cols-2">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Data Inicial (máx. 12 meses atrás)
                      <input
                        type="date"
                        min={txDateRange.minDate}
                        max={txDateRange.dateTo}
                        value={txDateRange.dateFrom}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          persistPrefs({
                            ...prefs,
                            txPeriodPreset: 'custom',
                            txCustomFrom: val,
                            txCustomTo: txDateRange.dateTo < val ? val : txDateRange.dateTo,
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num text-slate-800 focus:border-teal-500 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Data Final (até hoje)
                      <input
                        type="date"
                        min={txDateRange.dateFrom}
                        max={txDateRange.maxDate}
                        value={txDateRange.dateTo}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          persistPrefs({
                            ...prefs,
                            txPeriodPreset: 'custom',
                            txCustomFrom: txDateRange.dateFrom > val ? val : txDateRange.dateFrom,
                            txCustomTo: val,
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num text-slate-800 focus:border-teal-500 focus:outline-none"
                      />
                    </label>
                  </div>
                )}

                {/* Collapsible per-asset filter for which investments to query transactions */}
                {rawInvestments.length > 0 && (
                  <div className="mt-3 border-t border-teal-200/70 pt-2.5">
                    <button
                      type="button"
                      onClick={() => setShowTxAssetFilter((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-800 hover:underline"
                    >
                      {showTxAssetFilter ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      Escolher individualmente quais ativos consultar ({eligibleForTx.length} de{' '}
                      {reconciled.filter((r) => !(prefs.ignoreZeroBalance && r.status === 'zero')).length} marcados)
                    </button>

                    {showTxAssetFilter && (
                      <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5">
                        {reconciled
                          .filter((r) => !(prefs.ignoreZeroBalance && r.status === 'zero'))
                          .map((r) => {
                            const isChecked = eligibleForTx.some((e) => e.inv.id === r.inv.id);
                            return (
                              <button
                                key={r.inv.id}
                                type="button"
                                onClick={() =>
                                  persistPrefs(toggleInvestmentPreference(prefs, r.inv.id, !isChecked))
                                }
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                                  isChecked
                                    ? 'border-teal-500 bg-teal-50 text-teal-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                {isChecked ? (
                                  <CheckSquare className="h-3 w-3 text-teal-600" />
                                ) : (
                                  <Square className="h-3 w-3 text-slate-400" />
                                )}
                                <span className="font-mono-num">{r.inv.ticker}</span>
                                <span className="text-[10px] font-normal text-slate-400">
                                  ({r.inv.institutionName})
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {txErrorMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{txErrorMsg}</span>
                </div>
              )}

              {txWarnings.length > 0 && (
                <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                  {txWarnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {loadingTxs ? (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
                  <span>
                    Lendo transações de {eligibleForTx.length} ativo(s) entre{' '}
                    {formatDateBR(txDateRange.dateFrom)} e {formatDateBR(txDateRange.dateTo)}...
                  </span>
                </div>
              ) : txFetchedRange ? (
                <div className="space-y-3">
                  {/* Info about assets with 0 transactions in this window */}
                  {emptyTxInvestments.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600">
                      <span>
                        <strong>{emptyTxInvestments.length} ativo(s)</strong> não tiveram movimentações de compra/venda retornadas pelo banco entre{' '}
                        {formatDateBR(txFetchedRange.dateFrom)} e {formatDateBR(txFetchedRange.dateTo)} (
                        {emptyTxInvestments
                          .slice(0, 5)
                          .map((e) => e.inv.ticker)
                          .join(', ')}
                        {emptyTxInvestments.length > 5 ? ` +${emptyTxInvestments.length - 5}` : ''}).
                      </span>
                      <button
                        type="button"
                        onClick={() => persistPrefs({ ...prefs, syncMode: 'positions' })}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        Ver Posições Consolidadas
                      </button>
                    </div>
                  )}

                  {reconciledTxs.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                      Nenhuma operação de compra ou venda encontrada no Pluggy entre{' '}
                      <strong>{formatDateBR(txFetchedRange.dateFrom)}</strong> e{' '}
                      <strong>{formatDateBR(txFetchedRange.dateTo)}</strong>.
                      <div className="mt-2">
                        Tente ampliar o período (até 12 meses) ou use a aba{' '}
                        <button
                          type="button"
                          onClick={() => persistPrefs({ ...prefs, syncMode: 'positions' })}
                          className="font-semibold text-teal-700 underline"
                        >
                          Posições Consolidadas
                        </button>
                        .
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Transactions toolbar */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                          {[
                            { id: 'all', label: `Todas (${reconciledTxs.length})` },
                            { id: 'new', label: `Novas (${txStats.newCount})` },
                            { id: 'dup', label: `Já existentes (${txStats.dupCount})` },
                          ].map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setTxStatusFilter(t.id as any)}
                              className={`rounded-md px-2.5 py-1 transition ${
                                txStatusFilter === t.id
                                  ? 'bg-white text-slate-900 shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={txSearchQuery}
                              onChange={(e) => setTxSearchQuery(e.target.value)}
                              placeholder="Filtrar transação..."
                              className="w-40 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-teal-500 focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setTxExcludedIds({})}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                          >
                            Marcar novas
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const allEx: Record<string, boolean> = {};
                              for (const r of reconciledTxs) allEx[r.tx.id] = true;
                              setTxExcludedIds(allEx);
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Desmarcar todas
                          </button>
                        </div>
                      </div>

                      {/* Transactions Table */}
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs tabular-nums">
                            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                              <tr>
                                <th className="w-10 px-3 py-2.5"></th>
                                <th className="px-3 py-2.5">Data</th>
                                <th className="px-3 py-2.5">Tipo</th>
                                <th className="px-3 py-2.5">Ativo / Instituição</th>
                                <th className="px-3 py-2.5 text-right">Qtd × Preço</th>
                                <th className="px-3 py-2.5 text-right">Total</th>
                                <th className="px-3 py-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {visibleTxs.map((row) => {
                                const { tx, status, selectable, reason } = row;
                                const checked = selectable && !txExcludedIds[tx.id];
                                return (
                                  <tr
                                    key={tx.id}
                                    className={
                                      checked
                                        ? 'bg-teal-50/35 hover:bg-teal-50/60'
                                        : !selectable
                                        ? 'bg-slate-50/60 opacity-70'
                                        : 'hover:bg-slate-50'
                                    }
                                  >
                                    <td className="px-3 py-2.5">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={!selectable}
                                        onChange={(e) =>
                                          setTxExcludedIds((prev) => ({
                                            ...prev,
                                            [tx.id]: !e.target.checked,
                                          }))
                                        }
                                        className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 disabled:opacity-40"
                                      />
                                    </td>
                                    <td className="px-3 py-2.5 font-mono-num text-slate-700">
                                      {formatDateBR(tx.date)}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      {tx.type === 'buy' ? (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                          <ArrowDownLeft className="h-3 w-3" /> Compra
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                                          <ArrowUpRight className="h-3 w-3" /> Venda
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <div className="font-mono-num font-bold text-slate-900">
                                        {tx.ticker}
                                      </div>
                                      <div className="text-[10px] text-slate-500 truncate max-w-[200px]">
                                        {tx.institutionName}
                                        {tx.description ? ` · ${tx.description}` : ''}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-600">
                                      {formatQuantity(tx.quantity)} × {maskCurrency(tx.price)}
                                      {tx.costs > 0 && (
                                        <div className="text-[10px] text-slate-400">
                                          Taxas: {maskCurrency(tx.costs)}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono-num font-bold text-slate-900">
                                      {maskCurrency(tx.amount || tx.quantity * tx.price)}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      {status === 'new' ? (
                                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                          Nova
                                        </span>
                                      ) : (
                                        <span
                                          className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                                          title={reason}
                                        >
                                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                          {status === 'duplicate_pluggy'
                                            ? 'Já importada'
                                            : 'Já existe'}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-10 text-center text-xs text-slate-500">
                  Escolha o período acima (dentro dos últimos 12 meses) e clique em{' '}
                  <strong>Buscar Transações</strong> para listar suas compras, vendas, aplicações e resgates.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          {syncMode === 'positions' ? (
            <>
              <div className="text-xs text-slate-600">
                <strong className="text-slate-900">{selectedItems.length}</strong> posição(ões) selecionada(s)
                {selectedItems.length > 0 && (
                  <>
                    {' '}· Total:{' '}
                    <strong className="font-mono-num text-emerald-700">
                      {maskCurrency(summaryStats.selectedBalance)}
                    </strong>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleImportSelectedPositions}
                  disabled={importing || selectedItems.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {importing
                    ? 'Importando...'
                    : `Importar ${selectedItems.length} posição(ões)`}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs text-slate-600">
                <strong className="text-slate-900">{selectedTxs.length}</strong> transação(ões) selecionada(s)
                {selectedTxs.length > 0 && (
                  <>
                    {' '}· Volume:{' '}
                    <strong className="font-mono-num text-emerald-700">
                      {maskCurrency(txStats.selectedVolume)}
                    </strong>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleImportSelectedTransactions}
                  disabled={importing || selectedTxs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {importing
                    ? 'Importando...'
                    : `Importar ${selectedTxs.length} transação(ões)`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
