import {
  AppSettings,
  BackupPayload,
  CatalogProduct,
  SavedInvoice,
} from '../types';
import {
  calculateSuggestedPrice,
  findCategoryKey,
  getEffectiveMargin,
  normalizeText,
} from './pricing';

const DB_NAME = 'margenpro_local_db';
const DB_VERSION = 1;
const STORE_PRODUCTS = 'products';
const STORE_INVOICES = 'invoices';
const STORE_META = 'meta';

const LS_SETTINGS_KEY = 'margenpro_settings';
const LS_THEME_KEY = 'margenpro_theme';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: '',
  defaultMargin: 30,
  categoryMargins: {
    Abarrotes: 28,
    Bebidas: 35,
    Lácteos: 25,
    Limpieza: 40,
    Snacks: 45,
    Ferretería: 38,
  },
  theme: 'dark',
  currencySymbol: '$',
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_INVOICES)) {
        db.createObjectStore(STORE_INVOICES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function putManyInStore<T>(storeName: string, items: T[], clearFirst = false): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (clearFirst) {
      store.clear();
    }
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function loadSettingsSync(): AppSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    const themeRaw = localStorage.getItem(LS_THEME_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        theme: themeRaw === 'light' ? 'light' : 'dark',
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      defaultMargin:
        typeof parsed.defaultMargin === 'number' && Number.isFinite(parsed.defaultMargin)
          ? parsed.defaultMargin
          : DEFAULT_SETTINGS.defaultMargin,
      categoryMargins:
        parsed.categoryMargins && typeof parsed.categoryMargins === 'object'
          ? parsed.categoryMargins
          : { ...DEFAULT_SETTINGS.categoryMargins },
      theme: parsed.theme === 'light' || themeRaw === 'light' ? 'light' : 'dark',
      currencySymbol: typeof parsed.currencySymbol === 'string' && parsed.currencySymbol ? parsed.currencySymbol : '$',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function applyThemeToDocument(theme: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return;
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  try {
    window.MargenProAndroid?.setTheme?.(theme === 'dark');
  } catch {
    // ignore native bridge errors
  }
  try {
    localStorage.setItem(LS_THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  applyThemeToDocument(settings.theme);
  try {
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
  try {
    await putManyInStore(STORE_META, [{ key: 'settings', value: settings }]);
  } catch {
    // fallback already saved in localStorage
  }
}

export async function loadAppState(): Promise<{
  products: CatalogProduct[];
  invoices: SavedInvoice[];
  settings: AppSettings;
}> {
  const settings = loadSettingsSync();
  applyThemeToDocument(settings.theme);
  try {
    const [products, invoices] = await Promise.all([
      getAllFromStore<CatalogProduct>(STORE_PRODUCTS),
      getAllFromStore<SavedInvoice>(STORE_INVOICES),
    ]);
    products.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    invoices.sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
    return { products, invoices, settings };
  } catch {
    return { products: [], invoices: [], settings };
  }
}

export async function saveInvoiceAndUpsertProducts(
  invoice: SavedInvoice,
  existingProducts: CatalogProduct[],
  settings: AppSettings
): Promise<{
  products: CatalogProduct[];
  invoices: SavedInvoice[];
  updatedCount: number;
  createdCount: number;
}> {
  const now = new Date().toISOString();
  const productMap = new Map<string, CatalogProduct>();
  for (const prod of existingProducts) {
    productMap.set(prod.normalizedName, { ...prod });
  }

  let updatedCount = 0;
  let createdCount = 0;

  for (const item of invoice.items) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const norm = normalizeText(cleanName);
    const category = item.suggestedCategory.trim() || 'General';
    const existing = productMap.get(norm);

    if (existing) {
      const effectiveMargin = getEffectiveMargin(
        category,
        settings,
        item.manualMargin !== null ? item.manualMargin : existing.customMargin
      );
      const previousCost =
        Math.abs(existing.unitCost - item.unitPrice) >= 0.005
          ? existing.unitCost
          : existing.previousCost;

      const updated: CatalogProduct = {
        ...existing,
        name: cleanName,
        category,
        unitCost: Number(item.unitPrice.toFixed(2)),
        previousCost,
        lastQuantity: item.quantity,
        customMargin: item.manualMargin !== null ? item.manualMargin : existing.customMargin,
        marginPercent: effectiveMargin,
        suggestedPrice: calculateSuggestedPrice(item.unitPrice, effectiveMargin),
        supplier: invoice.supplier || existing.supplier,
        updatedAt: now,
      };
      productMap.set(norm, updated);
      updatedCount++;
    } else {
      const effectiveMargin = getEffectiveMargin(category, settings, item.manualMargin);
      const created: CatalogProduct = {
        id: crypto.randomUUID(),
        normalizedName: norm,
        name: cleanName,
        category,
        unitCost: Number(item.unitPrice.toFixed(2)),
        previousCost: null,
        lastQuantity: item.quantity,
        marginPercent: effectiveMargin,
        customMargin: item.manualMargin,
        suggestedPrice: calculateSuggestedPrice(item.unitPrice, effectiveMargin),
        supplier: invoice.supplier || '',
        updatedAt: now,
        createdAt: now,
      };
      productMap.set(norm, created);
      createdCount++;
    }
  }

  const nextProducts = Array.from(productMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

  await putManyInStore(STORE_PRODUCTS, nextProducts, true);
  await putManyInStore(STORE_INVOICES, [invoice], false);

  const allInvoices = await getAllFromStore<SavedInvoice>(STORE_INVOICES);
  allInvoices.sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));

  return {
    products: nextProducts,
    invoices: allInvoices,
    updatedCount,
    createdCount,
  };
}

export async function updateSingleProduct(
  product: CatalogProduct,
  allProducts: CatalogProduct[]
): Promise<CatalogProduct[]> {
  const now = new Date().toISOString();
  const normalizedName = normalizeText(product.name);
  const updated: CatalogProduct = {
    ...product,
    normalizedName,
    updatedAt: now,
  };
  await putManyInStore(STORE_PRODUCTS, [updated], false);
  return allProducts
    .map((p) => (p.id === updated.id ? updated : p))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function removeProduct(id: string, allProducts: CatalogProduct[]): Promise<CatalogProduct[]> {
  await deleteFromStore(STORE_PRODUCTS, id);
  return allProducts.filter((p) => p.id !== id);
}

export async function removeInvoice(id: string, allInvoices: SavedInvoice[]): Promise<SavedInvoice[]> {
  await deleteFromStore(STORE_INVOICES, id);
  return allInvoices.filter((inv) => inv.id !== id);
}

export async function recalculateCategoryMarginInDb(
  category: string,
  newMargin: number,
  allProducts: CatalogProduct[],
  settings: AppSettings
): Promise<{ products: CatalogProduct[]; settings: AppSettings; affectedCount: number }> {
  const existingKey = findCategoryKey(category, settings.categoryMargins);
  const targetKey = existingKey || category.trim();

  const nextSettings: AppSettings = {
    ...settings,
    categoryMargins: {
      ...settings.categoryMargins,
      [targetKey]: newMargin,
    },
  };
  await saveSettings(nextSettings);

  const targetNorm = normalizeText(category);
  const now = new Date().toISOString();
  let affectedCount = 0;

  const nextProducts = allProducts.map((product) => {
    if (normalizeText(product.category) !== targetNorm) {
      return product;
    }
    affectedCount++;
    return {
      ...product,
      customMargin: null,
      marginPercent: newMargin,
      suggestedPrice: calculateSuggestedPrice(product.unitCost, newMargin),
      updatedAt: now,
    };
  });

  await putManyInStore(STORE_PRODUCTS, nextProducts, true);

  return {
    products: nextProducts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    settings: nextSettings,
    affectedCount,
  };
}

export async function recalculateAllDefaultProductsInDb(
  newDefaultMargin: number,
  allProducts: CatalogProduct[],
  settings: AppSettings
): Promise<{ products: CatalogProduct[]; settings: AppSettings }> {
  const nextSettings: AppSettings = {
    ...settings,
    defaultMargin: newDefaultMargin,
  };
  await saveSettings(nextSettings);

  const now = new Date().toISOString();
  const nextProducts = allProducts.map((product) => {
    const hasCategoryRule = findCategoryKey(product.category, nextSettings.categoryMargins) !== undefined;
    if (hasCategoryRule || product.customMargin !== null) {
      return product;
    }
    return {
      ...product,
      marginPercent: newDefaultMargin,
      suggestedPrice: calculateSuggestedPrice(product.unitCost, newDefaultMargin),
      updatedAt: now,
    };
  });

  await putManyInStore(STORE_PRODUCTS, nextProducts, true);
  return { products: nextProducts, settings: nextSettings };
}

export async function restoreFromBackup(
  payload: BackupPayload,
  currentSettings: AppSettings
): Promise<{
  products: CatalogProduct[];
  invoices: SavedInvoice[];
  settings: AppSettings;
}> {
  const mergedSettings: AppSettings = {
    ...currentSettings,
    ...payload.settings,
    geminiApiKey: currentSettings.geminiApiKey,
  };

  await saveSettings(mergedSettings);
  await putManyInStore(STORE_PRODUCTS, payload.products, true);
  await putManyInStore(STORE_INVOICES, payload.invoices, true);

  const products = [...payload.products].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const invoices = [...payload.invoices].sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));

  return { products, invoices, settings: mergedSettings };
}

export async function clearAllCatalogData(): Promise<void> {
  await putManyInStore(STORE_PRODUCTS, [], true);
  await putManyInStore(STORE_INVOICES, [], true);
}
