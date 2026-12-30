import crypto from 'crypto';

const BINANCE_API_HOSTS = [
  'https://api.binance.com',
  'https://api1.binance.com',
  'https://api2.binance.com',
  'https://api3.binance.com',
  'https://api4.binance.com',
  'https://api-gcp.binance.com',
];

const BINANCE_PUBLIC_DATA_HOST = 'https://data-api.binance.vision';

const STABLECOINS = new Set(['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'DAI', 'USDP', 'USDE', 'RLUSD', 'PYUSD']);
const FIAT_CURRENCIES = new Set(['BRL', 'USD', 'EUR', 'GBP', 'AUD', 'TRY', 'ARS', 'MXN', 'PLN', 'RON', 'UAH', 'ZAR']);

export interface BinancePublicTicker {
  symbol: string;
  price: number;
  changePercent: number;
}

// 60-second in-memory cache of public Binance ticker map (globally reachable via data-api.binance.vision)
let publicTickerCache: { map: Map<string, BinancePublicTicker>; ts: number } | null = null;

export async function fetchBinancePublicTickers(force = false): Promise<Map<string, BinancePublicTicker>> {
  if (!force && publicTickerCache && Date.now() - publicTickerCache.ts < 60_000) {
    return publicTickerCache.map;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`${BINANCE_PUBLIC_DATA_HOST}/api/v3/ticker/24hr`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const list: any[] = await resp.json();
      const map = new Map<string, BinancePublicTicker>();
      for (const item of list) {
        const sym = String(item.symbol || '').toUpperCase();
        const price = parseFloat(item.lastPrice);
        const changePercent = parseFloat(item.priceChangePercent);
        if (sym && Number.isFinite(price) && price > 0) {
          map.set(sym, {
            symbol: sym,
            price,
            changePercent: Number.isFinite(changePercent) ? Number(changePercent.toFixed(2)) : 0,
          });
        }
      }
      if (map.size > 0) {
        publicTickerCache = { map, ts: Date.now() };
        return map;
      }
    }
  } catch {
    // fall through to stale cache
  }
  return publicTickerCache?.map || new Map();
}

export async function fetchBinancePublicCoinQuote(rawCoin: string) {
  const coin = rawCoin.trim().toUpperCase().replace(/-(USD|USDT|BRL)$/, '');
  if (!coin) return null;

  if (STABLECOINS.has(coin)) {
    return {
      ticker: coin,
      symbol: `${coin}-USD`,
      price: 1,
      previousClose: 1,
      change: 0,
      changePercent: 0,
      currency: 'USD',
      name: coin,
      updatedAt: new Date().toISOString(),
      source: 'binance-public',
    };
  }

  // Fast single-symbol query first (avoids downloading full 24hr list when only 1 coin is requested and cache is cold)
  if (!publicTickerCache || Date.now() - publicTickerCache.ts >= 60_000) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(
        `${BINANCE_PUBLIC_DATA_HOST}/api/v3/ticker/24hr?symbol=${encodeURIComponent(`${coin}USDT`)}`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      );
      clearTimeout(timer);
      if (resp.ok) {
        const item: any = await resp.json();
        const price = parseFloat(item.lastPrice);
        const prev = parseFloat(item.prevClosePrice) || price;
        const changePercent = parseFloat(item.priceChangePercent) || 0;
        if (Number.isFinite(price) && price > 0) {
          return {
            ticker: coin,
            symbol: `${coin}-USD`,
            price: Number(price.toFixed(price < 1 ? 6 : 4)),
            previousClose: Number(prev.toFixed(prev < 1 ? 6 : 4)),
            change: Number((price - prev).toFixed(price < 1 ? 6 : 4)),
            changePercent: Number(changePercent.toFixed(2)),
            currency: 'USD',
            name: coin,
            updatedAt: new Date().toISOString(),
            source: 'binance-public',
          };
        }
      }
    } catch {
      // try cached full map below
    }
  }

  const map = await fetchBinancePublicTickers();
  const hit = map.get(`${coin}USDT`) || map.get(`${coin}USDC`) || map.get(`${coin}FDUSD`);
  if (!hit) return null;
  const prev = hit.changePercent !== -100 ? hit.price / (1 + hit.changePercent / 100) : hit.price;
  return {
    ticker: coin,
    symbol: `${coin}-USD`,
    price: Number(hit.price.toFixed(hit.price < 1 ? 6 : 4)),
    previousClose: Number(prev.toFixed(prev < 1 ? 6 : 4)),
    change: Number((hit.price - prev).toFixed(hit.price < 1 ? 6 : 4)),
    changePercent: hit.changePercent,
    currency: 'USD',
    name: coin,
    updatedAt: new Date().toISOString(),
    source: 'binance-public',
  };
}

