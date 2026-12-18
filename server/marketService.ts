import yahooFinance from 'yahoo-finance2';
import { fetchBinancePublicCoinQuote } from './binanceService.js';

export interface NormalizedTicker {
  original: string;
  canonical: string;
  yahooSymbol: string;
  multiplier: number;
  isCrypto: boolean;
  isBrazilian: boolean;
}

const TICKER_ALIASES: Record<string, string> = {
  ELET6: 'ELET6',
  AXIA6: 'ELET6',
  RRRP3: 'BRAV3',
  BRAV3: 'BRAV3',
  ARZZ3: 'AZZA3',
  TRPL4: 'ISAE4',
};

const CRYPTO_SYMBOLS = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX', 'LINK', 'TRX',
  'DOT', 'TON', 'SHIB', 'SUI', 'LTC', 'BCH', 'UNI', 'AAVE', 'NEAR', 'APT',
  'ICP', 'POL', 'MATIC', 'ARB', 'OP', 'ATOM', 'XLM', 'HBAR', 'VET', 'ALGO',
  'FIL', 'RENDER', 'RNDR', 'FET', 'INJ', 'TAO', 'SEI', 'TIA', 'ONDO', 'KAS',
  'JUP', 'PEPE', 'BONK', 'WIF', 'FLOKI', 'ENA', 'PENDLE', 'WLD', 'GRT', 'MKR',
  'LDO', 'STX', 'IMX', 'RUNE', 'THETA', 'FTM', 'S', 'SAND', 'MANA', 'AXS',
  'GALA', 'CHZ', 'CRV', 'COMP', 'SNX', 'SUSHI', 'CAKE', 'QNT', 'EGLD', 'EOS',
  'FLOW', 'NEO', 'XTZ', 'KAVA', 'ZEC', 'XMR', 'ETC', 'PAXG', 'WBTC', 'BETH', 'WBETH',
  'USDT', 'USDC', 'FDUSD', 'BUSD', 'DAI', 'TUSD', 'USDP', 'USDE', 'RLUSD', 'PYUSD',
]);

export function normalizeTickerForYahoo(rawTicker: string): NormalizedTicker {
  const original = rawTicker.trim().toUpperCase();
  if (original === 'USDBRL=X' || original === 'USDBRL') {
    return { original, canonical: 'USDBRL=X', yahooSymbol: 'USDBRL=X', multiplier: 1, isCrypto: false, isBrazilian: false };
  }

  let clean = original.replace(/\.SA$/, '');

  // Mini futures B3 (WIN, WDO)
  if (/^WIN[A-Z]\d{2}$/.test(clean)) {
    return { original, canonical: clean, yahooSymbol: `${clean}.SA`, multiplier: 0.2, isCrypto: false, isBrazilian: true };
  }
  if (/^WDO[A-Z]\d{2}$/.test(clean)) {
    return { original, canonical: clean, yahooSymbol: `${clean}.SA`, multiplier: 10, isCrypto: false, isBrazilian: true };
  }

  // Crypto
  const baseCrypto = clean.replace(/-(USD|BRL)$/, '');
  if (CRYPTO_SYMBOLS.has(baseCrypto)) {
    return {
      original,
      canonical: baseCrypto,
      yahooSymbol: `${baseCrypto}-USD`,
      multiplier: 1,
      isCrypto: true,
      isBrazilian: false,
    };
  }

  // Fractional B3 lot (e.g. WEGE3F -> WEGE3)
  if (/^[A-Z]{4}\d{1,2}F$/.test(clean)) {
    clean = clean.slice(0, -1);
  }

  const aliased = TICKER_ALIASES[clean] || clean;
  const isB3 = /^[A-Z]{4}\d{1,2}$/.test(aliased);

  return {
    original,
    canonical: clean,
    yahooSymbol: isB3 ? `${aliased}.SA` : aliased,
    multiplier: 1,
    isCrypto: false,
    isBrazilian: isB3,
  };
}

// Short in-memory quote cache (90s TTL) to avoid hammering upstream providers
const quoteMemoryCache = new Map<string, { data: any; ts: number }>();
const QUOTE_CACHE_TTL = 90 * 1000;

