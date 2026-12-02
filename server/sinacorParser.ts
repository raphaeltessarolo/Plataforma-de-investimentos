import type { ExtractedMediaTrade } from './aiService.js';

// Common B3 SINACOR specification -> ticker mapping (normalized uppercase without accents)
const SINACOR_SPEC_MAP: Array<{ match: RegExp; ticker: string; category?: ExtractedMediaTrade['category'] }> = [
  // Bancos & Financeiro
  { match: /\bITAUUNIBANCO\b.*\bPN\b/, ticker: 'ITUB4', category: 'Ações' },
  { match: /\bITAUUNIBANCO\b.*\bON\b/, ticker: 'ITUB3', category: 'Ações' },
  { match: /\bITAUSA\b.*\bPN\b/, ticker: 'ITSA4', category: 'Ações' },
  { match: /\bITAUSA\b.*\bON\b/, ticker: 'ITSA3', category: 'Ações' },
  { match: /\bBRASIL\b.*\bON\b/, ticker: 'BBAS3', category: 'Ações' },
  { match: /\bBANCO DO BRASIL\b/, ticker: 'BBAS3', category: 'Ações' },
  { match: /\bBRADESCO\b.*\bPN\b/, ticker: 'BBDC4', category: 'Ações' },
  { match: /\bBRADESCO\b.*\bON\b/, ticker: 'BBDC3', category: 'Ações' },
  { match: /\bSANTANDER\b.*\bUNT\b/, ticker: 'SANB11', category: 'Ações' },
  { match: /\bSANTANDER\b.*\bPN\b/, ticker: 'SANB4', category: 'Ações' },
  { match: /\bSANTANDER\b.*\bON\b/, ticker: 'SANB3', category: 'Ações' },
  { match: /\bBTGP\b.*\bUNT\b|\bBTG PACTUAL\b.*\bUNT\b/, ticker: 'BPAC11', category: 'Ações' },
  { match: /\bBBSEGURIDADE\b/, ticker: 'BBSE3', category: 'Ações' },
  { match: /\bCAIXA\s*SEGUR/, ticker: 'CXSE3', category: 'Ações' },
  { match: /\bPORTO\s*SEGURO\b|\bPORTO\s*S\.?A\.?\b/, ticker: 'PSSA3', category: 'Ações' },
  { match: /\bB3\b.*\bON\b/, ticker: 'B3SA3', category: 'Ações' },
  { match: /\bBANRISUL\b.*\bPNB\b/, ticker: 'BRSR6', category: 'Ações' },
  { match: /\bABC BRASIL\b.*\bPN\b/, ticker: 'ABCB4', category: 'Ações' },
  { match: /\bINTER\s*&?\s*CO\b/, ticker: 'INBR32', category: 'Exterior' },
  { match: /\bNU\s*HOLDINGS\b/, ticker: 'ROXO34', category: 'Exterior' },

  // Energia, Saneamento & Utilities
  { match: /\bTAESA\b.*\bUNT\b/, ticker: 'TAEE11', category: 'Ações' },
  { match: /\bTAESA\b.*\bPN\b/, ticker: 'TAEE4', category: 'Ações' },
  { match: /\bTAESA\b.*\bON\b/, ticker: 'TAEE3', category: 'Ações' },
  { match: /\bENGIE\s*BRASIL\b/, ticker: 'EGIE3', category: 'Ações' },
  { match: /\bCOPEL\b.*\bPNB\b/, ticker: 'CPLE6', category: 'Ações' },
  { match: /\bCOPEL\b.*\bON\b/, ticker: 'CPLE3', category: 'Ações' },
  { match: /\bCEMIG\b.*\bPN\b/, ticker: 'CMIG4', category: 'Ações' },
  { match: /\bCEMIG\b.*\bON\b/, ticker: 'CMIG3', category: 'Ações' },
  { match: /\bELETROBRAS\b.*\bPNB\b/, ticker: 'ELET6', category: 'Ações' },
  { match: /\bELETROBRAS\b.*\bON\b/, ticker: 'ELET3', category: 'Ações' },
  { match: /\bISA\s*ENERGIA\b|\bTRAN\s*PAULIST\b|\bCTEEP\b/, ticker: 'ISAE4', category: 'Ações' },
  { match: /\bCPFL\s*ENERGIA\b/, ticker: 'CPFE3', category: 'Ações' },
  { match: /\bENERGISA\b.*\bUNT\b/, ticker: 'ENGI11', category: 'Ações' },
  { match: /\bEQUATORIAL\b/, ticker: 'EQTL3', category: 'Ações' },
  { match: /\bALUPAR\b.*\bUNT\b/, ticker: 'ALUP11', category: 'Ações' },
  { match: /\bAUREA\b|\bAUREN\b/, ticker: 'AURE3', category: 'Ações' },
  { match: /\bSABESP\b/, ticker: 'SBSP3', category: 'Ações' },
  { match: /\bSANEPAR\b.*\bUNT\b/, ticker: 'SAPR11', category: 'Ações' },
  { match: /\bSANEPAR\b.*\bPN\b/, ticker: 'SAPR4', category: 'Ações' },
  { match: /\bCOPASA\b/, ticker: 'CSMG3', category: 'Ações' },

  // Petróleo, Mineração, Siderurgia & Papel
  { match: /\bPETROBRAS\b.*\bPN\b/, ticker: 'PETR4', category: 'Ações' },
  { match: /\bPETROBRAS\b.*\bON\b/, ticker: 'PETR3', category: 'Ações' },
  { match: /\bVALE\b.*\bON\b/, ticker: 'VALE3', category: 'Ações' },
  { match: /\bPRIO\b|\bPETRORIO\b/, ticker: 'PRIO3', category: 'Ações' },
  { match: /\bBRAVA\b|\b3R\s*PETROL/, ticker: 'BRAV3', category: 'Ações' },
  { match: /\bVIBRA\b/, ticker: 'VBBR3', category: 'Ações' },
  { match: /\bULTRAPAR\b/, ticker: 'UGPA3', category: 'Ações' },
  { match: /\bCOSAN\b/, ticker: 'CSAN3', category: 'Ações' },
  { match: /\bGERDAU\s*MET\b|\bMETALURGICA\s*GERDAU\b/, ticker: 'GOAU4', category: 'Ações' },
  { match: /\bGERDAU\b.*\bPN\b/, ticker: 'GGBR4', category: 'Ações' },
  { match: /\bCSN\s*MINERACAO\b/, ticker: 'CMIN3', category: 'Ações' },
  { match: /\bSID\s*NACIONAL\b|\bCSN\b.*\bON\b/, ticker: 'CSNA3', category: 'Ações' },
  { match: /\bUSIMINAS\b.*\bPNA\b/, ticker: 'USIM5', category: 'Ações' },
  { match: /\bKLABIN\b.*\bUNT\b/, ticker: 'KLBN11', category: 'Ações' },
  { match: /\bKLABIN\b.*\bPN\b/, ticker: 'KLBN4', category: 'Ações' },
  { match: /\bSUZANO\b/, ticker: 'SUZB3', category: 'Ações' },
  { match: /\bBRADESPAR\b.*\bPN\b/, ticker: 'BRAP4', category: 'Ações' },

  // Indústria, Consumo, Telecom, Saúde & Varejo
  { match: /\bWEG\b.*\bON\b/, ticker: 'WEGE3', category: 'Ações' },
  { match: /\bAMBEV\b/, ticker: 'ABEV3', category: 'Ações' },
  { match: /\bTELEF\s*BRASIL\b|\bVIVO\b/, ticker: 'VIVT3', category: 'Ações' },
  { match: /\bTIM\b.*\bON\b/, ticker: 'TIMS3', category: 'Ações' },
  { match: /\bEMBRAER\b/, ticker: 'EMBR3', category: 'Ações' },
  { match: /\bLOCALIZA\b/, ticker: 'RENT3', category: 'Ações' },
  { match: /\bRAIA\s*DROGASIL\b|\bRAIADROGASIL\b/, ticker: 'RADL3', category: 'Ações' },
  { match: /\bJBS\b/, ticker: 'JBSS3', category: 'Ações' },
  { match: /\bBRF\b.*\bON\b/, ticker: 'BRFS3', category: 'Ações' },
  { match: /\bMARFRIG\b/, ticker: 'MRFG3', category: 'Ações' },
  { match: /\bMINERVA\b/, ticker: 'BEEF3', category: 'Ações' },
  { match: /\bSLC\s*AGRICOLA\b/, ticker: 'SLCE3', category: 'Ações' },
  { match: /\bKEPLER\s*WEBER\b/, ticker: 'KEPL3', category: 'Ações' },
  { match: /\bMARCOPOLO\b.*\bPN\b/, ticker: 'POMO4', category: 'Ações' },
  { match: /\bRANDON\b.*\bPN\b/, ticker: 'RAPT4', category: 'Ações' },
  { match: /\bTOTVS\b/, ticker: 'TOTS3', category: 'Ações' },
  { match: /\bINTELBRAS\b/, ticker: 'INTB3', category: 'Ações' },
  { match: /\bFLEURY\b/, ticker: 'FLRY3', category: 'Ações' },
  { match: /\bREDE\s*D\s*OR\b/, ticker: 'RDOR3', category: 'Ações' },
  { match: /\bHYPERA\b/, ticker: 'HYPE3', category: 'Ações' },
  { match: /\bLOJAS\s*RENNER\b/, ticker: 'LREN3', category: 'Ações' },
  { match: /\bMAGAZ\s*LUIZA\b|\bMAGALU\b/, ticker: 'MGLU3', category: 'Ações' },
  { match: /\bMOTIVA\b|\bCCR\s*SA\b/, ticker: 'CCRO3', category: 'Ações' },
  { match: /\bRUMO\b/, ticker: 'RAIL3', category: 'Ações' },
  { match: /\bSANTOS\s*BRP\b/, ticker: 'STBP3', category: 'Ações' },
  { match: /\bCYRELA\b/, ticker: 'CYRE3', category: 'Ações' },
  { match: /\bCURY\b/, ticker: 'CURY3', category: 'Ações' },
  { match: /\bDIR?ECIONAL\b/, ticker: 'DIRR3', category: 'Ações' },
  { match: /\bALLOS\b/, ticker: 'ALOS3', category: 'Ações' },
  { match: /\bMULTIPLAN\b/, ticker: 'MULT3', category: 'Ações' },
  { match: /\bIGUATEMI\b.*\bUNT\b/, ticker: 'IGTI11', category: 'Ações' },

  // ETFs B3
  { match: /\bISHARES\s*BOVA\b|\bBOVA11\b/, ticker: 'BOVA11', category: 'Ações' },
  { match: /\bISHARES\s*SP500\b|\bIVVB11\b/, ticker: 'IVVB11', category: 'Exterior' },
  { match: /\bISHARES\s*SMAL\b|\bSMAL11\b/, ticker: 'SMAL11', category: 'Ações' },
  { match: /\bTREND\s*OURO\b|\bGOLD11\b/, ticker: 'GOLD11', category: 'Ações' },
  { match: /\bHASHDEX\b|\bHASH11\b/, ticker: 'HASH11', category: 'Cripto' },
  { match: /\bWRLD11\b|\bINVEST\s*WRLD\b/, ticker: 'WRLD11', category: 'Exterior' },
  { match: /\bDIVO11\b|\bIT\s*NOW\s*IDIV\b/, ticker: 'DIVO11', category: 'Ações' },
  { match: /\bNASD11\b|\bTREND\s*NASDAQ\b/, ticker: 'NASD11', category: 'Exterior' },
  { match: /\bSPXI11\b|\bIT\s*NOW\s*SP500\b/, ticker: 'SPXI11', category: 'Exterior' },
  { match: /\bIMAB11\b/, ticker: 'IMAB11', category: 'Renda Fixa' },
  { match: /\bB5P211\b/, ticker: 'B5P211', category: 'Renda Fixa' },
  { match: /\bLFTS11\b/, ticker: 'LFTS11', category: 'Reserva de Emergência' },
];

