import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  PlusCircle,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CountFormView } from './components/CountFormView';
import { RecordsView } from './components/RecordsView';
import { ReportsView } from './components/ReportsView';
import { CatalogView } from './components/CatalogView';
import { useInventoryStore } from './hooks/useInventoryStore';
import type { InventoryCount } from './types/inventory';

type AppTab = 'count' | 'records' | 'reports' | 'catalog';

function InventoryWorkspace() {
  const store = useInventoryStore();
  const [activeTab, setActiveTab] = useState<AppTab>('count');
  const [editingCount, setEditingCount] = useState<InventoryCount | null>(null);

  const handleEditCount = (count: InventoryCount) => {
    setEditingCount(count);
    setActiveTab('count');
  };

  if (!store.authReady || store.isBootstrapping) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-slate-600 text-sm">
          <RefreshCw className="w-5 h-5 animate-spin text-blue-700" />
          <span>Carregando catálogo e fila offline...</span>
        </div>
      </div>
    );
  }

  // Entry gate when neither signed in nor explicitly in local offline mode
  if (!store.user && !store.localModeActive) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xl font-bold tracking-tight text-slate-900 font-display">
              ContaEstoque
            </div>
            <h1 className="text-2xl font-bold text-slate-900 font-display leading-tight">
              Contagem de estoque precisa, com ou sem internet.
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Leia códigos de barras via câmera, valide endereços e lotes contra o catálogo oficial e gere relatórios automáticos de conferência.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={store.signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 min-h-[48px] px-5 py-3 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              Entrar com Google (Sincronização na Nuvem)
            </button>

            <button
              type="button"
              onClick={() => {
                if (!store.operatorName.trim()) {
                  store.updateOperatorName('Operador Local');
                }
                store.setLocalModeActive(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors"
            >
              <WifiOff className="w-4 h-4 text-slate-500" />
              Continuar no Modo Offline Local
            </button>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Os registros lançados offline ficam salvos no dispositivo e são sincronizados automaticamente quando você conectar sua conta e a rede estiver disponível.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20 lg:pb-10">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('count');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
          >
            ContaEstoque
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('count')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'count'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Contagem
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('records')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'records'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Registros
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'reports'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Relatórios
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                activeTab === 'catalog'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Catálogo
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {store.user ? (
              <button
                type="button"
                onClick={store.signOutUser}
                className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline max-w-[140px] truncate">
                  {store.user.displayName || store.user.email}
                </span>
                <span className="sm:hidden">Sair</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={store.signInWithGoogle}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-blue-700 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Conectar Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Connectivity & Sync Toolbar (below top bar) */}
      <div className="bg-white border-b border-slate-200 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {store.isEffectivelyOnline ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <Cloud className="w-4 h-4" />
                {store.user ? 'Online · Sincronização automática ativa' : 'Online · Modo Local'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                <CloudOff className="w-4 h-4" />
                Modo Offline · Salvando localmente na fila
              </span>
            )}

            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>

            <span className="font-mono text-slate-600 tabular-nums">
              {store.pendingCount === 0
                ? 'Fila limpa (0 pendentes)'
                : `${store.pendingCount} ${
                    store.pendingCount === 1 ? 'item pendente' : 'itens pendentes'
                  }`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => store.setSimulatedOffline((v) => !v)}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                store.simulatedOffline
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {store.simulatedOffline ? 'Voltar a ficar Online' : 'Simular Modo Offline'}
            </button>

            {store.pendingCount > 0 && store.user && store.isEffectivelyOnline && (
              <button
                type="button"
                onClick={store.syncPendingQueue}
                disabled={store.isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${store.isSyncing ? 'animate-spin' : ''}`}
                />
                Sincronizar Agora
              </button>
            )}

            <PWAInstallButton />
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {store.toast && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 no-print ${
              store.toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : store.toast.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : store.toast.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
          >
            <span>{store.toast.message}</span>
            <button
              type="button"
              onClick={store.dismissToast}
              className="text-xs underline underline-offset-2 shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {activeTab === 'count' && (
          <CountFormView
            addresses={store.addresses}
            products={store.products}
            lots={store.lots}
            counts={store.counts}
            operatorName={store.operatorName}
            activeUid={store.user?.uid || 'local-offline-operator'}
            onChangeOperatorName={store.updateOperatorName}
            editingCount={editingCount}
            onCancelEdit={() => setEditingCount(null)}
            onSelectEditCount={handleEditCount}
            onSaveCount={store.saveCount}
            onRegisterOutOfCatalogItems={async ({ address, product }) => {
              if (address) {
                await store.addCatalogAddress({
                  code: address.code,
                  zone: address.zone,
                  description: address.description,
                });
              }
              if (product) {
                await store.addCatalogProduct({
                  sku: product.sku,
                  barcode: product.barcode,
                  description: product.description,
                  category: product.category,
                  unit: product.unit,
                  expectedQty: product.expectedQty,
                });
              }
            }}
          />
        )}

        {activeTab === 'records' && (
          <RecordsView
            counts={store.counts}
            onEditCount={handleEditCount}
            onDeleteCount={store.removeCount}
            onGoToCount={() => setActiveTab('count')}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsView
            addresses={store.addresses}
            products={store.products}
            lots={store.lots}
            counts={store.counts}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogView
            addresses={store.addresses}
            products={store.products}
            onAddAddress={store.addCatalogAddress}
            onBulkImportAddresses={store.bulkImportAddresses}
            onAddProduct={store.addCatalogProduct}
            onBulkImportProducts={store.bulkImportProducts}
            onDeleteAddress={store.deleteCatalogAddress}
            onDeleteProduct={store.deleteCatalogProduct}
            onClearCatalogs={store.clearCatalogs}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation */}
      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('count')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              activeTab === 'count' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <PlusCircle className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-1">Contar</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('records')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              activeTab === 'records' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <ClipboardList className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-1">Registros</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              activeTab === 'reports' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-1">Relatórios</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`flex flex-col items-center justify-center min-h-[44px] ${
              activeTab === 'catalog' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[11px] font-medium mt-1">Catálogo</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <InventoryWorkspace />
    </ErrorBoundary>
  );
}