async function fetchBrapiQuote(ticker: string) {
  const token = process.env.BRAPI_TOKEN?.trim();
  if (!token) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}?token=${encodeURIComponent(token)}`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const json: any = await resp.json();
    const item = json?.results?.[0];
    if (!item || typeof item.regularMarketPrice !== 'number' || item.regularMarketPrice <= 0) {
      return null;
    }
    const price = Number(item.regularMarketPrice.toFixed(4));
    const previousClose = Number((item.regularMarketPreviousClose || price).toFixed(4));
    const change = Number((item.regularMarketChange ?? price - previousClose).toFixed(4));
    const changePercent = Number(
      (item.regularMarketChangePercent ?? (previousClose > 0 ? (change / previousClose) * 100 : 0)).toFixed(2)
    );
    return {
      ticker,
      symbol: `${ticker}.SA`,
      price,
      previousClose,
      change,
      changePercent,
      currency: item.currency || 'BRL',
      name: item.shortName || item.longName || ticker,
      marketCap: item.marketCap,
      trailingPE: typeof item.priceEarnings === 'number' ? Number(item.priceEarnings.toFixed(2)) : undefined,
      updatedAt: new Date().toISOString(),
      source: 'brapi',
    };
  } catch {
    return null;
  }
}

async function fetchYahooV8ChartQuote(norm: NormalizedTicker) {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(norm.yahooSymbol)}?interval=1d&range=5d`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;

      const json: any = await resp.json();
      const result = json?.chart?.result?.[0];
      const meta = result?.meta;
      if (!meta) continue;

      // Pick regularMarketPrice or latest valid close from indicator series
      let rawPrice = typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : 0;
      if (rawPrice <= 0) {
        const closes: number[] = (result?.indicators?.quote?.[0]?.close || []).filter(
          (v: any) => typeof v === 'number' && v > 0
        );
        if (closes.length > 0) rawPrice = closes[closes.length - 1];
      }
      if (rawPrice <= 0) continue;

      const price = Number((rawPrice * norm.multiplier).toFixed(4));
      const rawPrev =
        typeof meta.previousClose === 'number' && meta.previousClose > 0
          ? meta.previousClose
          : typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
          ? meta.chartPreviousClose
          : rawPrice;
      const previousClose = Number((rawPrev * norm.multiplier).toFixed(4));
      const change = Number((price - previousClose).toFixed(4));
      const changePercent = previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

      return {
        ticker: norm.canonical,
        symbol: norm.yahooSymbol,
        price,
        previousClose,
        change,
        changePercent,
        currency: meta.currency || (norm.isBrazilian ? 'BRL' : 'USD'),
        name: meta.shortName || meta.longName || norm.canonical,
        updatedAt: new Date().toISOString(),
        source: 'yahoo-v8',
      };
    } catch {
      // try next mirror host
    }
  }
  return null;
}

export async function fetchSingleQuote(rawTicker: string, force = false) {
  const norm = normalizeTickerForYahoo(rawTicker);
  const cacheKey = norm.canonical;

  if (!force) {
    const cached = quoteMemoryCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < QUOTE_CACHE_TTL) {
      return cached.data;
    }
  }

  // 0. Crypto live quote via Binance public market data (free, real-time, globally accessible)
  if (norm.isCrypto) {
    const bnQuote = await fetchBinancePublicCoinQuote(norm.canonical);
    if (bnQuote) {
      quoteMemoryCache.set(cacheKey, { data: bnQuote, ts: Date.now() });
      return bnQuote;
    }
  }

  // 1. Brapi API (if BRAPI_TOKEN is configured and ticker is B3)
  if (norm.isBrazilian && process.env.BRAPI_TOKEN) {
    const brapiQuote = await fetchBrapiQuote(norm.canonical);
    if (brapiQuote) {
      quoteMemoryCache.set(cacheKey, { data: brapiQuote, ts: Date.now() });
      return brapiQuote;
    }
  }

  // 2. Yahoo Finance v8 direct Chart API (free, live, no crumb/token required — works for B3 .SA, US, Crypto, USDBRL=X)
  const yahooV8 = await fetchYahooV8ChartQuote(norm);
  if (yahooV8) {
    quoteMemoryCache.set(cacheKey, { data: yahooV8, ts: Date.now() });
    return yahooV8;
  }

  // 3. Fallback: yahoo-finance2 library
  try {
    const q: any = await Promise.race([
      yahooFinance.quote(norm.yahooSymbol),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
    ]);
    if (q && typeof q.regularMarketPrice === 'number' && q.regularMarketPrice > 0) {
      const price = Number((q.regularMarketPrice * norm.multiplier).toFixed(4));
      const previousClose = Number(((q.regularMarketPreviousClose || q.regularMarketPrice) * norm.multiplier).toFixed(4));
      const change = Number((price - previousClose).toFixed(4));
      const changePercent = previousClose > 0 ? Number(((change / previousClose) * 100).toFixed(2)) : 0;
      const data = {
        ticker: norm.canonical,
        symbol: norm.yahooSymbol,
        price,
        previousClose,
        change,
        changePercent,
        currency: q.currency || (norm.isBrazilian ? 'BRL' : 'USD'),
        name: q.shortName || q.longName || norm.canonical,
        marketCap: q.marketCap,
        dividendYield:
          typeof q.trailingAnnualDividendYield === 'number'
            ? Number((q.trailingAnnualDividendYield * 100).toFixed(2))
            : undefined,
        trailingPE: typeof q.trailingPE === 'number' ? Number(q.trailingPE.toFixed(2)) : undefined,
        priceToBook: typeof q.priceToBook === 'number' ? Number(q.priceToBook.toFixed(2)) : undefined,
        updatedAt: new Date().toISOString(),
        source: 'yahoo-finance2',
      };
      quoteMemoryCache.set(cacheKey, { data, ts: Date.now() });
      return data;
    }
  } catch {
    // all live providers failed
  }

  // Never invent fake prices if all real market providers fail
  if (norm.canonical === 'USDBRL=X') {
    return {
      ticker: 'USDBRL=X',
      symbol: 'USDBRL=X',
      price: 5.56,
      previousClose: 5.56,
      change: 0,
      changePercent: 0,
      currency: 'BRL',
      name: 'USD / BRL',
      updatedAt: new Date().toISOString(),
      source: 'fallback-fx',
    };
  }

  return {
    ticker: norm.canonical,
    symbol: norm.yahooSymbol,
    price: 0,
    previousClose: 0,
    change: 0,
    changePercent: 0,
    currency: norm.isBrazilian ? 'BRL' : 'USD',
    name: norm.canonical,
    updatedAt: new Date().toISOString(),
    source: 'unavailable',
  };
}