const B3_ETF_SET = new Set([
  'BOVA11', 'IVVB11', 'SMAL11', 'GOLD11', 'HASH11', 'QBTC11', 'QETH11', 'WRLD11',
  'SPXI11', 'DIVO11', 'NDIV11', 'NASD11', 'XFIX11', 'IMAB11', 'IRFM11', 'B5P211',
  'LFTS11', 'LFTB11', 'USDB11', 'EURP11', 'ACWI11',
]);

const B3_UNIT_SET = new Set([
  'TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'ENGI11', 'ALUP11', 'SULA11', 'IGTI11', 'BRBI11',
]);

function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function parseBrNum(raw: string): number {
  const clean = raw.replace(/[R$\s]/g, '').trim();
  if (!clean) return 0;
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.includes(',')
      ? clean.replace(',', '.')
      : clean;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function detectBrokerFromNote(text: string): string {
  const up = normalizeText(text);
  if (up.includes('ITAU CORRETORA') || up.includes('ITAUCORRETORA') || up.includes('ION ')) return 'Itaú Corretora';
  if (up.includes('INTER DTVM') || up.includes('BANCO INTER') || up.includes('INTER INVEST')) return 'Banco Inter';
  if (up.includes('XP INVESTIMENTOS')) return 'XP Investimentos';
  if (up.includes('CLEAR CORRETORA')) return 'Clear Corretora';
  if (up.includes('RICO INVESTIMENTOS') || up.includes('RICO CORRETORA')) return 'Rico Investimentos';
  if (up.includes('BTG PACTUAL')) return 'BTG Pactual';
  if (up.includes('NU INVEST') || up.includes('NUINVEST') || up.includes('EASYNVEST')) return 'NuInvest';
  if (up.includes('TORO CORRETORA') || up.includes('TORO INVESTIMENTOS')) return 'Toro Investimentos';
  if (up.includes('AGORA CTVM') || up.includes('BRADESCO S.A. CTVM')) return 'Ágora / Bradesco';
  if (up.includes('SANTANDER CCVM') || up.includes('SANTANDER CORRETORA')) return 'Santander Corretora';
  if (up.includes('BB-BANCO DE INVESTIMENTO') || up.includes('BANCO DO BRASIL')) return 'BB Investimentos';
  if (up.includes('GENIAL INSTITUCIONAL') || up.includes('GENIAL INVESTIMENTOS')) return 'Genial Investimentos';
  return '';
}

function detectDateFromNote(text: string, fileName: string): string {
  const norm = normalizeText(text);

  // 1. Direct match right after "Data pregão" / "Data do pregão" (allowing Nr. nota / Folha / numbers between header and value)
  const pregaoDirect = norm.match(/DATA\s*(?:DO\s*)?PREGAO[\s:\n\r]*(\d{2})\/(\d{2})\/(20\d{2})/);
  if (pregaoDirect) {
    return `${pregaoDirect[3]}-${pregaoDirect[2]}-${pregaoDirect[1]}`;
  }

  // 1b. Table-header split format common in Itaú / Inter / XP SINACOR PDFs:
  // "Nr. nota  Folha  Data pregão\n 12345  1  01/12/2026"
  const pregaoIdx = norm.search(/DATA\s*(?:DO\s*)?PREGAO/);
  if (pregaoIdx >= 0) {
    const windowAfter = norm.slice(pregaoIdx, pregaoIdx + 180);
    // Avoid grabbing a date labeled EMISSAO / LIQUIDO / VENCIMENTO inside the window
    const dateMatches = Array.from(windowAfter.matchAll(/(\d{2})\/(\d{2})\/(20\d{2})/g));
    for (const dm of dateMatches) {
      const idx = dm.index ?? 0;
      const before = windowAfter.slice(Math.max(0, idx - 30), idx);
      if (/(EMISSAO|IMPRESS|GERAD|LIQUIDO\s+PARA|VENCIMENT)/.test(before)) continue;
      return `${dm[3]}-${dm[2]}-${dm[1]}`;
    }
  }

  // 2. Check filename for explicit YYYY-MM-DD (e.g. nota-renda-variavel_777190_2026-12-01_3773-NOR.pdf)
  const fileIso = fileName.match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (fileIso) {
    return `${fileIso[1]}-${fileIso[2]}-${fileIso[3]}`;
  }

  // 3. Scan header area for DD/MM/YYYY while explicitly skipping emission/settlement/birth/maturity dates
  const headerSlice = norm.slice(0, 2200);
  const allHeaderDates = Array.from(headerSlice.matchAll(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/g));
  for (const dm of allHeaderDates) {
    const idx = dm.index ?? 0;
    const before = headerSlice.slice(Math.max(0, idx - 35), idx);
    if (/(EMISSAO|IMPRESS|GERAD|LIQUIDO\s+PARA|VENCIMENT|ATUALIZ)/.test(before)) continue;
    return `${dm[3]}-${dm[2]}-${dm[1]}`;
  }

  // Fallback to first date if all were filtered
  if (allHeaderDates.length > 0) {
    const dm = allHeaderDates[0];
    return `${dm[3]}-${dm[2]}-${dm[1]}`;
  }

  const now = new Date();
  const brNow = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return brNow.toISOString().slice(0, 10);
}

function detectTotalFeesFromNote(text: string): number {
  const norm = normalizeText(text);
  const extractLineAmount = (pattern: RegExp): number => {
    const m = norm.match(pattern);
    if (!m?.[1]) return 0;
    return Math.abs(parseBrNum(m[1]));
  };

  // Individual standard SINACOR fee lines
  const liq = extractLineAmount(/TAXA\s+DE\s+LIQUIDACAO[^\d\n]*(\d[\d.]*,\d{2})/);
  const reg = extractLineAmount(/TAXA\s+DE\s+REGISTRO[^\d\n]*(\d[\d.]*,\d{2})/);
  const emo = extractLineAmount(/EMOLUMENTOS[^\d\n]*(\d[\d.]*,\d{2})/);
  const corr = extractLineAmount(/(?:CORRETAGEM|TAXA\s+OPERACIONAL)[^\d\n]*(\d[\d.]*,\d{2})/);
  const iss = extractLineAmount(/\bI\.?S\.?S\.?(?:\s*\([^)]+\))?[^\d\n]*(\d[\d.]*,\d{2})/);
  const sum = liq + reg + emo + corr + iss;
  return Number(sum.toFixed(2));
}

