// Stock rules shared by purchases (receipts) and inventory (losses, counts, transfers): exact
// kilogram arithmetic, storage locations, and the one place balances change.
import type { Batch } from '@blue/contracts';
import {
  batches,
  inventoryBalances,
  purchaseLines,
  purchases,
  storageLocations,
  type Transaction,
} from '@blue/database';
import { newId, parseFixed } from '@blue/primitives';
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { AppError } from '../../kernel/errors/app-error.js';
import { normaliseDecimal } from '../../platform/reference/reference.service.js';
import { formatMoney, type OrgSettings } from '../shared/trading-rules.js';

/** Grams as an integer, for exact arithmetic: "46.25" → 46250n. */
export const grams = (kg: string) => parseFixed(kg, 3).units;

/** Grams back to a normalised kilogram string: 46250n → "46.25", -500n → "-0.5". */
export function kgFromGrams(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(4, '0');
  return `${negative ? '-' : ''}${normaliseDecimal(`${digits.slice(0, -3)}.${digits.slice(-3)}`)}`;
}

/** Exact sum of kilogram strings ("46.250" + "3" → "49.25"). */
export function sumKg(values: string[]): string {
  return kgFromGrams(values.reduce((total, kg) => total + grams(kg), 0n));
}

/** a × b / c rounded half up, all bigint (amounts are never negative here). */
export const mulDiv = (a: bigint, b: bigint, c: bigint) => (c === 0n ? 0n : (a * b + c / 2n) / c);

/**
 * The organisation's default storage location, created as "Main store" the first time stock
 * arrives without one. Concurrent first receipts are safe: the unique default index makes the
 * second insert a no-op, and both read the same row afterwards.
 */
export async function defaultLocationId(tx: Transaction): Promise<string> {
  const existing = await findDefault(tx);
  if (existing) return existing;
  await tx
    .insert(storageLocations)
    .values({
      id: newId(),
      organisationId: sql`app.current_org_id()`,
      name: 'Main store',
      kind: 'ambient',
      isDefault: true,
    })
    .onConflictDoNothing();
  const created = await findDefault(tx);
  if (!created) throw new Error('default storage location could not be created');
  return created;
}

async function findDefault(tx: Transaction): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: storageLocations.id })
    .from(storageLocations)
    .where(eq(storageLocations.isDefault, true));
  return row?.id;
}

/**
 * A storage location that exists in this organisation and is not archived. The row is share-
 * locked until the transaction ends, so it can't be archived while stock is being put there
 * (archiving takes an update lock and re-checks that the location is empty).
 */
export async function activeLocationId(
  tx: Transaction,
  locationId: string,
  path: string,
): Promise<string> {
  const [row] = await tx
    .select({ id: storageLocations.id })
    .from(storageLocations)
    .where(and(eq(storageLocations.id, locationId), isNull(storageLocations.archivedAt)))
    .for('share');
  if (!row) {
    throw AppError.validation([
      { path, code: 'unknown', message: 'Unknown or archived storage location' },
    ]);
  }
  return row.id;
}

/**
 * Changes a batch's balance in one location by `deltaGrams`, under a row lock. Refuses to go
 * below zero (409 INSUFFICIENT_STOCK); the database CHECK is the last line of defence.
 * Returns the new balance in grams.
 */
