// SamakiOS sales (3.6): oldest stock first, exact cost and margin, invoices, quotes, stock limits,
// location and batch choices, concurrency, permissions and tenant isolation.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from 'vitest';
import { SMS_SENDER, type SmsSender } from '../src/platform/identity/sms-sender.js';
import { daysBefore } from '../src/samakios/purchases/inventory.service.js';
import { todayIn } from '../src/samakios/shared/trading-rules.js';
import { Client, signIn } from './helpers/http-client.js';
import {
  startApp,
  startTestEnvironment,
  type TestEnvironment,
} from './helpers/test-environment.js';

let env: TestEnvironment;
let app: NestFastifyApplication;
let sms: MockInstance<SmsSender['send']>;
let counter = 0;
const nextPhone = () => `+2547${String(60_000_000 + ++counter).slice(-8)}`;
const today = () => todayIn('Africa/Nairobi');
const year = () => today().slice(0, 4);

interface Allocation {
  batchId: string;
  batchNumber: string;
  storageLocationId: string;
  quantityKg: string;
  cost: string;
}
interface Sale {
  id: string;
  number: string;
  status: string;
  total: string;
  totalKg: string;
  cost: string | null;
  margin: string | null;
  invoice: { number: string; issueDate: string; dueDate: string | null } | null;
  lines: {
    quantityKg: string;
    cost: string | null;
    margin: string | null;
    allocations: Allocation[];
  }[];
  version: number;
}
interface Batch {
  id: string;
  number: string;
  quantityKgOnHand: string;
  catalogueItemId: string;
}
let perchSpecies: string;
let omenaSpecies: string;

/**
 * A trader holding Nile perch in two batches (30 kg caught 3 days ago at 300/kg = 9,000; then
 * 20 kg today at 360/kg = 7,200) and omena (2 basins of 18.5 kg at 1,800 = 3,600), and a buyer.
 */
async function trader() {
  const client = new Client(app);
  await signIn(client, sms, nextPhone());
  const org = await client.request('POST', '/v1/orgs', {
    body: {
      legalName: `Sales Co ${++counter}`,
      slug: `sales-co-${Date.now().toString(36)}-${counter}`,
      countryCode: 'KE',
      organisationTypes: ['trader_aggregator'],
    },
  });
  const orgId = org.json<{ id: string }>().id;
  const base = `/v1/orgs/${orgId}`;
  const post = async <T = { id: string }>(path: string, body: unknown) => {
    const response = await client.request('POST', `${base}${path}`, { body });
    if (response.statusCode >= 300) throw new Error(`${path}: ${response.body}`);
    return response.json<T>();
  };
  const perch = await post('/catalogue-items', {
    speciesId: perchSpecies,
    productFormCode: 'fresh_whole',
    defaultUnitCode: 'kg',
    units: [],
  });
  const omena = await post('/catalogue-items', {
    speciesId: omenaSpecies,
    productFormCode: 'sun_dried',
    defaultUnitCode: 'basin',
    units: [{ unitCode: 'basin', kgPerUnit: '18.5' }],
  });
  const supplier = await post('/partners', {
    kind: 'individual',
    name: 'Fisher',
    roles: ['supplier'],
    productionType: 'wild',
  });
  const buyer = await post('/partners', { kind: 'business', name: 'Hotel', roles: ['buyer'] });
  await post('/purchases', {
    partnerId: supplier.id,
    purchaseDate: daysBefore(today(), 3),
    lines: [{ catalogueItemId: perch.id, quantity: '30', unitPrice: '300' }],
  });
  await post('/purchases', {
    partnerId: supplier.id,
    lines: [
      { catalogueItemId: perch.id, quantity: '20', unitPrice: '360' },
      { catalogueItemId: omena.id, quantity: '2', unitPrice: '1800' },
    ],
  });
  const get = async <T>(path: string) => (await client.request('GET', `${base}${path}`)).json<T>();
  const stock = () => get<Batch[]>('/inventory/batches');
  const perchBatches = async () =>
    (await stock())
      .filter((b) => b.catalogueItemId === perch.id)
      .sort((a, b) => a.number.localeCompare(b.number));
  const sell = (body: Record<string, unknown>) =>
    client.request('POST', `${base}/sales`, { body: { partnerId: buyer.id, ...body } });
  const perchLine = (quantity: string, extra: Record<string, unknown> = {}) => ({
    catalogueItemId: perch.id,
    quantity,
    unitPrice: '450',
    ...extra,
  });
  return {
    client,
    orgId,
    base,
    post,
    get,
    stock,
    perchBatches,
    sell,
    perchLine,
    perch,
    omena,
    supplier,
    buyer,
  };
}

