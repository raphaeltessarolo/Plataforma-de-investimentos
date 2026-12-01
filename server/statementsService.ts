import type {
  CompanyStatementsBundle,
  DiagnosticBadge,
  MarketStatement,
  RawBalanceSheet,
  RawDRE,
  SectorBenchmark,
  StatementMultiples,
} from '../src/types/index.js';

interface SeedCompanyProfile {
  ticker: string;
  companyName: string;
  sector: string;
  price: number;
  marketCap: number; // R$ milhões
  annualRevenue: number; // R$ milhões
  grossMargin: number; // 0..1
  ebitdaMargin: number; // 0..1
  netMargin: number; // 0..1
  equity: number; // R$ milhões
  netDebt: number; // R$ milhões (negative = net cash)
  cash: number; // R$ milhões
  currentAssets: number;
  currentLiabilities: number;
  totalAssets: number;
  dy: number; // %
  growthRate5y: number; // annual revenue growth rate
}

const SEED_PROFILES: Record<string, SeedCompanyProfile> = {
  WEGE3: {
    ticker: 'WEGE3',
    companyName: 'WEG S.A.',
    sector: 'Bens Industriais e Máquinas',
    price: 54.8,
    marketCap: 230000,
    annualRevenue: 38200,
    grossMargin: 0.34,
    ebitdaMargin: 0.226,
    netMargin: 0.165,
    equity: 20200,
    netDebt: -3100,
    cash: 6400,
    currentAssets: 22100,
    currentLiabilities: 11800,
    totalAssets: 36500,
    dy: 1.5,
    growthRate5y: 0.18,
  },
  ITUB4: {
    ticker: 'ITUB4',
    companyName: 'Itaú Unibanco Holding S.A.',
    sector: 'Bancos e Serviços Financeiros',
    price: 36.4,
    marketCap: 356000,
    annualRevenue: 172000,
    grossMargin: 0.62,
    ebitdaMargin: 0.31,
    netMargin: 0.238,
    equity: 192000,
    netDebt: -25000,
    cash: 115000,
    currentAssets: 890000,
    currentLiabilities: 720000,
    totalAssets: 2850000,
    dy: 6.8,
    growthRate5y: 0.11,
  },
  BBAS3: {
    ticker: 'BBAS3',
    companyName: 'Banco do Brasil S.A.',
    sector: 'Bancos e Serviços Financeiros',
    price: 28.9,
    marketCap: 165000,
    annualRevenue: 158000,
    grossMargin: 0.58,
    ebitdaMargin: 0.29,
    netMargin: 0.232,
    equity: 179000,
    netDebt: -18000,
    cash: 98000,
    currentAssets: 780000,
    currentLiabilities: 640000,
    totalAssets: 2420000,
    dy: 9.4,
    growthRate5y: 0.13,
  },
  EGIE3: {
    ticker: 'EGIE3',
    companyName: 'Engie Brasil Energia S.A.',
    sector: 'Energia Elétrica',
    price: 43.2,
    marketCap: 35250,
    annualRevenue: 11400,
    grossMargin: 0.54,
    ebitdaMargin: 0.65,
    netMargin: 0.31,
    equity: 11950,
    netDebt: 17200,
    cash: 5100,
    currentAssets: 8900,
    currentLiabilities: 5800,
    totalAssets: 45200,
    dy: 7.4,
    growthRate5y: 0.09,
  },
  TAEE11: {
    ticker: 'TAEE11',
    companyName: 'Transmissora Aliança de Energia Elétrica',
    sector: 'Energia Elétrica',
    price: 35.4,
    marketCap: 12190,
    annualRevenue: 3150,
    grossMargin: 0.78,
    ebitdaMargin: 0.74,
    netMargin: 0.44,
    equity: 7020,
    netDebt: 8950,
    cash: 1450,
    currentAssets: 2750,
    currentLiabilities: 1780,
    totalAssets: 20400,
    dy: 9.8,
    growthRate5y: 0.07,
  },
  EQTL3: {
    ticker: 'EQTL3',
    companyName: 'Equatorial Energia S.A.',
    sector: 'Energia Elétrica',
    price: 33.9,
    marketCap: 42100,
    annualRevenue: 44800,
    grossMargin: 0.28,
    ebitdaMargin: 0.245,
    netMargin: 0.072,
    equity: 23100,
    netDebt: 36800,
    cash: 9200,
    currentAssets: 21400,
    currentLiabilities: 16200,
    totalAssets: 108000,
    dy: 2.3,
    growthRate5y: 0.16,
  },
  PETR4: {
    ticker: 'PETR4',
    companyName: 'Petróleo Brasileiro S.A. — Petrobras',
    sector: 'Petróleo, Gás e Biocombustíveis',
    price: 38.4,
    marketCap: 495000,
    annualRevenue: 498000,
    grossMargin: 0.51,
    ebitdaMargin: 0.48,
    netMargin: 0.215,
    equity: 418000,
    netDebt: 228000,
    cash: 68000,
    currentAssets: 168000,
    currentLiabilities: 178000,
    totalAssets: 1065000,
    dy: 14.2,
    growthRate5y: 0.12,
  },
  PRIO3: {
    ticker: 'PRIO3',
    companyName: 'PRIO S.A.',
    sector: 'Petróleo, Gás e Biocombustíveis',
    price: 44.6,
    marketCap: 39800,
    annualRevenue: 13800,
    grossMargin: 0.67,
    ebitdaMargin: 0.72,
    netMargin: 0.36,
    equity: 16900,
    netDebt: 9800,
    cash: 4600,
    currentAssets: 7900,
    currentLiabilities: 3800,
    totalAssets: 38200,
    dy: 0.5,
    growthRate5y: 0.31,
  },
  VALE3: {
    ticker: 'VALE3',
    companyName: 'Vale S.A.',
    sector: 'Mineração e Siderurgia',
    price: 61.2,
    marketCap: 277000,
    annualRevenue: 212000,
    grossMargin: 0.41,
    ebitdaMargin: 0.39,
    netMargin: 0.205,
    equity: 209000,
    netDebt: 72000,
    cash: 28000,
    currentAssets: 79000,
    currentLiabilities: 64000,
    totalAssets: 485000,
    dy: 8.6,
    growthRate5y: 0.06,
  },
  SAPR11: {
    ticker: 'SAPR11',
    companyName: 'Cia. de Saneamento do Paraná — Sanepar',
    sector: 'Saneamento e Utilidade Pública',
    price: 29.8,
    marketCap: 9010,
    annualRevenue: 6850,
    grossMargin: 0.56,
    ebitdaMargin: 0.43,
    netMargin: 0.225,
    equity: 9900,
    netDebt: 4650,
    cash: 1550,
    currentAssets: 3100,
    currentLiabilities: 1850,
    totalAssets: 19800,
    dy: 6.2,
    growthRate5y: 0.08,
  },
  SBSP3: {
    ticker: 'SBSP3',
    companyName: 'Cia. de Saneamento Básico de SP — Sabesp',
    sector: 'Saneamento e Utilidade Pública',
    price: 96.4,
    marketCap: 65880,
    annualRevenue: 28400,
    grossMargin: 0.46,
    ebitdaMargin: 0.38,
    netMargin: 0.172,
    equity: 34200,
    netDebt: 17900,
    cash: 5200,
    currentAssets: 11200,
    currentLiabilities: 8100,
    totalAssets: 68400,
    dy: 2.8,
    growthRate5y: 0.1,
  },
  B3SA3: {
    ticker: 'B3SA3',
    companyName: 'B3 S.A. — Brasil, Bolsa, Balcão',
    sector: 'Bancos e Serviços Financeiros',
    price: 11.45,
    marketCap: 62500,
    annualRevenue: 10450,
    grossMargin: 0.78,
    ebitdaMargin: 0.7,
    netMargin: 0.435,
    equity: 21500,
    netDebt: -1800,
    cash: 14800,
    currentAssets: 19500,
    currentLiabilities: 12100,
    totalAssets: 48200,
    dy: 5.4,
    growthRate5y: 0.08,
  },
  BBSE3: {
    ticker: 'BBSE3',
    companyName: 'BB Seguridade Participações S.A.',
    sector: 'Seguros e Previdência',
    price: 36.8,
    marketCap: 73600,
    annualRevenue: 11200,
    grossMargin: 0.85,
    ebitdaMargin: 0.76,
    netMargin: 0.71,
    equity: 10800,
    netDebt: -2900,
    cash: 3200,
    currentAssets: 4800,
    currentLiabilities: 2200,
    totalAssets: 16200,
    dy: 8.9,
    growthRate5y: 0.14,
  },
  RADL3: {
    ticker: 'RADL3',
    companyName: 'Raia Drogasil S.A.',
    sector: 'Saúde e Farmacêutico',
    price: 25.6,
    marketCap: 44000,
    annualRevenue: 41200,
    grossMargin: 0.278,
    ebitdaMargin: 0.078,
    netMargin: 0.034,
    equity: 6350,
    netDebt: 2950,
    cash: 980,
    currentAssets: 11800,
    currentLiabilities: 8900,
    totalAssets: 23400,
    dy: 1.4,
    growthRate5y: 0.17,
  },
  SUZB3: {
    ticker: 'SUZB3',
    companyName: 'Suzano S.A.',
    sector: 'Papel e Celulose',
    price: 59.8,
    marketCap: 75600,
    annualRevenue: 44200,
    grossMargin: 0.42,
    ebitdaMargin: 0.47,
    netMargin: 0.155,
    equity: 40800,
    netDebt: 68500,
    cash: 19200,
    currentAssets: 34500,
    currentLiabilities: 18400,
    totalAssets: 152000,
    dy: 2.6,
    growthRate5y: 0.11,
  },
  KLBN11: {
    ticker: 'KLBN11',
    companyName: 'Klabin S.A.',
    sector: 'Papel e Celulose',
    price: 21.4,
    marketCap: 26100,
    annualRevenue: 19600,
    grossMargin: 0.39,
    ebitdaMargin: 0.38,
    netMargin: 0.132,
    equity: 11600,
    netDebt: 26800,
    cash: 7400,
    currentAssets: 13800,
    currentLiabilities: 6400,
    totalAssets: 56200,
    dy: 6.1,
    growthRate5y: 0.12,
  },
  TOTS3: {
    ticker: 'TOTS3',
    companyName: 'TOTVS S.A.',
    sector: 'Telecomunicações e Tecnologia',
    price: 31.2,
    marketCap: 19200,
    annualRevenue: 5450,
    grossMargin: 0.69,
    ebitdaMargin: 0.245,
    netMargin: 0.148,
    equity: 4920,
    netDebt: -480,
    cash: 2300,
    currentAssets: 3900,
    currentLiabilities: 2100,
    totalAssets: 9400,
    dy: 1.9,
    growthRate5y: 0.19,
  },
  VIVT3: {
    ticker: 'VIVT3',
    companyName: 'Telefônica Brasil S.A. (Vivo)',
    sector: 'Telecomunicações e Tecnologia',
    price: 52.8,
    marketCap: 86800,
    annualRevenue: 55200,
    grossMargin: 0.49,
    ebitdaMargin: 0.41,
    netMargin: 0.102,
    equity: 69800,
    netDebt: 11200,
    cash: 5800,
    currentAssets: 19400,
    currentLiabilities: 18900,
    totalAssets: 122000,
    dy: 6.5,
    growthRate5y: 0.06,
  },
  RENT3: {
    ticker: 'RENT3',
    companyName: 'Localiza Rent a Car S.A.',
    sector: 'Logística e Transportes',
    price: 42.5,
    marketCap: 45400,
    annualRevenue: 36800,
    grossMargin: 0.34,
    ebitdaMargin: 0.34,
    netMargin: 0.078,
    equity: 24500,
    netDebt: 31200,
    cash: 11400,
    currentAssets: 22100,
    currentLiabilities: 14600,
    totalAssets: 81400,
    dy: 3.2,
    growthRate5y: 0.22,
  },
  ABEV3: {
    ticker: 'ABEV3',
    companyName: 'Ambev S.A.',
    sector: 'Alimentos e Bebidas',
    price: 13.1,
    marketCap: 206000,
    annualRevenue: 84500,
    grossMargin: 0.51,
    ebitdaMargin: 0.33,
    netMargin: 0.178,
    equity: 88900,
    netDebt: -14500,
    cash: 18200,
    currentAssets: 42000,
    currentLiabilities: 36500,
    totalAssets: 138000,
    dy: 5.9,
    growthRate5y: 0.08,
  },
};

