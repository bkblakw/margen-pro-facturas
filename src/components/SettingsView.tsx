import React, { useRef, useState } from 'react';
import {
  Check,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { AppSettings, BackupPayload, CatalogProduct, SavedInvoice } from '../types';
import { exportBackupJSON, exportCatalogToCSV, parseBackupJSON } from '../lib/export';

interface SettingsViewProps {
  settings: AppSettings;
  hasServerKey: boolean;
  products: CatalogProduct[];
  invoices: SavedInvoice[];
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRecalculateDefault: (newDefaultMargin: number) => Promise<void>;
  onRecalculateCategory: (category: string, newMargin: number) => Promise<number>;
  onRestoreBackup: (payload: BackupPayload) => Promise<void>;
  onClearAllData: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  hasServerKey,
  products,
  invoices,
  onSaveSettings,
  onRecalculateDefault,
  onRecalculateCategory,
  onRestoreBackup,
  onClearAllData,
  onNotify,
}) => {
  const backupInputRef = useRef<HTMLInputElement>(null);

  const [apiKeyInput, setApiKeyInput] = useState(settings.geminiApiKey);
  const [showApiKey, setShowApiKey] = useState(false);

  const [defaultMarginInput, setDefaultMarginInput] = useState(String(settings.defaultMargin));
  const [currencyInput, setCurrencyInput] = useState(settings.currencySymbol);

  const [categoryEdits, setCategoryEdits] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [k, v] of Object.entries(settings.categoryMargins)) {
      init[k] = String(v);
    }
    return init;
  });

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryMargin, setNewCategoryMargin] = useState('30');
  const [confirmClear, setConfirmClear] = useState(false);

  const isDark = settings.theme === 'dark';

  const handleToggleTheme = async () => {
    const nextTheme = isDark ? 'light' : 'dark';
    await onSaveSettings({
      ...settings,
      theme: nextTheme,
    });
  };

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      ...settings,
      geminiApiKey: apiKeyInput.trim(),
    });
    onNotify(
      'success',
      apiKeyInput.trim()
        ? 'Gemini API Key guardada localmente.'
        : 'Clave personalizada eliminada.'
    );
  };

  const handleSaveGeneralPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMargin = Math.max(0, parseFloat(defaultMarginInput) || 0);
    const cleanCurrency = currencyInput.trim() || '$';

    await onSaveSettings({
      ...settings,
      defaultMargin: parsedMargin,
      currencySymbol: cleanCurrency,
    });
    await onRecalculateDefault(parsedMargin);
    onNotify(
      'success',
      `Margen por defecto actualizado al ${parsedMargin}% y moneda "${cleanCurrency}".`
    );
  };

  const handleCategoryMarginUpdate = async (category: string) => {
    const raw = categoryEdits[category] ?? String(settings.categoryMargins[category] ?? settings.defaultMargin);
    const parsed = Math.max(0, parseFloat(raw) || 0);
    const affected = await onRecalculateCategory(category, parsed);
    onNotify(
      'success',
      `${category} actualizado al ${parsed}% (${affected} producto${affected === 1 ? '' : 's'} recalculado${affected === 1 ? '' : 's'}).`
    );
  };

  const handleDeleteCategory = async (category: string) => {
    const nextMap = { ...settings.categoryMargins };
    delete nextMap[category];
    await onSaveSettings({
      ...settings,
      categoryMargins: nextMap,
    });
    setCategoryEdits((prev) => {
      const next = { ...prev };
      delete next[category];
      return next;
    });
    onNotify('info', `Categoría "${category}" eliminada de reglas personalizadas.`);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCategoryName.trim();
    if (!cleanName) {
      onNotify('error', 'Ingresa un nombre para la categoría.');
      return;
    }
    const parsed = Math.max(0, parseFloat(newCategoryMargin) || 0);
    const nextMap = {
      ...settings.categoryMargins,
      [cleanName]: parsed,
    };
    await onSaveSettings({
      ...settings,
      categoryMargins: nextMap,
    });
    setCategoryEdits((prev) => ({
      ...prev,
      [cleanName]: String(parsed),
    }));
    setNewCategoryName('');
    setNewCategoryMargin('30');
    onNotify('success', `Categoría "${cleanName}" agregada con ${parsed}% de ganancia.`);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const payload = parseBackupJSON(text);
      await onRestoreBackup(payload);
      setDefaultMarginInput(String(payload.settings.defaultMargin ?? settings.defaultMargin));
      setCurrencyInput(payload.settings.currencySymbol || '$');
      const nextEdits: Record<string, string> = {};
      for (const [k, v] of Object.entries(payload.settings.categoryMargins || {})) {
        nextEdits[k] = String(v);
      }
      setCategoryEdits(nextEdits);
      onNotify(
        'success',
        `Respaldo restaurado: ${payload.products.length} productos y ${payload.invoices.length} facturas.`
      );
    } catch (err: unknown) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo leer el archivo de respaldo.'
      );
    }
  };

  const categoryEntries = Object.entries(settings.categoryMargins).sort(([a], [b]) =>
    a.localeCompare(b, 'es')
  );

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {/* 1. Apariencia (Dark / Light Toggle) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F]">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-[#161D2B] dark:text-slate-200">
              {isDark ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Apariencia visual
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isDark ? 'Modo oscuro moderno activo' : 'Modo claro activo'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isDark}
            aria-label="Alternar modo oscuro y claro"
            onClick={handleToggleTheme}
            className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
              isDark
                ? 'border-blue-500 bg-blue-600'
                : 'border-slate-300 bg-slate-200'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform ${
                isDark ? 'translate-x-7' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 2. Gemini API Key */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <KeyRound className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Gemini API Key
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Se guarda de forma persistente en tu navegador.{' '}
              {hasServerKey && !settings.geminiApiKey.trim()
                ? 'Actualmente hay una clave de servidor disponible por defecto.'
                : settings.geminiApiKey.trim()
                  ? 'Usando tu clave personalizada guardada.'
                  : 'Ingresa tu clave de Google AI Studio para escanear facturas.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveApiKey} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <input
              type={showApiKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AIzaSy..."
              autoComplete="off"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-11 pl-3.5 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((v) => !v)}
              aria-label={showApiKey ? 'Ocultar API key' : 'Mostrar API key'}
              className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" />
            Guardar Clave
          </button>
        </form>
      </section>

      {/* 3. General Margin & Currency */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
          Margen General y Moneda
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Porcentaje de ganancia por defecto sobre el costo cuando una categoría no tiene margen personalizado.
        </p>

        <form onSubmit={handleSaveGeneralPricing} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Margen por defecto (%)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={defaultMarginInput}
              onChange={(e) => setDefaultMarginInput(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
              Símbolo de moneda
            </label>
            <input
              type="text"
              maxLength={5}
              value={currencyInput}
              onChange={(e) => setCurrencyInput(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap"
            >
              Aplicar General
            </button>
          </div>
        </form>
      </section>

      {/* 4. Category Margins */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
          Márgenes por Categoría
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Configura porcentajes específicos y recalcula todos los productos de esa categoría al instante.
        </p>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {categoryEntries.map(([category, currentMargin]) => {
            const editVal = categoryEdits[category] ?? String(currentMargin);
            return (
              <div
                key={category}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {category}
                </span>

                <div className="flex items-center gap-2">
                  <div className="relative w-24">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={editVal}
                      onChange={(e) =>
                        setCategoryEdits((prev) => ({
                          ...prev,
                          [category]: e.target.value,
                        }))
                      }
                      aria-label={`Margen para ${category}`}
                      className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-6 pl-2.5 text-right text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400 font-mono-num">
                      %
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCategoryMarginUpdate(category)}
                    title="Guardar y recalcular productos de esta categoría"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-blue-600 hover:text-white dark:bg-[#161D2B] dark:text-slate-200 dark:hover:bg-blue-500 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Aplicar
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(category)}
                    aria-label={`Eliminar categoría ${category}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add new category */}
        <form
          onSubmit={handleAddCategory}
          className="mt-4 flex flex-col gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:flex-row"
        >
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Nueva categoría (ej. Panadería)"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
          />
          <div className="flex items-center gap-2">
            <div className="relative w-24">
              <input
                type="number"
                step="0.5"
                min="0"
                value={newCategoryMargin}
                onChange={(e) => setNewCategoryMargin(e.target.value)}
                aria-label="Porcentaje de nueva categoría"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-6 pl-2.5 text-right text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400 font-mono-num">
                %
              </span>
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Agregar
            </button>
          </div>
        </form>
      </section>

      {/* 5. Respaldo y Exportación */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <DatabaseBackup className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Respaldo y Exportación
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Exporta tu catálogo para Excel o guarda una copia completa de tus datos locales ({products.length} productos · {invoices.length} facturas).
            </p>
          </div>
        </div>

        <input
          ref={backupInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleRestoreFile}
          className="hidden"
        />

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            disabled={products.length === 0}
            onClick={() => {
              exportCatalogToCSV(products, settings.currencySymbol);
              onNotify('success', 'Catálogo exportado en formato CSV para Excel.');
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Exportar CSV / Excel
          </button>

          <button
            type="button"
            onClick={() => {
              exportBackupJSON(products, invoices, settings);
              onNotify('success', 'Respaldo completo (.json) descargado.');
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Backup Completo (.json)
          </button>

          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            Restaurar Backup
          </button>
        </div>

        {/* Clear local database */}
        {(products.length > 0 || invoices.length > 0) && (
          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Base de datos local persistente (IndexedDB)
            </span>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[38px] rounded-lg px-3 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onClearAllData();
                    setConfirmClear(false);
                    onNotify('info', 'Catálogo e historial eliminados.');
                  }}
                  className="min-h-[38px] rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  Sí, borrar todo
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[38px] rounded-xl px-3 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                Vaciar datos locales
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
