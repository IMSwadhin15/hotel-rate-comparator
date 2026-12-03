import type { Hotel } from '../types';

/**
 * Pure picking logic (also used inside the workflow, so it must stay deterministic and import-free).
 * Cheapest price wins; on equal price Supplier A wins; then hotelId as a final stable tie-break.
 */
export function pickCheapest(hotels: Hotel[]): Hotel | undefined {
  let best: Hotel | undefined;
  for (const h of hotels) {
    if (!best || isBetter(h, best)) best = h;
  }
  return best;
}

function isBetter(a: Hotel, b: Hotel): boolean {
  if (a.price !== b.price) return a.price < b.price;
  if (a.supplier !== b.supplier) return a.supplier === 'A';
  return a.hotelId < b.hotelId;
}