beforeAll(async () => {
  env = await startTestEnvironment();
  app = await startApp(env.config);
  sms = vi.spyOn(app.get<SmsSender>(SMS_SENDER), 'send');
  const client = new Client(app);
  await signIn(client, sms, nextPhone());
  const species = (await client.request('GET', '/v1/ref/vocabulary')).json<{
    species: { id: string; scientificName: string }[];
  }>().species;
  perchSpecies = species.find((s) => s.scientificName === 'Lates niloticus')?.id ?? '';
  omenaSpecies = species.find((s) => s.scientificName === 'Rastrineobola argentea')?.id ?? '';
});

afterAll(async () => {
  await app?.close();
  await env?.stop();
});

describe('spot sales', () => {
  it('takes the oldest catch first and works out cost and margin exactly', async () => {
    const t = await trader();
    const [older, newer] = await t.perchBatches();
    const response = await t.sell({ lines: [t.perchLine('40')] });
    expect(response.statusCode).toBe(201);
    const sale = response.json<Sale>();
    expect(sale).toMatchObject({
      number: `SO-${year()}-000001`,
      status: 'fulfilled',
      total: '18000.00', // 40 × 450
      totalKg: '40',
      cost: '12600.00', // 30 kg of the older batch (9,000) + 10 of 20 kg of the newer (3,600)
      margin: '5400.00',
      invoice: { number: `INV-${year()}-000001`, issueDate: today(), dueDate: null },
    });
    expect(sale.lines[0]?.allocations).toEqual([
      expect.objectContaining({ batchNumber: older?.number, quantityKg: '30', cost: '9000.00' }),
      expect.objectContaining({ batchNumber: newer?.number, quantityKg: '10', cost: '3600.00' }),
    ]);
    // The older batch is used up (gone from "in stock"); 10 kg of the newer is left.
    expect((await t.perchBatches()).map((b) => b.quantityKgOnHand)).toEqual(['10']);

    const summary = await t.get<{ salesLast7Days: unknown }>('/inventory/summary');
    expect(summary.salesLast7Days).toEqual({ count: 1, total: '18000.00', margin: '5400.00' });
  });

  it('refuses a sale bigger than the stock, and changes nothing', async () => {
    const t = await trader();
    const response = await t.sell({ lines: [t.perchLine('50.001')] });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      detail: expect.stringContaining('only 50 kg in stock'),
    });
    expect((await t.perchBatches()).map((b) => b.quantityKgOnHand)).toEqual(['30', '20']);
    expect(await t.get<Sale[]>('/sales')).toHaveLength(0);
  });

  it('several lines of one item share the stock in order', async () => {
    const t = await trader();
    const sale = (
      await t.sell({ lines: [t.perchLine('25'), t.perchLine('10', { unitPrice: '500' })] })
    ).json<Sale>();
    expect(sale.lines.map((l) => l.allocations.map((a) => a.quantityKg))).toEqual([
      ['25'],
      ['5', '5'],
    ]);
    expect(sale.lines.map((l) => l.margin)).toEqual([
      '3750.00', // 25 × 450 − 25 × 300
      '1700.00', // 10 × 500 − (5 × 300 + 5 × 360)
    ]);
  });

  it('sells by the basin, and from a named batch when asked', async () => {
    const t = await trader();
    const basin = (
      await t.sell({
        lines: [{ catalogueItemId: t.omena.id, quantity: '1', unitPrice: '2000' }],
      })
    ).json<Sale>();
    expect(basin).toMatchObject({ totalKg: '18.5', cost: '1800.00', margin: '200.00' });

    const [, newer] = await t.perchBatches();
    const named = (
      await t.sell({ lines: [t.perchLine('5', { batchId: newer?.id })] })
    ).json<Sale>();
    expect(named.lines[0]?.allocations.map((a) => a.batchNumber)).toEqual([newer?.number]);

    const wrongItem = await t.sell({
      lines: [{ catalogueItemId: t.omena.id, quantity: '1', unitPrice: '1', batchId: newer?.id }],
    });
    expect(wrongItem.statusCode).toBe(400);
    const tooMuchFromBatch = await t.sell({ lines: [t.perchLine('16', { batchId: newer?.id })] });
    expect(tooMuchFromBatch.json()).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      detail: expect.stringContaining('in that batch'),
    });
  });

  it('can sell from one location only', async () => {
    const t = await trader();
    const cold = await t.post('/inventory/locations', { name: 'Cold room', kind: 'cold_room' });
    const [older] = await t.perchBatches();
    const locations = await t.get<{ id: string; isDefault: boolean }[]>('/inventory/locations');
    const main = locations.find((l) => l.isDefault)?.id;
    await t.post('/inventory/transfers', {
      batchId: older?.id,
      fromLocationId: main,
      toLocationId: cold.id,
      quantityKg: '10',
    });
    const tooMuch = await t.sell({ storageLocationId: cold.id, lines: [t.perchLine('15')] });
    expect(tooMuch.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    const ok = (
      await t.sell({ storageLocationId: cold.id, lines: [t.perchLine('10')] })
    ).json<Sale>();
    expect(ok.lines[0]?.allocations).toEqual([
      expect.objectContaining({ storageLocationId: cold.id, quantityKg: '10' }),
    ]);
  });
});

