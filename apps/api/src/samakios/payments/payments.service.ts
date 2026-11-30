import type {
  AllocationInputSchema,
  Balances,
  CreatePaymentSchema,
  ListPaymentsQuerySchema,
  PartnerAccount,
  PartnerBalance,
  Payment,
  PayNowSchema,
} from '@blue/contracts';
import {
  invoices,
  paymentAllocations,
  payments,
  purchases,
  salesOrders,
  tradingPartners,
  type Transaction,
} from '@blue/database';
import { newId, type Id } from '@blue/primitives';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { TenantDatabase } from '../../kernel/database/tenant-database.js';
import { pgError, UNIQUE_VIOLATION } from '../../kernel/database/pg-error.js';
import { AppError, type FieldError } from '../../kernel/errors/app-error.js';
import { OutboxService } from '../../kernel/outbox/outbox.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { nextNumber } from '../shared/document-numbers.js';
import {
  formatMoney,
  orgSettings,
  priceToMinor,
  type OrgSettings,
} from '../shared/trading-rules.js';
import {
  allocatedByPayment,
  openInvoices,
  openPayments,
  openPurchases,
  type OpenInvoice,
  type OpenPurchase,
} from './ledger.js';

type CreateInput = z.output<typeof CreatePaymentSchema>;
type ListQuery = z.output<typeof ListPaymentsQuerySchema>;
type AllocationInput = z.output<typeof AllocationInputSchema>;
type PayNow = z.output<typeof PayNowSchema>;
type PaymentRow = typeof payments.$inferSelect;

/** A document a payment can settle: an invoice (money in) or a confirmed purchase (money out). */
interface OpenDocument {
  id: string;
  number: string;
  outstandingMinor: bigint;
}

const DUPLICATE_REFERENCE_KEY = 'payments_org_method_reference_key';

/**
 * Payments (DATABASE.md §3.5 "Trading"): money in from buyers and out to suppliers, recorded by
 * hand with the mobile-money or bank reference. A payment settles invoices or purchases through
 * allocations (part-payments and one payment for many documents included); what is left is
 * credit: an advance to a fisher, or a buyer's deposit, used later. Payments are reversed, never
 * edited or deleted.
 *
 * Concurrency: allocating locks the payment, then the documents' rows in id order (an invoice
 * through its sale, as invoices themselves are never updated), and only then reads what each
 * still owes. Two payments can't both settle the same unpaid amount.
 */
