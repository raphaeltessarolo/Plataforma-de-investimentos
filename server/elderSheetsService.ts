import crypto from 'crypto';
import type {
  ElderFundamentoRow,
  ElderFundamentosResponse,
  ElderRadarResponse,
  ElderRadarRow,
} from '../src/types/index.js';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const TOKEN_TTL_MARGIN_MS = 5 * 60 * 1000;
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

let cachedAccessToken: { token: string; expiresAt: number } | null = null;
let cachedRadar: { data: ElderRadarResponse; ts: number } | null = null;
let cachedFundamentos: { data: ElderFundamentosResponse; ts: number } | null = null;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function normalizePrivateKey(raw?: string): string {
  if (!raw) return '';
  let key = raw.trim();
  // Remove accidental surrounding quotes from env copy-paste
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
}

function getSheetsEnvConfig() {
  const spreadsheetId = (process.env.GOOGLE_SHEETS_ID || '').trim();
  const serviceAccountEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  const hasServiceAccount = Boolean(serviceAccountEmail && privateKey);
  return { spreadsheetId, serviceAccountEmail, privateKey, hasServiceAccount };
}

async function getServiceAccountAccessToken(email: string, privateKey: string): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAt - TOKEN_TTL_MARGIN_MS) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: email,
      scope: SHEETS_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  let signature: string;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedJwt);
    signer.end();
    signature = base64UrlEncode(signer.sign(privateKey));
  } catch (err: any) {
    throw new Error(
      `Chave privada GOOGLE_PRIVATE_KEY inválida. Verifique se a chave completa (incluindo -----BEGIN PRIVATE KEY-----) foi colada corretamente no Render. (${err?.message || 'erro RSA'})`
    );
  }

  const assertion = `${unsignedJwt}.${signature}`;
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });

  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !json?.access_token) {
    throw new Error(
      `Falha na autenticação Google Service Account: ${json?.error_description || json?.error || `HTTP ${resp.status}`}`
    );
  }

  const expiresInMs = (Number(json.expires_in) || 3600) * 1000;
  cachedAccessToken = {
    token: String(json.access_token),
    expiresAt: Date.now() + expiresInMs,
  };
  return cachedAccessToken.token;
}

