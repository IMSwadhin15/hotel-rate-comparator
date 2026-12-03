import express from 'express';
import { createSupplierRouter } from '../src/suppliers/router';
import { listen, type TestServer } from './helpers';

const q = 'city=Paris&checkIn=2030-01-10&checkOut=2030-01-12';

describe('mock supplier endpoints', () => {
  let server: TestServer;
  let nextRandom = 0; // controls the "random" default mode

  beforeAll(async () => {
    const app = express();
    // delayScale shrinks the 1-3s delay and 10s timeout so tests stay fast.
    app.use(createSupplierRouter({ delayScale: 0.02, random: () => nextRandom }));
    server = await listen(app);
  });
  afterAll(() => server.close());

  const get = (path: string) => fetch(`${server.url}${path}`);

  test.each(['supplierA', 'supplierB'])('%s: normal mode returns normalised hotels', async (supplier) => {
    const res = await get(`/${supplier}/hotels?${q}&mode=normal`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ hotelId: string; name: string; price: number }>;
    expect(body.length).toBeGreaterThan(0);
    for (const h of body) {
      expect(typeof h.hotelId).toBe('string');
      expect(typeof h.name).toBe('string');
      expect(typeof h.price).toBe('number');
    }
  });

  test('prices are deterministic for the same search', async () => {
    const a = await (await get(`/supplierA/hotels?${q}&mode=normal`)).json();
    const b = await (await get(`/supplierA/hotels?${q}&mode=normal`)).json();
    expect(a).toEqual(b);
  });

  test('mode=empty returns []', async () => {
    const res = await get(`/supplierA/hotels?${q}&mode=empty`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  test('mode=error returns HTTP 500', async () => {
    const res = await get(`/supplierB/hotels?${q}&mode=error`);
    expect(res.status).toBe(500);
  });

  test('mode=delay answers late but successfully', async () => {
    const start = Date.now();
    const res = await get(`/supplierA/hotels?${q}&mode=delay`);
    expect(res.status).toBe(200);
    expect(Date.now() - start).toBeGreaterThanOrEqual(15); // 1s * 0.02 scale = 20ms minimum
  });

  test('mode=timeout answers only after a long wait', async () => {
    const start = Date.now();
    const res = await get(`/supplierA/hotels?${q}&mode=timeout`);
    expect(res.status).toBe(200);
    expect(Date.now() - start).toBeGreaterThanOrEqual(150); // 10s * 0.02 scale = 200ms
  });

  test('no mode -> random behaviour (0.0 = normal, 0.8 = empty, 0.9 = error)', async () => {
    nextRandom = 0.0;
    expect(((await (await get(`/supplierA/hotels?${q}`)).json()) as unknown[]).length).toBeGreaterThan(0);
    nextRandom = 0.8;
    expect(await (await get(`/supplierA/hotels?${q}`)).json()).toEqual([]);
    nextRandom = 0.9;
    expect((await get(`/supplierA/hotels?${q}`)).status).toBe(500);
  });

  test('invalid mode and missing params give 400', async () => {
    expect((await get(`/supplierA/hotels?${q}&mode=bogus`)).status).toBe(400);
    expect((await get('/supplierA/hotels?city=Paris')).status).toBe(400);
  });
});
