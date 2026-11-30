import type {
  CreateSaleSchema,
  FulfilSaleSchema,
  ListSalesQuerySchema,
  Sale,
} from '@blue/contracts';
import {
  batches,
  catalogueItems,
  inventoryBalances,
  inventoryMovements,
  invoices,
  saleBatchAllocations,
  salesLines,
  salesOrders,
  tradingPartners,
  type Transaction,
} from '@blue/database';
import { lineTotal, newId, type Id } from '@blue/primitives';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { TenantDatabase } from '../../kernel/database/tenant-database.js';
import { AppError, type FieldError } from '../../kernel/errors/app-error.js';
import { OutboxService } from '../../kernel/outbox/outbox.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { normaliseDecimal, ReferenceService } from '../../platform/reference/reference.service.js';
import {
  activeLocationId,
  changeBalance,
  grams,
  kgFromGrams,
  mulDiv,
  sumKg,
} from '../purchases/stock.js';
import { documentPayment, paidByInvoice } from '../payments/ledger.js';
import { PaymentsService, rethrowDuplicateReference } from '../payments/payments.service.js';
import { nextNumber } from '../shared/document-numbers.js';
import {
  formatMoney,
  kilograms,
  orgSettings,
  priceToMinor,
  type OrgSettings,
} from '../shared/trading-rules.js';

type CreateInput = z.output<typeof CreateSaleSchema>;
type ListQuery = z.output<typeof ListSalesQuerySchema>;
type FulfilInput = z.output<typeof FulfilSaleSchema>;
type SaleRow = typeof salesOrders.$inferSelect;
type LineRow = typeof salesLines.$inferSelect;

/**
 * Sales (DATABASE.md §3.5 "Trading"): a spot sale is recorded and fulfilled in one step; a quote
 * waits until the fish is delivered. Fulfilling takes the kilograms from batches (oldest catch
 * first, or the batch named on the line), through the append-only ledger, records which batches
 * each line used and what they cost, and issues the invoice, all in one transaction.
 */
