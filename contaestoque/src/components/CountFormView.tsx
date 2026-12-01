import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  UserCheck,
  X,
} from 'lucide-react';
import { CatalogCombobox, type ComboboxOption } from './CatalogCombobox';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  formatDateTimeBr,
  formatShortTimeBr,
  normalizeCode,
  normalizeText,
  parseWmsAddressMetadata,
  validateCountSubmission,
} from '../lib/starterCatalog';
import {
  VALIDATION_CONSTRAINTS,
  type CatalogAddress,
  type CatalogLot,
  type CatalogProduct,
  type InventoryCount,
  type ProductUnit,
} from '../types/inventory';

interface CountFormViewProps {
  addresses: CatalogAddress[];
  products: CatalogProduct[];
  lots: CatalogLot[];
  counts: InventoryCount[];
  operatorName: string;
  activeUid: string;
  onChangeOperatorName: (name: string) => void;
  editingCount: InventoryCount | null;
  onCancelEdit: () => void;
  onSelectEditCount: (count: InventoryCount) => void;
  onSaveCount: (input: {
    existingId?: string;
    address: CatalogAddress;
    product: CatalogProduct;
    lotCode: string;
    quantity: number;
    countedByName: string;
    notes: string;
    status?: 'active' | 'adjusted';
  }) => Promise<InventoryCount>;
  onRegisterOutOfCatalogItems?: (params: {
    address?: CatalogAddress;
    product?: CatalogProduct;
  }) => Promise<void>;
}

interface PendingOutOfCatalogConfirmation {
  address: CatalogAddress;
  product: CatalogProduct;
  lotCode: string;
  quantity: number;
  addressInCatalog: boolean;
  productInCatalog: boolean;
  messages: string[];
}

const FORM_DRAFT_KEY = 'contaestoque_form_draft_v1';

function readInitialDraft(): {
  addressInput: string;
  productInput: string;
  customUnit: ProductUnit;
  lotInput: string;
  quantity: string;
  notes: string;
} {
  try {
    const raw = localStorage.getItem(FORM_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        addressInput: typeof parsed.addressInput === 'string' ? parsed.addressInput : '',
        productInput: typeof parsed.productInput === 'string' ? parsed.productInput : '',
        customUnit: parsed.customUnit || 'UN',
        lotInput: typeof parsed.lotInput === 'string' ? parsed.lotInput : '',
        quantity: typeof parsed.quantity === 'string' && parsed.quantity ? parsed.quantity : '1',
        notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      };
    }
  } catch {
    // Ignore invalid draft
  }
  return {
    addressInput: '',
    productInput: '',
    customUnit: 'UN',
    lotInput: '',
    quantity: '1',
    notes: '',
  };
}