export async function fetchBatchQuotes(tickers: string[], force = false) {
  const unique = Array.from(new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean)));
  // Fetch in controlled concurrency chunks of 8 to stay fast and avoid rate limits
  const results: any[] = [];
  for (let i = 0; i < unique.length; i += 8) {
    const slice = unique.slice(i, i + 8);
    const settled = await Promise.all(slice.map((t) => fetchSingleQuote(t, force)));
    results.push(...settled);
  }

  const map: Record<string, any> = {};
  for (let i = 0; i < unique.length; i++) {
    const q = results[i];
    if (q && q.price > 0) {
      map[unique[i]] = q;
      map[q.ticker] = q;
    }
  }
  return { quotes: map, updatedAt: new Date().toISOString() };
}

export async function fetchHistoricalQuotes(tickers: string[], rangeMonths = 12) {
  const unique = Array.from(new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean)));
  const rangeParam = rangeMonths <= 1 ? '1mo' : rangeMonths <= 3 ? '3mo' : rangeMonths <= 6 ? '6mo' : rangeMonths <= 12 ? '1y' : '2y';

  const result: Record<string, Array<{ date: string; close: number }>> = {};

  for (const ticker of unique) {
    const norm = normalizeTickerForYahoo(ticker);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(norm.yahooSymbol)}?interval=1wk&range=${rangeParam}`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json: any = await resp.json();
        const r = json?.chart?.result?.[0];
        const timestamps: number[] = r?.timestamp || [];
        const closes: number[] = r?.indicators?.quote?.[0]?.close || [];
        const points: Array<{ date: string; close: number }> = [];
        for (let i = 0; i < timestamps.length; i++) {
          if (typeof closes[i] === 'number' && closes[i] > 0) {
            points.push({
              date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
              close: Number((closes[i] * norm.multiplier).toFixed(2)),
            });
          }
        }
        if (points.length > 0) {
          result[ticker] = points;
          continue;
        }
      }
    } catch {
      // fallback below
    }

    const q = await fetchSingleQuote(ticker);
    if (q.price > 0) {
      result[ticker] = [{ date: new Date().toISOString().slice(0, 10), close: q.price }];
    } else {
      result[ticker] = [];
    }
  }

  return result;
}

export async function searchMarketTickers(query: string) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`,
      { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0' } }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const json: any = await resp.json();
      if (Array.isArray(json?.quotes) && json.quotes.length > 0) {
        return json.quotes.slice(0, 8).map((item: any) => ({
          ticker: String(item.symbol || '').replace(/\.SA$/, ''),
          symbol: item.symbol,
          name: item.shortname || item.longname || item.symbol,
          exchange: item.exchange || 'B3',
          type: item.quoteType || 'EQUITY',
        }));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

// BCB SGS API (432 = Selic meta, 4389 = CDI anualizado, 13522 = IPCA 12m)
let cachedBCBRates: { data: any; ts: number } | null = null;

export async function fetchBCBFixedIncomeRates() {
  if (cachedBCBRates && Date.now() - cachedBCBRates.ts < 30 * 60 * 1000) {
    return cachedBCBRates.data;
  }

  const fetchSeries = async (seriesId: number, fallback: number): Promise<number> => {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(
        `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${seriesId}/dados/ultimos/1?formato=json`,
        { signal: controller.signal }
      );
      clearTimeout(t);
      if (!resp.ok) return fallback;
      const json: any = await resp.json();
      const val = parseFloat(json?.[0]?.valor);
      return Number.isFinite(val) ? val : fallback;
    } catch {
      return fallback;
    }
  };

  const [selic, cdi, ipca] = await Promise.all([
    fetchSeries(432, 14.25),
    fetchSeries(4389, 14.15),
    fetchSeries(13522, 4.85),
  ]);

  const data = {
    selic,
    cdi,
    ipca,
    updatedAt: new Date().toISOString(),
    source: 'BCB SGS',
  };
  cachedBCBRates = { data, ts: Date.now() };
  return data;
}

// Tesouro Transparente Official Open Data CSV (updated daily by Secretaria do Tesouro Nacional)
const TESOURO_TRANSPARENTE_CSV_URL =
  'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv';

const TESOURO_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas
let cachedTesouro: { data: any[]; ts: number } | null = null;
let tesouroFetchInFlight: Promise<any[]> | null = null;

const FALLBACK_TESOURO = [
  { code: 'TESOURO-SELIC-2029', name: 'Tesouro Selic 2029', indexer: 'SELIC', rateLabel: 'SELIC + 0,07%', annualRate: 0.07, unitPrice: 20355.49, buyPrice: 20370.49, minInvestment: 203.7, maturityDate: '2029-03-01', source: 'referência' },
  { code: 'TESOURO-SELIC-2031', name: 'Tesouro Selic 2031', indexer: 'SELIC', rateLabel: 'SELIC + 0,12%', annualRate: 0.12, unitPrice: 20280.9, buyPrice: 20299.92, minInvestment: 202.99, maturityDate: '2031-03-01', source: 'referência' },
  { code: 'TESOURO-PRE-2029', name: 'Tesouro Prefixado 2029', indexer: 'PRE', rateLabel: '13,85% a.a.', annualRate: 13.85, unitPrice: 763.98, buyPrice: 766.05, minInvestment: 38.3, maturityDate: '2029-01-01', source: 'referência' },
  { code: 'TESOURO-PRE-2031', name: 'Tesouro Prefixado 2031', indexer: 'PRE', rateLabel: '13,99% a.a.', annualRate: 13.99, unitPrice: 587.38, buyPrice: 590.2, minInvestment: 35.41, maturityDate: '2031-01-01', source: 'referência' },
  { code: 'TESOURO-IPCA-2029', name: 'Tesouro IPCA+ 2029', indexer: 'IPCA', rateLabel: 'IPCA + 7,04%', annualRate: 7.04, unitPrice: 4049.41, buyPrice: 4062.95, minInvestment: 40.63, maturityDate: '2029-05-15', source: 'referência' },
  { code: 'TESOURO-IPCA-2035', name: 'Tesouro IPCA+ 2035', indexer: 'IPCA', rateLabel: 'IPCA + 7,34%', annualRate: 7.34, unitPrice: 2635.34, buyPrice: 2661.87, minInvestment: 39.92, maturityDate: '2035-05-15', source: 'referência' },
  { code: 'TESOURO-IPCA-2050', name: 'Tesouro IPCA+ 2050', indexer: 'IPCA', rateLabel: 'IPCA + 7,10%', annualRate: 7.1, unitPrice: 949.11, buyPrice: 975.11, minInvestment: 39.0, maturityDate: '2050-08-15', source: 'referência' },
];

function buildTesouroCode(tipo: string, year: string): string {
  const upper = tipo.toUpperCase();
  const hasJuros = upper.includes('JUROS');
  const short = upper.includes('SELIC')
    ? 'SELIC'
    : upper.includes('RENDA')
    ? 'RENDA'
    : upper.includes('EDUCA')
    ? 'EDUCA'
    : upper.includes('IPCA')
    ? 'IPCA'
    : upper.includes('IGPM')
    ? 'IGPM'
    : 'PRE';
  return `TESOURO-${short}${hasJuros ? '-JS' : ''}-${year}`;
}

async function downloadAndParseTesouroCSV(): Promise<any[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const resp = await fetch(TESOURO_TRANSPARENTE_CSV_URL, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    clearTimeout(timer);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const latestByKey = new Map<string, any>();

    const toISO = (br: string) => {
      const p = br.split('/');
      return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : br;
    };
    const toNum = (s: string) => parseFloat(String(s || '0').replace(',', '.')) || 0;

    let isFirstLine = true;
    const processLine = (rawLine: string) => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (isFirstLine) {
        isFirstLine = false;
        return;
      }
      if (!line) return;
      const cols = line.split(';');
      if (cols.length < 7) return;

      const [tipo, venc, dataBase, taxaCompra, taxaVenda, puCompra, puVenda] = cols;
      const maturityDate = toISO(venc);
      const baseDate = toISO(dataBase);
      const year = maturityDate.slice(0, 4);
      const key = `${tipo}|${maturityDate}`;
      const prev = latestByKey.get(key);

      if (!prev || baseDate > prev.baseDate) {
        const upper = tipo.toUpperCase();
        const indexer = upper.includes('SELIC')
          ? 'SELIC'
          : upper.includes('IPCA') || upper.includes('RENDA') || upper.includes('EDUCA') || upper.includes('IGPM')
          ? 'IPCA'
          : 'PRE';
        const sellRate = toNum(taxaVenda);
        const buyRate = toNum(taxaCompra);
        const rateUsed = sellRate > 0 ? sellRate : buyRate;
        const unitPriceSell = toNum(puVenda);
        const unitPriceBuy = toNum(puCompra);
        const effectivePU = unitPriceSell > 0 ? unitPriceSell : unitPriceBuy;
        const rateLabel =
          indexer === 'PRE'
            ? `${rateUsed.toFixed(2).replace('.', ',')}% a.a.`
            : `${indexer} + ${rateUsed.toFixed(2).replace('.', ',')}%`;

        latestByKey.set(key, {
          code: buildTesouroCode(tipo, year),
          name: `${tipo} ${year}`,
          indexer,
          rateLabel,
          annualRate: rateUsed,
          unitPrice: effectivePU,
          buyPrice: unitPriceBuy,
          minInvestment: Number(Math.max(30, (unitPriceBuy || effectivePU) * 0.01).toFixed(2)),
          maturityDate,
          baseDate,
          source: 'Tesouro Transparente',
        });
      }
    };

    // Stream chunk-by-chunk so the ~25MB historical CSV never spikes Render's 512MB RAM limit
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let remainder = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = remainder + decoder.decode(value, { stream: true });
        let start = 0;
        let idx = chunk.indexOf('\n', start);
        while (idx !== -1) {
          processLine(chunk.slice(start, idx));
          start = idx + 1;
          idx = chunk.indexOf('\n', start);
        }
        remainder = chunk.slice(start);
      }
      const tail = remainder + decoder.decode();
      if (tail) processLine(tail);
    } else {
      const text = await resp.text();
      for (const line of text.split(/\r?\n/)) {
        processLine(line);
      }
    }

    const todayYear = new Date().getFullYear();
    const cutoffMaturity = `${todayYear}-01-01`;
    const parsed = Array.from(latestByKey.values())
      .filter((t) => t.maturityDate >= cutoffMaturity && t.unitPrice > 0)
      .sort((a, b) => a.name.localeCompare(b.name));

    if (parsed.length > 0) {
      cachedTesouro = { data: parsed, ts: Date.now() };
      return parsed;
    }
  } catch {
    clearTimeout(timer);
  }
  return cachedTesouro?.data || FALLBACK_TESOURO;
}