@Injectable()
export class SalesService {
  constructor(
    @Inject(TenantDatabase) private readonly tenantDb: TenantDatabase,
    @Inject(ReferenceService) private readonly reference: ReferenceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  list(query: ListQuery): Promise<Sale[]> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const filters: (SQL | undefined)[] = [
        query.status ? eq(salesOrders.status, query.status) : undefined,
        query.partnerId ? eq(salesOrders.partnerId, query.partnerId) : undefined,
        query.from ? gte(salesOrders.saleDate, query.from) : undefined,
        query.to ? lte(salesOrders.saleDate, query.to) : undefined,
      ];
      const rows = await tx
        .select()
        .from(salesOrders)
        .where(and(...filters))
        .orderBy(desc(salesOrders.saleDate), desc(salesOrders.createdAt));
      return withDetails(tx, rows, settings);
    });
  }

  get(saleId: Id): Promise<Sale> {
    return this.tenantDb.inTenant(async (tx) => {
      const [row] = await tx.select().from(salesOrders).where(eq(salesOrders.id, saleId));
      if (!row) throw AppError.notFound();
      return (await withDetails(tx, [row], await orgSettings(tx)))[0] as Sale;
    });
  }

  async create(input: CreateInput): Promise<Sale> {
    const vocabulary = await this.reference.vocabulary();
    // A duplicate transaction code (paid on the spot) becomes a 409, not a 500.
    const pending = this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const saleDate = input.saleDate ?? settings.today;
      const errors: FieldError[] = [];

      const [buyer] = await tx
        .select()
        .from(tradingPartners)
        .where(eq(tradingPartners.id, input.partnerId));
      if (!buyer) {
        errors.push({ path: 'partnerId', code: 'unknown', message: 'Unknown buyer' });
      } else if (buyer.archivedAt) {
        errors.push({ path: 'partnerId', code: 'archived', message: `${buyer.name} is archived` });
      } else if (!buyer.isBuyer) {
        errors.push({
          path: 'partnerId',
          code: 'not_buyer',
          message: `${buyer.name} is not marked as a buyer`,
        });
      }
      if (input.fulfilNow && saleDate > settings.today) {
        errors.push({
          path: 'saleDate',
          code: 'in_future',
          message: 'Fish delivered now cannot have a future sale date',
        });
      }
      if (input.dueDate && input.dueDate < saleDate) {
        errors.push({
          path: 'dueDate',
          code: 'before_sale',
          message: 'Payment can only be due on or after the sale date',
        });
      }
      if (input.payment && !input.fulfilNow) {
        errors.push({
          path: 'payment',
          code: 'not_delivered',
          message:
            'Take payment with the sale only when the fish leaves now; otherwise on delivery',
        });
      }

      const items = await tx
        .select()
        .from(catalogueItems)
        .where(
          inArray(
            catalogueItems.id,
            input.lines.map((l) => l.catalogueItemId),
          ),
        );
      const namedBatches = input.lines.flatMap((l) => (l.batchId ? [l.batchId] : []));
      const batchRows = namedBatches.length
        ? await tx
            .select({ id: batches.id, catalogueItemId: batches.catalogueItemId })
            .from(batches)
            .where(inArray(batches.id, namedBatches))
        : [];

      const prepared: Omit<typeof salesLines.$inferInsert, 'salesOrderId' | 'organisationId'>[] =
        [];
      for (const [index, line] of input.lines.entries()) {
        const path = `lines.${index}`;
        const item = items.find((i) => i.id === line.catalogueItemId);
        if (!item) {
          errors.push({
            path: `${path}.catalogueItemId`,
            code: 'unknown',
            message: 'Unknown item',
          });
          continue;
        }
        if (line.batchId) {
          const batch = batchRows.find((b) => b.id === line.batchId);
          if (!batch || batch.catalogueItemId !== item.id) {
            errors.push({
              path: `${path}.batchId`,
              code: 'mismatch',
              message: batch ? 'That batch is a different item' : 'Unknown batch',
            });
            continue;
          }
        }
        const unitCode = line.unitCode ?? item.defaultUnitCode;
        const quantityKg = await kilograms(
          tx,
          vocabulary.units,
          item,
          unitCode,
          line.quantity,
          path,
        );
        const unitPriceMinor = priceToMinor(
          line.unitPrice,
          settings.currency,
          settings,
          `${path}.unitPrice`,
        );
        prepared.push({
          id: newId(),
          lineNo: index + 1,
          catalogueItemId: item.id,
          batchId: line.batchId ?? null,
          quantity: line.quantity,
          unitCode,
          quantityKg,
          unitPriceMinor,
          lineTotalMinor: lineTotal(line.quantity, unitPriceMinor),
        });
      }
      if (errors.length > 0 || !buyer) throw AppError.validation(errors);

      const id = newId();
      const totalMinor = prepared.reduce((sum, l) => sum + (l.lineTotalMinor ?? 0n), 0n);
      const [sale] = await tx
        .insert(salesOrders)
        .values({
          id,
          organisationId: sql`app.current_org_id()`,
          number: await nextNumber(tx, 'sale', 'SO', saleDate),
          partnerId: buyer.id,
          saleDate,
          currency: settings.currency,
          totalMinor,
          dueDate: input.dueDate ?? null,
          notes: input.notes ?? null,
        })
        .returning();
      if (!sale) throw new Error('sale insert returned no row');
      const lines = await tx
        .insert(salesLines)
        .values(
          prepared.map((l) => ({ ...l, organisationId: sale.organisationId, salesOrderId: id })),
        )
        .returning();

      await this.audit.record(tx, {
        action: 'sale.created',
        entityType: 'sale',
        entityId: id,
        changes: {
          number: sale.number,
          partnerId: buyer.id,
          saleDate,
          total: formatMoney(totalMinor, settings.currency, settings),
          currency: settings.currency,
          lines: lines.length,
          fulfilNow: input.fulfilNow,
        },
      });
      await this.outbox.enqueue(tx, {
        eventType: 'sale.created',
        aggregateType: 'sale',
        aggregateId: id,
        payload: { saleId: id, number: sale.number, status: 'quoted' },
      });

      const final = input.fulfilNow
        ? await this.fulfilInTx(tx, sale, lines, settings, {
            issueDate: saleDate,
            dueDate: input.dueDate,
            storageLocationId: input.storageLocationId,
          })
        : sale;
      if (input.payment) await this.paidOnDelivery(tx, settings, input.payment, final);
      return (await withDetails(tx, [final], settings))[0] as Sale;
    });
    return pending.catch(rethrowDuplicateReference);
  }

  fulfil(saleId: Id, input: FulfilInput): Promise<Sale> {
    const pending = this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const sale = await lockQuote(tx, saleId, input.version, 'fulfil');
      if (input.dueDate && input.dueDate < settings.today) {
        throw AppError.validation([
          {
            path: 'dueDate',
            code: 'before_sale',
            message: 'Payment can only be due on or after the invoice date',
          },
        ]);
      }
      const lines = await tx
        .select()
        .from(salesLines)
        .where(eq(salesLines.salesOrderId, saleId))
        .orderBy(asc(salesLines.lineNo));
      const final = await this.fulfilInTx(tx, sale, lines, settings, {
        issueDate: settings.today,
        dueDate: input.dueDate ?? sale.dueDate ?? undefined,
        storageLocationId: input.storageLocationId,
      });
      if (input.payment) await this.paidOnDelivery(tx, settings, input.payment, final);
      return (await withDetails(tx, [final], settings))[0] as Sale;
    });
    return pending.catch(rethrowDuplicateReference);
  }

  /** Paid when the fish left: money received from the buyer, settling the new invoice. */
  private async paidOnDelivery(
    tx: Transaction,
    settings: OrgSettings,
    payment: NonNullable<FulfilInput['payment']>,
    sale: SaleRow,
  ): Promise<void> {
    const [invoice] = await tx
      .select({ id: invoices.id, issueDate: invoices.issueDate, total: invoices.totalMinor })
      .from(invoices)
      .where(eq(invoices.salesOrderId, sale.id));
    if (!invoice) throw new Error('fulfilled sale has no invoice');
    await this.payments.recordForDocument(tx, settings, payment, {
      kind: 'invoice',
      id: invoice.id,
      partnerId: sale.partnerId,
      date: invoice.issueDate,
      totalMinor: invoice.total,
    });
  }

  cancel(saleId: Id, version: number): Promise<Sale> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const sale = await lockQuote(tx, saleId, version, 'cancel');
      const [cancelled] = await tx
        .update(salesOrders)
        .set({
          status: 'cancelled',
          cancelledAt: new Date(),
          version: sql`${salesOrders.version} + 1`,
        })
        .where(eq(salesOrders.id, sale.id))
        .returning();
      if (!cancelled) throw new Error('sale cancel matched no row despite lock');
      await this.audit.record(tx, {
        action: 'sale.cancelled',
        entityType: 'sale',
        entityId: sale.id as Id,
        changes: { number: sale.number },
      });
      await this.outbox.enqueue(tx, {
        eventType: 'sale.cancelled',
        aggregateType: 'sale',
        aggregateId: sale.id as Id,
        payload: { saleId: sale.id, number: sale.number },
      });
      return (await withDetails(tx, [cancelled], settings))[0] as Sale;
    });
  }

  /**
   * Takes each line's kilograms from stock (oldest catch first, or the named batch; optionally
   * from one location only), records the allocations and their cost, and issues the invoice.
   * Runs in the caller's transaction: if any line can't be filled, nothing is taken.
   */
  private async fulfilInTx(
    tx: Transaction,
    sale: SaleRow,
    lines: LineRow[],
    settings: OrgSettings,
    options: {
      issueDate: string;
      dueDate?: string | undefined;
      storageLocationId?: string | undefined;
    },
  ): Promise<SaleRow> {
    const onlyFrom = options.storageLocationId
      ? await activeLocationId(tx, options.storageLocationId, 'storageLocationId')
      : undefined;
    // Lock every stock row this sale could touch, up front and in one fixed order (batch, then
    // location). Two sales of several items in opposite orders would otherwise each hold one
    // item and wait for the other (a deadlock Postgres resolves by failing one of them).
    const saleBatchIds = await tx
      .select({ id: batches.id })
      .from(batches)
      .where(
        inArray(
          batches.catalogueItemId,
          lines.map((l) => l.catalogueItemId),
        ),
      );
    if (saleBatchIds.length > 0) {
      await tx
        .select({ batchId: inventoryBalances.batchId })
        .from(inventoryBalances)
        .where(
          inArray(
            inventoryBalances.batchId,
            saleBatchIds.map((b) => b.id),
          ),
        )
        .orderBy(asc(inventoryBalances.batchId), asc(inventoryBalances.storageLocationId))
        .for('update');
    }
    let saleCost = 0n;
    const allocatedBatches = new Set<string>();

    for (const line of lines) {
      let remaining = grams(line.quantityKg);
      // Fresh read per line: earlier lines of this sale have already reduced the balances.
      // The item's batches, oldest catch first (then received date, then number).
      const itemBatches = await tx
        .select({
          id: batches.id,
          number: batches.number,
          costMinor: batches.costMinor,
          received: batches.quantityKgReceived,
        })
        .from(batches)
        .where(
          and(
            eq(batches.catalogueItemId, line.catalogueItemId),
            line.batchId ? eq(batches.id, line.batchId) : undefined,
          ),
        )
        .orderBy(asc(batches.catchOrHarvestDate), asc(batches.receivedOn), asc(batches.number));
      const order = new Map(itemBatches.map((batch, index) => [batch.id, index]));
      // Their stock rows, locked (a single-table query: FOR UPDATE can't name a schema-qualified
      // table in a join). Concurrent sales of the same fish wait here, then see what is left.
      const balances = itemBatches.length
        ? await tx
            .select()
            .from(inventoryBalances)
            .where(
              and(
                inArray(
                  inventoryBalances.batchId,
                  itemBatches.map((batch) => batch.id),
                ),
                gt(inventoryBalances.quantityKg, '0'),
                onlyFrom ? eq(inventoryBalances.storageLocationId, onlyFrom) : undefined,
              ),
            )
            .for('update')
        : [];
      const candidates = balances
        .map((balance) => {
          const batch = itemBatches[order.get(balance.batchId) ?? -1];
          if (!batch) throw new Error('balance for a batch that was not selected');
          return {
            batchId: batch.id,
            batchNumber: batch.number,
            locationId: balance.storageLocationId,
            available: balance.quantityKg,
            costMinor: batch.costMinor,
            received: batch.received,
            rank: order.get(balance.batchId) ?? 0,
          };
        })
        .sort((x, y) => x.rank - y.rank || x.locationId.localeCompare(y.locationId));

      const available = candidates.reduce((sum, c) => sum + grams(c.available), 0n);
      if (available < remaining) {
        const [item] = await tx
          .select({ name: catalogueItems.name })
          .from(catalogueItems)
          .where(eq(catalogueItems.id, line.catalogueItemId));
        const scope = line.batchId ? 'in that batch' : onlyFrom ? 'in that location' : 'in stock';
        throw new AppError({
          status: 409,
          code: 'INSUFFICIENT_STOCK',
          title: 'Not enough stock for this sale',
          detail: `Line ${line.lineNo}: ${item?.name ?? 'this item'} needs ${normaliseDecimal(line.quantityKg)} kg; only ${kgFromGrams(available)} kg ${scope}.`,
        });
      }

      let lineCost = 0n;
      for (const candidate of candidates) {
        if (remaining === 0n) break;
        const take =
          remaining < grams(candidate.available) ? remaining : grams(candidate.available);
        remaining -= take;
        const cost = mulDiv(candidate.costMinor, take, grams(candidate.received));
        lineCost += cost;
        allocatedBatches.add(candidate.batchNumber);
        await changeBalance(tx, {
          organisationId: sale.organisationId,
          batchId: candidate.batchId,
          locationId: candidate.locationId,
          deltaGrams: -take,
        });
        await tx.insert(inventoryMovements).values({
          id: newId(),
          organisationId: sale.organisationId,
          batchId: candidate.batchId,
          storageLocationId: candidate.locationId,
          movementType: 'sale_issue',
          quantityKg: kgFromGrams(-take),
          referenceType: 'sale',
          referenceId: sale.id,
        });
        await tx.insert(saleBatchAllocations).values({
          id: newId(),
          organisationId: sale.organisationId,
          salesLineId: line.id,
          batchId: candidate.batchId,
          storageLocationId: candidate.locationId,
          quantityKg: kgFromGrams(take),
          costMinor: cost,
        });
      }
      saleCost += lineCost;
      await tx.update(salesLines).set({ costMinor: lineCost }).where(eq(salesLines.id, line.id));
    }

    // A due date agreed on a quote may already have passed when it is delivered: then the
    // invoice is due on receipt rather than before it was issued.
    const dueDate =
      options.dueDate && options.dueDate >= options.issueDate ? options.dueDate : null;
    const invoiceNumber = await nextNumber(tx, 'invoice', 'INV', options.issueDate);
    await tx.insert(invoices).values({
      id: newId(),
      organisationId: sale.organisationId,
      number: invoiceNumber,
      salesOrderId: sale.id,
      issueDate: options.issueDate,
      dueDate,
      currency: sale.currency,
      totalMinor: sale.totalMinor,
    });
    const [fulfilled] = await tx
      .update(salesOrders)
      .set({
        status: 'fulfilled',
        fulfilledAt: new Date(),
        // A sale is dated when the fish leaves (a quote may have been dated for later).
        saleDate: options.issueDate,
        dueDate,
        costMinor: saleCost,
        version: sql`${salesOrders.version} + 1`,
      })
      .where(eq(salesOrders.id, sale.id))
      .returning();
    if (!fulfilled) throw new Error('sale fulfil matched no row');

    const money = (minor: bigint) => formatMoney(minor, sale.currency, settings);
    await this.audit.record(tx, {
      action: 'sale.fulfilled',
      entityType: 'sale',
      entityId: sale.id as Id,
      changes: {
        number: sale.number,
        invoice: invoiceNumber,
        total: money(sale.totalMinor),
        cost: money(saleCost),
        batches: [...allocatedBatches],
      },
    });
    await this.outbox.enqueue(tx, {
      eventType: 'sale.fulfilled',
      aggregateType: 'sale',
      aggregateId: sale.id as Id,
      payload: {
        saleId: sale.id,
        number: sale.number,
        invoice: invoiceNumber,
        partnerId: sale.partnerId,
        total: money(sale.totalMinor),
        currency: sale.currency,
      },
    });
    return fulfilled;
  }
}

