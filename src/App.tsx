import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Package,
  Receipt,
  ScanLine,
  Settings as SettingsIcon,
} from 'lucide-react';
import { AppSettings, BackupPayload, CatalogProduct, SavedInvoice } from './types';
import {
  clearAllCatalogData,
  DEFAULT_SETTINGS,
  loadAppState,
  loadSettingsSync,
  recalculateAllDefaultProductsInDb,
  recalculateCategoryMarginInDb,
  removeInvoice,
  removeProduct,
  restoreFromBackup,
  saveInvoiceAndUpsertProducts,
  saveSettings,
  updateSingleProduct,
} from './lib/db';
import { exportCatalogToCSV } from './lib/export';
import { ScannerView } from './components/ScannerView';
import { CatalogView } from './components/CatalogView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';

type ActiveTab = 'scan' | 'catalog' | 'history' | 'settings';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('scan');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettingsSync());
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [invoices, setInvoices] = useState<SavedInvoice[]>([]);
  const [hasServerKey, setHasServerKey] = useState<boolean>(!Capacitor.isNativePlatform());
  const [isLoaded, setIsLoaded] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = crypto.randomUUID();
    setToast({ id, type, message });
    setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4500);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      const isNative = Capacitor.isNativePlatform();
      const [state, healthRes] = await Promise.all([
        loadAppState(),
        isNative
          ? Promise.resolve({ hasServerKey: false })
          : fetch('/api/health')
              .then((r) => r.json())
              .catch(() => ({ hasServerKey: false })),
      ]);
      if (!mounted) return;
      setSettings(state.settings);
      setProducts(state.products);
      setInvoices(state.invoices);
      setHasServerKey(Boolean(healthRes?.hasServerKey));
      setIsLoaded(true);
    }
    void init();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSaveSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleSaveInvoice = async (invoice: SavedInvoice) => {
    const res = await saveInvoiceAndUpsertProducts(invoice, products, settings);
    setProducts(res.products);
    setInvoices(res.invoices);
    setActiveTab('catalog');
    return { updatedCount: res.updatedCount, createdCount: res.createdCount };
  };

  const handleRecalculateCategory = async (category: string, newMargin: number) => {
    const res = await recalculateCategoryMarginInDb(category, newMargin, products, settings);
    setProducts(res.products);
    setSettings(res.settings);
    return res.affectedCount;
  };

  const handleRecalculateDefault = async (newDefaultMargin: number) => {
    const res = await recalculateAllDefaultProductsInDb(newDefaultMargin, products, settings);
    setProducts(res.products);
    setSettings(res.settings);
  };

  const handleUpdateProduct = async (product: CatalogProduct) => {
    const next = await updateSingleProduct(product, products);
    setProducts(next);
  };

  const handleDeleteProduct = async (id: string) => {
    const next = await removeProduct(id, products);
    setProducts(next);
  };

  const handleDeleteInvoice = async (id: string) => {
    const next = await removeInvoice(id, invoices);
    setInvoices(next);
    notify('info', 'Registro de factura eliminado.');
  };

  const handleRestoreBackup = async (payload: BackupPayload) => {
    const res = await restoreFromBackup(payload, settings);
    setProducts(res.products);
    setInvoices(res.invoices);
    setSettings(res.settings);
  };

  const handleClearAllData = async () => {
    await clearAllCatalogData();
    setProducts([]);
    setInvoices([]);
    setSettings((prev) => ({
      ...DEFAULT_SETTINGS,
      geminiApiKey: prev.geminiApiKey,
      theme: prev.theme,
    }));
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof ScanLine }> = [
    { id: 'scan', label: 'Escanear', icon: ScanLine },
    { id: 'catalog', label: 'Catálogo', icon: Package },
    { id: 'history', label: 'Facturas', icon: Receipt },
    { id: 'settings', label: 'Ajustes', icon: SettingsIcon },
  ];

  const pageTitles: Record<ActiveTab, string> = {
    scan: 'Escanear Factura',
    catalog: 'Catálogo y Precios',
    history: 'Historial de Facturas',
    settings: 'Ajustes y Respaldo',
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-[#070A10] dark:text-slate-100">
      {/* Desktop Top Navigation Bar (3-zone contract) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#070A10]/90">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 md:h-16 md:px-6">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            MargenPro
          </button>

          {/* Mobile Contextual Title */}
          <span className="truncate text-sm font-medium text-slate-600 dark:text-slate-400 md:hidden">
            {pageTitles[activeTab]}
          </span>

          {/* Zone 2: Desktop Single-line Nav Links */}
          <nav className="hidden items-center gap-7 md:flex">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute right-0 bottom-0 left-0 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="hidden shrink-0 md:flex">
            {activeTab === 'scan' ? (
              <button
                type="button"
                disabled={products.length === 0}
                onClick={() => {
                  exportCatalogToCSV(products, settings.currencySymbol);
                  notify('success', 'Catálogo exportado a CSV.');
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar CSV
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('scan')}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap shrink-0"
              >
                <ScanLine className="h-3.5 w-3.5" />
                Escanear Factura
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-6xl px-4 pt-5 md:px-6 md:pt-8">
        {!isLoaded ? (
          <div className="space-y-4">
            <div className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
              <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
              <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'scan' && (
              <ScannerView
                settings={settings}
                hasServerKey={hasServerKey}
                products={products}
                onSaveInvoice={handleSaveInvoice}
                onNavigateToSettings={() => setActiveTab('settings')}
                onNotify={notify}
              />
            )}

            {activeTab === 'catalog' && (
              <CatalogView
                products={products}
                settings={settings}
                onRecalculateCategory={handleRecalculateCategory}
                onUpdateProduct={handleUpdateProduct}
                onDeleteProduct={handleDeleteProduct}
                onGoToScanner={() => setActiveTab('scan')}
                onNotify={notify}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                invoices={invoices}
                settings={settings}
                onDeleteInvoice={handleDeleteInvoice}
                onGoToScanner={() => setActiveTab('scan')}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                hasServerKey={hasServerKey}
                products={products}
                invoices={invoices}
                onSaveSettings={handleSaveSettings}
                onRecalculateDefault={handleRecalculateDefault}
                onRecalculateCategory={handleRecalculateCategory}
                onRestoreBackup={handleRestoreBackup}
                onClearAllData={handleClearAllData}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed right-4 bottom-20 left-4 z-40 mx-auto max-w-md md:top-20 md:right-6 md:bottom-auto md:left-auto"
        >
          <div
            className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium shadow-lg backdrop-blur-md ${
              toast.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-950/90 text-emerald-100'
                : toast.type === 'error'
                  ? 'border-rose-500/30 bg-rose-950/90 text-rose-100'
                  : 'border-slate-700 bg-slate-900/95 text-slate-100'
            }`}
          >
            {toast.type === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />}
            {toast.type === 'error' && <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />}
            {toast.type === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navegación principal"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe dark:border-slate-800 dark:bg-[#0B0F17]/95 md:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
                <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
