import type {
  CatalogAddress,
  CatalogLot,
  CatalogProduct,
  ProductUnit,
} from '../types/inventory';
import { VALIDATION_CONSTRAINTS } from '../types/inventory';

export function normalizeCode(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9\-_]/g, '');
}

export function deriveSkuFromDescription(description: string): string {
  const cleaned = normalizeCode(description).slice(0, 20).replace(/-+$/, '');
  if (cleaned.length >= 2) {
    return `EXT-${cleaned}`.slice(0, VALIDATION_CONSTRAINTS.maxCodeLength);
  }
  return `EXT-${Date.now().toString(36).toUpperCase()}`;
}

export function parseWmsAddressMetadata(code: string): {
  zone: string;
  description: string;
} {
  const clean = normalizeCode(code);
  const wmsMatch = clean.match(/^([A-Z0-9]{4})(\d{2})(\d{2})(\d{2})([A-Z])$/);
  if (wmsMatch) {
    const [, sector, aisle, rack, level, side] = wmsMatch;
    return {
      zone: `Setor ${sector} · Rua ${aisle}`,
      description: `Prédio ${rack} · Posição ${level}${side}`,
    };
  }
  return {
    zone: 'Armazém Geral',
    description: `Endereço ${clean}`,
  };
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatDateTimeBr(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

export function formatShortTimeBr(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export interface CountValidationResult {
  valid: boolean;
  errors: {
    address?: string;
    product?: string;
    lot?: string;
    quantity?: string;
    countedByName?: string;
    notes?: string;
  };
  resolvedAddress: CatalogAddress | null;
  resolvedProduct: CatalogProduct | null;
  resolvedLotCode: string;
  addressInCatalog: boolean;
  productInCatalog: boolean;
  outOfCatalogMessages: string[];
}

export function validateCountSubmission(params: {
  addressInput: string;
  selectedAddress: CatalogAddress | null;
  productInput: string;
  selectedProduct: CatalogProduct | null;
  customUnit: ProductUnit;
  customBarcode: string;
  lotInput: string;
  quantity: number;
  countedByName: string;
  notes: string;
  addresses: CatalogAddress[];
  products: CatalogProduct[];
  uid: string;
}): CountValidationResult {
  const errors: CountValidationResult['errors'] = {};
  const outOfCatalogMessages: string[] = [];

  // 1. Address resolution (catalog addresses or product's catalog address, or out-of-catalog)
  const cleanAddr = normalizeCode(
    params.selectedAddress ? params.selectedAddress.code : params.addressInput
  );
  const matchedAddress =
    params.selectedAddress ||
    params.addresses.find((a) => a.active && a.code === cleanAddr) ||
    null;
  const matchedProductAddress = !matchedAddress
    ? params.products.find((p) => p.active && p.sku === cleanAddr) || null
    : null;

  let resolvedAddress: CatalogAddress | null = matchedAddress;
  const addressInCatalog = Boolean(matchedAddress || matchedProductAddress);

  if (!cleanAddr || cleanAddr.length < 2) {
    errors.address = 'Informe o código do endereço (mínimo 2 caracteres).';
  } else if (!matchedAddress) {
    const meta = parseWmsAddressMetadata(cleanAddr);
    resolvedAddress = {
      id: `ADDR_${cleanAddr.replace(/[^A-Z0-9_]/g, '_')}`,
      code: cleanAddr.slice(0, VALIDATION_CONSTRAINTS.maxCodeLength),
      zone: meta.zone,
      description: meta.description,
      active: true,
      workspaceOwnerId: params.uid,
      createdByUid: params.uid,
    };
    if (!matchedProductAddress) {
      outOfCatalogMessages.push(
        `Endereço "${cleanAddr}" não está cadastrado no catálogo de endereços.`
      );
    }
  }

  // 2. Product resolution (catalog or out-of-catalog)
  const rawProd = params.productInput.trim();
  const cleanProdCode = normalizeCode(rawProd);
  const matchedProduct =
    params.selectedProduct ||
    params.products.find(
      (p) =>
        p.active &&
        (p.sku === cleanProdCode ||
          p.barcode === rawProd ||
          normalizeText(p.description) === normalizeText(rawProd) ||
          normalizeText(`${p.sku} · ${p.description}`) === normalizeText(rawProd))
    ) ||
    null;

  let resolvedProduct: CatalogProduct | null = matchedProduct;
  const productInCatalog = Boolean(matchedProduct);

  if (!rawProd || rawProd.length < 2) {
    errors.product = 'Informe a descrição ou código do produto contado.';
  } else if (!matchedProduct) {
    const cleanBarcode =
      params.customBarcode.trim().replace(/[^A-Za-z0-9\-_]/g, '') || 'SEM-EAN';
    const safeBarcode = cleanBarcode.length >= 3 ? cleanBarcode.slice(0, 64) : 'SEM-EAN';
    const derivedSku = deriveSkuFromDescription(rawProd);

    resolvedProduct = {
      id: `PROD_${derivedSku.replace(/[^A-Z0-9_]/g, '_')}`,
      sku: derivedSku,
      barcode: safeBarcode,
      description: rawProd.toUpperCase().slice(0, VALIDATION_CONSTRAINTS.maxDescriptionLength),
      category: 'Fora do Catálogo',
      unit: params.customUnit || 'UN',
      expectedQty: 0,
      active: true,
      workspaceOwnerId: params.uid,
      createdByUid: params.uid,
    };
    outOfCatalogMessages.push(
      `Produto "${rawProd.toUpperCase()}" não está cadastrado no catálogo de produtos.`
    );
  }

  // 3. Lot resolution (always entered freely by employees during count)
  const cleanLot = normalizeCode(params.lotInput);
  if (!cleanLot || cleanLot.length < 2) {
    errors.lot = 'Informe o lote do produto contado (mínimo 2 caracteres).';
  } else if (cleanLot.length > VALIDATION_CONSTRAINTS.maxCodeLength) {
    errors.lot = `O lote deve ter no máximo ${VALIDATION_CONSTRAINTS.maxCodeLength} caracteres.`;
  }

  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    errors.quantity = 'A quantidade deve ser maior que zero.';
  }

  const opName = params.countedByName.trim();
  if (opName.length < 2 || opName.length > VALIDATION_CONSTRAINTS.maxOperatorNameLength) {
    errors.countedByName =
      'Informe o nome do responsável pela contagem (2 a 100 caracteres).';
  }

  if (params.notes.trim().length > VALIDATION_CONSTRAINTS.maxNotesLength) {
    errors.notes = `Observação deve ter no máximo ${VALIDATION_CONSTRAINTS.maxNotesLength} caracteres.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    resolvedAddress,
    resolvedProduct,
    resolvedLotCode: cleanLot,
    addressInCatalog,
    productInCatalog,
    outOfCatalogMessages,
  };
}

export const SAMPLE_WMS_ADDRESS_CODES = [
  '2L1Q090201A',
  '2L1Q090201B',
  '2L1Q090202A',
  '2L1Q090202B',
  '2L1Q090203A',
  '2L1Q090203B',
  '2L1Q090204A',
  '2L1Q090204B',
  '2L1Q090205A',
  '2L1Q090205B',
  '2L1Q090206A',
  '2L1Q090206B',
  '2L1Q090207A',
  '2L1Q090207B',
  '2L1Q090401A',
  '2L1Q090401B',
  '2L1Q090403A',
  '2L1Q090403B',
  '2L1Q090601A',
  '2L1Q090601B',
  '2QIA080201A',
  '2QIA080201B',
  '2QIA080202A',
  '2QIA080202B',
  '2QIA080401A',
  '2QIA080402A',
  '2QIA080601A',
  '2QIA080801A',
  '2QIA081001A',
  '2QIA081201A',
] as const;

export function buildStarterCatalog(_uid: string): {
  addresses: CatalogAddress[];
  products: CatalogProduct[];
  lots: CatalogLot[];
} {
  // Catalogs start empty by default as requested.
  return { addresses: [], products: [], lots: [] };
}
