import {
  Asset,
  AssetCategory,
  ConsolidatedPosition,
  FixedIncomeIndexer,
  PluggyInvestmentGroup,
  PluggyPreferences,
  PluggySyncMode,
  PluggyTxPeriodPreset,
  Transaction,
} from '../types';

export interface PluggyGroupMeta {
  id: PluggyInvestmentGroup;
  label: string;
  shortLabel: string;
  description: string;
}

export const PLUGGY_GROUPS: PluggyGroupMeta[] = [
  { id: 'acoes', label: 'Ações', shortLabel: 'Ações', description: 'Ações B3 / Stocks' },
  { id: 'fiis', label: 'FIIs', shortLabel: 'FIIs', description: 'Fundos Imobiliários, Fiagro, FI-Infra' },
  { id: 'etfs_bdrs', label: 'ETFs & BDRs', shortLabel: 'ETFs/BDRs', description: 'ETFs e BDRs negociados em bolsa' },
  { id: 'tesouro', label: 'Tesouro Direto', shortLabel: 'Tesouro', description: 'Títulos públicos federais' },
  { id: 'renda_fixa', label: 'Renda Fixa', shortLabel: 'Renda Fixa', description: 'CDB, LCI, LCA, CRI, CRA, Debêntures, Caixinhas' },
  { id: 'fundos', label: 'Fundos', shortLabel: 'Fundos', description: 'Fundos de Investimento (RF, Multimercado, Ações)' },
  { id: 'previdencia', label: 'Previdência', shortLabel: 'Previdência', description: 'Planos PGBL / VGBL' },
  { id: 'outros', label: 'COE & Outros', shortLabel: 'Outros', description: 'COE e demais produtos' },
];

export const DEFAULT_PLUGGY_PREFERENCES: PluggyPreferences = {
  enabledGroups: ['acoes', 'fiis', 'etfs_bdrs', 'tesouro', 'renda_fixa'],
  excludedInvestmentIds: [],
  includedInvestmentIds: [],
  emergencyReserveIds: [],
  ignoreZeroBalance: true,
  includeDifferences: false,
  extraItems: [],
  syncMode: 'positions',
  txPeriodPreset: '3m',
};

export interface PluggyNormalizedInvestment {
  id: string;
  itemId: string;
  institutionName: string;
  status: string;
  pluggyType: string;
  pluggySubtype: string;
  group: PluggyInvestmentGroup;
  ticker: string;
  name: string;
  currency: 'BRL' | 'USD';
  quantity: number;
  unitPrice: number;
  balance: number;
  amountOriginal: number;
  amountGross: number;
  taxes: number;
  issueDate?: string;
  dueDate?: string;
  issuer?: string;
  indexer?: FixedIncomeIndexer;
  indexerRate?: number;
  rateLabel?: string;
  taxExempt?: boolean;
  isFixedUnitPosition: boolean;
  suggestedCategory: AssetCategory;
  suggestedType: string;
  likelyEmergencyReserve: boolean;
  code?: string;
  isin?: string;
}

export type PluggyReconcileStatus = 'new' | 'synced' | 'diff' | 'zero';

export interface ReconciledPluggyInvestment {
  inv: PluggyNormalizedInvestment;
  status: PluggyReconcileStatus;
  matchedAsset: Asset | null;
  existingQty: number;
  existingValueBRL: number;
  deltaQty: number;
  deltaValueBRL: number;
  effectiveCategory: AssetCategory;
  isEmergencyReserve: boolean;
  selected: boolean;
  selectable: boolean;
  disabledReason?: string;
}