describe('quotes', () => {
  it('a quote takes no stock until fulfilled, once; quotes can be cancelled', async () => {
    const t = await trader();
    const quote = (
      await t.sell({
        fulfilNow: false,
        saleDate: daysBefore(today(), -2),
        lines: [t.perchLine('5')],
      })
    ).json<Sale>();
    expect(quote).toMatchObject({ status: 'quoted', invoice: null, cost: null, margin: null });
    expect((await t.perchBatches()).map((b) => b.quantityKgOnHand)).toEqual(['30', '20']);

    const url = `${t.base}/sales/${quote.id}`;
    expect(
      (await t.client.request('POST', `${url}/fulfil`, { body: { version: 9 } })).statusCode,
    ).toBe(412);
    const fulfilled = await t.client.request('POST', `${url}/fulfil`, {
      body: { version: 1, dueDate: daysBefore(today(), -14) },
    });
    expect(fulfilled.json()).toMatchObject({
      status: 'fulfilled',
      saleDate: today(), // dated when delivered, not when the quote planned
      invoice: { issueDate: today(), dueDate: daysBefore(today(), -14) },
      margin: '750.00',
    });
    const again = await t.client.request('POST', `${url}/fulfil`, { body: { version: 2 } });
    expect(again.json()).toMatchObject({ code: 'SALE_NOT_QUOTED' });
    expect(
      (await t.client.request('POST', `${url}/cancel`, { body: { version: 2 } })).statusCode,
    ).toBe(409);

    const other = (await t.sell({ fulfilNow: false, lines: [t.perchLine('1')] })).json<Sale>();
    const cancelled = await t.client.request('POST', `${t.base}/sales/${other.id}/cancel`, {
      body: { version: 1 },
    });
    expect(cancelled.json()).toMatchObject({ status: 'cancelled' });
    expect((await t.get<Sale[]>('/sales?status=quoted')).length).toBe(0);
  });

  it("keeps a quote's agreed due date for the invoice", async () => {
    const t = await trader();
    const due = daysBefore(today(), -10);
    const quote = (
      await t.sell({ fulfilNow: false, dueDate: due, lines: [t.perchLine('1')] })
    ).json<Sale & { dueDate: string | null }>();
    expect(quote.dueDate).toBe(due);
    const delivered = await t.client.request('POST', `${t.base}/sales/${quote.id}/fulfil`, {
      body: { version: 1 },
    });
    expect(delivered.json()).toMatchObject({ dueDate: due, invoice: { dueDate: due } });
  });

  it('a quote that no longer fits the stock stays a quote', async () => {
    const t = await trader();
    const quote = (await t.sell({ fulfilNow: false, lines: [t.perchLine('45')] })).json<Sale>();
    await t.sell({ lines: [t.perchLine('10')] }); // stock drops to 40
    const fulfil = await t.client.request('POST', `${t.base}/sales/${quote.id}/fulfil`, {
      body: { version: 1 },
    });
    expect(fulfil.statusCode).toBe(409);
    expect((await t.get<Sale>(`/sales/${quote.id}`)).status).toBe('quoted');
  });
});

