// Shared types. Imported by the workflow bundle, so this file must stay free of Node/Express imports.

export type SupplierName = 'A' | 'B';

export const SUPPLIER_MODES = ['normal', 'delay', 'timeout', 'empty', 'error'] as const;
export type SupplierMode = (typeof SUPPLIER_MODES)[number];

/** Optional per-supplier mock behaviour, forwarded to the mock supplier as `?mode=`. */
export interface SupplierModes {
  A?: SupplierMode;
  B?: SupplierMode;
}

export interface SearchInput {
  city: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  supplierModes?: SupplierModes;
}

/** Raw hotel as returned by a supplier API. */
export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
}

/** Hotel after normalisation (supplier name added). */
export interface Hotel extends SupplierHotel {
  supplier: SupplierName;
}

export interface SupplierRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  mode?: SupplierMode;
}

export type SearchResult =
  | { status: 'SUCCESS'; hotel: Hotel }
  | { status: 'NO_HOTELS'; message: string }
  | { status: 'ERROR'; message: string }
  | { status: 'CANCELLED'; message: string };

export const TASK_QUEUE = 'hotel-search';