function getCoinUsdPrice(coin: string, tickers: Map<string, BinancePublicTicker>, usdBrl: number): number {
  const upper = coin.toUpperCase();
  if (STABLECOINS.has(upper) || upper === 'USD') return 1;
  if (upper === 'BRL') return usdBrl > 0 ? 1 / usdBrl : 0.18;

  const direct =
    tickers.get(`${upper}USDT`)?.price ||
    tickers.get(`${upper}USDC`)?.price ||
    tickers.get(`${upper}FDUSD`)?.price ||
    tickers.get(`${upper}BUSD`)?.price;
  if (direct && direct > 0) return direct;

  const brlPair = tickers.get(`${upper}BRL`)?.price;
  if (brlPair && brlPair > 0 && usdBrl > 0) return brlPair / usdBrl;

  const btcPair = tickers.get(`${upper}BTC`)?.price;
  const btcUsd = tickers.get('BTCUSDT')?.price || 0;
  if (btcPair && btcUsd > 0) return btcPair * btcUsd;

  return 0;
}

function normalizeBinanceCoin(rawCoin: string): string {
  const c = String(rawCoin || '').trim().toUpperCase();
  // Binance Simple Earn Flexible spot wrappers use "LD" prefix (e.g. LDBTC -> BTC, LDUSDT -> USDT)
  if (c.startsWith('LD') && c.length >= 5) {
    return c.slice(2);
  }
  return c;
}