export function computeDiagnosticBadges(m: StatementMultiples): DiagnosticBadge[] {
  const badges: DiagnosticBadge[] = [];

  if (m.roe >= 18 && m.roic >= 14) {
    badges.push({
      id: 'high-efficiency',
      label: 'Alta Eficiência',
      tone: 'positive',
      description: 'ROE >= 18% e ROIC >= 14% indicam geração consistente de valor sobre capital.',
    });
  } else if (m.roe >= 14) {
    badges.push({
      id: 'solid-profitability',
      label: 'Boa Rentabilidade',
      tone: 'positive',
      description: 'Retorno sobre patrimônio acima da média histórica do mercado.',
    });
  }

  if (m.dividaLiquidaEbitda <= 0) {
    badges.push({
      id: 'net-cash',
      label: 'Caixa Líquido',
      tone: 'positive',
      description: 'Caixa e equivalentes superam a dívida bruta total.',
    });
  } else if (m.dividaLiquidaEbitda <= 1.8 && m.liquidezCorrente >= 1.2) {
    badges.push({
      id: 'financial-health',
      label: 'Forte Saúde Financeira',
      tone: 'positive',
      description: 'Baixa alavancagem (< 1.8x EBITDA) combinada com liquidez confortável.',
    });
  } else if (m.dividaLiquidaEbitda > 3.2) {
    badges.push({
      id: 'high-leverage',
      label: 'Alerta de Alavancagem',
      tone: 'danger',
      description: 'Dívida Líquida/EBITDA acima de 3,2x requer atenção ao custo de rolagem.',
    });
  } else if (m.dividaLiquidaEbitda > 2.5) {
    badges.push({
      id: 'moderate-leverage',
      label: 'Alavancagem Elevada',
      tone: 'warning',
      description: 'Dívida Líquida/EBITDA entre 2,5x e 3,2x exige acompanhamento.',
    });
  }

  if (m.margemLiquida >= 20) {
    badges.push({
      id: 'high-margin',
      label: 'Margens Premium',
      tone: 'positive',
      description: 'Margem líquida superior a 20% sinaliza forte poder de precificação ou fosso competitivo.',
    });
  } else if (m.margemLiquida < 6) {
    badges.push({
      id: 'compressed-margin',
      label: 'Margem Comprimida',
      tone: 'warning',
      description: 'Margem líquida abaixo de 6% torna o lucro sensível a variações de custos.',
    });
  }

  if (m.dy >= 7) {
    badges.push({
      id: 'dividend-payer',
      label: 'Forte Pagadora',
      tone: 'neutral',
      description: 'Dividend Yield igual ou superior a 7% nos últimos 12 meses.',
    });
  }

  if (m.pl > 0 && m.pl <= 8.5 && m.roe >= 12) {
    badges.push({
      id: 'discounted-value',
      label: 'Múltiplo Descontado',
      tone: 'positive',
      description: 'Negociada abaixo de 8,5x lucro com rentabilidade saudável.',
    });
  }

  return badges;
}