export async function changeBalance(
  tx: Transaction,
  input: { organisationId: string; batchId: string; locationId: string; deltaGrams: bigint },
): Promise<bigint> {
  if (input.deltaGrams > 0n) {
    // Adding stock: one atomic upsert, so two moves into a place where this batch isn't yet
    // can't both try to create the row (the second would fail on the primary key).
    const [added] = await tx
      .insert(inventoryBalances)
      .values({
        organisationId: input.organisationId,
        batchId: input.batchId,
        storageLocationId: input.locationId,
        quantityKg: kgFromGrams(input.deltaGrams),
      })
      .onConflictDoUpdate({
        target: [inventoryBalances.batchId, inventoryBalances.storageLocationId],
        set: { quantityKg: sql`${inventoryBalances.quantityKg} + excluded.quantity_kg` },
      })
      .returning({ quantityKg: inventoryBalances.quantityKg });
    if (!added) throw new Error('balance upsert returned no row');
    return grams(added.quantityKg);
  }
  const [row] = await tx
    .select({ quantityKg: inventoryBalances.quantityKg })
    .from(inventoryBalances)
    .where(
      and(
        eq(inventoryBalances.batchId, input.batchId),
        eq(inventoryBalances.storageLocationId, input.locationId),
      ),
    )
    .for('update');
  const current = row ? grams(row.quantityKg) : 0n;
  const next = current + input.deltaGrams;
  if (next < 0n) {
    throw new AppError({
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      title: 'Not that much stock there',
      detail: `This batch has ${kgFromGrams(current)} kg in that location.`,
    });
  }
  // Taking stock out: the locked row exists (otherwise `next` was negative and we refused).
  await tx
    .update(inventoryBalances)
    .set({ quantityKg: kgFromGrams(next) })
    .where(
      and(
        eq(inventoryBalances.batchId, input.batchId),
        eq(inventoryBalances.storageLocationId, input.locationId),
      ),
    );
  return next;
}

/** Batches with their stock per location, newest received first, as API objects. */
export async function loadBatches(
  tx: Transaction,
  settings: OrgSettings,
  filters: (SQL | undefined)[],
  options: { inStockOnly: boolean },
): Promise<Batch[]> {
  const rows = await tx
    .select({
      batch: batches,
      purchaseId: purchases.id,
      purchaseNumber: purchases.number,
    })
    .from(batches)
    .leftJoin(purchaseLines, eq(purchaseLines.id, batches.purchaseLineId))
    .leftJoin(purchases, eq(purchases.id, purchaseLines.purchaseId))
    .where(and(...filters))
    .orderBy(desc(batches.receivedOn), desc(batches.number));
  if (rows.length === 0) return [];
  const balances = await tx
    .select()
    .from(inventoryBalances)
    .where(
      inArray(
        inventoryBalances.batchId,
        rows.map((r) => r.batch.id),
      ),
    )
    .orderBy(asc(inventoryBalances.storageLocationId));

  return rows
    .map(({ batch, purchaseId, purchaseNumber }) => {
      const here = balances.filter((b) => b.batchId === batch.id && grams(b.quantityKg) > 0n);
      const onHand = sumKg(here.map((b) => b.quantityKg));
      return {
        id: batch.id,
        number: batch.number,
        catalogueItemId: batch.catalogueItemId,
        origin: batch.origin,
        supplierPartnerId: batch.supplierPartnerId,
        purchase: purchaseId && purchaseNumber ? { id: purchaseId, number: purchaseNumber } : null,
        catchOrHarvestDate: batch.catchOrHarvestDate,
        receivedOn: batch.receivedOn,
        quantityKgReceived: normaliseDecimal(batch.quantityKgReceived),
        quantityKgOnHand: onHand,
        locations: here.map((b) => ({
          storageLocationId: b.storageLocationId,
          quantityKg: normaliseDecimal(b.quantityKg),
        })),
        cost: formatMoney(batch.costMinor, batch.currency, settings),
        // Minor units per kg: cost × 1000 g / received grams.
        costPerKg: formatMoney(
          mulDiv(batch.costMinor, 1000n, grams(batch.quantityKgReceived)),
          batch.currency,
          settings,
        ),
        currency: batch.currency,
        costMinor: batch.costMinor,
      };
    })
    .filter((b) => !options.inStockOnly || grams(b.quantityKgOnHand) > 0n)
    .map(({ costMinor: _costMinor, ...dto }) => dto);
}

/** The cost of what is left of a batch, pro rata by weight. */
export function onHandCost(costMinor: bigint, receivedKg: string, onHandKg: string): bigint {
  return mulDiv(costMinor, grams(onHandKg), grams(receivedKg));
}
