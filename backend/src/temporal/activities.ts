import { Context } from '@temporalio/activity';
import type { Hotel, SupplierHotel, SupplierName, SupplierRequest } from '../types';

export interface Activities {
  fetchSupplierA(req: SupplierRequest): Promise<Hotel[]>;
  fetchSupplierB(req: SupplierRequest): Promise<Hotel[]>;
}

const HEARTBEAT_MS = 1000;

function isSupplierHotel(x: unknown): x is SupplierHotel {
  if (typeof x !== 'object' || x === null) return false;
  const h = x as Record<string, unknown>;
  return typeof h.hotelId === 'string' && typeof h.name === 'string' && typeof h.price === 'number';
}

/**
 * Calls one mock supplier and returns the normalised hotel list.
 * - Non-2xx responses throw, so Temporal's retry policy applies.
 * - Heartbeats every second and aborts the HTTP call on cancellation, so a
 *   cancelled workflow really stops a slow request.
 */
async function fetchFromSupplier(
  baseUrl: string,
  supplier: SupplierName,
  req: SupplierRequest,
): Promise<Hotel[]> {
  const ctx = Context.current();
  const params = new URLSearchParams({ city: req.city, checkIn: req.checkIn, checkOut: req.checkOut });
  if (req.mode) params.set('mode', req.mode);
  const url = `${baseUrl}/supplier${supplier}/hotels?${params.toString()}`;

  const heartbeat = setInterval(() => ctx.heartbeat(), HEARTBEAT_MS);
  try {
    const res = await fetch(url, { signal: ctx.cancellationSignal });
    if (!res.ok) throw new Error(`Supplier ${supplier} responded with HTTP ${res.status}`);
    const body: unknown = await res.json();
    if (!Array.isArray(body) || !body.every(isSupplierHotel)) {
      throw new Error(`Supplier ${supplier} returned an invalid payload`);
    }
    return body.map((h) => ({ hotelId: h.hotelId, name: h.name, price: h.price, supplier }));
  } finally {
    clearInterval(heartbeat);
  }
}

export function createActivities(supplierBaseUrl: string): Activities {
  return {
    fetchSupplierA: (req) => fetchFromSupplier(supplierBaseUrl, 'A', req),
    fetchSupplierB: (req) => fetchFromSupplier(supplierBaseUrl, 'B', req),
  };
}