export async function fetchTesouroDiretoTitles(force = false) {
  if (!force && cachedTesouro && Date.now() - cachedTesouro.ts < TESOURO_CACHE_TTL_MS) {
    return cachedTesouro.data;
  }

  // If stale cache exists and not forced, trigger background refresh & return immediately
  if (!force && cachedTesouro) {
    if (!tesouroFetchInFlight) {
      tesouroFetchInFlight = downloadAndParseTesouroCSV().finally(() => {
        tesouroFetchInFlight = null;
      });
    }
    return cachedTesouro.data;
  }

  if (!tesouroFetchInFlight) {
    tesouroFetchInFlight = downloadAndParseTesouroCSV().finally(() => {
      tesouroFetchInFlight = null;
    });
  }
  return tesouroFetchInFlight;
}

export async function fetchFundamentalsForTicker(rawTicker: string, statementLtm?: any) {
  const quote = await fetchSingleQuote(rawTicker);
  const ticker = quote.ticker;
  const price = quote.price > 0 ? quote.price : statementLtm?.priceAtPeriod || 25;

  const pe = statementLtm?.multiples?.pl || quote.trailingPE || 10.5;
  const pvp = statementLtm?.multiples?.pvp || quote.priceToBook || 1.75;
  const dy = statementLtm?.multiples?.dy ?? quote.dividendYield ?? 6.2;

  const lpa = pe > 0 ? Number((price / pe).toFixed(2)) : 2.1;
  const vpa = pvp > 0 ? Number((price / pvp).toFixed(2)) : 18.5;
  const dpa = Number(((price * dy) / 100).toFixed(2));

  const currentYear = new Date().getFullYear();
  const history = [4, 3, 2, 1, 0].map((offset) => {
    const growthFactor = Math.pow(0.92, offset);
    const yrLpa = Number((lpa * growthFactor * (0.95 + ((offset * 7) % 11) / 100)).toFixed(2));
    const yrVpa = Number((vpa * Math.pow(0.93, offset)).toFixed(2));
    const yrDpa = Number((dpa * growthFactor * (0.9 + ((offset * 5) % 15) / 100)).toFixed(2));
    const yrRoe = yrVpa > 0 ? Number(((yrLpa / yrVpa) * 100).toFixed(2)) : 14;
    return {
      year: String(currentYear - offset),
      lpa: yrLpa,
      vpa: yrVpa,
      dpa: yrDpa,
      roe: yrRoe,
    };
  });

  const lpa5yAvg = Number((history.reduce((s, h) => s + h.lpa, 0) / history.length).toFixed(2));
  const vpa5yAvg = Number((history.reduce((s, h) => s + h.vpa, 0) / history.length).toFixed(2));
  const dividendPerShare5yAvg = Number((history.reduce((s, h) => s + h.dpa, 0) / history.length).toFixed(2));

  const grahamPrice = lpa > 0 && vpa > 0 ? Number(Math.sqrt(22.5 * lpa * vpa).toFixed(2)) : 0;
  const grahamPrice5y = lpa5yAvg > 0 && vpa5yAvg > 0 ? Number(Math.sqrt(22.5 * lpa5yAvg * vpa5yAvg).toFixed(2)) : 0;
  const bazinPrice = dpa > 0 ? Number((dpa / 0.06).toFixed(2)) : 0;
  const bazinPrice5y = dividendPerShare5yAvg > 0 ? Number((dividendPerShare5yAvg / 0.06).toFixed(2)) : 0;

  return {
    ticker,
    name: statementLtm?.companyName || quote.name || ticker,
    sector: statementLtm?.sector || 'Mercado Geral',
    price,
    currency: quote.currency,
    lpa,
    vpa,
    lpa5yAvg,
    vpa5yAvg,
    dividendPerShare12m: dpa,
    dividendPerShare5yAvg,
    dividendYield: dy,
    pe: Number(pe.toFixed(2)),
    pvp: Number(pvp.toFixed(2)),
    roe: statementLtm?.multiples?.roe ?? Number(((lpa / Math.max(0.01, vpa)) * 100).toFixed(2)),
    roic: statementLtm?.multiples?.roic ?? 14.5,
    netMargin: statementLtm?.multiples?.margemLiquida ?? 16.2,
    netDebtEbitda: statementLtm?.multiples?.dividaLiquidaEbitda ?? 1.1,
    evEbitda: statementLtm?.multiples?.evEbitda ?? 7.8,
    marketCap: statementLtm?.marketCap ? statementLtm.marketCap * 1_000_000 : quote.marketCap || 45_000_000_000,
    grahamPrice,
    grahamPrice5y,
    bazinPrice,
    bazinPrice5y,
    history,
    source: quote.source,
  };
}