export function calculateMultiplesFromRaw(
  dre: RawDRE,
  bs: RawBalanceSheet,
  marketCap: number,
  dy: number,
  annualizeFactor = 1,
  cagrReceita5a?: number,
  cagrLucro5a?: number
): StatementMultiples {
  const annRev = dre.receitaLiquida * annualizeFactor;
  const annEbitda = dre.ebitda * annualizeFactor;
  const annEbit = dre.ebit * annualizeFactor;
  const annNet = dre.lucroLiquido * annualizeFactor;

  const equity = Math.max(1, bs.patrimonioLiquido);
  const investedCapital = Math.max(1, bs.patrimonioLiquido + Math.max(0, bs.dividaLiquida));
  const nopat = annEbit * 0.68;

  const roe = Number(((annNet / equity) * 100).toFixed(2));
  const roic = Number(((nopat / investedCapital) * 100).toFixed(2));
  const margemBruta = dre.receitaLiquida > 0 ? Number(((dre.lucroBruto / dre.receitaLiquida) * 100).toFixed(2)) : 0;
  const margemEbitda = dre.receitaLiquida > 0 ? Number(((dre.ebitda / dre.receitaLiquida) * 100).toFixed(2)) : 0;
  const margemLiquida = dre.receitaLiquida > 0 ? Number(((dre.lucroLiquido / dre.receitaLiquida) * 100).toFixed(2)) : 0;
  const dividaLiquidaEbitda = annEbitda > 0 ? Number((bs.dividaLiquida / annEbitda).toFixed(2)) : 0;
  const liquidezCorrente = bs.passivoCirculante > 0 ? Number((bs.ativoCirculante / bs.passivoCirculante).toFixed(2)) : 1.5;
  const pl = annNet > 0 ? Number((marketCap / annNet).toFixed(2)) : 0;
  const pvp = equity > 0 ? Number((marketCap / equity).toFixed(2)) : 0;
  const ev = marketCap + bs.dividaLiquida;
  const evEbitda = annEbitda > 0 ? Number((ev / annEbitda).toFixed(2)) : 0;

  return {
    roe,
    roic,
    margemBruta,
    margemEbitda,
    margemLiquida,
    dividaLiquidaEbitda,
    liquidezCorrente,
    pl,
    pvp,
    evEbitda,
    dy: Number(dy.toFixed(2)),
    cagrReceita5a,
    cagrLucro5a,
  };
}

