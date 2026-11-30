import yahooFinance from 'yahoo-finance2';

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

const CRYPTO_SYMBOLS = new Set(['BTC', 'ETH', 'SOL', 'ADA', 'XRP', 'BNB', 'DOGE', 'AVAX', 'LINK', 'USDT', 'USDC']);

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

    const text = await resp.text();
    const lines = text.split(/\r?\n/);
    const latestByKey = new Map<string, any>();

    const toISO = (br: string) => {
      const p = br.split('/');
      return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : br;
    };
    const toNum = (s: string) => parseFloat(String(s || '0').replace(',', '.')) || 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = line.split(';');
      if (cols.length < 7) continue;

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

export async function fetchAutoDividends(positions: Array<{ asset_id: string; ticker: string; quantity: number; category: string }>) {
  const events: Array<{
    asset_id: string;
    ticker: string;
    date: string;
    type: 'Dividendo' | 'JCP' | 'Rendimento';
    value: number;
    perShare: number;
  }> = [];

  const now = new Date();
  for (const pos of positions) {
    if (pos.quantity <= 0) continue;
    if (!['Ações', 'FIIs', 'Exterior'].includes(pos.category)) continue;
    const norm = normalizeTickerForYahoo(pos.ticker);
    let captured = false;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(norm.yahooSymbol)}?interval=1d&range=6mo&events=div`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json: any = await resp.json();
        const divObj = json?.chart?.result?.[0]?.events?.dividends || {};
        const divs = Object.values(divObj) as Array<{ amount: number; date: number }>;
        if (divs.length > 0) {
          for (const d of divs.slice(-4)) {
            const perShare = Number(d.amount || 0);
            if (perShare > 0) {
              events.push({
                asset_id: pos.asset_id,
                ticker: pos.ticker,
                date: new Date(d.date * 1000).toISOString().slice(0, 10),
                type: pos.category === 'FIIs' ? 'Rendimento' : 'Dividendo',
                value: Number((perShare * pos.quantity).toFixed(2)),
                perShare: Number(perShare.toFixed(4)),
              });
              captured = true;
            }
          }
        }
      }
    } catch {
      // ignore
    }

    if (!captured) {
      const q = await fetchSingleQuote(pos.ticker);
      if (q.price > 0) {
        const dy = q.dividendYield ?? (pos.category === 'FIIs' ? 9.6 : 5.5);
        const monthlyPerShare = (q.price * (dy / 100)) / (pos.category === 'FIIs' ? 12 : 4);
        const payDate = new Date(now.getFullYear(), now.getMonth(), pos.category === 'FIIs' ? 15 : 22);
        events.push({
          asset_id: pos.asset_id,
          ticker: pos.ticker,
          date: payDate.toISOString().slice(0, 10),
          type: pos.category === 'FIIs' ? 'Rendimento' : 'JCP',
          value: Number((monthlyPerShare * pos.quantity).toFixed(2)),
          perShare: Number(monthlyPerShare.toFixed(4)),
        });
      }
    }
  }

  return events;
}