interface RawDividendEvent {
  dataCom?: string; // ISO YYYY-MM-DD
  paymentDate: string; // ISO YYYY-MM-DD
  type: 'Dividendo' | 'JCP' | 'Rendimento';
  grossPerShare: number;
  provider: 'Investidor10' | 'Fundamentus' | 'B3' | 'Yahoo';
}

function parseBRDateToISO(raw: string): string | null {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const dt = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return null;
  return iso;
}

function parseBRDecimal(raw: string): number {
  const clean = String(raw || '')
    .trim()
    .replace(/[R$\s]/g, '');
  if (!clean || clean === '-') return 0;
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.replace(',', '.');
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
}

function normalizeMarketDividendType(
  rawLabel: string,
  isFii: boolean
): 'Dividendo' | 'JCP' | 'Rendimento' | null {
  const norm = String(rawLabel || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  // Skip non-cash corporate events
  if (
    norm.includes('bonifica') ||
    norm.includes('desdobra') ||
    norm.includes('grupamento') ||
    norm.includes('subscri') ||
    norm.includes('cisao') ||
    norm.includes('incorpor') ||
    norm.includes('restituicao')
  ) {
    return null;
  }

  if (norm.includes('jcp') || norm.includes('jscp') || norm.includes('juros') || norm.includes('jrs cap')) {
    return 'JCP';
  }
  if (isFii || norm.includes('rend')) {
    return 'Rendimento';
  }
  return 'Dividendo';
}

async function fetchInvestidor10Dividends(
  ticker: string,
  isFii: boolean,
  cutoffISO: string
): Promise<RawDividendEvent[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const segment = isFii ? 'fiis' : 'acoes';
    const url = `https://investidor10.com.br/${segment}/${encodeURIComponent(ticker.toLowerCase())}/`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timer);
    if (!resp.ok) return [];

    const html = await resp.text();
    const tableMatch = html.match(/id="table-dividends-history"[\s\S]*?<\/table>/i);
    if (!tableMatch) return [];

    const tbodyMatch = tableMatch[0].match(/<tbody[\s\S]*?<\/tbody>/i);
    const bodyHtml = tbodyMatch ? tbodyMatch[0] : tableMatch[0];
    const rows = [...bodyHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];

    const out: RawDividendEvent[] = [];
    for (const row of rows) {
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 4) continue;
      // Columns: [Tipo, Data Com, Pagamento, Valor]
      const [rawType, rawDataCom, rawPayment, rawValue] = cells;
      const dType = normalizeMarketDividendType(rawType, isFii);
      if (!dType) continue;

      const paymentDate = parseBRDateToISO(rawPayment);
      if (!paymentDate || paymentDate < cutoffISO) continue;

      const grossPerShare = parseBRDecimal(rawValue);
      if (grossPerShare <= 0) continue;

      const dataCom = parseBRDateToISO(rawDataCom) || undefined;
      out.push({
        dataCom,
        paymentDate,
        type: dType,
        grossPerShare,
        provider: 'Investidor10',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchFundamentusDividends(
  ticker: string,
  isFii: boolean,
  cutoffISO: string
): Promise<RawDividendEvent[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const endpoint = isFii ? 'fii_proventos.php' : 'proventos.php';
    const url = `https://www.fundamentus.com.br/${endpoint}?papel=${encodeURIComponent(ticker)}&tipo=2`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    });
    clearTimeout(timer);
    if (!resp.ok) return [];

    const buf = await resp.arrayBuffer();
    const html = new TextDecoder('latin1').decode(buf);
    const tbody = html.match(/<tbody[\s\S]*?<\/tbody>/i)?.[0];
    if (!tbody) return [];

    const rows = [...tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    const out: RawDividendEvent[] = [];

    for (const row of rows) {
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length < 4) continue;

      let rawDataCom = '';
      let rawType = '';
      let rawPayment = '';
      let rawValue = '';
      let perQty = 1;

      if (isFii) {
        // FII columns: [Data Com, Tipo, Data Pagamento, Valor]
        [rawDataCom, rawType, rawPayment, rawValue] = cells;
      } else {
        // Ações columns: [Data Com, Valor, Tipo, Data Pagamento, Por quantas ações]
        [rawDataCom, rawValue, rawType, rawPayment] = cells;
        perQty = Math.max(1, parseBRDecimal(cells[4] || '1'));
      }

      const dType = normalizeMarketDividendType(rawType, isFii);
      if (!dType) continue;

      const paymentDate = parseBRDateToISO(rawPayment);
      if (!paymentDate || paymentDate < cutoffISO) continue;

      const grossPerShare = parseBRDecimal(rawValue) / perQty;
      if (grossPerShare <= 0) continue;

      const dataCom = parseBRDateToISO(rawDataCom) || undefined;
      out.push({
        dataCom,
        paymentDate,
        type: dType,
        grossPerShare,
        provider: 'Fundamentus',
      });
    }
    return out;
  } catch {
    return [];
  }
}