export function normalizePluggyPreferences(
  raw?: Partial<PluggyPreferences> | null
): PluggyPreferences {
  const validGroupIds = new Set<PluggyInvestmentGroup>(PLUGGY_GROUPS.map((g) => g.id));
  const enabledGroups = Array.isArray(raw?.enabledGroups)
    ? raw.enabledGroups.filter((g): g is PluggyInvestmentGroup => validGroupIds.has(g))
    : DEFAULT_PLUGGY_PREFERENCES.enabledGroups;

  const validModes = new Set<PluggySyncMode>(['positions', 'transactions']);
  const syncMode: PluggySyncMode =
    raw?.syncMode && validModes.has(raw.syncMode) ? raw.syncMode : 'positions';

  const validPresets = new Set<PluggyTxPeriodPreset>(['30d', '3m', '6m', '12m', 'custom']);
  const txPeriodPreset: PluggyTxPeriodPreset =
    raw?.txPeriodPreset && validPresets.has(raw.txPeriodPreset) ? raw.txPeriodPreset : '3m';

  return {
    enabledGroups,
    excludedInvestmentIds: Array.isArray(raw?.excludedInvestmentIds)
      ? Array.from(new Set(raw.excludedInvestmentIds.map(String)))
      : [],
    includedInvestmentIds: Array.isArray(raw?.includedInvestmentIds)
      ? Array.from(new Set(raw.includedInvestmentIds.map(String)))
      : [],
    emergencyReserveIds: Array.isArray(raw?.emergencyReserveIds)
      ? Array.from(new Set(raw.emergencyReserveIds.map(String)))
      : [],
    ignoreZeroBalance:
      typeof raw?.ignoreZeroBalance === 'boolean'
        ? raw.ignoreZeroBalance
        : DEFAULT_PLUGGY_PREFERENCES.ignoreZeroBalance,
    includeDifferences:
      typeof raw?.includeDifferences === 'boolean'
        ? raw.includeDifferences
        : DEFAULT_PLUGGY_PREFERENCES.includeDifferences,
    extraItems: Array.isArray(raw?.extraItems)
      ? raw.extraItems
          .filter((i) => i && typeof i.itemId === 'string' && i.itemId.trim())
          .map((i) => ({
            itemId: i.itemId.trim(),
            ...(i.label?.trim() ? { label: i.label.trim() } : {}),
          }))
      : [],
    syncMode,
    txPeriodPreset,
    ...(raw?.txCustomFrom && /^\d{4}-\d{2}-\d{2}$/.test(raw.txCustomFrom)
      ? { txCustomFrom: raw.txCustomFrom }
      : {}),
    ...(raw?.txCustomTo && /^\d{4}-\d{2}-\d{2}$/.test(raw.txCustomTo)
      ? { txCustomTo: raw.txCustomTo }
      : {}),
    ...(raw?.lastSyncedAt ? { lastSyncedAt: raw.lastSyncedAt } : {}),
  };
}

