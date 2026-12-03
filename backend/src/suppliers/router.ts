import { Router, type Request, type Response } from 'express';
import { SUPPLIER_MODES, type SupplierHotel, type SupplierMode } from '../types';

export interface SupplierRouterOptions {
  /** Used when a request has no `mode`: "random" or a fixed mode. */
  defaultMode?: string;
  /** Injectable for tests. Returns a number in [0, 1). */
  random?: () => number;
  /** Scale mock delays (tests use a small value). */
  delayScale?: number;
}

const CATALOG: Record<'A' | 'B', string[]> = {
  A: ['Grand Plaza', 'City Comfort Inn', 'Riverside Suites'],
  B: ['Sunrise Hotel', 'Urban Stay', 'The Oakwood'],
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic mock hotels: same city/dates/supplier -> same prices. */
export function buildHotels(supplier: 'A' | 'B', city: string, checkIn: string, checkOut: string): SupplierHotel[] {
  return CATALOG[supplier].map((name, i) => {
    const seed = hash(`${supplier}|${city.toLowerCase()}|${checkIn}|${checkOut}|${i}`);
    const price = 80 + (seed % 22000) / 100; // 80.00 - 299.99
    return { hotelId: `${supplier}-${i + 1}`, name, price: Math.round(price * 100) / 100 };
  });
}

function parseMode(raw: unknown): SupplierMode | undefined | 'invalid' {
  if (raw === undefined || raw === '') return undefined;
  return (SUPPLIER_MODES as readonly string[]).includes(String(raw)) ? (String(raw) as SupplierMode) : 'invalid';
}

function pickRandomMode(r: number): SupplierMode {
  if (r < 0.6) return 'normal';
  if (r < 0.75) return 'delay';
  if (r < 0.85) return 'empty';
  if (r < 0.95) return 'error';
  return 'timeout';
}

/** Resolves true after `ms`, or false if the client disconnects first (so cancelled requests free their timers). */
function waitUnlessClosed(res: Response, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const onClose = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      res.off('close', onClose);
      resolve(true);
    }, ms);
    res.once('close', onClose);
  });
}

export function createSupplierRouter(opts: SupplierRouterOptions = {}): Router {
  const random = opts.random ?? Math.random;
  const scale = opts.delayScale ?? 1;
  const defaultMode = opts.defaultMode ?? 'random';
  const router = Router();

  const handler = (supplier: 'A' | 'B') => async (req: Request, res: Response) => {
    const { city, checkIn, checkOut } = req.query as Record<string, string | undefined>;
    if (!city || !checkIn || !checkOut) {
      res.status(400).json({ message: 'city, checkIn and checkOut are required' });
      return;
    }
    let mode = parseMode(req.query.mode);
    if (mode === 'invalid') {
      res.status(400).json({ message: `mode must be one of: ${SUPPLIER_MODES.join(', ')}` });
      return;
    }
    if (!mode) {
      mode = (SUPPLIER_MODES as readonly string[]).includes(defaultMode)
        ? (defaultMode as SupplierMode)
        : pickRandomMode(random());
    }

    switch (mode) {
      case 'error':
        res.status(500).json({ message: `Supplier ${supplier} internal error` });
        return;
      case 'empty':
        res.json([]);
        return;
      case 'timeout':
        if (!(await waitUnlessClosed(res, 10_000 * scale))) return;
        break;
      case 'delay':
        if (!(await waitUnlessClosed(res, (1000 + random() * 2000) * scale))) return;
        break;
      case 'normal':
        break;
    }
    res.json(buildHotels(supplier, city, checkIn, checkOut));
  };

  router.get('/supplierA/hotels', handler('A'));
  router.get('/supplierB/hotels', handler('B'));
  return router;
}
