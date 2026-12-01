import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  normalizeCode,
  parseWmsAddressMetadata,
} from '../lib/starterCatalog';
import {
  VALIDATION_CONSTRAINTS,
  type CatalogAddress,
  type CatalogProduct,
  type ProductUnit,
} from '../types/inventory';

interface CatalogViewProps {
  addresses: CatalogAddress[];
  products: CatalogProduct[];
  onAddAddress: (input: { code: string; zone: string; description: string }) => Promise<void>;
  onBulkImportAddresses: (
    items: { code: string; zone?: string; description?: string }[]
  ) => Promise<number>;
  onAddProduct: (input: {
    sku: string;
    barcode: string;
    description: string;
    category: string;
    unit: ProductUnit;
    expectedQty: number;
  }) => Promise<void>;
  onBulkImportProducts: (
    items: {
      sku: string;
      barcode: string;
      description: string;
      category: string;
      unit: ProductUnit;
      expectedQty: number;
    }[]
  ) => Promise<number>;
  onDeleteAddress: (id: string) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onClearCatalogs: (target: 'addresses' | 'products' | 'all') => Promise<void>;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  addresses,
  products,
  onAddAddress,
  onBulkImportAddresses,
  onAddProduct,
  onBulkImportProducts,
  onDeleteAddress,
  onDeleteProduct,
  onClearCatalogs,
}) => {
  const [subTab, setSubTab] = useState<'products' | 'addresses'>('products');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmClearMode, setConfirmClearMode] = useState<'tab' | 'all' | null>(null);

  // Address form
  const [addrCode, setAddrCode] = useState('');
  const [addrZone, setAddrZone] = useState('');
  const [addrDesc, setAddrDesc] = useState('');
  const [bulkAddressText, setBulkAddressText] = useState('');
  const [isBulkImportingAddr, setIsBulkImportingAddr] = useState(false);

  // Product form
  const [prodSku, setProdSku] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodCategory, setProdCategory] = useState('');
  const [prodUnit, setProdUnit] = useState<ProductUnit>('UN');
  const [prodExpected, setProdExpected] = useState('0');
  const [bulkProductText, setBulkProductText] = useState('');
  const [isBulkImportingProd, setIsBulkImportingProd] = useState(false);

  const parsedBulkAddresses = useMemo(() => {
    const rawLines = bulkAddressText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const seen = new Set<string>();
    const valid: { code: string; zone?: string; description?: string }[] = [];
    let duplicates = 0;
    let invalid = 0;

    for (const line of rawLines) {
      const parts = line.split(/[;\t,]/).map((p) => p.trim());
      const code = normalizeCode(parts[0] || '');
      if (!code || code.length < 2 || !VALIDATION_CONSTRAINTS.codePattern.test(code)) {
        invalid++;
        continue;
      }
      if (seen.has(code)) {
        duplicates++;
        continue;
      }
      seen.add(code);
      valid.push({
        code,
        zone: parts[1] || undefined,
        description: parts[2] || undefined,
      });
    }

    return { valid, duplicates, invalid, totalLines: rawLines.length };
  }, [bulkAddressText]);

  const parsedBulkProducts = useMemo(() => {
    const rawLines = bulkProductText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const seen = new Set<string>();
    const valid: {
      sku: string;
      barcode: string;
      description: string;
      category: string;
      unit: ProductUnit;
      expectedQty: number;
    }[] = [];
    let duplicates = 0;
    let invalid = 0;

    for (const line of rawLines) {
      const parts = line.split(/[;\t]/).map((p) => p.trim());
      // Support formats:
      // 1) SKU ; Descricao ; CodigoBarras ; Unidade ; Saldo ; Categoria
      // 2) SKU ; Descricao
      // 3) Descricao only (auto SKU)
      const firstRaw = parts[0] || '';
      if (!firstRaw) continue;

      let sku = '';
      let description = '';
      let barcode = 'SEM-EAN';
      let unit: ProductUnit = 'UN';
      let expectedQty = 0;
      let category = 'Geral';

      if (parts.length === 1) {
        description = firstRaw.toUpperCase();
        sku = normalizeCode(firstRaw).slice(0, 20) || `ITEM-${valid.length + 1}`;
      } else {
        sku = normalizeCode(parts[0]);
        description = (parts[1] || '').toUpperCase();
        const col2Upper = (parts[2] || '').toUpperCase() as ProductUnit;
        const col3Upper = (parts[3] || '').toUpperCase() as ProductUnit;
        if (parts.length >= 4 && VALIDATION_CONSTRAINTS.units.includes(col3Upper) && !VALIDATION_CONSTRAINTS.units.includes(col2Upper)) {
          barcode = parts[2] || 'SEM-EAN';
          unit = col3Upper;
          expectedQty = Number(String(parts[4] || '0').replace(',', '.')) || 0;
          category = parts[5] || 'Geral';
        } else {
          unit = VALIDATION_CONSTRAINTS.units.includes(col2Upper) ? col2Upper : 'UN';
          expectedQty = Number(String(parts[3] || '0').replace(',', '.')) || 0;
          category = parts[4] || 'Geral';
        }
      }

      if (!sku || sku.length < 2 || description.length < 2) {
        invalid++;
        continue;
      }
      if (seen.has(sku)) {
        duplicates++;
        continue;
      }
      seen.add(sku);
      valid.push({
        sku,
        barcode,
        description,
        category,
        unit,
        expectedQty,
      });
    }

    return { valid, duplicates, invalid, totalLines: rawLines.length };
  }, [bulkProductText]);

  const handleBulkImportAddrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (parsedBulkAddresses.valid.length === 0) {
      setFormError('Cole ao menos um código de endereço válido para importar.');
      return;
    }
    setIsBulkImportingAddr(true);
    try {
      await onBulkImportAddresses(parsedBulkAddresses.valid);
      setBulkAddressText('');
    } finally {
      setIsBulkImportingAddr(false);
    }
  };

  const handleBulkImportProdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (parsedBulkProducts.valid.length === 0) {
      setFormError('Cole ao menos um produto válido para importar.');
      return;
    }
    setIsBulkImportingProd(true);
    try {
      await onBulkImportProducts(parsedBulkProducts.valid);
      setBulkProductText('');
    } finally {
      setIsBulkImportingProd(false);
    }
  };

  const handleAddressFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkAddressText(await file.text());
    e.target.value = '';
  };

  const handleProductFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkProductText(await file.text());
    e.target.value = '';
  };

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const code = normalizeCode(addrCode);
    if (!VALIDATION_CONSTRAINTS.codePattern.test(code) || code.length < 2) {
      setFormError(
        'Código do endereço deve conter apenas letras maiúsculas e números (ex: 2L1Q090201A).'
      );
      return;
    }
    const inferred = parseWmsAddressMetadata(code);
    await onAddAddress({
      code,
      zone: addrZone.trim() || inferred.zone,
      description: addrDesc.trim() || inferred.description,
    });
    setAddrCode('');
    setAddrZone('');
    setAddrDesc('');
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const sku = normalizeCode(prodSku);
    if (!VALIDATION_CONSTRAINTS.codePattern.test(sku) || sku.length < 2) {
      setFormError(
        'Endereço do produto inválido. Use letras maiúsculas e números (ex: 2L1Q090201A).'
      );
      return;
    }
    if (prodDesc.trim().length < 2) {
      setFormError('Informe a descrição oficial do produto.');
      return;
    }
    await onAddProduct({
      sku,
      barcode: 'SEM-EAN',
      description: prodDesc,
      category: prodCategory.trim() || 'Geral',
      unit: prodUnit,
      expectedQty: Number(prodExpected) || 0,
    });
    setProdSku('');
    setProdDesc('');
    setProdCategory('');
    setProdExpected('0');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-slate-900">
            <ShieldCheck className="w-5 h-5 text-blue-700" />
            <h2 className="text-lg font-semibold font-display">
              Cadastro de Catálogos (Produtos e Endereços)
            </h2>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Os catálogos começam zerados para você inserir seus próprios produtos e endereços (um a um ou colando direto do Excel). Os <strong>lotes</strong> não são pré-cadastrados aqui: eles são informados livremente pelos funcionários durante a contagem de cada produto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setSubTab('products');
                setFormError(null);
                setConfirmClearMode(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'products'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Produtos ({products.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('addresses');
                setFormError(null);
                setConfirmClearMode(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'addresses'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Endereços ({addresses.length})
            </button>
          </div>

          {(products.length > 0 || addresses.length > 0) && (
            confirmClearMode ? (
              <div className="inline-flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearCatalogs(
                      confirmClearMode === 'all'
                        ? 'all'
                        : subTab === 'products'
                        ? 'products'
                        : 'addresses'
                    );
                    setConfirmClearMode(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 whitespace-nowrap"
                >
                  {confirmClearMode === 'all'
                    ? 'Confirmar Apagar Tudo'
                    : `Confirmar Zerar ${subTab === 'products' ? 'Produtos' : 'Endereços'}`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearMode(null)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <div className="inline-flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearMode('tab')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:text-red-700 hover:border-red-300 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Zerar aba
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearMode('all')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Apagar tudo
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {formError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {formError}
        </div>
      )}

      {subTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleCreateProduct}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
            >
              <h3 className="text-sm font-semibold text-slate-900 font-display">
                Cadastrar Produto Individual
              </h3>
              <input
                type="text"
                placeholder="Endereço do produto (ex: 2L1Q090201A)"
                value={prodSku}
                onChange={(e) => setProdSku(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono uppercase"
              />
              <input
                type="text"
                placeholder="Descrição padronizada do produto"
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Categoria"
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
                />
                <select
                  value={prodUnit}
                  onChange={(e) => setProdUnit(e.target.value as ProductUnit)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-2.5 text-xs bg-white"
                >
                  {VALIDATION_CONSTRAINTS.units.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  placeholder="Saldo Sist."
                  value={prodExpected}
                  onChange={(e) => setProdExpected(e.target.value)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Adicionar Produto
              </button>
            </form>

            <form
              onSubmit={handleBulkImportProdSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-blue-700" />
                  <h3 className="text-sm font-semibold text-slate-900 font-display">
                    Importar Produtos em Lote
                  </h3>
                </div>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-blue-700" />
                  Arquivo CSV/TXT
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleProductFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Cole do Excel no formato{' '}
                <span className="font-mono text-slate-700">
                  Endereço;Descrição;Unidade;Saldo
                </span>{' '}
                (ou apenas <span className="font-mono text-slate-700">Endereço;Descrição</span>).
              </p>
              <textarea
                rows={5}
                value={bulkProductText}
                onChange={(e) => setBulkProductText(e.target.value)}
                placeholder={'2L1Q090201A;PARAFUSO INOX M8;CX;45\n2L1Q090201B;ROLAMENTO 6204-2RS;UN;120'}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              {parsedBulkProducts.totalLines > 0 && (
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2">
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    {parsedBulkProducts.valid.length} válidos
                  </span>
                  {parsedBulkProducts.duplicates > 0 && (
                    <span className="text-amber-700 tabular-nums">
                      · {parsedBulkProducts.duplicates} duplicados
                    </span>
                  )}
                  {parsedBulkProducts.invalid > 0 && (
                    <span className="text-red-700 tabular-nums">
                      · {parsedBulkProducts.invalid} inválidos
                    </span>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={isBulkImportingProd || parsedBulkProducts.valid.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <Plus className="w-4 h-4 text-blue-700" />
                Importar Produtos {parsedBulkProducts.valid.length > 0 ? `(${parsedBulkProducts.valid.length})` : ''}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            {products.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800">
                  Catálogo de produtos zerado (0 itens)
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cadastre seus produtos ao lado ou importe sua lista do Excel. Enquanto o catálogo estiver vazio, os operadores ainda podem contar itens fora do catálogo mediante confirmação.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Endereço</th>
                    <th className="py-3 px-4">Descrição Oficial</th>
                    <th className="py-3 px-4">Unid.</th>
                    <th className="py-3 px-4 text-right">Saldo Sist.</th>
                    <th className="py-3 px-3 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {p.sku}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{p.description}</div>
                        <div className="text-slate-500">{p.category}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{p.unit}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {p.expectedQty}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteProduct(p.id)}
                          aria-label={`Remover ${p.sku}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {subTab === 'addresses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleBulkImportAddrSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-blue-700" />
                  <h3 className="text-sm font-semibold text-slate-900 font-display">
                    Importar Endereços em Lote (Excel / CSV)
                  </h3>
                </div>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-blue-700" />
                  Arquivo CSV/TXT
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleAddressFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                Cole diretamente uma coluna da planilha (um código por linha, ex:{' '}
                <span className="font-mono text-slate-700">2L1Q090201A</span>). Códigos repetidos são removidos automaticamente.
              </p>

              <textarea
                rows={6}
                value={bulkAddressText}
                onChange={(e) => setBulkAddressText(e.target.value)}
                placeholder={'2L1Q090201A\n2L1Q090201B\n2L1Q090202A\n2QIA080201A\n2QIA080201B'}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />

              {parsedBulkAddresses.totalLines > 0 && (
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    {parsedBulkAddresses.valid.length} válidos
                  </span>
                  {parsedBulkAddresses.duplicates > 0 && (
                    <span className="text-amber-700 tabular-nums">
                      · {parsedBulkAddresses.duplicates} duplicados ignorados
                    </span>
                  )}
                  {parsedBulkAddresses.invalid > 0 && (
                    <span className="text-red-700 tabular-nums">
                      · {parsedBulkAddresses.invalid} inválidos
                    </span>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isBulkImportingAddr || parsedBulkAddresses.valid.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Importar Endereços {parsedBulkAddresses.valid.length > 0 ? `(${parsedBulkAddresses.valid.length})` : ''}
              </button>
            </form>

            <form
              onSubmit={handleCreateAddress}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
            >
              <h3 className="text-sm font-semibold text-slate-900 font-display">
                Cadastrar Endereço Individual
              </h3>
              <input
                type="text"
                placeholder="Código (ex: 2L1Q090201A ou 2QIA080201A)"
                value={addrCode}
                onChange={(e) => setAddrCode(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono uppercase"
              />
              <input
                type="text"
                placeholder="Setor / Rua (opcional — auto-detectado)"
                value={addrZone}
                onChange={(e) => setAddrZone(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
              />
              <input
                type="text"
                placeholder="Descrição da posição (opcional — auto-detectada)"
                value={addrDesc}
                onChange={(e) => setAddrDesc(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs"
              />
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors"
              >
                <Plus className="w-4 h-4 text-blue-700" />
                Adicionar Endereço
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-x-auto">
            {addresses.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-800">
                  Catálogo de endereços zerado (0 itens)
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cole os códigos da sua planilha ao lado para carregar os endereços oficiais, ou insira endereços avulsos durante a contagem com alerta de confirmação.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Código</th>
                    <th className="py-3 px-4">Setor / Rua</th>
                    <th className="py-3 px-4">Posição</th>
                    <th className="py-3 px-3 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {addresses.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {a.code}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{a.zone}</td>
                      <td className="py-3 px-4 text-slate-600">{a.description}</td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteAddress(a.id)}
                          aria-label={`Remover ${a.code}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
