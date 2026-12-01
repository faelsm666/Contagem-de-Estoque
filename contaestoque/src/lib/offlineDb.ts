import type {
  CatalogAddress,
  CatalogLot,
  CatalogProduct,
  InventoryCount,
  PendingSyncMutation,
} from '../types/inventory';

const DB_NAME = 'contaestoque_offline_v1';
const DB_VERSION = 1;

const STORES = {
  ADDRESSES: 'catalog_addresses',
  PRODUCTS: 'catalog_products',
  LOTS: 'catalog_lots',
  COUNTS: 'counts',
  QUEUE: 'pending_queue',
} as const;

const LS_KEYS = {
  ADDRESSES: 'contaestoque_ls_addresses_v1',
  PRODUCTS: 'contaestoque_ls_products_v1',
  LOTS: 'contaestoque_ls_lots_v1',
  COUNTS: 'contaestoque_ls_counts_v1',
  QUEUE: 'contaestoque_ls_queue_v1',
} as const;

function readLs<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLs<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore quota exceeded on large catalogs; IndexedDB remains primary store
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.ADDRESSES)) {
        db.createObjectStore(STORES.ADDRESSES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.PRODUCTS)) {
        db.createObjectStore(STORES.PRODUCTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.LOTS)) {
        db.createObjectStore(STORES.LOTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.COUNTS)) {
        db.createObjectStore(STORES.COUNTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.QUEUE)) {
        db.createObjectStore(STORES.QUEUE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllFromStore<T extends { id: string }>(
  storeName: string,
  lsKey: string
): Promise<T[]> {
  try {
    const db = await openOfflineDb();
    const idbItems = await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
    if (idbItems.length > 0) {
      writeLs(lsKey, idbItems);
      return idbItems;
    }
    const lsItems = readLs<T>(lsKey);
    if (lsItems.length > 0) {
      await putManyInStore(storeName, lsKey, lsItems, false);
      return lsItems;
    }
    return [];
  } catch {
    return readLs<T>(lsKey);
  }
}

async function putManyInStore<T extends { id: string }>(
  storeName: string,
  lsKey: string,
  items: T[],
  syncLs = true
): Promise<void> {
  if (items.length === 0) return;
  if (syncLs) {
    const existing = readLs<T>(lsKey);
    const map = new Map(existing.map((i) => [i.id, i]));
    for (const item of items) map.set(item.id, item);
    writeLs(lsKey, Array.from(map.values()));
  }
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage mirror already persisted synchronously
  }
}

async function replaceStore<T>(
  storeName: string,
  lsKey: string,
  items: T[]
): Promise<void> {
  writeLs(lsKey, items);
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage mirror already persisted synchronously
  }
}

async function deleteFromStore<T extends { id: string }>(
  storeName: string,
  lsKey: string,
  key: string
): Promise<void> {
  const existing = readLs<T>(lsKey);
  if (existing.length > 0) {
    writeLs(
      lsKey,
      existing.filter((item) => item.id !== key)
    );
  }
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage mirror already updated synchronously
  }
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const alreadyPersisted = await navigator.storage.persisted?.();
      if (!alreadyPersisted) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore if browser does not allow storage persistence prompt
  }
}

export const offlineDb = {
  requestPersistentStorage,

  getAddresses: () =>
    getAllFromStore<CatalogAddress>(STORES.ADDRESSES, LS_KEYS.ADDRESSES),
  saveAddresses: (items: CatalogAddress[]) =>
    replaceStore(STORES.ADDRESSES, LS_KEYS.ADDRESSES, items),
  upsertAddress: (item: CatalogAddress) =>
    putManyInStore(STORES.ADDRESSES, LS_KEYS.ADDRESSES, [item]),

  getProducts: () =>
    getAllFromStore<CatalogProduct>(STORES.PRODUCTS, LS_KEYS.PRODUCTS),
  saveProducts: (items: CatalogProduct[]) =>
    replaceStore(STORES.PRODUCTS, LS_KEYS.PRODUCTS, items),
  upsertProduct: (item: CatalogProduct) =>
    putManyInStore(STORES.PRODUCTS, LS_KEYS.PRODUCTS, [item]),

  getLots: () => getAllFromStore<CatalogLot>(STORES.LOTS, LS_KEYS.LOTS),
  saveLots: (items: CatalogLot[]) =>
    replaceStore(STORES.LOTS, LS_KEYS.LOTS, items),
  upsertLot: (item: CatalogLot) =>
    putManyInStore(STORES.LOTS, LS_KEYS.LOTS, [item]),

  getCounts: () =>
    getAllFromStore<InventoryCount>(STORES.COUNTS, LS_KEYS.COUNTS),
  saveCounts: (items: InventoryCount[]) =>
    replaceStore(STORES.COUNTS, LS_KEYS.COUNTS, items),
  upsertCount: (item: InventoryCount) =>
    putManyInStore(STORES.COUNTS, LS_KEYS.COUNTS, [item]),
  deleteCount: (id: string) =>
    deleteFromStore<InventoryCount>(STORES.COUNTS, LS_KEYS.COUNTS, id),

  getQueue: async (): Promise<PendingSyncMutation[]> => {
    const items = await getAllFromStore<PendingSyncMutation>(
      STORES.QUEUE,
      LS_KEYS.QUEUE
    );
    return items.sort((a, b) => a.queuedAtIso.localeCompare(b.queuedAtIso));
  },
  enqueue: (mutation: PendingSyncMutation) =>
    putManyInStore(STORES.QUEUE, LS_KEYS.QUEUE, [mutation]),
  removeFromQueue: (id: string) =>
    deleteFromStore<PendingSyncMutation>(STORES.QUEUE, LS_KEYS.QUEUE, id),
  clearQueue: () => replaceStore(STORES.QUEUE, LS_KEYS.QUEUE, []),
};