function inferCategoryForTicker(
  ticker: string,
  specUpper: string,
  knownAssets: Array<{ ticker: string; name?: string; category?: string }>
): ExtractedMediaTrade['category'] {
  if (ticker) {
    const known = knownAssets.find((a) => a.ticker.toUpperCase() === ticker);
    if (known?.category) return known.category as ExtractedMediaTrade['category'];
    if (B3_ETF_SET.has(ticker)) {
      return ['IVVB11', 'WRLD11', 'SPXI11', 'NASD11', 'ACWI11', 'EURP11'].includes(ticker) ? 'Exterior' : 'Ações';
    }
    if (B3_UNIT_SET.has(ticker)) return 'Ações';
    if (/^[A-Z]{4}11$/.test(ticker)) return 'FIIs';
    if (/^[A-Z]{4}3[245]$/.test(ticker)) return 'Exterior';
  }
  if (/\bFII\b|FDO\s*INV\s*IMOB/.test(specUpper)) return 'FIIs';
  return 'Ações';
}

function resolveTickerFromSpec(
  spec: string,
  knownAssets: Array<{ ticker: string; name?: string; category?: string }>
): { ticker: string; category: ExtractedMediaTrade['category'] } {
  const up = normalizeText(spec);

  // 1. Direct B3 ticker token (e.g. ITUB4, ITUB4F, BBAS3, MXRF11, BOVA11, TAEE11, AAPL34)
  const tickerMatches = up.match(/\b([A-Z]{4}(?:11|3[2345]|39|[3456])F?)\b/g);
  if (tickerMatches) {
    for (const candidate of tickerMatches) {
      if (['VISTA', 'PREGAO', 'BOVESPA'].includes(candidate)) continue;
      const clean = /^[A-Z]{4}\d{1,2}F$/.test(candidate) ? candidate.slice(0, -1) : candidate;
      return {
        ticker: clean,
        category: inferCategoryForTicker(clean, up, knownAssets),
      };
    }
  }

  // 2. Built-in SINACOR corporate spec map
  for (const entry of SINACOR_SPEC_MAP) {
    if (entry.match.test(up)) {
      return {
        ticker: entry.ticker,
        category: entry.category || inferCategoryForTicker(entry.ticker, up, knownAssets),
      };
    }
  }

  // 3. Fuzzy match against user's known portfolio asset names
  for (const a of knownAssets) {
    const t = String(a.ticker || '').trim().toUpperCase();
    const n = normalizeText(String(a.name || ''));
    if (t && up.includes(t)) {
      return {
        ticker: t,
        category: (a.category as ExtractedMediaTrade['category']) || inferCategoryForTicker(t, up, knownAssets),
      };
    }
    if (n.length >= 5) {
      const firstWord = n.split(/\s+/)[0];
      if (firstWord.length >= 5 && up.includes(firstWord)) {
        return {
          ticker: t,
          category: (a.category as ExtractedMediaTrade['category']) || inferCategoryForTicker(t, up, knownAssets),
        };
      }
    }
  }

  return {
    ticker: '',
    category: /\bFII\b|FDO\s*INV\s*IMOB/.test(up) ? 'FIIs' : 'Ações',
  };
}