@Injectable()
export class PaymentsService {
  constructor(
    @Inject(TenantDatabase) private readonly tenantDb: TenantDatabase,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  list(query: ListQuery): Promise<Payment[]> {
    return this.tenantDb.inTenant(async (tx) => {
      const filters: (SQL | undefined)[] = [
        query.direction ? eq(payments.direction, query.direction) : undefined,
        query.partnerId ? eq(payments.partnerId, query.partnerId) : undefined,
        query.from ? gte(payments.paymentDate, query.from) : undefined,
        query.to ? lte(payments.paymentDate, query.to) : undefined,
      ];
      const rows = await tx
        .select()
        .from(payments)
        .where(and(...filters))
        .orderBy(desc(payments.paymentDate), desc(payments.createdAt));
      return withDetails(tx, rows, await orgSettings(tx));
    });
  }

  get(paymentId: Id): Promise<Payment> {
    return this.tenantDb.inTenant(async (tx) => {
      const [row] = await tx.select().from(payments).where(eq(payments.id, paymentId));
      if (!row) throw AppError.notFound();
      return (await withDetails(tx, [row], await orgSettings(tx)))[0] as Payment;
    });
  }

  create(input: CreateInput): Promise<Payment> {
    return this.tenantDb
      .inTenant(async (tx) => {
        const settings = await orgSettings(tx);
        const paymentDate = input.paymentDate ?? settings.today;
        const errors: FieldError[] = [];
        const [partner] = await tx
          .select({ id: tradingPartners.id })
          .from(tradingPartners)
          .where(eq(tradingPartners.id, input.partnerId));
        if (!partner) {
          errors.push({ path: 'partnerId', code: 'unknown', message: 'Unknown partner' });
        }
        if (paymentDate > settings.today) {
          errors.push({
            path: 'paymentDate',
            code: 'in_future',
            message: 'A payment cannot be dated in the future',
          });
        }
        const amountMinor = priceToMinor(input.amount, settings.currency, settings, 'amount');
        if (amountMinor <= 0n) {
          errors.push({ path: 'amount', code: 'too_small', message: 'Enter an amount above zero' });
        }
        errors.push(...allocationKindErrors(input.direction, input.allocations));
        if (errors.length > 0) throw AppError.validation(errors);

        const payment = await this.insertPayment(tx, settings, {
          direction: input.direction,
          partnerId: input.partnerId,
          paymentDate,
          method: input.method,
          reference: input.reference ?? null,
          amountMinor,
          notes: input.notes ?? null,
        });
        if (input.allocations) {
          await this.allocateInTx(tx, payment, settings, input.allocations);
        } else if (input.apply === 'oldest_first') {
          await this.allocateInTx(tx, payment, settings, 'oldest_first');
        }
        return (await withDetails(tx, [payment], settings))[0] as Payment;
      })
      .catch(rethrowDuplicateReference);
  }

  /** Uses a payment's remaining credit: on the given documents, or the oldest open ones. */
  allocate(paymentId: Id, allocations: AllocationInput[] | undefined): Promise<Payment> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for('update');
      if (!payment) throw AppError.notFound();
      if (payment.reversedAt) {
        throw new AppError({
          status: 409,
          code: 'PAYMENT_REVERSED',
          title: 'This payment was reversed',
          detail: `${payment.number} was reversed, so it can't settle anything.`,
        });
      }
      const kindErrors = allocationKindErrors(payment.direction, allocations);
      if (kindErrors.length > 0) throw AppError.validation(kindErrors);
      const allocated = await this.allocateInTx(
        tx,
        payment,
        settings,
        allocations ?? 'oldest_first',
      );
      if (allocated === 0n) {
        const remaining =
          payment.amountMinor -
          ((await allocatedByPayment(tx, [payment.id])).get(payment.id) ?? 0n);
        throw new AppError({
          status: 409,
          code: 'NOTHING_TO_SETTLE',
          title:
            remaining === 0n ? 'This payment is already fully allocated' : 'Nothing open to settle',
          detail:
            remaining === 0n
              ? `All of ${payment.number} is already allocated.`
              : payment.direction === 'in'
                ? 'This buyer has no unpaid invoices.'
                : 'Nothing is owed to this supplier.',
        });
      }
      return (await withDetails(tx, [payment], settings))[0] as Payment;
    });
  }

  reverse(paymentId: Id, input: { version: number; reason: string }): Promise<Payment> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for('update');
      if (!payment) throw AppError.notFound();
      if (payment.version !== input.version) {
        throw new AppError({
          status: 412,
          code: 'STALE_VERSION',
          title: 'This payment was changed by someone else',
          detail: `You last saw version ${input.version}; the current version is ${payment.version}. Reload and try again.`,
        });
      }
      if (payment.reversedAt) {
        throw new AppError({
          status: 409,
          code: 'PAYMENT_REVERSED',
          title: 'This payment is already reversed',
          detail: `${payment.number} was reversed: ${payment.reversalReason ?? ''}`,
        });
      }
      const [reversed] = await tx
        .update(payments)
        .set({
          reversedAt: new Date(),
          reversalReason: input.reason,
          version: sql`${payments.version} + 1`,
        })
        .where(eq(payments.id, payment.id))
        .returning();
      if (!reversed) throw new Error('payment reverse matched no row despite lock');
      const amount = formatMoney(payment.amountMinor, payment.currency, settings);
      await this.audit.record(tx, {
        action: 'payment.reversed',
        entityType: 'payment',
        entityId: payment.id as Id,
        changes: { number: payment.number, amount, reason: input.reason },
      });
      await this.outbox.enqueue(tx, {
        eventType: 'payment.reversed',
        aggregateType: 'payment',
        aggregateId: payment.id as Id,
        payload: {
          paymentId: payment.id,
          number: payment.number,
          partnerId: payment.partnerId,
          direction: payment.direction,
          amount,
          currency: payment.currency,
        },
      });
      return (await withDetails(tx, [reversed], settings))[0] as Payment;
    });
  }

  /**
   * Paid on the spot with a purchase or sale: a payment allocated to that one document, in the
   * caller's transaction. The document has just been confirmed or invoiced, so nothing else can
   * have been allocated to it yet.
   */
  async recordForDocument(
    tx: Transaction,
    settings: OrgSettings,
    payNow: PayNow,
    document: {
      kind: 'invoice' | 'purchase';
      id: string;
      partnerId: string;
      date: string;
      totalMinor: bigint;
    },
  ): Promise<void> {
    const amountMinor = payNow.amount
      ? priceToMinor(payNow.amount, settings.currency, settings, 'payment.amount')
      : document.totalMinor;
    if (amountMinor <= 0n) {
      throw AppError.validation([
        {
          path: 'payment.amount',
          code: 'too_small',
          message: document.totalMinor === 0n ? 'Nothing to pay' : 'Enter an amount above zero',
        },
      ]);
    }
    if (amountMinor > document.totalMinor) {
      throw AppError.validation([
        {
          path: 'payment.amount',
          code: 'too_large',
          message: `More than the total of ${formatMoney(document.totalMinor, settings.currency, settings)}; record anything extra under Payments`,
        },
      ]);
    }
    const payment = await this.insertPayment(tx, settings, {
      direction: document.kind === 'invoice' ? 'in' : 'out',
      partnerId: document.partnerId,
      paymentDate: document.date,
      method: payNow.method,
      reference: payNow.reference ?? null,
      amountMinor,
      notes: null,
    });
    await this.allocateInTx(tx, payment, settings, [
      document.kind === 'invoice'
        ? { invoiceId: document.id, amount: formatMoney(amountMinor, settings.currency, settings) }
        : {
            purchaseId: document.id,
            amount: formatMoney(amountMinor, settings.currency, settings),
          },
    ]);
  }

  balances(): Promise<Balances> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const open = await openPositions(tx, settings.today);
      const partners = [...open.byPartner.values()]
        .map((p) => ({ ...p, net: p.receivable - p.payable - p.credit + p.advances }))
        .sort((a, b) => {
          const size = (n: bigint) => (n < 0n ? -n : n);
          const bySize = size(b.net) - size(a.net);
          return bySize > 0n ? 1 : bySize < 0n ? -1 : a.partnerId.localeCompare(b.partnerId);
        });
      const money = (minor: bigint) => formatMoney(minor, settings.currency, settings);
      const total = (field: keyof Omit<Position, 'partnerId'>) =>
        money(partners.reduce((sum, p) => sum + p[field], 0n));
      return {
        currency: settings.currency,
        receivable: total('receivable'),
        overdue: total('overdue'),
        payable: total('payable'),
        credit: total('credit'),
        advances: total('advances'),
        partners: partners.map((p) => formatBalance(p, money)),
      };
    });
  }

  account(partnerId: Id): Promise<PartnerAccount> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const [partner] = await tx
        .select({ id: tradingPartners.id })
        .from(tradingPartners)
        .where(eq(tradingPartners.id, partnerId));
      if (!partner) throw AppError.notFound();
      const money = (minor: bigint) => formatMoney(minor, settings.currency, settings);

      const invoicesOpen = await openInvoices(tx, { partnerId });
      const purchasesOpen = await openPurchases(tx, { partnerId });
      const paymentsOpen = await openPayments(tx, { partnerId });
      const position = positionOf(partnerId, invoicesOpen, purchasesOpen, paymentsOpen, settings);

      // The statement: every invoice, confirmed purchase and payment that wasn't reversed.
      const entries: {
        date: string;
        at: Date;
        kind: 'invoice' | 'purchase' | 'payment_in' | 'payment_out';
        id: string;
        number: string;
        debit: bigint;
        credit: bigint;
      }[] = [];
      const partnerInvoices = await tx
        .select({
          id: invoices.id,
          number: invoices.number,
          date: invoices.issueDate,
          at: invoices.createdAt,
          total: invoices.totalMinor,
        })
        .from(invoices)
        .innerJoin(salesOrders, eq(salesOrders.id, invoices.salesOrderId))
        .where(eq(salesOrders.partnerId, partnerId));
      for (const i of partnerInvoices) {
        entries.push({ ...i, kind: 'invoice', debit: i.total, credit: 0n });
      }
      const partnerPurchases = await tx
        .select({
          id: purchases.id,
          number: purchases.number,
          date: purchases.purchaseDate,
          at: purchases.confirmedAt,
          total: purchases.totalMinor,
        })
        .from(purchases)
        .where(and(eq(purchases.partnerId, partnerId), eq(purchases.status, 'confirmed')));
      for (const p of partnerPurchases) {
        entries.push({
          ...p,
          at: p.at ?? new Date(0),
          kind: 'purchase',
          debit: 0n,
          credit: p.total,
        });
      }
      const partnerPayments = await tx
        .select({
          id: payments.id,
          number: payments.number,
          date: payments.paymentDate,
          at: payments.createdAt,
          direction: payments.direction,
          amount: payments.amountMinor,
        })
        .from(payments)
        .where(and(eq(payments.partnerId, partnerId), isNull(payments.reversedAt)));
      for (const p of partnerPayments) {
        entries.push({
          id: p.id,
          number: p.number,
          date: p.date,
          at: p.at,
          kind: p.direction === 'in' ? 'payment_in' : 'payment_out',
          debit: p.direction === 'out' ? p.amount : 0n,
          credit: p.direction === 'in' ? p.amount : 0n,
        });
      }
      entries.sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.at.getTime() - b.at.getTime() ||
          a.number.localeCompare(b.number),
      );
      let running = 0n;
      const statement = entries.map((e) => {
        running += e.debit - e.credit;
        return {
          date: e.date,
          kind: e.kind,
          id: e.id,
          number: e.number,
          debit: money(e.debit),
          credit: money(e.credit),
          balance: money(running),
        };
      });

      return {
        partnerId,
        currency: settings.currency,
        balance: formatBalance(
          {
            ...position,
            net: position.receivable - position.payable - position.credit + position.advances,
          },
          money,
        ),
        openInvoices: invoicesOpen.map((i) => ({
          invoiceId: i.id,
          saleId: i.saleId,
          number: i.number,
          issueDate: i.issueDate,
          dueDate: i.dueDate,
          total: money(i.totalMinor),
          paid: money(i.paidMinor),
          outstanding: money(i.outstandingMinor),
          overdue: i.dueDate !== null && i.dueDate < settings.today,
        })),
        openPurchases: purchasesOpen.map((p) => ({
          purchaseId: p.id,
          number: p.number,
          purchaseDate: p.purchaseDate,
          total: money(p.totalMinor),
          paid: money(p.paidMinor),
          outstanding: money(p.outstandingMinor),
        })),
        unallocatedPayments: paymentsOpen.map((p) => ({
          paymentId: p.id,
          number: p.number,
          direction: p.direction,
          paymentDate: p.paymentDate,
          amount: money(p.amountMinor),
          unallocated: money(p.unallocatedMinor),
        })),
        statement,
      };
    });
  }

  private async insertPayment(
    tx: Transaction,
    settings: OrgSettings,
    values: {
      direction: 'in' | 'out';
      partnerId: string;
      paymentDate: string;
      method: 'cash' | 'mobile_money' | 'bank';
      reference: string | null;
      amountMinor: bigint;
      notes: string | null;
    },
  ): Promise<PaymentRow> {
    if (values.reference) {
      const [existing] = await tx
        .select({ number: payments.number })
        .from(payments)
        .where(
          and(
            eq(payments.method, values.method),
            sql`upper(${payments.reference}) = upper(${values.reference})`,
            isNull(payments.reversedAt),
          ),
        );
      if (existing) throw duplicateReference(values.reference, existing.number);
    }
    const [payment] = await tx
      .insert(payments)
      .values({
        id: newId(),
        organisationId: sql`app.current_org_id()`,
        number:
          values.direction === 'in'
            ? await nextNumber(tx, 'receipt', 'RCT', values.paymentDate)
            : await nextNumber(tx, 'payment', 'PAY', values.paymentDate),
        currency: settings.currency,
        ...values,
      })
      .returning();
    if (!payment) throw new Error('payment insert returned no row');
    const amount = formatMoney(payment.amountMinor, payment.currency, settings);
    await this.audit.record(tx, {
      action: 'payment.recorded',
      entityType: 'payment',
      entityId: payment.id as Id,
      changes: {
        number: payment.number,
        direction: payment.direction,
        partnerId: payment.partnerId,
        paymentDate: payment.paymentDate,
        method: payment.method,
        reference: payment.reference,
        amount,
        currency: payment.currency,
      },
    });
    await this.outbox.enqueue(tx, {
      eventType: 'payment.recorded',
      aggregateType: 'payment',
      aggregateId: payment.id as Id,
      payload: {
        paymentId: payment.id,
        number: payment.number,
        partnerId: payment.partnerId,
        direction: payment.direction,
        amount,
        currency: payment.currency,
      },
    });
    return payment;
  }

  /**
   * Allocates (part of) what is left of a payment, locked or just inserted by the caller: to the
   * given documents, or to the partner's open documents oldest first. Returns the amount
   * allocated. Refuses (409) more than the payment has left or a document still owes.
   */
  private async allocateInTx(
    tx: Transaction,
    payment: PaymentRow,
    settings: OrgSettings,
    request: AllocationInput[] | 'oldest_first',
  ): Promise<bigint> {
    const money = (minor: bigint) => formatMoney(minor, payment.currency, settings);
    const already = (await allocatedByPayment(tx, [payment.id])).get(payment.id) ?? 0n;
    let remaining = payment.amountMinor - already;
    const isIn = payment.direction === 'in';

    // 1. Which documents, checked against the payment (before locking: they can't change).
    let ids: string[];
    let requested: Map<string, bigint> | null = null;
    if (request === 'oldest_first') {
      const open = isIn
        ? await openInvoices(tx, { partnerId: payment.partnerId })
        : await openPurchases(tx, { partnerId: payment.partnerId });
      ids = open.map((d) => d.id);
    } else {
      requested = new Map();
      const errors: FieldError[] = [];
      for (const [index, a] of request.entries()) {
        const id = (isIn ? a.invoiceId : a.purchaseId) as string;
        const amount = priceToMinor(
          a.amount,
          payment.currency,
          settings,
          `allocations.${index}.amount`,
        );
        if (amount <= 0n) {
          errors.push({
            path: `allocations.${index}.amount`,
            code: 'too_small',
            message: 'Enter an amount above zero',
          });
        }
        requested.set(id, (requested.get(id) ?? 0n) + amount);
      }
      ids = [...requested.keys()];
      errors.push(...(await this.documentErrors(tx, payment, request)));
      if (errors.length > 0) throw AppError.validation(errors);
    }
    if (ids.length === 0) return 0n;

    // 2. Lock the documents' rows in a fixed order, then read what each still owes.
    const documents = await lockOpenDocuments(tx, isIn, ids);

    // 3. Decide the amounts.
    const plan: { document: OpenDocument; amount: bigint }[] = [];
    if (requested) {
      const total = [...requested.values()].reduce((s, n) => s + n, 0n);
      if (total > remaining) {
        throw new AppError({
          status: 409,
          code: 'OVER_ALLOCATED',
          title: 'More than this payment has left',
          detail: `${payment.number} has ${money(remaining)} left to allocate; these allocations add up to ${money(total)}.`,
        });
      }
      for (const [id, amount] of requested) {
        const document = documents.get(id);
        const outstanding = document?.outstandingMinor ?? 0n;
        if (amount > outstanding) {
          const number = document?.number ?? (await documentNumber(tx, isIn, id));
          throw new AppError({
            status: 409,
            code: 'OVER_ALLOCATED',
            title: 'More than is owed',
            detail:
              outstanding === 0n
                ? `${number} is already paid.`
                : `${number} has ${money(outstanding)} left to pay, less than ${money(amount)}.`,
          });
        }
        if (document) plan.push({ document, amount });
      }
    } else {
      for (const id of ids) {
        if (remaining === 0n) break;
        const document = documents.get(id);
        if (!document || document.outstandingMinor === 0n) continue;
        const amount =
          remaining < document.outstandingMinor ? remaining : document.outstandingMinor;
        remaining -= amount;
        plan.push({ document, amount });
      }
    }
    if (plan.length === 0) return 0n;

    await tx.insert(paymentAllocations).values(
      plan.map(({ document, amount }) => ({
        id: newId(),
        organisationId: payment.organisationId,
        paymentId: payment.id,
        invoiceId: isIn ? document.id : null,
        purchaseId: isIn ? null : document.id,
        amountMinor: amount,
      })),
    );
    const allocated = plan.reduce((sum, p) => sum + p.amount, 0n);
    await this.audit.record(tx, {
      action: 'payment.allocated',
      entityType: 'payment',
      entityId: payment.id as Id,
      changes: {
        number: payment.number,
        allocations: plan.map((p) => ({ document: p.document.number, amount: money(p.amount) })),
      },
    });
    return allocated;
  }

  /** Each requested document exists, belongs to the payment's partner and can be settled. */
  private async documentErrors(
    tx: Transaction,
    payment: PaymentRow,
    request: AllocationInput[],
  ): Promise<FieldError[]> {
    const errors: FieldError[] = [];
    if (payment.direction === 'in') {
      const ids = request.map((a) => a.invoiceId as string);
      const rows = await tx
        .select({ id: invoices.id, currency: invoices.currency, partnerId: salesOrders.partnerId })
        .from(invoices)
        .innerJoin(salesOrders, eq(salesOrders.id, invoices.salesOrderId))
        .where(inArray(invoices.id, ids));
      for (const [index, a] of request.entries()) {
        const row = rows.find((r) => r.id === a.invoiceId);
        const problem = !row
          ? 'Unknown invoice'
          : row.partnerId !== payment.partnerId
            ? 'That invoice is for a different buyer'
            : row.currency !== payment.currency
              ? 'That invoice is in a different currency'
              : null;
        if (problem) {
          errors.push({
            path: `allocations.${index}.invoiceId`,
            code: 'invalid',
            message: problem,
          });
        }
      }
    } else {
      const ids = request.map((a) => a.purchaseId as string);
      const rows = await tx
        .select({
          id: purchases.id,
          currency: purchases.currency,
          partnerId: purchases.partnerId,
          status: purchases.status,
        })
        .from(purchases)
        .where(inArray(purchases.id, ids));
      for (const [index, a] of request.entries()) {
        const row = rows.find((r) => r.id === a.purchaseId);
        const problem = !row
          ? 'Unknown purchase'
          : row.partnerId !== payment.partnerId
            ? 'That purchase is from a different supplier'
            : row.status !== 'confirmed'
              ? `That purchase is ${row.status}; only received purchases are paid`
              : row.currency !== payment.currency
                ? 'That purchase is in a different currency'
                : null;
        if (problem) {
          errors.push({
            path: `allocations.${index}.purchaseId`,
            code: 'invalid',
            message: problem,
          });
        }
      }
    }
    return errors;
  }
}

