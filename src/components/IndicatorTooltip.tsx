import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

export const INDICATOR_DICTIONARY: Record<
  string,
  {
    name: string;
    formula: string;
    summary: string;
    benchmarkHint: string;
  }
> = {
  ROE: {
    name: 'Return on Equity (Retorno sobre Patrimônio)',
    formula: 'Lucro Líquido LTM ÷ Patrimônio Líquido',
    summary: 'Mede quanto lucro a empresa gera para cada R$ 100 de capital próprio dos acionistas.',
    benchmarkHint: 'Acima de 15% é considerado sólido; > 20% sinaliza alta eficiência.',
  },
  ROIC: {
    name: 'Return on Invested Capital (Retorno sobre Capital Investido)',
    formula: 'NOPAT (EBIT × (1 − IR)) ÷ (Patrimônio Líquido + Dívida Líquida)',
    summary: 'Avalia a rentabilidade sobre todo o capital alocado no negócio (próprio + terceiros), sem distorção de alavancagem.',
    benchmarkHint: 'Deve superar o custo de capital (WACC). > 14% indica vantagem competitiva.',
  },
  MARGEM_LIQUIDA: {
    name: 'Margem Líquida',
    formula: 'Lucro Líquido ÷ Receita Líquida',
    summary: 'Percentual de cada R$ 100 faturados que efetivamente vira lucro líquido após custos, juros e impostos.',
    benchmarkHint: 'Varia muito por setor; compare sempre contra a média setorial.',
  },
  MARGEM_EBITDA: {
    name: 'Margem EBITDA',
    formula: 'EBITDA ÷ Receita Líquida',
    summary: 'Eficiência operacional pura e potencial de geração de caixa antes de juros, impostos, depreciação e amortização.',
    benchmarkHint: 'Elétricas e saneamento costumam superar 40%; varejo opera entre 6% e 12%.',
  },
  DIV_LIQ_EBITDA: {
    name: 'Dívida Líquida / EBITDA',
    formula: '(Dívida Bruta − Caixa) ÷ EBITDA LTM',
    summary: 'Indica quantos anos de geração operacional de caixa (EBITDA) seriam necessários para quitar a dívida líquida.',
    benchmarkHint: 'Negativo = Caixa Líquido. Até 2,0x é confortável; acima de 3,0x exige cautela.',
  },
  LIQUIDEZ_CORRENTE: {
    name: 'Liquidez Corrente',
    formula: 'Ativo Circulante ÷ Passivo Circulante',
    summary: 'Capacidade de honrar obrigações financeiras de curto prazo (próximos 12 meses).',
    benchmarkHint: 'Acima de 1,2x indica folga de capital de giro.',
  },
  PL: {
    name: 'Preço / Lucro (P/L)',
    formula: 'Valor de Mercado ÷ Lucro Líquido LTM',
    summary: 'Quantos anos de lucro atual o mercado está pagando pela empresa.',
    benchmarkHint: 'Empresas de alto crescimento negociam a P/L maiores; bancos e utilities tendem a 5x–12x.',
  },
  PVP: {
    name: 'Preço / Valor Patrimonial (P/VP)',
    formula: 'Valor de Mercado ÷ Patrimônio Líquido',
    summary: 'Relação entre o preço de mercado e o valor contábil do patrimônio líquido.',
    benchmarkHint: 'Abaixo de 1,0x sugere desconto patrimonial (comum em bancos estatais e FIIs pressionados).',
  },
  EV_EBITDA: {
    name: 'EV / EBITDA',
    formula: '(Valor de Mercado + Dívida Líquida) ÷ EBITDA LTM',
    summary: 'Múltiplo de valuation que considera a estrutura de capital (dívida e caixa), ideal para comparar pares.',
    benchmarkHint: 'Permite comparação mais justa do que P/L entre empresas com alavancagens distintas.',
  },
  DY: {
    name: 'Dividend Yield (DY)',
    formula: 'Proventos pagos nos últimos 12m ÷ Preço atual',
    summary: 'Retorno anual em proventos (dividendos e JCP) sobre o preço pago na ação.',
    benchmarkHint: 'Método Bazin busca mínimo de 6% a.a. de forma recorrente.',
  },
};

export function IndicatorTooltip({
  indicatorKey,
  label,
}: {
  indicatorKey: keyof typeof INDICATOR_DICTIONARY;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const info = INDICATOR_DICTIONARY[indicatorKey];
  if (!info) return <span>{label || indicatorKey}</span>;

  return (
    <span
      className="relative inline-flex items-center gap-1"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <span>{label || indicatorKey}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="text-slate-400 hover:text-teal-600 focus:outline-none"
        aria-label={`Explicação de ${info.name}`}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div
          role="tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 w-64 -translate-x-1/2 rounded-lg border border-slate-200 bg-slate-900 p-3 text-left text-[11px] font-normal normal-case leading-relaxed text-slate-100 shadow-xl"
        >
          <div className="font-semibold text-teal-300">{info.name}</div>
          <div className="mt-1 font-mono-num text-[10px] text-slate-300">{info.formula}</div>
          <p className="mt-1.5 text-slate-200">{info.summary}</p>
          <p className="mt-1 text-[10px] text-emerald-300">{info.benchmarkHint}</p>
        </div>
      )}
    </span>
  );
}