export const CountFormView: React.FC<CountFormViewProps> = ({
  addresses,
  products,
  lots,
  counts,
  operatorName,
  activeUid,
  onChangeOperatorName,
  editingCount,
  onCancelEdit,
  onSelectEditCount,
  onSaveCount,
  onRegisterOutOfCatalogItems,
}) => {
  const initialDraft = useMemo(() => readInitialDraft(), []);
  const [addressInput, setAddressInput] = useState(initialDraft.addressInput);
  const [selectedAddress, setSelectedAddress] = useState<CatalogAddress | null>(null);

  const [productInput, setProductInput] = useState(initialDraft.productInput);
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [customUnit, setCustomUnit] = useState<ProductUnit>(initialDraft.customUnit);

  const [lotInput, setLotInput] = useState(initialDraft.lotInput);

  const [quantity, setQuantity] = useState<string>(initialDraft.quantity);
  const [notes, setNotes] = useState(initialDraft.notes);
  const [nowClock, setNowClock] = useState(() => new Date().toISOString());

  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [dismissedMatchId, setDismissedMatchId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerBanner, setScannerBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const [outOfCatalogConfirm, setOutOfCatalogConfirm] =
    useState<PendingOutOfCatalogConfirmation | null>(null);

  // Live clock for timestamp display
  useEffect(() => {
    const timer = setInterval(() => setNowClock(new Date().toISOString()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-save form draft continuously so closing the browser never loses typed entries
  useEffect(() => {
    if (editingCount) return;
    try {
      localStorage.setItem(
        FORM_DRAFT_KEY,
        JSON.stringify({
          addressInput,
          productInput,
          customUnit,
          lotInput,
          quantity,
          notes,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [editingCount, addressInput, productInput, customUnit, lotInput, quantity, notes]);

  // Load editing count into form
  useEffect(() => {
    if (!editingCount) return;
    const addr =
      addresses.find((a) => a.code === editingCount.addressCode) || null;
    const prod =
      products.find((p) => p.sku === editingCount.productSku) || null;

    setSelectedAddress(addr);
    setAddressInput(
      addr ? `${addr.code} — ${addr.description}` : editingCount.addressCode
    );
    setSelectedProduct(prod);
    setProductInput(
      prod ? `${prod.sku} · ${prod.description}` : editingCount.productDescription
    );
    setCustomUnit(editingCount.unit);
    setLotInput(editingCount.lotCode);
    setQuantity(String(editingCount.quantity));
    setNotes(editingCount.notes || '');
    setSubmitErrors({});
    setDismissedMatchId(null);
  }, [editingCount, addresses, products]);

  const addressCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of counts) {
      map.set(c.addressCode, (map.get(c.addressCode) || 0) + 1);
    }
    return map;
  }, [counts]);

  const mergedCatalogAddresses = useMemo(() => {
    const byCode = new Map<string, CatalogAddress>();
    for (const a of addresses) {
      if (a.active) byCode.set(a.code, a);
    }
    for (const p of products) {
      if (!p.active || byCode.has(p.sku)) continue;
      const meta = parseWmsAddressMetadata(p.sku);
      byCode.set(p.sku, {
        id: `ADDR_PROD_${p.sku}`,
        code: p.sku,
        zone: meta.zone,
        description: `${meta.description} · ${p.description}`,
        active: true,
        workspaceOwnerId: p.workspaceOwnerId,
        createdByUid: p.createdByUid,
      });
    }
    return Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [addresses, products]);

  const addressOptions: ComboboxOption<CatalogAddress>[] = useMemo(
    () =>
      mergedCatalogAddresses.map((a) => {
        const existingEntries = addressCountMap.get(a.code) || 0;
        return {
          id: a.id,
          primaryLabel: a.code,
          secondaryLabel: `${a.zone} · ${a.description}${
            existingEntries > 0 ? ` · Já contado (${existingEntries} reg.)` : ''
          }`,
          searchTokens: `${a.code} ${a.zone} ${a.description}`,
          raw: a,
        };
      }),
    [mergedCatalogAddresses, addressCountMap]
  );

  const productOptions: ComboboxOption<CatalogProduct>[] = useMemo(
    () =>
      products
        .filter((p) => p.active)
        .map((p) => ({
          id: p.id,
          primaryLabel: `${p.sku} · ${p.description}`,
          secondaryLabel: `Unid: ${p.unit} · ${p.category}`,
          searchTokens: `${p.sku} ${p.barcode} ${p.description} ${p.category}`,
          raw: p,
        })),
    [products]
  );

  // Dynamically suggest lots previously filled by employees for this product (or any recent counts)
  const lotOptions: ComboboxOption<string>[] = useMemo(() => {
    const seen = new Set<string>();
    const list: ComboboxOption<string>[] = [];

    const relevantCounts = selectedProduct
      ? counts.filter((c) => c.productSku === selectedProduct.sku)
      : productInput.trim().length >= 2
      ? counts.filter(
          (c) =>
            normalizeText(c.productDescription) === normalizeText(productInput)
        )
      : counts;

    for (const c of relevantCounts) {
      if (seen.has(c.lotCode)) continue;
      seen.add(c.lotCode);
      list.push({
        id: `PREV_LOT_${c.lotCode}`,
        primaryLabel: c.lotCode,
        secondaryLabel: `Contado antes em ${c.addressCode} (${c.productDescription})`,
        searchTokens: `${c.lotCode} ${c.productSku} ${c.productDescription}`,
        raw: c.lotCode,
      });
    }
    return list;
  }, [counts, selectedProduct, productInput]);

  // Smart match against previously inserted counts (Duplicate/History Suggestion)
  const previousMatch = useMemo(() => {
    if (editingCount) return null;
    const rawProd = productInput.trim();
    if (!selectedProduct && rawProd.length < 2) return null;

    const cleanAddr = normalizeCode(
      selectedAddress ? selectedAddress.code : addressInput
    );
    const cleanLot = normalizeCode(lotInput);

    const matchesProd = (c: InventoryCount) =>
      selectedProduct
        ? c.productSku === selectedProduct.sku
        : normalizeText(c.productDescription) === normalizeText(rawProd) ||
          c.productSku === normalizeCode(rawProd);

    if (cleanAddr && cleanLot) {
      const exact = counts.find(
        (c) =>
          c.addressCode === cleanAddr &&
          matchesProd(c) &&
          c.lotCode === cleanLot
      );
      if (exact && exact.id !== dismissedMatchId)
        return { record: exact, strength: 'exact' as const };
    }

    if (cleanAddr) {
      const sameBin = counts.find(
        (c) => c.addressCode === cleanAddr && matchesProd(c)
      );
      if (sameBin && sameBin.id !== dismissedMatchId)
        return { record: sameBin, strength: 'bin' as const };
    }

    const sameProduct = counts.find((c) => matchesProd(c));
    if (sameProduct && sameProduct.id !== dismissedMatchId) {
      return { record: sameProduct, strength: 'product' as const };
    }

    return null;
  }, [
    editingCount,
    selectedAddress,
    addressInput,
    selectedProduct,
    productInput,
    lotInput,
    counts,
    dismissedMatchId,
  ]);

  const handleBarcodeResult = (scannedRaw: string) => {
    const clean = scannedRaw.trim();
    const upper = normalizeCode(clean);

    // 1. Check catalog product by barcode or SKU
    const prod = products.find(
      (p) => p.active && (p.barcode === clean || p.sku === upper)
    );
    if (prod) {
      setSelectedProduct(prod);
      setProductInput(`${prod.sku} · ${prod.description}`);
      setCustomUnit(prod.unit);
      setSubmitErrors((prev) => ({ ...prev, product: '' }));
      setDismissedMatchId(null);

      if (!addressInput.trim()) {
        const prodAddr =
          mergedCatalogAddresses.find((a) => a.code === prod.sku) || null;
        setSelectedAddress(prodAddr);
        setAddressInput(
          prodAddr ? `${prodAddr.code} — ${prodAddr.description}` : prod.sku
        );
        setSubmitErrors((prev) => ({ ...prev, address: '' }));
      }

      setScannerBanner({
        type: 'success',
        text: `Produto do catálogo identificado: ${prod.sku} — ${prod.description}`,
      });
      setScannerOpen(false);
      return;
    }

    // 2. Check catalog address
    const addr = addresses.find((a) => a.active && a.code === upper);
    if (addr) {
      setSelectedAddress(addr);
      setAddressInput(`${addr.code} — ${addr.description}`);
      setSubmitErrors((prev) => ({ ...prev, address: '' }));
      setScannerBanner({
        type: 'success',
        text: `Endereço do catálogo identificado: ${addr.code} (${addr.zone})`,
      });
      setScannerOpen(false);
      return;
    }

    // 3. Not in catalog: fill scanned code so operator can type description and confirm out-of-catalog entry
    setSelectedProduct(null);
    if (!productInput.trim()) {
      setProductInput(clean);
    }
    setScannerOpen(false);
    setScannerBanner({
      type: 'warning',
      text: `Código "${clean}" não consta no catálogo. Informe/ajuste a descrição do produto para confirmar o lançamento fora do catálogo.`,
    });
  };

  const resetForm = (keepAddressAndOperator = true) => {
    if (!keepAddressAndOperator) {
      setAddressInput('');
      setSelectedAddress(null);
    }
    setProductInput('');
    setSelectedProduct(null);
    setCustomUnit('UN');
    setLotInput('');
    setQuantity('1');
    setNotes('');
    setSubmitErrors({});
    setDismissedMatchId(null);
    setOutOfCatalogConfirm(null);
    onCancelEdit();
  };

  const parsedQty = Number(quantity.replace(',', '.'));

  const executeSave = async (
    address: CatalogAddress,
    product: CatalogProduct,
    lotCode: string,
    qty: number,
    alsoSaveToCatalog: boolean,
    addressInCatalog: boolean,
    productInCatalog: boolean
  ) => {
    setIsSaving(true);
    try {
      if (alsoSaveToCatalog && onRegisterOutOfCatalogItems) {
        await onRegisterOutOfCatalogItems({
          address: !addressInCatalog ? address : undefined,
          product: !productInCatalog ? product : undefined,
        });
      }
      await onSaveCount({
        existingId: editingCount?.id,
        address,
        product,
        lotCode,
        quantity: qty,
        countedByName: operatorName,
        notes,
        status: editingCount ? 'adjusted' : 'active',
      });
      resetForm(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = validateCountSubmission({
      addressInput,
      selectedAddress,
      productInput,
      selectedProduct,
      customUnit,
      customBarcode: '',
      lotInput,
      quantity: parsedQty,
      countedByName: operatorName,
      notes,
      addresses,
      products,
      uid: activeUid,
    });

    if (
      !validation.valid ||
      !validation.resolvedAddress ||
      !validation.resolvedProduct
    ) {
      setSubmitErrors(validation.errors as Record<string, string>);
      return;
    }

    // If either Address or Product is NOT in the catalog, show confirmation alert!
    if (!validation.addressInCatalog || !validation.productInCatalog) {
      setOutOfCatalogConfirm({
        address: validation.resolvedAddress,
        product: validation.resolvedProduct,
        lotCode: validation.resolvedLotCode,
        quantity: parsedQty,
        addressInCatalog: validation.addressInCatalog,
        productInCatalog: validation.productInCatalog,
        messages: validation.outOfCatalogMessages,
      });
      return;
    }

    await executeSave(
      validation.resolvedAddress,
      validation.resolvedProduct,
      validation.resolvedLotCode,
      parsedQty,
      false,
      true,
      true
    );
  };

  const handleConfirmAndSumPrevious = async () => {
    if (!previousMatch) return;
    const prev = previousMatch.record;

    const addr: CatalogAddress =
      addresses.find((a) => a.code === prev.addressCode) || {
        id: `ADDR_${prev.addressCode}`,
        code: prev.addressCode,
        zone: 'Fora do Catálogo',
        description: `Endereço ${prev.addressCode}`,
        active: true,
        workspaceOwnerId: activeUid,
        createdByUid: activeUid,
      };
    const prod: CatalogProduct =
      products.find((p) => p.sku === prev.productSku) || {
        id: `PROD_${prev.productSku}`,
        sku: prev.productSku,
        barcode: prev.barcode,
        description: prev.productDescription,
        category: 'Fora do Catálogo',
        unit: prev.unit,
        expectedQty: 0,
        active: true,
        workspaceOwnerId: activeUid,
        createdByUid: activeUid,
      };

    const addQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
    const combinedQty = prev.quantity + addQty;

    if (!operatorName.trim() || operatorName.trim().length < 2) {
      setSubmitErrors({ countedByName: 'Informe o nome do responsável pela contagem.' });
      return;
    }

    setIsSaving(true);
    try {
      await onSaveCount({
        existingId: prev.id,
        address: addr,
        product: prod,
        lotCode: prev.lotCode,
        quantity: combinedQty,
        countedByName: operatorName,
        notes: notes.trim() || prev.notes,
        status: 'adjusted',
      });
      resetForm(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickApplyPreviousSuggestion = () => {
    if (!previousMatch) return;
    const prev = previousMatch.record;
    const addr = addresses.find((a) => a.code === prev.addressCode) || null;
    if (!addressInput.trim()) {
      setSelectedAddress(addr);
      setAddressInput(
        addr ? `${addr.code} — ${addr.description}` : prev.addressCode
      );
    }
    if (!lotInput.trim()) {
      setLotInput(prev.lotCode);
    }
  };

  const recentAddresses = useMemo(() => {
    const seen = new Set<string>();
    const list: { code: string; catalogRef: CatalogAddress | null }[] = [];
    for (const c of counts) {
      if (seen.has(c.addressCode)) continue;
      seen.add(c.addressCode);
      list.push({
        code: c.addressCode,
        catalogRef: addresses.find((a) => a.code === c.addressCode && a.active) || null,
      });
      if (list.length >= 4) break;
    }
    if (list.length === 0) {
      return addresses.slice(0, 4).map((a) => ({ code: a.code, catalogRef: a }));
    }
    return list;
  }, [counts, addresses]);

  const isTypingCustomProduct =
    !selectedProduct && productInput.trim().length >= 2;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Counting Form */}
      <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 font-display">
              {editingCount ? 'Editar Contagem Existente' : 'Registrar Contagem de Estoque'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Selecione do catálogo ou digite novos itens (com confirmação). Lotes são preenchidos na hora pelo conferente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors shrink-0"
          >
            <QrCode className="w-4 h-4" />
            Ler Código de Barras
          </button>
        </div>

        {scannerBanner && (
          <div
            className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs ${
              scannerBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : scannerBanner.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span className="font-medium leading-relaxed">{scannerBanner.text}</span>
            <button
              type="button"
              onClick={() => setScannerBanner(null)}
              className="p-1 rounded hover:bg-black/5 shrink-0"
              aria-label="Dispensar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Operator + Live Timestamp Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="operator-name"
              className="block text-sm font-medium text-slate-800"
            >
              Pessoa que contou
            </label>
            <div className="relative">
              <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="operator-name"
                type="text"
                value={operatorName}
                onChange={(e) => {
                  onChangeOperatorName(e.target.value);
                  setSubmitErrors((p) => ({ ...p, countedByName: '' }));
                }}
                placeholder="Nome completo do conferente"
                className={`w-full min-h-[46px] rounded-xl border bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                  submitErrors.countedByName
                    ? 'border-red-400 focus:ring-red-100'
                    : 'border-slate-300 focus:border-blue-600 focus:ring-blue-100'
                }`}
              />
            </div>
            {submitErrors.countedByName && (
              <p className="text-xs text-red-700 font-medium">
                {submitErrors.countedByName}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-800">
              Data e horário do registro
            </span>
            <div className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-sm text-slate-700 font-mono tabular-nums">
              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>{formatDateTimeBr(nowClock)}</span>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Address Field */}
          <div className="space-y-2">
            <CatalogCombobox
              id="address-combobox"
              label="Endereço no armazém"
              placeholder="Digite ou selecione o endereço (ex: 2L1Q090201A)"
              value={addressInput}
              options={addressOptions}
              selectedOption={
                selectedAddress
                  ? addressOptions.find((o) => o.id === selectedAddress.id) || null
                  : null
              }
              allowCustomValue
              customNoticeText="Endereço fora do catálogo · será pedida confirmação ao salvar"
              error={submitErrors.address}
              onInputChange={(val) => {
                setAddressInput(val);
                const exact = mergedCatalogAddresses.find(
                  (a) =>
                    a.active &&
                    (a.code === normalizeCode(val) ||
                      `${a.code} — ${a.description}` === val)
                );
                setSelectedAddress(exact || null);
                setSubmitErrors((p) => ({ ...p, address: '' }));
              }}
              onSelect={(opt) => {
                setSelectedAddress(opt.raw);
                setAddressInput(`${opt.raw.code} — ${opt.raw.description}`);
                setSubmitErrors((p) => ({ ...p, address: '' }));
                setDismissedMatchId(null);
              }}
              onClear={() => {
                setAddressInput('');
                setSelectedAddress(null);
              }}
              onOpenScanner={() => setScannerOpen(true)}
              scannerTitle="Ler etiqueta de endereço"
            />

            {recentAddresses.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 mr-1">Recentes:</span>
                {recentAddresses.map((item) => {
                  const active =
                    normalizeCode(addressInput) === item.code ||
                    selectedAddress?.code === item.code;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setSelectedAddress(item.catalogRef);
                        setAddressInput(
                          item.catalogRef
                            ? `${item.catalogRef.code} — ${item.catalogRef.description}`
                            : item.code
                        );
                        setSubmitErrors((p) => ({ ...p, address: '' }));
                      }}
                      className={`px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-mono font-medium border transition-colors ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {item.code}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Product Field */}
          <div className="space-y-3">
            <CatalogCombobox
              id="product-combobox"
              label="Descrição do produto contado (Endereço ou Descrição)"
              placeholder="Selecione do catálogo ou digite a descrição do produto"
              value={productInput}
              options={productOptions}
              selectedOption={
                selectedProduct
                  ? productOptions.find((o) => o.id === selectedProduct.id) || null
                  : null
              }
              allowCustomValue
              customNoticeText="Produto fora do catálogo · será pedida confirmação ao salvar"
              error={submitErrors.product}
              helperText={
                selectedProduct
                  ? `End. Catálogo: ${selectedProduct.sku} · Unid: ${selectedProduct.unit} · ${selectedProduct.category}`
                  : 'Você pode escolher no catálogo ou digitar um produto novo.'
              }
              onInputChange={(val) => {
                setProductInput(val);
                const clean = val.trim();
                const upper = normalizeCode(clean);
                const exact = products.find(
                  (p) =>
                    p.active &&
                    (p.sku === upper ||
                      p.barcode === clean ||
                      normalizeText(`${p.sku} · ${p.description}`) ===
                        normalizeText(clean))
                );
                setSelectedProduct(exact || null);
                setSubmitErrors((p) => ({ ...p, product: '' }));
              }}
              onSelect={(opt) => {
                setSelectedProduct(opt.raw);
                setProductInput(`${opt.raw.sku} · ${opt.raw.description}`);
                setCustomUnit(opt.raw.unit);
                setSubmitErrors((p) => ({ ...p, product: '' }));
                setDismissedMatchId(null);

                if (!addressInput.trim()) {
                  const prodAddr =
                    mergedCatalogAddresses.find((a) => a.code === opt.raw.sku) || null;
                  setSelectedAddress(prodAddr);
                  setAddressInput(
                    prodAddr
                      ? `${prodAddr.code} — ${prodAddr.description}`
                      : opt.raw.sku
                  );
                  setSubmitErrors((p) => ({ ...p, address: '' }));
                }
              }}
              onClear={() => {
                setProductInput('');
                setSelectedProduct(null);
              }}
              onOpenScanner={() => setScannerOpen(true)}
              scannerTitle="Ler código pela câmera"
            />

            {isTypingCustomProduct && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1 max-w-xs">
                  <label
                    htmlFor="custom-unit"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Unidade de medida
                  </label>
                  <select
                    id="custom-unit"
                    value={customUnit}
                    onChange={(e) => setCustomUnit(e.target.value as ProductUnit)}
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                  >
                    {VALIDATION_CONSTRAINTS.units.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Smart Suggestion / Duplicate Confirmation Panel */}
          {previousMatch && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h4 className="text-sm font-semibold text-amber-950">
                      {previousMatch.strength === 'exact'
                        ? 'Item já contado neste endereço e lote'
                        : previousMatch.strength === 'bin'
                        ? 'Produto já registrado neste endereço'
                        : 'Sugestão de contagem anterior para este produto'}
                    </h4>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      <strong>Descrição sugerida:</strong> {previousMatch.record.productDescription}
                    </p>
                    <p className="text-xs text-amber-800 font-mono tabular-nums">
                      Endereço: {previousMatch.record.addressCode} · Lote: {previousMatch.record.lotCode} · Qtd anterior: {previousMatch.record.quantity} {previousMatch.record.unit}
                    </p>
                    <p className="text-xs text-amber-800">
                      Contado por {previousMatch.record.countedByName} em{' '}
                      <span className="font-mono tabular-nums">
                        {formatDateTimeBr(previousMatch.record.countedAtIso)}
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedMatchId(previousMatch.record.id)}
                  className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100"
                  aria-label="Ignorar sugestão"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {previousMatch.strength === 'exact' ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleConfirmAndSumPrevious}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Confirmar e somar (+{Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0}{' '}
                    {previousMatch.record.unit})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleQuickApplyPreviousSuggestion}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-amber-700 text-white text-xs font-medium hover:bg-amber-800 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Confirmar endereço e lote sugeridos
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onSelectEditCount(previousMatch.record)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg border border-amber-300 bg-white text-amber-900 text-xs font-medium hover:bg-amber-100/60 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar registro anterior
                </button>

                <button
                  type="button"
                  onClick={() => setDismissedMatchId(previousMatch.record.id)}
                  className="inline-flex items-center px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  Inserir nova linha
                </button>
              </div>
            </div>
          )}

          {/* Lot (Free-entry per count) + Quantity Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <CatalogCombobox
              id="lot-combobox"
              label="Lote (preenchido pelo conferente)"
              placeholder="Digite o lote da embalagem (ex: L2604A)"
              value={lotInput}
              options={lotOptions}
              selectedOption={null}
              allowCustomValue
              customNoticeText="Lote registrado para este produto nesta contagem"
              error={submitErrors.lot}
              helperText="Os lotes são preenchidos na hora da contagem (com sugestão de lotes já usados neste produto)."
              onInputChange={(val) => {
                setLotInput(val);
                setSubmitErrors((p) => ({ ...p, lot: '' }));
              }}
              onSelect={(opt) => {
                setLotInput(opt.raw);
                setSubmitErrors((p) => ({ ...p, lot: '' }));
                setDismissedMatchId(null);
              }}
              onClear={() => setLotInput('')}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="quantity-input"
                  className="block text-sm font-medium text-slate-800"
                >
                  Quantidade ({selectedProduct ? selectedProduct.unit : customUnit})
                </label>
              </div>

              <div className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) =>
                      String(Math.max(1, (Number(q.replace(',', '.')) || 0) - 1))
                    )
                  }
                  aria-label="Diminuir 1"
                  className="min-w-[46px] min-h-[46px] rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="quantity-input"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0.01"
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value);
                    setSubmitErrors((p) => ({ ...p, quantity: '' }));
                  }}
                  className={`flex-1 min-w-0 min-h-[46px] rounded-xl border bg-white px-3 text-center font-mono text-base font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 ${
                    submitErrors.quantity
                      ? 'border-red-400 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-600 focus:ring-blue-100'
                  }`}
                />
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) =>
                      String((Number(q.replace(',', '.')) || 0) + 1)
                    )
                  }
                  aria-label="Aumentar 1"
                  className="min-w-[46px] min-h-[46px] rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) =>
                      String((Number(q.replace(',', '.')) || 0) + 10)
                    )
                  }
                  className="px-3 min-h-[46px] rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                >
                  +10
                </button>
              </div>
              {submitErrors.quantity && (
                <p className="text-xs text-red-700 font-medium">
                  {submitErrors.quantity}
                </p>
              )}
            </div>
          </div>

          {/* Optional Notes */}
          <div className="space-y-1.5">
            <label
              htmlFor="count-notes"
              className="block text-sm font-medium text-slate-800"
            >
              Observação de conferência (opcional)
            </label>
            <input
              id="count-notes"
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Caixa lacrada, pallet superior, avaria leve na embalagem..."
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
            {editingCount && (
              <button
                type="button"
                onClick={() => resetForm(false)}
                className="px-4 py-2.5 min-h-[46px] rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar edição
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[48px] rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              {isSaving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {editingCount ? 'Salvar Alterações' : 'Registrar Contagem'}
            </button>
          </div>
        </form>
      </section>

      {/* Right Column: Live Recent Counts Feed */}
      <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900 font-display">
              Últimos Lançamentos
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Toque em qualquer item para revisar ou editar rapidamente
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            {counts.length} {counts.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {counts.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">
              Nenhuma contagem registrada ainda
            </p>
            <p className="text-xs text-slate-500 max-w-xs mx-auto">
              Selecione ou digite um endereço, produto e lote para lançar a primeira contagem.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {counts.slice(0, 7).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectEditCount(item)}
                className={`w-full text-left py-3.5 px-2 -mx-2 rounded-xl hover:bg-slate-50 transition-colors flex items-start justify-between gap-3 ${
                  editingCount?.id === item.id ? 'bg-blue-50/70' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {item.productDescription}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {item.addressCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{item.lotCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.countedByName}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span className="font-mono tabular-nums">
                      {formatShortTimeBr(item.countedAtIso)}
                    </span>
                    <span aria-hidden="true">·</span>
                    {item.syncStatus === 'synced' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3 h-3" />
                        Sincronizado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <Clock className="w-3 h-3" />
                        Pendente Offline
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                    {item.quantity}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {item.unit}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </aside>

      {/* Out-of-Catalog Confirmation Alert Modal */}
      {outOfCatalogConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-900 font-display">
                  Confirmar item fora do catálogo
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Os seguintes dados informados não foram encontrados no catálogo pré-definido:
                </p>
              </div>
            </div>

            <ul className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5 text-xs text-amber-950">
              {outOfCatalogConfirm.messages.map((msg, idx) => (
                <li key={idx} className="font-medium">
                  • {msg}
                </li>
              ))}
            </ul>

            <div className="text-xs text-slate-600 font-mono bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
              <div>Endereço: {outOfCatalogConfirm.address.code}</div>
              <div>Produto: {outOfCatalogConfirm.product.description}</div>
              <div>
                Lote: {outOfCatalogConfirm.lotCode} · Qtd:{' '}
                {outOfCatalogConfirm.quantity} {outOfCatalogConfirm.product.unit}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={isSaving}
                onClick={() =>
                  executeSave(
                    outOfCatalogConfirm.address,
                    outOfCatalogConfirm.product,
                    outOfCatalogConfirm.lotCode,
                    outOfCatalogConfirm.quantity,
                    false,
                    outOfCatalogConfirm.addressInCatalog,
                    outOfCatalogConfirm.productInCatalog
                  )
                }
                className="w-full min-h-[44px] rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors"
              >
                Confirmar e Inserir Fora do Catálogo
              </button>

              {onRegisterOutOfCatalogItems && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    executeSave(
                      outOfCatalogConfirm.address,
                      outOfCatalogConfirm.product,
                      outOfCatalogConfirm.lotCode,
                      outOfCatalogConfirm.quantity,
                      true,
                      outOfCatalogConfirm.addressInCatalog,
                      outOfCatalogConfirm.productInCatalog
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl border border-blue-300 bg-blue-50 text-blue-800 text-xs font-semibold hover:bg-blue-100 transition-colors"
                >
                  Confirmar e Salvar Também no Catálogo
                </button>
              )}

              <button
                type="button"
                disabled={isSaving}
                onClick={() => setOutOfCatalogConfirm(null)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors"
              >
                Cancelar e Revisar
              </button>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        products={products}
        addresses={addresses}
        lots={lots}
        onScan={handleBarcodeResult}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
};
