import type {
  CompanyStatementsBundle,
  DiagnosticBadge,
  MarketStatement,
  RawBalanceSheet,
  RawDRE,
  StatementMultiples,
} from '../src/types/index.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const SCREENER_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const DETAIL_CACHE_TTL_MS = 20 * 60 * 1000;

export interface FundamentusStockRow {
  ticker: string;
  companyName: string;
  sector: string;
  price: number;
  pl: number;
  pvp: number;
  psr: number;
  dy: number;
  evEbitda: number;
  margemBruta: number;
  margemEbit: number;
  margemLiquida: number;
  liquidezCorrente: number;
  roic: number;
  roe: number;
  liq2Meses: number;
  patrimonioLiquido: number; // in R$
  divBrutaPatrim: number;
  cagrReceita5a: number;
}

export interface FundamentusFiiRow {
  ticker: string;
  segment: string;
  price: number;
  ffoYield: number;
  dy: number;
  pvp: number;
  marketCap: number; // in R$
  liquidity: number;
  propertyCount: number;
  capRate: number;
  vacancy: number;
}

const KNOWN_TICKER_SECTORS: Record<string, string> = {
  // Bancos e Financeiro
  ITUB4: 'Bancos e Serviços Financeiros',
  ITUB3: 'Bancos e Serviços Financeiros',
  ITSA4: 'Bancos e Serviços Financeiros',
  ITSA3: 'Bancos e Serviços Financeiros',
  BBAS3: 'Bancos e Serviços Financeiros',
  BBDC4: 'Bancos e Serviços Financeiros',
  BBDC3: 'Bancos e Serviços Financeiros',
  SANB11: 'Bancos e Serviços Financeiros',
  SANB4: 'Bancos e Serviços Financeiros',
  SANB3: 'Bancos e Serviços Financeiros',
  BPAC11: 'Bancos e Serviços Financeiros',
  B3SA3: 'Bancos e Serviços Financeiros',
  BRSR6: 'Bancos e Serviços Financeiros',
  BRSR3: 'Bancos e Serviços Financeiros',
  ABCB4: 'Bancos e Serviços Financeiros',
  BEES3: 'Bancos e Serviços Financeiros',
  BEES4: 'Bancos e Serviços Financeiros',
  BMGB4: 'Bancos e Serviços Financeiros',
  PINE4: 'Bancos e Serviços Financeiros',
  BPAN4: 'Bancos e Serviços Financeiros',
  BRBI11: 'Bancos e Serviços Financeiros',
  BGIP4: 'Bancos e Serviços Financeiros',
  BSLI3: 'Bancos e Serviços Financeiros',
  // Seguros
  BBSE3: 'Seguros e Previdência',
  CXSE3: 'Seguros e Previdência',
  PSSA3: 'Seguros e Previdência',
  IRBR3: 'Seguros e Previdência',
  WIZC3: 'Seguros e Previdência',
  // Energia Elétrica
  EGIE3: 'Energia Elétrica',
  TAEE11: 'Energia Elétrica',
  TAEE4: 'Energia Elétrica',
  TAEE3: 'Energia Elétrica',
  ISAE4: 'Energia Elétrica',
  ISAE3: 'Energia Elétrica',
  TRPL4: 'Energia Elétrica',
  EQTL3: 'Energia Elétrica',
  CPFE3: 'Energia Elétrica',
  CPLE6: 'Energia Elétrica',
  CPLE3: 'Energia Elétrica',
  CMIG4: 'Energia Elétrica',
  CMIG3: 'Energia Elétrica',
  ELET3: 'Energia Elétrica',
  ELET6: 'Energia Elétrica',
  AXIA6: 'Energia Elétrica',
  AURE3: 'Energia Elétrica',
  ENGI11: 'Energia Elétrica',
  ALUP11: 'Energia Elétrica',
  NEOE3: 'Energia Elétrica',
  ENEV3: 'Energia Elétrica',
  CLSC4: 'Energia Elétrica',
  CEEB3: 'Energia Elétrica',
  // Saneamento
  SAPR11: 'Saneamento e Utilidade Pública',
  SAPR4: 'Saneamento e Utilidade Pública',
  SAPR3: 'Saneamento e Utilidade Pública',
  SBSP3: 'Saneamento e Utilidade Pública',
  CSMG3: 'Saneamento e Utilidade Pública',
  AMBP3: 'Saneamento e Utilidade Pública',
  ORVR3: 'Saneamento e Utilidade Pública',
  // Petróleo, Gás & Químicos
  PETR4: 'Petróleo, Gás e Biocombustíveis',
  PETR3: 'Petróleo, Gás e Biocombustíveis',
  PRIO3: 'Petróleo, Gás e Biocombustíveis',
  BRAV3: 'Petróleo, Gás e Biocombustíveis',
  RECV3: 'Petróleo, Gás e Biocombustíveis',
  VBBR3: 'Petróleo, Gás e Biocombustíveis',
  UGPA3: 'Petróleo, Gás e Biocombustíveis',
  CSAN3: 'Petróleo, Gás e Biocombustíveis',
  RAIZ4: 'Petróleo, Gás e Biocombustíveis',
  UNIP6: 'Químicos e Petroquímicos',
  UNIP3: 'Químicos e Petroquímicos',
  BRKM5: 'Químicos e Petroquímicos',
  DEXP3: 'Químicos e Petroquímicos',
  // Mineração & Siderurgia
  VALE3: 'Mineração e Siderurgia',
  GGBR4: 'Mineração e Siderurgia',
  GOAU4: 'Mineração e Siderurgia',
  CSNA3: 'Mineração e Siderurgia',
  CMIN3: 'Mineração e Siderurgia',
  USIM5: 'Mineração e Siderurgia',
  FESA4: 'Mineração e Siderurgia',
  CBAV3: 'Mineração e Siderurgia',
  BRAP4: 'Mineração e Siderurgia',
  // Bens Industriais
  WEGE3: 'Bens Industriais e Máquinas',
  EMBR3: 'Bens Industriais e Máquinas',
  KEPL3: 'Bens Industriais e Máquinas',
  RAPT4: 'Bens Industriais e Máquinas',
  TUPY3: 'Bens Industriais e Máquinas',
  ROMI3: 'Bens Industriais e Máquinas',
  POMO4: 'Bens Industriais e Máquinas',
  FRAS3: 'Bens Industriais e Máquinas',
  MYPK3: 'Bens Industriais e Máquinas',
  LEVE3: 'Bens Industriais e Máquinas',
  SHUL4: 'Bens Industriais e Máquinas',
  TASA4: 'Bens Industriais e Máquinas',
  // Papel e Celulose
  SUZB3: 'Papel e Celulose',
  KLBN11: 'Papel e Celulose',
  KLBN4: 'Papel e Celulose',
  KLBN3: 'Papel e Celulose',
  RANI3: 'Papel e Celulose',
  DXCO3: 'Papel e Celulose',
  // Saúde
  RDOR3: 'Saúde e Farmacêutico',
  RADL3: 'Saúde e Farmacêutico',
  FLRY3: 'Saúde e Farmacêutico',
  HAPV3: 'Saúde e Farmacêutico',
  HYPE3: 'Saúde e Farmacêutico',
  ODPV3: 'Saúde e Farmacêutico',
  PNVL3: 'Saúde e Farmacêutico',
  MATD3: 'Saúde e Farmacêutico',
  BLAU3: 'Saúde e Farmacêutico',
  ONCO3: 'Saúde e Farmacêutico',
  // Consumo e Varejo
  LREN3: 'Consumo e Varejo',
  MGLU3: 'Consumo e Varejo',
  AZZA3: 'Consumo e Varejo',
  VIVA3: 'Consumo e Varejo',
  CEAB3: 'Consumo e Varejo',
  GUAR3: 'Consumo e Varejo',
  PETZ3: 'Consumo e Varejo',
  SMFT3: 'Consumo e Varejo',
  GRND3: 'Consumo e Varejo',
  VULC3: 'Consumo e Varejo',
  ALPA4: 'Consumo e Varejo',
  ASAI3: 'Consumo e Varejo',
  PCAR3: 'Consumo e Varejo',
  GMAT3: 'Consumo e Varejo',
  // Alimentos & Agronegócio
  ABEV3: 'Alimentos e Bebidas',
  JBSS3: 'Alimentos e Bebidas',
  BRFS3: 'Alimentos e Bebidas',
  MRFG3: 'Alimentos e Bebidas',
  BEEF3: 'Alimentos e Bebidas',
  SLCE3: 'Alimentos e Bebidas',
  MDIA3: 'Alimentos e Bebidas',
  SMTO3: 'Alimentos e Bebidas',
  AGRO3: 'Alimentos e Bebidas',
  TTEN3: 'Alimentos e Bebidas',
  JALL3: 'Alimentos e Bebidas',
  CAML3: 'Alimentos e Bebidas',
  // Telecom & Tecnologia
  VIVT3: 'Telecomunicações e Tecnologia',
  TIMS3: 'Telecomunicações e Tecnologia',
  TOTS3: 'Telecomunicações e Tecnologia',
  INTB3: 'Telecomunicações e Tecnologia',
  LWSA3: 'Telecomunicações e Tecnologia',
  POSI3: 'Telecomunicações e Tecnologia',
  CASH3: 'Telecomunicações e Tecnologia',
  FIQE3: 'Telecomunicações e Tecnologia',
  DESK3: 'Telecomunicações e Tecnologia',
  BMOB3: 'Telecomunicações e Tecnologia',
  // Logística & Transportes
  RENT3: 'Logística e Transportes',
  RAIL3: 'Logística e Transportes',
  CCRO3: 'Logística e Transportes',
  MOTV3: 'Logística e Transportes',
  ECOR3: 'Logística e Transportes',
  STBP3: 'Logística e Transportes',
  MOVI3: 'Logística e Transportes',
  VAMO3: 'Logística e Transportes',
  JSLG3: 'Logística e Transportes',
  HBSA3: 'Logística e Transportes',
  LOGN3: 'Logística e Transportes',
  AZUL4: 'Logística e Transportes',
  // Construção Civil & Imobiliário
  CYRE3: 'Construção Civil e Imobiliário',
  CURY3: 'Construção Civil e Imobiliário',
  DIRR3: 'Construção Civil e Imobiliário',
  EZTC3: 'Construção Civil e Imobiliário',
  MRVE3: 'Construção Civil e Imobiliário',
  TEND3: 'Construção Civil e Imobiliário',
  PLPL3: 'Construção Civil e Imobiliário',
  LAVV3: 'Construção Civil e Imobiliário',
  EVEN3: 'Construção Civil e Imobiliário',
  JHSF3: 'Construção Civil e Imobiliário',
  MULT3: 'Construção Civil e Imobiliário',
  ALOS3: 'Construção Civil e Imobiliário',
  IGTI11: 'Construção Civil e Imobiliário',
  LOGG3: 'Construção Civil e Imobiliário',
  // Educação
  YDUQ3: 'Educação e Serviços',
  COGN3: 'Educação e Serviços',
  ANIM3: 'Educação e Serviços',
  SEER3: 'Educação e Serviços',
};

