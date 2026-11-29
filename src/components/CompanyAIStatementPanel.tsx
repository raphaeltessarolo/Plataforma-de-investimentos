import React, { useEffect, useState } from 'react';
import { Sparkles, Loader2, CheckCircle2, AlertTriangle, Eye } from 'lucide-react';
import { CompanyStatementAIResult, CompanyStatementsBundle } from '../types';

export function CompanyAIStatementPanel({ bundle }: { bundle: CompanyStatementsBundle }) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompanyStatementAIResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setResult(null);
    setError(null);
  }, [bundle.ticker]);

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/statement-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker: bundle.ticker, bundle }),
      });
      if (!resp.ok) throw new Error('Erro ao analisar demonstrativos com IA.');
      const json: CompanyStatementAIResult = await resp.json();
      setResult(json);
    } catch (err: any) {
      setError(err?.message || 'Erro ao gerar parecer.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Diagnóstico Fundamentalista com IA (12T + 5A + LTM + Pares)
          </h4>
          <p className="text-[11px] text-slate-500">
            Avaliação sob demanda em 4 pilares estratégicos e watchpoints trimestrais
          </p>
        </div>
        <button
          id="btn-analyze-company-ai"
          type="button"
          onClick={handleAnalyze}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Analisar Indicadores com IA
        </button>
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
      )}

      {result && (
        <div className="mt-4 space-y-4 animate-fade-in-up">
          <div className="rounded-lg border border-teal-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800">
            {result.headline}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { title: '1. Qualidade & Rentabilidade', body: result.pillars.qualityAndProfitability },
              { title: '2. Saúde Financeira & Riscos', body: result.pillars.financialHealthAndRisks },
              { title: '3. Valuation & Crescimento', body: result.pillars.valuationAndGrowth },
              { title: '4. Posicionamento Setorial', body: result.pillars.sectorPositioning },
            ].map((p) => (
              <div key={p.title} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs font-bold text-slate-900">{p.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{p.body}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
              <div className="flex items-center gap-1 text-xs font-bold text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Pontos Fortes
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-emerald-950/80">
                {result.strengths.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
              <div className="flex items-center gap-1 text-xs font-bold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Riscos
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-amber-950/80">
                {result.risks.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-center gap-1 text-xs font-bold text-slate-900">
                <Eye className="h-3.5 w-3.5 text-teal-600" /> Watchpoints
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-600">
                {result.watchpoints.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