function buildStatementFromProfile(
  profile: SeedCompanyProfile,
  periodType: 'ITR' | 'DFP' | 'LTM',
  periodLabel: string,
  fiscalYear: number,
  scaleFactor: number,
  marginShift: number,
  quarter?: number
): MarketStatement {
  const isQuarter = periodType === 'ITR';
  const revBase = isQuarter ? profile.annualRevenue / 4 : profile.annualRevenue;
  const receitaLiquida = Number((revBase * scaleFactor).toFixed(1));
  const gm = Math.max(0.12, Math.min(0.92, profile.grossMargin + marginShift * 0.4));
  const em = Math.max(0.06, Math.min(0.85, profile.ebitdaMargin + marginShift * 0.6));
  const nm = Math.max(0.02, Math.min(0.75, profile.netMargin + marginShift));

  const lucroBruto = Number((receitaLiquida * gm).toFixed(1));
  const custoBensServicos = Number((receitaLiquida - lucroBruto).toFixed(1));
  const ebitda = Number((receitaLiquida * em).toFixed(1));
  const ebit = Number((ebitda * 0.86).toFixed(1));
  const despesasOperacionais = Number(Math.max(0, lucroBruto - ebit).toFixed(1));
  const lucroLiquido = Number((receitaLiquida * nm).toFixed(1));
  const resultadoFinanceiro = Number(((lucroLiquido / 0.72) - ebit).toFixed(1));
  const impostoRenda = Number((-(lucroLiquido / 0.72) * 0.28).toFixed(1));

  const dre: RawDRE = {
    receitaLiquida,
    custoBensServicos,
    lucroBruto,
    despesasOperacionais,
    ebit,
    ebitda,
    resultadoFinanceiro,
    impostoRenda,
    lucroLiquido,
  };

  const bsScale = Math.pow(scaleFactor, 0.75);
  const caixaEquivalentes = Number((profile.cash * bsScale).toFixed(1));
  const dividaLiquida = Number((profile.netDebt * bsScale).toFixed(1));
  const dividaBruta = Number(Math.max(0, dividaLiquida + caixaEquivalentes).toFixed(1));
  const balanceSheet: RawBalanceSheet = {
    ativoTotal: Number((profile.totalAssets * bsScale).toFixed(1)),
    ativoCirculante: Number((profile.currentAssets * bsScale).toFixed(1)),
    caixaEquivalentes,
    passivoCirculante: Number((profile.currentLiabilities * bsScale).toFixed(1)),
    dividaBruta,
    dividaLiquida,
    patrimonioLiquido: Number((profile.equity * bsScale).toFixed(1)),
  };

  const mktCapAtPeriod = Number((profile.marketCap * Math.pow(scaleFactor, 0.85)).toFixed(1));
  const priceAtPeriod = Number((profile.price * Math.pow(scaleFactor, 0.85)).toFixed(2));
  const cagrRec = Number((profile.growthRate5y * 100).toFixed(1));
  const cagrLuc = Number(((profile.growthRate5y + 0.015) * 100).toFixed(1));

  const multiples = calculateMultiplesFromRaw(
    dre,
    balanceSheet,
    mktCapAtPeriod,
    profile.dy,
    isQuarter ? 4 : 1,
    cagrRec,
    cagrLuc
  );

  return {
    id: `${profile.ticker}_${periodType}_${periodLabel}`,
    ticker: profile.ticker,
    companyName: profile.companyName,
    sector: profile.sector,
    periodType,
    periodLabel,
    fiscalYear,
    quarter,
    priceAtPeriod,
    marketCap: mktCapAtPeriod,
    dre,
    balanceSheet,
    multiples,
    badges: computeDiagnosticBadges(multiples),
    updatedAt: new Date().toISOString(),
    source: 'InvestDash Fundamental Engine',
  };
}

