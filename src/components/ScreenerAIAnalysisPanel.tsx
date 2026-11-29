import React, { useState } from 'react';
import { Sparkles, Loader2, Award, Shield, Tag, AlertTriangle, RefreshCw } from 'lucide-react';
import { MarketStatement, ScreenerAIResult, SectorBenchmark } from '../types';

interface ScreenerAIAnalysisPanelProps {
  companies: MarketStatement[];
  filtersSignature: string;
  filtersObject: Record<string, unknown>;
  sectorBenchmark?: SectorBenchmark;
  onSelectTicker: (ticker: string) => void;
}

export function ScreenerAIAnalysisPanel({
  companies,
  filtersSignature,
  filtersObject,
  sectorBenchmark,
  onSelectTicker,
}: ScreenerAIAnalysisPanelProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScreenerAIResult | null>(null);
  const [analyzedSignature, setAnalyzedSignature] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const isStale = Boolean(result && analyzedSignature !== filtersSignature);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/screener-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companies: companies.slice(0, 25),
          filters: filtersObject,
          sectorBenchmark,
        }),
      });
      if (!resp.ok) throw new Error('Falha ao gerar análise do Screener.');
      const json: ScreenerAIResult = await resp.json();
      setResult(json);
      setAnalyzedSignature(filtersSignature);
    } catch (err: any) {
      setError(err?.message || 'Erro ao analisar com IA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-teal-400">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Análise Macro do Screener com IA</h3>
            <p className="text-xs text-slate-500">
              Avalia até 25 empresas filtradas ({Math.min(25, companies.length)} selecionadas) em Qualidade, Solidez e Valuation
            </p>
          </div>
        </div>

        <button
          id="btn-analyze-screener-ai"
          type="button"
          onClick={runAnalysis}
          disabled={loading || companies.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-teal-300" />
          )}
          {result ? 'Reanalisar Screener com IA' : 'Analisar Screener com IA'}
        </button>
      </div>

      {isStale && (
        <div className="mt-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
          <span className="flex items-center gap-1.5 font-medium">
            <RefreshCw className="h-3.5 w-3.5 text-amber-600" />
            Os filtros do Screener mudaram após a última análise. Clique em reanalisar para atualizar o parecer.
          </span>
          <button
            type="button"
            onClick={runAnalysis}
            className="font-semibold text-amber-800 underline hover:text-amber-950"
          >
            Atualizar agora
          </button>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 animate-fade-in-up">
          <p className="text-xs leading-relaxed text-slate-700">{result.executiveSummary}</p>

          <div className="grid gap-3 md:grid-cols-3">
            {[
              { key: 'quality', title: 'Destaque em Qualidade', icon: Award, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200', item: result.highlights.quality },
              { key: 'solidity', title: 'Destaque em Solidez', icon: Shield, tone: 'text-teal-700 bg-teal-50 border-teal-200', item: result.highlights.solidity },
              { key: 'valuation', title: 'Destaque em Valuation', icon: Tag, tone: 'text-slate-800 bg-slate-100 border-slate-200', item: result.highlights.valuation },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <Icon className="h-3.5 w-3.5 text-teal-600" />
                      {card.title}
                    </span>
                    {card.item.ticker !== 'N/A' && (
                      <button
                        type="button"
                        onClick={() => onSelectTicker(card.item.ticker)}
                        className={`rounded-md border px-2 py-0.5 font-mono-num text-xs font-bold transition hover:opacity-80 ${card.tone}`}
                      >
                        {card.item.ticker}
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{card.item.rationale}</p>
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-semibold text-slate-900">Comparativo entre Pares</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{result.peerComparison}</p>
            </div>
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Alertas de Riscos & Distorções
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-amber-950/80">
                {result.riskAlerts.map((alert, idx) => (
                  <li key={idx}>{alert}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
