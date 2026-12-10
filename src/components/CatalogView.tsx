import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Package,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { AppSettings, CatalogProduct } from '../types';
import {
  calculateCostVariation,
  calculateSuggestedPrice,
  formatMoney,
  formatShortDate,
  getEffectiveMargin,
  normalizeText,
} from '../lib/pricing';
import { exportCatalogToCSV } from '../lib/export';

interface CatalogViewProps {
  products: CatalogProduct[];
  settings: AppSettings;
  onRecalculateCategory: (category: string, newMargin: number) => Promise<number>;
  onUpdateProduct: (product: CatalogProduct) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onGoToScanner: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  products,
  settings,
  onRecalculateCategory,
  onUpdateProduct,
  onDeleteProduct,
  onGoToScanner,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'price_desc' | 'margin_desc'>('updated');

  // Category bulk margin adjuster state
  const [bulkCategory, setBulkCategory] = useState<string>('');
  const [bulkMarginInput, setBulkMarginInput] = useState<string>('');
  const [isRecalculating, setIsRecalculating] = useState(false);

  // Edit modal / bottom sheet state
  const [editingProduct, setEditingProduct] = useState<CatalogProduct | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editMargin, setEditMargin] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const cat = p.category.trim() || 'General';
      const norm = normalizeText(cat);
      if (!map.has(norm)) map.set(norm, cat);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [products]);

  const activeBulkCategory = useMemo(() => {
    if (selectedCategory !== 'Todas') return selectedCategory;
    if (bulkCategory && categories.includes(bulkCategory)) return bulkCategory;
    return categories[0] || '';
  }, [selectedCategory, bulkCategory, categories]);

  const activeBulkMarginDefault = useMemo(() => {
    if (!activeBulkCategory) return settings.defaultMargin;
    return getEffectiveMargin(activeBulkCategory, settings);
  }, [activeBulkCategory, settings]);

  const filteredProducts = useMemo(() => {
    const q = normalizeText(searchQuery);
    const catNorm = selectedCategory === 'Todas' ? null : normalizeText(selectedCategory);

    const list = products.filter((p) => {
      if (catNorm && normalizeText(p.category) !== catNorm) return false;
      if (!q) return true;
      return (
        p.normalizedName.includes(q) ||
        normalizeText(p.category).includes(q) ||
        normalizeText(p.supplier || '').includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'name') {
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => b.suggestedPrice - a.suggestedPrice);
    } else if (sortBy === 'margin_desc') {
      sorted.sort((a, b) => b.marginPercent - a.marginPercent);
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [products, searchQuery, selectedCategory, sortBy]);

  const summary = useMemo(() => {
    if (filteredProducts.length === 0) {
      return { avgMargin: 0, totalCost: 0, totalSuggested: 0 };
    }
    const totalCost = filteredProducts.reduce((s, p) => s + p.unitCost, 0);
    const totalSuggested = filteredProducts.reduce((s, p) => s + p.suggestedPrice, 0);
    const avgMargin =
      filteredProducts.reduce((s, p) => s + p.marginPercent, 0) / filteredProducts.length;
    return {
      avgMargin: Number(avgMargin.toFixed(1)),
      totalCost: Number(totalCost.toFixed(2)),
      totalSuggested: Number(totalSuggested.toFixed(2)),
    };
  }, [filteredProducts]);

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    if (cat !== 'Todas') {
      setBulkCategory(cat);
      setBulkMarginInput(String(getEffectiveMargin(cat, settings)));
    }
  };

  const handleBulkRecalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBulkCategory) return;
    const raw = bulkMarginInput !== '' ? bulkMarginInput : String(activeBulkMarginDefault);
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onNotify('error', 'Ingresa un porcentaje de ganancia válido.');
      return;
    }

    setIsRecalculating(true);
    try {
      const affected = await onRecalculateCategory(activeBulkCategory, parsed);
      onNotify(
        'success',
        `Margen de ${activeBulkCategory} actualizado al ${parsed}% (${affected} producto${affected === 1 ? '' : 's'} recalculado${affected === 1 ? '' : 's'}).`
      );
      setBulkMarginInput('');
    } catch {
      onNotify('error', 'No se pudo recalcular la categoría.');
    } finally {
      setIsRecalculating(false);
    }
  };

  const openEditSheet = (product: CatalogProduct) => {
    setEditingProduct(product);
    setEditName(product.name);
    setEditCategory(product.category);
    setEditCost(String(product.unitCost));
    setEditMargin(String(product.marginPercent));
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const cleanName = editName.trim();
    const cleanCat = editCategory.trim() || 'General';
    const nextCost = Math.max(0, parseFloat(editCost) || 0);
    const nextMargin = Math.max(0, parseFloat(editMargin) || 0);

    if (!cleanName) {
      onNotify('error', 'El nombre del producto no puede estar vacío.');
      return;
    }

    const previousCost =
      Math.abs(editingProduct.unitCost - nextCost) >= 0.005
        ? editingProduct.unitCost
        : editingProduct.previousCost;

    const categoryDefault = getEffectiveMargin(cleanCat, settings);
    const customMargin = Math.abs(nextMargin - categoryDefault) >= 0.01 ? nextMargin : null;

    const updated: CatalogProduct = {
      ...editingProduct,
      name: cleanName,
      category: cleanCat,
      unitCost: Number(nextCost.toFixed(2)),
      previousCost,
      marginPercent: nextMargin,
      customMargin,
      suggestedPrice: calculateSuggestedPrice(nextCost, nextMargin),
    };

    await onUpdateProduct(updated);
    setEditingProduct(null);
    onNotify('success', 'Producto actualizado.');
  };

  const handleDeleteConfirm = async (id: string) => {
    await onDeleteProduct(id);
    setConfirmDeleteId(null);
    setEditingProduct(null);
    onNotify('info', 'Producto eliminado del catálogo.');
  };

  if (products.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-[#0F141F]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-[#161D2B] dark:text-slate-400">
          <Package className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-50">
          Tu catálogo está vacío
        </h2>
        <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
          Cuando escanees y guardes tu primera factura, tus productos, costos y precios de venta sugeridos aparecerán aquí.
        </p>
        <button
          type="button"
          onClick={onGoToScanner}
          className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
        >
          Escanear Primera Factura
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24 md:pb-8">
      {/* Search + Export Action Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar producto, categoría o proveedor..."
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pr-10 pl-10 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-100"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Ordenar catálogo"
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-200"
          >
            <option value="updated">Más recientes</option>
            <option value="name">Nombre A–Z</option>
            <option value="price_desc">Mayor precio</option>
            <option value="margin_desc">Mayor margen</option>
          </select>

          <button
            type="button"
            onClick={() => {
              exportCatalogToCSV(filteredProducts, settings.currencySymbol);
              onNotify('success', `Exportados ${filteredProducts.length} productos a CSV para Excel.`);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-200 dark:hover:bg-slate-800/70 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => handleSelectCategory('Todas')}
          className={`min-h-[40px] rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
            selectedCategory === 'Todas'
              ? 'bg-blue-600 text-white dark:bg-blue-500'
              : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Todas ({products.length})
        </button>
        {categories.map((cat) => {
          const count = products.filter((p) => normalizeText(p.category) === normalizeText(cat)).length;
          const active = normalizeText(selectedCategory) === normalizeText(cat);
          return (
            <button
              key={cat}
              type="button"
              onClick={() => handleSelectCategory(cat)}
              className={`min-h-[40px] rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-600 text-white dark:bg-blue-500'
                  : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Instant Category Margin Recalculator */}
      {activeBulkCategory && (
        <form
          onSubmit={handleBulkRecalculate}
          className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F141F] md:flex-row md:items-center"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              Ajuste masivo de ganancia
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            {selectedCategory === 'Todas' ? (
              <select
                value={activeBulkCategory}
                onChange={(e) => {
                  setBulkCategory(e.target.value);
                  setBulkMarginInput(String(getEffectiveMargin(e.target.value, settings)));
                }}
                aria-label="Seleccionar categoría a recalcular"
                className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm font-medium text-slate-800 outline-none dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                {activeBulkCategory}
              </span>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Actual: <span className="font-mono-num">{activeBulkMarginDefault}%</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-28">
              <input
                type="number"
                step="0.5"
                min="0"
                placeholder={String(activeBulkMarginDefault)}
                value={bulkMarginInput}
                onChange={(e) => setBulkMarginInput(e.target.value)}
                aria-label="Nuevo margen de ganancia porcentual"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-7 pl-3 text-right text-sm font-semibold text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
              />
              <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400 font-mono-num">
                %
              </span>
            </div>
            <button
              type="submit"
              disabled={isRecalculating}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${isRecalculating ? 'animate-spin' : ''}`} />
              Recalcular
            </button>
          </div>
        </form>
      )}

      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Mostrando <strong className="font-mono-num text-slate-900 dark:text-slate-200">{filteredProducts.length}</strong> producto{filteredProducts.length === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-4">
          <span>
            Margen prom.:{' '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-200">
              {summary.avgMargin}%
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Suma costos:{' '}
            <strong className="font-mono-num text-slate-900 dark:text-slate-200">
              {formatMoney(summary.totalCost, settings.currencySymbol)}
            </strong>
          </span>
        </div>
      </div>

      {/* Empty Search Result */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#0F141F] dark:text-slate-400">
          No hay productos que coincidan con "{searchQuery}".
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F141F] lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-[#131926] dark:text-slate-400">
                  <th className="px-4 py-3">Producto</th>
                  <th className="w-32 px-4 py-3 text-right">Costo Ant.</th>
                  <th className="w-36 px-4 py-3 text-right">Costo Actual</th>
                  <th className="w-28 px-4 py-3 text-right">Margen</th>
                  <th className="w-36 px-4 py-3 text-right">Precio Venta</th>
                  <th className="w-24 px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredProducts.map((product) => {
                  const variation = calculateCostVariation(product.unitCost, product.previousCost);
                  const profit = product.suggestedPrice - product.unitCost;

                  return (
                    <tr
                      key={product.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {product.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{product.category}</span>
                          {product.supplier && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{product.supplier}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(product.updatedAt)}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-400 font-mono-num">
                        {product.previousCost !== null
                          ? formatMoney(product.previousCost, settings.currencySymbol)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="font-medium text-slate-900 dark:text-slate-100 font-mono-num">
                          {formatMoney(product.unitCost, settings.currencySymbol)}
                        </div>
                        {variation && (
                          <div
                            className={`mt-0.5 inline-flex items-center justify-end gap-1 text-xs font-mono-num font-medium ${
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
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {product.marginPercent}%
                        {product.customMargin !== null && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            manual
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono-num">
                          {formatMoney(product.suggestedPrice, settings.currencySymbol)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                          +{formatMoney(profit, settings.currencySymbol)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditSheet(product)}
                          aria-label={`Editar ${product.name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile List */}
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F141F] lg:hidden">
            {filteredProducts.map((product) => {
              const variation = calculateCostVariation(product.unitCost, product.previousCost);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => openEditSheet(product)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors active:bg-slate-50 dark:active:bg-slate-800/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {product.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>{product.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        Costo {formatMoney(product.unitCost, settings.currencySymbol)}
                      </span>
                      {variation && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono-num font-medium ${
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
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono-num">
                      {formatMoney(product.suggestedPrice, settings.currencySymbol)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                      +{product.marginPercent}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Edit Product Bottom Sheet (Mobile) / Modal (Desktop) */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setEditingProduct(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F141F] sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                Editar Producto
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Cerrar"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  Nombre
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  Categoría
                </label>
                <input
                  type="text"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                    Costo Unitario ({settings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editCost}
                    onChange={(e) => setEditCost(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">
                    Margen (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editMargin}
                    onChange={(e) => setEditMargin(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-right text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-[#161D2B] dark:text-slate-100 font-mono-num"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 dark:bg-[#161D2B]">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Precio sugerido resultante
                </span>
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono-num">
                  {formatMoney(
                    calculateSuggestedPrice(parseFloat(editCost) || 0, parseFloat(editMargin) || 0),
                    settings.currencySymbol
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                {confirmDeleteId === editingProduct.id ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteConfirm(editingProduct.id)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-sm font-semibold text-white hover:bg-rose-700"
                  >
                    Confirmar eliminar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(editingProduct.id)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-500/30 px-3.5 text-sm font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                    Eliminar
                  </button>
                )}

                <button
                  type="submit"
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
                >
                  Guardar Cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