export function parseSinacorNotaCorretagemText(
  pdfText: string,
  fileName: string,
  fileIndex: number,
  knownAssets: Array<{ ticker: string; name?: string; category?: string }> = []
): {
  isSinacor: boolean;
  brokerDetected: string;
  trades: ExtractedMediaTrade[];
} {
  const norm = normalizeText(pdfText);
  const isSinacor =
    norm.includes('1-BOVESPA') ||
    norm.includes('B3 RV LISTADO') ||
    norm.includes('NEGOCIOS REALIZADOS') ||
    norm.includes('NOTA DE NEGOCIACAO') ||
    norm.includes('NOTA DE CORRETAGEM');

  if (!isSinacor) {
    return { isSinacor: false, brokerDetected: '', trades: [] };
  }

  const brokerDetected = detectBrokerFromNote(pdfText);
  const tradeDate = detectDateFromNote(pdfText, fileName);
  const totalFees = detectTotalFeesFromNote(pdfText);

  // Normalize text into compact lines and also inspect concatenated stream for wrapped lines
  const lines = pdfText
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  interface RawParsedRow {
    side: 'buy' | 'sell';
    spec: string;
    quantity: number;
    unitPrice: number;
    totalValue: number;
  }

  const rawRows: RawParsedRow[] = [];

  // Pattern 1: Standard single-line SINACOR row
  // Example: "1-BOVESPA C VISTA ITAUUNIBANCO PN N1 2 42,42 84,84 D"
  // Example: "1-BOVESPA C FRACIONARIO BRASIL ON NM # 90 17,13 1.541,70 D"
  const singleLineRegex =
    /(?:1-?BOVESPA|B3\s+RV\s+LISTADO|BOVESPA)\s+([CV])\s+(?:VISTA|FRACION[AÁ]RIO|OPCAO\s+DE\s+COMPRA|OPCAO\s+DE\s+VENDA|TERMO|MERCADO\s+A\s+VISTA)\s+(.+?)\s+(\d+(?:\.\d{3})*(?:,\d+)?)\s+(\d+(?:\.\d{3})*,\d{2,4})\s+(\d+(?:\.\d{3})*,\d{2})\s*([DC])?\b/i;

  for (let i = 0; i < lines.length; i++) {
    // Try current line, and also join with next 1-2 lines if pdf-parse split a single row
    const candidates = [
      lines[i],
      i + 1 < lines.length ? `${lines[i]} ${lines[i + 1]}` : '',
      i + 2 < lines.length ? `${lines[i]} ${lines[i + 1]} ${lines[i + 2]}` : '',
    ];

    let matched = false;
    for (let span = 0; span < candidates.length; span++) {
      const textCandidate = candidates[span];
      if (!textCandidate) continue;
      // Only start from a market marker to avoid double-matching shifted windows
      if (!/^(?:1-?BOVESPA|B3\s+RV\s+LISTADO|BOVESPA)\b/i.test(textCandidate)) break;

      const m = textCandidate.match(singleLineRegex);
      if (m) {
        const side: 'buy' | 'sell' = m[1].toUpperCase() === 'V' ? 'sell' : 'buy';
        const spec = m[2].replace(/\s+[#@2D8]+\s*$/g, '').trim();
        const qty = parseBrNum(m[3]);
        const unitPrice = parseBrNum(m[4]);
        const totalValue = parseBrNum(m[5]);

        if (qty > 0 && (unitPrice > 0 || totalValue > 0)) {
          const finalPrice = unitPrice > 0 ? unitPrice : Number((totalValue / qty).toFixed(4));
          const finalTotal = totalValue > 0 ? totalValue : Number((qty * finalPrice).toFixed(2));
          rawRows.push({
            side,
            spec,
            quantity: qty,
            unitPrice: finalPrice,
            totalValue: finalTotal,
          });
          i += span;
          matched = true;
          break;
        }
      }
    }
    void matched;
  }

  // Fallback Pattern 2: Sometimes pdf-parse strips spaces between 1-BOVESPA and C (e.g. "1-BOVESPACVISTA...")
  if (rawRows.length === 0) {
    const joined = lines.join(' ');
    const looseRegex =
      /(?:1-?BOVESPA|B3\s*RV\s*LISTADO)\s*([CV])\s*(?:VISTA|FRACION[AÁ]RIO)\s+([A-Z0-9\s./&-]{3,60}?)\s+(\d+(?:\.\d{3})*)\s+(\d+(?:\.\d{3})*,\d{2})\s+(\d+(?:\.\d{3})*,\d{2})\s*([DC])/gi;
    let m: RegExpExecArray | null;
    while ((m = looseRegex.exec(joined)) !== null) {
      const side: 'buy' | 'sell' = m[1].toUpperCase() === 'V' ? 'sell' : 'buy';
      const spec = m[2].replace(/\s+[#@2D8]+\s*$/g, '').trim();
      const qty = parseBrNum(m[3]);
      const unitPrice = parseBrNum(m[4]);
      const totalValue = parseBrNum(m[5]);
      if (qty > 0 && unitPrice > 0) {
        rawRows.push({
          side,
          spec,
          quantity: qty,
          unitPrice,
          totalValue: totalValue > 0 ? totalValue : Number((qty * unitPrice).toFixed(2)),
        });
      }
    }
  }

  // Fallback Pattern 3: C/V + VISTA/FRACIONARIO rows where 1-BOVESPA appeared in a separate column/block
  if (rawRows.length === 0) {
    const cvRegex =
      /(?:^|\s)([CV])\s+(?:VISTA|FRACION[AÁ]RIO)\s+(.+?)\s+(\d+(?:\.\d{3})*(?:,\d+)?)\s+(\d+(?:\.\d{3})*,\d{2,4})\s+(\d+(?:\.\d{3})*,\d{2})(?:\s*[DC])?\b/i;
    for (let i = 0; i < lines.length; i++) {
      const candidate = lines[i];
      if (!/^(?:[CV]\s+)?(?:VISTA|FRACION[AÁ]RIO)\b|^[CV]\s+(?:VISTA|FRACION[AÁ]RIO)\b/i.test(candidate)) {
        if (!/\b[CV]\s+(?:VISTA|FRACION[AÁ]RIO)\b/i.test(candidate)) continue;
      }
      const m = candidate.match(cvRegex);
      if (m) {
        const side: 'buy' | 'sell' = m[1].toUpperCase() === 'V' ? 'sell' : 'buy';
        const spec = m[2].replace(/\s+[#@2D8]+\s*$/g, '').trim();
        const qty = parseBrNum(m[3]);
        const unitPrice = parseBrNum(m[4]);
        const totalValue = parseBrNum(m[5]);
        if (qty > 0 && (unitPrice > 0 || totalValue > 0)) {
          const finalPrice = unitPrice > 0 ? unitPrice : Number((totalValue / qty).toFixed(4));
          rawRows.push({
            side,
            spec,
            quantity: qty,
            unitPrice: finalPrice,
            totalValue: totalValue > 0 ? totalValue : Number((qty * finalPrice).toFixed(2)),
          });
        }
      }
    }
  }

  const grossSum = rawRows.reduce((s, r) => s + r.totalValue, 0);

  const trades: ExtractedMediaTrade[] = rawRows.map((row) => {
    const { ticker, category } = resolveTickerFromSpec(row.spec, knownAssets);
    const allocatedFee =
      totalFees > 0 && grossSum > 0
        ? Number(((row.totalValue / grossSum) * totalFees).toFixed(2))
        : 0;
    const needsTickerReview = !ticker;

    return {
      sourceFile: fileName,
      sourceFileIndex: fileIndex,
      ticker,
      productName: row.spec,
      type: row.side,
      date: tradeDate,
      time: '',
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      totalValue: row.totalValue,
      fees: allocatedFee,
      currency: 'BRL',
      category,
      broker: brokerDetected,
      status: 'Nota SINACOR',
      needsTickerReview,
      confidence: needsTickerReview ? 'medium' : 'high',
      observation: needsTickerReview
        ? `Lido da Nota PDF (${row.spec}) — confirme o ticker antes de importar`
        : `Extraído diretamente da Nota de Corretagem PDF (${row.spec})`,
    };
  });

  return { isSinacor: true, brokerDetected, trades };
}