describe('rules and safety', () => {
  it('needs a buyer, a sensible date and a due date after the sale', async () => {
    const t = await trader();
    const notBuyer = await t.client.request('POST', `${t.base}/sales`, {
      body: { partnerId: t.supplier.id, lines: [t.perchLine('1')] },
    });
    expect(notBuyer.json<{ errors: { code: string }[] }>().errors[0]?.code).toBe('not_buyer');
    const future = await t.sell({ saleDate: daysBefore(today(), -1), lines: [t.perchLine('1')] });
    expect(future.json<{ errors: { path: string }[] }>().errors[0]?.path).toBe('saleDate');
    const due = await t.sell({ dueDate: daysBefore(today(), 1), lines: [t.perchLine('1')] });
    expect(due.json<{ errors: { path: string }[] }>().errors[0]?.path).toBe('dueDate');
  });

  it('two sales at the same moment cannot sell the same fish twice', async () => {
    const t = await trader();
    const sale = () => t.sell({ lines: [t.perchLine('30')] });
    const results = await Promise.all([sale(), sale()]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await t.perchBatches()).map((b) => b.quantityKgOnHand)).toEqual(['20']);
  });

  it('sales of several items in opposite orders at the same moment both go through', async () => {
    const t = await trader();
    const omenaLine = { catalogueItemId: t.omena.id, quantity: '0.5', unitPrice: '2000' };
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        t.sell({
          lines: i % 2 === 0 ? [t.perchLine('2'), omenaLine] : [omenaLine, t.perchLine('2')],
        }),
      ),
    );
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 201]);
  });

  it('invoices are numbered in order, quotes are not invoiced', async () => {
    const t = await trader();
    await t.sell({ fulfilNow: false, lines: [t.perchLine('1')] });
    const a = (await t.sell({ lines: [t.perchLine('1')] })).json<Sale>();
    const b = (await t.sell({ lines: [t.perchLine('1')] })).json<Sale>();
    expect([a.invoice?.number, b.invoice?.number]).toEqual([
      `INV-${year()}-000001`,
      `INV-${year()}-000002`,
    ]);
    expect([a.number, b.number]).toEqual([`SO-${year()}-000002`, `SO-${year()}-000003`]);
  });
});

describe('access', () => {
  it('viewers see sales and margins but cannot sell', async () => {
    const t = await trader();
    await t.sell({ lines: [t.perchLine('1')] });
    const viewerPhone = nextPhone();
    await t.client.request('POST', `${t.base}/members/invitations`, {
      body: { phone: viewerPhone, displayName: 'Viewer', roleKeys: ['viewer'] },
    });
    const viewer = new Client(app);
    await signIn(viewer, sms, viewerPhone);
    await viewer.request('POST', `/v1/me/invitations/${t.orgId}/accept`);
    expect((await viewer.request('GET', `${t.base}/sales`)).json<Sale[]>()).toHaveLength(1);
    const sell = await viewer.request('POST', `${t.base}/sales`, {
      body: { partnerId: t.buyer.id, lines: [t.perchLine('1')] },
    });
    expect(sell.statusCode).toBe(403);
  });

  it("can't see another organisation's sales or sell its fish", async () => {
    const a = await trader();
    const b = await trader();
    const sale = (await a.sell({ lines: [a.perchLine('1')] })).json<Sale>();
    expect((await b.client.request('GET', `${b.base}/sales/${sale.id}`)).statusCode).toBe(404);
    const [aBatch] = await a.perchBatches();
    const borrowed = await b.sell({ lines: [b.perchLine('1', { batchId: aBatch?.id })] });
    expect(borrowed.statusCode).toBe(400);
    expect((await a.perchBatches())[0]?.quantityKgOnHand).toBe('29');
  });
});