export interface BinanceSyncBalance {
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

export interface BinanceSyncTrade {
  externalId: string;
  coin: string;
  date: string; // YYYY-MM-DD
  type: 'buy' | 'sell';
  quantity: number;
  priceUSD: number;
  costsUSD: number;
  sourceLabel: 'Spot' | 'Convert' | 'Fiat/Pix' | 'Saldo Inicial';
  pair?: string;
  isSnapshotFallback?: boolean;
}

export interface BinanceSyncResponse {
  ok: boolean;
  errorCode?: 'MISSING_KEYS' | 'GEO_RESTRICTED_451' | 'INVALID_KEY' | 'API_ERROR';
  error?: string;
  usdBrl?: number;
  balances?: BinanceSyncBalance[];
  trades?: BinanceSyncTrade[];
  warnings?: string[];
  summary?: {
    activeCoins: number;
    totalValueUSD: number;
    totalValueBRL: number;
    spotTradesCount: number;
    convertTradesCount: number;
    fiatTradesCount: number;
    snapshotAdjustmentsCount: number;
  };
}

class BinanceHttpError extends Error {
  status: number;
  code?: number;
  constructor(status: number, message: string, code?: number) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function signedBinanceRequest(
  method: 'GET' | 'POST',
  host: string,
  endpoint: string,
  params: Record<string, string | number>,
  apiKey: string,
  apiSecret: string,
  timeoutMs = 7000
): Promise<any> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  qs.set('recvWindow', '15000');
  qs.set('timestamp', String(Date.now()));
  const queryString = qs.toString();
  const signature = crypto.createHmac('sha256', apiSecret).update(queryString).digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${host}${endpoint}?${queryString}&signature=${signature}`, {
      method,
      signal: controller.signal,
      headers: {
        'X-MBX-APIKEY': apiKey,
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);

    const text = await resp.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }

    if (!resp.ok) {
      throw new BinanceHttpError(resp.status, json?.msg || text.slice(0, 200) || `HTTP ${resp.status}`, json?.code);
    }
    return json;
  } catch (err: any) {
    clearTimeout(timer);
    if (err instanceof BinanceHttpError) throw err;
    throw new BinanceHttpError(0, err?.message || 'Erro de conexão com a Binance');
  }
}

function signedBinanceGet(
  host: string,
  endpoint: string,
  params: Record<string, string | number>,
  apiKey: string,
  apiSecret: string,
  timeoutMs = 7000
): Promise<any> {
  return signedBinanceRequest('GET', host, endpoint, params, apiKey, apiSecret, timeoutMs);
}

function signedBinancePost(
  host: string,
  endpoint: string,
  params: Record<string, string | number>,
  apiKey: string,
  apiSecret: string,
  timeoutMs = 7000
): Promise<any> {
  return signedBinanceRequest('POST', host, endpoint, params, apiKey, apiSecret, timeoutMs);
}

async function resolveWorkingBinanceHost(apiKey: string, apiSecret: string): Promise<{ host: string; account: any }> {
  let saw451 = false;
  let lastAuthErr: BinanceHttpError | null = null;
  let lastErr: BinanceHttpError | null = null;

  for (const host of BINANCE_API_HOSTS) {
    try {
      const account = await signedBinanceGet(host, '/api/v3/account', { omitZeroBalances: 'true' }, apiKey, apiSecret, 6000);
      return { host, account };
    } catch (err: any) {
      if (err instanceof BinanceHttpError) {
        if (err.status === 451) {
          saw451 = true;
          continue;
        }
        // Invalid API key / signature / IP restriction -> fail fast without hammering all mirrors
        if (err.status === 401 || err.code === -2014 || err.code === -2015 || err.code === -1022) {
          lastAuthErr = err;
          break;
        }
        lastErr = err;
      }
    }
  }

  if (lastAuthErr) throw lastAuthErr;
  if (saw451) {
    throw new BinanceHttpError(
      451,
      'A Binance bloqueou a conexão (HTTP 451) porque o servidor atual está hospedado nos EUA (região Oregon no Render).'
    );
  }
  throw lastErr || new BinanceHttpError(500, 'Não foi possível conectar aos servidores da Binance.');
}

export function getBinanceServerStatus() {
  const configuredViaEnv = Boolean(process.env.BINANCE_API_KEY?.trim() && process.env.BINANCE_API_SECRET?.trim());
  const renderRegion = process.env.RENDER_REGION || process.env.REGION || '';
  return {
    configuredViaEnv,
    renderRegion: renderRegion || 'desconhecida',
  };
}

export async function syncBinanceAccount(options: {
  apiKey?: string;
  apiSecret?: string;
  includeStablecoins?: boolean;
  includeDust?: boolean;
}): Promise<BinanceSyncResponse> {
  const apiKey = (options.apiKey || process.env.BINANCE_API_KEY || '').trim();
  const apiSecret = (options.apiSecret || process.env.BINANCE_API_SECRET || '').trim();
  const includeStablecoins = options.includeStablecoins !== false;
  const includeDust = Boolean(options.includeDust);

  if (!apiKey || !apiSecret) {
    return {
      ok: false,
      errorCode: 'MISSING_KEYS',
      error:
        'Informe sua API Key e Secret Key (Somente Leitura) da Binance ou configure BINANCE_API_KEY e BINANCE_API_SECRET nas variáveis de ambiente do Render.',
    };
  }

  const warnings: string[] = [];

  try {
    // 1. Resolve working host & fetch Spot account + public live prices in parallel
    const [{ host, account }, publicTickers] = await Promise.all([
      resolveWorkingBinanceHost(apiKey, apiSecret),
      fetchBinancePublicTickers(),
    ]);

    const usdBrl = publicTickers.get('USDTBRL')?.price || 5.56;

    // 2. Optional security audit: warn if key has Withdrawals or Trading enabled
    try {
      const restrictions = await signedBinanceGet(host, '/sapi/v1/account/apiRestrictions', {}, apiKey, apiSecret, 4000);
      if (restrictions?.enableWithdrawals) {
        warnings.push('ATENÇÃO DE SEGURANÇA: sua chave Binance está com Saques habilitados! Desative Saques na Binance e deixe apenas "Habilitar Leitura".');
      } else if (restrictions?.enableSpotAndMarginTrading) {
        warnings.push('Recomendação: desative "Negociação Spot" na sua chave API da Binance e mantenha apenas "Habilitar Leitura".');
      }
    } catch {
      // non-fatal
    }

    // 3. Collect Spot balances + Simple Earn Flexible & Locked + Funding Wallet (Fundos)
    const spotMap = new Map<string, number>();
    const earnMap = new Map<string, number>();
    const fundingMap = new Map<string, number>();
    const rawBalances: any[] = Array.isArray(account?.balances) ? account.balances : [];

    for (const b of rawBalances) {
      const rawAsset = String(b.asset || '').trim().toUpperCase();
      const qty = (parseFloat(b.free) || 0) + (parseFloat(b.locked) || 0);
      if (qty <= 0) continue;

      if (rawAsset.startsWith('LD') && rawAsset.length >= 5) {
        const base = normalizeBinanceCoin(rawAsset);
        earnMap.set(base, (earnMap.get(base) || 0) + qty);
      } else {
        spotMap.set(rawAsset, (spotMap.get(rawAsset) || 0) + qty);
      }
    }

    // Also query Simple Earn Flexible & Locked + Funding Wallet (Fundos) in parallel (non-blocking)
    const [flexRes, lockedRes, fundingRes] = await Promise.allSettled([
      signedBinanceGet(host, '/sapi/v1/simple-earn/flexible/position', { size: 100 }, apiKey, apiSecret, 4500),
      signedBinanceGet(host, '/sapi/v1/simple-earn/locked/position', { size: 100 }, apiKey, apiSecret, 4500),
      signedBinancePost(host, '/sapi/v1/asset/get-funding-asset', {}, apiKey, apiSecret, 4500),
    ]);

    if (flexRes.status === 'fulfilled' && Array.isArray(flexRes.value?.rows)) {
      const apiFlex = new Map<string, number>();
      for (const r of flexRes.value.rows) {
        const coin = String(r.asset || '').trim().toUpperCase();
        const amt = parseFloat(r.totalAmount) || 0;
        if (coin && amt > 0) apiFlex.set(coin, (apiFlex.get(coin) || 0) + amt);
      }
      // Prefer official Simple Earn API amounts over LD* spot wrappers to avoid double counting
      for (const [coin, amt] of apiFlex.entries()) {
        earnMap.set(coin, amt);
      }
    }

    if (lockedRes.status === 'fulfilled' && Array.isArray(lockedRes.value?.rows)) {
      for (const r of lockedRes.value.rows) {
        const coin = String(r.asset || '').trim().toUpperCase();
        const amt = parseFloat(r.amount) || 0;
        if (coin && amt > 0) earnMap.set(coin, (earnMap.get(coin) || 0) + amt);
      }
    }

    const fundingFetchOk = fundingRes.status === 'fulfilled' && Array.isArray(fundingRes.value);
    if (fundingFetchOk) {
      for (const r of fundingRes.value) {
        const coin = String(r.asset || '').trim().toUpperCase();
        const amt =
          (parseFloat(r.free) || 0) +
          (parseFloat(r.locked) || 0) +
          (parseFloat(r.freeze) || 0) +
          (parseFloat(r.withdrawing) || 0);
        if (coin && amt > 0) fundingMap.set(coin, (fundingMap.get(coin) || 0) + amt);
      }
    }

    const allCoins = new Set<string>([...spotMap.keys(), ...earnMap.keys(), ...fundingMap.keys()]);
    const balances: BinanceSyncBalance[] = [];

    for (const coin of allCoins) {
      if (FIAT_CURRENCIES.has(coin)) continue;
      const isStablecoin = STABLECOINS.has(coin);
      if (isStablecoin && !includeStablecoins) continue;

      const spotQty = spotMap.get(coin) || 0;
      const earnQty = earnMap.get(coin) || 0;
      const fundingQty = fundingMap.get(coin) || 0;
      const totalQty = spotQty + earnQty + fundingQty;
      if (totalQty <= 1e-10) continue;

      const priceUSD = getCoinUsdPrice(coin, publicTickers, usdBrl);
      const valueUSD = totalQty * priceUSD;
      const minUsdThreshold = includeDust ? 0.001 : 0.5;
      if (priceUSD > 0 && valueUSD < minUsdThreshold) continue;

      balances.push({
        coin,
        spotQty,
        earnQty,
        fundingQty,
        totalQty: Number(totalQty.toFixed(8)),
        priceUSD: Number(priceUSD.toFixed(priceUSD < 1 ? 6 : 4)),
        valueUSD: Number(valueUSD.toFixed(2)),
        valueBRL: Number((valueUSD * usdBrl).toFixed(2)),
        isStablecoin,
      });
    }

    balances.sort((a, b) => b.valueUSD - a.valueUSD);

    // 4. Fetch real Spot trade history for active non-stablecoin assets (top 20 by value to stay fast)
    let trades: BinanceSyncTrade[] = [];
    const seenExtIds = new Set<string>();
    const stablecoinSpends: Array<{ coin: string; date: string; amount: number }> = [];
    const nonStableCoins = balances.filter((b) => !b.isStablecoin).slice(0, 20);
    const quoteCandidates = ['USDT', 'BRL', 'USDC', 'FDUSD', 'BTC'];

    const fetchCoinTrades = async (coin: string) => {
      const validPairs = quoteCandidates
        .map((q) => ({ pair: `${coin}${q}`, quote: q }))
        .filter((p) => publicTickers.size === 0 || publicTickers.has(p.pair));

      const pairResults = await Promise.allSettled(
        validPairs.map(async ({ pair, quote }) => {
          const list = await signedBinanceGet(host, '/api/v3/myTrades', { symbol: pair, limit: 500 }, apiKey, apiSecret, 5500);
          if (!Array.isArray(list)) return [];
          const out: BinanceSyncTrade[] = [];
          for (const t of list) {
            const qty = parseFloat(t.qty) || 0;
            const rawPrice = parseFloat(t.price) || 0;
            if (qty <= 0 || rawPrice <= 0) continue;

            const quotePriceUsd = getCoinUsdPrice(quote, publicTickers, usdBrl);
            const priceUSD = rawPrice * quotePriceUsd;
            if (priceUSD <= 0) continue;

            const commQty = parseFloat(t.commission) || 0;
            const commAsset = String(t.commissionAsset || quote).toUpperCase();
            const commPriceUsd = getCoinUsdPrice(commAsset, publicTickers, usdBrl);
            let finalQty = qty;
            let finalPriceUSD = priceUSD;
            let costsUSD = Number((commQty * commPriceUsd).toFixed(4));

            // When Binance deducts Spot buy fee directly in the bought coin (e.g. BTC),
            // reduce quantity to net received and fold fee into unit price so balance & cost stay exact.
            if (t.isBuyer && commAsset === coin && commQty > 0 && commQty < qty) {
              const totalPaidUSD = qty * priceUSD;
              finalQty = qty - commQty;
              finalPriceUSD = totalPaidUSD / finalQty;
              costsUSD = 0;
            }

            const dt = new Date(Number(t.time) || Date.now()).toISOString().slice(0, 10);

            if (t.isBuyer && STABLECOINS.has(quote) && !STABLECOINS.has(coin)) {
              const spentQuote = parseFloat(t.quoteQty) || qty * rawPrice;
              if (spentQuote > 0) {
                stablecoinSpends.push({ coin: quote, date: dt, amount: spentQuote });
              }
            }

            out.push({
              externalId: `bn_spot_${pair}_${t.id}`,
              coin,
              date: dt,
              type: t.isBuyer ? 'buy' : 'sell',
              quantity: Number(finalQty.toFixed(8)),
              priceUSD: Number(finalPriceUSD.toFixed(finalPriceUSD < 1 ? 6 : 4)),
              costsUSD,
              sourceLabel: 'Spot',
              pair,
            });
          }
          return out;
        })
      );

      const coinTrades: BinanceSyncTrade[] = [];
      for (const r of pairResults) {
        if (r.status === 'fulfilled') coinTrades.push(...r.value);
      }
      return coinTrades;
    };

    // Query in chunks of 4 coins to respect Binance rate limits
    let spotTradesCount = 0;
    for (let i = 0; i < nonStableCoins.length; i += 4) {
      const slice = nonStableCoins.slice(i, i + 4);
      const settled = await Promise.all(slice.map((b) => fetchCoinTrades(b.coin)));
      for (const arr of settled) {
        for (const tr of arr) {
          if (!seenExtIds.has(tr.externalId)) {
            seenExtIds.add(tr.externalId);
            trades.push(tr);
            spotTradesCount += 1;
          }
        }
      }
    }

    // 5. Fetch Binance Convert history (last 180 days in 30-day windows, non-blocking)
    let convertTradesCount = 0;
    const nowMs = Date.now();
    const convertWindows = [0, 1, 2, 3, 4, 5].map((w) => ({
      endTime: nowMs - w * 30 * 86_400_000,
      startTime: nowMs - (w + 1) * 30 * 86_400_000 + 1000,
    }));

    const convSettled = await Promise.allSettled(
      convertWindows.map((win) =>
        signedBinanceGet(
          host,
          '/sapi/v1/convert/tradeFlow',
          { startTime: win.startTime, endTime: win.endTime, limit: 200 },
          apiKey,
          apiSecret,
          4500
        )
      )
    );

    for (const r of convSettled) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value?.list)) continue;
      for (const item of r.value.list) {
        if (String(item.orderStatus || '').toUpperCase() !== 'SUCCESS') continue;
        const fromAsset = String(item.fromAsset || '').toUpperCase();
        const toAsset = String(item.toAsset || '').toUpperCase();
        const fromAmt = parseFloat(item.fromAmount) || 0;
        const toAmt = parseFloat(item.toAmount) || 0;
        if (fromAmt <= 0 || toAmt <= 0) continue;

        const dt = new Date(Number(item.createTime) || Date.now()).toISOString().slice(0, 10);
        const orderId = String(item.orderId || item.quoteId || `${dt}_${fromAsset}_${toAsset}_${toAmt}`);

        // Buy leg (toAsset) if crypto (non-fiat)
        if (!FIAT_CURRENCIES.has(toAsset) && (includeStablecoins || !STABLECOINS.has(toAsset))) {
          const fromUsd = fromAmt * getCoinUsdPrice(fromAsset, publicTickers, usdBrl);
          const unitUsd = fromUsd > 0 ? fromUsd / toAmt : getCoinUsdPrice(toAsset, publicTickers, usdBrl);
          const extId = `bn_conv_buy_${orderId}`;
          if (unitUsd > 0 && !seenExtIds.has(extId)) {
            seenExtIds.add(extId);
            trades.push({
              externalId: extId,
              coin: toAsset,
              date: dt,
              type: 'buy',
              quantity: Number(toAmt.toFixed(8)),
              priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
              costsUSD: 0,
              sourceLabel: 'Convert',
              pair: `${toAsset}/${fromAsset}`,
            });
            convertTradesCount += 1;
          }
        }

        // If converting stablecoin -> crypto (e.g. USDT -> BTC), record spend to neutralize bridge stablecoin buy
        if (STABLECOINS.has(fromAsset) && !FIAT_CURRENCIES.has(toAsset)) {
          stablecoinSpends.push({ coin: fromAsset, date: dt, amount: fromAmt });
        } else if (!FIAT_CURRENCIES.has(fromAsset) && (includeStablecoins || !STABLECOINS.has(fromAsset))) {
          const toUsd = toAmt * getCoinUsdPrice(toAsset, publicTickers, usdBrl);
          const unitUsd = toUsd > 0 ? toUsd / fromAmt : getCoinUsdPrice(fromAsset, publicTickers, usdBrl);
          const extId = `bn_conv_sell_${orderId}`;
          if (unitUsd > 0 && !seenExtIds.has(extId)) {
            seenExtIds.add(extId);
            trades.push({
              externalId: extId,
              coin: fromAsset,
              date: dt,
              type: 'sell',
              quantity: Number(fromAmt.toFixed(8)),
              priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
              costsUSD: 0,
              sourceLabel: 'Convert',
              pair: `${fromAsset}/${toAsset}`,
            });
            convertTradesCount += 1;
          }
        }
      }
    }

    // 6. Fetch Fiat Buy/Sell Orders (Pix/BRL -> Crypto, last 180 days, non-blocking)
    let fiatTradesCount = 0;
    const fiatSettled = await Promise.allSettled([
      signedBinanceGet(host, '/sapi/v1/fiat/payments', { transactionType: 0, beginTime: nowMs - 180 * 86_400_000, rows: 200 }, apiKey, apiSecret, 4500),
      signedBinanceGet(host, '/sapi/v1/fiat/payments', { transactionType: 1, beginTime: nowMs - 180 * 86_400_000, rows: 200 }, apiKey, apiSecret, 4500),
    ]);

    for (let idx = 0; idx < fiatSettled.length; idx++) {
      const r = fiatSettled[idx];
      if (r.status !== 'fulfilled' || !Array.isArray(r.value?.data)) continue;
      const isBuy = idx === 0;
      for (const item of r.value.data) {
        if (String(item.status || '').toLowerCase() !== 'completed') continue;
        const coin = String(item.cryptoCurrency || '').toUpperCase();
        const fiat = String(item.fiatCurrency || 'BRL').toUpperCase();
        const qty = parseFloat(item.obtainAmount) || 0;
        const fiatAmt = parseFloat(item.sourceAmount) || 0;
        if (!coin || qty <= 0 || fiatAmt <= 0) continue;
        if (STABLECOINS.has(coin) && !includeStablecoins) continue;

        const fiatRateUsd = getCoinUsdPrice(fiat, publicTickers, usdBrl);
        const totalUsd = fiatAmt * fiatRateUsd;
        const unitUsd = totalUsd / qty;
        const feeUsd = (parseFloat(item.totalFee) || 0) * fiatRateUsd;
        const dt = new Date(Number(item.createTime) || Date.now()).toISOString().slice(0, 10);
        const extId = `bn_fiat_${item.orderNo || `${dt}_${coin}_${qty}`}`;

        if (unitUsd > 0 && !seenExtIds.has(extId)) {
          seenExtIds.add(extId);
          trades.push({
            externalId: extId,
            coin,
            date: dt,
            type: isBuy ? 'buy' : 'sell',
            quantity: Number(qty.toFixed(8)),
            priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
            costsUSD: Number(feeUsd.toFixed(4)),
            sourceLabel: 'Fiat/Pix',
            pair: `${coin}/${fiat}`,
          });
          fiatTradesCount += 1;
        }
      }
    }

    // 6b. Neutralize bridge stablecoin purchases (e.g. Pix -> USDT -> BTC) and reconcile against live balances
    // so intermediate stablecoins converted into crypto never count as a 2nd purchase.
    trades.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1));
    let filteredBridgeCount = 0;

    if (stablecoinSpends.length > 0) {
      const sortedSpends = stablecoinSpends.slice().sort((a, b) => a.date.localeCompare(b.date));
      for (const spend of sortedSpends) {
        let remaining = spend.amount;
        for (const tr of trades) {
          if (remaining <= 1e-6) break;
          if (tr.type !== 'buy' || tr.coin !== spend.coin || tr.quantity <= 0) continue;
          const used = Math.min(tr.quantity, remaining);
          const prevQty = tr.quantity;
          tr.quantity = Number((tr.quantity - used).toFixed(8));
          if (prevQty > 0 && tr.costsUSD > 0) {
            tr.costsUSD = Number((tr.costsUSD * (tr.quantity / prevQty)).toFixed(4));
          }
          remaining -= used;
        }
      }
    }

    const activeBalanceByCoin = new Map(balances.map((b) => [b.coin, b.totalQty]));
    const minStableQty = includeDust ? 0.0005 : 0.5;
    trades = trades.filter((tr) => {
      if (!STABLECOINS.has(tr.coin)) return true;
      const liveQty = activeBalanceByCoin.get(tr.coin) || 0;
      // If user does not actually hold this stablecoin in Binance anymore, drop bridge trades completely
      if (!includeStablecoins || liveQty < minStableQty) {
        filteredBridgeCount += 1;
        return false;
      }
      if (tr.type === 'buy' && tr.quantity * tr.priceUSD < minStableQty) {
        filteredBridgeCount += 1;
        return false;
      }
      return true;
    });

    // For stablecoins that ARE still held, ensure net buys don't exceed actual live balance
    for (const bal of balances) {
      if (!bal.isStablecoin) continue;
      const net = trades
        .filter((t) => t.coin === bal.coin)
        .reduce((s, t) => s + (t.type === 'buy' ? t.quantity : -t.quantity), 0);
      let excess = net - bal.totalQty;
      if (excess > Math.max(1e-6, minStableQty * 0.1)) {
        for (const tr of trades) {
          if (excess <= 1e-7) break;
          if (tr.coin !== bal.coin || tr.type !== 'buy' || tr.quantity <= 0) continue;
          const trim = Math.min(tr.quantity, excess);
          tr.quantity = Number((tr.quantity - trim).toFixed(8));
          excess -= trim;
        }
        trades = trades.filter((tr) => !(tr.coin === bal.coin && tr.type === 'buy' && tr.quantity < minStableQty));
      }
    }

    if (filteredBridgeCount > 0) {
      warnings.push(
        `${filteredBridgeCount} operação(ões) intermediária(s) de dólar/stablecoin convertida(s) em cripto foi(ram) filtrada(s) automaticamente para evitar compra duplicada.`
      );
    }

    // 6c. Cross-endpoint dedupe: Binance can occasionally surface the same purchase in both
    // Fiat/Pix and Convert/Spot (different order IDs, same coin/type/qty on the same date).
    // Never drop distinct Spot vs Convert orders — only deduplicate when one leg is Fiat/Pix.
    const sourcePriority: Record<string, number> = { Spot: 3, Convert: 2, 'Fiat/Pix': 1, 'Saldo Inicial': 0 };
    const dateDiffDays = (a: string, b: string) => {
      const ta = Date.parse(a.slice(0, 10) + 'T00:00:00Z');
      const tb = Date.parse(b.slice(0, 10) + 'T00:00:00Z');
      return Number.isNaN(ta) || Number.isNaN(tb) ? 99 : Math.abs(ta - tb) / 86_400_000;
    };
    const prioritized = trades
      .slice()
      .sort((a, b) => (sourcePriority[b.sourceLabel] || 0) - (sourcePriority[a.sourceLabel] || 0));
    const dedupedCrossEndpoint: BinanceSyncTrade[] = [];
    let crossEndpointDupes = 0;
    for (const tr of prioritized) {
      const duplicateOfHigher =
        tr.sourceLabel === 'Fiat/Pix' &&
        dedupedCrossEndpoint.some(
          (kept) =>
            kept.coin === tr.coin &&
            kept.type === tr.type &&
            kept.sourceLabel !== tr.sourceLabel &&
            dateDiffDays(kept.date, tr.date) <= 1 &&
            Math.abs(kept.quantity - tr.quantity) <= Math.max(1e-7, Math.max(kept.quantity, tr.quantity) * 0.01)
        );
      if (duplicateOfHigher) {
        crossEndpointDupes += 1;
        continue;
      }
      dedupedCrossEndpoint.push(tr);
    }
    trades = dedupedCrossEndpoint;
    if (crossEndpointDupes > 0) {
      warnings.push(
        `${crossEndpointDupes} operação(ões) repetida(s) entre endpoints da Binance (Pix/Convert/Spot) foi(ram) consolidada(s) automaticamente.`
      );
    }

    // 7. Reconcile trade history against exact live Binance balances (Spot + Earn + Fundos)
    //    using the EXACT same chronological clamped replay as InvestDash's computeConsolidatedPositions
    //    so imported quantities ALWAYS match what is shown in the Binance preview & app.
    const sortChrono = (a: BinanceSyncTrade, b: BinanceSyncTrade) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      return a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1;
    };
    trades.sort(sortChrono);

    // 7a. Sanitize orphan sells (sells whose underlying buy happened >180d ago / outside API window).
    // Without this, an early sell with runningQty=0 caused algebraic net to go negative, prompting Step 7
    // to append a "Saldo Inicial" BUY dated TODAY (after the sell), which computeConsolidatedPositions
    // then double-counted because the early sell clamped at 0!
    const runningByCoin = new Map<string, number>();
    let droppedOrphanSells = 0;
    for (const tr of trades) {
      const cur = runningByCoin.get(tr.coin) || 0;
      if (tr.type === 'buy') {
        runningByCoin.set(tr.coin, cur + tr.quantity);
      } else {
        const matched = Math.min(cur, tr.quantity);
        if (matched < tr.quantity - 1e-9) {
          const prevQty = tr.quantity;
          tr.quantity = Number(matched.toFixed(8));
          if (prevQty > 0 && tr.costsUSD > 0) {
            tr.costsUSD = Number((tr.costsUSD * (tr.quantity / prevQty)).toFixed(4));
          }
          droppedOrphanSells += 1;
        }
        runningByCoin.set(tr.coin, Math.max(0, cur - matched));
      }
    }
    trades = trades.filter((tr) => tr.quantity > 1e-9);

    const today = new Date().toISOString().slice(0, 10);
    const computeClampedQty = (coin: string) => {
      const coinTxs = trades.filter((t) => t.coin === coin).sort(sortChrono);
      let q = 0;
      for (const t of coinTxs) {
        if (t.type === 'buy') q += t.quantity;
        else q = Math.max(0, q - t.quantity);
      }
      return q;
    };

    let snapshotAdjustmentsCount = 0;
    let trimmedExcessCount = 0;
    const balanceCoinSet = new Set(balances.map((b) => b.coin));

    for (const bal of balances) {
      const covered = computeClampedQty(bal.coin);
      const diffQty = bal.totalQty - covered;
      const tol = Math.max(1e-8, bal.totalQty * 0.002);

      if (diffQty > tol && bal.priceUSD > 0) {
        // Live balance exceeds fetched trades (e.g. old deposit, transfer in, Earn rewards, dust)
        trades.push({
          externalId: `bn_snap_${bal.coin}_${bal.totalQty.toFixed(6)}`,
          coin: bal.coin,
          date: today,
          type: 'buy',
          quantity: Number(diffQty.toFixed(8)),
          priceUSD: bal.priceUSD,
          costsUSD: 0,
          sourceLabel: 'Saldo Inicial',
          isSnapshotFallback: true,
        });
        snapshotAdjustmentsCount += 1;
      } else if (-diffQty > tol && bal.priceUSD > 0) {
        // Fetched trades exceed live balance (e.g. withdrawal/P2P/old sell outside 180-day window or duplicate order).
        // Trim excess buy quantities FIFO (oldest first after last sell) so imported qty === bal.totalQty cleanly.
        let excess = -diffQty;
        const coinIndices: number[] = [];
        let lastSellPos = -1;
        for (let i = 0; i < trades.length; i++) {
          if (trades[i].coin === bal.coin) {
            coinIndices.push(i);
            if (trades[i].type === 'sell') lastSellPos = i;
          }
        }

        // 1st pass: trim buys after the last sell (oldest first — FIFO)
        for (const idx of coinIndices) {
          if (excess <= 1e-8) break;
          if (idx <= lastSellPos) continue;
          const tr = trades[idx];
          if (tr.type !== 'buy' || tr.quantity <= 0) continue;
          const trim = Math.min(tr.quantity, excess);
          const prevQty = tr.quantity;
          tr.quantity = Number((tr.quantity - trim).toFixed(8));
          if (prevQty > 0 && tr.costsUSD > 0) {
            tr.costsUSD = Number((tr.costsUSD * (tr.quantity / prevQty)).toFixed(4));
          }
          excess -= trim;
          trimmedExcessCount += 1;
        }

        // 2nd pass: if excess still remains (buys happened before sells), emit a cost-neutral sell at weighted avg buy price
        const remainingExcess = computeClampedQty(bal.coin) - bal.totalQty;
        if (remainingExcess > tol) {
          let totalBuyQty = 0;
          let totalBuyCost = 0;
          for (const idx of coinIndices) {
            const tr = trades[idx];
            if (tr.type === 'buy' && tr.quantity > 0) {
              totalBuyQty += tr.quantity;
              totalBuyCost += tr.quantity * tr.priceUSD;
            }
          }
          const avgBuyUsd = totalBuyQty > 0 ? totalBuyCost / totalBuyQty : bal.priceUSD;
          trades.push({
            externalId: `bn_adj_out_${bal.coin}_${bal.totalQty.toFixed(6)}`,
            coin: bal.coin,
            date: today,
            type: 'sell',
            quantity: Number(remainingExcess.toFixed(8)),
            priceUSD: Number(avgBuyUsd.toFixed(avgBuyUsd < 1 ? 6 : 4)),
            costsUSD: 0,
            sourceLabel: 'Saldo Inicial',
            isSnapshotFallback: true,
          });
          snapshotAdjustmentsCount += 1;
        }
      }
    }

    // Remove zeroed-out buys from FIFO trimming
    trades = trades.filter((tr) => tr.quantity > 1e-9);

    // For coins NOT present in live balances (balance === 0), remove leftover buys/sells
    // from partial 180-day Convert/Fiat history so zero-balance coins don't appear as phantom positions.
    const seenNonBalanceCoins = new Set(trades.map((t) => t.coin).filter((c) => !balanceCoinSet.has(c)));
    for (const coin of seenNonBalanceCoins) {
      const clampedQty = computeClampedQty(coin);
      if (clampedQty <= 1e-8) continue;
      let rem = clampedQty;
      for (let i = trades.length - 1; i >= 0; i--) {
        if (rem <= 1e-8) break;
        const tr = trades[i];
        if (tr.coin !== coin || tr.type !== 'buy' || tr.quantity <= 0) continue;
        const trim = Math.min(tr.quantity, rem);
        tr.quantity = Number((tr.quantity - trim).toFixed(8));
        rem -= trim;
      }
    }
    trades = trades.filter((tr) => tr.quantity > 1e-9);

    if (droppedOrphanSells > 0 || trimmedExcessCount > 0) {
      warnings.push(
        `Histórico reconciliado cronologicamente com o saldo real da Binance (${
          droppedOrphanSells > 0 ? `${droppedOrphanSells} venda(s) antiga(s) sem compra na janela de 180d ignorada(s)` : ''
        }${droppedOrphanSells > 0 && trimmedExcessCount > 0 ? ' · ' : ''}${
          trimmedExcessCount > 0 ? `${trimmedExcessCount} compra(s) excedente(s) ajustada(s)` : ''
        }).`
      );
    }

    // Sort chronologically (oldest first, buys before sells on same day)
    trades.sort(sortChrono);

    const totalValueUSD = Number(balances.reduce((s, b) => s + b.valueUSD, 0).toFixed(2));
    return {
      ok: true,
      usdBrl: Number(usdBrl.toFixed(4)),
      balances,
      trades,
      warnings,
      summary: {
        activeCoins: balances.length,
        totalValueUSD,
        totalValueBRL: Number((totalValueUSD * usdBrl).toFixed(2)),
        spotTradesCount,
        convertTradesCount,
        fiatTradesCount,
        snapshotAdjustmentsCount,
      },
    };
  } catch (err: any) {
    if (err instanceof BinanceHttpError) {
      if (err.status === 451) {
        return {
          ok: false,
          errorCode: 'GEO_RESTRICTED_451',
          error:
            'A Binance bloqueou a conexão (HTTP 451) porque o servidor no Render está na região Oregon (EUA). Altere a região do Render para Frankfurt (EU) ou utilize a aba "Planilha Binance (CSV/Excel)" ao lado, que funciona imediatamente em qualquer região.',
        };
      }
      if (err.status === 401 || err.code === -2014 || err.code === -2015 || err.code === -1022) {
        return {
          ok: false,
          errorCode: 'INVALID_KEY',
          error: `Chave API ou Secret inválida/bloqueada pela Binance (${err.message}). Confira se "Habilitar Leitura" está ativo e sem restrição de IP conflitante.`,
        };
      }
      return {
        ok: false,
        errorCode: 'API_ERROR',
        error: `Erro da API Binance (${err.status}): ${err.message}`,
      };
    }
    return {
      ok: false,
      errorCode: 'API_ERROR',
      error: err?.message || 'Erro inesperado ao sincronizar com a Binance.',
    };
  }
}
