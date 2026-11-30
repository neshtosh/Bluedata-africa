// SamakiOS payments (3.7): money in and out, part-payments oldest first, credit and advances,
// paying on the spot, refusing over-allocation and duplicate transaction codes, reversals,
// concurrency, balances and statements, permissions and tenant isolation.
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
const nextPhone = () => `+2547${String(70_000_000 + ++counter).slice(-8)}`;
const today = () => todayIn('Africa/Nairobi');
const year = () => today().slice(0, 4);

interface DocumentPayment {
  paid: string;
  outstanding: string;
  status: string;
}
interface Sale {
  id: string;
  status: string;
  total: string;
  invoice: { id: string; number: string } | null;
  payment: DocumentPayment | null;
  version: number;
}
interface Purchase {
  id: string;
  number: string;
  status: string;
  total: string;
  payment: DocumentPayment | null;
  version: number;
}
interface Payment {
  id: string;
  number: string;
  direction: string;
  amount: string;
  allocated: string;
  unallocated: string;
  reference: string | null;
  reversed: { reason: string } | null;
  allocations: { documentNumber: string; amount: string; invoiceId: string | null }[];
  version: number;
}
interface PartnerBalance {
  partnerId: string;
  receivable: string;
  overdue: string;
  payable: string;
  credit: string;
  advances: string;
  net: string;
}
interface Balances {
  receivable: string;
  overdue: string;
  payable: string;
  credit: string;
  advances: string;
  partners: PartnerBalance[];
}
interface Account {
  balance: PartnerBalance;
  openInvoices: { number: string; outstanding: string; overdue: boolean }[];
  openPurchases: { number: string; outstanding: string }[];
  unallocatedPayments: { number: string; unallocated: string }[];
  statement: { kind: string; number: string; debit: string; credit: string; balance: string }[];
}
let perchSpecies: string;

/**
 * A trader who bought Nile perch from a fisher (30 kg at 300 = 9,000 three days ago, 20 kg at
 * 360 = 7,200 today: 16,200 owed to the fisher) and sells it to a hotel at 450/kg.
 */
