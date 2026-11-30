import type {
  AdjustStockSchema,
  Batch,
  CreateStorageLocationSchema,
  ListBatchesQuerySchema,
  StockMovement,
  StockSummary,
  StorageLocation,
  TransferStockSchema,
  UpdateStorageLocationSchema,
} from '@blue/contracts';
import {
  batches,
  inventoryBalances,
  inventoryMovements,
  purchases,
  salesOrders,
  storageLocations,
} from '@blue/database';
import { newId, type Id } from '@blue/primitives';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { pgError, UNIQUE_VIOLATION } from '../../kernel/database/pg-error.js';
import { TenantDatabase } from '../../kernel/database/tenant-database.js';
import { AppError } from '../../kernel/errors/app-error.js';
import { OutboxService } from '../../kernel/outbox/outbox.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { normaliseDecimal } from '../../platform/reference/reference.service.js';
import { formatMoney, orgSettings } from '../shared/trading-rules.js';
import {
  activeLocationId,
  changeBalance,
  grams,
  kgFromGrams,
  loadBatches,
  onHandCost,
  sumKg,
} from './stock.js';

type ListQuery = z.output<typeof ListBatchesQuerySchema>;
type AdjustInput = z.output<typeof AdjustStockSchema>;
type TransferInput = z.output<typeof TransferStockSchema>;
type CreateLocationInput = z.output<typeof CreateStorageLocationSchema>;
type UpdateLocationInput = z.output<typeof UpdateStorageLocationSchema>;

/** YYYY-MM-DD minus n days, in calendar arithmetic (no timezone involved). */
export function daysBefore(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
}

