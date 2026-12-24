import { Asset, AssetCategory, ConsolidatedPosition, Dividend, DividendType } from '../types';

export type ReceivedPeriodFilter = 'all' | '12m' | '6m' | 'month' | `year:${string}`;

export type ReceivedSortBy = 'total_desc' | 'yoc_desc' | 'recent' | 'count_desc' | 'ticker_asc';

export interface ReceivedByAssetItem {
  assetId: string;
  ticker: string;
  name: string;
  category: AssetCategory | 'Outros';
  inPortfolio: boolean;
  totalReceived: number;
  sharePct: number;
  paymentCount: number;
  byType: Record<DividendType, number>;
  lastPaymentDate: string;
  lastPaymentValue: number;
  avgPaymentValue: number;
  totalCostBRL: number | null;
  yieldOnCostPct: number | null;
  payments: Dividend[];
}

export interface ReceivedByAssetSummary {
  items: ReceivedByAssetItem[];
  totalReceivedPeriod: number;
  totalPaymentsPeriod: number;
  availableYears: string[];
  availableCategories: string[];
}

function shiftMonthsISO(todayIso: string, monthsBack: number): string {
  const [yStr, mStr, dStr] = todayIso.slice(0, 10).split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - monthsBack, d));
  return dt.toISOString().slice(0, 10);
}

export function matchesReceivedPeriod(
  dateIso: string,
  period: ReceivedPeriodFilter,
  todayIso: string
): boolean {
  const clean = dateIso.slice(0, 10);
  if (clean > todayIso) return false;
  if (period === 'all') return true;
  if (period === 'month') {
    return clean.slice(0, 7) === todayIso.slice(0, 7);
  }
  if (period === '6m') {
    return clean >= shiftMonthsISO(todayIso, 6);
  }
  if (period === '12m') {
    return clean >= shiftMonthsISO(todayIso, 12);
  }
  if (period.startsWith('year:')) {
    const yr = period.slice(5);
    return clean.slice(0, 4) === yr;
  }
  return true;
}

export function buildReceivedByAssetSummary(params: {
  dividends: Dividend[];
  assets: Asset[];
  activePositions: ConsolidatedPosition[];
  todayIso: string;
  period: ReceivedPeriodFilter;
  categoryFilter?: string;
  searchQuery?: string;
  sortBy?: ReceivedSortBy;
}): ReceivedByAssetSummary {
  const {
    dividends,
    assets,
    activePositions,
    todayIso,
    period,
    categoryFilter = 'all',
    searchQuery = '',
    sortBy = 'total_desc',
  } = params;

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const activePosMap = new Map(activePositions.map((p) => [p.asset.id, p]));

  const allReceived = dividends.filter((d) => d.date <= todayIso);

  const yearsSet = new Set<string>();
  const categoriesSet = new Set<string>();
  for (const d of allReceived) {
    const yr = d.date.slice(0, 4);
    if (/^\d{4}$/.test(yr)) yearsSet.add(yr);
    const cat = assetMap.get(d.asset_id)?.category || 'Outros';
    categoriesSet.add(cat);
  }

  const periodReceived = allReceived.filter((d) => matchesReceivedPeriod(d.date, period, todayIso));

  const grouped = new Map<string, Dividend[]>();
  for (const d of periodReceived) {
    const arr = grouped.get(d.asset_id) || [];
    arr.push(d);
    grouped.set(d.asset_id, arr);
  }

  const queryNorm = searchQuery.trim().toUpperCase();

  // First assemble unfiltered items (matching category & search) to compute period share cleanly
  const rawItems: Omit<ReceivedByAssetItem, 'sharePct'>[] = [];

  for (const [assetId, list] of grouped.entries()) {
    const asset = assetMap.get(assetId);
    const activePos = activePosMap.get(assetId);
    const ticker = asset?.ticker || assetId;
    const name = asset?.name || ticker;
    const category: AssetCategory | 'Outros' = asset?.category || 'Outros';

    if (categoryFilter !== 'all' && category !== categoryFilter) continue;
    if (
      queryNorm &&
      !ticker.toUpperCase().includes(queryNorm) &&
      !name.toUpperCase().includes(queryNorm)
    ) {
      continue;
    }

    const sortedPayments = list.slice().sort((a, b) => b.date.localeCompare(a.date));
    const byType: Record<DividendType, number> = {
      Dividendo: 0,
      JCP: 0,
      Rendimento: 0,
    };
    let totalReceived = 0;
    for (const p of sortedPayments) {
      const val = Number.isFinite(p.value) ? p.value : 0;
      totalReceived += val;
      if (p.type in byType) {
        byType[p.type] += val;
      } else {
        byType.Dividendo += val;
      }
    }

    const totalCostBRL = activePos && activePos.totalCostBRL > 0 ? activePos.totalCostBRL : null;
    const yieldOnCostPct =
      totalCostBRL && totalCostBRL > 0 ? (totalReceived / totalCostBRL) * 100 : null;

    rawItems.push({
      assetId,
      ticker,
      name,
      category,
      inPortfolio: Boolean(activePos && activePos.quantity > 0),
      totalReceived,
      paymentCount: sortedPayments.length,
      byType,
      lastPaymentDate: sortedPayments[0]?.date || '',
      lastPaymentValue: sortedPayments[0]?.value || 0,
      avgPaymentValue: sortedPayments.length > 0 ? totalReceived / sortedPayments.length : 0,
      totalCostBRL,
      yieldOnCostPct,
      payments: sortedPayments,
    });
  }

  const totalReceivedPeriod = rawItems.reduce((sum, item) => sum + item.totalReceived, 0);
  const totalPaymentsPeriod = rawItems.reduce((sum, item) => sum + item.paymentCount, 0);

  const items: ReceivedByAssetItem[] = rawItems.map((item) => ({
    ...item,
    sharePct: totalReceivedPeriod > 0 ? (item.totalReceived / totalReceivedPeriod) * 100 : 0,
  }));

  items.sort((a, b) => {
    switch (sortBy) {
      case 'yoc_desc': {
        const ya = a.yieldOnCostPct ?? -1;
        const yb = b.yieldOnCostPct ?? -1;
        if (yb !== ya) return yb - ya;
        return b.totalReceived - a.totalReceived;
      }
      case 'recent':
        return b.lastPaymentDate.localeCompare(a.lastPaymentDate) || b.totalReceived - a.totalReceived;
      case 'count_desc':
        return b.paymentCount - a.paymentCount || b.totalReceived - a.totalReceived;
      case 'ticker_asc':
        return a.ticker.localeCompare(b.ticker);
      case 'total_desc':
      default:
        return b.totalReceived - a.totalReceived;
    }
  });

  return {
    items,
    totalReceivedPeriod,
    totalPaymentsPeriod,
    availableYears: Array.from(yearsSet).sort((a, b) => b.localeCompare(a)),
    availableCategories: Array.from(categoriesSet).sort((a, b) => a.localeCompare(b)),
  };
}
