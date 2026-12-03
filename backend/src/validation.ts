import { SUPPLIER_MODES, type SearchInput, type SupplierMode, type SupplierModes } from './types';

export type ValidationResult =
  | { ok: true; input: SearchInput; searchId?: string }
  | { ok: false; errors: string[] };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** True for real calendar dates in YYYY-MM-DD form (rejects 2025-02-31). */
export function isValidDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseModes(raw: unknown, errors: string[]): SupplierModes | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    errors.push('supplierModes must be an object like { "A": "delay", "B": "normal" }');
    return undefined;
  }
  const out: SupplierModes = {};
  for (const key of ['A', 'B'] as const) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (typeof v === 'string' && (SUPPLIER_MODES as readonly string[]).includes(v)) out[key] = v as SupplierMode;
    else errors.push(`supplierModes.${key} must be one of: ${SUPPLIER_MODES.join(', ')}`);
  }
  return out;
}

export function validateSearchBody(body: unknown): ValidationResult {
  const errors: string[] = [];
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  const city = typeof b.city === 'string' ? b.city.trim() : '';
  if (!city) errors.push('city is required');
  else if (city.length > 100) errors.push('city must be at most 100 characters');

  const inOk = isValidDate(b.checkIn);
  const outOk = isValidDate(b.checkOut);
  if (!inOk) errors.push('checkIn must be a valid date in YYYY-MM-DD format');
  if (!outOk) errors.push('checkOut must be a valid date in YYYY-MM-DD format');
  if (inOk && outOk && (b.checkOut as string) <= (b.checkIn as string)) {
    errors.push('checkOut must be after checkIn');
  }

  let searchId: string | undefined;
  if (b.searchId !== undefined) {
    if (typeof b.searchId === 'string' && ID_RE.test(b.searchId)) searchId = b.searchId;
    else errors.push('searchId must be 8-64 characters: letters, digits, "_" or "-"');
  }

  const supplierModes = parseModes(b.supplierModes, errors);
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    searchId,
    input: { city, checkIn: b.checkIn as string, checkOut: b.checkOut as string, supplierModes },
  };
}
