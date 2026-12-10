import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Receipt, Trash2 } from 'lucide-react';
import { AppSettings, SavedInvoice } from '../types';
import { formatMoney, formatShortDate } from '../lib/pricing';

interface HistoryViewProps {
  invoices: SavedInvoice[];
  settings: AppSettings;
  onDeleteInvoice: (id: string) => Promise<void>;
  onGoToScanner: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  invoices,
  settings,
  onDeleteInvoice,
  onGoToScanner,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (invoices.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-[#0F141F]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-[#161D2B] dark:text-slate-400">
          <Receipt className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-50">
          Sin facturas registradas
        </h2>
        <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
          Aquí verás el historial de compras guardadas con sus ítems, totales y fechas.
        </p>
        <button
          type="button"
          onClick={onGoToScanner}
          className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
        >
          Escanear Factura
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24 md:pb-8">
      {invoices.map((inv) => {
        const isExpanded = expandedId === inv.id;
        const diff = Number((inv.calculatedTotal - inv.invoiceTotal).toFixed(2));
        const hasDiff = inv.invoiceTotal > 0 && Math.abs(diff) >= 0.01;

        return (
          <div
            key={inv.id}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F141F]"
          >
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : inv.id)}
              className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                  {inv.supplier || 'Proveedor general'}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{formatShortDate(inv.invoiceDate || inv.scannedAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{inv.itemCount} productos</span>
                  {hasDiff && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                        <AlertTriangle className="h-3 w-3" />
                        Dif. {diff > 0 ? '+' : ''}
                        {formatMoney(diff, settings.currencySymbol)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <div className="text-base font-bold text-slate-900 dark:text-slate-50 font-mono-num">
                    {formatMoney(inv.calculatedTotal, settings.currencySymbol)}
                  </div>
                  {hasDiff && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                      Impreso {formatMoney(inv.invoiceTotal, settings.currencySymbol)}
                    </div>
                  )}
                </div>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </div>
            </button>

            {isExpanded && (
              <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3 dark:border-slate-800 dark:bg-[#131926]/60">
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {inv.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {item.suggestedCategory} · <span className="font-mono-num">{item.quantity} × {formatMoney(item.unitPrice, settings.currencySymbol)}</span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-semibold text-slate-900 dark:text-slate-100 font-mono-num">
                        {formatMoney(item.subtotal, settings.currencySymbol)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex justify-end border-t border-slate-200/70 pt-3 dark:border-slate-800">
                  {confirmDeleteId === inv.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteInvoice(inv.id);
                        setConfirmDeleteId(null);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Confirmar borrar registro
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(inv.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Eliminar factura del historial
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