/**
 * Stock on hand (DATABASE.md §3.5): batches by storage location, and the changes people record
 * against them. Every change is a new row in the append-only ledger plus a locked balance
 * update in the same transaction; nothing is edited in place.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(TenantDatabase) private readonly tenantDb: TenantDatabase,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  batches(query: ListQuery): Promise<Batch[]> {
    return this.tenantDb.inTenant(async (tx) =>
      loadBatches(
        tx,
        await orgSettings(tx),
        [query.catalogueItemId ? eq(batches.catalogueItemId, query.catalogueItemId) : undefined],
        { inStockOnly: query.inStock !== false },
      ),
    );
  }

  summary(): Promise<StockSummary> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const rows = await tx
        .select({
          batchId: batches.id,
          catalogueItemId: batches.catalogueItemId,
          received: batches.quantityKgReceived,
          costMinor: batches.costMinor,
          currency: batches.currency,
          onHand: sql<string>`sum(${inventoryBalances.quantityKg})::text`,
        })
        .from(batches)
        .innerJoin(inventoryBalances, eq(inventoryBalances.batchId, batches.id))
        .groupBy(batches.id)
        .having(sql`sum(${inventoryBalances.quantityKg}) > 0`);

      const byItem = new Map<string, { kg: string[]; cost: bigint; batches: number }>();
      let totalCost = 0n;
      for (const row of rows) {
        // Only stock in the organisation's currency is valued; other currencies would need FX.
        const cost =
          row.currency === settings.currency
            ? onHandCost(row.costMinor, row.received, row.onHand)
            : 0n;
        totalCost += cost;
        const entry = byItem.get(row.catalogueItemId) ?? { kg: [], cost: 0n, batches: 0 };
        entry.kg.push(row.onHand);
        entry.cost += cost;
        entry.batches += 1;
        byItem.set(row.catalogueItemId, entry);
      }

      const [week] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          totalMinor: sql<string>`coalesce(sum(${purchases.totalMinor}), 0)::text`,
        })
        .from(purchases)
        .where(
          and(
            eq(purchases.status, 'confirmed'),
            eq(purchases.currency, settings.currency),
            gte(purchases.purchaseDate, daysBefore(settings.today, 6)),
            lte(purchases.purchaseDate, settings.today),
          ),
        );

      const [sold] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          totalMinor: sql<string>`coalesce(sum(${salesOrders.totalMinor}), 0)::text`,
          costMinor: sql<string>`coalesce(sum(${salesOrders.costMinor}), 0)::text`,
        })
        .from(salesOrders)
        .where(
          and(
            eq(salesOrders.status, 'fulfilled'),
            eq(salesOrders.currency, settings.currency),
            gte(salesOrders.saleDate, daysBefore(settings.today, 6)),
            lte(salesOrders.saleDate, settings.today),
          ),
        );
      const salesTotal = BigInt(sold?.totalMinor ?? '0');
      const salesCost = BigInt(sold?.costMinor ?? '0');

      const money = (minor: bigint) => formatMoney(minor, settings.currency, settings);
      return {
        currency: settings.currency,
        onHandKg: sumKg(rows.map((r) => r.onHand)),
        onHandCost: money(totalCost),
        items: [...byItem.entries()].map(([catalogueItemId, entry]) => ({
          catalogueItemId,
          onHandKg: sumKg(entry.kg),
          onHandCost: money(entry.cost),
          batches: entry.batches,
        })),
        purchasesLast7Days: {
          count: week?.count ?? 0,
          total: money(BigInt(week?.totalMinor ?? '0')),
        },
        salesLast7Days: {
          count: sold?.count ?? 0,
          total: money(salesTotal),
          margin: money(salesTotal - salesCost),
        },
      };
    });
  }

  movements(batchId: Id): Promise<StockMovement[]> {
    return this.tenantDb.inTenant(async (tx) => {
      const [batch] = await tx
        .select({ id: batches.id })
        .from(batches)
        .where(eq(batches.id, batchId));
      if (!batch) throw AppError.notFound();
      const rows = await tx
        .select()
        .from(inventoryMovements)
        .where(eq(inventoryMovements.batchId, batchId))
        .orderBy(asc(inventoryMovements.occurredAt), asc(inventoryMovements.id));
      return rows.map((row) => ({
        id: row.id,
        batchId: row.batchId,
        storageLocationId: row.storageLocationId,
        type: row.movementType,
        quantityKg: normaliseDecimal(row.quantityKg),
        lossReason: row.lossReason,
        note: row.note,
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        occurredAt: row.occurredAt.toISOString(),
      }));
    });
  }

  /** A loss with a reason, or a physical count whose difference becomes a gain or loss. */
  adjust(input: AdjustInput): Promise<Batch> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const batch = await findBatch(tx, input.batchId);
      const locationId = await activeLocationId(tx, input.storageLocationId, 'storageLocationId');
      const movementId = newId();

      let deltaGrams: bigint;
      let movementType: 'loss' | 'adjustment_gain' | 'adjustment_loss';
      if (input.type === 'loss') {
        deltaGrams = -grams(input.quantityKg);
        movementType = 'loss';
      } else {
        const [row] = await tx
          .select({ quantityKg: inventoryBalances.quantityKg })
          .from(inventoryBalances)
          .where(
            and(
              eq(inventoryBalances.batchId, batch.id),
              eq(inventoryBalances.storageLocationId, locationId),
            ),
          )
          .for('update');
        deltaGrams = grams(input.countedKg) - (row ? grams(row.quantityKg) : 0n);
        if (deltaGrams === 0n) {
          throw AppError.validation([
            {
              path: 'countedKg',
              code: 'no_change',
              message: 'That is exactly what is recorded; nothing to change.',
            },
          ]);
        }
        movementType = deltaGrams > 0n ? 'adjustment_gain' : 'adjustment_loss';
      }

      const after = await changeBalance(tx, {
        organisationId: batch.organisationId,
        batchId: batch.id,
        locationId,
        deltaGrams,
      });
      await tx.insert(inventoryMovements).values({
        id: movementId,
        organisationId: batch.organisationId,
        batchId: batch.id,
        storageLocationId: locationId,
        movementType,
        quantityKg: kgFromGrams(deltaGrams),
        lossReason: input.type === 'loss' ? input.reason : null,
        note: input.note ?? null,
        referenceType: 'adjustment',
        referenceId: movementId,
      });

      const event = input.type === 'loss' ? 'inventory.loss_recorded' : 'inventory.count_corrected';
      await this.audit.record(tx, {
        action: event,
        entityType: 'batch',
        entityId: batch.id as Id,
        changes: {
          batch: batch.number,
          storageLocationId: locationId,
          quantityKg: kgFromGrams(deltaGrams),
          balanceKg: kgFromGrams(after),
          ...(input.type === 'loss' ? { reason: input.reason } : {}),
          ...(input.note ? { note: input.note } : {}),
        },
      });
      await this.outbox.enqueue(tx, {
        eventType: event,
        aggregateType: 'batch',
        aggregateId: batch.id as Id,
        payload: {
          batchId: batch.id,
          movementId,
          movementType,
          quantityKg: kgFromGrams(deltaGrams),
          ...(input.type === 'loss' ? { reason: input.reason } : {}),
        },
      });
      return reload(tx, settings, batch.id);
    });
  }

  transfer(input: TransferInput): Promise<Batch> {
    return this.tenantDb.inTenant(async (tx) => {
      const settings = await orgSettings(tx);
      const batch = await findBatch(tx, input.batchId);
      const from = await activeLocationId(tx, input.fromLocationId, 'fromLocationId');
      const to = await activeLocationId(tx, input.toLocationId, 'toLocationId');
      const kg = grams(input.quantityKg);
      const transferId = newId();
      // Lock in a fixed order (by id) so two opposite transfers can't deadlock.
      const [first, second] = from < to ? [from, to] : [to, from];
      for (const locationId of [first, second]) {
        await tx
          .select({ batchId: inventoryBalances.batchId })
          .from(inventoryBalances)
          .where(
            and(
              eq(inventoryBalances.batchId, batch.id),
              eq(inventoryBalances.storageLocationId, locationId),
            ),
          )
          .for('update');
      }
      await changeBalance(tx, {
        organisationId: batch.organisationId,
        batchId: batch.id,
        locationId: from,
        deltaGrams: -kg,
      });
      await changeBalance(tx, {
        organisationId: batch.organisationId,
        batchId: batch.id,
        locationId: to,
        deltaGrams: kg,
      });
      const common = {
        organisationId: batch.organisationId,
        batchId: batch.id,
        note: input.note ?? null,
        referenceType: 'transfer',
        referenceId: transferId,
      };
      await tx.insert(inventoryMovements).values([
        {
          ...common,
          id: newId(),
          storageLocationId: from,
          movementType: 'transfer_out',
          quantityKg: kgFromGrams(-kg),
        },
        {
          ...common,
          id: newId(),
          storageLocationId: to,
          movementType: 'transfer_in',
          quantityKg: kgFromGrams(kg),
        },
      ]);
      await this.audit.record(tx, {
        action: 'inventory.transferred',
        entityType: 'batch',
        entityId: batch.id as Id,
        changes: { batch: batch.number, from, to, quantityKg: input.quantityKg },
      });
      await this.outbox.enqueue(tx, {
        eventType: 'inventory.transferred',
        aggregateType: 'batch',
        aggregateId: batch.id as Id,
        payload: { batchId: batch.id, transferId, from, to, quantityKg: input.quantityKg },
      });
      return reload(tx, settings, batch.id);
    });
  }

  locations(): Promise<StorageLocation[]> {
    return this.tenantDb.inTenant(async (tx) => {
      const rows = await tx
        .select({
          location: storageLocations,
          quantityKg: sql<string>`coalesce((select sum(b.quantity_kg) from ops.inventory_balances b where b.storage_location_id = ${storageLocations.id}), 0)::text`,
        })
        .from(storageLocations)
        .orderBy(sql`${storageLocations.archivedAt} nulls first`, asc(storageLocations.name));
      return rows.map(({ location, quantityKg }) => locationDto(location, quantityKg));
    });
  }

  createLocation(input: CreateLocationInput): Promise<StorageLocation> {
    return this.tenantDb
      .inTenant(async (tx) => {
        const [current] = await tx
          .select({ id: storageLocations.id })
          .from(storageLocations)
          .where(eq(storageLocations.isDefault, true));
        // The first location is always the default; later ones only when asked.
        const isDefault = input.isDefault || !current;
        if (isDefault && current) {
          await tx
            .update(storageLocations)
            .set({ isDefault: false, version: sql`${storageLocations.version} + 1` })
            .where(eq(storageLocations.id, current.id));
        }
        const id = newId();
        const [row] = await tx
          .insert(storageLocations)
          .values({
            id,
            organisationId: sql`app.current_org_id()`,
            name: input.name,
            kind: input.kind,
            isDefault,
          })
          .returning();
        if (!row) throw new Error('location insert returned no row');
        await this.audit.record(tx, {
          action: 'storage_location.created',
          entityType: 'storage_location',
          entityId: id,
          changes: { name: input.name, kind: input.kind, isDefault },
        });
        return locationDto(row, '0');
      })
      .catch(rethrowDuplicateName);
  }

  updateLocation(locationId: Id, input: UpdateLocationInput): Promise<StorageLocation> {
    return this.tenantDb
      .inTenant(async (tx) => {
        const [current] = await tx
          .select()
          .from(storageLocations)
          .where(eq(storageLocations.id, locationId))
          .for('update');
        if (!current) throw AppError.notFound();
        if (current.version !== input.version) {
          throw new AppError({
            status: 412,
            code: 'STALE_VERSION',
            title: 'This location was changed by someone else',
            detail: `You edited version ${input.version}; the current version is ${current.version}. Reload and try again.`,
          });
        }
        const [stock] = await tx
          .select({ kg: sql<string>`coalesce(sum(${inventoryBalances.quantityKg}), 0)::text` })
          .from(inventoryBalances)
          .where(eq(inventoryBalances.storageLocationId, locationId));
        const quantityKg = stock?.kg ?? '0';

        if (input.archived === true) {
          if (current.isDefault) {
            throw new AppError({
              status: 409,
              code: 'LOCATION_IS_DEFAULT',
              title: 'This is the default location',
              detail: 'Make another location the default before archiving this one.',
            });
          }
          if (grams(quantityKg) > 0n) {
            throw new AppError({
              status: 409,
              code: 'LOCATION_NOT_EMPTY',
              title: 'There is still stock here',
              detail: `Move or write off the ${normaliseDecimal(quantityKg)} kg here first.`,
            });
          }
        }
        if (input.isDefault && (current.archivedAt || input.archived)) {
          throw AppError.validation([
            {
              path: 'isDefault',
              code: 'archived',
              message: 'An archived location cannot be the default',
            },
          ]);
        }
        if (input.isDefault && !current.isDefault) {
          await tx
            .update(storageLocations)
            .set({ isDefault: false, version: sql`${storageLocations.version} + 1` })
            .where(and(eq(storageLocations.isDefault, true), ne(storageLocations.id, locationId)));
        }
        const [row] = await tx
          .update(storageLocations)
          .set({
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.kind === undefined ? {} : { kind: input.kind }),
            ...(input.isDefault ? { isDefault: true } : {}),
            ...(input.archived === undefined
              ? {}
              : { archivedAt: input.archived ? (current.archivedAt ?? new Date()) : null }),
            version: sql`${storageLocations.version} + 1`,
          })
          .where(eq(storageLocations.id, locationId))
          .returning();
        if (!row) throw new Error('location update matched no row despite lock');
        const { version: _version, ...changes } = input;
        await this.audit.record(tx, {
          action:
            input.archived === true ? 'storage_location.archived' : 'storage_location.updated',
          entityType: 'storage_location',
          entityId: locationId,
          changes,
        });
        return locationDto(row, quantityKg);
      })
      .catch(rethrowDuplicateName);
  }
}