async function trader() {
  const client = new Client(app);
  await signIn(client, sms, nextPhone());
  const org = await client.request('POST', '/v1/orgs', {
    body: {
      legalName: `Pay Co ${++counter}`,
      slug: `pay-co-${Date.now().toString(36)}-${counter}`,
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
  const get = async <T>(path: string) => (await client.request('GET', `${base}${path}`)).json<T>();
  const perch = await post('/catalogue-items', {
    speciesId: perchSpecies,
    productFormCode: 'fresh_whole',
    defaultUnitCode: 'kg',
    units: [],
  });
  const fisher = await post('/partners', {
    kind: 'individual',
    name: 'Fisher',
    roles: ['supplier'],
    productionType: 'wild',
  });
  const hotel = await post('/partners', { kind: 'business', name: 'Hotel', roles: ['buyer'] });
  const older = await post<Purchase>('/purchases', {
    partnerId: fisher.id,
    purchaseDate: daysBefore(today(), 3),
    lines: [{ catalogueItemId: perch.id, quantity: '30', unitPrice: '300' }],
  });
  const newer = await post<Purchase>('/purchases', {
    partnerId: fisher.id,
    lines: [{ catalogueItemId: perch.id, quantity: '20', unitPrice: '360' }],
  });
  /** A spot sale of `kg` of perch at 450/kg to the hotel (or another buyer). */
  const sell = (kg: string, extra: Record<string, unknown> = {}) =>
    post<Sale>('/sales', {
      partnerId: hotel.id,
      lines: [{ catalogueItemId: perch.id, quantity: kg, unitPrice: '450' }],
      ...extra,
    });
  const pay = (body: Record<string, unknown>) =>
    client.request('POST', `${base}/payments`, { body: { method: 'cash', ...body } });
  const sale = (id: string) => get<Sale>(`/sales/${id}`);
  const purchase = async (id: string) =>
    (await get<Purchase[]>('/purchases')).find((p) => p.id === id) as Purchase;
  return {
    client,
    orgId,
    base,
    post,
    get,
    perch,
    fisher,
    hotel,
    older,
    newer,
    sell,
    pay,
    sale,
    purchase,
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

describe('money in from buyers', () => {
  it('settles the oldest invoices first, part-payments included, and tracks what is overdue', async () => {
    const t = await trader();
    // Sold three days ago, due yesterday: overdue. Then a sale today with no due date.
    const late = await t.sell('10', {
      saleDate: daysBefore(today(), 3),
      dueDate: daysBefore(today(), 1),
    });
    const recent = await t.sell('10');
    expect(late.payment).toEqual({ paid: '0.00', outstanding: '4500.00', status: 'unpaid' });

    let balances = await t.get<Balances>('/balances');
    expect(balances).toMatchObject({ receivable: '9000.00', overdue: '4500.00' });

    const response = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      method: 'mobile_money',
      reference: 'QK12ABC34',
      amount: '6000',
    });
    expect(response.statusCode).toBe(201);
    const payment = response.json<Payment>();
    expect(payment).toMatchObject({
      number: `RCT-${year()}-000001`,
      direction: 'in',
      amount: '6000.00',
      allocated: '6000.00',
      unallocated: '0.00',
      reference: 'QK12ABC34',
    });
    expect(payment.allocations.map((a) => [a.documentNumber, a.amount])).toEqual([
      [late.invoice?.number, '4500.00'],
      [recent.invoice?.number, '1500.00'],
    ]);
    expect((await t.sale(late.id)).payment?.status).toBe('paid');
    expect((await t.sale(recent.id)).payment).toEqual({
      paid: '1500.00',
      outstanding: '3000.00',
      status: 'partially_paid',
    });

    balances = await t.get<Balances>('/balances');
    expect(balances).toMatchObject({ receivable: '3000.00', overdue: '0.00', credit: '0.00' });
    expect(balances.partners.find((p) => p.partnerId === t.hotel.id)?.net).toBe('3000.00');
  });

  it("keeps an overpayment as the buyer's credit and uses it on the next invoice", async () => {
    const t = await trader();
    const deposit = (
      await t.pay({ partnerId: t.hotel.id, direction: 'in', method: 'bank', amount: '5000' })
    ).json<Payment>();
    expect(deposit).toMatchObject({ allocated: '0.00', unallocated: '5000.00' });
    let hotel = (await t.get<Balances>('/balances')).partners.find(
      (p) => p.partnerId === t.hotel.id,
    );
    expect(hotel).toMatchObject({ credit: '5000.00', net: '-5000.00' });

    const sale = await t.sell('10'); // 4,500
    const used = await t.client.request('POST', `${t.base}/payments/${deposit.id}/allocate`, {
      body: {},
    });
    expect(used.statusCode).toBe(200);
    expect(used.json<Payment>()).toMatchObject({ allocated: '4500.00', unallocated: '500.00' });
    expect((await t.sale(sale.id)).payment?.status).toBe('paid');
    hotel = (await t.get<Balances>('/balances')).partners.find((p) => p.partnerId === t.hotel.id);
    expect(hotel).toMatchObject({ receivable: '0.00', credit: '500.00', net: '-500.00' });

    const again = await t.client.request('POST', `${t.base}/payments/${deposit.id}/allocate`, {
      body: {},
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'NOTHING_TO_SETTLE' });
  });
});

describe('money out to suppliers', () => {
  it('pays the oldest purchases first', async () => {
    const t = await trader();
    expect((await t.get<Balances>('/balances')).payable).toBe('16200.00');
    const payment = (
      await t.pay({ partnerId: t.fisher.id, direction: 'out', amount: '10000' })
    ).json<Payment>();
    expect(payment.number).toBe(`PAY-${year()}-000001`);
    expect(payment.allocations.map((a) => [a.documentNumber, a.amount])).toEqual([
      [t.older.number, '9000.00'],
      [t.newer.number, '1000.00'],
    ]);
    expect((await t.purchase(t.older.id)).payment?.status).toBe('paid');
    expect((await t.purchase(t.newer.id)).payment).toEqual({
      paid: '1000.00',
      outstanding: '6200.00',
      status: 'partially_paid',
    });
    expect((await t.get<Balances>('/balances')).payable).toBe('6200.00');
  });

  it('recovers an advance to a fisher from later purchases, with a statement that adds up', async () => {
    const t = await trader();
    const fisher2 = await t.post('/partners', {
      kind: 'individual',
      name: 'Fisher Two',
      roles: ['supplier'],
      productionType: 'wild',
    });
    const advance = (
      await t.pay({ partnerId: fisher2.id, direction: 'out', amount: '2000', apply: 'none' })
    ).json<Payment>();
    expect(advance).toMatchObject({ unallocated: '2000.00' });
    let account = await t.get<Account>(`/partners/${fisher2.id}/account`);
    expect(account.balance).toMatchObject({ advances: '2000.00', net: '2000.00' });

    const bought = await t.post<Purchase>('/purchases', {
      partnerId: fisher2.id,
      lines: [{ catalogueItemId: t.perch.id, quantity: '5', unitPrice: '300' }],
    });
    expect(bought.payment?.status).toBe('unpaid');
    const recovered = await t.client.request('POST', `${t.base}/payments/${advance.id}/allocate`, {
      body: {},
    });
    expect(recovered.json<Payment>()).toMatchObject({
      allocated: '1500.00',
      unallocated: '500.00',
    });
    expect((await t.purchase(bought.id)).payment?.status).toBe('paid');

    account = await t.get<Account>(`/partners/${fisher2.id}/account`);
    expect(account.balance).toMatchObject({ payable: '0.00', advances: '500.00', net: '500.00' });
    expect(account.openPurchases).toEqual([]);
    expect(account.unallocatedPayments).toEqual([
      expect.objectContaining({ number: advance.number, unallocated: '500.00' }),
    ]);
    expect(account.statement.map((e) => [e.kind, e.debit, e.credit, e.balance])).toEqual([
      ['payment_out', '2000.00', '0.00', '2000.00'],
      ['purchase', '0.00', '1500.00', '500.00'],
    ]);
  });
});

describe('paying on the spot', () => {
  it('records the payment with a spot purchase or sale, in full or in part', async () => {
    const t = await trader();
    const bought = await t.post<Purchase>('/purchases', {
      partnerId: t.fisher.id,
      lines: [{ catalogueItemId: t.perch.id, quantity: '10', unitPrice: '300' }],
      payment: { method: 'cash' },
    });
    expect(bought.payment).toEqual({ paid: '3000.00', outstanding: '0.00', status: 'paid' });

    const sold = await t.sell('10', {
      payment: { method: 'mobile_money', reference: 'QK99XYZ', amount: '1000' },
    });
    expect(sold.payment).toEqual({
      paid: '1000.00',
      outstanding: '3500.00',
      status: 'partially_paid',
    });
    const payments = await t.get<Payment[]>('/payments');
    expect(payments.map((p) => [p.direction, p.amount, p.allocations[0]?.documentNumber])).toEqual(
      expect.arrayContaining([
        ['out', '3000.00', bought.number],
        ['in', '1000.00', sold.invoice?.number],
      ]),
    );
  });

  it('refuses paying more than the total, and then records nothing at all', async () => {
    const t = await trader();
    const response = await t.client.request('POST', `${t.base}/sales`, {
      body: {
        partnerId: t.hotel.id,
        lines: [{ catalogueItemId: t.perch.id, quantity: '10', unitPrice: '450' }],
        payment: { method: 'cash', amount: '5000' },
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      errors: [expect.objectContaining({ path: 'payment.amount', code: 'too_large' })],
    });
    expect(await t.get<Sale[]>('/sales')).toHaveLength(0);
    expect(await t.get<Payment[]>('/payments')).toHaveLength(0);
    const stock = await t.get<{ onHandKg: string }>('/inventory/summary');
    expect(stock.onHandKg).toBe('50');
  });

  it('takes payment on delivery of a quote, not with the quote itself', async () => {
    const t = await trader();
    const onQuote = await t.client.request('POST', `${t.base}/sales`, {
      body: {
        partnerId: t.hotel.id,
        fulfilNow: false,
        lines: [{ catalogueItemId: t.perch.id, quantity: '2', unitPrice: '450' }],
        payment: { method: 'cash' },
      },
    });
    expect(onQuote.statusCode).toBe(400);
    const quote = await t.sell('2', { fulfilNow: false });
    const delivered = await t.post<Sale>(`/sales/${quote.id}/fulfil`, {
      version: quote.version,
      payment: { method: 'cash' },
    });
    expect(delivered).toMatchObject({ status: 'fulfilled', payment: { status: 'paid' } });
  });

  it('pays on arrival when a planned purchase is received, dated the day it is paid', async () => {
    const t = await trader();
    const draft = await t
      .post<Purchase>('/purchases', {
        partnerId: t.fisher.id,
        purchaseDate: daysBefore(today(), 2),
        receiveNow: false,
        lines: [{ catalogueItemId: t.perch.id, quantity: '4', unitPrice: '300' }],
        payment: { method: 'cash' },
      })
      .catch((e: Error) => e);
    // Paying is only possible when the fish is received.
    expect(draft).toBeInstanceOf(Error);
    const planned = await t.post<Purchase>('/purchases', {
      partnerId: t.fisher.id,
      purchaseDate: daysBefore(today(), 2),
      receiveNow: false,
      lines: [{ catalogueItemId: t.perch.id, quantity: '4', unitPrice: '300' }],
    });
    const received = await t.post<Purchase>(`/purchases/${planned.id}/confirm`, {
      version: planned.version,
      payment: { method: 'cash', amount: '500' },
    });
    expect(received.payment).toEqual({
      paid: '500.00',
      outstanding: '700.00',
      status: 'partially_paid',
    });
    const [payment] = await t.get<(Payment & { paymentDate: string })[]>('/payments');
    expect(payment).toMatchObject({ amount: '500.00', paymentDate: today() });
  });
});

describe('refusals', () => {
  it('refuses allocations that exceed what is owed or what the payment has', async () => {
    const t = await trader();
    const sale = await t.sell('10'); // 4,500
    const invoiceId = sale.invoice?.id ?? '';
    const tooMuchForInvoice = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      amount: '6000',
      allocations: [{ invoiceId, amount: '5000' }],
    });
    expect(tooMuchForInvoice.statusCode).toBe(409);
    expect(tooMuchForInvoice.json()).toMatchObject({
      code: 'OVER_ALLOCATED',
      detail: expect.stringContaining('4500.00 left to pay'),
    });
    const moreThanPayment = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      amount: '1000',
      allocations: [{ invoiceId, amount: '2000' }],
    });
    expect(moreThanPayment.statusCode).toBe(409);
    expect(await t.get<Payment[]>('/payments')).toHaveLength(0);

    const wrongKind = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      amount: '100',
      allocations: [{ purchaseId: t.older.id, amount: '100' }],
    });
    expect(wrongKind.statusCode).toBe(400);
    const otherBuyer = await t.post('/partners', {
      kind: 'business',
      name: 'Other',
      roles: ['buyer'],
    });
    const notTheirs = await t.pay({
      partnerId: otherBuyer.id,
      direction: 'in',
      amount: '100',
      allocations: [{ invoiceId, amount: '100' }],
    });
    expect(notTheirs.statusCode).toBe(400);
    expect(notTheirs.json()).toMatchObject({
      errors: [expect.objectContaining({ message: 'That invoice is for a different buyer' })],
    });
    const noCode = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      method: 'mobile_money',
      amount: '100',
    });
    expect(noCode.statusCode).toBe(400);
    const future = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      amount: '100',
      paymentDate: '2999-01-01',
    });
    expect(future.statusCode).toBe(400);
  });

  it("won't record the same transaction code twice, unless the first was reversed", async () => {
    const t = await trader();
    const first = (
      await t.pay({
        partnerId: t.hotel.id,
        direction: 'in',
        method: 'mobile_money',
        reference: 'QK55DUP',
        amount: '100',
      })
    ).json<Payment>();
    const again = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      method: 'mobile_money',
      reference: 'qk55dup',
      amount: '100',
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({
      code: 'DUPLICATE_REFERENCE',
      detail: expect.stringContaining(first.number),
    });
    await t.post(`/payments/${first.id}/reverse`, { version: first.version, reason: 'Typo' });
    const afterReversal = await t.pay({
      partnerId: t.hotel.id,
      direction: 'in',
      method: 'mobile_money',
      reference: 'QK55DUP',
      amount: '100',
    });
    expect(afterReversal.statusCode).toBe(201);
  });
});

