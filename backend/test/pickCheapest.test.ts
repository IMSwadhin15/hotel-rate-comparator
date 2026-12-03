import { pickCheapest } from '../src/temporal/pickCheapest';
import type { Hotel } from '../src/types';

const h = (supplier: 'A' | 'B', price: number, hotelId = `${supplier}-1`): Hotel => ({
  hotelId,
  name: `${supplier} hotel`,
  price,
  supplier,
});

describe('pickCheapest', () => {
  test('returns undefined for an empty list', () => {
    expect(pickCheapest([])).toBeUndefined();
  });

  test('picks the lowest price across suppliers', () => {
    expect(pickCheapest([h('A', 120), h('B', 99), h('A', 150)])).toEqual(h('B', 99));
  });

  test('on equal price picks Supplier A regardless of input order', () => {
    expect(pickCheapest([h('B', 100), h('A', 100)])?.supplier).toBe('A');
    expect(pickCheapest([h('A', 100), h('B', 100)])?.supplier).toBe('A');
  });

  test('is deterministic within the same supplier and price (lowest hotelId)', () => {
    expect(pickCheapest([h('A', 100, 'A-3'), h('A', 100, 'A-2')])?.hotelId).toBe('A-2');
  });

  test('works when only one supplier has results', () => {
    expect(pickCheapest([h('B', 80), h('B', 70)])).toEqual(h('B', 70));
  });
});
