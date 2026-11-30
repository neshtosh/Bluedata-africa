// SamakiOS stock (3.5): storage locations, losses with reasons, counts, transfers, the ledger
// history, concurrency, permissions and tenant isolation.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from 'vitest';
import { SMS_SENDER, type SmsSender } from '../src/platform/identity/sms-sender.js';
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
const nextPhone = () => `+2547${String(50_000_000 + ++counter).slice(-8)}`;

interface Batch {
  id: string;
  number: string;
  quantityKgOnHand: string;
  locations: { storageLocationId: string; quantityKg: string }[];
}
interface Location {
  id: string;
  name: string;
  isDefault: boolean;
  archived: boolean;
  quantityKg: string;
  version: number;
}
interface Movement {
  type: string;
  quantityKg: string;
  lossReason: string | null;
  note: string | null;
  storageLocationId: string;
}
let perchSpecies: string;

/** A trader who has received 40 kg of Nile perch at KES 300/kg (cost 12,000). */
async function traderWithStock() {
  const client = new Client(app);
  await signIn(client, sms, nextPhone());
  const org = await client.request('POST', '/v1/orgs', {
    body: {
      legalName: `Stock Co ${++counter}`,
      slug: `stock-co-${Date.now().toString(36)}-${counter}`,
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
  const item = await post('/catalogue-items', {
    speciesId: perchSpecies,
    productFormCode: 'fresh_whole',
    defaultUnitCode: 'kg',
    units: [],
  });
  const supplier = await post('/partners', {
    kind: 'individual',
    name: 'Supplier',
    roles: ['supplier'],
    productionType: 'wild',
  });
  const buy = (quantity: string, extra: Record<string, unknown> = {}) =>
    post<{ lines: { batch: { id: string } }[] }>('/purchases', {
      partnerId: supplier.id,
      lines: [{ catalogueItemId: item.id, quantity, unitPrice: '300' }],
      ...extra,
    });
  const purchase = await buy('40');
  const batchId = purchase.lines[0]?.batch.id ?? '';
  const get = async <T>(path: string) => (await client.request('GET', `${base}${path}`)).json<T>();
  const batch = async () =>
    (await get<Batch[]>('/inventory/batches?inStock=false')).find((b) => b.id === batchId);
  const locations = () => get<Location[]>('/inventory/locations');
  const adjust = (body: Record<string, unknown>) =>
    client.request('POST', `${base}/inventory/adjustments`, { body: { batchId, ...body } });
  const transfer = (body: Record<string, unknown>) =>
    client.request('POST', `${base}/inventory/transfers`, { body: { batchId, ...body } });
  const history = () => get<Movement[]>(`/inventory/batches/${batchId}/movements`);
  const mainId = (await locations())[0]?.id ?? '';
  return {
    client,
    orgId,
    base,
    post,
    buy,
    get,
    batch,
    batchId,
    locations,
    adjust,
    transfer,
    history,
    mainId,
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
});

afterAll(async () => {
  await app?.close();
  await env?.stop();
});

describe('storage locations', () => {
  it('the first receipt creates a default "Main store" holding the stock', async () => {
    const t = await traderWithStock();
    expect(await t.locations()).toEqual([
      expect.objectContaining({ name: 'Main store', isDefault: true, quantityKg: '40' }),
    ]);
    expect(await t.batch()).toMatchObject({
      quantityKgOnHand: '40',
      locations: [{ storageLocationId: t.mainId, quantityKg: '40' }],
    });
  });

  it('receives into a chosen location, moves the default, refuses duplicates', async () => {
    const t = await traderWithStock();
    const cold = await t.post<Location>('/inventory/locations', {
      name: 'Cold room',
      kind: 'cold_room',
    });
    expect(cold).toMatchObject({ isDefault: false, quantityKg: '0' });
    const into = await t.buy('5', { storageLocationId: cold.id });
    const batch = (await t.get<Batch[]>('/inventory/batches')).find(
      (b) => b.id === into.lines[0]?.batch.id,
    );
    expect(batch?.locations).toEqual([{ storageLocationId: cold.id, quantityKg: '5' }]);

    const made = await t.client.request('PATCH', `${t.base}/inventory/locations/${cold.id}`, {
      body: { version: cold.version, isDefault: true },
    });
    expect(made.json()).toMatchObject({ isDefault: true });
    const after = await t.locations();
    expect(after.filter((l) => l.isDefault).map((l) => l.name)).toEqual(['Cold room']);

    const duplicate = await t.client.request('POST', `${t.base}/inventory/locations`, {
      body: { name: 'Cold room', kind: 'freezer' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'LOCATION_NAME_TAKEN' });
  });

  it('archives only empty, non-default locations', async () => {
    const t = await traderWithStock();
    const main = (await t.locations())[0] as Location;
    const archiveDefault = await t.client.request(
      'PATCH',
      `${t.base}/inventory/locations/${main.id}`,
      { body: { version: main.version, archived: true } },
    );
    expect(archiveDefault.json()).toMatchObject({ code: 'LOCATION_IS_DEFAULT' });

    const box = await t.post<Location>('/inventory/locations', {
      name: 'Ice box',
      kind: 'ice_box',
    });
    await t.transfer({ fromLocationId: main.id, toLocationId: box.id, quantityKg: '1' });
    const notEmpty = await t.client.request('PATCH', `${t.base}/inventory/locations/${box.id}`, {
      body: { version: box.version, archived: true },
    });
    expect(notEmpty.json()).toMatchObject({ code: 'LOCATION_NOT_EMPTY' });

    await t.transfer({ fromLocationId: box.id, toLocationId: main.id, quantityKg: '1' });
    const archived = await t.client.request('PATCH', `${t.base}/inventory/locations/${box.id}`, {
      body: { version: box.version, archived: true },
    });
    expect(archived.json()).toMatchObject({ archived: true });
    // An archived location can't receive stock.
    const into = await t.client.request('POST', `${t.base}/inventory/transfers`, {
      body: { batchId: t.batchId, fromLocationId: main.id, toLocationId: box.id, quantityKg: '1' },
    });
    expect(into.statusCode).toBe(400);
  });
});

describe('losses and counts', () => {
  it('records a loss with its reason and reduces stock and its value', async () => {
    const t = await traderWithStock();
    const loss = await t.adjust({
      type: 'loss',
      storageLocationId: t.mainId,
      quantityKg: '2.5',
      reason: 'spoilage',
      note: 'Ice ran out overnight',
    });
    expect(loss.statusCode).toBe(201);
    expect(loss.json()).toMatchObject({ quantityKgOnHand: '37.5' });
    const summary = await t.get<{ onHandKg: string; onHandCost: string }>('/inventory/summary');
    expect(summary).toMatchObject({ onHandKg: '37.5', onHandCost: '11250.00' }); // 12,000 × 37.5/40
    expect((await t.history()).at(-1)).toMatchObject({
      type: 'loss',
      quantityKg: '-2.5',
      lossReason: 'spoilage',
      note: 'Ice ran out overnight',
    });
  });

  it('refuses a loss bigger than the stock there, or without a reason', async () => {
    const t = await traderWithStock();
    const tooMuch = await t.adjust({
      type: 'loss',
      storageLocationId: t.mainId,
      quantityKg: '40.001',
      reason: 'theft',
    });
    expect(tooMuch.statusCode).toBe(409);
    expect(tooMuch.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    expect(
      (await t.adjust({ type: 'loss', storageLocationId: t.mainId, quantityKg: '1' })).statusCode,
    ).toBe(400);
    expect((await t.batch())?.quantityKgOnHand).toBe('40'); // nothing changed
  });

  it('a count records the difference as a gain or loss, and needs a note', async () => {
    const t = await traderWithStock();
    const noNote = await t.adjust({ type: 'count', storageLocationId: t.mainId, countedKg: '38' });
    expect(noNote.statusCode).toBe(400);

    const lower = await t.adjust({
      type: 'count',
      storageLocationId: t.mainId,
      countedKg: '38.75',
      note: 'Weighed at close',
    });
    expect(lower.json()).toMatchObject({ quantityKgOnHand: '38.75' });
    const higher = await t.adjust({
      type: 'count',
      storageLocationId: t.mainId,
      countedKg: '39',
      note: 'Scale recalibrated',
    });
    expect(higher.json()).toMatchObject({ quantityKgOnHand: '39' });
    const same = await t.adjust({
      type: 'count',
      storageLocationId: t.mainId,
      countedKg: '39',
      note: 'Again',
    });
    expect(same.statusCode).toBe(400);

    expect((await t.history()).map((m) => [m.type, m.quantityKg])).toEqual([
      ['receipt', '40'],
      ['adjustment_loss', '-1.25'],
      ['adjustment_gain', '0.25'],
    ]);
  });

  it('two people writing off at the same moment cannot take stock below zero', async () => {
    const t = await traderWithStock();
    const loss = () =>
      t.adjust({ type: 'loss', storageLocationId: t.mainId, quantityKg: '30', reason: 'damage' });
    const results = await Promise.all([loss(), loss()]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await t.batch())?.quantityKgOnHand).toBe('10');
  });
});

describe('transfers', () => {
  it('moves kilograms between locations and records both sides', async () => {
    const t = await traderWithStock();
    const freezer = await t.post<Location>('/inventory/locations', {
      name: 'Freezer',
      kind: 'freezer',
    });
    const moved = await t.transfer({
      fromLocationId: t.mainId,
      toLocationId: freezer.id,
      quantityKg: '12.25',
      note: 'For the Kampala order',
    });
    expect(moved.statusCode).toBe(201);
    expect(moved.json<Batch>().quantityKgOnHand).toBe('40'); // a move doesn't change the total
    expect(moved.json<Batch>().locations).toEqual(
      expect.arrayContaining([
        { storageLocationId: t.mainId, quantityKg: '27.75' },
        { storageLocationId: freezer.id, quantityKg: '12.25' },
      ]),
    );
    const moves = (await t.history()).filter((m) => m.type.startsWith('transfer'));
    expect(moves.map((m) => [m.type, m.quantityKg, m.storageLocationId])).toEqual(
      expect.arrayContaining([
        ['transfer_out', '-12.25', t.mainId],
        ['transfer_in', '12.25', freezer.id],
      ]),
    );

    const tooMuch = await t.transfer({
      fromLocationId: freezer.id,
      toLocationId: t.mainId,
      quantityKg: '13',
    });
    expect(tooMuch.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    const same = await t.transfer({
      fromLocationId: t.mainId,
      toLocationId: t.mainId,
      quantityKg: '1',
    });
    expect(same.statusCode).toBe(400);
  });

  it('two moves at the same moment into a new place both land, and add up', async () => {
    const t = await traderWithStock();
    const van = await t.post<Location>('/inventory/locations', { name: 'Van', kind: 'vehicle' });
    const move = () =>
      t.transfer({ fromLocationId: t.mainId, toLocationId: van.id, quantityKg: '5' });
    const results = await Promise.all([move(), move()]);
    expect(results.map((r) => r.statusCode)).toEqual([201, 201]);
    expect((await t.batch())?.locations).toEqual(
      expect.arrayContaining([
        { storageLocationId: t.mainId, quantityKg: '30' },
        { storageLocationId: van.id, quantityKg: '10' },
      ]),
    );
  });
});

describe('access', () => {
  it('viewers see stock, locations and history but cannot change them', async () => {
    const t = await traderWithStock();
    const viewerPhone = nextPhone();
    await t.client.request('POST', `${t.base}/members/invitations`, {
      body: { phone: viewerPhone, displayName: 'Viewer', roleKeys: ['viewer'] },
    });
    const viewer = new Client(app);
    await signIn(viewer, sms, viewerPhone);
    await viewer.request('POST', `/v1/me/invitations/${t.orgId}/accept`);

    expect((await viewer.request('GET', `${t.base}/inventory/locations`)).statusCode).toBe(200);
    expect(
      (await viewer.request('GET', `${t.base}/inventory/batches/${t.batchId}/movements`))
        .statusCode,
    ).toBe(200);
    const write = await viewer.request('POST', `${t.base}/inventory/adjustments`, {
      body: {
        type: 'loss',
        batchId: t.batchId,
        storageLocationId: t.mainId,
        quantityKg: '1',
        reason: 'theft',
      },
    });
    expect(write.statusCode).toBe(403);
  });

  it("can't touch another organisation's batches or locations", async () => {
    const a = await traderWithStock();
    const b = await traderWithStock();
    const foreignBatch = await b.client.request('POST', `${b.base}/inventory/adjustments`, {
      body: {
        type: 'loss',
        batchId: a.batchId,
        storageLocationId: b.mainId,
        quantityKg: '1',
        reason: 'theft',
      },
    });
    expect(foreignBatch.statusCode).toBe(400);
    const foreignLocation = await b.transfer({
      fromLocationId: b.mainId,
      toLocationId: a.mainId,
      quantityKg: '1',
    });
    expect(foreignLocation.statusCode).toBe(400);
    expect(
      (await b.client.request('GET', `${b.base}/inventory/batches/${a.batchId}/movements`))
        .statusCode,
    ).toBe(404);
    expect((await a.batch())?.quantityKgOnHand).toBe('40');
  });
});