// RFC-4180 compliant CSV parser for the public gviz fallback
export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (csvText[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function fetchSheetValues(
  sheetName: string,
  rangeSuffix: string
): Promise<{ values: string[][]; source: 'sheets-api-v4' | 'public-csv' }> {
  const { spreadsheetId, serviceAccountEmail, privateKey, hasServiceAccount } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    throw new Error(
      'Variável de ambiente GOOGLE_SHEETS_ID não configurada no servidor. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.'
    );
  }

  // Primary path: Official Google Sheets API v4 with Service Account (private sheet shared as Viewer)
  if (hasServiceAccount) {
    const token = await getServiceAccountAccessToken(serviceAccountEmail, privateKey);
    const fullRange = `'${sheetName}'!${rangeSuffix}`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(fullRange)}?valueRenderOption=FORMATTED_VALUE`;

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!resp.ok) {
      const errBody: any = await resp.json().catch(() => ({}));
      const apiMsg = errBody?.error?.message || `HTTP ${resp.status}`;
      if (resp.status === 403) {
        throw new Error(
          `Permissão negada na planilha Google Sheets. Compartilhe a planilha como "Leitor" com o e-mail ${serviceAccountEmail}. (${apiMsg})`
        );
      }
      if (resp.status === 404) {
        throw new Error(
          `Planilha ou aba "${sheetName}" não encontrada. Verifique GOOGLE_SHEETS_ID e o nome exato da aba. (${apiMsg})`
        );
      }
      throw new Error(`Erro na Google Sheets API v4 (${sheetName}): ${apiMsg}`);
    }

    const json: any = await resp.json();
    const values: string[][] = Array.isArray(json?.values)
      ? json.values.map((r: any[]) => r.map((cell) => String(cell ?? '')))
      : [];
    return { values, source: 'sheets-api-v4' };
  }

  // Optional dev/public fallback: gviz CSV export when Service Account env vars are not set
  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  const resp = await fetch(csvUrl, {
    headers: { 'User-Agent': 'InvestDash/2.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(
      `Falha ao ler aba "${sheetName}" via CSV público (HTTP ${resp.status}). Para planilhas privadas, configure GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.`
    );
  }
  const csvText = await resp.text();
  if (/<!DOCTYPE html|<html/i.test(csvText.slice(0, 300))) {
    throw new Error(
      `A planilha parece ser privada e as credenciais de Service Account não estão configuradas. Cadastre GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.`
    );
  }
  return { values: parseCsvMatrix(csvText), source: 'public-csv' };
}

/**
 * Robust Brazilian pt-BR numeric parser for Google Sheets cells.
 * Handles: "1.234,56", "20,8%", "89.572.920.445", "-11.744.125", "R$ 42,42", "US$ 135,50", "0,54x",
 * and safely returns null for "", "-", "N/A", "N/A (Banco)", "#N/A", "#DIV/0!", etc.
 */
export function parsePtBrNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw ?? '')
    .trim()
    .replace(/\u2212/g, '-'); // Normalize Unicode minus sign
  if (!s) return null;
  if (/^(-|--|—|–)$/.test(s)) return null;
  if (/^(n\/a|na|nd|n\/d|#n\/a|#div\/0!|#value!|#ref!|#name\?|erro)\b/i.test(s)) return null;
  if (/n\/a/i.test(s)) return null;

  // Strip currency prefixes (even after a leading sign like "-R$ 100,00"), spaces, trailing % / x / % a.a.
  const cleaned = s
    .replace(/^([+-]?)\s*(R\$|US\$|\$|BRL|USD)\s*/i, '$1')
    .replace(/\s*a\.a\.?$/i, '')
    .replace(/\s*(%|x)$/i, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned || cleaned === '-' || cleaned === '+' || !/\d/.test(cleaned)) return null;
  // Must contain only sign, digits, dots, commas
  if (!/^[+-]?[\d.,]+$/.test(cleaned)) return null;

  let normalized: string;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Determine which separator appears last (pt-BR: 1.234,56 vs en-US: 1,234.56)
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    // e.g. "20,8", "-3,45", "1,234,567"
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount > 1) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (cleaned.includes('.')) {
    // Multi-dot pt-BR integer ("89.572.920.445", "-11.744.125") or single thousand-dot ("1.250")
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1 || /^[+-]?\d{1,3}\.\d{3}$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  } else {
    normalized = cleaned;
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses Elder Value Zone range strings such as:
 * "17.55 a 20.05", "37.11 a 39.56", "R$ 24,50 – R$ 26,80", "US$ 120.50 - 135.80", "65.000,00 até 72.000,00".
 * Returns { min, max } where max is the ceiling price of the Value Zone.
 */
export function parseZonaDeValorRange(raw: unknown): { min: number | null; max: number | null } {
  const s = String(raw ?? '')
    .trim()
    .replace(/\u2212/g, '-');
  if (!s || /n\/a/i.test(s) || /^(-|--|—|–)$/.test(s)) {
    return { min: null, max: null };
  }

  // Primary split by common Portuguese/English range separators ("a", "até", "to", "–", "—", " - ")
  const parts = s.split(/\s+(?:a|at[eé]|to)\s+|\s*[–—]\s*|\s+-\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const parsed = parts
      .map((p) => parsePtBrNumber(p))
      .filter((n): n is number => n !== null && n > 0);
    if (parsed.length >= 2) {
      return {
        min: Math.min(...parsed),
        max: Math.max(...parsed),
      };
    }
  }

  // Fallback: extract numeric tokens directly (handles formats like "17.55-20.05" without spaces)
  const matches = s.match(/\d[\d.,]*/g) || [];
  const nums = matches
    .map((m) => parsePtBrNumber(m))
    .filter((n): n is number => n !== null && n > 0);

  if (nums.length >= 2) {
    return {
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }
  if (nums.length === 1) {
    return { min: nums[0], max: nums[0] };
  }
  return { min: null, max: null };
}

function cell(row: string[], idx: number): string {
  return String(row[idx] ?? '').trim();
}

function parseAnoSortKey(anoRef: string): number {
  const m = anoRef.match(/(20\d{2})/);
  if (!m) return 0;
  const year = Number(m[1]);
  // Give slight boost to LTM / 12M / FY labels of same year so most recent sorts first
  const bonus = /(12M|LTM|TTM)/i.test(anoRef) ? 0.5 : 0;
  return year + bonus;
}

function detectFundamentoCurrency(
  ticker: string,
  observacaoOrigem: string,
  radarCurrencyMap: Map<string, 'BRL' | 'USD'>
): 'BRL' | 'USD' {
  const obs = observacaoOrigem.toUpperCase();
  if (/\bUSD\b|US\$|D[ÓO]LAR|NASDAQ|NYSE|\bSEC\b|\bEUA\b|\bUS\s+STOCK/i.test(obs)) {
    return 'USD';
  }
  if (/\bBRL\b|R\$|\bB3\b|\bCVM\b|BRAPI|FUNDAMENTUS/i.test(obs)) {
    return 'BRL';
  }
  const fromRadar = radarCurrencyMap.get(ticker.toUpperCase());
  if (fromRadar) return fromRadar;
  // Standard B3 tickers end in digits (ITUB4, HGLG11, WEGE3); pure 1-5 letter tickers like NVDA/AAPL/MSFT are USD
  if (/^[A-Z]{1,5}$/.test(ticker.toUpperCase())) return 'USD';
  return 'BRL';
}

export async function getElderRadarData(forceRefresh = false): Promise<ElderRadarResponse> {
  const { spreadsheetId } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    return {
      configured: false,
      source: 'unconfigured',
      cached: false,
      fetchedAt: new Date().toISOString(),
      metadata: { ultimaAtualizacao: '', selicMeta: null, selicMetaRaw: '' },
      rows: [],
      error:
        'Integração Google Sheets ainda não configurada. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.',
    };
  }

  if (!forceRefresh && cachedRadar && Date.now() - cachedRadar.ts < CACHE_TTL_MS) {
    return { ...cachedRadar.data, cached: true };
  }

  const { values, source } = await fetchSheetValues('Radar_Elder', 'A1:AZ');

  // Row 2 (index 1): B2 = ultimaAtualizacao, D2 = selicMeta (also scan row 2 dynamically if shifted)
  const metaRow = values[1] || [];
  let ultimaAtualizacao = cell(metaRow, 1);
  let selicMetaRaw = cell(metaRow, 3);
  for (let c = 0; c < metaRow.length - 1; c++) {
    const label = cell(metaRow, c)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (label.includes('ultima atualizacao')) {
      ultimaAtualizacao = cell(metaRow, c + 1) || ultimaAtualizacao;
    } else if (label.includes('selic')) {
      selicMetaRaw = cell(metaRow, c + 1) || selicMetaRaw;
    }
  }
  const selicMeta = parsePtBrNumber(selicMetaRaw);

  const normalizeHeader = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  // Locate header row (normally Row 4 = index 3, with "Ticker" in col A)
  let headerRowIndex = 3;
  let dataStartIndex = 4;
  for (let i = 0; i < Math.min(values.length, 10); i++) {
    const row = values[i] || [];
    const normalizedCells = row.map((v) => normalizeHeader(String(v ?? '')));
    const tickerCol = normalizedCells.findIndex((h) => h === 'ticker' || h === 'ativo');
    if (tickerCol >= 0 && (normalizedCells.some((h) => h.includes('tela 1') || h.includes('veredito') || h.includes('preco')) || tickerCol === 0)) {
      headerRowIndex = i;
      dataStartIndex = i + 1;
      break;
    }
  }

  const headerNorm = (values[headerRowIndex] || []).map((v) => normalizeHeader(String(v ?? '')));
  const findCol = (matchers: Array<(h: string) => boolean>, fallbackIdx: number): number => {
    for (const fn of matchers) {
      const idx = headerNorm.findIndex(fn);
      if (idx >= 0) return idx;
    }
    return fallbackIdx;
  };

  const col = {
    ticker: findCol([(h) => h === 'ticker', (h) => h.startsWith('ticker')], 0),
    classe: findCol([(h) => h === 'classe', (h) => h.includes('classe')], 1),
    precoAtual: findCol([(h) => h === 'preco atual', (h) => h.includes('preco atual'), (h) => h === 'preco'], 2),
    moeda: findCol([(h) => h === 'moeda', (h) => h.includes('moeda')], 3),
    dataRef: findCol([(h) => h.includes('data ref'), (h) => h === 'data'], 4),
    mme26M: findCol([(h) => h === 'mme 26m', (h) => h.includes('mme 26m') && !h.includes('incl')], 5),
    inclMme26M: findCol([(h) => h.includes('incl') && h.includes('mme 26m')], 6),
    macdHistM: findCol([(h) => h.includes('macd hist')], 7),
    inclMacdM: findCol([(h) => h.includes('incl') && h.includes('macd')], 8),
    statusTela1: findCol([(h) => h.includes('status tela 1'), (h) => h.includes('tela 1')], 9),
    mme26S: findCol([(h) => h === 'mme 26s', (h) => h.includes('mme 26s') && !h.includes('dist')], 10),
    distMme26S: findCol([(h) => h.includes('dist') && h.includes('mme 26s')], 11),
    canalSupS: findCol([(h) => h.includes('canal sup')], 12),
    canalInfS: findCol([(h) => h.includes('canal inf')], 13),
    coefCanal: findCol([(h) => h.includes('coef') && h.includes('canal')], 14),
    indiceForca2S: findCol([(h) => h.includes('indice forca'), (h) => h.includes('forca (2s)')], 15),
    poderUrsos13S: findCol([(h) => h.includes('poder ursos'), (h) => h.includes('ursos')], 16),
    estocLento: findCol([(h) => h.includes('estoc')], 17),
    vereditoElder: findCol([(h) => h.includes('veredito')], 18),
    zonaDeValor: findCol([(h) => h.includes('zona de valor')], 19),
    pl: findCol([(h) => h.startsWith('p/l'), (h) => h === 'pl'], 20),
    lpa: findCol([(h) => h.startsWith('lpa')], 21),
    roe: findCol([(h) => h === 'roe', (h) => h.startsWith('roe')], 22),
    margemLiquida: findCol([(h) => h.includes('margem liq')], 23),
    pvp: findCol([(h) => h.startsWith('p/vp'), (h) => h === 'pvp'], 24),
    marketCap: findCol([(h) => h.includes('market cap'), (h) => h.includes('valor de mercado')], 25),
    fonteFundamentos: findCol([(h) => h.includes('fonte fundamentos'), (h) => h.includes('fonte')], 26),
  };

  const rows: ElderRadarRow[] = [];
  for (let i = dataStartIndex; i < values.length; i++) {
    const r = values[i] || [];
    const ticker = cell(r, col.ticker).toUpperCase();
    if (!ticker || ticker === 'TICKER') continue;

    const classe = cell(r, col.classe).toUpperCase();
    const precoAtualRaw = cell(r, col.precoAtual);
    const moedaRaw = cell(r, col.moeda).toUpperCase();
    const moeda: 'BRL' | 'USD' = moedaRaw === 'USD' || classe === 'STOCK_EUA' || classe === 'ETF_EUA' ? 'USD' : 'BRL';

    const mme26MRaw = cell(r, col.mme26M);
    const macdHistMRaw = cell(r, col.macdHistM);
    const mme26SRaw = cell(r, col.mme26S);
    const distMme26SRaw = cell(r, col.distMme26S);
    const canalSupSRaw = cell(r, col.canalSupS);
    const canalInfSRaw = cell(r, col.canalInfS);
    const coefCanalRaw = cell(r, col.coefCanal);
    const indiceForca2SRaw = cell(r, col.indiceForca2S);
    const poderUrsos13SRaw = cell(r, col.poderUrsos13S);
    const estocLentoRaw = cell(r, col.estocLento);
    const plRaw = cell(r, col.pl);
    const lpaRaw = cell(r, col.lpa);
    const roeRaw = cell(r, col.roe);
    const margemLiquidaRaw = cell(r, col.margemLiquida);
    const pvpRaw = cell(r, col.pvp);
    const marketCapRaw = cell(r, col.marketCap);

    const zonaDeValorRaw = cell(r, col.zonaDeValor);
    const zonaRange = parseZonaDeValorRange(zonaDeValorRaw);

    rows.push({
      ticker,
      classe,
      precoAtual: parsePtBrNumber(precoAtualRaw),
      precoAtualRaw,
      moeda,
      dataRef: cell(r, col.dataRef),
      mme26M: parsePtBrNumber(mme26MRaw),
      mme26MRaw,
      inclMme26M: cell(r, col.inclMme26M).toUpperCase(),
      macdHistM: parsePtBrNumber(macdHistMRaw),
      macdHistMRaw,
      inclMacdM: cell(r, col.inclMacdM).toUpperCase(),
      statusTela1: cell(r, col.statusTela1),
      mme26S: parsePtBrNumber(mme26SRaw),
      mme26SRaw,
      distMme26S: parsePtBrNumber(distMme26SRaw),
      distMme26SRaw,
      canalSupS: parsePtBrNumber(canalSupSRaw),
      canalSupSRaw,
      canalInfS: parsePtBrNumber(canalInfSRaw),
      canalInfSRaw,
      coefCanal: parsePtBrNumber(coefCanalRaw),
      coefCanalRaw,
      indiceForca2S: parsePtBrNumber(indiceForca2SRaw),
      indiceForca2SRaw,
      poderUrsos13S: parsePtBrNumber(poderUrsos13SRaw),
      poderUrsos13SRaw,
      estocLento: parsePtBrNumber(estocLentoRaw),
      estocLentoRaw,
      vereditoElder: cell(r, col.vereditoElder),
      zonaDeValor: zonaDeValorRaw,
      zonaDeValorMin: zonaRange.min,
      zonaDeValorMax: zonaRange.max,
      pl: parsePtBrNumber(plRaw),
      plRaw,
      lpa: parsePtBrNumber(lpaRaw),
      lpaRaw,
      roe: parsePtBrNumber(roeRaw),
      roeRaw,
      margemLiquida: parsePtBrNumber(margemLiquidaRaw),
      margemLiquidaRaw,
      pvp: parsePtBrNumber(pvpRaw),
      pvpRaw,
      marketCap: parsePtBrNumber(marketCapRaw),
      marketCapRaw,
      fonteFundamentos: cell(r, col.fonteFundamentos),
    });
  }

  const response: ElderRadarResponse = {
    configured: true,
    source,
    cached: false,
    fetchedAt: new Date().toISOString(),
    metadata: {
      ultimaAtualizacao,
      selicMeta,
      selicMetaRaw,
    },
    rows,
  };

  cachedRadar = { data: response, ts: Date.now() };
  return response;
}

export async function getElderFundamentosData(forceRefresh = false): Promise<ElderFundamentosResponse> {
  const { spreadsheetId } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    return {
      configured: false,
      source: 'unconfigured',
      cached: false,
      fetchedAt: new Date().toISOString(),
      rows: [],
      error:
        'Integração Google Sheets ainda não configurada. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.',
    };
  }

  if (!forceRefresh && cachedFundamentos && Date.now() - cachedFundamentos.ts < CACHE_TTL_MS) {
    return { ...cachedFundamentos.data, cached: true };
  }

  const { values, source } = await fetchSheetValues('Fundamentos_3Anos', 'A1:Z');

  // Build currency hint map from cached Radar_Elder if available
  const radarCurrencyMap = new Map<string, 'BRL' | 'USD'>();
  if (cachedRadar?.data?.rows) {
    for (const r of cachedRadar.data.rows) {
      radarCurrencyMap.set(r.ticker.toUpperCase(), r.moeda);
    }
  }

  const normalizeHeader = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  // Headers on Row 1 (index 0), data from Row 2 (index 1)
  let headerRowIndex = 0;
  let dataStartIndex = 1;
  for (let i = 0; i < Math.min(values.length, 6); i++) {
    const rowNorm = (values[i] || []).map((v) => normalizeHeader(String(v ?? '')));
    if (rowNorm.some((h) => h === 'ticker' || h.startsWith('ticker'))) {
      headerRowIndex = i;
      dataStartIndex = i + 1;
      break;
    }
  }

  const fHeader = (values[headerRowIndex] || []).map((v) => normalizeHeader(String(v ?? '')));
  const findFCol = (matchers: Array<(h: string) => boolean>, fallbackIdx: number): number => {
    for (const fn of matchers) {
      const idx = fHeader.findIndex(fn);
      if (idx >= 0) return idx;
    }
    return fallbackIdx;
  };

  const fCol = {
    ticker: findFCol([(h) => h === 'ticker', (h) => h.startsWith('ticker')], 0),
    anoRef: findFCol([(h) => h.includes('ano')], 1),
    receitaLiquida: findFCol([(h) => h.includes('receita')], 2),
    ebitdaEbit: findFCol([(h) => h.includes('ebitda') && !h.includes('div'), (h) => h.includes('ebit') && !h.includes('div')], 3),
    lucroLiquido: findFCol([(h) => h.includes('lucro')], 4),
    margemLiquida: findFCol([(h) => h.includes('margem')], 5),
    roe: findFCol([(h) => h === 'roe', (h) => h.startsWith('roe')], 6),
    divLiqEbitda: findFCol([(h) => h.includes('div') && h.includes('ebitda'), (h) => h.includes('alavancagem')], 7),
    dy: findFCol([(h) => h.startsWith('dy'), (h) => h.includes('dividend')], 8),
    observacaoOrigem: findFCol([(h) => h.includes('observa'), (h) => h.includes('origem')], 9),
  };

  const rows: ElderFundamentoRow[] = [];
  for (let i = dataStartIndex; i < values.length; i++) {
    const r = values[i] || [];
    const ticker = cell(r, fCol.ticker).toUpperCase();
    if (!ticker || ticker === 'TICKER') continue;

    const anoRef = cell(r, fCol.anoRef);
    const receitaLiquidaRaw = cell(r, fCol.receitaLiquida);
    const ebitdaEbitRaw = cell(r, fCol.ebitdaEbit);
    const lucroLiquidoRaw = cell(r, fCol.lucroLiquido);
    const margemLiquidaRaw = cell(r, fCol.margemLiquida);
    const roeRaw = cell(r, fCol.roe);
    const divLiqEbitdaRaw = cell(r, fCol.divLiqEbitda);
    const dyRaw = cell(r, fCol.dy);
    const observacaoOrigem = cell(r, fCol.observacaoOrigem);

    rows.push({
      ticker,
      anoRef,
      anoSortKey: parseAnoSortKey(anoRef),
      moeda: detectFundamentoCurrency(ticker, observacaoOrigem, radarCurrencyMap),
      receitaLiquida: parsePtBrNumber(receitaLiquidaRaw),
      receitaLiquidaRaw,
      ebitdaEbit: parsePtBrNumber(ebitdaEbitRaw),
      ebitdaEbitRaw,
      lucroLiquido: parsePtBrNumber(lucroLiquidoRaw),
      lucroLiquidoRaw,
      margemLiquida: parsePtBrNumber(margemLiquidaRaw),
      margemLiquidaRaw,
      roe: parsePtBrNumber(roeRaw),
      roeRaw,
      divLiqEbitda: parsePtBrNumber(divLiqEbitdaRaw),
      divLiqEbitdaRaw,
      dy: parsePtBrNumber(dyRaw),
      dyRaw,
      observacaoOrigem,
    });
  }

  const response: ElderFundamentosResponse = {
    configured: true,
    source,
    cached: false,
    fetchedAt: new Date().toISOString(),
    rows,
  };

  cachedFundamentos = { data: response, ts: Date.now() };
  return response;
}

// =========================================================================
// Google Apps Script Web App Remote Trigger (Recalcular Planilha + Reimportar)
// =========================================================================
export interface ElderScriptStatus {
  configured: boolean;
  status: 'idle' | 'running' | 'completed' | 'error';
  jobId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  elapsedSec: number;
  durationSec: number | null;
  message: string | null;
  error: string | null;
}

const SCRIPT_TIMEOUT_MS = 240_000; // 4 minutes (script typically takes ~60s)
const STALE_RUNNING_MS = 300_000; // 5 minutes safety guard

let scriptJob: {
  status: 'idle' | 'running' | 'completed' | 'error';
  jobId: string | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  message: string | null;
  error: string | null;
} = {
  status: 'idle',
  jobId: null,
  startedAtMs: null,
  finishedAtMs: null,
  message: null,
  error: null,
};

function stripOuterQuotes(v: string): string {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function getAppsScriptConfig() {
  const rawUrl = stripOuterQuotes(process.env.GOOGLE_APPS_SCRIPT_URL || '');
  // Normalize multi-account Chrome URLs like /macros/u/1/s/.../exec -> /macros/s/.../exec
  const url = rawUrl.replace(/\/macros\/u\/\d+\/s\//i, '/macros/s/');
  const secret = stripOuterQuotes(process.env.GOOGLE_APPS_SCRIPT_SECRET || '');
  return { url, secret, configured: Boolean(url) };
}

export function getElderScriptStatus(): ElderScriptStatus {
  const { configured } = getAppsScriptConfig();
  const now = Date.now();

  // Safety guard: reset if a running job somehow hung beyond STALE_RUNNING_MS
  if (scriptJob.status === 'running' && scriptJob.startedAtMs && now - scriptJob.startedAtMs > STALE_RUNNING_MS) {
    scriptJob = {
      ...scriptJob,
      status: 'error',
      finishedAtMs: now,
      error: 'Tempo limite excedido ao aguardar o Google Apps Script. Tente novamente.',
    };
  }

  const elapsedSec =
    scriptJob.status === 'running' && scriptJob.startedAtMs
      ? Math.max(0, Math.round((now - scriptJob.startedAtMs) / 1000))
      : scriptJob.startedAtMs && scriptJob.finishedAtMs
      ? Math.max(0, Math.round((scriptJob.finishedAtMs - scriptJob.startedAtMs) / 1000))
      : 0;

  const durationSec =
    scriptJob.startedAtMs && scriptJob.finishedAtMs
      ? Math.max(1, Math.round((scriptJob.finishedAtMs - scriptJob.startedAtMs) / 1000))
      : null;

  return {
    configured,
    status: scriptJob.status,
    jobId: scriptJob.jobId,
    startedAt: scriptJob.startedAtMs ? new Date(scriptJob.startedAtMs).toISOString() : null,
    finishedAt: scriptJob.finishedAtMs ? new Date(scriptJob.finishedAtMs).toISOString() : null,
    elapsedSec,
    durationSec,
    message: scriptJob.message,
    error: scriptJob.error,
  };
}

export function triggerElderAppsScript(): ElderScriptStatus {
  const { url, secret, configured } = getAppsScriptConfig();
  if (!configured) {
    return {
      configured: false,
      status: 'error',
      jobId: null,
      startedAt: null,
      finishedAt: null,
      elapsedSec: 0,
      durationSec: null,
      message: null,
      error:
        'Variável GOOGLE_APPS_SCRIPT_URL não configurada no Render. Publique o Apps Script da planilha como App da Web e cadastre GOOGLE_APPS_SCRIPT_URL (e GOOGLE_APPS_SCRIPT_SECRET) no Render.',
    };
  }

  const current = getElderScriptStatus();
  if (current.status === 'running') {
    return current;
  }

  const jobId = `elder_script_${Date.now()}`;
  const startedAtMs = Date.now();
  scriptJob = {
    status: 'running',
    jobId,
    startedAtMs,
    finishedAtMs: null,
    message: 'Executando script de atualização na planilha Google Sheets...',
    error: null,
  };

  // Run asynchronously in the Node process so Render/browser HTTP proxy never times out
  (async () => {
    try {
      const targetUrl = new URL(url);
      if (secret && !targetUrl.searchParams.has('secret')) {
        targetUrl.searchParams.set('secret', secret);
      }

      const resp = await fetch(targetUrl.toString(), {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
          'User-Agent': 'InvestDash/2.0',
        },
        body: JSON.stringify({
          secret,
          source: 'investdash',
          triggeredAt: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(SCRIPT_TIMEOUT_MS),
      });

      const rawText = await resp.text();

      if (resp.status === 401 || resp.status === 403) {
        throw new Error(
          `Acesso recusado pelo Google Apps Script (HTTP ${resp.status}). No Apps Script vá em Implantar → Gerenciar implantações → editar (lápis) e confirme: "Quem pode acessar" = "Qualquer pessoa" (NÃO "Qualquer pessoa com uma Conta do Google" nem "Somente eu"), e que a URL no Render termina em /exec (não /dev).`
        );
      }

      if (/<!DOCTYPE html|<html/i.test(rawText.slice(0, 400))) {
        const isAuthWall = /accounts\.google\.com|Sign in|Fazer login|Unauthorized/i.test(rawText);
        throw new Error(
          isAuthWall
            ? 'O Apps Script exigiu login Google. Em Implantar → Gerenciar implantações, defina "Quem pode acessar" como "Qualquer pessoa" (a proteção é feita pelo token GOOGLE_APPS_SCRIPT_SECRET).'
            : `O Google Apps Script retornou HTML inesperado (HTTP ${resp.status}). Verifique se a URL é a de App da Web terminando em /exec e se a função doPost(e) está implantada.`
        );
      }

      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      if (!resp.ok || parsed?.ok === false || parsed?.error) {
        throw new Error(
          parsed?.error || parsed?.message || `Falha ao executar Google Apps Script (HTTP ${resp.status}).`
        );
      }

      // Invalidate both 15-min caches and pre-warm with freshly computed sheet data
      cachedRadar = null;
      cachedFundamentos = null;
      await Promise.allSettled([getElderRadarData(true), getElderFundamentosData(true)]);

      scriptJob = {
        ...scriptJob,
        status: 'completed',
        finishedAtMs: Date.now(),
        message: parsed?.message || 'Planilha recalculada com sucesso e dados importados!',
        error: null,
      };
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      scriptJob = {
        ...scriptJob,
        status: 'error',
        finishedAtMs: Date.now(),
        message: null,
        error: isTimeout
          ? 'O script da planilha demorou mais de 4 minutos para responder. Verifique os registros de execução no Google Apps Script.'
          : err?.message || 'Erro ao acionar o script da planilha.',
      };
    }
  })();

  return getElderScriptStatus();
}

// =========================================================================
// Export Consolidated Portfolio + Smart Aporte 3-Level Distribution Mirror
// =========================================================================
export interface ElderPortfolioExportRow {
  ticker: string;
  nome: string;
  status: 'Em Carteira' | 'Planejado (Smart Aporte)';
  classe: string;
  subcarteira: string;
  corretoras?: string;
  moeda: 'BRL' | 'USD';
  quantidade: number;
  precoMedio: number;
  precoAtual: number;
  precoTeto: number | null;
  valorInvestidoBRL?: number;
  valorAtualBRL: number;
  lucroPrejuizoBRL?: number;
  rentabilidadePct?: number;
  dividendosRecebidosBRL?: number;
  pesoMicroPct?: number;
  pesoAtualPct: number;
  pesoIdealPct: number;
  gapPp: number;
  aporteSuspenso: 'SIM' | 'NÃO';
  indexadorTaxa?: string;
  vencimento?: string;
  emissor?: string;
  isentoIR?: string;
  valorBrutoBRL?: number | null;
  irEstimadoBRL?: number | null;
}

export interface ElderPortfolioExportPayload {
  sheetName?: string;
  distributionSheetName?: string;
  exportedAt?: string;
  summary: {
    totalPatrimonioBRL: number;
    totalInvestidoBRL?: number;
    lucroTotalBRL?: number;
    rentabilidadeGlobalPct?: number;
    totalDividendosBRL?: number;
    usdBrl: number;
    cdi?: number;
    selic?: number;
    ipca?: number;
    totalAtivos: number;
    emCarteira: number;
    planejados: number;
    somaPesoIdealPct: number;
  };
  rows: ElderPortfolioExportRow[];
  distribution?: {
    macro?: any[];
    meso?: any[];
    brokers?: any[];
    fixedIncomeByIndexer?: any[];
  };
}

export interface ElderPortfolioExportResult {
  ok: boolean;
  sheetName: string;
  distributionSheetName: string;
  rowsExported: number;
  exportedAt: string;
  message?: string;
  error?: string;
}

export async function exportPortfolioToElderSheet(
  payload: ElderPortfolioExportPayload
): Promise<ElderPortfolioExportResult> {
  const sheetName = (payload.sheetName || 'Carteira_InvestDash').trim() || 'Carteira_InvestDash';
  const distributionSheetName =
    (payload.distributionSheetName || 'Distribuicao_SmartAporte').trim() || 'Distribuicao_SmartAporte';
  const exportedAt = payload.exportedAt || new Date().toISOString();
  const { url, secret, configured } = getAppsScriptConfig();

  if (!configured) {
    return {
      ok: false,
      sheetName,
      distributionSheetName,
      rowsExported: 0,
      exportedAt,
      error:
        'Variável GOOGLE_APPS_SCRIPT_URL não configurada no Render. Configure o Webhook do Google Apps Script para espelhar as abas no Google Sheets.',
    };
  }

  if (!Array.isArray(payload.rows) || payload.rows.length === 0) {
    return {
      ok: false,
      sheetName,
      distributionSheetName,
      rowsExported: 0,
      exportedAt,
      error: 'Nenhum ativo disponível para exportar.',
    };
  }

  try {
    const targetUrl = new URL(url);
    if (secret && !targetUrl.searchParams.has('secret')) {
      targetUrl.searchParams.set('secret', secret);
    }

    const resp = await fetch(targetUrl.toString(), {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
        'User-Agent': 'InvestDash/2.0',
      },
      body: JSON.stringify({
        action: 'export_portfolio',
        secret,
        source: 'investdash',
        sheetName,
        distributionSheetName,
        syncRadarElder: true,
        addNewRvToConfig: true,
        exportedAt,
        summary: payload.summary,
        rows: payload.rows,
        distribution: payload.distribution || { macro: [], meso: [], brokers: [], fixedIncomeByIndexer: [] },
      }),
      signal: AbortSignal.timeout(60_000),
    });

    const rawText = await resp.text();

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        sheetName,
        distributionSheetName,
        rowsExported: 0,
        exportedAt,
        error: `Acesso recusado pelo Google Apps Script (HTTP ${resp.status}). Confirme que "Quem pode acessar" está como "Qualquer pessoa" e a URL termina em /exec.`,
      };
    }

    if (/<!DOCTYPE html|<html/i.test(rawText.slice(0, 400))) {
      return {
        ok: false,
        sheetName,
        distributionSheetName,
        rowsExported: 0,
        exportedAt,
        error: `O Google Apps Script retornou HTML inesperado (HTTP ${resp.status}). Verifique se a implantação do App da Web está atualizada.`,
      };
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!resp.ok || parsed?.ok === false || parsed?.error) {
      return {
        ok: false,
        sheetName,
        distributionSheetName,
        rowsExported: 0,
        exportedAt,
        error: parsed?.error || parsed?.message || `Falha ao espelhar carteira (HTTP ${resp.status}).`,
      };
    }

    if (parsed?.action && parsed.action !== 'export_portfolio') {
      return {
        ok: false,
        sheetName,
        distributionSheetName,
        rowsExported: 0,
        exportedAt,
        error:
          'O Apps Script ainda está com a versão antiga do doPost(e) sem suporte a export_portfolio. Atualize o bloco doPost no Apps Script e publique uma Nova versão.',
      };
    }

    if (!parsed?.action && !parsed?.sheetName) {
      return {
        ok: false,
        sheetName,
        distributionSheetName,
        rowsExported: 0,
        exportedAt,
        error:
          'O Apps Script respondeu sem confirmar a gravação das abas espelho. Atualize o código doPost(e) no Apps Script e reimplante como Nova versão.',
      };
    }

    return {
      ok: true,
      sheetName: String(parsed?.sheetName || sheetName),
      distributionSheetName: String(parsed?.distributionSheetName || distributionSheetName),
      rowsExported: Number(parsed?.rowsExported ?? payload.rows.length),
      exportedAt,
      message:
        parsed?.message ||
        `Espelho atualizado (${payload.rows.length} ativos em "${sheetName}" + "${distributionSheetName}" + vínculo com Radar_Elder)!`,
    };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      ok: false,
      sheetName,
      distributionSheetName,
      rowsExported: 0,
      exportedAt,
      error: isTimeout
        ? 'Tempo limite excedido (60s) ao gravar no Google Sheets. Tente novamente.'
        : err?.message || 'Erro de rede ao espelhar carteira para o Google Sheets.',
    };
  }
}
