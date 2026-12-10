import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  FilePlus2,
  ImagePlus,
  Loader2,
  Plus,
  Save,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  AppSettings,
  CatalogProduct,
  InvoiceDraftItem,
  SavedInvoice,
  ScannedInvoiceResult,
} from '../types';
import {
  calculateCostVariation,
  calculateSuggestedPrice,
  formatMoney,
  getEffectiveMargin,
  normalizeText,
} from '../lib/pricing';
import { compressImageForScan } from '../lib/imageUtils';

interface ScannerViewProps {
  settings: AppSettings;
  hasServerKey: boolean;
  products: CatalogProduct[];
  onSaveInvoice: (invoice: SavedInvoice) => Promise<{ updatedCount: number; createdCount: number }>;
  onNavigateToSettings: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  settings,
  hasServerKey,
  products,
  onSaveInvoice,
  onNavigateToSettings,
  onNotify,
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showImageModal, setShowImageModal] = useState(false);

  // Editable draft state
  const [isReviewing, setIsReviewing] = useState(false);
  const [supplier, setSupplier] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [declaredTotal, setDeclaredTotal] = useState<string>('');
  const [draftItems, setDraftItems] = useState<InvoiceDraftItem[]>([]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(Object.keys(settings.categoryMargins));
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    for (const item of draftItems) {
      if (item.suggestedCategory) set.add(item.suggestedCategory);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [settings.categoryMargins, products, draftItems]);

  const catalogByNormalizedName = useMemo(() => {
    const map = new Map<string, CatalogProduct>();
    for (const p of products) {
      map.set(p.normalizedName, p);
    }
    return map;
  }, [products]);

  const calculatedTotal = useMemo(() => {
    return Number(
      draftItems.reduce((sum, item) => sum + (Number.isFinite(item.subtotal) ? item.subtotal : 0), 0).toFixed(2)
    );
  }, [draftItems]);

  const parsedDeclaredTotal = useMemo(() => {
    const n = parseFloat(declaredTotal);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [declaredTotal]);

  const totalDifference = useMemo(() => {
    if (parsedDeclaredTotal <= 0) return 0;
    return Number((calculatedTotal - parsedDeclaredTotal).toFixed(2));
  }, [calculatedTotal, parsedDeclaredTotal]);

  const hasApiKeyAvailable = Boolean(settings.geminiApiKey.trim()) || hasServerKey;

  const processFile = async (file: File) => {
    setScanError(null);
    setIsScanning(true);

    try {
      const { dataUrl, mimeType } = await compressImageForScan(file);
      setPreviewUrl(dataUrl);

      const response = await fetch('/api/scan-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          categories: Object.keys(settings.categoryMargins),
          userApiKey: settings.geminiApiKey.trim() || undefined,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Error al analizar la factura.');
      }

      const data = payload as ScannedInvoiceResult;
      const items: InvoiceDraftItem[] = (data.items || []).map((item) => ({
        id: crypto.randomUUID(),
        name: item.name || 'Producto sin nombre',
        quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
        unitPrice: Number(item.unitPrice) >= 0 ? Number(item.unitPrice) : 0,
        subtotal: Number(item.subtotal) >= 0 ? Number(item.subtotal) : 0,
        suggestedCategory: item.suggestedCategory || 'General',
        manualMargin: null,
      }));

      setSupplier(data.supplier || '');
      setInvoiceDate(data.invoiceDate || new Date().toISOString().slice(0, 10));
      setDeclaredTotal(data.invoiceTotal > 0 ? String(data.invoiceTotal) : '');
      setDraftItems(items);
      setIsReviewing(true);

      if (items.length === 0) {
        onNotify('info', 'No se detectaron líneas de productos. Puedes agregar ítems manualmente.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo procesar la imagen.';
      setScanError(msg);
      onNotify('error', msg);
    } finally {
      setIsScanning(false);
    }
  };

  // Support Ctrl+V image paste on desktop
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (isScanning) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            void processFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (isScanning) return;
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void processFile(file);
    }
  };

  const startManualInvoice = () => {
    setScanError(null);
    setPreviewUrl(null);
    setSupplier('');
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setDeclaredTotal('');
    setDraftItems([
      {
        id: crypto.randomUUID(),
        name: '',
        quantity: 1,
        unitPrice: 0,
        subtotal: 0,
        suggestedCategory: Object.keys(settings.categoryMargins)[0] || 'General',
        manualMargin: null,
      },
    ]);
    setIsReviewing(true);
  };

  const updateDraftItem = (id: string, patch: Partial<InvoiceDraftItem>, recalcMode?: 'fromQtyOrUnit' | 'fromSubtotal') => {
    setDraftItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, ...patch };
        if (recalcMode === 'fromQtyOrUnit') {
          next.subtotal = Number((next.quantity * next.unitPrice).toFixed(2));
        } else if (recalcMode === 'fromSubtotal' && next.quantity > 0) {
          next.unitPrice = Number((next.subtotal / next.quantity).toFixed(2));
        }
        return next;
      })
    );
  };

  const addEmptyDraftItem = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: '',
        quantity: 1,
        unitPrice: 0,
        subtotal: 0,
        suggestedCategory: Object.keys(settings.categoryMargins)[0] || 'General',
        manualMargin: null,
      },
    ]);
  };

  const removeDraftItem = (id: string) => {
    setDraftItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleDiscard = () => {
    setIsReviewing(false);
    setDraftItems([]);
    setPreviewUrl(null);
    setScanError(null);
  };

  const handleConfirmSave = async () => {
    const validItems = draftItems.filter((item) => item.name.trim().length > 0);
    if (validItems.length === 0) {
      onNotify('error', 'Agrega al menos un producto con nombre antes de guardar.');
      return;
    }

    setIsSaving(true);
    try {
      const invoice: SavedInvoice = {
        id: crypto.randomUUID(),
        supplier: supplier.trim() || 'Proveedor general',
        invoiceDate: invoiceDate.trim() || new Date().toISOString().slice(0, 10),
        scannedAt: new Date().toISOString(),
        invoiceTotal: parsedDeclaredTotal || calculatedTotal,
        calculatedTotal,
        itemCount: validItems.length,
        items: validItems,
      };
      const result = await onSaveInvoice(invoice);
      onNotify(
        'success',
        `Factura guardada: ${result.createdCount} nuevos, ${result.updatedCount} actualizados en el catálogo.`
      );
      handleDiscard();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo guardar la factura.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isReviewing) {
    return (
      <div className="space-y-5 pb-28 md:pb-10">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Revisión de Factura
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Verifica nombres, costos, categorías y precios sugeridos antes de guardar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {previewUrl && (
              <button
                type="button"
                onClick={() => setShowImageModal(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-200 dark:hover:bg-slate-800/70 whitespace-nowrap shrink-0"
              >
                <Eye className="h-4 w-4" />
                Ver Foto
              </button>
            )}
            <button
              type="button"
              onClick={handleDiscard}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:text-rose-600 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-400 dark:hover:text-rose-400 whitespace-nowrap shrink-0"
            >
              <X className="h-4 w-4" />
              Descartar
            </button>
          </div>
        </div>

        {/* Invoice Metadata + Totals Comparison */}
        <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F] md:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Proveedor / Tienda
            </label>
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="Ej. Distribuidora Central"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Fecha
            </label>
            <input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Total Impreso ({settings.currencySymbol})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={declaredTotal}
              onChange={(e) => setDeclaredTotal(e.target.value)}
              placeholder="0.00"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
            />
          </div>
          <div className="flex flex-col justify-between rounded-xl bg-slate-50 p-3 dark:bg-[#161D2B]">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Suma de Ítems
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-lg font-bold text-slate-900 dark:text-slate-50 font-mono-num">
                {formatMoney(calculatedTotal, settings.currencySymbol)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {draftItems.length} ítem{draftItems.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        {/* Total mismatch alert */}
        {parsedDeclaredTotal > 0 && Math.abs(totalDifference) >= 0.01 && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="font-semibold">Diferencia de totales detectada:</span> la suma de los ítems (
              <span className="font-mono-num">{formatMoney(calculatedTotal, settings.currencySymbol)}</span>) difiere en{' '}
              <span className="font-mono-num font-semibold">
                {totalDifference > 0 ? '+' : ''}
                {formatMoney(totalDifference, settings.currencySymbol)}
              </span>{' '}
              respecto al total impreso (
              <span className="font-mono-num">{formatMoney(parsedDeclaredTotal, settings.currencySymbol)}</span>). Revisa cantidades, impuestos o descuentos.
            </div>
          </div>
        )}

        {parsedDeclaredTotal > 0 && Math.abs(totalDifference) < 0.01 && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>La suma de ítems coincide exactamente con el total de la factura.</span>
          </div>
        )}

        {/* Datalist for quick category selection */}
        <datalist id="margenpro-categories">
          {categoryOptions.map((cat) => (
            <option key={cat} value={cat} />
          ))}
        </datalist>

        {/* Desktop Table View */}
        <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F141F] lg:block">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-[#131926] dark:text-slate-400">
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-3 py-3">Categoría</th>
                  <th className="w-24 px-3 py-3 text-right">Cant.</th>
                  <th className="w-32 px-3 py-3 text-right">Costo Unit.</th>
                  <th className="w-32 px-3 py-3 text-right">Subtotal</th>
                  <th className="w-24 px-3 py-3 text-right">Margen %</th>
                  <th className="w-36 px-3 py-3 text-right">P. Venta Sug.</th>
                  <th className="w-14 px-3 py-3 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {draftItems.map((item) => {
                  const effectiveMargin = getEffectiveMargin(
                    item.suggestedCategory,
                    settings,
                    item.manualMargin
                  );
                  const suggestedPrice = calculateSuggestedPrice(item.unitPrice, effectiveMargin);
                  const existingMatch = catalogByNormalizedName.get(normalizeText(item.name));
                  const variation = existingMatch
                    ? calculateCostVariation(item.unitPrice, existingMatch.unitCost)
                    : null;

                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-2.5 align-top">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => updateDraftItem(item.id, { name: e.target.value })}
                          placeholder="Nombre del producto"
                          className="min-h-[40px] w-full rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 focus:bg-slate-50 dark:text-slate-100 dark:focus:bg-[#161D2B]"
                        />
                        {existingMatch && (
                          <div className="mt-1 flex items-center gap-2 px-2 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              En catálogo: <span className="font-mono-num">{formatMoney(existingMatch.unitCost, settings.currencySymbol)}</span>
                            </span>
                            {variation && (
                              <span
                                className={`inline-flex items-center gap-1 font-mono-num font-medium ${
                                  variation.diff > 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {variation.diff > 0 ? (
                                  <TrendingUp className="h-3 w-3" />
                                ) : (
                                  <TrendingDown className="h-3 w-3" />
                                )}
                                {variation.percent > 0 ? '+' : ''}
                                {variation.percent}%
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="text"
                          list="margenpro-categories"
                          value={item.suggestedCategory}
                          onChange={(e) => updateDraftItem(item.id, { suggestedCategory: e.target.value })}
                          className="min-h-[40px] w-36 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-800 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-200"
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={item.quantity}
                          onChange={(e) =>
                            updateDraftItem(
                              item.id,
                              { quantity: Math.max(0, parseFloat(e.target.value) || 0) },
                              'fromQtyOrUnit'
                            )
                          }
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.unitPrice}
                          onChange={(e) =>
                            updateDraftItem(
                              item.id,
                              { unitPrice: Math.max(0, parseFloat(e.target.value) || 0) },
                              'fromQtyOrUnit'
                            )
                          }
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.subtotal}
                          onChange={(e) =>
                            updateDraftItem(
                              item.id,
                              { subtotal: Math.max(0, parseFloat(e.target.value) || 0) },
                              'fromSubtotal'
                            )
                          }
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                        />
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="number"
                          step="0.5"
                          value={item.manualMargin !== null ? item.manualMargin : effectiveMargin}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraftItem(item.id, {
                              manualMargin: val === '' ? null : parseFloat(val) || 0,
                            });
                          }}
                          className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                        />
                      </td>
                      <td className="px-3 py-3.5 text-right align-top">
                        <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono-num">
                          {formatMoney(suggestedPrice, settings.currencySymbol)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          +{formatMoney(suggestedPrice - item.unitPrice, settings.currencySymbol)}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center align-top">
                        <button
                          type="button"
                          onClick={() => removeDraftItem(item.id)}
                          aria-label="Eliminar ítem"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile Editable List */}
        <div className="space-y-3 lg:hidden">
          {draftItems.map((item, idx) => {
            const effectiveMargin = getEffectiveMargin(
              item.suggestedCategory,
              settings,
              item.manualMargin
            );
            const suggestedPrice = calculateSuggestedPrice(item.unitPrice, effectiveMargin);
            const existingMatch = catalogByNormalizedName.get(normalizeText(item.name));
            const variation = existingMatch
              ? calculateCostVariation(item.unitPrice, existingMatch.unitCost)
              : null;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F]"
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="mb-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>Ítem {idx + 1}</span>
                      {existingMatch && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Previo <span className="font-mono-num">{formatMoney(existingMatch.unitCost, settings.currencySymbol)}</span>
                          </span>
                        </>
                      )}
                      {variation && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono-num font-semibold ${
                              variation.diff > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {variation.percent > 0 ? '+' : ''}
                            {variation.percent}%
                          </span>
                        </>
                      )}
                    </div>
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => updateDraftItem(item.id, { name: e.target.value })}
                      placeholder="Nombre del producto"
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeDraftItem(item.id)}
                    aria-label="Eliminar ítem"
                    className="mt-5 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      Categoría
                    </label>
                    <input
                      type="text"
                      list="margenpro-categories"
                      value={item.suggestedCategory}
                      onChange={(e) => updateDraftItem(item.id, { suggestedCategory: e.target.value })}
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      Cantidad
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={item.quantity}
                      onChange={(e) =>
                        updateDraftItem(
                          item.id,
                          { quantity: Math.max(0, parseFloat(e.target.value) || 0) },
                          'fromQtyOrUnit'
                        )
                      }
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      Costo Unitario
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={item.unitPrice}
                      onChange={(e) =>
                        updateDraftItem(
                          item.id,
                          { unitPrice: Math.max(0, parseFloat(e.target.value) || 0) },
                          'fromQtyOrUnit'
                        )
                      }
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      Subtotal
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={item.subtotal}
                      onChange={(e) =>
                        updateDraftItem(
                          item.id,
                          { subtotal: Math.max(0, parseFloat(e.target.value) || 0) },
                          'fromSubtotal'
                        )
                      }
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                    />
                  </div>
                </div>

                {/* Margin & Suggested Sale Price Footer */}
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">Margen %</span>
                    <input
                      type="number"
                      step="0.5"
                      value={item.manualMargin !== null ? item.manualMargin : effectiveMargin}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateDraftItem(item.id, {
                          manualMargin: val === '' ? null : parseFloat(val) || 0,
                        });
                      }}
                      className="min-h-[40px] w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                    />
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      P. Venta Sugerido
                    </div>
                    <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono-num">
                      {formatMoney(suggestedPrice, settings.currencySymbol)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add item & Save action bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={addEmptyDraftItem}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-200 dark:hover:bg-slate-800/70 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Agregar ítem
          </button>

          <button
            type="button"
            disabled={isSaving || draftItems.length === 0}
            onClick={handleConfirmSave}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Guardar en Catálogo ({draftItems.filter((i) => i.name.trim()).length})
          </button>
        </div>

        {/* Image Preview Modal */}
        {showImageModal && previewUrl && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
            onClick={() => setShowImageModal(false)}
          >
            <div
              className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-950"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowImageModal(false)}
                aria-label="Cerrar vista previa"
                className="absolute top-3 right-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={previewUrl}
                alt="Factura escaneada"
                className="max-h-[85vh] w-auto object-contain"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {/* API Key warning if neither user key nor server key exists */}
      {!hasApiKeyAvailable && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">Falta configurar la Gemini API Key</p>
              <p className="mt-0.5 text-xs text-amber-700/90 dark:text-amber-300/90">
                Ingresa tu clave en Ajustes para habilitar el escaneo automático de facturas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateToSettings}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 whitespace-nowrap shrink-0"
          >
            Ir a Ajustes
          </button>
        </div>
      )}

      {/* Main Scan Card */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0F141F] md:p-10"
      >
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {isScanning ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            {previewUrl && (
              <div className="mb-5 h-32 w-24 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                <img
                  src={previewUrl}
                  alt="Procesando factura"
                  className="h-full w-full object-cover opacity-80"
                />
              </div>
            )}
            <Loader2 className="h-9 w-9 animate-spin text-blue-600 dark:text-blue-400" />
            <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-50">
              Extrayendo productos de la factura
            </h2>
            <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
              Identificando nombres, cantidades, costos unitarios y categorías sugeridas...
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-xl text-center">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 sm:text-3xl [text-wrap:balance]">
              Escanea tu factura y actualiza precios al instante
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Toma una foto del comprobante o sube una imagen. Detectamos cada producto, calculamos tu precio de venta sugerido según tus márgenes y actualizamos tu catálogo local.
            </p>

            {/* Primary Capture Actions */}
            <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap"
              >
                <Camera className="h-5 w-5" />
                Tomar Foto
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ImagePlus className="h-5 w-5" />
                Subir Imagen
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              <span>También puedes arrastrar una imagen aquí o pegarla con Ctrl+V</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={startManualInvoice}
                className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Ingreso manual
              </button>
            </div>
          </div>
        )}

        {scanError && (
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-left text-sm text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <p className="font-medium">{scanError}</p>
            </div>
          </div>
        )}
      </div>

      {/* Quick Context Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Productos en catálogo</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 font-mono-num">
            {products.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Margen general por defecto</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 font-mono-num">
            {settings.defaultMargin}%
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F]">
          <div className="text-xs text-slate-500 dark:text-slate-400">Categorías configuradas</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-50 font-mono-num">
            {Object.keys(settings.categoryMargins).length}
          </div>
        </div>
      </div>
    </div>
  );
};