function generateDynamicProfileForUnknownTicker(rawTicker: string): SeedCompanyProfile {
  const ticker = rawTicker.trim().toUpperCase().replace(/\.SA$/, '');
  let hash = 0;
  for (let i = 0; i < ticker.length; i++) hash = (hash * 37 + ticker.charCodeAt(i)) % 100000;

  const sectors = [
    'Energia Elétrica',
    'Bancos e Serviços Financeiros',
    'Bens Industriais e Máquinas',
    'Consumo e Varejo',
    'Saúde e Farmacêutico',
    'Logística e Transportes',
    'Telecomunicações e Tecnologia',
  ];
  const sector = sectors[hash % sectors.length];
  const annualRevenue = 4500 + (hash % 24000);
  const netMargin = 0.08 + ((hash % 18) / 100);
  const ebitdaMargin = netMargin + 0.12;
  const grossMargin = Math.min(0.75, ebitdaMargin + 0.18);
  const equity = annualRevenue * (0.45 + ((hash % 40) / 100));
  const netDebt = annualRevenue * (-0.05 + ((hash % 65) / 100));
  const cash = annualRevenue * 0.18;
  const price = Number((12 + (hash % 58) + ((hash % 89) / 100)).toFixed(2));
  const marketCap = Number((annualRevenue * netMargin * (7 + (hash % 11))).toFixed(1));

  return {
    ticker,
    companyName: `${ticker} Participações S.A.`,
    sector,
    price,
    marketCap,
    annualRevenue,
    grossMargin,
    ebitdaMargin,
    netMargin,
    equity,
    netDebt,
    cash,
    currentAssets: annualRevenue * 0.42,
    currentLiabilities: annualRevenue * 0.28,
    totalAssets: equity * 2.1,
    dy: Number((2.5 + ((hash % 75) / 10)).toFixed(2)),
    growthRate5y: 0.07 + ((hash % 11) / 100),
  };
}

