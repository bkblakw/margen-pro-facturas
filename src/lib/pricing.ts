import { AppSettings } from '../types';

export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findCategoryKey(
  category: string,
  categoryMargins: Record<string, number>
): string | undefined {
  const target = normalizeText(category);
  return Object.keys(categoryMargins).find((key) => normalizeText(key) === target);
}

export function getEffectiveMargin(
  category: string,
  settings: AppSettings,
  customMargin?: number | null
): number {
  if (customMargin !== null && customMargin !== undefined && Number.isFinite(customMargin)) {
    return customMargin;
  }
  const matchedKey = findCategoryKey(category, settings.categoryMargins);
  if (matchedKey !== undefined) {
    return settings.categoryMargins[matchedKey];
  }
  return settings.defaultMargin;
}

export function calculateSuggestedPrice(unitCost: number, marginPercent: number): number {
  if (!Number.isFinite(unitCost) || unitCost < 0) return 0;
  const safeMargin = Number.isFinite(marginPercent) ? marginPercent : 0;
  return Number((unitCost * (1 + safeMargin / 100)).toFixed(2));
}

export function calculateCostVariation(
  currentCost: number,
  previousCost: number | null
): { diff: number; percent: number } | null {
  if (previousCost === null || previousCost <= 0) return null;
  const diff = Number((currentCost - previousCost).toFixed(2));
  if (Math.abs(diff) < 0.005) return null;
  const percent = Number(((diff / previousCost) * 100).toFixed(1));
  return { diff, percent };
}

export function formatMoney(amount: number, symbol = '$'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return `${symbol}${formatted}`;
}

export function formatShortDate(isoString: string): string {
  if (!isoString) return 'Sin fecha';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
