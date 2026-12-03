import { createApp } from '../src/app';
import { SearchTimeoutError, TemporalUnavailableError, type SearchService } from '../src/temporal/client';
import type { SearchInput, SearchResult } from '../src/types';
import { isValidDate } from '../src/validation';
import { listen, type TestServer } from './helpers';

const valid = { city: 'Paris', checkIn: '2030-01-10', checkOut: '2030-01-12' };

describe('POST /api/search-hotels and cancel', () => {
  let server: TestServer;
  let searchCalls: Array<{ id: string; input: SearchInput }>;
  let nextResult: SearchResult | Error;
  let cancelFound: boolean;
  let cancelledIds: string[];

  const service: SearchService = {
    async search(id, input) {
      searchCalls.push({ id, input });
      if (nextResult instanceof Error) throw nextResult;
      return nextResult;
    },
    async cancel(id) {
      cancelledIds.push(id);
      return cancelFound;
    },
  };

  beforeAll(async () => {
    server = await listen(createApp({ searchService: service }));
  });
  afterAll(() => server.close());
  beforeEach(() => {
    searchCalls = [];
    cancelledIds = [];
    cancelFound = true;
    nextResult = { status: 'NO_HOTELS', message: 'No hotels found' };
  });

  const post = (path: string, body?: unknown) =>
    fetch(`${server.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  describe('validation -> 400', () => {
    test.each([
      ['missing city', { ...valid, city: '' }],
      ['blank city', { ...valid, city: '   ' }],
      ['missing checkIn', { ...valid, checkIn: undefined }],
      ['malformed checkOut', { ...valid, checkOut: '12/01/2030' }],
      ['impossible date', { ...valid, checkIn: '2030-02-31' }],
      ['checkOut equal to checkIn', { ...valid, checkOut: valid.checkIn }],
      ['checkOut before checkIn', { ...valid, checkIn: '2030-01-12', checkOut: '2030-01-10' }],
      ['bad supplier mode', { ...valid, supplierModes: { A: 'explode' } }],
      ['bad searchId', { ...valid, searchId: 'x' }],
    ])('%s', async (_name, body) => {
      const res = await post('/api/search-hotels', body);
      expect(res.status).toBe(400);
      const json = (await res.json()) as { status: string; message: string };
      expect(json.status).toBe('ERROR');
      expect(json.message.length).toBeGreaterThan(0);
      expect(searchCalls).toHaveLength(0); // never reaches Temporal
    });

    test('empty body -> 400', async () => {
      expect((await post('/api/search-hotels')).status).toBe(400);
    });
  });

  test('isValidDate accepts real dates only', () => {
    expect(isValidDate('2030-02-28')).toBe(true);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2030-02-29')).toBe(false);
    expect(isValidDate('2030-1-1')).toBe(false);
  });

  test('success returns the hotel and the workflowId', async () => {
    nextResult = { status: 'SUCCESS', hotel: { hotelId: 'A-1', name: 'Grand Plaza', price: 100, supplier: 'A' } };
    const res = await post('/api/search-hotels', { ...valid, city: '  Paris ', searchId: 'abc12345' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).toMatchObject({ status: 'SUCCESS', workflowId: 'hotel-search-abc12345', hotel: { supplier: 'A' } });
    expect(searchCalls[0]?.input.city).toBe('Paris'); // trimmed
  });

  test('"No hotels found" is a normal 200 response', async () => {
    const res = await post('/api/search-hotels', valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'NO_HOTELS', message: 'No hotels found' });
  });

  test('all suppliers failed -> 502 with ERROR status', async () => {
    nextResult = { status: 'ERROR', message: 'All suppliers failed. Please try again later.' };
    const res = await post('/api/search-hotels', valid);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ status: 'ERROR' });
  });

  test('Temporal down -> 500 with a message', async () => {
    nextResult = new TemporalUnavailableError('Cannot reach Temporal at localhost:7233');
    const res = await post('/api/search-hotels', valid);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ status: 'ERROR', message: expect.stringContaining('Temporal') });
  });

  test('workflow did not finish (worker down) -> 504', async () => {
    nextResult = new SearchTimeoutError('worker not running');
    expect((await post('/api/search-hotels', valid)).status).toBe(504);
  });

  test('cancel -> 202 and forwards the workflow id', async () => {
    const res = await post('/api/search-hotels/abc12345/cancel');
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ workflowId: 'hotel-search-abc12345', status: 'CANCEL_REQUESTED' });
    expect(cancelledIds).toEqual(['hotel-search-abc12345']);
  });

  test('cancel accepts the full workflowId returned by the API', async () => {
    await post('/api/search-hotels/hotel-search-abc12345/cancel');
    expect(cancelledIds).toEqual(['hotel-search-abc12345']);
  });

  test('cancel of an unknown search -> 404', async () => {
    cancelFound = false;
    expect((await post('/api/search-hotels/nope1234/cancel')).status).toBe(404);
  });
});