async function lockQuote(
  tx: Transaction,
  saleId: Id,
  version: number,
  action: 'fulfil' | 'cancel',
): Promise<SaleRow> {
  const [sale] = await tx
    .select()
    .from(salesOrders)
    .where(eq(salesOrders.id, saleId))
    .for('update');
  if (!sale) throw AppError.notFound();
  if (sale.version !== version) {
    throw new AppError({
      status: 412,
      code: 'STALE_VERSION',
      title: 'This sale was changed by someone else',
      detail: `You last saw version ${version}; the current version is ${sale.version}. Reload and try again.`,
    });
  }
  if (sale.status !== 'quoted') {
    throw new AppError({
      status: 409,
      code: 'SALE_NOT_QUOTED',
      title: `This sale is already ${sale.status}`,
      detail: `Only quotes can be ${action === 'fulfil' ? 'fulfilled' : 'cancelled'}.`,
    });
  }
  return sale;
}

async function withDetails(
  tx: Transaction,
  rows: SaleRow[],
  settings: OrgSettings,
): Promise<Sale[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const lines = await tx
    .select()
    .from(salesLines)
    .where(inArray(salesLines.salesOrderId, ids))
    .orderBy(asc(salesLines.lineNo));
  const allocations = lines.length
    ? await tx
        .select({
          lineId: saleBatchAllocations.salesLineId,
          batchId: saleBatchAllocations.batchId,
          batchNumber: batches.number,
          storageLocationId: saleBatchAllocations.storageLocationId,
          quantityKg: saleBatchAllocations.quantityKg,
          costMinor: saleBatchAllocations.costMinor,
        })
        .from(saleBatchAllocations)
        .innerJoin(batches, eq(batches.id, saleBatchAllocations.batchId))
        .where(
          inArray(
            saleBatchAllocations.salesLineId,
            lines.map((l) => l.id),
          ),
        )
        .orderBy(asc(batches.catchOrHarvestDate), asc(batches.number))
    : [];
  const saleInvoices = await tx.select().from(invoices).where(inArray(invoices.salesOrderId, ids));
  const paid = await paidByInvoice(
    tx,
    saleInvoices.map((i) => i.id),
  );

  return rows.map((row) => {
    const own = lines.filter((l) => l.salesOrderId === row.id);
    const money = (minor: bigint) => formatMoney(minor, row.currency, settings);
    const invoice = saleInvoices.find((i) => i.salesOrderId === row.id);
    return {
      id: row.id,
      number: row.number,
      partnerId: row.partnerId,
      saleDate: row.saleDate,
      dueDate: row.dueDate,
      status: row.status,
      currency: row.currency,
      total: money(row.totalMinor),
      totalKg: sumKg(own.map((l) => l.quantityKg)),
      cost: row.costMinor === null ? null : money(row.costMinor),
      margin: row.costMinor === null ? null : money(row.totalMinor - row.costMinor),
      notes: row.notes,
      invoice: invoice
        ? {
            id: invoice.id,
            number: invoice.number,
            issueDate: invoice.issueDate,
            dueDate: invoice.dueDate,
          }
        : null,
      payment: invoice
        ? documentPayment(
            invoice.totalMinor,
            paid.get(invoice.id) ?? 0n,
            invoice.currency,
            settings,
          )
        : null,
      fulfilledAt: row.fulfilledAt?.toISOString() ?? null,
      lines: own.map((line) => ({
        id: line.id,
        lineNo: line.lineNo,
        catalogueItemId: line.catalogueItemId,
        batchId: line.batchId,
        quantity: normaliseDecimal(line.quantity),
        unitCode: line.unitCode,
        quantityKg: normaliseDecimal(line.quantityKg),
        unitPrice: money(line.unitPriceMinor),
        lineTotal: money(line.lineTotalMinor),
        cost: line.costMinor === null ? null : money(line.costMinor),
        margin: line.costMinor === null ? null : money(line.lineTotalMinor - line.costMinor),
        allocations: allocations
          .filter((a) => a.lineId === line.id)
          .map((a) => ({
            batchId: a.batchId,
            batchNumber: a.batchNumber,
            storageLocationId: a.storageLocationId,
            quantityKg: normaliseDecimal(a.quantityKg),
            cost: money(a.costMinor),
          })),
      })),
      version: row.version,
    };
  });
}