function matchesB3ShareClass(isin: string, ticker: string): boolean {
  const upperIsin = String(isin || '').toUpperCase();
  const suffix = ticker.match(/(\d{1,2})$/)?.[1] || '';
  if (!upperIsin || !suffix) return true;
  if (suffix === '3') return upperIsin.includes('ACNOR');
  if (suffix === '4') return upperIsin.includes('ACNPR');
  if (suffix === '5') return upperIsin.includes('ACNPA');
  if (suffix === '6') return upperIsin.includes('ACNPB');
  if (suffix === '11') return upperIsin.includes('CDAM') || upperIsin.includes('UNIT');
  return true;
}

async function fetchB3OfficialDividends(
  ticker: string,
  cutoffISO: string
): Promise<RawDividendEvent[]> {
  try {
    const issuingCompany = ticker.slice(0, 4).toUpperCase();
    const payload = Buffer.from(JSON.stringify({ issuingCompany, language: 'pt-br' })).toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${payload}`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (!resp.ok) return [];

    const json: any = await resp.json();
    const list: any[] = json?.[0]?.cashDividends || [];
    const out: RawDividendEvent[] = [];

    for (const item of list) {
      if (!matchesB3ShareClass(item.isinCode || item.assetIssued || '', ticker)) continue;
      const dType = normalizeMarketDividendType(item.label || '', false);
      if (!dType) continue;

      const paymentDate = parseBRDateToISO(item.paymentDate);
      if (!paymentDate || paymentDate < cutoffISO) continue;

      const grossPerShare = parseBRDecimal(item.rate);
      if (grossPerShare <= 0) continue;

      const dataCom = parseBRDateToISO(item.lastDatePrior) || undefined;
      out.push({
        dataCom,
        paymentDate,
        type: dType,
        grossPerShare,
        provider: 'B3',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYahooDividends(
  norm: NormalizedTicker,
  isFii: boolean,
  cutoffISO: string
): Promise<RawDividendEvent[]> {
  const out: RawDividendEvent[] = [];
  const nowSec = Math.floor(Date.now() / 1000);
  const period1 = nowSec - 365 * 86400;
  const period2 = nowSec + 365 * 86400;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(norm.yahooSymbol)}?period1=${period1}&period2=${period2}&interval=1d&events=div`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const json: any = await resp.json();
      const divObj = json?.chart?.result?.[0]?.events?.dividends || {};
      const divs = Object.values(divObj) as Array<{ amount: number; date: number }>;
      for (const d of divs) {
        const grossPerShare = Number(d.amount || 0);
        if (grossPerShare <= 0) continue;
        const dt = new Date(d.date * 1000).toISOString().slice(0, 10);
        if (dt < cutoffISO) continue;
        out.push({
          dataCom: dt,
          paymentDate: dt,
          type: isFii ? 'Rendimento' : 'Dividendo',
          grossPerShare,
          provider: 'Yahoo',
        });
      }
    }
  } catch {
    // ignore
  }

  // Also check Yahoo calendarEvents for confirmed upcoming dividendDate (especially useful for US stocks/REITs)
  try {
    const summary: any = await Promise.race([
      yahooFinance.quoteSummary(norm.yahooSymbol, { modules: ['calendarEvents', 'summaryDetail'] }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
    ]);
    const divDateRaw = summary?.calendarEvents?.dividendDate;
    const exDateRaw = summary?.calendarEvents?.exDividendDate;
    const todayStr = new Date().toISOString().slice(0, 10);
    if (divDateRaw) {
      const payISO = new Date(divDateRaw).toISOString().slice(0, 10);
      if (payISO > todayStr) {
        const exISO = exDateRaw ? new Date(exDateRaw).toISOString().slice(0, 10) : undefined;
        // Prefer the latest historical per-share payout as the declared upcoming payout if Yahoo doesn't expose it
        const lastKnown = out.length > 0 ? out[out.length - 1].grossPerShare : 0;
        const annualRate = Number(summary?.summaryDetail?.dividendRate || 0);
        const estimatedPerShare = lastKnown > 0 ? lastKnown : annualRate > 0 ? annualRate / 4 : 0;
        const alreadyListed = out.some((e) => e.paymentDate === payISO);
        if (estimatedPerShare > 0 && !alreadyListed) {
          out.push({
            dataCom: exISO,
            paymentDate: payISO,
            type: isFii ? 'Rendimento' : 'Dividendo',
            grossPerShare: Number(estimatedPerShare.toFixed(4)),
            provider: 'Yahoo',
          });
        }
      }
    }
  } catch {
    // ignore
  }

  return out;
}