function normStr(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normTicker(t: string): string {
  const clean = normStr(t).replace(/\.SA$/, '');
  return /^[A-Z]{4}\d{1,2}F$/.test(clean) ? clean.slice(0, -1) : clean;
}

export function findMatchingLocalAsset(
  inv: PluggyNormalizedInvestment,
  assets: Asset[]
): Asset | null {
  const extKey = `pluggy:${inv.id}`;
  const byExt = assets.find((a) => a.externalId === extKey);
  if (byExt) return byExt;

  const invTk = normTicker(inv.ticker);
  if (inv.group === 'acoes' || inv.group === 'fiis' || inv.group === 'etfs_bdrs' || inv.group === 'tesouro') {
    const byTk = assets.find((a) => normTicker(a.ticker) === invTk);
    if (byTk) return byTk;
  }

  // Fallback fuzzy match for Renda Fixa / Fundos / Previdência by normalized name + maturityDate
  const invName = normStr(inv.name);
  if (invName.length >= 6) {
    const byName = assets.find((a) => {
      const aName = normStr(a.name);
      if (aName !== invName) return false;
      if (inv.dueDate && a.maturityDate && inv.dueDate !== a.maturityDate) return false;
      return true;
    });
    if (byName) return byName;
  }

  return null;
}

export function reconcilePluggyInvestments(params: {
  investments: PluggyNormalizedInvestment[];
  assets: Asset[];
  activePositions: ConsolidatedPosition[];
  preferences: PluggyPreferences;
}): ReconciledPluggyInvestment[] {
  const { investments, assets, activePositions, preferences } = params;

  const posByAssetId = new Map(activePositions.map((p) => [p.asset.id, p]));
  const enabledGroupSet = new Set(preferences.enabledGroups);
  const excludedSet = new Set(preferences.excludedInvestmentIds);
  const includedSet = new Set(preferences.includedInvestmentIds);
  const reserveSet = new Set(preferences.emergencyReserveIds);

  return investments.map((inv) => {
    const isZero =
      inv.status === 'TOTAL_WITHDRAWAL' ||
      (inv.balance <= 0.01 && inv.quantity <= 0);

    const matchedAsset = findMatchingLocalAsset(inv, assets);
    const activePos = matchedAsset ? posByAssetId.get(matchedAsset.id) : undefined;
    const existingQty = activePos?.quantity || 0;
    const existingValueBRL = activePos?.currentValueBRL || 0;

    let status: PluggyReconcileStatus = 'new';
    let deltaQty = inv.quantity;
    let deltaValueBRL = inv.balance;

    if (isZero) {
      status = 'zero';
      deltaQty = 0;
      deltaValueBRL = 0;
    } else if (existingQty > 0) {
      if (inv.isFixedUnitPosition) {
        deltaValueBRL = inv.balance - existingValueBRL;
        deltaQty = 0;
        const tol = Math.max(1.5, inv.balance * 0.015);
        status = Math.abs(deltaValueBRL) <= tol ? 'synced' : 'diff';
      } else {
        deltaQty = inv.quantity - existingQty;
        deltaValueBRL = inv.balance - existingValueBRL;
        const qtyTol = Math.max(0.0001, inv.quantity * 0.0005);
        status = Math.abs(deltaQty) <= qtyTol ? 'synced' : 'diff';
      }
    }

    const isEmergencyReserve =
      reserveSet.has(inv.id) ||
      Boolean(matchedAsset?.isEmergencyReserve || matchedAsset?.category === 'Reserva de Emergência');

    const effectiveCategory: AssetCategory = isEmergencyReserve
      ? 'Reserva de Emergência'
      : inv.suggestedCategory;

    let selectable = true;
    let disabledReason: string | undefined;

    if (status === 'zero') {
      selectable = false;
      disabledReason = 'Posição encerrada / saldo zerado';
    } else if (status === 'synced') {
      selectable = false;
      disabledReason = 'Já sincronizado na carteira';
    }

    let selected = false;
    if (selectable) {
      if (excludedSet.has(inv.id)) {
        selected = false;
      } else if (includedSet.has(inv.id)) {
        selected = true;
      } else if (!enabledGroupSet.has(inv.group)) {
        selected = false;
      } else if (status === 'diff' && !preferences.includeDifferences) {
        selected = false;
      } else {
        selected = true;
      }
    }

    return {
      inv,
      status,
      matchedAsset,
      existingQty,
      existingValueBRL,
      deltaQty,
      deltaValueBRL,
      effectiveCategory,
      isEmergencyReserve,
      selected,
      selectable,
      ...(disabledReason ? { disabledReason } : {}),
    };
  });
}

export function toggleGroupPreference(
  prefs: PluggyPreferences,
  group: PluggyInvestmentGroup
): PluggyPreferences {
  const exists = prefs.enabledGroups.includes(group);
  const enabledGroups = exists
    ? prefs.enabledGroups.filter((g) => g !== group)
    : [...prefs.enabledGroups, group];
  return { ...prefs, enabledGroups };
}

export function toggleInvestmentPreference(
  prefs: PluggyPreferences,
  invId: string,
  nextSelected: boolean
): PluggyPreferences {
  const excluded = new Set(prefs.excludedInvestmentIds);
  const included = new Set(prefs.includedInvestmentIds);

  if (nextSelected) {
    excluded.delete(invId);
    included.add(invId);
  } else {
    included.delete(invId);
    excluded.add(invId);
  }

  return {
    ...prefs,
    excludedInvestmentIds: Array.from(excluded),
    includedInvestmentIds: Array.from(included),
  };
}

export function toggleEmergencyReservePreference(
  prefs: PluggyPreferences,
  invId: string
): PluggyPreferences {
  const set = new Set(prefs.emergencyReserveIds);
  if (set.has(invId)) set.delete(invId);
  else set.add(invId);
  return {
    ...prefs,
    emergencyReserveIds: Array.from(set),
  };
}

export function setVisibleSelectionPreference(
  prefs: PluggyPreferences,
  visibleSelectableIds: string[],
  selectAll: boolean
): PluggyPreferences {
  const excluded = new Set(prefs.excludedInvestmentIds);
  const included = new Set(prefs.includedInvestmentIds);

  for (const id of visibleSelectableIds) {
    if (selectAll) {
      excluded.delete(id);
      included.add(id);
    } else {
      included.delete(id);
      excluded.add(id);
    }
  }

  return {
    ...prefs,
    excludedInvestmentIds: Array.from(excluded),
    includedInvestmentIds: Array.from(included),
  };
}

/* ============================================================================
 * TRANSAÇÕES INDIVIDUAIS (PERÍODO DENTRO DOS 12 MESES + ANTI-DUPLICAÇÃO)
 * ============================================================================ */

export interface PluggyNormalizedTransaction {
  id: string;
  investmentId: string;
  ticker: string;
  assetName: string;
  institutionName: string;
  date: string;
  tradeDate?: string;
  type: 'buy' | 'sell';
  rawType: string;
  movementType: string;
  quantity: number;
  price: number;
  amount: number;
  costs: number;
  description?: string;
  brokerageNumber?: string;
}

export type PluggyTxReconcileStatus = 'new' | 'duplicate_pluggy' | 'duplicate_local';

export interface ReconciledPluggyTransaction {
  tx: PluggyNormalizedTransaction;
  investment: PluggyNormalizedInvestment | null;
  matchedAsset: Asset | null;
  status: PluggyTxReconcileStatus;
  selectable: boolean;
  reason?: string;
}

function shiftDaysIso(isoDate: string, daysDelta: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysDelta));
  return dt.toISOString().slice(0, 10);
}