/** Money in settles invoices; money out settles purchases. */
function allocationKindErrors(
  direction: 'in' | 'out',
  allocations: AllocationInput[] | undefined,
): FieldError[] {
  return (allocations ?? []).flatMap((a, index) =>
    direction === 'in' && a.invoiceId === undefined
      ? [
          {
            path: `allocations.${index}`,
            code: 'wrong_document',
            message: 'Money received settles invoices',
          },
        ]
      : direction === 'out' && a.purchaseId === undefined
        ? [
            {
              path: `allocations.${index}`,
              code: 'wrong_document',
              message: 'Money paid out settles purchases',
            },
          ]
        : [],
  );
}

/**
 * Locks the documents' rows (sales for invoices, purchases) in id order, then reads what each
 * still owes. Documents with nothing left are absent from the result.
 */
async function lockOpenDocuments(
  tx: Transaction,
  isIn: boolean,
  ids: string[],
): Promise<Map<string, OpenDocument>> {
  if (isIn) {
    const saleIds = await tx
      .select({ saleId: invoices.salesOrderId })
      .from(invoices)
      .where(inArray(invoices.id, ids));
    await tx
      .select({ id: salesOrders.id })
      .from(salesOrders)
      .where(
        inArray(
          salesOrders.id,
          saleIds.map((s) => s.saleId),
        ),
      )
      .orderBy(asc(salesOrders.id))
      .for('update');
    const open = await openInvoices(tx, { invoiceIds: ids });
    return new Map(open.map((d: OpenInvoice) => [d.id, d]));
  }
  await tx
    .select({ id: purchases.id })
    .from(purchases)
    .where(inArray(purchases.id, ids))
    .orderBy(asc(purchases.id))
    .for('update');
  const open = await openPurchases(tx, { purchaseIds: ids });
  return new Map(open.map((d: OpenPurchase) => [d.id, d]));
}

