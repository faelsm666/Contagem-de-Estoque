export type ProductUnit = 'UN' | 'CX' | 'KG' | 'PC' | 'LT' | 'MT';
export type LotStatus = 'active' | 'quarantine' | 'expired';
export type CountStatus = 'active' | 'adjusted';
export type SyncStatus = 'synced' | 'pending' | 'error';

export const VALIDATION_CONSTRAINTS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  codePattern: /^[A-Z0-9\-_]+$/,
  barcodePattern: /^[A-Za-z0-9\-_]+$/,
  maxCodeLength: 40,
  maxBarcodeLength: 64,
  maxDescriptionLength: 200,
  maxZoneLength: 60,
  maxCategoryLength: 60,
  maxOperatorNameLength: 100,
  maxNotesLength: 300,
  units: ['UN', 'CX', 'KG', 'PC', 'LT', 'MT'] as ProductUnit[],
} as const;

export interface CatalogAddress {
  id: string;
  code: string;
  zone: string;
  description: string;
  active: boolean;
  workspaceOwnerId: string;
  createdByUid: string;
}

export interface CatalogProduct {
  id: string;
  sku: string;
  barcode: string;
  description: string;
  category: string;
  unit: ProductUnit;
  expectedQty: number;
  active: boolean;
  workspaceOwnerId: string;
  createdByUid: string;
}

export interface CatalogLot {
  id: string;
  lotCode: string;
  productSku: string;
  expiryDate: string;
  status: LotStatus;
  workspaceOwnerId: string;
  createdByUid: string;
}

export interface InventoryCount {
  id: string;
  localId: string;
  addressCode: string;
  productSku: string;
  productDescription: string;
  barcode: string;
  lotCode: string;
  quantity: number;
  unit: ProductUnit;
  countedByName: string;
  countedByUid: string;
  countedAtIso: string;
  notes: string;
  status: CountStatus;
  workspaceOwnerId: string;
  syncStatus: SyncStatus;
  syncError?: string;
}

export interface PendingSyncMutation {
  id: string;
  operation: 'upsert_count' | 'delete_count' | 'upsert_address' | 'upsert_product' | 'upsert_lot';
  workspaceId: string;
  docId: string;
  payload: Record<string, unknown>;
  queuedAtIso: string;
  attempts: number;
  lastError?: string;
}

export interface ProductReportRow {
  sku: string;
  barcode: string;
  description: string;
  category: string;
  unit: ProductUnit;
  expectedQty: number;
  countedQty: number;
  variance: number;
  accuracyPct: number;
  addressCount: number;
  lotCount: number;
  entriesCount: number;
  lastCountedAtIso: string | null;
  lastCountedBy: string | null;
  status: 'conferido' | 'divergencia' | 'pendente';
}

export interface AddressReportRow {
  addressCode: string;
  zone: string;
  addressDescription: string;
  distinctProducts: number;
  totalUnits: number;
  entriesCount: number;
  lastCountedAtIso: string | null;
}

export interface LotReportRow {
  lotCode: string;
  productSku: string;
  productDescription: string;
  expiryDate: string;
  lotStatus: LotStatus;
  totalQuantity: number;
  unit: ProductUnit;
  addresses: string[];
}
