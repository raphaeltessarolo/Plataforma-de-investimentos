import { Asset, Dividend, Transaction } from '../types';
import { inferAssetSector } from './sectorCatalog';

const CRYPTO_CANONICAL: Record<string, { ticker: string; name: string }> = {
  BTC: { ticker: 'BTC', name: 'Bitcoin' },
  'BTC-USD': { ticker: 'BTC', name: 'Bitcoin' },
  'BTC-BRL': { ticker: 'BTC', name: 'Bitcoin' },
  BITCOIN: { ticker: 'BTC', name: 'Bitcoin' },
  ETH: { ticker: 'ETH', name: 'Ethereum' },
  'ETH-USD': { ticker: 'ETH', name: 'Ethereum' },
  'ETH-BRL': { ticker: 'ETH', name: 'Ethereum' },
  ETHEREUM: { ticker: 'ETH', name: 'Ethereum' },
  SOL: { ticker: 'SOL', name: 'Solana' },
  'SOL-USD': { ticker: 'SOL', name: 'Solana' },
  'SOL-BRL': { ticker: 'SOL', name: 'Solana' },
  SOLANA: { ticker: 'SOL', name: 'Solana' },
};

const TICKER_ALIASES: Record<string, string> = {
  ELET6: 'AXIA6',
  RRRP3: 'BRAV3',
  ARZZ3: 'AZZA3',
  TRPL4: 'ISAE4',
};

export function canonicalizeTicker(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\.SA$/, '');
  if (CRYPTO_CANONICAL[clean]) return CRYPTO_CANONICAL[clean].ticker;
  const noFrac = /^[A-Z]{4}\d{1,2}F$/.test(clean) ? clean.slice(0, -1) : clean;
  return TICKER_ALIASES[noFrac] || noFrac;
}

export interface ConsolidationResult {
  assets: Asset[];
  transactions: Transaction[];
  dividends: Dividend[];
  mergedCount: number;
  standardizedCryptoCount: number;
}

/**
 * Rotina automática no startup que detecta e consolida ativos duplicados
 * (reapontando transações e dividendos) e padroniza categorias de Cripto (BTC, ETH, SOL).
 */
export function runAssetConsolidation(
  assets: Asset[],
  transactions: Transaction[],
  dividends: Dividend[]
): ConsolidationResult {
  const canonicalMap = new Map<string, Asset>();
  const idRedirect = new Map<string, string>();
  let mergedCount = 0;
  let standardizedCryptoCount = 0;

  for (const rawAsset of assets) {
    const upper = rawAsset.ticker.trim().toUpperCase();
    const cryptoMatch = CRYPTO_CANONICAL[upper];
    let normalizedTicker = cryptoMatch ? cryptoMatch.ticker : upper;
    let normalizedCategory = rawAsset.category;
    let normalizedName = rawAsset.name;

    if (cryptoMatch) {
      if (rawAsset.category !== 'Cripto' || rawAsset.ticker !== cryptoMatch.ticker) {
        standardizedCryptoCount += 1;
      }
      normalizedTicker = cryptoMatch.ticker;
      normalizedCategory = 'Cripto';
      normalizedName = rawAsset.name || cryptoMatch.name;
    }

    const key = `${normalizedTicker}::${normalizedCategory}`;
    const existing = canonicalMap.get(key);

    if (!existing) {
      canonicalMap.set(key, {
        ...rawAsset,
        ticker: normalizedTicker,
        name: normalizedName,
        category: normalizedCategory,
        sector: inferAssetSector(normalizedTicker, normalizedCategory, rawAsset.sector),
      });
    } else {
      mergedCount += 1;
      idRedirect.set(rawAsset.id, existing.id);
      // Preserve ceiling price or fixed income metadata if missing on primary
      if (!existing.ceilingPrice && rawAsset.ceilingPrice) {
        existing.ceilingPrice = rawAsset.ceilingPrice;
      }
      if (!existing.currentPrice && rawAsset.currentPrice) {
        existing.currentPrice = rawAsset.currentPrice;
      }
    }
  }

  const remappedTransactions = transactions.map((tx) => {
    const newAssetId = idRedirect.get(tx.asset_id);
    return newAssetId ? { ...tx, asset_id: newAssetId } : tx;
  });

  const remappedDividends = dividends.map((d) => {
    const newAssetId = idRedirect.get(d.asset_id);
    return newAssetId ? { ...d, asset_id: newAssetId } : d;
  });

  return {
    assets: Array.from(canonicalMap.values()),
    transactions: remappedTransactions,
    dividends: remappedDividends,
    mergedCount,
    standardizedCryptoCount,
  };
}
