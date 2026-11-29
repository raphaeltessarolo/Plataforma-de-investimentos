import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { X, MessageSquareText } from 'lucide-react';
import { CompanyStatementsBundle } from '../types';
import { formatMillions, formatPercent } from '../utils/formatters';
import { CompanyAIStatementPanel } from './CompanyAIStatementPanel';
import { useChatbot } from '../contexts/ChatbotContext';

interface CompanyStatementDrawerProps {
  bundle: CompanyStatementsBundle | null;
  onClose: () => void;
}

export function CompanyStatementDrawer({ bundle, onClose }: CompanyStatementDrawerProps) {
  const [tab, setTab] = useState<'overview' | 'series' | 'statements'>('overview');
  const [seriesView, setSeriesView] = useState<'ITR' | 'DFP'>('ITR');
  const { registerScreenContext, setIsOpen, sendMessage } = useChatbot();

  // Register active company into the Global Chatbot context
  useEffect(() => {
    if (!bundle) return;
    registerScreenContext({
      summary: `Gaveta da empresa ${bundle.ticker} (${bundle.companyName}) — Setor ${bundle.sector}, ROE ${bundle.ltm.multiples.roe}%, ROIC ${bundle.ltm.multiples.roic}%, P/L ${bundle.ltm.multiples.pl}x.`,
      data: {
        selectedCompanyTicker: bundle.ticker,
        selectedCompanySector: bundle.sector,
        ltmMultiples: bundle.ltm.multiples,
      },
    });
  }, [bundle, registerScreenContext]);

  if (!bundle) return null;

  const seriesData = seriesView === 'ITR' ? bundle.quarterly : bundle.annual;
  const chartData = seriesData.map((item) => ({
    period: item.periodLabel,
    receita: item.dre.receitaLiquida,
    lucro: item.dre.lucroLiquido,
    ebitda: item.dre.ebitda,
    roe: item.multiples.roe,
    roic: item.multiples.roic,
    margemLiquida: item.multiples.margemLiquida,
  }));

  const calcDelta = (curr: number, prev?: number) => {
    if (prev === undefined || Math.abs(prev) < 0.01) return null;
    return ((curr - prev) / Math.abs(prev)) * 100;
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/45 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-4xl flex-col bg-white shadow-2xl animate-slide-in-right">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 px-2.5 py-0.5 font-mono-num text-sm font-bold text-white">
                {bundle.ticker}
              </span>
              <h2 className="text-lg font-bold text-slate-900">{bundle.companyName}</h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {bundle.sector}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {bundle.ltm.badges.map((b) => (
                <span
                  key={b.id}
                  title={b.description}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    b.tone === 'positive'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : b.tone === 'danger'
                      ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      : b.tone === 'warning'
                      ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {b.label}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(true);
                sendMessage(`Explique o ROIC da empresa ${bundle.ticker} que estou vendo`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Perguntar ao Copiloto
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6">
          <div className="flex gap-1">
            {[
              { id: 'overview', label: 'Gráficos & IA' },
              { id: 'series', label: 'Série Temporal (QoQ / YoY)' },
              { id: 'statements', label: 'DRE & Balanço Detalhado' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`border-b-2 px-4 py-3 text-xs font-semibold transition ${
                  tab === t.id
                    ? 'border-teal-600 text-teal-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
            <button
              type="button"
              onClick={() => setSeriesView('ITR')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                seriesView === 'ITR' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              12T (ITR)
            </button>
            <button
              type="button"
              onClick={() => setSeriesView('DFP')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                seriesView === 'DFP' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              5A (DFP)
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {/* LTM KPIs vs Sector */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            {[
              { label: 'ROE LTM', val: formatPercent(bundle.ltm.multiples.roe, 1), bench: `Setor ${bundle.benchmark.roe}%` },
              { label: 'ROIC LTM', val: formatPercent(bundle.ltm.multiples.roic, 1), bench: `Setor ${bundle.benchmark.roic}%` },
              { label: 'Margem Líq.', val: formatPercent(bundle.ltm.multiples.margemLiquida, 1), bench: `Setor ${bundle.benchmark.margemLiquida}%` },
              { label: 'Dív.Líq/EBITDA', val: `${bundle.ltm.multiples.dividaLiquidaEbitda.toFixed(2)}x`, bench: `Setor ${bundle.benchmark.dividaLiquidaEbitda}x` },
              { label: 'P/L · P/VP', val: `${bundle.ltm.multiples.pl}x · ${bundle.ltm.multiples.pvp}x`, bench: `EV/EB ${bundle.ltm.multiples.evEbitda}x` },
              { label: 'DY 12m', val: formatPercent(bundle.ltm.multiples.dy, 1), bench: `Liq. ${bundle.ltm.multiples.liquidezCorrente}x` },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{k.label}</div>
                <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">{k.val}</div>
                <div className="mt-0.5 text-[10px] text-slate-500">{k.bench}</div>
              </div>
            ))}
          </div>

          {tab === 'overview' && (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                    Receita Líquida vs. Lucro Líquido (R$ mi — {seriesView})
                  </h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="receita" name="Receita" fill="#0f766e" radius={[4, 4, 0, 0]} />
                        <Line type="monotone" dataKey="lucro" name="Lucro Líquido" stroke="#059669" strokeWidth={2.5} dot={{ r: 3 }} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                    Evolução de ROE, ROIC e Margem Líquida (%)
                  </h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} unit="%" />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line type="monotone" dataKey="roe" name="ROE %" stroke="#0f172a" strokeWidth={2} />
                        <Line type="monotone" dataKey="roic" name="ROIC %" stroke="#0d9488" strokeWidth={2} />
                        <Line type="monotone" dataKey="margemLiquida" name="Margem Líq. %" stroke="#d97706" strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <CompanyAIStatementPanel bundle={bundle} />
            </>
          )}

          {tab === 'series' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Período</th>
                    <th className="px-3 py-2.5 text-right">Receita</th>
                    <th className="px-3 py-2.5 text-right">{seriesView === 'ITR' ? 'Rec. QoQ' : 'Rec. YoY'}</th>
                    {seriesView === 'ITR' && <th className="px-3 py-2.5 text-right">Rec. YoY</th>}
                    <th className="px-3 py-2.5 text-right">EBITDA</th>
                    <th className="px-3 py-2.5 text-right">Lucro Líq.</th>
                    <th className="px-3 py-2.5 text-right">ROE</th>
                    <th className="px-3 py-2.5 text-right">Dív/EBITDA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {seriesData
                    .slice()
                    .reverse()
                    .map((row, idx, arr) => {
                      const prevSeq = arr[idx + 1];
                      const prevYear = seriesView === 'ITR' ? arr[idx + 4] : arr[idx + 1];
                      const qoq = calcDelta(row.dre.receitaLiquida, prevSeq?.dre.receitaLiquida);
                      const yoy = calcDelta(row.dre.receitaLiquida, prevYear?.dre.receitaLiquida);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-semibold text-slate-900">{row.periodLabel}</td>
                          <td className="px-3 py-2.5 text-right font-mono-num">{formatMillions(row.dre.receitaLiquida)}</td>
                          <td className={`px-3 py-2.5 text-right font-mono-num ${qoq !== null && qoq >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                            {qoq !== null ? formatPercent(qoq, 1, true) : '—'}
                          </td>
                          {seriesView === 'ITR' && (
                            <td className={`px-3 py-2.5 text-right font-mono-num ${yoy !== null && yoy >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                              {yoy !== null ? formatPercent(yoy, 1, true) : '—'}
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-right font-mono-num">{formatMillions(row.dre.ebitda)}</td>
                          <td className="px-3 py-2.5 text-right font-mono-num font-semibold">{formatMillions(row.dre.lucroLiquido)}</td>
                          <td className="px-3 py-2.5 text-right font-mono-num">{formatPercent(row.multiples.roe, 1)}</td>
                          <td className="px-3 py-2.5 text-right font-mono-num">{row.multiples.dividaLiquidaEbitda.toFixed(2)}x</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'statements' && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                  DRE Consolidada — LTM (R$ milhões)
                </h4>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {[
                    ['Receita Líquida', bundle.ltm.dre.receitaLiquida, true],
                    ['Custo dos Bens / Serviços', -bundle.ltm.dre.custoBensServicos, false],
                    ['Lucro Bruto', bundle.ltm.dre.lucroBruto, true],
                    ['Despesas Operacionais', -bundle.ltm.dre.despesasOperacionais, false],
                    ['EBIT', bundle.ltm.dre.ebit, false],
                    ['EBITDA', bundle.ltm.dre.ebitda, true],
                    ['Resultado Financeiro', bundle.ltm.dre.resultadoFinanceiro, false],
                    ['Imposto de Renda / CSLL', bundle.ltm.dre.impostoRenda, false],
                    ['Lucro Líquido', bundle.ltm.dre.lucroLiquido, true],
                  ].map(([label, val, bold]) => (
                    <div key={String(label)} className={`flex justify-between py-2 ${bold ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                      <span>{String(label)}</span>
                      <span className="font-mono-num">{formatMillions(Number(val))}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Balanço Patrimonial — Último Trimestre (R$ milhões)
                </h4>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {[
                    ['Ativo Total', bundle.ltm.balanceSheet.ativoTotal, true],
                    ['Ativo Circulante', bundle.ltm.balanceSheet.ativoCirculante, false],
                    ['Caixa e Equivalentes', bundle.ltm.balanceSheet.caixaEquivalentes, false],
                    ['Passivo Circulante', bundle.ltm.balanceSheet.passivoCirculante, false],
                    ['Dívida Bruta', bundle.ltm.balanceSheet.dividaBruta, false],
                    ['Dívida Líquida', bundle.ltm.balanceSheet.dividaLiquida, true],
                    ['Patrimônio Líquido', bundle.ltm.balanceSheet.patrimonioLiquido, true],
                    ['Valor de Mercado', bundle.ltm.marketCap, true],
                  ].map(([label, val, bold]) => (
                    <div key={String(label)} className={`flex justify-between py-2 ${bold ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                      <span>{String(label)}</span>
                      <span className="font-mono-num">{formatMillions(Number(val))}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
