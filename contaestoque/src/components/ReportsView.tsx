import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import { exportFullReportToExcel } from '../lib/excelExport';
import { formatDateTimeBr } from '../lib/starterCatalog';
import type {
  AddressReportRow,
  CatalogAddress,
  CatalogLot,
  CatalogProduct,
  InventoryCount,
  LotReportRow,
  ProductReportRow,
} from '../types/inventory';

interface ReportsViewProps {
  addresses: CatalogAddress[];
  products: CatalogProduct[];
  lots: CatalogLot[];
  counts: InventoryCount[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  addresses,
  products,
  lots,
  counts,
}) => {
  const [reportTab, setReportTab] = useState<'product' | 'address' | 'lot'>('product');
  const [onlyDivergent, setOnlyDivergent] = useState(false);

  const productRows: ProductReportRow[] = useMemo(() => {
    const productMap = new Map<string, CatalogProduct>();
    for (const p of products) {
      productMap.set(p.sku, p);
    }

    // Include products counted outside the catalog
    for (const c of counts) {
      if (!productMap.has(c.productSku)) {
        productMap.set(c.productSku, {
          id: `EXT_${c.productSku}`,
          sku: c.productSku,
          barcode: c.barcode,
          description: c.productDescription,
          category: 'Fora do Catálogo',
          unit: c.unit,
          expectedQty: 0,
          active: true,
          workspaceOwnerId: c.workspaceOwnerId,
          createdByUid: c.countedByUid,
        });
      }
    }

    return Array.from(productMap.values()).map((prod) => {
      const prodCounts = counts.filter((c) => c.productSku === prod.sku);
      const countedQty = prodCounts.reduce((acc, c) => acc + c.quantity, 0);
      const variance = countedQty - prod.expectedQty;
      const addrSet = new Set(prodCounts.map((c) => c.addressCode));
      const lotSet = new Set(prodCounts.map((c) => c.lotCode));

      const sorted = [...prodCounts].sort((a, b) =>
        b.countedAtIso.localeCompare(a.countedAtIso)
      );

      let accuracyPct = 100;
      if (prod.expectedQty > 0) {
        accuracyPct = Math.max(
          0,
          Math.round((1 - Math.abs(variance) / prod.expectedQty) * 1000) / 10
        );
      } else if (countedQty > 0) {
        accuracyPct = 0;
      }

      const status: ProductReportRow['status'] =
        prodCounts.length === 0
          ? 'pendente'
          : Math.abs(variance) < 0.0001
          ? 'conferido'
          : 'divergencia';

      return {
        sku: prod.sku,
        barcode: prod.barcode,
        description: prod.description,
        category: prod.category,
        unit: prod.unit,
        expectedQty: prod.expectedQty,
        countedQty,
        variance,
        accuracyPct,
        addressCount: addrSet.size,
        lotCount: lotSet.size,
        entriesCount: prodCounts.length,
        lastCountedAtIso: sorted[0]?.countedAtIso || null,
        lastCountedBy: sorted[0]?.countedByName || null,
        status,
      };
    });
  }, [products, counts]);

  const addressRows: AddressReportRow[] = useMemo(() => {
    const addrMap = new Map<string, CatalogAddress>();
    for (const a of addresses) {
      addrMap.set(a.code, a);
    }
    for (const c of counts) {
      if (!addrMap.has(c.addressCode)) {
        addrMap.set(c.addressCode, {
          id: `EXT_${c.addressCode}`,
          code: c.addressCode,
          zone: 'Fora do Catálogo',
          description: `Endereço ${c.addressCode}`,
          active: true,
          workspaceOwnerId: c.workspaceOwnerId,
          createdByUid: c.countedByUid,
        });
      }
    }

    return Array.from(addrMap.values()).map((addr) => {
      const addrCounts = counts.filter((c) => c.addressCode === addr.code);
      const skuSet = new Set(addrCounts.map((c) => c.productSku));
      const totalUnits = addrCounts.reduce((acc, c) => acc + c.quantity, 0);
      const sorted = [...addrCounts].sort((a, b) =>
        b.countedAtIso.localeCompare(a.countedAtIso)
      );
      return {
        addressCode: addr.code,
        zone: addr.zone,
        addressDescription: addr.description,
        distinctProducts: skuSet.size,
        totalUnits,
        entriesCount: addrCounts.length,
        lastCountedAtIso: sorted[0]?.countedAtIso || null,
      };
    });
  }, [addresses, counts]);

  const lotRows: LotReportRow[] = useMemo(() => {
    const lotGroupMap = new Map<
      string,
      {
        lotCode: string;
        productSku: string;
        productDescription: string;
        unit: ProductReportRow['unit'];
        totalQuantity: number;
        addresses: Set<string>;
      }
    >();

    for (const c of counts) {
      const key = `${c.productSku}__${c.lotCode}`;
      const existing = lotGroupMap.get(key);
      if (existing) {
        existing.totalQuantity += c.quantity;
        existing.addresses.add(c.addressCode);
      } else {
        lotGroupMap.set(key, {
          lotCode: c.lotCode,
          productSku: c.productSku,
          productDescription: c.productDescription,
          unit: c.unit,
          totalQuantity: c.quantity,
          addresses: new Set([c.addressCode]),
        });
      }
    }

    return Array.from(lotGroupMap.values()).map((g) => {
      const catalogLot = lots.find(
        (l) => l.lotCode === g.lotCode && l.productSku === g.productSku
      );
      return {
        lotCode: g.lotCode,
        productSku: g.productSku,
        productDescription: g.productDescription,
        expiryDate: catalogLot?.expiryDate || '',
        lotStatus: catalogLot?.status || 'active',
        totalQuantity: g.totalQuantity,
        unit: g.unit,
        addresses: Array.from(g.addresses),
      };
    });
  }, [lots, counts]);

  const kpis = useMemo(() => {
    const totalExpected = productRows.reduce((s, r) => s + r.expectedQty, 0);
    const totalCounted = productRows.reduce((s, r) => s + r.countedQty, 0);
    const conferidos = productRows.filter((r) => r.status === 'conferido').length;
    const divergencias = productRows.filter((r) => r.status === 'divergencia').length;
    const pendentes = productRows.filter((r) => r.status === 'pendente').length;
    const avgAccuracy =
      productRows.length > 0
        ? Math.round(
            (productRows.reduce((s, r) => s + r.accuracyPct, 0) / productRows.length) *
              10
          ) / 10
        : 100;

    return {
      totalExpected,
      totalCounted,
      conferidos,
      divergencias,
      pendentes,
      avgAccuracy,
    };
  }, [productRows]);

  const visibleProductRows = useMemo(
    () =>
      onlyDivergent
        ? productRows.filter((r) => r.status !== 'conferido')
        : productRows,
    [productRows, onlyDivergent]
  );

  const handleExportExcel = () => {
    exportFullReportToExcel({
      counts,
      productRows,
      addressRows,
      lotRows,
    });
  };

  return (
    <div className="space-y-6">
      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Itens Conferidos / Total Produtos
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.conferidos}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {productRows.length}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            {kpis.pendentes} pendentes de contagem
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Volume Contado vs Esperado
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.totalCounted}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {kpis.totalExpected}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            Soma consolidada de todas as posições
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Acuracidade Média do Estoque
          </div>
          <div className="font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {kpis.avgAccuracy}%
          </div>
          <div className="text-xs text-slate-500">
            Calculada automaticamente por produto
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">
            Divergências Detectadas
          </div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums ${
              kpis.divergencias > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {kpis.divergencias}
          </div>
          <div className="text-xs text-slate-500">
            {kpis.divergencias > 0
              ? 'Produtos com diferença entre físico e sistema'
              : 'Nenhuma divergência registrada'}
          </div>
        </div>
      </div>

      {/* Report Body */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setReportTab('product')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  reportTab === 'product'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Consolidado por Produto
              </button>
              <button
                type="button"
                onClick={() => setReportTab('address')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  reportTab === 'address'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por Endereço
              </button>
              <button
                type="button"
                onClick={() => setReportTab('lot')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  reportTab === 'lot'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por Lote e Validade
              </button>
            </div>

            {reportTab === 'product' && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyDivergent}
                  onChange={(e) => setOnlyDivergent(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Mostrar apenas divergências e pendentes
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              Exportar Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Imprimir / PDF
            </button>
          </div>
        </div>

        {/* Print Header */}
        <div className="hidden print-only p-6 border-b border-slate-300">
          <h1 className="text-xl font-bold text-slate-900">
            ContaEstoque Pro — Relatório Automático de Conferência
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Gerado em {formatDateTimeBr(new Date().toISOString())}
          </p>
        </div>

        {reportTab === 'product' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Endereço Padrão / Produto</th>
                  <th className="py-3 px-4 text-right">Esperado</th>
                  <th className="py-3 px-4 text-right">Contado</th>
                  <th className="py-3 px-4 text-right">Divergência</th>
                  <th className="py-3 px-4 text-right">Acuracidade</th>
                  <th className="py-3 px-4">Endereços / Lotes</th>
                  <th className="py-3 px-4">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {visibleProductRows.map((row) => (
                  <tr key={row.sku} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 max-w-sm">
                      <div className="font-medium text-slate-900 truncate">
                        {row.description}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {row.sku} · {row.category}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.expectedQty} {row.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {row.countedQty} {row.unit}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        row.variance === 0
                          ? 'text-emerald-700'
                          : row.variance > 0
                          ? 'text-blue-700'
                          : 'text-red-700'
                      }`}
                    >
                      {row.variance > 0 ? `+${row.variance}` : row.variance} {row.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.accuracyPct}%
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {row.addressCount} end. · {row.lotCount} lote(s)
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {row.status === 'conferido' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Conferido
                        </span>
                      ) : row.status === 'divergencia' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Divergência
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                          <Clock className="w-3.5 h-3.5" />
                          Pendente
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportTab === 'address' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Endereço</th>
                  <th className="py-3 px-4">Zona / Descrição</th>
                  <th className="py-3 px-4 text-right">Produtos Distintos</th>
                  <th className="py-3 px-4 text-right">Volume Total</th>
                  <th className="py-3 px-4 text-right">Lançamentos</th>
                  <th className="py-3 px-4">Última Conferência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {addressRows.map((row) => (
                  <tr key={row.addressCode} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {row.addressCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{row.zone}</div>
                      <div className="text-xs text-slate-500">
                        {row.addressDescription}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {row.distinctProducts}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-slate-900">
                      {row.totalUnits}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {row.entriesCount}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {row.lastCountedAtIso
                        ? formatDateTimeBr(row.lastCountedAtIso)
                        : 'Não contado'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reportTab === 'lot' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Lote</th>
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-4">Validade</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Endereços Encontrados</th>
                  <th className="py-3 px-4 text-right">Qtd Disponível</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {lotRows.map((row) => (
                  <tr
                    key={`${row.productSku}_${row.lotCode}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {row.lotCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {row.productDescription}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {row.productSku}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {row.expiryDate || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {row.lotStatus === 'active' ? (
                        <span className="text-emerald-700 font-medium">
                          Liberado
                        </span>
                      ) : row.lotStatus === 'quarantine' ? (
                        <span className="text-amber-700 font-medium">
                          Quarentena
                        </span>
                      ) : (
                        <span className="text-red-700 font-medium">Vencido</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {row.addresses.length > 0 ? row.addresses.join(', ') : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                      {row.totalQuantity} {row.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
