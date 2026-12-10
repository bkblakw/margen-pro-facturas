import { AppSettings, BackupPayload, CatalogProduct, SavedInvoice } from '../types';
import { calculateCostVariation } from './pricing';

interface MargenProAndroidBridge {
  shareExportFile?: (filename: string, mimeType: string, content: string) => void;
  setTheme?: (isDark: boolean) => void;
}

declare global {
  interface Window {
    MargenProAndroid?: MargenProAndroidBridge;
  }
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCatalogToCSV(products: CatalogProduct[], currencySymbol = '$'): void {
  const headers = [
    'Producto',
    'Categoría',
    `Costo Unitario (${currencySymbol})`,
    `Costo Anterior (${currencySymbol})`,
    'Variación Costo (%)',
    'Margen (%)',
    `Precio Venta Sugerido (${currencySymbol})`,
    `Ganancia Unitaria (${currencySymbol})`,
    'Último Proveedor',
    'Última Actualización',
  ];

  const rows = products.map((p) => {
    const variation = calculateCostVariation(p.unitCost, p.previousCost);
    const profit = Number((p.suggestedPrice - p.unitCost).toFixed(2));
    return [
      escapeCsvCell(p.name),
      escapeCsvCell(p.category),
      p.unitCost.toFixed(2),
      p.previousCost !== null ? p.previousCost.toFixed(2) : '',
      variation ? `${variation.percent > 0 ? '+' : ''}${variation.percent}%` : '0%',
      p.marginPercent.toFixed(1),
      p.suggestedPrice.toFixed(2),
      profit.toFixed(2),
      escapeCsvCell(p.supplier || ''),
      escapeCsvCell(p.updatedAt.slice(0, 10)),
    ].join(',');
  });

  // UTF-8 BOM so Microsoft Excel reads Spanish accents cleanly
  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `catalogo_margenpro_${dateTag}.csv`;

  if (window.MargenProAndroid?.shareExportFile) {
    window.MargenProAndroid.shareExportFile(filename, 'text/csv', csvContent);
    return;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename);
}

export function exportBackupJSON(
  products: CatalogProduct[],
  invoices: SavedInvoice[],
  settings: AppSettings
): void {
  const { geminiApiKey: _omitKey, ...safeSettings } = settings;
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    products,
    invoices,
  };
  const jsonText = JSON.stringify(payload, null, 2);
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `respaldo_margenpro_${dateTag}.json`;

  if (window.MargenProAndroid?.shareExportFile) {
    window.MargenProAndroid.shareExportFile(filename, 'application/json', jsonText);
    return;
  }

  const blob = new Blob([jsonText], {
    type: 'application/json;charset=utf-8;',
  });
  triggerDownload(blob, filename);
}

export function parseBackupJSON(rawText: string): BackupPayload {
  const parsed = JSON.parse(rawText) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.invoices)) {
    throw new Error('El archivo no tiene el formato válido de respaldo MargenPro.');
  }
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    settings: parsed.settings ?? {
      defaultMargin: 30,
      categoryMargins: {},
      theme: 'dark',
      currencySymbol: '$',
    },
    products: parsed.products,
    invoices: parsed.invoices,
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
