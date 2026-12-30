export interface ParsedBinanceTrade {
  externalId: string;
  coin: string;
  date: string; // YYYY-MM-DD
  type: 'buy' | 'sell';
  quantity: number;
  priceUSD: number;
  costsUSD: number;
  sourceLabel: 'Spot' | 'Convert' | 'Fiat/Pix' | 'Extrato' | 'Saldo Inicial';
  pair?: string;
  isSnapshotFallback?: boolean;
}

export interface BinanceParseSummary {
  format: 'spot-trades' | 'all-statements' | 'convert' | 'fiat-orders' | 'unknown';
  trades: ParsedBinanceTrade[];
  skippedRows: number;
  filteredBridgeCount?: number;
}

const KNOWN_QUOTES = ['FDUSD', 'USDT', 'USDC', 'BUSD', 'TUSD', 'USDP', 'USDE', 'BRL', 'EUR', 'USD', 'BTC', 'ETH', 'BNB'];
const STABLECOINS = new Set(['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'DAI', 'USDP', 'USDE', 'RLUSD', 'PYUSD']);
const FIAT_COINS = new Set(['BRL', 'USD', 'EUR', 'GBP', 'AUD', 'TRY', 'ARS', 'MXN']);

interface StablecoinSpend {
  coin: string;
  date: string;
  amount: number;
}

function addOneDayISO(iso: string): string {
  const dt = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Cancels or trims intermediate stablecoin BUY trades (e.g. BRL -> USDT)
 * that were subsequently spent to buy/convert into another crypto (e.g. USDT -> BTC),
 * so the user doesn't end up with 2 purchases when they only kept the final crypto.
 */
function neutralizeBridgeStablecoins(
  trades: ParsedBinanceTrade[],
  spends: StablecoinSpend[]
): { trades: ParsedBinanceTrade[]; filteredBridgeCount: number } {
  if (spends.length === 0) return { trades, filteredBridgeCount: 0 };

  const working = trades.map((t) => ({ ...t }));
  const sortedSpends = spends
    .filter((s) => STABLECOINS.has(s.coin) && s.amount > 0)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  let filteredBridgeCount = 0;

  for (const spend of sortedSpends) {
    let remaining = spend.amount;
    const maxDate = addOneDayISO(spend.date);

    // Pass 1: match stablecoin buys on or before spend date (+1 day timezone tolerance)
    for (const tr of working) {
      if (remaining <= 1e-6) break;
      if (tr.type !== 'buy' || tr.coin !== spend.coin || tr.quantity <= 0) continue;
      if (tr.date > maxDate) continue;

      const used = Math.min(tr.quantity, remaining);
      const prevQty = tr.quantity;
      tr.quantity = Number((tr.quantity - used).toFixed(8));
      if (prevQty > 0 && tr.costsUSD > 0) {
        tr.costsUSD = Number((tr.costsUSD * (tr.quantity / prevQty)).toFixed(4));
      }
      remaining -= used;
    }

    // Pass 2: if still unconsumed (e.g. timestamp ordering quirk), consume remaining buys of same stablecoin
    if (remaining > 0.5) {
      for (const tr of working) {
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

  const finalTrades: ParsedBinanceTrade[] = [];
  for (const tr of working) {
    if (STABLECOINS.has(tr.coin) && tr.type === 'buy' && tr.quantity * tr.priceUSD < 0.5) {
      filteredBridgeCount += 1;
      continue;
    }
    finalTrades.push(tr);
  }

  return { trades: finalTrades, filteredBridgeCount };
}

function normHeader(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function getField(row: Record<string, any>, aliases: string[]): any {
  for (const k of aliases) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
  }
  const map = new Map<string, any>();
  for (const [k, v] of Object.entries(row)) map.set(normHeader(k), v);
  for (const k of aliases) {
    const v = map.get(normHeader(k));
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return undefined;
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val || '')
    .trim()
    .replace(/[^\d.,-]/g, '');
  if (!s || s === '-') return 0;
  // Detect Brazilian vs US decimal separators
  const normalized =
    s.includes(',') && s.includes('.')
      ? s.lastIndexOf(',') > s.lastIndexOf('.')
        ? s.replace(/\./g, '').replace(',', '.')
        : s.replace(/,/g, '')
      : s.includes(',')
      ? s.replace(',', '.')
      : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Parses Binance values that embed the coin unit, e.g. "0.00250000BTC", "150.50 USDT", "-500.00 BRL".
 */
function parseQtyAndCoin(raw: unknown): { value: number; coin: string } {
  if (typeof raw === 'number') return { value: Number.isFinite(raw) ? raw : 0, coin: '' };
  const str = String(raw || '').trim();
  const match = str.match(/^(-?[\d.,\s]+)\s*([A-Za-z0-9]+)?$/);
  if (match) {
    return {
      value: parseNumber(match[1]),
      coin: (match[2] || '').trim().toUpperCase(),
    };
  }
  const coinMatch = str.match(/([A-Za-z]{2,10})$/);
  return {
    value: parseNumber(str),
    coin: coinMatch ? coinMatch[1].toUpperCase() : '',
  };
}

function parseDateISO(raw: unknown): string {
  if (typeof raw === 'number' && raw > 20000) {
    const utcDays = Math.floor(raw - 25569);
    return new Date(utcDays * 86_400_000).toISOString().slice(0, 10);
  }
  const str = String(raw || '').trim();
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function splitBinancePair(rawPair: string): { base: string; quote: string } | null {
  const clean = rawPair.trim().toUpperCase();
  if (!clean) return null;
  if (clean.includes('/')) {
    const [base, quote] = clean.split('/');
    if (base && quote) return { base: base.trim(), quote: quote.trim() };
  }
  if (clean.includes('-')) {
    const [base, quote] = clean.split('-');
    if (base && quote) return { base: base.trim(), quote: quote.trim() };
  }
  for (const quote of KNOWN_QUOTES) {
    if (clean.endsWith(quote) && clean.length > quote.length) {
      return { base: clean.slice(0, clean.length - quote.length), quote };
    }
  }
  return null;
}

function quoteToUsdRate(quote: string, usdBrl: number, liveQuotes?: Record<string, { price?: number }>): number {
  const q = quote.toUpperCase();
  if (STABLECOINS.has(q) || q === 'USD') return 1;
  if (q === 'BRL') return usdBrl > 0 ? 1 / usdBrl : 0.18;
  if (q === 'EUR') return 1.08;
  const live = liveQuotes?.[q]?.price;
  if (live && live > 0) return live;
  return 0;
}

/**
 * Quickly detects whether a parsed CSV/Excel row array came from Binance.
 */
export function isBinanceSpreadsheet(rows: any[]): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const sampleKeys = Object.keys(rows[0] || {}).map(normHeader);
  const keySet = new Set(sampleKeys);

  // Format 1: Generate All Statements ("User_ID", "UTC_Time", "Account", "Operation", "Coin", "Change")
  if (keySet.has('utc_time') && keySet.has('operation') && keySet.has('coin') && keySet.has('change')) {
    return true;
  }
  // Format 2: Spot Trade History ("Date(UTC)", "Pair"/"Market", "Side"/"Type", "Price", "Executed")
  if (
    (keySet.has('date(utc)') || keySet.has('data(utc)')) &&
    (keySet.has('pair') || keySet.has('market') || keySet.has('par')) &&
    (keySet.has('executed') || keySet.has('executado') || keySet.has('side') || keySet.has('from'))
  ) {
    return true;
  }
  // Format 3: Convert History ("Date(UTC)", "From", "To", "Price")
  if ((keySet.has('date(utc)') || keySet.has('data(utc)')) && keySet.has('from') && keySet.has('to')) {
    return true;
  }
  // Format 4: Fiat Buy/Sell History ("Order ID", "Date(UTC)", "Final Amount")
  if (
    (keySet.has('order id') || keySet.has('order no')) &&
    (keySet.has('final amount') || keySet.has('crypto amount')) &&
    (keySet.has('date(utc)') || keySet.has('create time'))
  ) {
    return true;
  }
  return false;
}

export function parseBinanceSpreadsheet(
  rows: any[],
  usdBrl: number,
  options?: {
    includeStablecoins?: boolean;
    liveQuotes?: Record<string, { price?: number }>;
  }
): BinanceParseSummary {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { format: 'unknown', trades: [], skippedRows: 0 };
  }

  const includeStablecoins = options?.includeStablecoins !== false;
  const liveQuotes = options?.liveQuotes;
  const sampleKeys = new Set(Object.keys(rows[0] || {}).map(normHeader));

  // -------------------------------------------------------------------------
  // Format A: Binance "Generate All Statements" (UTC_Time, Account, Operation, Coin, Change)
  // -------------------------------------------------------------------------
  if (sampleKeys.has('utc_time') && sampleKeys.has('operation') && sampleKeys.has('coin') && sampleKeys.has('change')) {
    const groups = new Map<string, Array<{ op: string; coin: string; change: number; dt: string; rawTime: string }>>();
    let skippedRows = 0;

    for (const row of rows) {
      const rawTime = String(getField(row, ['UTC_Time', 'Time']) || '').trim();
      const op = String(getField(row, ['Operation']) || '').trim();
      const coin = String(getField(row, ['Coin', 'Asset']) || '').trim().toUpperCase();
      const change = parseNumber(getField(row, ['Change', 'Amount']));
      if (!rawTime || !coin || change === 0) {
        skippedRows += 1;
        continue;
      }
      // Normalize timestamp to second precision so spend/buy/fee legs group together
      const timeKey = rawTime.slice(0, 19);
      const arr = groups.get(timeKey) || [];
      arr.push({ op, coin, change, dt: parseDateISO(rawTime), rawTime });
      groups.set(timeKey, arr);
    }

    const trades: ParsedBinanceTrade[] = [];
    const stablecoinSpends: StablecoinSpend[] = [];
    for (const [timeKey, legs] of groups.entries()) {
      const opNorms = legs.map((l) => l.op.toLowerCase());
      const isTradeGroup = opNorms.some(
        (o) =>
          o.includes('buy') ||
          o.includes('sell') ||
          o.includes('transaction') ||
          o.includes('convert') ||
          o.includes('small assets')
      );

      if (!isTradeGroup) {
        skippedRows += legs.length;
        continue;
      }

      // Separate fees from main buy/sell legs
      const feeLegs = legs.filter((l) => l.op.toLowerCase().includes('fee') || l.op.toLowerCase().includes('commission'));
      const mainLegs = legs.filter((l) => !l.op.toLowerCase().includes('fee') && !l.op.toLowerCase().includes('commission'));
      const inflows = mainLegs.filter((l) => l.change > 0);
      const outflows = mainLegs.filter((l) => l.change < 0);

      const totalFeeUsd = feeLegs.reduce((sum, f) => {
        const rate = quoteToUsdRate(f.coin, usdBrl, liveQuotes);
        return sum + Math.abs(f.change) * rate;
      }, 0);

      // Estimate total USD value of the swap from any fiat/stablecoin/known-price leg
      let swapValueUsd = 0;
      for (const l of [...outflows, ...inflows]) {
        const r = quoteToUsdRate(l.coin, usdBrl, liveQuotes);
        if (r > 0) {
          swapValueUsd = Math.abs(l.change) * r;
          break;
        }
      }

      // Record inflows as buys for non-fiat crypto assets
      for (const inf of inflows) {
        if (FIAT_COINS.has(inf.coin)) continue;
        if (STABLECOINS.has(inf.coin) && !includeStablecoins) continue;
        const unitUsd =
          swapValueUsd > 0 ? swapValueUsd / inf.change : quoteToUsdRate(inf.coin, usdBrl, liveQuotes);
        if (unitUsd <= 0) continue;
        trades.push({
          externalId: `bn_stmt_${timeKey}_buy_${inf.coin}_${inf.change.toFixed(6)}`,
          coin: inf.coin,
          date: inf.dt,
          type: 'buy',
          quantity: Number(inf.change.toFixed(8)),
          priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
          costsUSD: Number(totalFeeUsd.toFixed(4)),
          sourceLabel: 'Extrato',
        });
      }

      // Record outflows as sells for non-fiat crypto assets (tracking stablecoin bridge spends to neutralize prior USDT/USDC buys)
      const boughtCrypto = inflows.some((i) => !FIAT_COINS.has(i.coin) && !STABLECOINS.has(i.coin));
      for (const out of outflows) {
        if (FIAT_COINS.has(out.coin)) continue;
        const qty = Math.abs(out.change);
        if (STABLECOINS.has(out.coin) && boughtCrypto) {
          stablecoinSpends.push({ coin: out.coin, date: out.dt, amount: qty });
          continue;
        }
        if (STABLECOINS.has(out.coin) && !includeStablecoins) continue;
        const unitUsd = swapValueUsd > 0 ? swapValueUsd / qty : quoteToUsdRate(out.coin, usdBrl, liveQuotes);
        if (unitUsd <= 0) continue;
        trades.push({
          externalId: `bn_stmt_${timeKey}_sell_${out.coin}_${qty.toFixed(6)}`,
          coin: out.coin,
          date: out.dt,
          type: 'sell',
          quantity: Number(qty.toFixed(8)),
          priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
          costsUSD: Number((inflows.length === 0 ? totalFeeUsd : 0).toFixed(4)),
          sourceLabel: 'Extrato',
        });
      }
    }

    trades.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1));
    const neutralized = neutralizeBridgeStablecoins(trades, stablecoinSpends);
    return {
      format: 'all-statements',
      trades: neutralized.trades,
      skippedRows,
      filteredBridgeCount: neutralized.filteredBridgeCount,
    };
  }

  // -------------------------------------------------------------------------
  // Format B: Binance Convert History ("Date(UTC)", "From", "To", "Price")
  // -------------------------------------------------------------------------
  if ((sampleKeys.has('date(utc)') || sampleKeys.has('data(utc)')) && sampleKeys.has('from') && sampleKeys.has('to')) {
    const trades: ParsedBinanceTrade[] = [];
    const stablecoinSpends: StablecoinSpend[] = [];
    let skippedRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const status = String(getField(row, ['Status']) || 'Successful').toLowerCase();
      if (status && !status.includes('succ') && !status.includes('comp') && !status.includes('conclu')) {
        skippedRows += 1;
        continue;
      }
      const dt = parseDateISO(getField(row, ['Date(UTC)', 'Data(UTC)', 'Date']));
      const fromParsed = parseQtyAndCoin(getField(row, ['From', 'De', 'Sell']));
      const toParsed = parseQtyAndCoin(getField(row, ['To', 'Para', 'Buy']));
      if (fromParsed.value <= 0 || toParsed.value <= 0 || !toParsed.coin) {
        skippedRows += 1;
        continue;
      }

      const fromRate = quoteToUsdRate(fromParsed.coin, usdBrl, liveQuotes);
      const toRate = quoteToUsdRate(toParsed.coin, usdBrl, liveQuotes);
      const totalUsd = fromRate > 0 ? fromParsed.value * fromRate : toParsed.value * toRate;
      const rawTime = String(getField(row, ['Date(UTC)', 'Data(UTC)', 'Date']) || i);

      if (!FIAT_COINS.has(toParsed.coin) && (includeStablecoins || !STABLECOINS.has(toParsed.coin))) {
        const unitUsd = totalUsd > 0 ? totalUsd / toParsed.value : toRate;
        if (unitUsd > 0) {
          trades.push({
            externalId: `bn_conv_csv_${rawTime}_buy_${toParsed.coin}_${toParsed.value}`,
            coin: toParsed.coin,
            date: dt,
            type: 'buy',
            quantity: Number(toParsed.value.toFixed(8)),
            priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
            costsUSD: 0,
            sourceLabel: 'Convert',
            pair: `${toParsed.coin}/${fromParsed.coin}`,
          });
        }
      }

      if (fromParsed.coin && STABLECOINS.has(fromParsed.coin) && !FIAT_COINS.has(toParsed.coin)) {
        // Stablecoin spent to convert into BTC/crypto -> neutralize earlier stablecoin purchase
        stablecoinSpends.push({ coin: fromParsed.coin, date: dt, amount: fromParsed.value });
      } else if (
        fromParsed.coin &&
        !FIAT_COINS.has(fromParsed.coin) &&
        !STABLECOINS.has(fromParsed.coin)
      ) {
        const unitUsd = totalUsd > 0 ? totalUsd / fromParsed.value : fromRate;
        if (unitUsd > 0) {
          trades.push({
            externalId: `bn_conv_csv_${rawTime}_sell_${fromParsed.coin}_${fromParsed.value}`,
            coin: fromParsed.coin,
            date: dt,
            type: 'sell',
            quantity: Number(fromParsed.value.toFixed(8)),
            priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
            costsUSD: 0,
            sourceLabel: 'Convert',
            pair: `${fromParsed.coin}/${toParsed.coin}`,
          });
        }
      }
    }

    trades.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1));
    const neutralized = neutralizeBridgeStablecoins(trades, stablecoinSpends);
    return {
      format: 'convert',
      trades: neutralized.trades,
      skippedRows,
      filteredBridgeCount: neutralized.filteredBridgeCount,
    };
  }

  // -------------------------------------------------------------------------
  // Format C: Binance Spot Trade History ("Date(UTC)", "Pair"/"Market", "Side"/"Type", "Price", "Executed", "Amount", "Fee")
  // -------------------------------------------------------------------------
  if (
    (sampleKeys.has('pair') || sampleKeys.has('market') || sampleKeys.has('par')) &&
    (sampleKeys.has('price') || sampleKeys.has('preco'))
  ) {
    const trades: ParsedBinanceTrade[] = [];
    const stablecoinSpends: StablecoinSpend[] = [];
    let skippedRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rawPair = String(getField(row, ['Pair', 'Market', 'Par']) || '').trim();
      const split = splitBinancePair(rawPair);
      if (!split) {
        skippedRows += 1;
        continue;
      }

      const rawSide = normHeader(String(getField(row, ['Side', 'Type', 'Tipo', 'Lado']) || 'buy'));
      const isSell = rawSide.includes('sell') || rawSide.includes('vend');
      const txType: 'buy' | 'sell' = isSell ? 'sell' : 'buy';

      const rawTime = String(getField(row, ['Date(UTC)', 'Data(UTC)', 'Date', 'Data']) || '');
      const dt = parseDateISO(rawTime);
      const execParsed = parseQtyAndCoin(getField(row, ['Executed', 'Executado', 'Amount', 'Quantity', 'Quantidade']));
      const totalParsed = parseQtyAndCoin(getField(row, ['Amount', 'Total', 'Valor']));
      const feeParsed = parseQtyAndCoin(getField(row, ['Fee', 'Taxa', 'Comissao']));
      const rawPrice = parseNumber(getField(row, ['Price', 'Preco', 'Preço']));

      const qty = execParsed.value;
      if (qty <= 0) {
        skippedRows += 1;
        continue;
      }

      const quote = totalParsed.coin || split.quote;
      const base = execParsed.coin || split.base;
      if (FIAT_COINS.has(base) || (STABLECOINS.has(base) && !includeStablecoins)) {
        skippedRows += 1;
        continue;
      }

      const quoteRateUsd = quoteToUsdRate(quote, usdBrl, liveQuotes);
      let priceUSD = rawPrice > 0 && quoteRateUsd > 0 ? rawPrice * quoteRateUsd : 0;
      if (priceUSD <= 0 && totalParsed.value > 0 && quoteRateUsd > 0) {
        priceUSD = (totalParsed.value * quoteRateUsd) / qty;
      }
      if (priceUSD <= 0) {
        skippedRows += 1;
        continue;
      }

      const feeCoin = feeParsed.coin || quote;
      const feeRateUsd = feeCoin === base ? priceUSD : quoteToUsdRate(feeCoin, usdBrl, liveQuotes);
      const costsUSD = Number((Math.abs(feeParsed.value) * feeRateUsd).toFixed(4));

      // Buying crypto using a stablecoin quote (e.g. BUY BTCUSDT) spends that stablecoin
      if (txType === 'buy' && STABLECOINS.has(quote) && !STABLECOINS.has(base)) {
        const spentQuote = totalParsed.value > 0 ? totalParsed.value : qty * (rawPrice > 0 ? rawPrice : priceUSD);
        if (spentQuote > 0) {
          stablecoinSpends.push({ coin: quote, date: dt, amount: spentQuote });
        }
      }

      trades.push({
        externalId: `bn_csv_${rawTime || i}_${rawPair}_${txType}_${qty.toFixed(6)}_${priceUSD.toFixed(4)}`,
        coin: base,
        date: dt,
        type: txType,
        quantity: Number(qty.toFixed(8)),
        priceUSD: Number(priceUSD.toFixed(priceUSD < 1 ? 6 : 4)),
        costsUSD,
        sourceLabel: 'Spot',
        pair: rawPair,
      });
    }

    trades.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1));
    const neutralized = neutralizeBridgeStablecoins(trades, stablecoinSpends);
    return {
      format: 'spot-trades',
      trades: neutralized.trades,
      skippedRows,
      filteredBridgeCount: neutralized.filteredBridgeCount,
    };
  }

  // -------------------------------------------------------------------------
  // Format D: Binance Fiat Buy/Sell History ("Order ID", "Date(UTC)", "Amount", "Price", "Final Amount", "Status")
  // -------------------------------------------------------------------------
  if (sampleKeys.has('final amount') || sampleKeys.has('crypto amount')) {
    const trades: ParsedBinanceTrade[] = [];
    let skippedRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const status = String(getField(row, ['Status']) || 'Completed').toLowerCase();
      if (status && !status.includes('comp') && !status.includes('succ') && !status.includes('conclu')) {
        skippedRows += 1;
        continue;
      }
      const orderId = String(getField(row, ['Order ID', 'Order No']) || i);
      const dt = parseDateISO(getField(row, ['Date(UTC)', 'Create Time', 'Date']));
      const fiatParsed = parseQtyAndCoin(getField(row, ['Amount', 'Fiat Amount', 'Valor']));
      const cryptoParsed = parseQtyAndCoin(getField(row, ['Final Amount', 'Crypto Amount', 'Quantidade']));
      const feeParsed = parseQtyAndCoin(getField(row, ['Fees', 'Fee', 'Taxa']));

      if (!cryptoParsed.coin || cryptoParsed.value <= 0 || fiatParsed.value <= 0) {
        skippedRows += 1;
        continue;
      }
      if (STABLECOINS.has(cryptoParsed.coin) && !includeStablecoins) {
        skippedRows += 1;
        continue;
      }

      const fiatRate = quoteToUsdRate(fiatParsed.coin || 'BRL', usdBrl, liveQuotes);
      const totalUsd = fiatParsed.value * fiatRate;
      const unitUsd = totalUsd / cryptoParsed.value;
      const feeUsd = feeParsed.value * quoteToUsdRate(feeParsed.coin || fiatParsed.coin || 'BRL', usdBrl, liveQuotes);

      trades.push({
        externalId: `bn_fiat_csv_${orderId}`,
        coin: cryptoParsed.coin,
        date: dt,
        type: 'buy',
        quantity: Number(cryptoParsed.value.toFixed(8)),
        priceUSD: Number(unitUsd.toFixed(unitUsd < 1 ? 6 : 4)),
        costsUSD: Number(feeUsd.toFixed(4)),
        sourceLabel: 'Fiat/Pix',
        pair: `${cryptoParsed.coin}/${fiatParsed.coin || 'BRL'}`,
      });
    }

    trades.sort((a, b) => a.date.localeCompare(b.date));
    return { format: 'fiat-orders', trades, skippedRows };
  }

  return { format: 'unknown', trades: [], skippedRows: rows.length };
}