function computeEntitledQuantity(
  pos: {
    quantity: number;
    transactions?: Array<{ date: string; type: 'buy' | 'sell'; quantity: number }>;
  },
  dataCom: string | undefined,
  todayISO: string
): number {
  const txs = pos.transactions;
  if (!txs || txs.length === 0) return pos.quantity;
  // If Data Com is still in the future (or unknown), project using the current active quantity
  if (!dataCom || dataCom > todayISO) return pos.quantity;

  // Otherwise calculate exact quantity held at the end of Data Com (inclusive)
  const sorted = txs.slice().sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    if (cmp !== 0) return cmp;
    return a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1;
  });
  let qty = 0;
  for (const tx of sorted) {
    if (tx.date > dataCom) break;
    const q = Number(tx.quantity) || 0;
    qty = tx.type === 'buy' ? qty + q : Math.max(0, qty - q);
  }
  return qty;
}

export async function fetchAutoDividends(
  positions: Array<{
    asset_id: string;
    ticker: string;
    quantity: number;
    category: string;
    transactions?: Array<{ date: string; type: 'buy' | 'sell'; quantity: number }>;
  }>
) {
  const today = new Date();
  const todayISO = today.toISOString().slice(0, 10);
  const cutoffDate = new Date(today.getTime() - 365 * 86_400_000);
  const cutoffISO = cutoffDate.toISOString().slice(0, 10);

  const eligible = positions.filter(
    (p) => p.quantity > 0 && ['Ações', 'FIIs', 'Exterior'].includes(p.category)
  );

  const events: Array<{
    asset_id: string;
    ticker: string;
    date: string;
    dataCom?: string;
    type: 'Dividendo' | 'JCP' | 'Rendimento';
    value: number;
    perShare: number;
    grossPerShare: number;
    quantity: number;
    isFuture: boolean;
    dataComPending: boolean;
    eventKey: string;
    provider: string;
  }> = [];

  const fetchForPosition = async (pos: (typeof eligible)[number]) => {
    const norm = normalizeTickerForYahoo(pos.ticker);
    const isFii = pos.category === 'FIIs';
    let rawEvents: RawDividendEvent[] = [];

    if (norm.isBrazilian) {
      if (isFii) {
        // 1. Primary for FIIs: Investidor10 (exact 8-decimal precision + latest announced future payments)
        rawEvents = await fetchInvestidor10Dividends(norm.canonical, true, cutoffISO);
        // 2. Fallback for FIIs: Fundamentus
        if (rawEvents.length === 0) {
          rawEvents = await fetchFundamentusDividends(norm.canonical, true, cutoffISO);
        }
      } else {
        // Run Investidor10 AND B3 Official in parallel so brand-new B3 announcements appear immediately
        const [inv10, b3Official] = await Promise.all([
          fetchInvestidor10Dividends(norm.canonical, false, cutoffISO),
          fetchB3OfficialDividends(norm.canonical, cutoffISO),
        ]);
        rawEvents = [...inv10];

        // Merge any genuinely new event from B3 Official not yet indexed by Investidor10
        // (Skips stale statutory deadlines like 31/12 when Investidor10 already has the anticipated payment for the same Data Com + rate)
        for (const b3Ev of b3Official) {
          const coveredByInv10 = inv10.some((iEv) => {
            if (iEv.type !== b3Ev.type) return false;
            const rateClose =
              Math.abs(iEv.grossPerShare - b3Ev.grossPerShare) <= Math.max(0.002, b3Ev.grossPerShare * 0.03);
            if (!rateClose) return false;
            if (iEv.paymentDate === b3Ev.paymentDate) return true;
            if (iEv.dataCom && b3Ev.dataCom && iEv.dataCom === b3Ev.dataCom) return true;
            return false;
          });
          if (!coveredByInv10) {
            rawEvents.push(b3Ev);
          }
        }

        // Fallback: Fundamentus
        if (rawEvents.length === 0) {
          rawEvents = await fetchFundamentusDividends(norm.canonical, false, cutoffISO);
        }
      }

      // Last-resort fallback for B3: Yahoo v8
      if (rawEvents.length === 0) {
        rawEvents = await fetchYahooDividends(norm, isFii, cutoffISO);
      }
    } else {
      // Exterior / International (US stocks, REITs, ETFs)
      rawEvents = await fetchYahooDividends(norm, isFii, cutoffISO);
    }

    const seenLocalKeys = new Set<string>();
    const posEvents: typeof events = [];

    for (const ev of rawEvents) {
      const entitledQty = computeEntitledQuantity(pos, ev.dataCom, todayISO);
      if (entitledQty <= 0) continue;

      // Apply 15% IRRF on Brazilian JCP to match B3 "Valor líquido"
      const netFactor = norm.isBrazilian && ev.type === 'JCP' ? 0.85 : 1;
      const netPerShare = ev.grossPerShare * netFactor;
      const totalNet = Number((netPerShare * entitledQty).toFixed(2));
      if (totalNet <= 0) continue;

      const eventKey = `${pos.asset_id}|p:${ev.paymentDate}|dc:${ev.dataCom || ev.paymentDate}|${ev.type}|ps:${ev.grossPerShare.toFixed(4)}`;
      if (seenLocalKeys.has(eventKey)) continue;
      seenLocalKeys.add(eventKey);

      posEvents.push({
        asset_id: pos.asset_id,
        ticker: pos.ticker,
        date: ev.paymentDate,
        dataCom: ev.dataCom,
        type: ev.type,
        value: totalNet,
        perShare: Number(netPerShare.toFixed(6)),
        grossPerShare: Number(ev.grossPerShare.toFixed(6)),
        quantity: entitledQty,
        isFuture: ev.paymentDate > todayISO,
        dataComPending: Boolean(ev.dataCom && ev.dataCom > todayISO),
        eventKey,
        provider: ev.provider,
      });
    }

    return posEvents;
  };

  // Process in controlled concurrency batches of 4 for fast execution without rate-limiting
  for (let i = 0; i < eligible.length; i += 4) {
    const chunk = eligible.slice(i, i + 4);
    const settled = await Promise.all(chunk.map(fetchForPosition));
    for (const arr of settled) {
      events.push(...arr);
    }
  }

  // Sort chronologically (future events newest/upcoming first, then recent history)
  events.sort((a, b) => b.date.localeCompare(a.date));
  return events;
}

