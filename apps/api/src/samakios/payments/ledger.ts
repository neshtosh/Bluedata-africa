// What has been paid against what (DATABASE.md §3.5 "Trading"). Amounts paid are never stored
// on invoices or purchases: they are summed from the allocations of payments that have not been
// reversed, so a reversal reopens exactly what it had settled.
import type { DocumentPayment } from '@blue/contracts';
import {
  invoices,
  paymentAllocations,
  payments,
  purchases,
  salesOrders,
  type Transaction,
} from '@blue/database';
import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { formatMoney, type OrgSettings } from '../shared/trading-rules.js';

/** Sum of non-reversed allocations per invoice (absent: nothing paid). */
export async function paidByInvoice(
  tx: Transaction,
  invoiceIds: string[],
): Promise<Map<string, bigint>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await tx
    .select({
      id: paymentAllocations.invoiceId,
      paid: sql<string>`sum(${paymentAllocations.amountMinor})`,
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(and(inArray(paymentAllocations.invoiceId, invoiceIds), isNull(payments.reversedAt)))
    .groupBy(paymentAllocations.invoiceId);
  return new Map(rows.flatMap((r) => (r.id ? [[r.id, BigInt(r.paid)] as const] : [])));
}

/** Sum of non-reversed allocations per purchase (absent: nothing paid). */
export async function paidByPurchase(
  tx: Transaction,
  purchaseIds: string[],
): Promise<Map<string, bigint>> {
  if (purchaseIds.length === 0) return new Map();
  const rows = await tx
    .select({
      id: paymentAllocations.purchaseId,
      paid: sql<string>`sum(${paymentAllocations.amountMinor})`,
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(and(inArray(paymentAllocations.purchaseId, purchaseIds), isNull(payments.reversedAt)))
    .groupBy(paymentAllocations.purchaseId);
  return new Map(rows.flatMap((r) => (r.id ? [[r.id, BigInt(r.paid)] as const] : [])));
}

/** Allocated so far per payment (all its allocations: a reversed payment is not reused). */
export async function allocatedByPayment(
  tx: Transaction,
  paymentIds: string[],
): Promise<Map<string, bigint>> {
  if (paymentIds.length === 0) return new Map();
  const rows = await tx
    .select({
      id: paymentAllocations.paymentId,
      allocated: sql<string>`sum(${paymentAllocations.amountMinor})`,
    })
    .from(paymentAllocations)
    .where(inArray(paymentAllocations.paymentId, paymentIds))
    .groupBy(paymentAllocations.paymentId);
  return new Map(rows.map((r) => [r.id, BigInt(r.allocated)]));
}

export function documentPayment(
  totalMinor: bigint,
  paidMinor: bigint,
  currency: string,
  settings: OrgSettings,
): DocumentPayment {
  const outstanding = totalMinor > paidMinor ? totalMinor - paidMinor : 0n;
  return {
    paid: formatMoney(paidMinor, currency, settings),
    outstanding: formatMoney(outstanding, currency, settings),
    status: outstanding === 0n ? 'paid' : paidMinor === 0n ? 'unpaid' : 'partially_paid',
  };
}

export interface OpenInvoice {
  id: string;
  saleId: string;
  partnerId: string;
  number: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  totalMinor: bigint;
  paidMinor: bigint;
  outstandingMinor: bigint;
}

/** Invoices not yet fully paid, oldest first (optionally one partner's, or given ones). */
export async function openInvoices(
  tx: Transaction,
  filter: { partnerId?: string; invoiceIds?: string[] } = {},
): Promise<OpenInvoice[]> {
  const paid = tx
    .select({
      invoiceId: sql<string>`${paymentAllocations.invoiceId}`.as('invoice_id'),
      paid: sql<string>`sum(${paymentAllocations.amountMinor})`.as('paid'),
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(and(isNotNull(paymentAllocations.invoiceId), isNull(payments.reversedAt)))
    .groupBy(paymentAllocations.invoiceId)
    .as('paid_invoices');
  const paidMinor = sql<string>`coalesce(${paid.paid}, 0)`;
  const filters: (SQL | undefined)[] = [
    sql`${invoices.totalMinor} > ${paidMinor}`,
    filter.partnerId ? eq(salesOrders.partnerId, filter.partnerId) : undefined,
    filter.invoiceIds ? inArray(invoices.id, filter.invoiceIds) : undefined,
  ];
  const rows = await tx
    .select({
      id: invoices.id,
      saleId: invoices.salesOrderId,
      partnerId: salesOrders.partnerId,
      number: invoices.number,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      currency: invoices.currency,
      totalMinor: invoices.totalMinor,
      paid: paidMinor,
    })
    .from(invoices)
    .innerJoin(salesOrders, eq(salesOrders.id, invoices.salesOrderId))
    .leftJoin(paid, eq(paid.invoiceId, invoices.id))
    .where(and(...filters))
    .orderBy(asc(invoices.issueDate), asc(invoices.number));
  return rows.map(({ paid: p, ...row }) => ({
    ...row,
    paidMinor: BigInt(p),
    outstandingMinor: row.totalMinor - BigInt(p),
  }));
}

export interface OpenPurchase {
  id: string;
  partnerId: string;
  number: string;
  purchaseDate: string;
  currency: string;
  totalMinor: bigint;
  paidMinor: bigint;
  outstandingMinor: bigint;
}

/** Confirmed purchases not yet fully paid, oldest first (optionally one partner's, or given ones). */
export async function openPurchases(
  tx: Transaction,
  filter: { partnerId?: string; purchaseIds?: string[] } = {},
): Promise<OpenPurchase[]> {
  const paid = tx
    .select({
      purchaseId: sql<string>`${paymentAllocations.purchaseId}`.as('purchase_id'),
      paid: sql<string>`sum(${paymentAllocations.amountMinor})`.as('paid'),
    })
    .from(paymentAllocations)
    .innerJoin(payments, eq(payments.id, paymentAllocations.paymentId))
    .where(and(isNotNull(paymentAllocations.purchaseId), isNull(payments.reversedAt)))
    .groupBy(paymentAllocations.purchaseId)
    .as('paid_purchases');
  const paidMinor = sql<string>`coalesce(${paid.paid}, 0)`;
  const filters: (SQL | undefined)[] = [
    eq(purchases.status, 'confirmed'),
    sql`${purchases.totalMinor} > ${paidMinor}`,
    filter.partnerId ? eq(purchases.partnerId, filter.partnerId) : undefined,
    filter.purchaseIds ? inArray(purchases.id, filter.purchaseIds) : undefined,
  ];
  const rows = await tx
    .select({
      id: purchases.id,
      partnerId: purchases.partnerId,
      number: purchases.number,
      purchaseDate: purchases.purchaseDate,
      currency: purchases.currency,
      totalMinor: purchases.totalMinor,
      paid: paidMinor,
    })
    .from(purchases)
    .leftJoin(paid, eq(paid.purchaseId, purchases.id))
    .where(and(...filters))
    .orderBy(asc(purchases.purchaseDate), asc(purchases.number));
  return rows.map(({ paid: p, ...row }) => ({
    ...row,
    paidMinor: BigInt(p),
    outstandingMinor: row.totalMinor - BigInt(p),
  }));
}

export interface OpenPayment {
  id: string;
  partnerId: string;
  number: string;
  direction: 'in' | 'out';
  paymentDate: string;
  currency: string;
  amountMinor: bigint;
  unallocatedMinor: bigint;
}

/** Payments (not reversed) with credit left, oldest first. */
export async function openPayments(
  tx: Transaction,
  filter: { partnerId?: string } = {},
): Promise<OpenPayment[]> {
  const allocated = tx
    .select({
      paymentId: sql<string>`${paymentAllocations.paymentId}`.as('payment_id'),
      allocated: sql<string>`sum(${paymentAllocations.amountMinor})`.as('allocated'),
    })
    .from(paymentAllocations)
    .groupBy(paymentAllocations.paymentId)
    .as('allocated');
  const allocatedMinor = sql<string>`coalesce(${allocated.allocated}, 0)`;
  const rows = await tx
    .select({
      id: payments.id,
      partnerId: payments.partnerId,
      number: payments.number,
      direction: payments.direction,
      paymentDate: payments.paymentDate,
      currency: payments.currency,
      amountMinor: payments.amountMinor,
      allocated: allocatedMinor,
    })
    .from(payments)
    .leftJoin(allocated, eq(allocated.paymentId, payments.id))
    .where(
      and(
        isNull(payments.reversedAt),
        sql`${payments.amountMinor} > ${allocatedMinor}`,
        filter.partnerId ? eq(payments.partnerId, filter.partnerId) : undefined,
      ),
    )
    .orderBy(asc(payments.paymentDate), asc(payments.number));
  return rows.map(({ allocated: a, ...row }) => ({
    ...row,
    unallocatedMinor: row.amountMinor - BigInt(a),
  }));
}
