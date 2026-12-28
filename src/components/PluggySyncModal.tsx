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
} from 'lucide-react';
import { Asset, PluggyExtraItem, PluggyInvestmentGroup, PluggyPreferences, Transaction } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, todayISO, uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';
import {
  normalizePluggyPreferences,
  PLUGGY_GROUPS,
  PluggyNormalizedInvestment,
  ReconciledPluggyInvestment,
  reconcilePluggyInvestments,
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

  const prefs = useMemo(
    () => normalizePluggyPreferences(settings.pluggyPreferences),
    [settings.pluggyPreferences]
  );

  const [serverStatus, setServerStatus] = useState<PluggyStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);

  const [itemsSummary, setItemsSummary] = useState<PluggyItemSummary[]>([]);
  const [rawInvestments, setRawInvestments] = useState<PluggyNormalizedInvestment[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);

  // Add extra Item ID form (saved in Firestore via pluggyPreferences.extraItems)
  const [showAddItem, setShowAddItem] = useState(false);
  const [newItemId, setNewItemId] = useState('');
  const [newItemLabel, setNewItemLabel] = useState('');

  // Preview UI filters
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

  // Load status and auto-fetch preview when modal opens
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

  // Counts per Pluggy group (excluding zero-balance when ignoreZeroBalance is active)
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

  const handleImportSelected = async () => {
    if (selectedItems.length === 0) return;
    setImporting(true);
    try {
      const existingBrokerMap = new Map(
        brokers.map((b) => [b.name.trim().toLowerCase(), b])
      );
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
        const { inv, status, matchedAsset, effectiveCategory, isEmergencyReserve, deltaQty } = item;

        // 1. Ensure broker exists (case-insensitive)
        const brokerName = inv.institutionName || 'Pluggy';
        let broker = existingBrokerMap.get(brokerName.toLowerCase());
        if (!broker) {
          broker = await upsertBroker({ name: brokerName });
          existingBrokerMap.set(broker.name.toLowerCase(), broker);
        }

        // 2. Build/update Asset record
        const isManualBalanceAsset =
          inv.isFixedUnitPosition || inv.group === 'fundos' || inv.group === 'previdencia' || inv.group === 'outros';
        const assetId = matchedAsset ? matchedAsset.id : uid('ast');

        const nextAsset: Asset = matchedAsset
          ? {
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
            }
          : {
              id: assetId,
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

        assetsToUpsert.push(nextAsset);
        if (inv.group === 'acoes' || inv.group === 'fiis' || inv.group === 'etfs_bdrs') {
          tickersToRefresh.push(nextAsset.ticker);
        }

        // 3. Build Transactions (Option A: New or Delta Adjustment, anti-duplicate via externalId)
        if (status === 'new') {
          const extTxId = `pluggy:${inv.id}:init`;
          if (!existingTxExternalIds.has(extTxId)) {
            const qty = inv.isFixedUnitPosition ? 1 : inv.quantity;
            let unitCost = inv.unitPrice;
            if (inv.isFixedUnitPosition) {
              unitCost = inv.amountOriginal > 0 ? inv.amountOriginal : inv.balance;
            } else if (inv.amountOriginal > 0 && qty > 0) {
              const inferredAvg = inv.amountOriginal / qty;
              // Guard against inconsistent Open Finance amountOriginal vs current price
              if (inv.unitPrice <= 0 || Math.abs(inferredAvg - inv.unitPrice) / inv.unitPrice < 0.85) {
                unitCost = inferredAvg;
              }
            }
            if (qty > 0 && unitCost > 0) {
              txsToAdd.push({
                date: inv.issueDate || todayISO(),
                asset_id: assetId,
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
            // Fixed-income / Fund balance updated in place via currentPrice + manualPriceOverride
            updatedBalanceOnly += 1;
          } else if (Math.abs(deltaQty) > 0.0001) {
            const extTxId = `pluggy:${inv.id}:adj:${todayISO()}:${inv.quantity.toFixed(6)}`;
            if (!existingTxExternalIds.has(extTxId)) {
              txsToAdd.push({
                date: todayISO(),
                asset_id: assetId,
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

      if (assetsToUpsert.length > 0) {
        await bulkUpsertAssets(assetsToUpsert);
      }
      if (txsToAdd.length > 0) {
        await bulkAddTransactions(txsToAdd);
      }

      const syncedAt = new Date().toISOString();
      await updateSettings({
        lastTransactionsImport: syncedAt,
        pluggyPreferences: {
          ...prefs,
          lastSyncedAt: syncedAt,
        },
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
          ? `Pluggy sincronizado: ${summaryParts.join(' · ')}. Suas preferências de seleção foram salvas.`
          : 'Nenhum novo lançamento necessário (posições já estavam sincronizadas).',
        'success'
      );
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Erro ao gravar investimentos do Pluggy.', 'error');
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
                  <Save className="h-3 w-3" /> Seleção salva automaticamente
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Importação somente leitura via Pluggy Passport · Escolha quais classes e ativos importar (sua última seleção fica sempre salva)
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
                    Credenciais Pluggy ativas no Render ({totalConfiguredItems} conexão(ões))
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
                  {syncing ? 'Consultando Pluggy...' : 'Buscar Investimentos'}
                </button>
              </div>
            </div>

            {/* Connected Item Badges (Render + App extras) */}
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

          {/* Persistent Selection Preferences Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
                Quais tipos de investimento importar (preferência salva)
              </div>
              <span className="text-[11px] text-slate-400">
                Suas marcações por classe e por ativo ficam salvas para as próximas importações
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
            </div>
          </div>

          {/* Preview List */}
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
                    { id: 'all', label: `Todos (${reconciled.filter((r) => !(prefs.ignoreZeroBalance && r.status === 'zero')).length})` },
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
                        const { inv, status, selected, selectable, isEmergencyReserve, deltaQty, existingQty, existingValueBRL } = row;
                        const canMarkReserve = inv.group === 'renda_fixa' || inv.group === 'tesouro';
                        return (
                          <div
                            key={inv.id}
                            className={`flex flex-col gap-2 px-4 py-3 text-xs transition sm:flex-row sm:items-center sm:justify-between ${
                              selected ? 'bg-teal-50/40' : !selectable ? 'bg-slate-50/50 opacity-75' : 'hover:bg-slate-50'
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
                                  <span className="truncate text-slate-600 max-w-[240px]" title={inv.name}>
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
                                      {isEmergencyReserve ? 'Reserva de Emergência ✓' : 'Marcar como Reserva'}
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
                                        {deltaQty > 0 ? `+${formatQuantity(deltaQty)}` : formatQuantity(deltaQty)})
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
                                  Aplicado: <span className="font-mono-num">{maskCurrency(inv.amountOriginal)}</span>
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
                Clique em <strong>Buscar Investimentos</strong> acima para carregar os ativos conectados na sua conta Pluggy.
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-xs text-slate-600">
            <strong className="text-slate-900">{selectedItems.length}</strong> investimento(s) selecionado(s)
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
              onClick={handleImportSelected}
              disabled={importing || selectedItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {importing
                ? 'Importando...'
                : `Importar ${selectedItems.length} selecionado(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
