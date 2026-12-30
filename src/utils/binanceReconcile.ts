import { Asset, Broker, Transaction } from '../types';
import { ParsedBinanceTrade } from './binanceImport';

const STABLECOINS = new Set(['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'DAI', 'USDP', 'USDE', 'RLUSD', 'PYUSD']);

export interface BinanceApiBalance {
  coin: string;
  spotQty: number;
  earnQty: number;
  fundingQty?: number;
  totalQty: number;
  priceUSD: number;
  valueUSD: number;
  valueBRL: number;
  isStablecoin: boolean;
}

export interface BinanceCoinDiscrepancy {
  coin: string;
  appQty: number;
  binanceQty: number;
  diffQty: number; // appQty - binanceQty (>0 => InvestDash has excess/phantom balance)
  priceUSD: number;
  appBRL: number;
  binanceBRL: number;
  diffBRL: number;
  isStablecoin: boolean;
}

export interface OtherBrokerCryptoHolding {
  coin: string;
  brokerLabel: string;
  qty: number;
  valueBRL: number;
}

export interface BinanceDiscrepancyReport {
  discrepancies: BinanceCoinDiscrepancy[];
  excessDiscrepancies: BinanceCoinDiscrepancy[];
  totalAppBRL: number;
  totalBinanceBRL: number;
  totalDiffBRL: number;
  binanceTxIdsToReplace: string[];
  otherBrokerHoldings: OtherBrokerCryptoHolding[];
  otherBrokerTotalBRL: number;
}

export interface BinanceDedupeResult {
  fresh: ParsedBinanceTrade[];
  duplicates: number;
  skippedSnapshots: number;
}

export function getBinanceBrokerIds(brokers: Broker[]): Set<string> {
  return new Set(
    brokers.filter((b) => b.name.toLowerCase().includes('binance')).map((b) => b.id)
  );
}

export function isBinanceManagedTransaction(tx: Transaction, binanceBrokerIds: Set<string>): boolean {
  if (tx.broker_id && binanceBrokerIds.has(tx.broker_id)) return true;
  if (tx.externalId && tx.externalId.startsWith('bn_')) return true;
  return false;
}

/**
 * Deduplicates incoming Binance trades against existing portfolio transactions,
 * and prevents "Saldo Inicial" (bn_snap_*) snapshots from double-counting holdings
 * already covered by the user's current InvestDash Binance balance + fresh real trades.
 */
export function dedupeBinanceTrades(params: {
  previewTrades: ParsedBinanceTrade[];
  previewBalances: BinanceApiBalance[];
  previewSource: 'api' | 'csv' | null;
  transactions: Transaction[];
  assets: Asset[];
  brokers: Broker[];
}): BinanceDedupeResult {
  const { previewTrades, previewBalances, previewSource, transactions, assets, brokers } = params;

  const existingExtIds = new Set(transactions.map((t) => t.externalId).filter(Boolean) as string[]);
  const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a.id]));
  const tickerByAssetId = new Map(assets.map((a) => [a.id, a.ticker.toUpperCase()]));
  const existingFps = new Map<string, number>();

  for (const t of transactions) {
    const fp = `${t.date}|${t.asset_id}|${t.type}|${Number(t.quantity).toFixed(6)}|${Number(t.price).toFixed(4)}`;
    existingFps.set(fp, (existingFps.get(fp) || 0) + 1);
  }

  // Compute current Binance-managed net quantity per coin in InvestDash
  const binanceBrokerIds = getBinanceBrokerIds(brokers);
  const existingBinanceQtyByCoin = new Map<string, number>();
  for (const t of transactions) {
    if (!isBinanceManagedTransaction(t, binanceBrokerIds)) continue;
    const tk = tickerByAssetId.get(t.asset_id);
    if (!tk) continue;
    const signed = t.type === 'buy' ? Number(t.quantity) || 0 : -(Number(t.quantity) || 0);
    existingBinanceQtyByCoin.set(tk, (existingBinanceQtyByCoin.get(tk) || 0) + signed);
  }

  const balByCoin = new Map(previewBalances.map((b) => [b.coin.toUpperCase(), b]));

  const realTrades: ParsedBinanceTrade[] = [];
  const snapshotTrades: ParsedBinanceTrade[] = [];
  for (const tr of previewTrades) {
    if (tr.isSnapshotFallback) {
      snapshotTrades.push(tr);
    } else {
      realTrades.push(tr);
    }
  }

  const fresh: ParsedBinanceTrade[] = [];
  const freshRealNetByCoin = new Map<string, number>();
  let duplicates = 0;
  let skippedSnapshots = 0;

  // 1. Deduplicate real (non-snapshot) trades first
  for (const tr of realTrades) {
    if (tr.externalId && existingExtIds.has(tr.externalId)) {
      duplicates += 1;
      continue;
    }
    const coin = tr.coin.toUpperCase();
    const aid = existingByTicker.get(coin);
    if (aid) {
      const fp = `${tr.date}|${aid}|${tr.type}|${Number(tr.quantity).toFixed(6)}|${Number(tr.priceUSD).toFixed(4)}`;
      const count = existingFps.get(fp) || 0;
      if (count > 0) {
        existingFps.set(fp, count - 1);
        duplicates += 1;
        continue;
      }
    }
    fresh.push(tr);
    const signed = tr.type === 'buy' ? tr.quantity : -tr.quantity;
    freshRealNetByCoin.set(coin, (freshRealNetByCoin.get(coin) || 0) + signed);
  }

  // 2. Deduplicate & cap snapshot fallback trades against live Binance balance
  //    so re-syncing after small Earn yield or new buys never double-counts Saldo Inicial!
  for (const tr of snapshotTrades) {
    if (tr.externalId && existingExtIds.has(tr.externalId)) {
      duplicates += 1;
      skippedSnapshots += 1;
      continue;
    }

    const coin = tr.coin.toUpperCase();
    if (previewSource === 'api') {
      const existingQty = Math.max(0, existingBinanceQtyByCoin.get(coin) || 0);
      const liveQty = balByCoin.get(coin)?.totalQty ?? 0;
      const projectedQty = existingQty + (freshRealNetByCoin.get(coin) || 0);
      const tol = Math.max(1e-7, Math.max(liveQty, projectedQty) * 0.005);

      if (tr.type === 'buy') {
        const uncovered = liveQty - projectedQty;
        if (uncovered <= tol) {
          duplicates += 1;
          skippedSnapshots += 1;
          continue;
        }
        const adjustedQty = Number(uncovered.toFixed(8));
        fresh.push({
          ...tr,
          quantity: adjustedQty,
        });
        freshRealNetByCoin.set(coin, (freshRealNetByCoin.get(coin) || 0) + adjustedQty);
        continue;
      }

      if (tr.type === 'sell') {
        const excess = projectedQty - liveQty;
        if (excess <= tol) {
          duplicates += 1;
          skippedSnapshots += 1;
          continue;
        }
        const adjustedQty = Number(excess.toFixed(8));
        fresh.push({
          ...tr,
          quantity: adjustedQty,
        });
        freshRealNetByCoin.set(coin, (freshRealNetByCoin.get(coin) || 0) - adjustedQty);
        continue;
      }
    }

    fresh.push(tr);
  }

  return { fresh, duplicates, skippedSnapshots };
}