// In-memory store (mirrors Firestore market_statements + sector_benchmarks)
const statementsStore = new Map<string, CompanyStatementsBundle>();
const benchmarksStore = new Map<string, SectorBenchmark>();

function buildBundleForProfile(profile: SeedCompanyProfile): CompanyStatementsBundle {
  const currentYear = 2026;
  const currentQuarter = 3; // Latest ITR 3T2026

  // 5 annual DFP periods (2021..2025)
  const annual: MarketStatement[] = [];
  for (let i = 4; i >= 0; i--) {
    const yr = currentYear - 1 - i;
    const scale = Math.pow(1 + profile.growthRate5y, -(i + 0.5));
    const marginShift = (2 - i) * 0.004;
    annual.push(buildStatementFromProfile(profile, 'DFP', String(yr), yr, scale, marginShift));
  }

  // 12 quarterly ITR periods ending at 3T2026
  const quarterly: MarketStatement[] = [];
  for (let i = 11; i >= 0; i--) {
    let q = currentQuarter - i;
    let yr = currentYear;
    while (q <= 0) {
      q += 4;
      yr -= 1;
    }
    const seasonality = q === 4 ? 1.07 : q === 1 ? 0.94 : 1.0;
    const scale = Math.pow(1 + profile.growthRate5y, -(i / 4)) * seasonality;
    const marginShift = Math.sin(i * 0.8) * 0.008;
    quarterly.push(
      buildStatementFromProfile(profile, 'ITR', `${q}T${yr}`, yr, scale, marginShift, q)
    );
  }

  // LTM = sum of last 4 quarters DRE + latest Balance Sheet
  const last4 = quarterly.slice(-4);
  const latestQ = last4[last4.length - 1];
  const ltmDre: RawDRE = {
    receitaLiquida: Number(last4.reduce((s, q) => s + q.dre.receitaLiquida, 0).toFixed(1)),
    custoBensServicos: Number(last4.reduce((s, q) => s + q.dre.custoBensServicos, 0).toFixed(1)),
    lucroBruto: Number(last4.reduce((s, q) => s + q.dre.lucroBruto, 0).toFixed(1)),
    despesasOperacionais: Number(last4.reduce((s, q) => s + q.dre.despesasOperacionais, 0).toFixed(1)),
    ebit: Number(last4.reduce((s, q) => s + q.dre.ebit, 0).toFixed(1)),
    ebitda: Number(last4.reduce((s, q) => s + q.dre.ebitda, 0).toFixed(1)),
    resultadoFinanceiro: Number(last4.reduce((s, q) => s + q.dre.resultadoFinanceiro, 0).toFixed(1)),
    impostoRenda: Number(last4.reduce((s, q) => s + q.dre.impostoRenda, 0).toFixed(1)),
    lucroLiquido: Number(last4.reduce((s, q) => s + q.dre.lucroLiquido, 0).toFixed(1)),
  };

  const ltmMultiples = calculateMultiplesFromRaw(
    ltmDre,
    latestQ.balanceSheet,
    profile.marketCap,
    profile.dy,
    1,
    Number((profile.growthRate5y * 100).toFixed(1)),
    Number(((profile.growthRate5y + 0.015) * 100).toFixed(1))
  );

  const ltm: MarketStatement = {
    id: `${profile.ticker}_LTM`,
    ticker: profile.ticker,
    companyName: profile.companyName,
    sector: profile.sector,
    periodType: 'LTM',
    periodLabel: 'LTM (12M)',
    fiscalYear: currentYear,
    priceAtPeriod: profile.price,
    marketCap: profile.marketCap,
    dre: ltmDre,
    balanceSheet: latestQ.balanceSheet,
    multiples: ltmMultiples,
    badges: computeDiagnosticBadges(ltmMultiples),
    updatedAt: new Date().toISOString(),
    source: 'InvestDash Fundamental Engine',
  };

  return {
    ticker: profile.ticker,
    companyName: profile.companyName,
    sector: profile.sector,
    ltm,
    quarterly,
    annual,
    benchmark: {
      sector: profile.sector,
      companyCount: 1,
      roe: ltmMultiples.roe,
      roic: ltmMultiples.roic,
      margemLiquida: ltmMultiples.margemLiquida,
      margemEbitda: ltmMultiples.margemEbitda,
      dividaLiquidaEbitda: ltmMultiples.dividaLiquidaEbitda,
      liquidezCorrente: ltmMultiples.liquidezCorrente,
      pvp: ltmMultiples.pvp,
      updatedAt: new Date().toISOString(),
    },
    peers: [],
  };
}