describe('reversals', () => {
  it('reverses a payment once, reopening what it settled', async () => {
    const t = await trader();
    const sale = await t.sell('10');
    const payment = (
      await t.pay({ partnerId: t.hotel.id, direction: 'in', amount: '4500' })
    ).json<Payment>();
    expect((await t.sale(sale.id)).payment?.status).toBe('paid');

    const stale = await t.client.request('POST', `${t.base}/payments/${payment.id}/reverse`, {
      body: { version: payment.version + 1, reason: 'Bounced' },
    });
    expect(stale.statusCode).toBe(412);
    const reversed = await t.post<Payment>(`/payments/${payment.id}/reverse`, {
      version: payment.version,
      reason: 'Cheque bounced',
    });
    expect(reversed).toMatchObject({
      reversed: { reason: 'Cheque bounced' },
      unallocated: '0.00',
      version: payment.version + 1,
    });
    expect((await t.sale(sale.id)).payment?.status).toBe('unpaid');
    expect((await t.get<Balances>('/balances')).receivable).toBe('4500.00');

    const twice = await t.client.request('POST', `${t.base}/payments/${payment.id}/reverse`, {
      body: { version: reversed.version, reason: 'Again' },
    });
    expect(twice.json()).toMatchObject({ code: 'PAYMENT_REVERSED' });
    const reuse = await t.client.request('POST', `${t.base}/payments/${payment.id}/allocate`, {
      body: {},
    });
    expect(reuse.json()).toMatchObject({ code: 'PAYMENT_REVERSED' });
    // The statement leaves the reversed payment out.
    const account = await t.get<Account>(`/partners/${t.hotel.id}/account`);
    expect(account.statement.map((e) => e.kind)).toEqual(['invoice']);
  });
});

