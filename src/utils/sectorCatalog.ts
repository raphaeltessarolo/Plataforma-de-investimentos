import { AssetCategory } from '../types';

export const KNOWN_SECTORS = [
  'Bancos e Serviços Financeiros',
  'Energia Elétrica',
  'Saneamento e Utilidade Pública',
  'Petróleo, Gás e Biocombustíveis',
  'Mineração e Siderurgia',
  'Bens Industriais e Máquinas',
  'Saúde e Farmacêutico',
  'Seguros e Previdência',
  'Consumo e Varejo',
  'Alimentos e Bebidas',
  'Telecomunicações e Tecnologia',
  'Papel e Celulose',
  'Logística e Transportes',
  'FIIs — Logística',
  'FIIs — Papel (CRI)',
  'FIIs — Shoppings',
  'FIIs — Lajes Corporativas',
  'FIIs — Híbrido / FOF',
  'Tecnologia Global (EUA)',
  'ETFs Globais e Índices',
  'REITs (Exterior)',
  'Títulos Públicos (Tesouro)',
  'Crédito Privado / Bancário',
  'Criptoativos',
  'Liquidez / Reserva',
  'Outros',
] as const;

const TICKER_SECTOR_MAP: Record<string, string> = {
  // Bancos e Financeiro
  ITUB4: 'Bancos e Serviços Financeiros',
  ITUB3: 'Bancos e Serviços Financeiros',
  ITSA4: 'Bancos e Serviços Financeiros',
  BBAS3: 'Bancos e Serviços Financeiros',
  BBDC4: 'Bancos e Serviços Financeiros',
  BBDC3: 'Bancos e Serviços Financeiros',
  SANB11: 'Bancos e Serviços Financeiros',
  BPAC11: 'Bancos e Serviços Financeiros',
  B3SA3: 'Bancos e Serviços Financeiros',
  BRSR6: 'Bancos e Serviços Financeiros',
  ABCB4: 'Bancos e Serviços Financeiros',
  // Seguros
  BBSE3: 'Seguros e Previdência',
  CXSE3: 'Seguros e Previdência',
  PSSA3: 'Seguros e Previdência',
  IRBR3: 'Seguros e Previdência',
  // Energia Elétrica
  EGIE3: 'Energia Elétrica',
  TAEE11: 'Energia Elétrica',
  TAEE4: 'Energia Elétrica',
  TRPL4: 'Energia Elétrica',
  ISAE4: 'Energia Elétrica',
  EQTL3: 'Energia Elétrica',
  CPFE3: 'Energia Elétrica',
  CPLE6: 'Energia Elétrica',
  CMIG4: 'Energia Elétrica',
  ELET3: 'Energia Elétrica',
  ELET6: 'Energia Elétrica',
  AXIA6: 'Energia Elétrica',
  AURE3: 'Energia Elétrica',
  ENGI11: 'Energia Elétrica',
  ALUP11: 'Energia Elétrica',
  // Saneamento
  SAPR11: 'Saneamento e Utilidade Pública',
  SAPR4: 'Saneamento e Utilidade Pública',
  SBSP3: 'Saneamento e Utilidade Pública',
  CSMG3: 'Saneamento e Utilidade Pública',
  // Petróleo & Gás
  PETR4: 'Petróleo, Gás e Biocombustíveis',
  PETR3: 'Petróleo, Gás e Biocombustíveis',
  PRIO3: 'Petróleo, Gás e Biocombustíveis',
  BRAV3: 'Petróleo, Gás e Biocombustíveis',
  RRRP3: 'Petróleo, Gás e Biocombustíveis',
  RECV3: 'Petróleo, Gás e Biocombustíveis',
  VBBR3: 'Petróleo, Gás e Biocombustíveis',
  UGPA3: 'Petróleo, Gás e Biocombustíveis',
  CSAN3: 'Petróleo, Gás e Biocombustíveis',
  // Mineração e Siderurgia
  VALE3: 'Mineração e Siderurgia',
  GGBR4: 'Mineração e Siderurgia',
  GOAU4: 'Mineração e Siderurgia',
  CSNA3: 'Mineração e Siderurgia',
  CMIN3: 'Mineração e Siderurgia',
  USIM5: 'Mineração e Siderurgia',
  // Bens Industriais
  WEGE3: 'Bens Industriais e Máquinas',
  EMBR3: 'Bens Industriais e Máquinas',
  KEPL3: 'Bens Industriais e Máquinas',
  RAPT4: 'Bens Industriais e Máquinas',
  TUPY3: 'Bens Industriais e Máquinas',
  ROMI3: 'Bens Industriais e Máquinas',
  POMO4: 'Bens Industriais e Máquinas',
  // Papel e Celulose
  SUZB3: 'Papel e Celulose',
  KLBN11: 'Papel e Celulose',
  KLBN4: 'Papel e Celulose',
  // Saúde
  RDOR3: 'Saúde e Farmacêutico',
  RADL3: 'Saúde e Farmacêutico',
  FLRY3: 'Saúde e Farmacêutico',
  HAPV3: 'Saúde e Farmacêutico',
  HYPE3: 'Saúde e Farmacêutico',
  // Consumo e Varejo
  LREN3: 'Consumo e Varejo',
  MGLU3: 'Consumo e Varejo',
  ARZZ3: 'Consumo e Varejo',
  AZZA3: 'Consumo e Varejo',
  VIVA3: 'Consumo e Varejo',
  RENT3: 'Logística e Transportes',
  // Alimentos e Bebidas
  ABEV3: 'Alimentos e Bebidas',
  JBSS3: 'Alimentos e Bebidas',
  BRFS3: 'Alimentos e Bebidas',
  SLCE3: 'Alimentos e Bebidas',
  MDIA3: 'Alimentos e Bebidas',
  // Telecom e Tech
  VIVT3: 'Telecomunicações e Tecnologia',
  TIMS3: 'Telecomunicações e Tecnologia',
  TOTS3: 'Telecomunicações e Tecnologia',
  INTB3: 'Telecomunicações e Tecnologia',
  // Logística
  RAIL3: 'Logística e Transportes',
  CCRO3: 'Logística e Transportes',
  ECOR3: 'Logística e Transportes',
  STBP3: 'Logística e Transportes',
  // FIIs
  HGLG11: 'FIIs — Logística',
  BTLG11: 'FIIs — Logística',
  XPLG11: 'FIIs — Logística',
  LVBI11: 'FIIs — Logística',
  VILG11: 'FIIs — Logística',
  KNCR11: 'FIIs — Papel (CRI)',
  KNIP11: 'FIIs — Papel (CRI)',
  MXRF11: 'FIIs — Papel (CRI)',
  CPTS11: 'FIIs — Papel (CRI)',
  RECR11: 'FIIs — Papel (CRI)',
  XPML11: 'FIIs — Shoppings',
  VISC11: 'FIIs — Shoppings',
  HSML11: 'FIIs — Shoppings',
  HGBS11: 'FIIs — Shoppings',
  HGRE11: 'FIIs — Lajes Corporativas',
  PVBI11: 'FIIs — Lajes Corporativas',
  BRCR11: 'FIIs — Lajes Corporativas',
  HGRU11: 'FIIs — Híbrido / FOF',
  KNRI11: 'FIIs — Híbrido / FOF',
  TRXF11: 'FIIs — Híbrido / FOF',
  BCFF11: 'FIIs — Híbrido / FOF',
  // Exterior
  AAPL: 'Tecnologia Global (EUA)',
  MSFT: 'Tecnologia Global (EUA)',
  GOOGL: 'Tecnologia Global (EUA)',
  AMZN: 'Tecnologia Global (EUA)',
  NVDA: 'Tecnologia Global (EUA)',
  META: 'Tecnologia Global (EUA)',
  VOO: 'ETFs Globais e Índices',
  IVV: 'ETFs Globais e Índices',
  VT: 'ETFs Globais e Índices',
  QQQ: 'ETFs Globais e Índices',
  SCHD: 'ETFs Globais e Índices',
  IVVB11: 'ETFs Globais e Índices',
  WRLD11: 'ETFs Globais e Índices',
  O: 'REITs (Exterior)',
  VNQ: 'REITs (Exterior)',
  // Cripto
  BTC: 'Criptoativos',
  ETH: 'Criptoativos',
  SOL: 'Criptoativos',
  USDC: 'Criptoativos',
};

