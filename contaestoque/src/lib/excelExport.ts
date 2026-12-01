import * as XLSX from 'xlsx';
import { formatDateTimeBr } from './starterCatalog';
import type {
  AddressReportRow,
  InventoryCount,
  LotReportRow,
  ProductReportRow,
} from '../types/inventory';

function autoFitColumns(rows: Record<string, unknown>[]): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    let maxLen = key.length;
    for (const row of rows) {
      const val = row[key];
      const len = val === null || val === undefined ? 0 : String(val).length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 52) };
  });
}

function mapCountsToRows(counts: InventoryCount[]) {
  return counts.map((c) => ({
    'Endereço Contado': c.addressCode,
    'Endereço do Produto': c.productSku,
    'Descrição do Produto': c.productDescription,
    'Lote': c.lotCode,
    'Quantidade': c.quantity,
    'Unidade': c.unit,
    'Pessoa que Contou': c.countedByName,
    'Data e Horário': formatDateTimeBr(c.countedAtIso),
    'Status Sincronização':
      c.syncStatus === 'synced' ? 'Sincronizado' : 'Pendente Offline',
    'Observações': c.notes || '',
  }));
}

export function exportCountsToExcel(counts: InventoryCount[], customFilename?: string) {
  const wb = XLSX.utils.book_new();
  const countRows = mapCountsToRows(counts);
  const ws = XLSX.utils.json_to_sheet(
    countRows.length > 0
      ? countRows
      : [
          {
            'Endereço Contado': '',
            'Endereço do Produto': '',
            'Descrição do Produto': 'Nenhuma contagem registrada',
            'Lote': '',
            'Quantidade': 0,
            'Unidade': '',
            'Pessoa que Contou': '',
            'Data e Horário': '',
            'Status Sincronização': '',
            'Observações': '',
          },
        ]
  );
  ws['!cols'] = autoFitColumns(countRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Contagens Detalhadas');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, customFilename || `contagem-estoque-${dateTag}.xlsx`);
}

export function exportFullReportToExcel(params: {
  counts: InventoryCount[];
  productRows: ProductReportRow[];
  addressRows: AddressReportRow[];
  lotRows: LotReportRow[];
}) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Consolidado por Produto
  const prodSheetData = params.productRows.map((r) => ({
    'Endereço Padrão': r.sku,
    'Descrição do Produto': r.description,
    'Categoria': r.category,
    'Unidade': r.unit,
    'Saldo Esperado': r.expectedQty,
    'Qtd Contada': r.countedQty,
    'Divergência': r.variance,
    'Acuracidade (%)': r.accuracyPct,
    'Qtd Endereços': r.addressCount,
    'Qtd Lotes': r.lotCount,
    'Situação':
      r.status === 'conferido'
        ? 'Conferido'
        : r.status === 'divergencia'
        ? 'Divergência'
        : 'Pendente',
    'Último Conferente': r.lastCountedBy || '',
    'Data/Hora Última Contagem': r.lastCountedAtIso
      ? formatDateTimeBr(r.lastCountedAtIso)
      : '',
  }));
  const wsProd = XLSX.utils.json_to_sheet(prodSheetData);
  wsProd['!cols'] = autoFitColumns(prodSheetData);
  XLSX.utils.book_append_sheet(wb, wsProd, 'Consolidado por Produto');

  // Sheet 2: Contagens Detalhadas
  const countSheetData = mapCountsToRows(params.counts);
  const wsCounts = XLSX.utils.json_to_sheet(countSheetData);
  wsCounts['!cols'] = autoFitColumns(countSheetData);
  XLSX.utils.book_append_sheet(wb, wsCounts, 'Contagens Detalhadas');

  // Sheet 3: Por Endereço
  const addrSheetData = params.addressRows.map((r) => ({
    'Endereço': r.addressCode,
    'Setor / Rua': r.zone,
    'Posição': r.addressDescription,
    'Produtos Distintos': r.distinctProducts,
    'Volume Total': r.totalUnits,
    'Lançamentos': r.entriesCount,
    'Última Conferência': r.lastCountedAtIso
      ? formatDateTimeBr(r.lastCountedAtIso)
      : 'Não contado',
  }));
  const wsAddr = XLSX.utils.json_to_sheet(addrSheetData);
  wsAddr['!cols'] = autoFitColumns(addrSheetData);
  XLSX.utils.book_append_sheet(wb, wsAddr, 'Por Endereço');

  // Sheet 4: Por Lote
  const lotSheetData = params.lotRows.map((r) => ({
    'Lote': r.lotCode,
    'Endereço Padrão': r.productSku,
    'Produto': r.productDescription,
    'Validade': r.expiryDate || '',
    'Status Lote':
      r.lotStatus === 'active'
        ? 'Liberado'
        : r.lotStatus === 'quarantine'
        ? 'Quarentena'
        : 'Vencido',
    'Qtd Disponível': r.totalQuantity,
    'Unidade': r.unit,
    'Endereços': r.addresses.join(', '),
  }));
  const wsLot = XLSX.utils.json_to_sheet(lotSheetData);
  wsLot['!cols'] = autoFitColumns(lotSheetData);
  XLSX.utils.book_append_sheet(wb, wsLot, 'Por Lote');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `relatorio-estoque-${dateTag}.xlsx`);
}
