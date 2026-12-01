import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { offlineDb } from '../lib/offlineDb';
import {
  normalizeCode,
  parseWmsAddressMetadata,
} from '../lib/starterCatalog';
import { useOnlineStatus } from './useOnlineStatus';
import type {
  CatalogAddress,
  CatalogLot,
  CatalogProduct,
  InventoryCount,
  PendingSyncMutation,
  ProductUnit,
  LotStatus,
} from '../types/inventory';

const LOCAL_GUEST_UID = 'local-offline-operator';

export interface SyncToast {
  id: number;
  type: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

export function useInventoryStore() {
  const browserOnline = useOnlineStatus();
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const isEffectivelyOnline = browserOnline && !simulatedOffline;

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [localModeActive, setLocalModeActiveState] = useState<boolean>(() => {
    return localStorage.getItem('contaestoque_local_mode_active') === '1';
  });
  const setLocalModeActive = useCallback((active: boolean) => {
    setLocalModeActiveState(active);
    if (active) {
      localStorage.setItem('contaestoque_local_mode_active', '1');
    } else {
      localStorage.removeItem('contaestoque_local_mode_active');
    }
  }, []);
  const [operatorName, setOperatorName] = useState<string>(() => {
    return localStorage.getItem('contaestoque_operator_name') || '';
  });

  const [addresses, setAddresses] = useState<CatalogAddress[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [lots, setLots] = useState<CatalogLot[]>([]);
  const [counts, setCounts] = useState<InventoryCount[]>([]);
  const [pendingQueue, setPendingQueue] = useState<PendingSyncMutation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [cloudResetUid, setCloudResetUid] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<SyncToast | null>(null);

  const syncingRef = useRef(false);
  const wasOnlineRef = useRef(isEffectivelyOnline);

  const activeUid = user?.uid || LOCAL_GUEST_UID;
  const activeWorkspaceId = `ws_${activeUid}`;

  const showToast = useCallback(
    (type: SyncToast['type'], message: string) => {
      setToast({ id: Date.now(), type, message });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const updateOperatorName = useCallback((name: string) => {
    setOperatorName(name);
    localStorage.setItem('contaestoque_operator_name', name);
  }, []);

  // Load cached IndexedDB state immediately (works 100% offline on startup, starting empty)
  const loadFromIndexedDb = useCallback(async () => {
    const localResetKey = 'contaestoque_clean_catalog_v2_local';
    if (!localStorage.getItem(localResetKey)) {
      await Promise.all([
        offlineDb.saveAddresses([]),
        offlineDb.saveProducts([]),
        offlineDb.saveLots([]),
      ]);
      const oldQueue = await offlineDb.getQueue();
      const filteredQueue = oldQueue.filter(
        (m) =>
          m.operation !== 'upsert_address' &&
          m.operation !== 'upsert_product' &&
          m.operation !== 'upsert_lot'
      );
      if (filteredQueue.length !== oldQueue.length) {
        await offlineDb.clearQueue();
        for (const m of filteredQueue) {
          await offlineDb.enqueue(m);
        }
      }
      localStorage.setItem(localResetKey, '1');
    } else {
      // Lots catalog is always empty (lots are entered per count by employees)
      await offlineDb.saveLots([]);
    }

    const [cachedAddrs, cachedProds, cachedCounts, queue] =
      await Promise.all([
        offlineDb.getAddresses(),
        offlineDb.getProducts(),
        offlineDb.getCounts(),
        offlineDb.getQueue(),
      ]);

    setAddresses(cachedAddrs.sort((a, b) => a.code.localeCompare(b.code)));
    setProducts(cachedProds.sort((a, b) => a.sku.localeCompare(b.sku)));
    setLots([]);

    const sortedCounts = [...cachedCounts].sort((a, b) =>
      b.countedAtIso.localeCompare(a.countedAtIso)
    );
    setCounts(sortedCounts);
    setPendingQueue(queue);
  }, []);

  // Startup connection check, persistent storage request & auth listener
  useEffect(() => {
    offlineDb.requestPersistentStorage();
    testConnection();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setLocalModeActive(false);
        setOperatorName((prev) => {
          if (prev.trim()) return prev;
          const fallback = firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Operador';
          localStorage.setItem('contaestoque_operator_name', fallback);
          return fallback;
        });
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [setLocalModeActive]);

  // Load IndexedDB cache right away
  useEffect(() => {
    if (!authReady) return;
    loadFromIndexedDb().finally(() => setIsBootstrapping(false));
  }, [authReady, loadFromIndexedDb]);

  // Bootstrap Firestore user + workspace container & purge any legacy seeded catalogs
  useEffect(() => {
    if (!authReady || !user || !isEffectivelyOnline) return;

    let cancelled = false;

    const ensureWorkspaceAndClean = async () => {
      const wsId = `ws_${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      const wsRef = doc(db, 'workspaces', wsId);

      try {
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            displayName: user.displayName || 'Operador',
            email: user.email || `${user.uid}@contaestoque.local`,
            activeWorkspaceId: wsId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const wsSnap = await getDoc(wsRef);
        if (!wsSnap.exists()) {
          await setDoc(wsRef, {
            name: 'Armazém Principal',
            ownerId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const cloudResetKey = `contaestoque_clean_catalog_v2_${user.uid}`;
        if (!localStorage.getItem(cloudResetKey)) {
          const ownerFilter = where('workspaceOwnerId', '==', user.uid);
          const colNames = ['addresses', 'products', 'lots'] as const;

          for (const colName of colNames) {
            const snap = await getDocs(
              query(collection(db, `workspaces/${wsId}/${colName}`), ownerFilter)
            );
            if (!snap.empty) {
              const docs = snap.docs;
              for (let i = 0; i < docs.length; i += 350) {
                const batch = writeBatch(db);
                for (const d of docs.slice(i, i + 350)) {
                  batch.delete(d.ref);
                }
                await batch.commit();
              }
            }
          }

          await Promise.all([
            offlineDb.saveAddresses([]),
            offlineDb.saveProducts([]),
            offlineDb.saveLots([]),
          ]);
          if (!cancelled) {
            setAddresses([]);
            setProducts([]);
            setLots([]);
          }
          localStorage.setItem(cloudResetKey, '1');
        }
      } catch (err) {
        console.warn('Workspace bootstrap deferred (offline or permission):', err);
      } finally {
        if (!cancelled) {
          setCloudResetUid(user.uid);
        }
      }
    };

    ensureWorkspaceAndClean();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEffectivelyOnline]);

  // Real-time Firestore listeners (when online + authenticated + reset checked)
  useEffect(() => {
    if (!authReady || !user || !isEffectivelyOnline || cloudResetUid !== user.uid) return;

    const wsId = `ws_${user.uid}`;
    const ownerFilter = where('workspaceOwnerId', '==', user.uid);

    const addrPath = `workspaces/${wsId}/addresses`;
    const unsubAddrs = onSnapshot(
      query(collection(db, addrPath), ownerFilter),
      (snap) => {
        const list: CatalogAddress[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            code: data.code,
            zone: data.zone,
            description: data.description,
            active: Boolean(data.active),
            workspaceOwnerId: data.workspaceOwnerId,
            createdByUid: data.createdByUid,
          };
        });
        const sorted = list.sort((a, b) => a.code.localeCompare(b.code));
        setAddresses(sorted);
        offlineDb.saveAddresses(sorted);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, addrPath)
    );

    const prodPath = `workspaces/${wsId}/products`;
    const unsubProds = onSnapshot(
      query(collection(db, prodPath), ownerFilter),
      (snap) => {
        const list: CatalogProduct[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            sku: data.sku,
            barcode: data.barcode,
            description: data.description,
            category: data.category,
            unit: data.unit,
            expectedQty: Number(data.expectedQty || 0),
            active: Boolean(data.active),
            workspaceOwnerId: data.workspaceOwnerId,
            createdByUid: data.createdByUid,
          };
        });
        const sorted = list.sort((a, b) => a.sku.localeCompare(b.sku));
        setProducts(sorted);
        offlineDb.saveProducts(sorted);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, prodPath)
    );

    // Lots are entered freely per count, no pre-registered lot catalog listener needed
    setLots([]);
    offlineDb.saveLots([]);

    const countPath = `workspaces/${wsId}/counts`;
    const unsubCounts = onSnapshot(
      query(collection(db, countPath), ownerFilter),
      async (snap) => {
        const remoteCounts: InventoryCount[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            localId: data.localId,
            addressCode: data.addressCode,
            productSku: data.productSku,
            productDescription: data.productDescription,
            barcode: data.barcode,
            lotCode: data.lotCode,
            quantity: Number(data.quantity),
            unit: data.unit,
            countedByName: data.countedByName,
            countedByUid: data.countedByUid,
            countedAtIso: data.countedAtIso,
            notes: data.notes || '',
            status: data.status || 'active',
            workspaceOwnerId: data.workspaceOwnerId,
            syncStatus: 'synced',
          };
        });

        // Preserve any local pending counts not yet pushed
        const localAll = await offlineDb.getCounts();
        const remoteMap = new Map(remoteCounts.map((c) => [c.id, c]));
        for (const localItem of localAll) {
          if (localItem.syncStatus === 'pending' && !remoteMap.has(localItem.id)) {
            remoteMap.set(localItem.id, localItem);
          } else if (localItem.syncStatus === 'pending' && remoteMap.has(localItem.id)) {
            // Keep pending version until queue finishes flushing
            remoteMap.set(localItem.id, localItem);
          }
        }

        const merged = Array.from(remoteMap.values()).sort((a, b) =>
          b.countedAtIso.localeCompare(a.countedAtIso)
        );
        setCounts(merged);
        await offlineDb.saveCounts(merged);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, countPath)
    );

    return () => {
      unsubAddrs();
      unsubProds();
      unsubCounts();
    };
  }, [authReady, user, isEffectivelyOnline, cloudResetUid]);

  // Auto-sync queue processor
  const syncPendingQueue = useCallback(async () => {
    if (syncingRef.current || !user || !isEffectivelyOnline) return;
    const queue = await offlineDb.getQueue();
    if (queue.length === 0) return;

    syncingRef.current = true;
    setIsSyncing(true);
    const wsId = `ws_${user.uid}`;
    let syncedCount = 0;

    try {
      for (const item of queue) {
        if (item.operation === 'upsert_count') {
          const ref = doc(db, `workspaces/${wsId}/counts`, item.docId);
          const existingSnap = await getDoc(ref);
          const payload: Record<string, unknown> = {
            ...item.payload,
            countedByUid: user.uid,
            workspaceOwnerId: user.uid,
          };

          if (existingSnap.exists()) {
            await updateDoc(ref, {
              addressCode: payload.addressCode,
              lotCode: payload.lotCode,
              quantity: payload.quantity,
              countedByName: payload.countedByName,
              countedAtIso: payload.countedAtIso,
              notes: payload.notes,
              status: payload.status,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          // Mark local record synced
          const allCounts = await offlineDb.getCounts();
          const match = allCounts.find((c) => c.id === item.docId);
          if (match) {
            const updated: InventoryCount = {
              ...match,
              countedByUid: user.uid,
              workspaceOwnerId: user.uid,
              syncStatus: 'synced',
              syncError: undefined,
            };
            await offlineDb.upsertCount(updated);
          }
          await offlineDb.removeFromQueue(item.id);
          syncedCount++;
        } else if (item.operation === 'delete_count') {
          const ref = doc(db, `workspaces/${wsId}/counts`, item.docId);
          await deleteDoc(ref);
          await offlineDb.removeFromQueue(item.id);
          syncedCount++;
        } else if (item.operation === 'upsert_address') {
          const ref = doc(db, `workspaces/${wsId}/addresses`, item.docId);
          await setDoc(ref, {
            ...item.payload,
            workspaceOwnerId: user.uid,
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await offlineDb.removeFromQueue(item.id);
          syncedCount++;
        } else if (item.operation === 'upsert_product') {
          const ref = doc(db, `workspaces/${wsId}/products`, item.docId);
          await setDoc(ref, {
            ...item.payload,
            workspaceOwnerId: user.uid,
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await offlineDb.removeFromQueue(item.id);
          syncedCount++;
        } else if (item.operation === 'upsert_lot') {
          const ref = doc(db, `workspaces/${wsId}/lots`, item.docId);
          await setDoc(ref, {
            ...item.payload,
            workspaceOwnerId: user.uid,
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await offlineDb.removeFromQueue(item.id);
          syncedCount++;
        }
      }

      const remaining = await offlineDb.getQueue();
      setPendingQueue(remaining);
      const updatedCounts = await offlineDb.getCounts();
      setCounts(
        updatedCounts.sort((a, b) => b.countedAtIso.localeCompare(a.countedAtIso))
      );

      if (syncedCount > 0) {
        setLastSyncedAt(new Date().toISOString());
        showToast(
          'success',
          `${syncedCount} ${syncedCount === 1 ? 'registro sincronizado' : 'registros sincronizados'} automaticamente com a nuvem.`
        );
      }
    } catch (error) {
      console.error('Erro ao sincronizar fila offline:', error);
      showToast(
        'warning',
        'Parte dos dados permanece na fila offline e será reenviada automaticamente.'
      );
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [user, isEffectivelyOnline, showToast]);

  // Trigger auto-sync whenever connection transitions from offline -> online
  useEffect(() => {
    if (isEffectivelyOnline && !wasOnlineRef.current) {
      showToast('info', 'Conexão restabelecida. Verificando pendências...');
      syncPendingQueue();
    } else if (isEffectivelyOnline && user && pendingQueue.length > 0) {
      syncPendingQueue();
    }
    wasOnlineRef.current = isEffectivelyOnline;
  }, [isEffectivelyOnline, user, pendingQueue.length, syncPendingQueue, showToast]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      setLocalModeActive(false);
      showToast('success', 'Sessão autenticada. Sincronizando dados...');
    } catch (err) {
      console.error('Google Sign-In error:', err);
      showToast('error', 'Não foi possível concluir o login com Google.');
    }
  }, [showToast]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setLocalModeActive(false);
    showToast('info', 'Sessão encerrada.');
  }, [setLocalModeActive, showToast]);

  const saveCount = useCallback(
    async (input: {
      existingId?: string;
      address: CatalogAddress;
      product: CatalogProduct;
      lotCode: string;
      quantity: number;
      countedByName: string;
      notes: string;
      status?: 'active' | 'adjusted';
    }) => {
      const nowIso = new Date().toISOString();
      const id =
        input.existingId ||
        `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const record: InventoryCount = {
        id,
        localId: id,
        addressCode: input.address.code,
        productSku: input.product.sku,
        productDescription: input.product.description,
        barcode: input.product.barcode,
        lotCode: normalizeCode(input.lotCode),
        quantity: Number(input.quantity),
        unit: input.product.unit,
        countedByName: input.countedByName.trim(),
        countedByUid: activeUid,
        countedAtIso: nowIso,
        notes: input.notes.trim(),
        status: input.status || (input.existingId ? 'adjusted' : 'active'),
        workspaceOwnerId: activeUid,
        syncStatus: 'pending',
      };

      await offlineDb.upsertCount(record);
      setCounts((prev) => {
        const filtered = prev.filter((c) => c.id !== record.id);
        return [record, ...filtered].sort((a, b) =>
          b.countedAtIso.localeCompare(a.countedAtIso)
        );
      });

      const mutation: PendingSyncMutation = {
        id: `mut_${id}`,
        operation: 'upsert_count',
        workspaceId: activeWorkspaceId,
        docId: id,
        payload: {
          localId: record.localId,
          addressCode: record.addressCode,
          productSku: record.productSku,
          productDescription: record.productDescription,
          barcode: record.barcode,
          lotCode: record.lotCode,
          quantity: record.quantity,
          unit: record.unit,
          countedByName: record.countedByName,
          countedByUid: activeUid,
          countedAtIso: record.countedAtIso,
          notes: record.notes,
          status: record.status,
          workspaceOwnerId: activeUid,
        },
        queuedAtIso: nowIso,
        attempts: 0,
      };

      await offlineDb.enqueue(mutation);
      const q = await offlineDb.getQueue();
      setPendingQueue(q);

      if (isEffectivelyOnline && user) {
        await syncPendingQueue();
      } else {
        showToast(
          'warning',
          'Salvo localmente no modo offline. Será sincronizado ao reconectar.'
        );
      }

      return record;
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, syncPendingQueue, showToast]
  );

  const removeCount = useCallback(
    async (countId: string) => {
      await offlineDb.deleteCount(countId);
      setCounts((prev) => prev.filter((c) => c.id !== countId));

      const mutation: PendingSyncMutation = {
        id: `mut_del_${countId}_${Date.now()}`,
        operation: 'delete_count',
        workspaceId: activeWorkspaceId,
        docId: countId,
        payload: {},
        queuedAtIso: new Date().toISOString(),
        attempts: 0,
      };
      await offlineDb.enqueue(mutation);
      const q = await offlineDb.getQueue();
      setPendingQueue(q);

      if (isEffectivelyOnline && user) {
        await syncPendingQueue();
      } else {
        showToast('info', 'Remoção enfileirada para sincronização offline.');
      }
    },
    [activeWorkspaceId, isEffectivelyOnline, user, syncPendingQueue, showToast]
  );

  const addCatalogAddress = useCallback(
    async (input: { code: string; zone: string; description: string }) => {
      const code = normalizeCode(input.code);
      const id = `ADDR_${code.replace(/[^A-Z0-9_]/g, '_')}`;
      const record: CatalogAddress = {
        id,
        code,
        zone: input.zone.trim(),
        description: input.description.trim(),
        active: true,
        workspaceOwnerId: activeUid,
        createdByUid: activeUid,
      };
      await offlineDb.upsertAddress(record);
      setAddresses((prev) => {
        const next = [...prev.filter((a) => a.id !== id), record];
        return next.sort((a, b) => a.code.localeCompare(b.code));
      });
      await offlineDb.enqueue({
        id: `mut_${id}_${Date.now()}`,
        operation: 'upsert_address',
        workspaceId: activeWorkspaceId,
        docId: id,
        payload: {
          code: record.code,
          zone: record.zone,
          description: record.description,
          active: record.active,
          workspaceOwnerId: activeUid,
          createdByUid: activeUid,
        },
        queuedAtIso: new Date().toISOString(),
        attempts: 0,
      });
      setPendingQueue(await offlineDb.getQueue());
      if (isEffectivelyOnline && user) await syncPendingQueue();
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, syncPendingQueue]
  );

  const bulkImportAddresses = useCallback(
    async (
      items: { code: string; zone?: string; description?: string }[]
    ): Promise<number> => {
      const uniqueMap = new Map<string, CatalogAddress>();
      for (const item of items) {
        const code = normalizeCode(item.code);
        if (!code || code.length < 2 || !/^[A-Z0-9\-_]+$/.test(code)) continue;
        const meta = parseWmsAddressMetadata(code);
        const id = `ADDR_${code.replace(/[^A-Z0-9_]/g, '_')}`;
        uniqueMap.set(id, {
          id,
          code,
          zone: item.zone?.trim() || meta.zone,
          description: item.description?.trim() || meta.description,
          active: true,
          workspaceOwnerId: activeUid,
          createdByUid: activeUid,
        });
      }

      const records = Array.from(uniqueMap.values());
      if (records.length === 0) return 0;

      // Update React state & IndexedDB immediately
      const existingAddrs = await offlineDb.getAddresses();
      const byId = new Map(existingAddrs.map((a) => [a.id, a]));
      for (const rec of records) byId.set(rec.id, rec);
      const mergedAll = Array.from(byId.values()).sort((a, b) =>
        a.code.localeCompare(b.code)
      );
      setAddresses(mergedAll);
      await offlineDb.saveAddresses(mergedAll);

      if (isEffectivelyOnline && user) {
        const wsId = `ws_${user.uid}`;
        const chunkSize = 350;
        for (let i = 0; i < records.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = records.slice(i, i + chunkSize);
          for (const rec of chunk) {
            batch.set(doc(db, `workspaces/${wsId}/addresses`, rec.id), {
              code: rec.code,
              zone: rec.zone,
              description: rec.description,
              active: rec.active,
              workspaceOwnerId: user.uid,
              createdByUid: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        showToast(
          'success',
          `${records.length} endereços importados e sincronizados no catálogo.`
        );
      } else {
        const nowIso = new Date().toISOString();
        for (const rec of records) {
          await offlineDb.enqueue({
            id: `mut_${rec.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            operation: 'upsert_address',
            workspaceId: activeWorkspaceId,
            docId: rec.id,
            payload: {
              code: rec.code,
              zone: rec.zone,
              description: rec.description,
              active: rec.active,
              workspaceOwnerId: activeUid,
              createdByUid: activeUid,
            },
            queuedAtIso: nowIso,
            attempts: 0,
          });
        }
        setPendingQueue(await offlineDb.getQueue());
        showToast(
          'warning',
          `${records.length} endereços salvos offline e enfileirados para sincronização.`
        );
      }

      return records.length;
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, showToast]
  );

  const addCatalogProduct = useCallback(
    async (input: {
      sku: string;
      barcode: string;
      description: string;
      category: string;
      unit: ProductUnit;
      expectedQty: number;
    }) => {
      const sku = normalizeCode(input.sku);
      const id = `PROD_${sku.replace(/[^A-Z0-9_]/g, '_')}`;
      const record: CatalogProduct = {
        id,
        sku,
        barcode: input.barcode.trim(),
        description: input.description.trim().toUpperCase(),
        category: input.category.trim(),
        unit: input.unit,
        expectedQty: Number(input.expectedQty) || 0,
        active: true,
        workspaceOwnerId: activeUid,
        createdByUid: activeUid,
      };
      await offlineDb.upsertProduct(record);
      setProducts((prev) => {
        const next = [...prev.filter((p) => p.id !== id), record];
        return next.sort((a, b) => a.sku.localeCompare(b.sku));
      });
      await offlineDb.enqueue({
        id: `mut_${id}_${Date.now()}`,
        operation: 'upsert_product',
        workspaceId: activeWorkspaceId,
        docId: id,
        payload: {
          sku: record.sku,
          barcode: record.barcode,
          description: record.description,
          category: record.category,
          unit: record.unit,
          expectedQty: record.expectedQty,
          active: record.active,
          workspaceOwnerId: activeUid,
          createdByUid: activeUid,
        },
        queuedAtIso: new Date().toISOString(),
        attempts: 0,
      });
      setPendingQueue(await offlineDb.getQueue());
      if (isEffectivelyOnline && user) await syncPendingQueue();
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, syncPendingQueue]
  );

  const addCatalogLot = useCallback(
    async (input: {
      lotCode: string;
      productSku: string;
      expiryDate: string;
      status: LotStatus;
    }) => {
      const lotCode = normalizeCode(input.lotCode);
      const productSku = normalizeCode(input.productSku);
      const id = `LOT_${productSku}_${lotCode}`.replace(/[^A-Z0-9_]/g, '_');
      const record: CatalogLot = {
        id,
        lotCode,
        productSku,
        expiryDate: input.expiryDate.trim(),
        status: input.status,
        workspaceOwnerId: activeUid,
        createdByUid: activeUid,
      };
      await offlineDb.upsertLot(record);
      setLots((prev) => {
        const next = [...prev.filter((l) => l.id !== id), record];
        return next.sort((a, b) => a.lotCode.localeCompare(b.lotCode));
      });
      await offlineDb.enqueue({
        id: `mut_${id}_${Date.now()}`,
        operation: 'upsert_lot',
        workspaceId: activeWorkspaceId,
        docId: id,
        payload: {
          lotCode: record.lotCode,
          productSku: record.productSku,
          expiryDate: record.expiryDate,
          status: record.status,
          workspaceOwnerId: activeUid,
          createdByUid: activeUid,
        },
        queuedAtIso: new Date().toISOString(),
        attempts: 0,
      });
      setPendingQueue(await offlineDb.getQueue());
      if (isEffectivelyOnline && user) await syncPendingQueue();
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, syncPendingQueue]
  );

  const bulkImportProducts = useCallback(
    async (
      items: {
        sku: string;
        barcode: string;
        description: string;
        category: string;
        unit: ProductUnit;
        expectedQty: number;
      }[]
    ): Promise<number> => {
      const uniqueMap = new Map<string, CatalogProduct>();
      for (const item of items) {
        const sku = normalizeCode(item.sku);
        const description = item.description.trim().toUpperCase();
        if (!sku || sku.length < 2 || description.length < 2) continue;
        const barcode =
          item.barcode.trim().replace(/[^A-Za-z0-9\-_]/g, '') || 'SEM-EAN';
        const safeBarcode = barcode.length >= 3 ? barcode.slice(0, 64) : 'SEM-EAN';
        const id = `PROD_${sku.replace(/[^A-Z0-9_]/g, '_')}`;
        uniqueMap.set(id, {
          id,
          sku,
          barcode: safeBarcode,
          description: description.slice(0, 200),
          category: (item.category || 'Geral').trim().slice(0, 60),
          unit: item.unit || 'UN',
          expectedQty: Math.max(0, Number(item.expectedQty) || 0),
          active: true,
          workspaceOwnerId: activeUid,
          createdByUid: activeUid,
        });
      }

      const records = Array.from(uniqueMap.values());
      if (records.length === 0) return 0;

      const existingProds = await offlineDb.getProducts();
      const byId = new Map(existingProds.map((p) => [p.id, p]));
      for (const rec of records) byId.set(rec.id, rec);
      const mergedAll = Array.from(byId.values()).sort((a, b) =>
        a.sku.localeCompare(b.sku)
      );
      setProducts(mergedAll);
      await offlineDb.saveProducts(mergedAll);

      if (isEffectivelyOnline && user) {
        const wsId = `ws_${user.uid}`;
        const chunkSize = 350;
        for (let i = 0; i < records.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = records.slice(i, i + chunkSize);
          for (const rec of chunk) {
            batch.set(doc(db, `workspaces/${wsId}/products`, rec.id), {
              sku: rec.sku,
              barcode: rec.barcode,
              description: rec.description,
              category: rec.category,
              unit: rec.unit,
              expectedQty: rec.expectedQty,
              active: rec.active,
              workspaceOwnerId: user.uid,
              createdByUid: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
        showToast(
          'success',
          `${records.length} produtos importados e sincronizados no catálogo.`
        );
      } else {
        const nowIso = new Date().toISOString();
        for (const rec of records) {
          await offlineDb.enqueue({
            id: `mut_${rec.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            operation: 'upsert_product',
            workspaceId: activeWorkspaceId,
            docId: rec.id,
            payload: {
              sku: rec.sku,
              barcode: rec.barcode,
              description: rec.description,
              category: rec.category,
              unit: rec.unit,
              expectedQty: rec.expectedQty,
              active: rec.active,
              workspaceOwnerId: activeUid,
              createdByUid: activeUid,
            },
            queuedAtIso: nowIso,
            attempts: 0,
          });
        }
        setPendingQueue(await offlineDb.getQueue());
        showToast(
          'warning',
          `${records.length} produtos salvos offline e enfileirados para sincronização.`
        );
      }

      return records.length;
    },
    [activeUid, activeWorkspaceId, isEffectivelyOnline, user, showToast]
  );

  const deleteCatalogAddress = useCallback(
    async (addressId: string) => {
      const next = addresses.filter((a) => a.id !== addressId);
      setAddresses(next);
      await offlineDb.saveAddresses(next);
      if (isEffectivelyOnline && user) {
        await deleteDoc(doc(db, `workspaces/ws_${user.uid}/addresses`, addressId));
      }
    },
    [addresses, isEffectivelyOnline, user]
  );

  const deleteCatalogProduct = useCallback(
    async (productId: string) => {
      const next = products.filter((p) => p.id !== productId);
      setProducts(next);
      await offlineDb.saveProducts(next);
      if (isEffectivelyOnline && user) {
        await deleteDoc(doc(db, `workspaces/ws_${user.uid}/products`, productId));
      }
    },
    [products, isEffectivelyOnline, user]
  );

  const clearCatalogs = useCallback(
    async (target: 'addresses' | 'products' | 'all') => {
      if (target === 'addresses' || target === 'all') {
        const toDelete = [...addresses];
        setAddresses([]);
        await offlineDb.saveAddresses([]);
        if (isEffectivelyOnline && user) {
          const wsId = `ws_${user.uid}`;
          const snap = await getDocs(
            query(
              collection(db, `workspaces/${wsId}/addresses`),
              where('workspaceOwnerId', '==', user.uid)
            )
          );
          const refs = snap.docs.length > 0
            ? snap.docs.map((d) => d.ref)
            : toDelete.map((item) => doc(db, `workspaces/${wsId}/addresses`, item.id));
          for (let i = 0; i < refs.length; i += 350) {
            const batch = writeBatch(db);
            for (const ref of refs.slice(i, i + 350)) {
              batch.delete(ref);
            }
            await batch.commit();
          }
        }
      }
      if (target === 'products' || target === 'all') {
        const toDelete = [...products];
        setProducts([]);
        await offlineDb.saveProducts([]);
        if (isEffectivelyOnline && user) {
          const wsId = `ws_${user.uid}`;
          const snap = await getDocs(
            query(
              collection(db, `workspaces/${wsId}/products`),
              where('workspaceOwnerId', '==', user.uid)
            )
          );
          const refs = snap.docs.length > 0
            ? snap.docs.map((d) => d.ref)
            : toDelete.map((item) => doc(db, `workspaces/${wsId}/products`, item.id));
          for (let i = 0; i < refs.length; i += 350) {
            const batch = writeBatch(db);
            for (const ref of refs.slice(i, i + 350)) {
              batch.delete(ref);
            }
            await batch.commit();
          }
        }
      }
      if (target === 'all') {
        setLots([]);
        await offlineDb.saveLots([]);
        if (isEffectivelyOnline && user) {
          const wsId = `ws_${user.uid}`;
          const snap = await getDocs(
            query(
              collection(db, `workspaces/${wsId}/lots`),
              where('workspaceOwnerId', '==', user.uid)
            )
          );
          if (!snap.empty) {
            for (let i = 0; i < snap.docs.length; i += 350) {
              const batch = writeBatch(db);
              for (const d of snap.docs.slice(i, i + 350)) {
                batch.delete(d.ref);
              }
              await batch.commit();
            }
          }
        }
      }
      const queue = await offlineDb.getQueue();
      const dropOps = new Set<string>();
      if (target === 'addresses' || target === 'all') dropOps.add('upsert_address');
      if (target === 'products' || target === 'all') dropOps.add('upsert_product');
      if (target === 'all') dropOps.add('upsert_lot');
      const remainingQueue = queue.filter((m) => !dropOps.has(m.operation));
      if (remainingQueue.length !== queue.length) {
        await offlineDb.clearQueue();
        for (const m of remainingQueue) {
          await offlineDb.enqueue(m);
        }
        setPendingQueue(remainingQueue);
      }

      showToast(
        'info',
        target === 'all'
          ? 'Todos os catálogos (produtos, endereços e lotes) foram apagados.'
          : 'Catálogo da aba zerado com sucesso.'
      );
    },
    [addresses, products, isEffectivelyOnline, user, showToast]
  );

  const pendingCount = useMemo(() => pendingQueue.length, [pendingQueue]);

  return {
    user,
    authReady,
    localModeActive,
    setLocalModeActive,
    operatorName,
    updateOperatorName,
    browserOnline,
    simulatedOffline,
    setSimulatedOffline,
    isEffectivelyOnline,
    isBootstrapping,
    isSyncing,
    lastSyncedAt,
    pendingCount,
    addresses,
    products,
    lots,
    counts,
    toast,
    dismissToast: () => setToast(null),
    signInWithGoogle,
    signOutUser,
    syncPendingQueue,
    saveCount,
    removeCount,
    addCatalogAddress,
    bulkImportAddresses,
    addCatalogProduct,
    bulkImportProducts,
    deleteCatalogAddress,
    deleteCatalogProduct,
    clearCatalogs,
    addCatalogLot,
  };
}
