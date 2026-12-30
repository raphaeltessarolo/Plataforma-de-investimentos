import React, { useMemo, useState } from 'react';
import { Plus, Search, ShieldCheck, CheckCircle2, AlertCircle, Compass } from 'lucide-react';
import { ConsolidatedPosition } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { AssetSlideOver } from '../components/AssetSlideOver';
import { AddAssetModal } from '../components/AddAssetModal';
import { formatPercent, formatQuantity } from '../utils/formatters';

export function WatchlistPage() {
  const { positions, fundamentalsWatchlist, addFundamentalWatch } = usePortfolio();
  const { maskCurrency, notify } = useUI();

  const [category, setCategory] = useState<string>('Todos');
  const [search, setSearch] = useState('');
  const [selectedPosition, setSelectedPosition] = useState<ConsolidatedPosition | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return positions.filter((p) => {
      if (category === 'Ativos na Carteira' && p.quantity <= 0) return false;
      if (category !== 'Todos' && category !== 'Ativos na Carteira' && p.asset.category !== category) return false;
      if (q && !p.asset.ticker.includes(q) && !p.asset.name.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [positions, category, search]);

  const filteredTotals = useMemo(() => {
    let activeCount = 0;
    let totalInvestedBRL = 0;
    let totalCurrentBRL = 0;
    let totalDailyBRL = 0;
    let totalPrevCloseBRL = 0;
    for (const p of filtered) {
      if (p.quantity > 0.000001) {
        activeCount += 1;
        totalInvestedBRL += p.totalCostBRL;
        totalCurrentBRL += p.currentValueBRL;
        totalDailyBRL += p.dailyChangeBRL;
        totalPrevCloseBRL += p.previousCloseValueBRL;
      }
    }
    const pnlBRL = totalCurrentBRL - totalInvestedBRL;
    const pnlPct = totalInvestedBRL > 0 ? (pnlBRL / totalInvestedBRL) * 100 : 0;
    const dailyPct = totalPrevCloseBRL > 0 ? (totalDailyBRL / totalPrevCloseBRL) * 100 : 0;
    return { activeCount, totalInvestedBRL, totalCurrentBRL, pnlBRL, pnlPct, totalDailyBRL, dailyPct };
  }, [filtered]);

  const radarOnlyTickers = useMemo(() => {
    const ownedTickers = new Set(positions.map((p) => p.asset.ticker));
    return fundamentalsWatchlist.filter((f) => !ownedTickers.has(f.ticker));
  }, [positions, fundamentalsWatchlist]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Meus Ativos & Radar</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Visão unificada das posições ativas em carteira, preço teto, valuation de Renda Fixa e ativos monitorados no Radar
          </p>
        </div>

        <button
          id="btn-add-asset"
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Novo Ativo
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          {['Todos', 'Ativos na Carteira', 'Ações', 'FIIs', 'Exterior', 'Renda Fixa', 'Reserva de Emergência', 'Cripto'].map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  category === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>

        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar ticker ou nome..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Filtered Category Subtotal Strip */}
      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs">
          <div className="text-slate-600">
            Exibindo <strong className="text-slate-900">{filtered.length}</strong> ativo(s) em{' '}
            <strong className="text-slate-900">{category}</strong>
            {filteredTotals.activeCount !== filtered.length && (
              <span className="text-slate-500"> ({filteredTotals.activeCount} com saldo ativo)</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono-num">
            <span className="text-slate-600">
              Investido: <strong className="text-slate-900">{maskCurrency(filteredTotals.totalInvestedBRL)}</strong>
            </span>
            <span className="text-slate-600">
              Saldo Atual: <strong className="text-slate-900">{maskCurrency(filteredTotals.totalCurrentBRL)}</strong>
            </span>
            <span
              className={`font-semibold ${
                filteredTotals.totalDailyBRL > 0.005
                  ? 'text-emerald-700'
                  : filteredTotals.totalDailyBRL < -0.005
                  ? 'text-red-600'
                  : 'text-slate-500'
              }`}
            >
              Dia: {filteredTotals.totalDailyBRL > 0 ? '+' : ''}
              {maskCurrency(filteredTotals.totalDailyBRL)} ({formatPercent(filteredTotals.dailyPct, 2, true)})
            </span>
            <span
              className={`font-semibold ${
                filteredTotals.pnlBRL >= 0 ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              Total: {filteredTotals.pnlBRL >= 0 ? '+' : ''}
              {maskCurrency(filteredTotals.pnlBRL)} ({formatPercent(filteredTotals.pnlPct, 2, true)})
            </span>
          </div>
        </div>
      )}

      {/* Assets Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Ativo</th>
                <th className="px-3 py-3">Classe / Setor</th>
                <th className="px-3 py-3 text-right">Qtd.</th>
                <th className="px-3 py-3 text-right">PM</th>
                <th className="px-3 py-3 text-right">Cotação Atual</th>
                <th className="px-3 py-3 text-right">Preço Teto</th>
                <th className="px-3 py-3 text-right">Saldo (BRL)</th>
                <th className="px-3 py-3 text-right">Dia</th>
                <th className="px-4 py-3 text-right">Rentabilidade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((pos) => (
                <tr
                  key={pos.asset.id}
                  onClick={() => setSelectedPosition(pos)}
                  className="cursor-pointer transition hover:bg-teal-50/40"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                        {pos.asset.ticker}
                      </span>
                      {pos.asset.isEmergencyReserve && (
                        <span title="Reserva de Emergência">
                          <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{pos.asset.name}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-700">{pos.asset.category}</div>
                    <div className="text-[11px] text-slate-500">{pos.asset.sector}</div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                    {formatQuantity(pos.quantity)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-600">
                    {maskCurrency(pos.averagePrice, pos.asset.currency)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num">
                    <div className="font-semibold text-slate-900">
                      {maskCurrency(pos.currentPriceOriginal, pos.asset.currency)}
                    </div>
                    <div
                      className={`text-[10px] font-medium ${
                        pos.pricingSource === 'manual' ? 'text-amber-600' : 'text-emerald-700'
                      }`}
                    >
                      {pos.pricingSource === 'tesouro-oficial'
                        ? 'Tesouro Oficial'
                        : pos.pricingSource === 'cdb-bcb-auto'
                        ? `Auto (${pos.asset.indexer || 'CDI'})`
                        : pos.pricingSource === 'live-quote'
                        ? 'Ao vivo'
                        : 'Manual'}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num">
                    {pos.ceilingPrice ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          pos.belowCeiling
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {pos.belowCeiling ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <AlertCircle className="h-3 w-3" />
                        )}
                        {maskCurrency(pos.ceilingPrice, pos.asset.currency)}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num font-bold text-slate-900">
                    {maskCurrency(pos.currentValueBRL)}
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-mono-num font-medium ${
                      pos.dailyChangePercent > 0.0005
                        ? 'text-emerald-600'
                        : pos.dailyChangePercent < -0.0005
                        ? 'text-red-600'
                        : 'text-slate-400'
                    }`}
                  >
                    <div>{formatPercent(pos.dailyChangePercent, 2, true)}</div>
                    {Math.abs(pos.dailyChangeBRL) >= 0.01 && (
                      <div className="text-[10px] opacity-80">
                        {pos.dailyChangeBRL > 0 ? '+' : ''}
                        {maskCurrency(pos.dailyChangeBRL)}
                      </div>
                    )}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono-num font-semibold ${
                      pos.unrealizedPnlPercent >= 0 ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {formatPercent(pos.unrealizedPnlPercent, 2, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Radar-only Watchlist Section */}
      {radarOnlyTickers.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Compass className="h-4 w-4 text-teal-600" />
            Ativos Monitorados no Radar (fora da carteira atual)
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {radarOnlyTickers.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono-num text-xs font-bold text-slate-800"
              >
                {item.ticker}
              </span>
            ))}
          </div>
        </div>
      )}

      <AssetSlideOver position={selectedPosition} onClose={() => setSelectedPosition(null)} />
      <AddAssetModal open={addModalOpen} onClose={() => setAddModalOpen(false)} />
      {void addFundamentalWatch}
      {void notify}
    </div>
  );
}
