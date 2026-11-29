import React, { useState } from 'react';
import { FileUp, Loader2, CheckCircle2, X, Sparkles } from 'lucide-react';
import { KNOWN_SECTORS } from '../utils/sectorCatalog';

interface StatementUploadModalProps {
  open: boolean;
  onClose: () => void;
  onPublished: (ticker: string) => void;
}

export function StatementUploadModal({ open, onClose, onPublished }: StatementUploadModalProps) {
  const [extracting, setExtracting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [modelUsed, setModelUsed] = useState<string>('');

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setExtracting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const resp = await fetch('/api/statements/upload-pdf', {
        method: 'POST',
        body: formData,
      });
      if (!resp.ok) throw new Error('Falha ao extrair dados do PDF.');
      const json = await resp.json();
      setDraft(json.extracted);
      setModelUsed(json.modelUsed || '');
    } catch (err: any) {
      setError(err?.message || 'Erro ao processar arquivo.');
    } finally {
      setExtracting(false);
    }
  };

  const handleCreateManualDraft = () => {
    setDraft({
      ticker: 'WEGE3',
      companyName: 'WEG S.A.',
      sector: 'Bens Industriais e Máquinas',
      periodType: 'ITR',
      periodLabel: '4T2026',
      fiscalYear: 2026,
      quarter: 4,
      priceAtPeriod: 55.2,
      marketCap: 232000,
      dy: 1.5,
      dre: {
        receitaLiquida: 10200,
        custoBensServicos: 6720,
        lucroBruto: 3480,
        despesasOperacionais: 1480,
        ebit: 2000,
        ebitda: 2310,
        resultadoFinanceiro: 95,
        impostoRenda: -410,
        lucroLiquido: 1685,
      },
      balanceSheet: {
        ativoTotal: 37400,
        ativoCirculante: 22900,
        caixaEquivalentes: 6800,
        passivoCirculante: 12000,
        dividaBruta: 3400,
        dividaLiquida: -3400,
        patrimonioLiquido: 21100,
      },
    });
  };

  const updateField = (section: 'root' | 'dre' | 'balanceSheet', key: string, value: any) => {
    setDraft((prev: any) => {
      if (!prev) return prev;
      if (section === 'root') return { ...prev, [key]: value };
      return { ...prev, [section]: { ...prev[section], [key]: Number(value) || 0 } };
    });
  };

  const handlePublish = async () => {
    if (!draft) return;
    setPublishing(true);
    setError(null);
    try {
      const resp = await fetch('/api/statements/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (!resp.ok) throw new Error('Falha ao publicar demonstrativo.');
      onPublished(draft.ticker);
      setDraft(null);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Erro ao publicar.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Upload de Release Oficial (PDF)</h2>
              <p className="text-xs text-slate-500">
                Extração de DRE e Balanço via IA · Revisão assistida · Recálculo automático dos benchmarks setoriais
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {!draft && (
            <div className="space-y-4">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition hover:border-teal-500 hover:bg-teal-50/40">
                {extracting ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-teal-600" />
                    <span className="mt-3 text-sm font-semibold text-slate-800">
                      Extraindo DRE e Balanço Patrimonial com IA...
                    </span>
                  </>
                ) : (
                  <>
                    <FileUp className="h-8 w-8 text-teal-600" />
                    <span className="mt-3 text-sm font-semibold text-slate-900">
                      Selecione o arquivo PDF do Release de Resultados (ITR/DFP)
                    </span>
                    <span className="mt-1 text-xs text-slate-500">Máximo 15 MB · Valores extraídos em R$ milhões</span>
                  </>
                )}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleFileChange}
                  disabled={extracting}
                  className="hidden"
                />
              </label>

              <div className="text-center">
                <button
                  type="button"
                  onClick={handleCreateManualDraft}
                  className="text-xs font-medium text-teal-700 underline hover:text-teal-900"
                >
                  Ou preencher/simular lançamento manual de Release (ITR/DFP)
                </button>
              </div>
            </div>
          )}

          {draft && (
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">
                <span className="flex items-center gap-1.5 font-medium">
                  <Sparkles className="h-4 w-4 text-teal-600" />
                  Dados prontos para revisão antes da publicação na base global ({modelUsed || 'manual'})
                </span>
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="text-teal-700 underline"
                >
                  Trocar arquivo
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Ticker</label>
                  <input
                    value={draft.ticker}
                    onChange={(e) => updateField('root', 'ticker', e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold uppercase"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Empresa</label>
                  <input
                    value={draft.companyName}
                    onChange={(e) => updateField('root', 'companyName', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Setor</label>
                  <select
                    value={draft.sector}
                    onChange={(e) => updateField('root', 'sector', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    {KNOWN_SECTORS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Tipo</label>
                  <select
                    value={draft.periodType}
                    onChange={(e) => updateField('root', 'periodType', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  >
                    <option value="ITR">ITR (Trimestral)</option>
                    <option value="DFP">DFP (Anual)</option>
                    <option value="LTM">LTM (12 Meses)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Período (ex: 4T2026)</label>
                  <input
                    value={draft.periodLabel}
                    onChange={(e) => updateField('root', 'periodLabel', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Valor de Mercado (R$ mi)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={draft.marketCap}
                    onChange={(e) => updateField('root', 'marketCap', Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-num"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                    DRE Bruta (R$ milhões)
                  </h3>
                  <div className="space-y-2">
                    {[
                      ['receitaLiquida', 'Receita Líquida'],
                      ['lucroBruto', 'Lucro Bruto'],
                      ['ebitda', 'EBITDA'],
                      ['ebit', 'EBIT'],
                      ['lucroLiquido', 'Lucro Líquido'],
                    ].map(([k, label]) => (
                      <div key={k} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-600">{label}</span>
                        <input
                          type="number"
                          step="0.1"
                          value={draft.dre?.[k] ?? 0}
                          onChange={(e) => updateField('dre', k, e.target.value)}
                          className="w-32 rounded-md border border-slate-300 px-2 py-1 text-right text-xs font-mono-num"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                    Balanço Patrimonial (R$ milhões)
                  </h3>
                  <div className="space-y-2">
                    {[
                      ['ativoTotal', 'Ativo Total'],
                      ['ativoCirculante', 'Ativo Circulante'],
                      ['caixaEquivalentes', 'Caixa e Equivalentes'],
                      ['passivoCirculante', 'Passivo Circulante'],
                      ['dividaLiquida', 'Dívida Líquida'],
                      ['patrimonioLiquido', 'Patrimônio Líquido'],
                    ].map(([k, label]) => (
                      <div key={k} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-600">{label}</span>
                        <input
                          type="number"
                          step="0.1"
                          value={draft.balanceSheet?.[k] ?? 0}
                          onChange={(e) => updateField('balanceSheet', k, e.target.value)}
                          className="w-32 rounded-md border border-slate-300 px-2 py-1 text-right text-xs font-mono-num"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          {draft && (
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Publicar na Base & Recalcular Setor
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
