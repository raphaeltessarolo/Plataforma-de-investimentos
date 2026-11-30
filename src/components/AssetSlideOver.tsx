import React, { useEffect, useState } from 'react';
import { X, Save, ShieldCheck, TrendingUp, RefreshCw } from 'lucide-react';
import { ConsolidatedPosition, FixedIncomeIndexer } from '../types';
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

  const [ceiling, setCeiling] = useState<string>('');
  const [sector, setSector] = useState<string>('Outros');
  const [isReserve, setIsReserve] = useState<boolean>(false);
  const [manualOverride, setManualOverride] = useState<boolean>(false);
  const [manualPrice, setManualPrice] = useState<string>('');
  const [indexer, setIndexer] = useState<FixedIncomeIndexer>('CDI');
  const [indexerRate, setIndexerRate] = useState<string>('100');
  const [taxExempt, setTaxExempt] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!position) return;
    setCeiling(position.ceilingPrice ? String(position.ceilingPrice) : '');
    setSector(position.asset.sector || 'Outros');
    setIsReserve(Boolean(position.asset.isEmergencyReserve));
    setManualOverride(Boolean(position.asset.manualPriceOverride));
    setManualPrice(
      position.asset.currentPrice > 0
        ? String(Number(position.asset.currentPrice.toFixed(2)))
        : String(Number(position.currentPriceOriginal.toFixed(2)))
    );
    setIndexer(position.asset.indexer || 'CDI');
    setIndexerRate(String(position.asset.indexerRate ?? 100));
    setTaxExempt(Boolean(position.asset.taxExempt));
  }, [position]);

  if (!position) return null;
  const { asset } = position;
  const isFixedIncome =
    asset.category === 'Renda Fixa' ||
    asset.category === 'Reserva de Emergência' ||
    Boolean(asset.tesouroTitle) ||
    asset.ticker.startsWith('TESOURO-');

  const pricingBadge = {
    'tesouro-oficial': {
      label: `Tesouro Transparente Oficial${position.tesouroBaseDate ? ` (${formatDateBR(position.tesouroBaseDate)})` : ''}`,
      cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
    },
    'cdb-bcb-auto': {
      label: `Renda Fixa Auto (${asset.indexer || 'CDI'} via BCB)`,
      cls: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
    },
    'live-quote': {
      label: 'Cotação de Mercado Ao Vivo',
      cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
    },
    manual: {
      label: 'Atualização Manual',
      cls: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
    },
  }[position.pricingSource || 'manual'];

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedCeiling = ceiling ? Number(ceiling) : undefined;
      const parsedManualPrice = manualPrice ? Number(manualPrice) : asset.currentPrice;
      await upsertAsset({
        ...asset,
        sector,
        isEmergencyReserve: isReserve,
        ceilingPrice: parsedCeiling,
        manualPriceOverride: manualOverride,
        currentPrice: manualOverride && parsedManualPrice > 0 ? parsedManualPrice : asset.currentPrice,
        ...(isFixedIncome
          ? {
              indexer,
              indexerRate: Number(indexerRate) || 100,
              taxExempt,
            }
          : {}),
      });
      if (parsedCeiling && parsedCeiling > 0) {
        await updateSettings({
          targets: {
            ...settings.targets,
            ceilingPrices: { ...settings.targets.ceilingPrices, [asset.id]: parsedCeiling },
          },
        });
      }
      notify(`${asset.ticker} atualizado (${manualOverride ? 'modo manual' : 'atualização automática'}).`, 'success');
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-sm font-bold text-white">
                {asset.ticker}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {asset.category}
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${pricingBadge.cls}`}>
                {pricingBadge.label}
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
              <div className="text-[11px] font-medium text-slate-500">
                {position.pricingSource === 'tesouro-oficial' ? 'PU Oficial Resgate' : 'Cotação / Valor Unit.'}
              </div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {maskCurrency(position.currentPriceOriginal, asset.currency)}
              </div>
              <div className="text-[11px] text-slate-500">
                PM: {maskCurrency(position.averagePrice, asset.currency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Posição Líquida Consolidada</div>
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
                <ShieldCheck className="h-4 w-4 text-teal-600" />
                {position.pricingSource === 'tesouro-oficial'
                  ? `Marcação Oficial Tesouro Transparente (${formatDateBR(position.tesouroBaseDate)})`
                  : `Valuation Automático CDB/RF (${asset.indexer} ${asset.indexerRate}%)`}
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">Valor Bruto Atual</span>
                <span className="font-mono-num font-semibold">{maskCurrency(position.fixedIncomeGrossBRL)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">IR Estimado ({((position.fixedIncomeTaxRate || 0) * 100).toFixed(1)}%)</span>
                <span className="font-mono-num">{asset.taxExempt ? 'Isento (LCI/LCA)' : maskCurrency(position.fixedIncomeTaxBRL || 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-teal-800">Valor Líquido de Resgate</span>
                <span className="font-mono-num font-bold text-teal-950">{maskCurrency(position.fixedIncomeNetBRL || 0)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-teal-700">
                <span>Emissão: {formatDateBR(asset.issueDate)}</span>
                <span>Vencimento: {formatDateBR(asset.maturityDate)}</span>
              </div>
            </div>
          )}

          {/* Pricing Mode (Automatic vs Manual) & Fixed Income Config */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                <RefreshCw className="h-3.5 w-3.5 text-teal-600" /> Atualização de Preço
              </h4>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setManualOverride(false)}
                  className={`rounded-md px-2.5 py-1 ${!manualOverride ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                >
                  Automático
                </button>
                <button
                  type="button"
                  onClick={() => setManualOverride(true)}
                  className={`rounded-md px-2.5 py-1 ${manualOverride ? 'bg-amber-600 text-white' : 'text-slate-600'}`}
                >
                  Manual
                </button>
              </div>
            </div>

            {manualOverride && (
              <div>
                <label className="text-xs font-medium text-slate-600">
                  Valor Unitário Manual ({asset.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={manualPrice}
                  onChange={(e) => setManualPrice(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 py-2 text-xs font-mono-num font-semibold"
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Ideal para CDBs sem taxa padronizada ou títulos com marcação específica da corretora.
                </p>
              </div>
            )}

            {isFixedIncome && !manualOverride && (
              <div className="grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50 p-3">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Indexador (CDB/RF)</label>
                  <select
                    value={indexer}
                    onChange={(e) => setIndexer(e.target.value as FixedIncomeIndexer)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="CDI">CDI (% do CDI)</option>
                    <option value="SELIC">SELIC (+% a.a.)</option>
                    <option value="IPCA">IPCA (+% a.a.)</option>
                    <option value="PRE">Prefixado (% a.a.)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Taxa contratada</label>
                  <input
                    type="number"
                    step="0.01"
                    value={indexerRate}
                    onChange={(e) => setIndexerRate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono-num text-xs"
                  />
                </div>
                <label className="col-span-2 flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={taxExempt}
                    onChange={(e) => setTaxExempt(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                  />
                  Isento de IR (LCI / LCA / CRI / CRA)
                </label>
              </div>
            )}

            <h4 className="pt-2 text-xs font-bold uppercase tracking-wider text-slate-700">Parâmetros Gerais</h4>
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