async function documentNumber(tx: Transaction, isIn: boolean, id: string): Promise<string> {
  const [row] = isIn
    ? await tx.select({ number: invoices.number }).from(invoices).where(eq(invoices.id, id))
    : await tx.select({ number: purchases.number }).from(purchases).where(eq(purchases.id, id));
  return row?.number ?? 'That document';
}

interface Position {
  partnerId: string;
  receivable: bigint;
  overdue: bigint;
  payable: bigint;
  credit: bigint;
  advances: bigint;
}

function positionOf(
  partnerId: string,
  invoicesOpen: OpenInvoice[],
  purchasesOpen: OpenPurchase[],
  paymentsOpen: Awaited<ReturnType<typeof openPayments>>,
  settings: OrgSettings,
): Position {
  const position: Position = {
    partnerId,
    receivable: 0n,
    overdue: 0n,
    payable: 0n,
    credit: 0n,
    advances: 0n,
  };
  for (const i of invoicesOpen) {
    position.receivable += i.outstandingMinor;
    if (i.dueDate !== null && i.dueDate < settings.today) position.overdue += i.outstandingMinor;
  }
  for (const p of purchasesOpen) position.payable += p.outstandingMinor;
  for (const p of paymentsOpen) {
    if (p.direction === 'in') position.credit += p.unallocatedMinor;
    else position.advances += p.unallocatedMinor;
  }
  return position;
}