async function findBatch(tx: Parameters<typeof loadBatches>[0], batchId: string) {
  const [batch] = await tx
    .select({ id: batches.id, number: batches.number, organisationId: batches.organisationId })
    .from(batches)
    .where(eq(batches.id, batchId));
  if (!batch) {
    throw AppError.validation([{ path: 'batchId', code: 'unknown', message: 'Unknown batch' }]);
  }
  return batch;
}

async function reload(
  tx: Parameters<typeof loadBatches>[0],
  settings: Parameters<typeof loadBatches>[1],
  batchId: string,
): Promise<Batch> {
  const [batch] = await loadBatches(tx, settings, [eq(batches.id, batchId)], {
    inStockOnly: false,
  });
  if (!batch) throw new Error('batch vanished inside its own transaction');
  return batch;
}

function locationDto(
  row: typeof storageLocations.$inferSelect,
  quantityKg: string,
): StorageLocation {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    isDefault: row.isDefault,
    archived: row.archivedAt !== null,
    quantityKg: normaliseDecimal(quantityKg),
    version: row.version,
  };
}

function rethrowDuplicateName(error: unknown): never {
  const { code, constraint } = pgError(error);
  if (code === UNIQUE_VIOLATION && constraint === 'storage_locations_org_name_key') {
    throw new AppError({
      status: 409,
      code: 'LOCATION_NAME_TAKEN',
      title: 'A location with that name already exists',
    });
  }
  throw error;
}
