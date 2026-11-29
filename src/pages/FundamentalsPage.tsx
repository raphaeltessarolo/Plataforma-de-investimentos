import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Plus, Trash2, Sparkles, Loader2, Compass } from 'lucide-react';
import { FundamentalsData } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { formatPercent } from '../utils/formatters';

export function FundamentalsPage() {
  const { fundamentalsWatchlist, addFundamentalWatch, removeFundamentalWatch } = usePortfolio();
  const { notify } = useUI();

  const [newTicker, setNewTicker] = useState('');
  const [horizon, setHorizon] = useState<'1y' | '5y'>('1y');
  const [dataMap, setDataMap] = useState<Record<string, FundamentalsData>>({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [aiTicker, setAiTicker] = useState<string | null>(null);
  const [aiOpinion, setAiOpinion] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    for (const item of fundamentalsWatchlist) {
      if (dataMap[item.ticker] || loadingMap[item.ticker]) continue;
      setLoadingMap((prev) => ({ ...prev, [item.ticker]: true }));
      fetch(`/api/fundamentals/${encodeURIComponent(item.ticker)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (json) setDataMap((prev) => ({ ...prev, [item.ticker]: json }));
        })
        .finally(() => setLoadingMap((prev) => ({ ...prev, [item.ticker]: false })));
    }
  }, [fundamentalsWatchlist, dataMap, loadingMap]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTicker.trim().toUpperCase().replace(/\.SA$/, '');
    if (!clean) return;
    await addFundamentalWatch(clean);
    setNewTicker('');
    notify(`${clean} adicionado ao Radar Graham & Bazin.`, 'success');
  };

  const handleRunAI = async (ticker: string) => {
    const f = dataMap[ticker];
    if (!f) return;
    setAiTicker(ticker);
    setAiLoading(true);
    setAiOpinion('');
    try {
      const resp = await fetch('/api/ai/asset-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, fundamentals: f }),
      });
      if (resp.ok) {
        const json = await resp.json();
        setAiOpinion(json.analysis || '');
      }
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Radar Graham & Bazin</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Preço Justo (Graham √22,5·LPA·VPA), Preço Teto (Bazin 6% DY) com base 1 ano e média 5 anos, múltiplos e parecer por IA
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setHorizon('1y')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              horizon === '1y' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            Base Atual (1 Ano)
          </button>
          <button
            type="button"
            onClick={() => setHorizon('5y')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              horizon === '5y' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            Média Histórica (5 Anos)
          </button>
        </div>
      </div>

      {/* Add Ticker Bar */}
      <form onSubmit={handleAdd} className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
        <input
          value={newTicker}
          onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
          placeholder="Adicionar ticker ao Radar (ex: SAPR11, BBSE3, PETR4, VALE3)..."
          className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold uppercase focus:border-teal-600 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Monitorar Ativo
        </button>
      </form>

      {/* Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {fundamentalsWatchlist.map((item) => {
          const f = dataMap[item.ticker];
          const isLoading = loadingMap[item.ticker];
          const graham = horizon === '1y' ? f?.grahamPrice || 0 : f?.grahamPrice5y || 0;
          const bazin = horizon === '1y' ? f?.bazinPrice || 0 : f?.bazinPrice5y || 0;
          const lpa = horizon === '1y' ? f?.lpa || 0 : f?.lpa5yAvg || 0;
          const vpa = horizon === '1y' ? f?.vpa || 0 : f?.vpa5yAvg || 0;
          const grahamUpside = f && f.price > 0 ? ((graham / f.price) - 1) * 100 : 0;
          const bazinUpside = f && f.price > 0 ? ((bazin / f.price) - 1) * 100 : 0;

          return (
            <div key={item.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-xs font-bold text-white">
                        {item.ticker}
                      </span>
                      <span className="text-[11px] text-slate-500">{f?.sector || 'Carregando...'}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">{f?.name || item.ticker}</h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeFundamentalWatch(item.id)}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {isLoading || !f ? (
                  <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> Calculando múltiplos...
                  </div>
                ) : (
                  <>
                    <div className="mt-4 flex items-baseline justify-between border-b border-slate-100 pb-3">
                      <div>
                        <div className="text-[11px] text-slate-500">Cotação Atual</div>
                        <div className="font-mono-num text-xl font-bold text-slate-900">
                          R$ {f.price.toFixed(2)}
                        </div>
                      </div>
                      <div className="text-right font-mono-num text-[11px] text-slate-600">
                        <div>P/L {f.pe}x · P/VP {f.pvp}x</div>
                        <div className="font-semibold text-teal-700">DY {formatPercent(f.dividendYield, 1)} · ROE {formatPercent(f.roe, 1)}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[10px] font-semibold uppercase text-slate-500">
                          Graham ({horizon})
                        </div>
                        <div className="mt-1 font-mono-num text-base font-bold text-slate-900">
                          R$ {graham.toFixed(2)}
                        </div>
                        <div className={`font-mono-num text-[11px] font-semibold ${grahamUpside >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                          {formatPercent(grahamUpside, 1, true)} margem
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-[10px] font-semibold uppercase text-slate-500">
                          Bazin 6% ({horizon})
                        </div>
                        <div className="mt-1 font-mono-num text-base font-bold text-slate-900">
                          R$ {bazin.toFixed(2)}
                        </div>
                        <div className={`font-mono-num text-[11px] font-semibold ${bazinUpside >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                          {formatPercent(bazinUpside, 1, true)} margem
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex justify-between text-[11px] text-slate-500 font-mono-num">
                      <span>LPA: R$ {lpa.toFixed(2)}</span>
                      <span>VPA: R$ {vpa.toFixed(2)}</span>
                      <span>Dív/EBITDA: {f.netDebtEbitda.toFixed(1)}x</span>
                    </div>
                  </>
                )}
              </div>

              {f && (
                <button
                  type="button"
                  onClick={() => handleRunAI(item.ticker)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-700"
                >
                  <Sparkles className="h-3.5 w-3.5 text-teal-300" />
                  Parecer Individual com IA
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Individual AI Opinion Box */}
      {aiTicker && (
        <div className="rounded-xl border border-teal-200 bg-white p-6 shadow-sm animate-fade-in-up">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Compass className="h-4 w-4 text-teal-600" />
              Parecer Fundamentalista IA — {aiTicker}
            </div>
            <button
              type="button"
              onClick={() => setAiTicker(null)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              Fechar
            </button>
          </div>
          {aiLoading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> Gerando tese de investimento...
            </div>
          ) : (
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiOpinion}</ReactMarkdown>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
