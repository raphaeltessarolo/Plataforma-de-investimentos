import React, { useMemo, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { formatQuantity } from '../utils/formatters';

export function IRPFPage() {
  const { assets, transactions, effectiveExchangeRate } = usePortfolio();
  const { maskCurrency } = useUI();

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([new Date().getFullYear(), new Date().getFullYear() - 1]);
    for (const tx of transactions) {
      const y = Number(tx.date.slice(0, 4));
      if (y > 2000) yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [transactions]);

  const [year, setYear] = useState<number>(availableYears[0] || 2026);

  // Position on Dec 31 of selected year + Monthly Realized P&L
  const { dec31Positions, monthlyRealized } = useMemo(() => {
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const cutoff = `${year}-12-31`;
    const sorted = transactions
      .filter((t) => t.date <= cutoff)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));

    const state = new Map<string, { qty: number; totalCostOriginal: number }>();
    const realizedByMonth = new Map<
      string,
      { month: string; grossSalesBRL: number; profitLossBRL: number; opsCount: number }
    >();

    for (const tx of sorted) {
      const a = assetMap.get(tx.asset_id);
      if (!a) continue;
      const st = state.get(tx.asset_id) || { qty: 0, totalCostOriginal: 0 };
      const fx = a.currency === 'USD' ? effectiveExchangeRate : 1;

      if (tx.type === 'buy') {
        st.totalCostOriginal += tx.quantity * tx.price + tx.costs;
        st.qty += tx.quantity;
      } else {
        const avgBefore = st.qty > 0 ? st.totalCostOriginal / st.qty : 0;
        const soldQty = Math.min(tx.quantity, st.qty);
        const proceedsOrig = tx.quantity * tx.price - tx.costs;
        const pnlOrig = proceedsOrig - avgBefore * soldQty;

        st.totalCostOriginal = Math.max(0, st.totalCostOriginal - avgBefore * soldQty);
        st.qty = Math.max(0, st.qty - tx.quantity);

        if (tx.date.startsWith(String(year))) {
          const ym = tx.date.slice(0, 7);
          const entry = realizedByMonth.get(ym) || {
            month: ym,
            grossSalesBRL: 0,
            profitLossBRL: 0,
            opsCount: 0,
          };
          entry.grossSalesBRL += tx.quantity * tx.price * fx;
          entry.profitLossBRL += pnlOrig * fx;
          entry.opsCount += 1;
          realizedByMonth.set(ym, entry);
        }
      }
      state.set(tx.asset_id, st);
    }

    const dec31 = Array.from(state.entries())
      .filter(([, st]) => st.qty > 0.000001)
      .map(([assetId, st]) => {
        const asset = assetMap.get(assetId)!;
        const fx = asset.currency === 'USD' ? effectiveExchangeRate : 1;
        const avgPrice = st.qty > 0 ? st.totalCostOriginal / st.qty : 0;
        return {
          asset,
          qty: st.qty,
          avgPriceOriginal: avgPrice,
          totalCostOriginal: st.totalCostOriginal,
          totalCostBRL: st.totalCostOriginal * fx,
        };
      })
      .sort((a, b) => b.totalCostBRL - a.totalCostBRL);

    const monthly = Array.from(realizedByMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
    return { dec31Positions: dec31, monthlyRealized: monthly };
  }, [assets, transactions, year, effectiveExchangeRate]);

  const totalCostDec31 = dec31Positions.reduce((s, p) => s + p.totalCostBRL, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Imposto de Renda (IRPF)</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Bens e Direitos em 31/12/{year} (quantidade, preço médio e custo de aquisição) e apuração mensal de lucro/prejuízo realizado
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Ano-Calendário:</span>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-xs font-bold text-slate-900"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">Custo Total de Aquisição em 31/12/{year}</div>
            <div className="font-mono-num text-xl font-bold text-slate-900">{maskCurrency(totalCostDec31)}</div>
          </div>
        </div>
        <div className="text-xs text-slate-500">
          Ativos em USD convertidos pela taxa de referência R$ {effectiveExchangeRate.toFixed(2)}
        </div>
      </div>

      {/* Bens e Direitos Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">Posição Consolidada em 31/12/{year} (Bens e Direitos)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Ativo</th>
                <th className="px-3 py-3">Categoria</th>
                <th className="px-3 py-3 text-right">Quantidade</th>
                <th className="px-3 py-3 text-right">Preço Médio</th>
                <th className="px-3 py-3 text-right">Custo Original</th>
                <th className="px-4 py-3 text-right">Situação 31/12/{year} (BRL)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dec31Positions.map((row) => (
                <tr key={row.asset.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <span className="font-mono-num font-bold text-slate-900">{row.asset.ticker}</span>
                    <div className="text-[11px] text-slate-500">{row.asset.name}</div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{row.asset.category}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">{formatQuantity(row.qty)}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">
                    {maskCurrency(row.avgPriceOriginal, row.asset.currency)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num text-slate-600">
                    {maskCurrency(row.totalCostOriginal, row.asset.currency)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num font-bold text-slate-900">
                    {maskCurrency(row.totalCostBRL)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Monthly Realized P&L */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-bold text-slate-900">Apuração Mensal de Lucro / Prejuízo Realizado ({year})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Mês</th>
                <th className="px-3 py-3 text-right">Operações de Venda</th>
                <th className="px-3 py-3 text-right">Volume Total Vendido (BRL)</th>
                <th className="px-3 py-3 text-right">Lucro / Prejuízo Realizado</th>
                <th className="px-4 py-3 text-right">Enquadramento Ações B3 (R$ 20k)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyRealized.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Nenhuma operação de venda registrada no ano-calendário {year}.
                  </td>
                </tr>
              )}
              {monthlyRealized.map((m) => (
                <tr key={m.month} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono-num font-semibold text-slate-900">{m.month}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">{m.opsCount}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">{maskCurrency(m.grossSalesBRL)}</td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono-num font-bold ${
                      m.profitLossBRL >= 0 ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {maskCurrency(m.profitLossBRL)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        m.grossSalesBRL <= 20000
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {m.grossSalesBRL <= 20000 ? 'Abaixo de R$ 20k (Isento Ações Swing)' : 'Acima de R$ 20k (Verificar DARF)'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