export function recalculateSectorBenchmarks() {
  const bySector = new Map<string, MarketStatement[]>();
  for (const bundle of statementsStore.values()) {
    const arr = bySector.get(bundle.sector) || [];
    arr.push(bundle.ltm);
    bySector.set(bundle.sector, arr);
  }

  benchmarksStore.clear();
  for (const [sector, items] of bySector.entries()) {
    const n = items.length || 1;
    const avg = (fn: (m: StatementMultiples) => number) =>
      Number((items.reduce((s, item) => s + fn(item.multiples), 0) / n).toFixed(2));

    benchmarksStore.set(sector, {
      sector,
      companyCount: n,
      roe: avg((m) => m.roe),
      roic: avg((m) => m.roic),
      margemLiquida: avg((m) => m.margemLiquida),
      margemEbitda: avg((m) => m.margemEbitda),
      dividaLiquidaEbitda: avg((m) => m.dividaLiquidaEbitda),
      liquidezCorrente: avg((m) => m.liquidezCorrente),
      pvp: avg((m) => m.pvp),
      updatedAt: new Date().toISOString(),
    });
  }
}

// Initialize default seed universe
for (const profile of Object.values(SEED_PROFILES)) {
  statementsStore.set(profile.ticker, buildBundleForProfile(profile));
}
recalculateSectorBenchmarks();

export function getOrIngestCompanyBundle(rawTicker: string): CompanyStatementsBundle {
  const ticker = rawTicker.trim().toUpperCase().replace(/\.SA$/, '').replace(/F$/, '');
  let bundle = statementsStore.get(ticker);
  if (!bundle) {
    // Lazy Batch Fetching: generate 12T + 5A + LTM on demand
    const profile = SEED_PROFILES[ticker] || generateDynamicProfileForUnknownTicker(ticker);
    bundle = buildBundleForProfile(profile);
    statementsStore.set(ticker, bundle);
    recalculateSectorBenchmarks();
  }

  const benchmark = benchmarksStore.get(bundle.sector) || bundle.benchmark;
  const peers = Array.from(statementsStore.values())
    .filter((b) => b.sector === bundle!.sector && b.ticker !== bundle!.ticker)
    .map((b) => b.ltm);

  return {
    ...bundle,
    benchmark,
    peers,
  };
}

export function queryScreener(filters?: {
  sector?: string;
  search?: string;
  minRoe?: number;
  minRoic?: number;
  maxDebtEbitda?: number;
  minLiquidity?: number;
  minNetMargin?: number;
  maxPvp?: number;
}) {
  let items = Array.from(statementsStore.values()).map((b) => b.ltm);

  if (filters?.sector && filters.sector !== 'Todos') {
    items = items.filter((c) => c.sector === filters.sector);
  }
  if (filters?.search) {
    const q = filters.search.trim().toUpperCase();
    items = items.filter(
      (c) => c.ticker.includes(q) || c.companyName.toUpperCase().includes(q) || c.sector.toUpperCase().includes(q)
    );
  }
  if (typeof filters?.minRoe === 'number') {
    items = items.filter((c) => c.multiples.roe >= filters.minRoe!);
  }
  if (typeof filters?.minRoic === 'number') {
    items = items.filter((c) => c.multiples.roic >= filters.minRoic!);
  }
  if (typeof filters?.maxDebtEbitda === 'number') {
    items = items.filter((c) => c.multiples.dividaLiquidaEbitda <= filters.maxDebtEbitda!);
  }
  if (typeof filters?.minLiquidity === 'number') {
    items = items.filter((c) => c.multiples.liquidezCorrente >= filters.minLiquidity!);
  }
  if (typeof filters?.minNetMargin === 'number') {
    items = items.filter((c) => c.multiples.margemLiquida >= filters.minNetMargin!);
  }
  if (typeof filters?.maxPvp === 'number') {
    items = items.filter((c) => c.multiples.pvp <= filters.maxPvp!);
  }

  const benchmarks = Array.from(benchmarksStore.values()).sort((a, b) => a.sector.localeCompare(b.sector));
  const sectors = benchmarks.map((b) => b.sector);

  return {
    companies: items.sort((a, b) => b.multiples.roe - a.multiples.roe),
    benchmarks,
    sectors,
    totalCount: statementsStore.size,
  };
}

