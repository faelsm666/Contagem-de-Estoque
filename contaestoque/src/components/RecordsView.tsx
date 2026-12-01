import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { exportCountsToExcel } from '../lib/excelExport';
import { formatDateTimeBr, normalizeText } from '../lib/starterCatalog';
import type { InventoryCount } from '../types/inventory';

interface RecordsViewProps {
  counts: InventoryCount[];
  onEditCount: (count: InventoryCount) => void;
  onDeleteCount: (countId: string) => Promise<void>;
  onGoToCount: () => void;
}

export const RecordsView: React.FC<RecordsViewProps> = ({
  counts,
  onEditCount,
  onDeleteCount,
  onGoToCount,
}) => {
  const [search, setSearch] = useState('');
  const [syncFilter, setSyncFilter] = useState<'all' | 'synced' | 'pending'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return counts.filter((c) => {
      if (syncFilter !== 'all' && c.syncStatus !== syncFilter) return false;
      if (!q) return true;
      const hay = normalizeText(
        `${c.addressCode} ${c.productSku} ${c.productDescription} ${c.barcode} ${c.lotCode} ${c.countedByName} ${c.notes}`
      );
      return hay.includes(q);
    });
  }, [counts, search, syncFilter]);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-slate-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 font-display">
              Histórico de Contagens Inseridas
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Auditoria completa por endereço, produto, lote, operador e data/hora exata
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => exportCountsToExcel(filtered)}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              Exportar Excel (.xlsx)
            </button>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSyncFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  syncFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos ({counts.length})
              </button>
              <button
                type="button"
                onClick={() => setSyncFilter('synced')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  syncFilter === 'synced'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sincronizados
              </button>
              <button
                type="button"
                onClick={() => setSyncFilter('pending')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  syncFilter === 'pending'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pendentes ({counts.filter((c) => c.syncStatus === 'pending').length})
              </button>
            </div>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por endereço, descrição, lote ou pessoa..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-10 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700">
            {counts.length === 0
              ? 'Nenhuma contagem registrada neste inventário.'
              : 'Nenhum registro corresponde ao filtro atual.'}
          </p>
          {counts.length === 0 && (
            <button
              type="button"
              onClick={onGoToCount}
              className="inline-flex items-center px-4 py-2.5 min-h-[44px] rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors"
            >
              Registrar Primeira Contagem
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Endereço Contado</th>
                <th className="py-3 px-4">Produto (End. Catálogo)</th>
                <th className="py-3 px-4">Lote</th>
                <th className="py-3 px-4 text-right">Qtd</th>
                <th className="py-3 px-4">Contado por</th>
                <th className="py-3 px-4">Data / Horário</th>
                <th className="py-3 px-4">Sincronização</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {row.addressCode}
                  </td>
                  <td className="py-3 px-4 max-w-xs">
                    <div className="font-medium text-slate-900 truncate">
                      {row.productDescription}
                    </div>
                    <div className="text-xs font-mono text-slate-500">
                      {row.productSku}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                    {row.lotCode}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {row.quantity}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      {row.unit}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {row.countedByName}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {formatDateTimeBr(row.countedAtIso)}
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    {row.syncStatus === 'synced' ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Sincronizado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                        <Clock className="w-3.5 h-3.5" />
                        Pendente Offline
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    {confirmDeleteId === row.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteCount(row.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 hover:bg-slate-50"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditCount(row)}
                          aria-label="Editar contagem"
                          className="p-2 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-blue-50 min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(row.id)}
                          aria-label="Excluir contagem"
                          className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 min-w-[36px] min-h-[36px] inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