/** Every partner with an open invoice, purchase or unallocated payment. */
async function openPositions(
  tx: Transaction,
  today: string,
): Promise<{ byPartner: Map<string, Position> }> {
  const byPartner = new Map<string, Position>();
  const of = (partnerId: string) => {
    let p = byPartner.get(partnerId);
    if (!p) {
      p = { partnerId, receivable: 0n, overdue: 0n, payable: 0n, credit: 0n, advances: 0n };
      byPartner.set(partnerId, p);
    }
    return p;
  };
  for (const i of await openInvoices(tx)) {
    const p = of(i.partnerId);
    p.receivable += i.outstandingMinor;
    if (i.dueDate !== null && i.dueDate < today) p.overdue += i.outstandingMinor;
  }
  for (const d of await openPurchases(tx)) of(d.partnerId).payable += d.outstandingMinor;
  for (const d of await openPayments(tx)) {
    if (d.direction === 'in') of(d.partnerId).credit += d.unallocatedMinor;
    else of(d.partnerId).advances += d.unallocatedMinor;
  }
  return { byPartner };
}

function formatBalance(
  p: Position & { net: bigint },
  money: (minor: bigint) => string,
): PartnerBalance {
  return {
    partnerId: p.partnerId,
    receivable: money(p.receivable),
    overdue: money(p.overdue),
    payable: money(p.payable),
    credit: money(p.credit),
    advances: money(p.advances),
    net: money(p.net),
  };
}