function shiftMonthsIso(isoDate: string, monthsDelta: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + monthsDelta, d));
  return dt.toISOString().slice(0, 10);
}

function absDaysDiffIso(aIso: string, bIso: string): number {
  const a = new Date(aIso.slice(0, 10) + 'T00:00:00Z').getTime();
  const b = new Date(bIso.slice(0, 10) + 'T00:00:00Z').getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999999;
  return Math.abs(Math.round((a - b) / 86_400_000));
}

export function resolvePluggyTxDateRange(
  prefs: PluggyPreferences,
  todayIso: string
): { dateFrom: string; dateTo: string; minDate: string; maxDate: string } {
  const maxDate = todayIso.slice(0, 10);
  const minDate = shiftMonthsIso(maxDate, -12);
  const preset = prefs.txPeriodPreset || '3m';

  let dateFrom = shiftMonthsIso(maxDate, -3);
  let dateTo = maxDate;

  if (preset === '30d') {
    dateFrom = shiftDaysIso(maxDate, -30);
  } else if (preset === '3m') {
    dateFrom = shiftMonthsIso(maxDate, -3);
  } else if (preset === '6m') {
    dateFrom = shiftMonthsIso(maxDate, -6);
  } else if (preset === '12m') {
    dateFrom = minDate;
  } else if (preset === 'custom') {
    dateFrom = prefs.txCustomFrom || shiftMonthsIso(maxDate, -3);
    dateTo = prefs.txCustomTo || maxDate;
  }

  // Strictly clamp inside [today - 12 months, today]
  if (dateTo > maxDate) dateTo = maxDate;
  if (dateTo < minDate) dateTo = minDate;
  if (dateFrom < minDate) dateFrom = minDate;
  if (dateFrom > dateTo) dateFrom = dateTo;

  return { dateFrom, dateTo, minDate, maxDate };
}