describe('concurrency', () => {
  it('two payments at once cannot settle the same invoice twice', async () => {
    const t = await trader();
    const sale = await t.sell('10'); // 4,500
    const invoiceId = sale.invoice?.id ?? '';
    const results = await Promise.all(
      [1, 2].map(() =>
        t.pay({
          partnerId: t.hotel.id,
          direction: 'in',
          amount: '4500',
          allocations: [{ invoiceId, amount: '4500' }],
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await t.sale(sale.id)).payment).toMatchObject({ paid: '4500.00', status: 'paid' });

    // Oldest-first payments at the same time share what is owed and keep the rest as credit.
    const second = await t.sell('10');
    const both = await Promise.all(
      [1, 2].map(() => t.pay({ partnerId: t.hotel.id, direction: 'in', amount: '3000' })),
    );
    expect(both.map((r) => r.statusCode)).toEqual([201, 201]);
    expect((await t.sale(second.id)).payment).toMatchObject({ paid: '4500.00', status: 'paid' });
    const hotel = (await t.get<Balances>('/balances')).partners.find(
      (p) => p.partnerId === t.hotel.id,
    );
    expect(hotel).toMatchObject({ receivable: '0.00', credit: '1500.00' });
  });
});

describe('access', () => {
  it('viewers see balances and payments but cannot record them', async () => {
    const t = await trader();
    await t.pay({ partnerId: t.fisher.id, direction: 'out', amount: '100' });
    const viewerPhone = nextPhone();
    await t.client.request('POST', `${t.base}/members/invitations`, {
      body: { phone: viewerPhone, displayName: 'Viewer', roleKeys: ['viewer'] },
    });
    const viewer = new Client(app);
    await signIn(viewer, sms, viewerPhone);
    await viewer.request('POST', `/v1/me/invitations/${t.orgId}/accept`);
    expect((await viewer.request('GET', `${t.base}/payments`)).json<Payment[]>()).toHaveLength(1);
    expect((await viewer.request('GET', `${t.base}/balances`)).statusCode).toBe(200);
    const pay = await viewer.request('POST', `${t.base}/payments`, {
      body: { partnerId: t.fisher.id, direction: 'out', method: 'cash', amount: '100' },
    });
    expect(pay.statusCode).toBe(403);
  });

  it("can't see or settle another organisation's documents", async () => {
    const a = await trader();
    const b = await trader();
    const sale = await a.sell('1');
    const payment = (
      await a.pay({ partnerId: a.hotel.id, direction: 'in', amount: '450' })
    ).json<Payment>();
    expect((await b.client.request('GET', `${b.base}/payments/${payment.id}`)).statusCode).toBe(
      404,
    );
    expect(
      (await b.client.request('GET', `${b.base}/partners/${a.hotel.id}/account`)).statusCode,
    ).toBe(404);
    const borrowed = await b.pay({
      partnerId: b.hotel.id,
      direction: 'in',
      amount: '450',
      allocations: [{ invoiceId: sale.invoice?.id, amount: '450' }],
    });
    expect(borrowed.statusCode).toBe(400);
    expect((await a.sale(sale.id)).payment?.status).toBe('paid');
  });
});
