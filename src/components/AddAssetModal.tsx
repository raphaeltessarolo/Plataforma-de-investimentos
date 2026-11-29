import React, { useState } from 'react';
import { X, Plus } from 'lucide-react';
import { AssetCategory, AssetCurrency, FixedIncomeIndexer } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { inferAssetSector, KNOWN_SECTORS } from '../utils/sectorCatalog';

export function AddAssetModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { upsertAsset } = usePortfolio();
  const { tesouroTitles, refreshQuotes } = useQuotes();
  const { notify } = useUI();

  const [ticker, setTicker] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('Ações');
  const [currency, setCurrency] = useState<AssetCurrency>('BRL');
  const [sector, setSector] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [ceilingPrice, setCeilingPrice] = useState('');
  const [isEmergencyReserve, setIsEmergencyReserve] = useState(false);

  // Fixed income fields
  const [indexer, setIndexer] = useState<FixedIncomeIndexer>('CDI');
  const [indexerRate, setIndexerRate] = useState('100');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [maturityDate, setMaturityDate] = useState('2029-01-01');
  const [taxExempt, setTaxExempt] = useState(false);
  const [institution, setInstitution] = useState('');
  const [tesouroTitle, setTesouroTitle] = useState('');

  if (!open) return null;

  const isRF = category === 'Renda Fixa' || category === 'Reserva de Emergência';

  const handleSelectTesouro = (code: string) => {
    const found = tesouroTitles.find((t) => t.code === code);
    if (!found) return;
    setTicker(found.code);
    setName(found.name);
    setTesouroTitle(found.name);
    setIndexer(found.indexer);
    setIndexerRate(String(found.annualRate));
    setMaturityDate(found.maturityDate);
    setCurrentPrice(String(found.unitPrice));
    setInstitution('Tesouro Nacional');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticker.trim()) return;
    const cleanTicker = ticker.trim().toUpperCase();
    await upsertAsset({
      ticker: cleanTicker,
      name: name.trim() || cleanTicker,
      type: category,
      category,
      sector: sector || inferAssetSector(cleanTicker, category),
      isEmergencyReserve: isEmergencyReserve || category === 'Reserva de Emergência',
      currency: category === 'Exterior' || category === 'Cripto' ? 'USD' : currency,
      currentPrice: Number(currentPrice) || 0,
      ceilingPrice: ceilingPrice ? Number(ceilingPrice) : undefined,
      ...(isRF
        ? {
            indexer,
            indexerRate: Number(indexerRate) || 100,
            issueDate,
            maturityDate,
            taxExempt,
            institution: institution || 'Emissor Bancário',
            tesouroTitle: tesouroTitle || undefined,
          }
        : {}),
    });
    if (!isRF) refreshQuotes([cleanTicker]);
    notify(`Ativo ${cleanTicker} adicionado à carteira.`, 'success');
    setTicker('');
    setName('');
    setCurrentPrice('');
    setCeilingPrice('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">Cadastrar Novo Ativo</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] space-y-4 overflow-y-auto p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">Categoria</label>
              <select
                value={category}
                onChange={(e) => {
                  const cat = e.target.value as AssetCategory;
                  setCategory(cat);
                  setCurrency(cat === 'Exterior' || cat === 'Cripto' ? 'USD' : 'BRL');
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="Ações">Ações</option>
                <option value="FIIs">FIIs</option>
                <option value="Exterior">Exterior</option>
                <option value="Renda Fixa">Renda Fixa</option>
                <option value="Reserva de Emergência">Reserva de Emergência</option>
                <option value="Cripto">Cripto</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">Moeda</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as AssetCurrency)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="BRL">BRL (R$)</option>
                <option value="USD">USD (US$)</option>
              </select>
            </div>
          </div>

          {isRF && tesouroTitles.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-teal-700">Importar do Tesouro Direto (opcional)</label>
              <select
                onChange={(e) => handleSelectTesouro(e.target.value)}
                defaultValue=""
                className="mt-1 w-full rounded-lg border border-teal-300 bg-teal-50/40 px-3 py-2 text-xs"
              >
                <option value="">Selecionar título do Tesouro Transparente...</option>
                {tesouroTitles.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name} — {t.rateLabel} (Venc. {t.maturityDate})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">Ticker / Código *</label>
              <input
                required
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                placeholder="Ex: WEGE3, HGLG11, VOO, BTC"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold uppercase"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">Nome do Ativo</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: WEG S.A."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="text-xs font-semibold text-slate-700">Preço Atual</label>
              <input
                type="number"
                step="0.01"
                value={currentPrice}
                onChange={(e) => setCurrentPrice(e.target.value)}
                placeholder="0,00"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">Preço Teto</label>
              <input
                type="number"
                step="0.01"
                value={ceilingPrice}
                onChange={(e) => setCeilingPrice(e.target.value)}
                placeholder="Opcional"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">Setor</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">Automático</option>
                {KNOWN_SECTORS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          {isRF && (
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Indexador</label>
                <select
                  value={indexer}
                  onChange={(e) => setIndexer(e.target.value as FixedIncomeIndexer)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="CDI">CDI (% do CDI)</option>
                  <option value="IPCA">IPCA+ (% a.a.)</option>
                  <option value="PRE">Prefixado (% a.a.)</option>
                  <option value="SELIC">SELIC (+% a.a.)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Taxa / Percentual</label>
                <input
                  type="number"
                  step="0.01"
                  value={indexerRate}
                  onChange={(e) => setIndexerRate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Data de Emissão</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Vencimento</label>
                <input
                  type="date"
                  value={maturityDate}
                  onChange={(e) => setMaturityDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600">Instituição Emissora</label>
                <input
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Ex: BTG, Itaú, Tesouro"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={taxExempt}
                  onChange={(e) => setTaxExempt(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600"
                />
                Isento de IR (LCI/LCA/CRI/CRA)
              </label>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isEmergencyReserve}
              onChange={(e) => setIsEmergencyReserve(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-600"
            />
            Marcar como Reserva de Emergência
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Plus className="h-3.5 w-3.5" /> Cadastrar Ativo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
