import type { DeliveryZone, UnitType } from './types';

export const DELIVERY_ZONES: readonly DeliveryZone[] = [
  'Kileleshwa',
  'Kilimani',
  'Lavington',
] as const;

export const DEFAULT_ZONE_FEES_KES: Record<DeliveryZone, number> = {
  Kileleshwa: 150,
  Kilimani: 150,
  Lavington: 200,
};

export const UNIT_LABELS: Record<UnitType, string> = {
  kg: 'per kg',
  '500g': 'per 500g',
  bunch: 'per bunch',
  piece: 'per piece',
  punnet: 'per punnet',
};

export function formatKes(amount: number): string {
  return `KES ${Number(amount || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