/**
 * Returns investments eligible for fetching individual transactions,
 * respecting the user's saved class & per-investment preferences (including already-synced holdings).
 */
export function getEligibleInvestmentsForTransactions(
  reconciled: ReconciledPluggyInvestment[],
  prefs: PluggyPreferences
): ReconciledPluggyInvestment[] {
  const enabledGroupSet = new Set(prefs.enabledGroups);
  const excludedSet = new Set(prefs.excludedInvestmentIds);
  const includedSet = new Set(prefs.includedInvestmentIds);

  return reconciled.filter((r) => {
    if (prefs.ignoreZeroBalance && r.status === 'zero') return false;
    if (excludedSet.has(r.inv.id)) return false;
    if (includedSet.has(r.inv.id)) return true;
    return enabledGroupSet.has(r.inv.group);
  });
}

export function reconcilePluggyTransactions(params: {
  pluggyTransactions: PluggyNormalizedTransaction[];
  investments: PluggyNormalizedInvestment[];
  assets: Asset[];
  existingTransactions: Transaction[];
}): ReconciledPluggyTransaction[] {
  const { pluggyTransactions, investments, assets, existingTransactions } = params;

  const invMap = new Map(investments.map((i) => [i.id, i]));
  const existingExternalIds = new Set(
    existingTransactions.map((t) => t.externalId).filter(Boolean) as string[]
  );

  const txByAssetId = new Map<string, Transaction[]>();
  for (const t of existingTransactions) {
    const arr = txByAssetId.get(t.asset_id) || [];
    arr.push(t);
    txByAssetId.set(t.asset_id, arr);
  }

  const matchedAssetCache = new Map<string, Asset | null>();
  const getMatchedAsset = (invId: string): Asset | null => {
    if (matchedAssetCache.has(invId)) return matchedAssetCache.get(invId) ?? null;
    const inv = invMap.get(invId) || null;
    const matched = inv ? findMatchingLocalAsset(inv, assets) : null;
    matchedAssetCache.set(invId, matched);
    return matched;
  };

  return pluggyTransactions.map((tx) => {
    const investment = invMap.get(tx.investmentId) || null;
    const matchedAsset = getMatchedAsset(tx.investmentId);
    const extId = `pluggy_tx:${tx.id}`;

    if (existingExternalIds.has(extId)) {
      return {
        tx,
        investment,
        matchedAsset,
        status: 'duplicate_pluggy',
        selectable: false,
        reason: 'Já importada do Pluggy',
      };
    }

    if (matchedAsset) {
      const localList = txByAssetId.get(matchedAsset.id) || [];
      const txTotal = tx.quantity * tx.price;
      const dupLocal = localList.find((lt) => {
        if (lt.type !== tx.type) return false;
        const dayDiff = Math.min(
          absDaysDiffIso(lt.date, tx.date),
          tx.tradeDate ? absDaysDiffIso(lt.date, tx.tradeDate) : 999
        );
        if (dayDiff > 2) return false;

        const qtyTol = Math.max(0.0001, Math.max(lt.quantity, tx.quantity) * 0.002);
        const sameQty = Math.abs(lt.quantity - tx.quantity) <= qtyTol;
        const ltTotal = lt.quantity * lt.price;
        const totalTol = Math.max(1.0, Math.max(ltTotal, txTotal) * 0.03);
        const sameTotal = Math.abs(ltTotal - txTotal) <= totalTol;

        return sameQty && sameTotal;
      });

      if (dupLocal) {
        return {
          tx,
          investment,
          matchedAsset,
          status: 'duplicate_local',
          selectable: false,
          reason: 'Já existe na carteira (planilha/manual)',
        };
      }
    }

    return {
      tx,
      investment,
      matchedAsset,
      status: 'new',
      selectable: true,
    };
  });
}

