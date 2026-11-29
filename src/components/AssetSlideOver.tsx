import React, { useState } from 'react';
import { X, Save, ShieldCheck, TrendingUp } from 'lucide-react';
import { ConsolidatedPosition } from '../types';
import { useUI } from '../contexts/UIContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { formatPercent, formatQuantity, formatDateBR } from '../utils/formatters';
import { KNOWN_SECTORS } from '../utils/sectorCatalog';

interface AssetSlideOverProps {
  position: ConsolidatedPosition | null;
  onClose: () => void;
}

export function AssetSlideOver({ position, onClose }: AssetSlideOverProps) {
  const { maskCurrency, notify } = useUI();
  const { upsertAsset, updateSettings, settings } = usePortfolio();

  const [ceiling, setCeiling] = useState<string>(() =>
    position?.ceilingPrice ? String(position.ceilingPrice) : ''
  );
  const [sector, setSector] = useState<string>(() => position?.asset.sector || 'Outros');
  const [isReserve, setIsReserve] = useState<boolean>(() => Boolean(position?.asset.isEmergencyReserve));
  const [saving, setSaving] = useState(false);

  if (!position) return null;
  const { asset } = position;

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedCeiling = ceiling ? Number(ceiling) : undefined;
      await upsertAsset({
        ...asset,
        sector,
        isEmergencyReserve: isReserve,
        ceilingPrice: parsedCeiling,
      });
      if (parsedCeiling && parsedCeiling > 0) {
        await updateSettings({
          targets: {
            ...settings.targets,
            ceilingPrices: { ...settings.targets.ceilingPrices, [asset.id]: parsedCeiling },
          },
        });
      }
      notify(`${asset.ticker} atualizado com sucesso.`, 'success');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/45 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl animate-slide-in-right">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-sm font-bold text-white">
                {asset.ticker}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {asset.category}
              </span>
            </div>
            <h3 className="mt-1 text-base font-bold text-slate-900">{asset.name}</h3>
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
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Cotação / Valor Unit.</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {maskCurrency(position.currentPriceOriginal, asset.currency)}
              </div>
              <div className="text-[11px] text-slate-500">
                PM: {maskCurrency(position.averagePrice, asset.currency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Posição Consolidada</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {maskCurrency(position.currentValueBRL, 'BRL')}
              </div>
              <div className="text-[11px] text-slate-500">
                Qtd: {formatQuantity(position.quantity)} · Peso: {formatPercent(position.weightPercent, 1)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <TrendingUp className="h-4 w-4 text-teal-600" /> Performance & Proventos
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Custo Total (BRL)</span>
              <span className="font-mono-num font-medium">{maskCurrency(position.totalCostBRL)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Lucro Não Realizado</span>
              <span className={`font-mono-num font-semibold ${position.unrealizedPnlBRL >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                {maskCurrency(position.unrealizedPnlBRL)} ({formatPercent(position.unrealizedPnlPercent, 2, true)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Proventos Acumulados</span>
              <span className="font-mono-num font-medium text-teal-700">{maskCurrency(position.dividendsReceivedBRL)}</span>
            </div>
          </div>

          {position.fixedIncomeGrossBRL !== undefined && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-teal-900">
                <ShieldCheck className="h-4 w-4 text-teal-600" /> Valuation de Renda Fixa ({asset.indexer} {asset.indexerRate}%)
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">Valor Bruto Teórico</span>
                <span className="font-mono-num font-semibold">{maskCurrency(position.fixedIncomeGrossBRL)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">IR Estimado ({((position.fixedIncomeTaxRate || 0) * 100).toFixed(1)}%)</span>
                <span className="font-mono-num">{asset.taxExempt ? 'Isento (LCI/LCA)' : maskCurrency(position.fixedIncomeTaxBRL || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">Valor Líquido</span>
                <span className="font-mono-num font-bold text-teal-950">{maskCurrency(position.fixedIncomeNetBRL || 0)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-teal-700">
                <span>Emissão: {formatDateBR(asset.issueDate)}</span>
                <span>Vencimento: {formatDateBR(asset.maturityDate)}</span>
              </div>
            </div>
          )}

          {/* Editable Settings */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">Parâmetros do Ativo</h4>
            <div>
              <label className="text-xs font-medium text-slate-600">Preço Teto ({asset.currency})</label>
              <input
                type="number"
                step="0.01"
                value={ceiling}
                onChange={(e) => setCeiling(e.target.value)}
                placeholder="Ex: 58.00"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Setor Econômico</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                {KNOWN_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isReserve}
                onChange={(e) => setIsReserve(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-600"
              />
              Considerar este ativo como Reserva de Emergência
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Save className="h-3.5 w-3.5" /> Salvar Alterações
          </button>
        </div>
      </div>
    </div>
  );
}
