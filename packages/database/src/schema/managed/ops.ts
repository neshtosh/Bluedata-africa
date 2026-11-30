// SamakiOS operational data (DATABASE.md §3.5). Every table is tenant-owned: organisation_id on
// every row, RLS on every table, composite foreign keys so rows can't reference another tenant.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  createdAt,
  idColumn,
  oneOf,
  tenantIsolationPolicy,
  updatedAt,
  version,
} from '../columns.js';
import { currencies, productForms, species, units } from './ref.js';
import { organisations } from './tenancy.js';

export const ops = pgSchema('ops');

/**
 * What an organisation buys and sells: species × product form × (grade, size class).
 * E.g. "Nile perch, fresh whole, grade A, 3–5 kg" or "Omena, sun-dried".
 */
export const catalogueItems = ops.table(
  'catalogue_items',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    /** Display name used on documents, e.g. "Omena — sun-dried". */
    name: text('name').notNull(),
    speciesId: uuid('species_id')
      .notNull()
      .references(() => species.id),
    productFormCode: text('product_form_code')
      .notNull()
      .references(() => productForms.code),
    grade: text('grade'),
    sizeClass: text('size_class'),
    /** Unit pre-selected when recording purchases and sales of this item. */
    defaultUnitCode: text('default_unit_code')
      .notNull()
      .references(() => units.code),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('catalogue_items_org_id_key').on(t.organisationId, t.id),
    // The same item can't be listed twice (null grade/size count as equal).
    unique('catalogue_items_identity_key')
      .on(t.organisationId, t.speciesId, t.productFormCode, t.grade, t.sizeClass)
      .nullsNotDistinct(),
    index('catalogue_items_org_species_idx').on(t.organisationId, t.speciesId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * The organisation's own weight for a count or container unit of an item — e.g. "our basin of
 * omena ≈ 18.5 kg". Mass units (kg, g, t) never appear here: their factor is fixed.
 */
export const catalogueItemUnits = ops.table(
  'catalogue_item_units',
  {
    organisationId: uuid('organisation_id').notNull(),
    catalogueItemId: uuid('catalogue_item_id').notNull(),
    unitCode: text('unit_code')
      .notNull()
      .references(() => units.code),
    kgPerUnit: numeric('kg_per_unit', { precision: 12, scale: 6 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.catalogueItemId, t.unitCode] }),
    foreignKey({
      name: 'catalogue_item_units_item_fk',
      columns: [t.organisationId, t.catalogueItemId],
      foreignColumns: [catalogueItems.organisationId, catalogueItems.id],
    }).onDelete('cascade'),
    check('catalogue_item_units_positive', sql`${t.kgPerUnit} > 0`),
    tenantIsolationPolicy(t.organisationId),
  ],
);

export const PARTNER_KINDS = ['individual', 'business', 'cooperative', 'bmu'] as const;
export const PRODUCTION_TYPES = ['wild', 'farmed', 'both'] as const;

/**
 * The people and businesses an organisation trades with (DATABASE.md §3.5). One table for
 * suppliers, buyers and transporters, because the same party often plays several roles.
 * Records are private to the organisation; they are never merged across tenants.
 * Personal data is kept minimal (name, phone): partners are data subjects who did not sign up.
 */
export const tradingPartners = ops.table(
  'trading_partners',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    kind: text('kind', { enum: PARTNER_KINDS }).notNull(),
    name: text('name').notNull(),
    phoneE164: text('phone_e164'),
    isSupplier: boolean('is_supplier').notNull().default(false),
    isBuyer: boolean('is_buyer').notNull().default(false),
    isTransporter: boolean('is_transporter').notNull().default(false),
    /** For suppliers: wild-caught, farmed, or both. */
    productionType: text('production_type', { enum: PRODUCTION_TYPES }),
    /** Home landing site or location, free text until the geographic registry (Phase 4). */
    landingSite: text('landing_site'),
    notes: text('notes'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    check('trading_partners_kind_valid', oneOf(t.kind, PARTNER_KINDS)),
    check(
      'trading_partners_production_type_valid',
      sql`${t.productionType} is null or ${oneOf(t.productionType, PRODUCTION_TYPES)}`,
    ),
    check('trading_partners_phone_format', sql`${t.phoneE164} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check('trading_partners_has_role', sql`${t.isSupplier} or ${t.isBuyer} or ${t.isTransporter}`),
    unique('trading_partners_org_id_key').on(t.organisationId, t.id),
    // One record per phone number within an organisation (helps avoid duplicate partners).
    uniqueIndex('trading_partners_org_phone_key')
      .on(t.organisationId, t.phoneE164)
      .where(sql`${t.phoneE164} is not null`),
    index('trading_partners_org_name_idx').on(t.organisationId, t.name),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/** Species a partner supplies or buys, for filtering ("who sells Nile perch?"). */
export const partnerSpecies = ops.table(
  'partner_species',
  {
    organisationId: uuid('organisation_id').notNull(),
    partnerId: uuid('partner_id').notNull(),
    speciesId: uuid('species_id')
      .notNull()
      .references(() => species.id),
  },
  (t) => [
    primaryKey({ columns: [t.partnerId, t.speciesId] }),
    foreignKey({
      name: 'partner_species_partner_fk',
      columns: [t.organisationId, t.partnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }).onDelete('cascade'),
    tenantIsolationPolicy(t.organisationId),
  ],
);

export const SUPPLY_ORIGINS = ['wild', 'farmed'] as const;
/**
 * `purchased` is set only by purchases (3.4). "Expired" is not stored: an available or reserved
 * record whose `available_until` has passed is shown as expired, so no scheduled job is needed.
 */
export const SUPPLY_STATUSES = ['available', 'reserved', 'purchased', 'withdrawn'] as const;

/**
 * Fish a supplier has, or expects to have (DATABASE.md §3.5): "record fish availability" for
 * wild landings and farm harvests. Quantity is kept as entered (2 basins) and in kilograms,
 * converted with the organisation's unit weights at the time it was recorded (ADR-017).
 * Location is free text until the geographic registry (Phase 4) adds `site_id`.
 */
export const supplyRecords = ops.table(
  'supply_records',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    partnerId: uuid('partner_id').notNull(),
    catalogueItemId: uuid('catalogue_item_id').notNull(),
    origin: text('origin', { enum: SUPPLY_ORIGINS }).notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    unitCode: text('unit_code')
      .notNull()
      .references(() => units.code),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    /** Landing or harvest date, or the date the fish is expected. */
    availableFrom: date('available_from').notNull(),
    availableUntil: date('available_until'),
    /** Asking price per `unit_code`, in minor units of `currency`. */
    askingPriceMinor: bigint('asking_price_minor', { mode: 'bigint' }),
    currency: char('currency', { length: 3 }).references(() => currencies.code),
    location: text('location'),
    notes: text('notes'),
    status: text('status', { enum: SUPPLY_STATUSES }).notNull().default('available'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('supply_records_org_id_key').on(t.organisationId, t.id),
    foreignKey({
      name: 'supply_records_partner_fk',
      columns: [t.organisationId, t.partnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }),
    foreignKey({
      name: 'supply_records_item_fk',
      columns: [t.organisationId, t.catalogueItemId],
      foreignColumns: [catalogueItems.organisationId, catalogueItems.id],
    }),
    check('supply_records_origin_valid', oneOf(t.origin, SUPPLY_ORIGINS)),
    check('supply_records_status_valid', oneOf(t.status, SUPPLY_STATUSES)),
    check('supply_records_quantity_positive', sql`${t.quantity} > 0 and ${t.quantityKg} > 0`),
    check(
      'supply_records_dates_ordered',
      sql`${t.availableUntil} is null or ${t.availableUntil} >= ${t.availableFrom}`,
    ),
    check(
      'supply_records_price_has_currency',
      sql`(${t.askingPriceMinor} is null) = (${t.currency} is null) and (${t.askingPriceMinor} is null or ${t.askingPriceMinor} >= 0)`,
    ),
    index('supply_records_org_status_idx').on(t.organisationId, t.status, t.availableFrom),
    index('supply_records_org_partner_idx').on(t.organisationId, t.partnerId),
    index('supply_records_org_item_idx').on(t.organisationId, t.catalogueItemId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

export const PURCHASE_STATUSES = ['draft', 'confirmed', 'cancelled'] as const;

/**
 * A purchase from a supplier (DATABASE.md §3.5). Either planned (draft, confirmed when the fish
 * arrives) or a spot purchase at the landing site (confirmed at once). Confirming creates one
 * batch per line and receives it into stock in the same transaction. Confirmed purchases are
 * not edited; corrections come later as returns and stock adjustments.
 * `branch_id` and `payment_status` from the plan arrive with branches in the UI and with
 * payments (3.7); until then everything confirmed is owed in full.
 */
export const purchases = ops.table(
  'purchases',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    /** Per organisation and year, e.g. PO-2026-000042. */
    number: text('number').notNull(),
    partnerId: uuid('partner_id').notNull(),
    purchaseDate: date('purchase_date').notNull(),
    status: text('status', { enum: PURCHASE_STATUSES }).notNull().default('draft'),
    currency: char('currency', { length: 3 })
      .notNull()
      .references(() => currencies.code),
    totalMinor: bigint('total_minor', { mode: 'bigint' }).notNull(),
    location: text('location'),
    notes: text('notes'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('purchases_org_id_key').on(t.organisationId, t.id),
    unique('purchases_org_number_key').on(t.organisationId, t.number),
    foreignKey({
      name: 'purchases_partner_fk',
      columns: [t.organisationId, t.partnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }),
    check('purchases_status_valid', oneOf(t.status, PURCHASE_STATUSES)),
    check('purchases_total_not_negative', sql`${t.totalMinor} >= 0`),
    check(
      'purchases_status_timestamps',
      sql`(${t.status} = 'confirmed') = (${t.confirmedAt} is not null) and (${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`,
    ),
    index('purchases_org_status_date_idx').on(t.organisationId, t.status, t.purchaseDate),
    index('purchases_org_partner_idx').on(t.organisationId, t.partnerId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/** What was bought: quantity as entered and in kg, price per entered unit, exact line total. */
export const purchaseLines = ops.table(
  'purchase_lines',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id').notNull(),
    purchaseId: uuid('purchase_id').notNull(),
    lineNo: integer('line_no').notNull(),
    catalogueItemId: uuid('catalogue_item_id').notNull(),
    /** The supplier's offer this line takes up, if any. */
    supplyRecordId: uuid('supply_record_id'),
    origin: text('origin', { enum: SUPPLY_ORIGINS }).notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    unitCode: text('unit_code')
      .notNull()
      .references(() => units.code),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    unitPriceMinor: bigint('unit_price_minor', { mode: 'bigint' }).notNull(),
    lineTotalMinor: bigint('line_total_minor', { mode: 'bigint' }).notNull(),
  },
  (t) => [
    unique('purchase_lines_org_id_key').on(t.organisationId, t.id),
    unique('purchase_lines_purchase_line_no_key').on(t.purchaseId, t.lineNo),
    foreignKey({
      name: 'purchase_lines_purchase_fk',
      columns: [t.organisationId, t.purchaseId],
      foreignColumns: [purchases.organisationId, purchases.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_lines_item_fk',
      columns: [t.organisationId, t.catalogueItemId],
      foreignColumns: [catalogueItems.organisationId, catalogueItems.id],
    }),
    foreignKey({
      name: 'purchase_lines_supply_fk',
      columns: [t.organisationId, t.supplyRecordId],
      foreignColumns: [supplyRecords.organisationId, supplyRecords.id],
    }),
    check('purchase_lines_origin_valid', oneOf(t.origin, SUPPLY_ORIGINS)),
    check('purchase_lines_quantity_positive', sql`${t.quantity} > 0 and ${t.quantityKg} > 0`),
    check(
      'purchase_lines_money_not_negative',
      sql`${t.unitPriceMinor} >= 0 and ${t.lineTotalMinor} >= 0`,
    ),
    index('purchase_lines_org_supply_idx').on(t.organisationId, t.supplyRecordId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * A traceable lot of fish in stock: where it came from, when, from whom, at what cost.
 * Created when a purchase line is received; later also from own catch and processing.
 * Cost per kg is derived (cost_minor / quantity_kg_received) rather than stored rounded.
 */
export const batches = ops.table(
  'batches',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    /** Per organisation and year, e.g. B-2026-000107. */
    number: text('number').notNull(),
    catalogueItemId: uuid('catalogue_item_id').notNull(),
    origin: text('origin', { enum: SUPPLY_ORIGINS }).notNull(),
    supplierPartnerId: uuid('supplier_partner_id'),
    purchaseLineId: uuid('purchase_line_id'),
    /** Landing or harvest date when known (from the supply offer), else the purchase date. */
    catchOrHarvestDate: date('catch_or_harvest_date').notNull(),
    receivedOn: date('received_on').notNull(),
    quantityKgReceived: numeric('quantity_kg_received', { precision: 14, scale: 3 }).notNull(),
    costMinor: bigint('cost_minor', { mode: 'bigint' }).notNull(),
    currency: char('currency', { length: 3 })
      .notNull()
      .references(() => currencies.code),
    createdAt: createdAt(),
  },
  (t) => [
    unique('batches_org_id_key').on(t.organisationId, t.id),
    unique('batches_org_number_key').on(t.organisationId, t.number),
    uniqueIndex('batches_purchase_line_key')
      .on(t.purchaseLineId)
      .where(sql`${t.purchaseLineId} is not null`),
    foreignKey({
      name: 'batches_item_fk',
      columns: [t.organisationId, t.catalogueItemId],
      foreignColumns: [catalogueItems.organisationId, catalogueItems.id],
    }),
    foreignKey({
      name: 'batches_supplier_fk',
      columns: [t.organisationId, t.supplierPartnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }),
    foreignKey({
      name: 'batches_purchase_line_fk',
      columns: [t.organisationId, t.purchaseLineId],
      foreignColumns: [purchaseLines.organisationId, purchaseLines.id],
    }),
    check('batches_origin_valid', oneOf(t.origin, SUPPLY_ORIGINS)),
    check('batches_received_positive', sql`${t.quantityKgReceived} > 0 and ${t.costMinor} >= 0`),
    index('batches_org_item_idx').on(t.organisationId, t.catalogueItemId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

export const STORAGE_KINDS = ['cold_room', 'freezer', 'ambient', 'ice_box', 'vehicle'] as const;

/**
 * Where stock is kept: a cold room, freezer, store, ice box or vehicle. One per organisation is
 * the default (created as "Main store" when first needed); purchases are received into it unless
 * another is chosen. Branches arrive later (`branch_id`).
 */
export const storageLocations = ops.table(
  'storage_locations',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    name: text('name').notNull(),
    kind: text('kind', { enum: STORAGE_KINDS }).notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('storage_locations_org_id_key').on(t.organisationId, t.id),
    uniqueIndex('storage_locations_org_name_key')
      .on(t.organisationId, t.name)
      .where(sql`${t.archivedAt} is null`),
    // At most one default per organisation, and never an archived one.
    uniqueIndex('storage_locations_org_default_key')
      .on(t.organisationId)
      .where(sql`${t.isDefault}`),
    check('storage_locations_kind_valid', oneOf(t.kind, STORAGE_KINDS)),
    check(
      'storage_locations_default_active',
      sql`not (${t.isDefault} and ${t.archivedAt} is not null)`,
    ),
    tenantIsolationPolicy(t.organisationId),
  ],
);

export const MOVEMENT_TYPES = [
  'receipt',
  'sale_issue',
  'transfer_out',
  'transfer_in',
  'processing_in',
  'processing_out',
  'adjustment_gain',
  'adjustment_loss',
  'loss',
] as const;

/**
 * The stock ledger: every change to a batch's kilograms, signed (+ in, - out). Append-only:
 * the runtime role may insert and read but never update or delete (custom migration).
 */
export const LOSS_REASONS = [
  'spoilage',
  'rejection',
  'damage',
  'theft',
  'shrinkage_drying',
  'weighing_variance',
  'other',
] as const;

export const inventoryMovements = ops.table(
  'inventory_movements',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id').notNull(),
    batchId: uuid('batch_id').notNull(),
    storageLocationId: uuid('storage_location_id').notNull(),
    movementType: text('movement_type', { enum: MOVEMENT_TYPES }).notNull(),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    /** Why stock was lost (movement_type = 'loss' only). */
    lossReason: text('loss_reason', { enum: LOSS_REASONS }),
    /** What the person recorded, e.g. "fridge failed overnight". Required for adjustments. */
    note: text('note'),
    /** The source document, e.g. ('purchase', purchase id) or ('adjustment', movement id). */
    referenceType: text('reference_type').notNull(),
    referenceId: uuid('reference_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'inventory_movements_batch_fk',
      columns: [t.organisationId, t.batchId],
      foreignColumns: [batches.organisationId, batches.id],
    }),
    foreignKey({
      name: 'inventory_movements_location_fk',
      columns: [t.organisationId, t.storageLocationId],
      foreignColumns: [storageLocations.organisationId, storageLocations.id],
    }),
    check('inventory_movements_type_valid', oneOf(t.movementType, MOVEMENT_TYPES)),
    check('inventory_movements_not_zero', sql`${t.quantityKg} <> 0`),
    // Losses always say why; nothing else carries a loss reason.
    check(
      'inventory_movements_loss_reason',
      sql`(${t.movementType} = 'loss') = (${t.lossReason} is not null)`,
    ),
    check(
      'inventory_movements_loss_reason_valid',
      sql`${t.lossReason} is null or ${oneOf(t.lossReason, LOSS_REASONS)}`,
    ),
    // Direction follows the type: receipts and gains add stock; issues, losses and transfers out remove it.
    check(
      'inventory_movements_sign',
      sql`case when ${t.movementType} in ('receipt', 'transfer_in', 'processing_in', 'adjustment_gain') then ${t.quantityKg} > 0 else ${t.quantityKg} < 0 end`,
    ),
    index('inventory_movements_org_batch_idx').on(t.organisationId, t.batchId),
    index('inventory_movements_org_time_idx').on(t.organisationId, t.occurredAt),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * Kilograms on hand per batch and storage location, kept in step with the ledger in the same
 * transaction. The CHECK makes overselling impossible even under concurrency (rows are locked
 * on change).
 */
export const inventoryBalances = ops.table(
  'inventory_balances',
  {
    organisationId: uuid('organisation_id').notNull(),
    batchId: uuid('batch_id').notNull(),
    storageLocationId: uuid('storage_location_id').notNull(),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.storageLocationId] }),
    foreignKey({
      name: 'inventory_balances_batch_fk',
      columns: [t.organisationId, t.batchId],
      foreignColumns: [batches.organisationId, batches.id],
    }),
    foreignKey({
      name: 'inventory_balances_location_fk',
      columns: [t.organisationId, t.storageLocationId],
      foreignColumns: [storageLocations.organisationId, storageLocations.id],
    }),
    check('inventory_balances_not_negative', sql`${t.quantityKg} >= 0`),
    index('inventory_balances_org_idx').on(t.organisationId),
    index('inventory_balances_org_location_idx').on(t.organisationId, t.storageLocationId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * Sale statuses (DATABASE.md §3.5). `quoted` is a quote or order not yet delivered; `fulfilled`
 * means the stock left and the invoice was issued (a spot sale is fulfilled at once).
 * `confirmed` is reserved for orders committed but delivered later (deliveries, 3.11).
 */
export const SALE_STATUSES = ['quoted', 'confirmed', 'fulfilled', 'cancelled'] as const;

/** A sale to a buyer, from quote to fulfilment. Fulfilled sales are not edited. */
export const salesOrders = ops.table(
  'sales_orders',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    /** Per organisation and year, e.g. SO-2026-000042. */
    number: text('number').notNull(),
    partnerId: uuid('partner_id').notNull(),
    saleDate: date('sale_date').notNull(),
    status: text('status', { enum: SALE_STATUSES }).notNull().default('quoted'),
    currency: char('currency', { length: 3 })
      .notNull()
      .references(() => currencies.code),
    totalMinor: bigint('total_minor', { mode: 'bigint' }).notNull(),
    /** When the buyer should pay, as agreed on the quote; copied to the invoice. */
    dueDate: date('due_date'),
    /** Cost of the stock that left, known once fulfilled (sum of allocation costs). */
    costMinor: bigint('cost_minor', { mode: 'bigint' }),
    notes: text('notes'),
    fulfilledAt: timestamp('fulfilled_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('sales_orders_org_id_key').on(t.organisationId, t.id),
    unique('sales_orders_org_number_key').on(t.organisationId, t.number),
    foreignKey({
      name: 'sales_orders_partner_fk',
      columns: [t.organisationId, t.partnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }),
    check('sales_orders_status_valid', oneOf(t.status, SALE_STATUSES)),
    check('sales_orders_total_not_negative', sql`${t.totalMinor} >= 0`),
    check(
      'sales_orders_fulfilled_has_cost',
      sql`(${t.status} = 'fulfilled') = (${t.fulfilledAt} is not null and ${t.costMinor} is not null)`,
    ),
    check(
      'sales_orders_cancelled_at',
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)`,
    ),
    index('sales_orders_org_status_date_idx').on(t.organisationId, t.status, t.saleDate),
    index('sales_orders_org_partner_idx').on(t.organisationId, t.partnerId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/** What was sold: quantity as entered and in kg, price per entered unit, exact line total. */
export const salesLines = ops.table(
  'sales_lines',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id').notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    lineNo: integer('line_no').notNull(),
    catalogueItemId: uuid('catalogue_item_id').notNull(),
    /** Sell from this batch only; otherwise the oldest stock of the item is used first. */
    batchId: uuid('batch_id'),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    unitCode: text('unit_code')
      .notNull()
      .references(() => units.code),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    unitPriceMinor: bigint('unit_price_minor', { mode: 'bigint' }).notNull(),
    lineTotalMinor: bigint('line_total_minor', { mode: 'bigint' }).notNull(),
    /** Cost of the kilograms allocated to this line, once fulfilled. */
    costMinor: bigint('cost_minor', { mode: 'bigint' }),
  },
  (t) => [
    unique('sales_lines_org_id_key').on(t.organisationId, t.id),
    unique('sales_lines_order_line_no_key').on(t.salesOrderId, t.lineNo),
    foreignKey({
      name: 'sales_lines_order_fk',
      columns: [t.organisationId, t.salesOrderId],
      foreignColumns: [salesOrders.organisationId, salesOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'sales_lines_item_fk',
      columns: [t.organisationId, t.catalogueItemId],
      foreignColumns: [catalogueItems.organisationId, catalogueItems.id],
    }),
    foreignKey({
      name: 'sales_lines_batch_fk',
      columns: [t.organisationId, t.batchId],
      foreignColumns: [batches.organisationId, batches.id],
    }),
    check('sales_lines_quantity_positive', sql`${t.quantity} > 0 and ${t.quantityKg} > 0`),
    check(
      'sales_lines_money_not_negative',
      sql`${t.unitPriceMinor} >= 0 and ${t.lineTotalMinor} >= 0 and (${t.costMinor} is null or ${t.costMinor} >= 0)`,
    ),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * Which batches (and from where) each sale line was filled from, and what those kilograms cost.
 * This is what makes a sale traceable to its catch and gives its margin.
 */
export const saleBatchAllocations = ops.table(
  'sale_batch_allocations',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id').notNull(),
    salesLineId: uuid('sales_line_id').notNull(),
    batchId: uuid('batch_id').notNull(),
    storageLocationId: uuid('storage_location_id').notNull(),
    quantityKg: numeric('quantity_kg', { precision: 14, scale: 3 }).notNull(),
    costMinor: bigint('cost_minor', { mode: 'bigint' }).notNull(),
  },
  (t) => [
    foreignKey({
      name: 'sale_batch_allocations_line_fk',
      columns: [t.organisationId, t.salesLineId],
      foreignColumns: [salesLines.organisationId, salesLines.id],
    }),
    foreignKey({
      name: 'sale_batch_allocations_batch_fk',
      columns: [t.organisationId, t.batchId],
      foreignColumns: [batches.organisationId, batches.id],
    }),
    foreignKey({
      name: 'sale_batch_allocations_location_fk',
      columns: [t.organisationId, t.storageLocationId],
      foreignColumns: [storageLocations.organisationId, storageLocations.id],
    }),
    check('sale_batch_allocations_positive', sql`${t.quantityKg} > 0 and ${t.costMinor} >= 0`),
    index('sale_batch_allocations_org_line_idx').on(t.organisationId, t.salesLineId),
    index('sale_batch_allocations_org_batch_idx').on(t.organisationId, t.batchId),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * Invoices are issued from fulfilled sales and never edited (the runtime role may not update or
 * delete them). Numbered per organisation and year (INV-YYYY-NNNNNN). Tax authority references
 * (eTIMS, EFRIS, EFD) arrive with those integrations.
 */
export const invoices = ops.table(
  'invoices',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    number: text('number').notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    issueDate: date('issue_date').notNull(),
    dueDate: date('due_date'),
    currency: char('currency', { length: 3 })
      .notNull()
      .references(() => currencies.code),
    totalMinor: bigint('total_minor', { mode: 'bigint' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('invoices_org_id_key').on(t.organisationId, t.id),
    unique('invoices_org_number_key').on(t.organisationId, t.number),
    unique('invoices_order_key').on(t.organisationId, t.salesOrderId),
    foreignKey({
      name: 'invoices_order_fk',
      columns: [t.organisationId, t.salesOrderId],
      foreignColumns: [salesOrders.organisationId, salesOrders.id],
    }),
    check('invoices_total_not_negative', sql`${t.totalMinor} >= 0`),
    check('invoices_due_after_issue', sql`${t.dueDate} is null or ${t.dueDate} >= ${t.issueDate}`),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/** `in`: money received (from a buyer); `out`: money paid (to a supplier, or an advance). */
export const PAYMENT_DIRECTIONS = ['in', 'out'] as const;
/** How the money moved. Mobile money (M-Pesa, MTN MoMo, Airtel Money) needs its transaction code. */
export const PAYMENT_METHODS = ['cash', 'mobile_money', 'bank'] as const;

/**
 * Money in or out (DATABASE.md §3.5 "Trading"). Recorded by hand with the mobile-money or bank
 * reference (no provider integration yet). Allocated to invoices (money in) or purchases (money
 * out); what is not allocated is credit: an advance to a fisher, or a buyer's deposit, used
 * against later documents. Payments are never edited or deleted: a mistake is reversed (with a
 * reason), which also voids its allocations. The runtime role may update only the reversal
 * columns, and only once (0018).
 */
export const payments = ops.table(
  'payments',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id')
      .notNull()
      .references(() => organisations.id),
    /** Per organisation and year: RCT-2026-000001 (money in), PAY-2026-000001 (money out). */
    number: text('number').notNull(),
    direction: text('direction', { enum: PAYMENT_DIRECTIONS }).notNull(),
    partnerId: uuid('partner_id').notNull(),
    paymentDate: date('payment_date').notNull(),
    method: text('method', { enum: PAYMENT_METHODS }).notNull(),
    /** M-Pesa / mobile-money transaction code, bank reference or cheque number. */
    reference: text('reference'),
    currency: char('currency', { length: 3 })
      .notNull()
      .references(() => currencies.code),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    notes: text('notes'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    createdAt: createdAt(),
    version: version(),
  },
  (t) => [
    unique('payments_org_id_key').on(t.organisationId, t.id),
    unique('payments_org_number_key').on(t.organisationId, t.number),
    foreignKey({
      name: 'payments_partner_fk',
      columns: [t.organisationId, t.partnerId],
      foreignColumns: [tradingPartners.organisationId, tradingPartners.id],
    }),
    check('payments_direction_valid', oneOf(t.direction, PAYMENT_DIRECTIONS)),
    check('payments_method_valid', oneOf(t.method, PAYMENT_METHODS)),
    check('payments_amount_positive', sql`${t.amountMinor} > 0`),
    check(
      'payments_mobile_money_has_reference',
      sql`${t.method} <> 'mobile_money' or ${t.reference} is not null`,
    ),
    check(
      'payments_reversal_complete',
      sql`(${t.reversedAt} is null) = (${t.reversalReason} is null)`,
    ),
    // The same M-Pesa code or bank reference can't be recorded twice (a common double entry).
    uniqueIndex('payments_org_method_reference_key')
      .on(t.organisationId, t.method, sql`upper(${t.reference})`)
      .where(sql`${t.reference} is not null and ${t.reversedAt} is null`),
    index('payments_org_partner_idx').on(t.organisationId, t.partnerId),
    index('payments_org_date_idx').on(t.organisationId, t.paymentDate),
    tenantIsolationPolicy(t.organisationId),
  ],
);

/**
 * How much of a payment settles which document: an invoice (money in) or a confirmed purchase
 * (money out), exactly one. Append-only; allocations of a reversed payment no longer count.
 * The service keeps the total within the payment and each document's outstanding amount, under
 * row locks on the payment and the documents' parent rows.
 */
export const paymentAllocations = ops.table(
  'payment_allocations',
  {
    id: idColumn(),
    organisationId: uuid('organisation_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    invoiceId: uuid('invoice_id'),
    purchaseId: uuid('purchase_id'),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'payment_allocations_payment_fk',
      columns: [t.organisationId, t.paymentId],
      foreignColumns: [payments.organisationId, payments.id],
    }),
    foreignKey({
      name: 'payment_allocations_invoice_fk',
      columns: [t.organisationId, t.invoiceId],
      foreignColumns: [invoices.organisationId, invoices.id],
    }),
    foreignKey({
      name: 'payment_allocations_purchase_fk',
      columns: [t.organisationId, t.purchaseId],
      foreignColumns: [purchases.organisationId, purchases.id],
    }),
    check(
      'payment_allocations_one_document',
      sql`num_nonnulls(${t.invoiceId}, ${t.purchaseId}) = 1`,
    ),
    check('payment_allocations_amount_positive', sql`${t.amountMinor} > 0`),
    index('payment_allocations_org_payment_idx').on(t.organisationId, t.paymentId),
    index('payment_allocations_org_invoice_idx').on(t.organisationId, t.invoiceId),
    index('payment_allocations_org_purchase_idx').on(t.organisationId, t.purchaseId),
    tenantIsolationPolicy(t.organisationId),
  ],
);