export function normalizeTickerForCatalog(rawTicker: string): string {
  const clean = rawTicker.trim().toUpperCase().replace(/\.SA$/, '');
  if (/^[A-Z]{4}\d{1,2}F$/.test(clean)) {
    return clean.slice(0, -1);
  }
  if (clean.includes('-USD')) return clean.replace('-USD', '');
  if (clean.includes('-BRL')) return clean.replace('-BRL', '');
  return clean;
}

export function inferAssetSector(
  ticker: string,
  category?: AssetCategory,
  existingSector?: string
): string {
  if (existingSector && existingSector !== 'Outros' && existingSector.trim() !== '') {
    return existingSector;
  }
  const normalized = normalizeTickerForCatalog(ticker);
  if (TICKER_SECTOR_MAP[normalized]) {
    return TICKER_SECTOR_MAP[normalized];
  }
  if (category === 'Cripto') return 'Criptoativos';
  if (category === 'Reserva de Emergência') return 'Liquidez / Reserva';
  if (category === 'Renda Fixa') {
    if (normalized.includes('TESOURO') || normalized.includes('NTN') || normalized.includes('LFT')) {
      return 'Títulos Públicos (Tesouro)';
    }
    return 'Crédito Privado / Bancário';
  }
  if (category === 'FIIs') return 'FIIs — Híbrido / FOF';
  if (category === 'Exterior') return 'ETFs Globais e Índices';
  return 'Outros';
}