function duplicateReference(reference: string, existing?: string): AppError {
  return new AppError({
    status: 409,
    code: 'DUPLICATE_REFERENCE',
    title: 'This transaction code is already recorded',
    detail: existing
      ? `${reference} is already recorded as ${existing}.`
      : `${reference} is already recorded.`,
  });
}

/**
 * Two people recording the same M-Pesa code at the same moment: the second insert breaks the
 * unique index after the check passed. Turns that into the same 409; anything else is rethrown.
 */
export function rethrowDuplicateReference(error: unknown): never {
  const { code, constraint } = pgError(error);
  if (code === UNIQUE_VIOLATION && constraint === DUPLICATE_REFERENCE_KEY) {
    throw new AppError({
      status: 409,
      code: 'DUPLICATE_REFERENCE',
      title: 'This transaction code is already recorded',
      detail: 'Someone recorded the same transaction code a moment ago.',
    });
  }
  throw error;
}

async function withDetails(
  tx: Transaction,
  rows: PaymentRow[],
  settings: OrgSettings,
): Promise<Payment[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const allocations = await tx
    .select({
      id: paymentAllocations.id,
      paymentId: paymentAllocations.paymentId,
      invoiceId: paymentAllocations.invoiceId,
      purchaseId: paymentAllocations.purchaseId,
      saleId: invoices.salesOrderId,
      invoiceNumber: invoices.number,
      purchaseNumber: purchases.number,
      amountMinor: paymentAllocations.amountMinor,
      createdAt: paymentAllocations.createdAt,
    })
    .from(paymentAllocations)
    .leftJoin(invoices, eq(invoices.id, paymentAllocations.invoiceId))
    .leftJoin(purchases, eq(purchases.id, paymentAllocations.purchaseId))
    .where(inArray(paymentAllocations.paymentId, ids))
    .orderBy(asc(paymentAllocations.createdAt), asc(paymentAllocations.id));
  return rows.map((row) => {
    const money = (minor: bigint) => formatMoney(minor, row.currency, settings);
    const own = allocations.filter((a) => a.paymentId === row.id);
    const allocated = own.reduce((sum, a) => sum + a.amountMinor, 0n);
    return {
      id: row.id,
      number: row.number,
      direction: row.direction,
      partnerId: row.partnerId,
      paymentDate: row.paymentDate,
      method: row.method,
      reference: row.reference,
      currency: row.currency,
      amount: money(row.amountMinor),
      allocated: money(allocated),
      unallocated: money(row.reversedAt ? 0n : row.amountMinor - allocated),
      notes: row.notes,
      reversed:
        row.reversedAt && row.reversalReason
          ? { at: row.reversedAt.toISOString(), reason: row.reversalReason }
          : null,
      allocations: own.map((a) => ({
        id: a.id,
        invoiceId: a.invoiceId,
        purchaseId: a.purchaseId,
        saleId: a.saleId,
        documentNumber: a.invoiceNumber ?? a.purchaseNumber ?? '',
        amount: money(a.amountMinor),
        createdAt: a.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
      version: row.version,
    };
  });
}