/**
 * Compares the user's current Binance-managed holdings in InvestDash against
 * live Spot + Earn balances returned by the Binance API, detecting phantom/excess
 * balances (e.g. old bridge USDT buys or duplicate Saldo Inicial rows) and
 * reporting non-Binance crypto holdings separately for transparency.
 */
export function detectBinanceDiscrepancies(params: {
  previewBalances: BinanceApiBalance[];
  transactions: Transaction[];
  assets: Asset[];
  brokers: Broker[];
  usdBrl: number;
  liveQuotes?: Record<string, { price: number }>;
}): BinanceDiscrepancyReport {
  const { previewBalances, transactions, assets, brokers, usdBrl, liveQuotes = {} } = params;

  const binanceBrokerIds = getBinanceBrokerIds(brokers);
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const assetByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
  const brokerNameById = new Map(brokers.map((b) => [b.id, b.name]));
  const balByCoin = new Map(previewBalances.map((b) => [b.coin.toUpperCase(), b]));

  const binanceTxIdsToReplace: string[] = [];
  const appBinanceQtyByCoin = new Map<string, number>();
  const otherBrokerQtyByKey = new Map<string, { coin: string; brokerLabel: string; qty: number }>();

  for (const tx of transactions) {
    const asset = assetById.get(tx.asset_id);
    if (!asset) continue;
    const coin = asset.ticker.toUpperCase();
    const signed = tx.type === 'buy' ? Number(tx.quantity) || 0 : -(Number(tx.quantity) || 0);

    if (isBinanceManagedTransaction(tx, binanceBrokerIds)) {
      binanceTxIdsToReplace.push(tx.id);
      appBinanceQtyByCoin.set(coin, (appBinanceQtyByCoin.get(coin) || 0) + signed);
    } else if (asset.category === 'Cripto') {
      const brokerLabel = tx.broker_id ? brokerNameById.get(tx.broker_id) || 'Outra corretora' : 'Sem corretora';
      const key = `${coin}::${brokerLabel}`;
      const cur = otherBrokerQtyByKey.get(key) || { coin, brokerLabel, qty: 0 };
      cur.qty += signed;
      otherBrokerQtyByKey.set(key, cur);
    }
  }

  const allCoins = new Set<string>();
  for (const b of previewBalances) allCoins.add(b.coin.toUpperCase());
  for (const [coin, qty] of appBinanceQtyByCoin.entries()) {
    if (qty > 1e-7) allCoins.add(coin);
  }

  const resolvePriceUSD = (coin: string): number => {
    const b = balByCoin.get(coin);
    if (b && b.priceUSD > 0) return b.priceUSD;
    const q = liveQuotes[coin]?.price;
    if (q && q > 0) return q;
    if (STABLECOINS.has(coin)) return 1;
    const a = assetByTicker.get(coin);
    if (a && a.currentPrice > 0) {
      return a.currency === 'USD' ? a.currentPrice : usdBrl > 0 ? a.currentPrice / usdBrl : 0;
    }
    return 0;
  };

  let totalAppBRL = 0;
  let totalBinanceBRL = 0;
  const discrepancies: BinanceCoinDiscrepancy[] = [];

  for (const coin of allCoins) {
    const appQty = Math.max(0, appBinanceQtyByCoin.get(coin) || 0);
    const bal = balByCoin.get(coin);
    const binanceQty = bal?.totalQty || 0;
    const priceUSD = resolvePriceUSD(coin);
    const appBRL = appQty * priceUSD * usdBrl;
    const binanceBRL = bal ? bal.valueBRL : binanceQty * priceUSD * usdBrl;

    totalAppBRL += appBRL;
    totalBinanceBRL += binanceBRL;

    const diffQty = appQty - binanceQty;
    const diffBRL = appBRL - binanceBRL;
    const maxQty = Math.max(appQty, binanceQty);
    const isPhantomZero = binanceQty <= 1e-7 && appQty > 1e-7 && Math.abs(diffBRL) >= 1;
    const isMaterialDiff =
      Math.abs(diffBRL) >= 5 && Math.abs(diffQty) > Math.max(1e-7, maxQty * 0.005);

    if (isPhantomZero || isMaterialDiff) {
      discrepancies.push({
        coin,
        appQty,
        binanceQty,
        diffQty,
        priceUSD,
        appBRL: Number(appBRL.toFixed(2)),
        binanceBRL: Number(binanceBRL.toFixed(2)),
        diffBRL: Number(diffBRL.toFixed(2)),
        isStablecoin: STABLECOINS.has(coin),
      });
    }
  }

  discrepancies.sort((a, b) => Math.abs(b.diffBRL) - Math.abs(a.diffBRL));

  const otherBrokerHoldings: OtherBrokerCryptoHolding[] = [];
  let otherBrokerTotalBRL = 0;
  for (const entry of otherBrokerQtyByKey.values()) {
    if (entry.qty <= 1e-7) continue;
    const priceUSD = resolvePriceUSD(entry.coin);
    const valueBRL = Number((entry.qty * priceUSD * usdBrl).toFixed(2));
    if (valueBRL < 1) continue;
    otherBrokerTotalBRL += valueBRL;
    otherBrokerHoldings.push({
      coin: entry.coin,
      brokerLabel: entry.brokerLabel,
      qty: entry.qty,
      valueBRL,
    });
  }
  otherBrokerHoldings.sort((a, b) => b.valueBRL - a.valueBRL);

  return {
    discrepancies,
    excessDiscrepancies: discrepancies.filter((d) => d.diffQty > 0),
    totalAppBRL: Number(totalAppBRL.toFixed(2)),
    totalBinanceBRL: Number(totalBinanceBRL.toFixed(2)),
    totalDiffBRL: Number((totalAppBRL - totalBinanceBRL).toFixed(2)),
    binanceTxIdsToReplace,
    otherBrokerHoldings,
    otherBrokerTotalBRL: Number(otherBrokerTotalBRL.toFixed(2)),
  };
}
