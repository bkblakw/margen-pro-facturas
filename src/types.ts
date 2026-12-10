export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  geminiApiKey: string;
  defaultMargin: number;
  categoryMargins: Record<string, number>;
  theme: ThemeMode;
  currencySymbol: string;
}

export interface InvoiceDraftItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  suggestedCategory: string;
  manualMargin: number | null;
}

export interface ScannedInvoiceResult {
  supplier: string;
  invoiceDate: string;
  invoiceTotal: number;
  items: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    suggestedCategory: string;
  }>;
}

export interface CatalogProduct {
  id: string;
  normalizedName: string;
  name: string;
  category: string;
  unitCost: number;
  previousCost: number | null;
  lastQuantity: number;
  marginPercent: number;
  customMargin: number | null;
  suggestedPrice: number;
  supplier: string;
  updatedAt: string;
  createdAt: string;
}

export interface SavedInvoice {
  id: string;
  supplier: string;
  invoiceDate: string;
  scannedAt: string;
  invoiceTotal: number;
  calculatedTotal: number;
  itemCount: number;
  items: InvoiceDraftItem[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  settings: Omit<AppSettings, 'geminiApiKey'>;
  products: CatalogProduct[];
  invoices: SavedInvoice[];
}