export function publishStatement(payload: {
  ticker: string;
  companyName: string;
  sector: string;
  periodType: 'ITR' | 'DFP' | 'LTM';
  periodLabel: string;
  fiscalYear: number;
  quarter?: number;
  priceAtPeriod: number;
  marketCap: number;
  dy?: number;
  dre: RawDRE;
  balanceSheet: RawBalanceSheet;
}) {
  const ticker = payload.ticker.trim().toUpperCase().replace(/\.SA$/, '');
  const existing = getOrIngestCompanyBundle(ticker);
  const annualizeFactor = payload.periodType === 'ITR' ? 4 : 1;
  const multiples = calculateMultiplesFromRaw(
    payload.dre,
    payload.balanceSheet,
    payload.marketCap || existing.ltm.marketCap,
    payload.dy ?? existing.ltm.multiples.dy,
    annualizeFactor
  );

  const statement: MarketStatement = {
    id: `${ticker}_${payload.periodType}_${payload.periodLabel}`,
    ticker,
    companyName: payload.companyName || existing.companyName,
    sector: payload.sector || existing.sector,
    periodType: payload.periodType,
    periodLabel: payload.periodLabel,
    fiscalYear: payload.fiscalYear,
    quarter: payload.quarter,
    priceAtPeriod: payload.priceAtPeriod || existing.ltm.priceAtPeriod,
    marketCap: payload.marketCap || existing.ltm.marketCap,
    dre: payload.dre,
    balanceSheet: payload.balanceSheet,
    multiples,
    badges: computeDiagnosticBadges(multiples),
    updatedAt: new Date().toISOString(),
    source: 'Release Oficial Publicado (PDF)',
  };

  if (payload.periodType === 'ITR') {
    const idx = existing.quarterly.findIndex((q) => q.periodLabel === statement.periodLabel);
    if (idx >= 0) existing.quarterly[idx] = statement;
    else existing.quarterly = [...existing.quarterly.slice(-11), statement];
    // Recompute LTM
    const last4 = existing.quarterly.slice(-4);
    const ltmDre: RawDRE = {
      receitaLiquida: Number(last4.reduce((s, q) => s + q.dre.receitaLiquida, 0).toFixed(1)),
      custoBensServicos: Number(last4.reduce((s, q) => s + q.dre.custoBensServicos, 0).toFixed(1)),
      lucroBruto: Number(last4.reduce((s, q) => s + q.dre.lucroBruto, 0).toFixed(1)),
      despesasOperacionais: Number(last4.reduce((s, q) => s + q.dre.despesasOperacionais, 0).toFixed(1)),
      ebit: Number(last4.reduce((s, q) => s + q.dre.ebit, 0).toFixed(1)),
      ebitda: Number(last4.reduce((s, q) => s + q.dre.ebitda, 0).toFixed(1)),
      resultadoFinanceiro: Number(last4.reduce((s, q) => s + q.dre.resultadoFinanceiro, 0).toFixed(1)),
      impostoRenda: Number(last4.reduce((s, q) => s + q.dre.impostoRenda, 0).toFixed(1)),
      lucroLiquido: Number(last4.reduce((s, q) => s + q.dre.lucroLiquido, 0).toFixed(1)),
    };
    const ltmMult = calculateMultiplesFromRaw(ltmDre, statement.balanceSheet, statement.marketCap, statement.multiples.dy, 1);
    existing.ltm = {
      ...existing.ltm,
      companyName: statement.companyName,
      sector: statement.sector,
      dre: ltmDre,
      balanceSheet: statement.balanceSheet,
      multiples: ltmMult,
      badges: computeDiagnosticBadges(ltmMult),
      updatedAt: statement.updatedAt,
      source: 'Atualizado via Release PDF',
    };
  } else if (payload.periodType === 'DFP') {
    const idx = existing.annual.findIndex((a) => a.periodLabel === statement.periodLabel);
    if (idx >= 0) existing.annual[idx] = statement;
    else existing.annual = [...existing.annual.slice(-4), statement];
  } else {
    existing.ltm = statement;
  }

  existing.companyName = statement.companyName;
  existing.sector = statement.sector;
  statementsStore.set(ticker, existing);
  recalculateSectorBenchmarks();

  return {
    statement,
    bundle: getOrIngestCompanyBundle(ticker),
    benchmark: benchmarksStore.get(existing.sector),
  };
}
