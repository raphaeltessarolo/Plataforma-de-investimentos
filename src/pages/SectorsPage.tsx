import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { KNOWN_SECTORS } from '../utils/sectorCatalog';
import { formatPercent } from '../utils/formatters';

const PALETTE = [
  '#0f766e',
  '#0284c7',
  '#0f172a',
  '#059669',
  '#d97706',
  '#0d9488',
  '#475569',
  '#14b8a6',
  '#0369a1',
  '#64748b',
];

export function SectorsPage() {
  const { activePositions, upsertAsset } = usePortfolio();
  const { maskCurrency, notify } = useUI();

  const [categoryFilter, setCategoryFilter] = useState<string>('Todas');
  const [expandedSector, setExpandedSector] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (categoryFilter === 'Todas') return activePositions;
    return activePositions.filter((p) => p.asset.category === categoryFilter);
  }, [activePositions, categoryFilter]);

  const totalFilteredBRL = useMemo(
    () => filtered.reduce((s, p) => s + p.currentValueBRL, 0),
    [filtered]
  );

  const sectorGroups = useMemo(() => {
    const map = new Map<string, { sector: string; totalBRL: number; positions: typeof filtered }>();
    for (const pos of filtered) {
      const sec = pos.asset.sector || 'Outros';
      const entry = map.get(sec) || { sector: sec, totalBRL: 0, positions: [] };
      entry.totalBRL += pos.currentValueBRL;
      entry.positions.push(pos);
      map.set(sec, entry);
    }
    return Array.from(map.values())
      .map((g, i) => ({
        ...g,
        percent: totalFilteredBRL > 0 ? (g.totalBRL / totalFilteredBRL) * 100 : 0,
        color: PALETTE[i % PALETTE.length],
      }))
      .sort((a, b) => b.totalBRL - a.totalBRL);
  }, [filtered, totalFilteredBRL]);

  const handleSectorChange = async (assetId: string, newSector: string) => {
    const pos = activePositions.find((p) => p.asset.id === assetId);
    if (!pos) return;
    await upsertAsset({ ...pos.asset, sector: newSector });
    notify(`Setor de ${pos.asset.ticker} alterado para ${newSector}.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Distribuição Setorial</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Classificação econômica automática via catálogo setorial com edição manual por ativo
          </p>
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="Todas">Todas as categorias</option>
          <option value="Ações">Ações</option>
          <option value="FIIs">FIIs</option>
          <option value="Exterior">Exterior</option>
          <option value="Renda Fixa">Renda Fixa</option>
          <option value="Reserva de Emergência">Reserva de Emergência</option>
          <option value="Cripto">Cripto</option>
        </select>
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900">Participação por Setor (Pizza)</h2>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={sectorGroups} dataKey="totalBRL" nameKey="sector" innerRadius={58} outerRadius={105} paddingAngle={2}>
                  {sectorGroups.map((entry) => (
                    <Cell key={entry.sector} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900">Exposição Financeira por Setor (Barras)</h2>
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sectorGroups.slice(0, 8)} layout="vertical" margin={{ left: 10, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="sector" width={155} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
                <Bar dataKey="totalBRL" fill="#0f766e" radius={[0, 6, 6, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Expandable Sector List with Manual Sector Edit */}
      <div className="space-y-2.5">
        {sectorGroups.map((group) => {
          const expanded = expandedSector === group.sector;
          return (
            <div key={group.sector} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <button
                type="button"
                onClick={() => setExpandedSector(expanded ? null : group.sector)}
                className="flex w-full items-center justify-between px-5 py-3.5 text-left transition hover:bg-slate-50"
              >
                <div className="flex items-center gap-3">
                  {expanded ? (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-500" />
                  )}
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: group.color }} />
                  <div>
                    <div className="text-sm font-bold text-slate-900">{group.sector}</div>
                    <div className="text-[11px] text-slate-500">{group.positions.length} ativo(s)</div>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-mono-num text-sm font-bold text-slate-900">
                    {maskCurrency(group.totalBRL)}
                  </div>
                  <div className="font-mono-num text-xs font-semibold text-teal-700">
                    {formatPercent(group.percent, 1)}
                  </div>
                </div>
              </button>

              {expanded && (
                <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-3">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-1.5">Ticker</th>
                        <th className="py-1.5">Categoria</th>
                        <th className="py-1.5 text-right">Saldo</th>
                        <th className="py-1.5 text-right">Reclassificar Setor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {group.positions.map((pos) => (
                        <tr key={pos.asset.id}>
                          <td className="py-2.5 font-mono-num font-bold text-slate-900">
                            {pos.asset.ticker}{' '}
                            <span className="font-sans font-normal text-slate-500">· {pos.asset.name}</span>
                          </td>
                          <td className="py-2.5 text-slate-600">{pos.asset.category}</td>
                          <td className="py-2.5 text-right font-mono-num font-semibold text-slate-900">
                            {maskCurrency(pos.currentValueBRL)}
                          </td>
                          <td className="py-2.5 text-right">
                            <select
                              value={pos.asset.sector}
                              onChange={(e) => handleSectorChange(pos.asset.id, e.target.value)}
                              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              {KNOWN_SECTORS.map((s) => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