function parseBRFloat(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/[R$%\s]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === 'N/A') return 0;
  // Fundamentus always formats numbers in pt-BR: "." is thousand separator, "," is decimal separator
  const normalized = cleaned.replace(/\./g, '').replace(',', '.');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeB3Sector(rawSector: string, rawSubsector: string, ticker: string, companyName: string): string {
  if (KNOWN_TICKER_SECTORS[ticker]) return KNOWN_TICKER_SECTORS[ticker];

  const text = `${rawSector} ${rawSubsector} ${companyName}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

  if (/(PREVIDENCIA|SEGURO|RESSEGURO)/.test(text)) return 'Seguros e Previdência';
  if (/(INTERMEDIARIOS FINANCEIROS|BANCO|FINANCEIR|CREDITO|BANESTES|BANRISUL|BRADESCO|ITAU|SANTANDER|BTG)/.test(text)) {
    return 'Bancos e Serviços Financeiros';
  }
  if (/(ENERGIA ELETRICA|TRANSMISSAO|GERACAO|ELETRIC|COPEL|CEMIG|ELETRO|TAESA|ENGIE|CPFL|EQUATORIAL|NEOENERGIA)/.test(text)) {
    return 'Energia Elétrica';
  }
  if (/(AGUA E SANEAMENTO|SANEAMENTO|SABESP|SANEPAR|COPASA)/.test(text)) return 'Saneamento e Utilidade Pública';
  if (/(PETROLEO|GAS|BIOCOMBUSTIV|PETROBRAS|ULTRAPAR|VIBRA|COSAN|RAIZEN)/.test(text)) {
    return 'Petróleo, Gás e Biocombustíveis';
  }
  if (/(QUIMIC|PETROQUIM|FERTILIZ|UNIPAR|BRASKEM)/.test(text)) return 'Químicos e Petroquímicos';
  if (/(MINERACAO|SIDERURG|METALURG|FERRO|ACO|VALE|GERDAU|USIMINAS|CSN)/.test(text)) return 'Mineração e Siderurgia';
  if (/(MADEIRA|PAPEL|CELULOSE|SUZANO|KLABIN|IRANI)/.test(text)) return 'Papel e Celulose';
  if (/(MAQUINAS|EQUIPAMENTOS|MATERIAL DE TRANSPORTE|AERONAUT|WEG|EMBRAER|RANDON|MARCOPOLO|TUPY|KEPLER|ROMI)/.test(text)) {
    return 'Bens Industriais e Máquinas';
  }
  if (/(SAUDE|MEDICAMENT|HOSPITAL|FARMAC|DIAGNOSTIC|DROGASIL|FLEURY|HAPVIDA|HYPERA|REDE D)/.test(text)) {
    return 'Saúde e Farmacêutico';
  }
  if (/(ALIMENTOS|BEBIDAS|AGROPECUARIA|CARNES|ACUCAR|AMBEV|JBS|BRF|MARFRIG|MINERVA|SLC|SAO MARTINHO)/.test(text)) {
    return 'Alimentos e Bebidas';
  }
  if (/(TELECOM|COMPUTADORES|PROGRAMAS|SOFTWARE|TECNOLOGIA|TOTVS|VIVO|TIM|INTELBRAS|LOCAWEB)/.test(text)) {
    return 'Telecomunicações e Tecnologia';
  }
  if (/(TRANSPORTE|LOGISTICA|RODOVIAS|FERROVI|PORTOS|LOCACAO DE VEICULOS|LOCALIZA|RUMO|CCR|ECORODOVIAS|JSL|VAMOS)/.test(text)) {
    return 'Logística e Transportes';
  }
  if (/(CONSTRUCAO CIVIL|INCORPORA|EXPLORACAO DE IMOVEIS|SHOPPING|CYRELA|CURY|DIRECIONAL|MULTIPLAN|ALLOS|MRV|EZTEC)/.test(text)) {
    return 'Construção Civil e Imobiliário';
  }
  if (/(COMERCIO|VAREJO|TECIDOS|VESTUARIO|CALCADOS|RENNER|MAGAZINE|ASSAI|CARREFOUR|GRENDENE|VIVA|SMARTFIT)/.test(text)) {
    return 'Consumo e Varejo';
  }
  if (/(EDUCACAO|ENSINO|COGNA|YDUQS|ANIMA|SER EDUCACIONAL)/.test(text)) return 'Educação e Serviços';

  if (rawSector && rawSector !== '-') return rawSector;
  return 'Outros Setores B3';
}

export function computeLiveDiagnosticBadges(m: StatementMultiples, isBankOrFii = false): DiagnosticBadge[] {
  const badges: DiagnosticBadge[] = [];

  if (m.roe >= 18) {
    badges.push({
      id: 'high-roe',
      label: `ROE ${m.roe.toFixed(1)}%`,
      tone: 'positive',
      description: `Retorno sobre Patrimônio Líquido real de ${m.roe.toFixed(1)}%.`,
    });
  } else if (m.roe < 0) {
    badges.push({
      id: 'neg-roe',
      label: 'Prejuízo (ROE < 0)',
      tone: 'danger',
      description: 'Empresa com prejuízo acumulado nos últimos 12 meses.',
    });
  }

  if (m.pvp > 0 && m.pvp <= 1.0) {
    badges.push({
      id: 'discount-pvp',
      label: `Desconto P/VP ${m.pvp.toFixed(2)}x`,
      tone: 'positive',
      description: `Negocia abaixo do Valor Patrimonial (${m.pvp.toFixed(2)}x).`,
    });
  }

  if (m.dy >= 6) {
    badges.push({
      id: 'high-dy',
      label: `DY ${m.dy.toFixed(1)}%`,
      tone: 'positive',
      description: `Dividend Yield real acima de 6% nos últimos 12 meses.`,
    });
  }

  if (!isBankOrFii) {
    if (m.roic >= 15) {
      badges.push({
        id: 'high-roic',
        label: `ROIC ${m.roic.toFixed(1)}%`,
        tone: 'positive',
        description: `Forte retorno sobre capital investido (${m.roic.toFixed(1)}%).`,
      });
    }
    if (m.dividaLiquidaEbitda < 0) {
      badges.push({
        id: 'net-cash',
        label: 'Caixa Líquido',
        tone: 'positive',
        description: 'Caixa supera a dívida bruta.',
      });
    } else if (m.dividaLiquidaEbitda >= 3.5) {
      badges.push({
        id: 'high-debt',
        label: `Dív/EBITDA ${m.dividaLiquidaEbitda.toFixed(1)}x`,
        tone: 'danger',
        description: `Alavancagem elevada (${m.dividaLiquidaEbitda.toFixed(2)}x).`,
      });
    }
  }

  if (m.pl > 0 && m.pl <= 8 && m.roe >= 10) {
    badges.push({
      id: 'cheap-pl',
      label: `P/L ${m.pl.toFixed(1)}x`,
      tone: 'positive',
      description: 'Múltiplo Preço/Lucro comprimido com rentabilidade positiva.',
    });
  }

  if (badges.length === 0) {
    badges.push({
      id: 'b3-live',
      label: 'B3 Ao Vivo',
      tone: 'neutral',
      description: 'Indicadores reais atualizados via Fundamentus.',
    });
  }

  return badges;
}

// Convert a Fundamentus resultado.php stock row into a MarketStatement (LTM)
export function stockRowToStatement(row: FundamentusStockRow): MarketStatement {
  const equityMi = Number((row.patrimonioLiquido / 1_000_000).toFixed(1));
  const marketCapMi =
    equityMi > 0 && row.pvp > 0 ? Number((equityMi * row.pvp).toFixed(1)) : 0;
  const netIncomeMi =
    marketCapMi > 0 && row.pl > 0
      ? Number((marketCapMi / row.pl).toFixed(1))
      : equityMi > 0 && row.roe !== 0
      ? Number(((equityMi * row.roe) / 100).toFixed(1))
      : 0;
  const revenueMi =
    marketCapMi > 0 && row.psr > 0
      ? Number((marketCapMi / row.psr).toFixed(1))
      : netIncomeMi !== 0 && row.margemLiquida !== 0
      ? Number(((netIncomeMi / row.margemLiquida) * 100).toFixed(1))
      : 0;

  const isBank =
    row.sector === 'Bancos e Serviços Financeiros' ||
    row.sector === 'Seguros e Previdência' ||
    (row.liquidezCorrente === 0 && row.evEbitda === 0 && row.roic === 0);

  // Derive Dív. Líq / EBITDA cleanly from Fundamentus columns when non-bank
  const netDebtMi = !isBank && equityMi > 0 ? Number((equityMi * row.divBrutaPatrim).toFixed(1)) : 0;
  const evMi = marketCapMi > 0 ? marketCapMi + netDebtMi : 0;
  const ebitdaMi =
    !isBank && row.evEbitda > 0 && evMi > 0
      ? Number((evMi / row.evEbitda).toFixed(1))
      : !isBank && revenueMi > 0 && row.margemEbit !== 0
      ? Number(((revenueMi * row.margemEbit) / 100).toFixed(1))
      : 0;

  let dividaLiquidaEbitda = 0;
  if (!isBank && ebitdaMi > 0) {
    const rawRatio = netDebtMi / ebitdaMi;
    if (Number.isFinite(rawRatio) && Math.abs(rawRatio) < 40) {
      dividaLiquidaEbitda = Number(rawRatio.toFixed(2));
    }
  }

  const margemEbitda =
    !isBank && revenueMi > 0 && ebitdaMi > 0
      ? Number(((ebitdaMi / revenueMi) * 100).toFixed(2))
      : row.margemEbit;

  const multiples: StatementMultiples = {
    roe: Number(row.roe.toFixed(2)),
    roic: Number(row.roic.toFixed(2)),
    margemBruta: Number(row.margemBruta.toFixed(2)),
    margemEbitda: Number(margemEbitda.toFixed(2)),
    margemLiquida: Number(row.margemLiquida.toFixed(2)),
    dividaLiquidaEbitda,
    liquidezCorrente: Number(row.liquidezCorrente.toFixed(2)),
    pl: Number(row.pl.toFixed(2)),
    pvp: Number(row.pvp.toFixed(2)),
    evEbitda: Number(row.evEbitda.toFixed(2)),
    dy: Number(row.dy.toFixed(2)),
    cagrReceita5a: Number(row.cagrReceita5a.toFixed(2)),
  };

  const dre: RawDRE = {
    receitaLiquida: revenueMi,
    custoBensServicos: revenueMi > 0 ? Number((revenueMi * Math.max(0, 1 - row.margemBruta / 100)).toFixed(1)) : 0,
    lucroBruto: revenueMi > 0 ? Number(((revenueMi * row.margemBruta) / 100).toFixed(1)) : 0,
    despesasOperacionais: 0,
    ebit: revenueMi > 0 ? Number(((revenueMi * row.margemEbit) / 100).toFixed(1)) : 0,
    ebitda: ebitdaMi,
    resultadoFinanceiro: 0,
    impostoRenda: 0,
    lucroLiquido: netIncomeMi,
  };

  const balanceSheet: RawBalanceSheet = {
    ativoTotal: equityMi > 0 ? Number((equityMi * 2.2).toFixed(1)) : 0,
    ativoCirculante: 0,
    caixaEquivalentes: 0,
    passivoCirculante: 0,
    dividaBruta: Math.max(0, netDebtMi),
    dividaLiquida: netDebtMi,
    patrimonioLiquido: equityMi,
  };

  const nowIso = new Date().toISOString();
  return {
    id: `${row.ticker}_LTM`,
    ticker: row.ticker,
    companyName: row.companyName || row.ticker,
    sector: row.sector,
    periodType: 'LTM',
    periodLabel: 'LTM (Fundamentus B3)',
    fiscalYear: new Date().getFullYear(),
    priceAtPeriod: row.price,
    marketCap: marketCapMi,
    dre,
    balanceSheet,
    multiples,
    badges: computeLiveDiagnosticBadges(multiples, isBank),
    updatedAt: nowIso,
    source: 'Fundamentus (B3 Ao Vivo)',
  };
}

export function fiiRowToStatement(row: FundamentusFiiRow): MarketStatement {
  const sector = row.segment ? `FIIs — ${row.segment}` : 'FIIs — Outros';
  const marketCapMi = Number((row.marketCap / 1_000_000).toFixed(1));
  const equityMi = row.pvp > 0 && marketCapMi > 0 ? Number((marketCapMi / row.pvp).toFixed(1)) : marketCapMi;

  const multiples: StatementMultiples = {
    roe: Number(row.ffoYield.toFixed(2)), // FFO Yield shown in profitability slot for FIIs
    roic: Number(row.capRate.toFixed(2)), // Cap Rate shown in ROIC slot for FIIs
    margemBruta: 0,
    margemEbitda: 0,
    margemLiquida: Number((100 - row.vacancy).toFixed(1)), // Ocupação (100% - Vacância)
    dividaLiquidaEbitda: 0,
    liquidezCorrente: 0,
    pl: row.ffoYield > 0 ? Number((100 / row.ffoYield).toFixed(2)) : 0,
    pvp: Number(row.pvp.toFixed(2)),
    evEbitda: 0,
    dy: Number(row.dy.toFixed(2)),
  };

  const badges: DiagnosticBadge[] = [];
  if (row.pvp > 0 && row.pvp <= 0.98) {
    badges.push({
      id: 'fii-discount',
      label: `Desconto P/VP ${row.pvp.toFixed(2)}x`,
      tone: 'positive',
      description: `Cota negociando com desconto frente ao valor patrimonial.`,
    });
  }
  if (row.dy >= 9) {
    badges.push({
      id: 'fii-dy',
      label: `DY ${row.dy.toFixed(1)}%`,
      tone: 'positive',
      description: `Rendimento isento de IR de ${row.dy.toFixed(1)}% nos últimos 12 meses.`,
    });
  }
  if (row.vacancy > 15) {
    badges.push({
      id: 'fii-vac',
      label: `Vacância ${row.vacancy.toFixed(1)}%`,
      tone: 'warning',
      description: `Vacância média de ${row.vacancy.toFixed(1)}%.`,
    });
  }
  if (badges.length === 0) {
    badges.push({
      id: 'fii-live',
      label: row.segment || 'FII B3',
      tone: 'neutral',
      description: 'Dados reais atualizados via Fundamentus.',
    });
  }

  return {
    id: `${row.ticker}_LTM`,
    ticker: row.ticker,
    companyName: `${row.ticker} (${row.segment || 'FII'})`,
    sector,
    periodType: 'LTM',
    periodLabel: 'LTM (FIIs B3)',
    fiscalYear: new Date().getFullYear(),
    priceAtPeriod: row.price,
    marketCap: marketCapMi,
    dre: {
      receitaLiquida: 0,
      custoBensServicos: 0,
      lucroBruto: 0,
      despesasOperacionais: 0,
      ebit: 0,
      ebitda: 0,
      resultadoFinanceiro: 0,
      impostoRenda: 0,
      lucroLiquido: 0,
    },
    balanceSheet: {
      ativoTotal: equityMi,
      ativoCirculante: 0,
      caixaEquivalentes: 0,
      passivoCirculante: 0,
      dividaBruta: 0,
      dividaLiquida: 0,
      patrimonioLiquido: equityMi,
    },
    multiples,
    badges,
    updatedAt: new Date().toISOString(),
    source: 'Fundamentus FIIs (B3 Ao Vivo)',
  };
}

// =========================================================================
// Live Fetchers with Memory Cache
// =========================================================================
let stocksCache: { allByTicker: Map<string, FundamentusStockRow>; liquidRows: FundamentusStockRow[]; ts: number } | null = null;
let fiisCache: { allByTicker: Map<string, FundamentusFiiRow>; liquidRows: FundamentusFiiRow[]; ts: number } | null = null;
const detailCache = new Map<string, { bundle: CompanyStatementsBundle; ts: number }>();

export async function fetchFundamentusAllStocks(force = false) {
  if (!force && stocksCache && Date.now() - stocksCache.ts < SCREENER_CACHE_TTL_MS) {
    return stocksCache;
  }

  const resp = await fetch('https://www.fundamentus.com.br/resultado.php', {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) throw new Error(`Fundamentus resultado.php HTTP ${resp.status}`);

  const html = new TextDecoder('latin1').decode(await resp.arrayBuffer());
  const tbody = html.match(/<tbody[\s\S]*?<\/tbody>/i)?.[0] || '';
  const trMatches = Array.from(tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));

  const allByTicker = new Map<string, FundamentusStockRow>();
  const liquidRows: FundamentusStockRow[] = [];

  for (const tr of trMatches) {
    const rowHtml = tr[1];
    const tds = Array.from(rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) => m[1]);
    if (tds.length < 21) continue;

    const ticker = tds[0].replace(/<[^>]+>/g, '').trim().toUpperCase();
    if (!ticker || !/^[A-Z0-9]{4,7}$/.test(ticker)) continue;

    const titleMatch = tds[0].match(/title="([^"]+)"/i);
    const companyName = titleMatch ? decodeHtmlEntities(titleMatch[1]) : ticker;

    const price = parseBRFloat(tds[1]);
    const pl = parseBRFloat(tds[2]);
    const pvp = parseBRFloat(tds[3]);
    const psr = parseBRFloat(tds[4]);
    const dy = parseBRFloat(tds[5]);
    const evEbitda = parseBRFloat(tds[11]);
    const margemBruta = parseBRFloat(tds[12]);
    const margemEbit = parseBRFloat(tds[13]);
    const margemLiquida = parseBRFloat(tds[14]);
    const liquidezCorrente = parseBRFloat(tds[15]);
    const roic = parseBRFloat(tds[16]);
    const roe = parseBRFloat(tds[17]);
    const liq2Meses = parseBRFloat(tds[18]);
    const patrimonioLiquido = parseBRFloat(tds[19]);
    const divBrutaPatrim = parseBRFloat(tds[20]);
    const cagrReceita5a = tds[21] ? parseBRFloat(tds[21]) : 0;

    const sector = normalizeB3Sector('', '', ticker, companyName);

    const parsed: FundamentusStockRow = {
      ticker,
      companyName,
      sector,
      price,
      pl,
      pvp,
      psr,
      dy,
      evEbitda,
      margemBruta,
      margemEbit,
      margemLiquida,
      liquidezCorrente,
      roic,
      roe,
      liq2Meses,
      patrimonioLiquido,
      divBrutaPatrim,
      cagrReceita5a,
    };

    allByTicker.set(ticker, parsed);
    // Keep actively traded liquid B3 stocks (>= R$ 50k avg daily volume in last 2m and valid price)
    if (price > 0 && liq2Meses >= 50_000) {
      liquidRows.push(parsed);
    }
  }

  if (allByTicker.size === 0) {
    throw new Error('Nenhuma ação encontrada na tabela do Fundamentus.');
  }

  stocksCache = { allByTicker, liquidRows, ts: Date.now() };
  return stocksCache;
}

export async function fetchFundamentusAllFiis(force = false) {
  if (!force && fiisCache && Date.now() - fiisCache.ts < SCREENER_CACHE_TTL_MS) {
    return fiisCache;
  }

  const resp = await fetch('https://www.fundamentus.com.br/fii_resultado.php', {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) throw new Error(`Fundamentus fii_resultado.php HTTP ${resp.status}`);

  const html = new TextDecoder('latin1').decode(await resp.arrayBuffer());
  const tbody = html.match(/<tbody[\s\S]*?<\/tbody>/i)?.[0] || '';
  const trMatches = Array.from(tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));

  const allByTicker = new Map<string, FundamentusFiiRow>();
  const liquidRows: FundamentusFiiRow[] = [];

  for (const tr of trMatches) {
    const tds = Array.from(tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) =>
      decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ''))
    );
    if (tds.length < 13) continue;

    const ticker = tds[0].trim().toUpperCase();
    if (!ticker || !/^[A-Z]{4}11$/.test(ticker)) continue;

    const segment = tds[1] || 'Outros';
    const price = parseBRFloat(tds[2]);
    const ffoYield = parseBRFloat(tds[3]);
    const dy = parseBRFloat(tds[4]);
    const pvp = parseBRFloat(tds[5]);
    const marketCap = parseBRFloat(tds[6]);
    const liquidity = parseBRFloat(tds[7]);
    const propertyCount = parseBRFloat(tds[8]);
    const capRate = parseBRFloat(tds[11]);
    const vacancy = parseBRFloat(tds[12]);

    const parsed: FundamentusFiiRow = {
      ticker,
      segment,
      price,
      ffoYield,
      dy,
      pvp,
      marketCap,
      liquidity,
      propertyCount,
      capRate,
      vacancy,
    };

    allByTicker.set(ticker, parsed);
    if (price > 0 && liquidity >= 50_000) {
      liquidRows.push(parsed);
    }
  }

  fiisCache = { allByTicker, liquidRows, ts: Date.now() };
  return fiisCache;
}

export async function fetchFundamentusCompanyDetail(rawTicker: string): Promise<CompanyStatementsBundle | null> {
  const ticker = rawTicker.trim().toUpperCase().replace(/\.SA$/, '');
  const cleanTicker = /^[A-Z]{4}\d{1,2}F$/.test(ticker) ? ticker.slice(0, -1) : ticker;

  const cached = detailCache.get(cleanTicker);
  if (cached && Date.now() - cached.ts < DETAIL_CACHE_TTL_MS) {
    return cached.bundle;
  }

  const url = `https://www.fundamentus.com.br/detalhes.php?papel=${encodeURIComponent(cleanTicker)}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!resp.ok) return null;

  const html = new TextDecoder('latin1').decode(await resp.arrayBuffer());
  if (/Nenhum papel encontrado/i.test(html)) return null;

  // Collect all label -> array of values (because Receita Líquida / EBIT / Lucro Líquido appear twice: 12m then 3m!)
  const pairsMap = new Map<string, string[]>();
  const matches = Array.from(
    html.matchAll(
      /<td class="label[^"]*"[^>]*>([\s\S]*?)<\/td>\s*<td class="data[^"]*"[^>]*>([\s\S]*?)<\/td>/gi
    )
  );
  for (const m of matches) {
    const label = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '').replace(/^\?/, '')).trim();
    const val = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).trim();
    if (!label) continue;
    const arr = pairsMap.get(label) || [];
    arr.push(val);
    pairsMap.set(label, arr);
  }

  const getStr = (label: string, idx = 0) => pairsMap.get(label)?.[idx] || '';
  const getNum = (label: string, idx = 0) => parseBRFloat(getStr(label, idx));

  const price = getNum('Cotação');
  const companyName = getStr('Empresa') || getStr('FII') || cleanTicker;
  const rawSetor = getStr('Setor') || getStr('Segmento');
  const rawSubsetor = getStr('Subsetor');
  const lastBalDate = getStr('Últ balanço processado') || getStr('Data últ cot');
  const isFii = Boolean(getStr('FII') || getStr('Segmento'));

  if (price <= 0 && getNum('Valor de mercado') <= 0) return null;

  const sector = isFii
    ? `FIIs — ${rawSetor || 'Outros'}`
    : normalizeB3Sector(rawSetor, rawSubsetor, cleanTicker, companyName);

  const toMi = (v: number) => Number((v / 1_000_000).toFixed(1));
  const marketCapMi = toMi(getNum('Valor de mercado'));
  const evMi = toMi(getNum('Valor da firma'));
  const ativoTotalMi = toMi(getNum('Ativo'));
  const ativoCircMi = toMi(getNum('Ativo Circulante'));
  const disponibilidadesMi = toMi(getNum('Disponibilidades'));
  const divBrutaMi = toMi(getNum('Dív. Bruta'));
  const divLiquidaMi = toMi(getNum('Dív. Líquida'));
  const patrimLiqMi = toMi(getNum('Patrim. Líq'));

  // DRE 12M (index 0) and Last Quarter 3M (index 1)
  const isBank =
    sector === 'Bancos e Serviços Financeiros' ||
    Boolean(getStr('Result Int Financ')) ||
    Boolean(getStr('Cart. de Crédito'));

  const receita12mMi = isBank
    ? toMi(getNum('Result Int Financ', 0) + getNum('Rec Serviços', 0))
    : toMi(getNum('Receita Líquida', 0));
  const receita3mMi = isBank
    ? toMi(getNum('Result Int Financ', 1) + getNum('Rec Serviços', 1))
    : toMi(getNum('Receita Líquida', 1));
  const ebit12mMi = toMi(getNum('EBIT', 0));
  const ebit3mMi = toMi(getNum('EBIT', 1));
  const lucro12mMi = toMi(getNum('Lucro Líquido', 0));
  const lucro3mMi = toMi(getNum('Lucro Líquido', 1));

  const pl = getNum('P/L');
  const pvp = getNum('P/VP');
  const dy = getNum('Div. Yield');
  const roe = isFii ? getNum('FFO Yield') : getNum('ROE');
  const roic = getNum('ROIC');
  const evEbitda = getNum('EV / EBITDA');
  const liqCorr = getNum('Liquidez Corr');
  const margBruta = getNum('Marg. Bruta');
  const margEbit = getNum('Marg. EBIT');
  const margLiqRaw = getNum('Marg. Líquida');
  const margLiq =
    margLiqRaw !== 0
      ? margLiqRaw
      : receita12mMi > 0 && lucro12mMi !== 0
      ? Number(((lucro12mMi / receita12mMi) * 100).toFixed(2))
      : 0;
  const cagr5a = getNum('Cres. Rec (5a)');

  const ebitda12mMi =
    !isBank && !isFii && evEbitda > 0 && evMi > 0
      ? Number((evMi / evEbitda).toFixed(1))
      : ebit12mMi;

  const divLiqEbitda =
    !isBank && !isFii && ebitda12mMi > 0
      ? Number((divLiquidaMi / ebitda12mMi).toFixed(2))
      : 0;

  const margemEbitda =
    !isBank && !isFii && receita12mMi > 0 && ebitda12mMi > 0
      ? Number(((ebitda12mMi / receita12mMi) * 100).toFixed(2))
      : margEbit;

  const multiples: StatementMultiples = {
    roe: Number(roe.toFixed(2)),
    roic: Number(roic.toFixed(2)),
    margemBruta: Number(margBruta.toFixed(2)),
    margemEbitda: Number(margemEbitda.toFixed(2)),
    margemLiquida: Number(margLiq.toFixed(2)),
    dividaLiquidaEbitda: divLiqEbitda,
    liquidezCorrente: Number(liqCorr.toFixed(2)),
    pl: Number(pl.toFixed(2)),
    pvp: Number(pvp.toFixed(2)),
    evEbitda: Number(evEbitda.toFixed(2)),
    dy: Number(dy.toFixed(2)),
    cagrReceita5a: Number(cagr5a.toFixed(2)),
  };

  const passivoCircMi =
    liqCorr > 0 && ativoCircMi > 0 ? Number((ativoCircMi / liqCorr).toFixed(1)) : 0;

  const ltmDre: RawDRE = {
    receitaLiquida: receita12mMi,
    custoBensServicos:
      receita12mMi > 0 && margBruta > 0
        ? Number((receita12mMi * Math.max(0, 1 - margBruta / 100)).toFixed(1))
        : 0,
    lucroBruto:
      receita12mMi > 0 && margBruta > 0
        ? Number(((receita12mMi * margBruta) / 100).toFixed(1))
        : 0,
    despesasOperacionais: 0,
    ebit: ebit12mMi,
    ebitda: ebitda12mMi,
    resultadoFinanceiro: 0,
    impostoRenda: 0,
    lucroLiquido: lucro12mMi,
  };

  const bs: RawBalanceSheet = {
    ativoTotal: ativoTotalMi,
    ativoCirculante: ativoCircMi,
    caixaEquivalentes: disponibilidadesMi,
    passivoCirculante: passivoCircMi,
    dividaBruta: divBrutaMi,
    dividaLiquida: divLiquidaMi,
    patrimonioLiquido: patrimLiqMi,
  };

  const nowIso = new Date().toISOString();
  const fiscalYear = new Date().getFullYear();

  const ltm: MarketStatement = {
    id: `${cleanTicker}_LTM`,
    ticker: cleanTicker,
    companyName,
    sector,
    periodType: 'LTM',
    periodLabel: lastBalDate ? `LTM (Balanço ${lastBalDate})` : 'LTM (12M)',
    fiscalYear,
    priceAtPeriod: price,
    marketCap: marketCapMi,
    dre: ltmDre,
    balanceSheet: bs,
    multiples,
    badges: computeLiveDiagnosticBadges(multiples, isBank || isFii),
    updatedAt: nowIso,
    source: lastBalDate
      ? `Fundamentus B3 Ao Vivo · Balanço ${lastBalDate}`
      : 'Fundamentus B3 Ao Vivo',
  };

  // Real latest quarter (3M) statement when reported on Fundamentus
  const quarterly: MarketStatement[] = [];
  if (receita3mMi !== 0 || lucro3mMi !== 0) {
    const qMult: StatementMultiples = {
      ...multiples,
      margemLiquida:
        receita3mMi > 0 ? Number(((lucro3mMi / receita3mMi) * 100).toFixed(2)) : multiples.margemLiquida,
    };
    quarterly.push({
      id: `${cleanTicker}_ITR_LATEST`,
      ticker: cleanTicker,
      companyName,
      sector,
      periodType: 'ITR',
      periodLabel: lastBalDate ? `Últ. 3M (${lastBalDate})` : 'Último Trimestre',
      fiscalYear,
      priceAtPeriod: price,
      marketCap: marketCapMi,
      dre: {
        ...ltmDre,
        receitaLiquida: receita3mMi,
        ebit: ebit3mMi,
        ebitda: ebit3mMi,
        lucroLiquido: lucro3mMi,
      },
      balanceSheet: bs,
      multiples: qMult,
      badges: ltm.badges,
      updatedAt: nowIso,
      source: ltm.source,
    });
  }

  const annual: MarketStatement[] = [
    {
      ...ltm,
      id: `${cleanTicker}_DFP_LTM`,
      periodType: 'DFP',
      periodLabel: lastBalDate ? `12M até ${lastBalDate}` : `${fiscalYear} (12M)`,
    },
  ];

  const bundle: CompanyStatementsBundle = {
    ticker: cleanTicker,
    companyName,
    sector,
    ltm,
    quarterly,
    annual,
    benchmark: {
      sector,
      companyCount: 1,
      roe: multiples.roe,
      roic: multiples.roic,
      margemLiquida: multiples.margemLiquida,
      margemEbitda: multiples.margemEbitda,
      dividaLiquidaEbitda: multiples.dividaLiquidaEbitda,
      liquidezCorrente: multiples.liquidezCorrente,
      pvp: multiples.pvp,
      updatedAt: nowIso,
    },
    peers: [],
  };

  detailCache.set(cleanTicker, { bundle, ts: Date.now() });
  return bundle;
}
