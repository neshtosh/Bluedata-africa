import { z } from 'zod';
import { DocumentPaymentSchema, PayNowSchema } from './payments.js';
import { Uuid } from './common.js';
import { IsoDate, MoneyAmount, Quantity, SUPPLY_ORIGINS } from './supply.js';

export const PURCHASE_STATUSES = ['draft', 'confirmed', 'cancelled'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export const PurchaseLineSchema = z.object({
  id: Uuid,
  lineNo: z.number().int(),
  catalogueItemId: Uuid,
  supplyRecordId: Uuid.nullable(),
  origin: z.enum(SUPPLY_ORIGINS),
  quantity: z.string(),
  unitCode: z.string(),
  quantityKg: z.string(),
  /** Per `unitCode`, in major units of the purchase currency. */
  unitPrice: z.string(),
  lineTotal: z.string(),
  /** The stock batch created when the purchase was confirmed. */
  batch: z.object({ id: Uuid, number: z.string() }).nullable(),
});
export type PurchaseLine = z.infer<typeof PurchaseLineSchema>;

export const PurchaseSchema = z.object({
  id: Uuid,
  number: z.string(),
  partnerId: Uuid,
  purchaseDate: IsoDate,
  status: z.enum(PURCHASE_STATUSES),
  currency: z.string(),
  total: z.string(),
  totalKg: z.string(),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  confirmedAt: z.iso.datetime({ offset: true }).nullable(),
  /** What has been paid to the supplier, once confirmed (null for drafts and cancelled). */
  payment: DocumentPaymentSchema.nullable(),
  lines: z.array(PurchaseLineSchema),
  version: z.number().int(),
});
export type Purchase = z.infer<typeof PurchaseSchema>;

const Text = (max: number) => z.string().trim().min(1).max(max);

export const CreatePurchaseLineSchema = z.strictObject({
  catalogueItemId: Uuid,
  quantity: Quantity,
  /** Defaults to the catalogue item's default unit. */
  unitCode: z.string().min(1).max(20).optional(),
  /** Price per unit, in the organisation's currency. Zero is allowed (e.g. a gift or sample). */
  unitPrice: MoneyAmount,
  /** Defaults to the supply offer's origin, else the supplier's production type. */
  origin: z.enum(SUPPLY_ORIGINS).optional(),
  /** The supplier's open offer this line takes up; it is marked purchased on confirmation. */
  supplyRecordId: Uuid.optional(),
});
export type CreatePurchaseLine = z.input<typeof CreatePurchaseLineSchema>;

export const CreatePurchaseSchema = z.strictObject({
  partnerId: Uuid,
  /** Defaults to today in the organisation's timezone. */
  purchaseDate: IsoDate.optional(),
  /**
   * true (default): a spot purchase, received into stock now. false: a planned purchase, saved
   * as a draft and confirmed when the fish arrives.
   */
  receiveNow: z.boolean().default(true),
  /** Where the fish goes when received. Defaults to the organisation's default location. */
  storageLocationId: Uuid.optional(),
  location: Text(160).optional(),
  notes: Text(1000).optional(),
  /** Paid on the spot (only with receiveNow): recorded as a payment to the supplier. */
  payment: PayNowSchema.optional(),
  lines: z
    .array(CreatePurchaseLineSchema)
    .min(1, 'Add at least one line')
    .max(50)
    .refine(
      (lines) => {
        const offers = lines.flatMap((l) => (l.supplyRecordId ? [l.supplyRecordId] : []));
        return new Set(offers).size === offers.length;
      },
      { message: 'Each supply offer can be used on one line only' },
    ),
});
export type CreatePurchase = z.input<typeof CreatePurchaseSchema>;

/** Confirm (receive) or cancel a draft: send the version you last read. */
export const PurchaseActionSchema = z.strictObject({ version: z.number().int().positive() });

/** Receive a draft: optionally into a specific storage location (default otherwise). */
export const ConfirmPurchaseSchema = z.strictObject({
  version: z.number().int().positive(),
  storageLocationId: Uuid.optional(),
  /** Paid on arrival: recorded as a payment to the supplier. */
  payment: PayNowSchema.optional(),
});

export const ListPurchasesQuerySchema = z.object({
  status: z.enum(PURCHASE_STATUSES).optional(),
  partnerId: Uuid.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});

// --- Inventory ---

export const BatchSchema = z.object({
  id: Uuid,
  number: z.string(),
  catalogueItemId: Uuid,
  origin: z.enum(SUPPLY_ORIGINS),
  supplierPartnerId: Uuid.nullable(),
  purchase: z.object({ id: Uuid, number: z.string() }).nullable(),
  catchOrHarvestDate: IsoDate,
  receivedOn: IsoDate,
  quantityKgReceived: z.string(),
  /** Total on hand across all storage locations. */
  quantityKgOnHand: z.string(),
  /** Where the stock is: kg per storage location (locations with stock only). */
  locations: z.array(z.object({ storageLocationId: Uuid, quantityKg: z.string() })),
  cost: z.string(),
  /** cost / kg received, rounded to the currency's minor unit (display only). */
  costPerKg: z.string(),
  currency: z.string(),
});
export type Batch = z.infer<typeof BatchSchema>;

export const ListBatchesQuerySchema = z.object({
  catalogueItemId: Uuid.optional(),
  /** Default true: only batches with stock left. */
  inStock: z.stringbool().optional(),
});

export const StockSummarySchema = z.object({
  currency: z.string(),
  /** Total kilograms on hand across all batches. */
  onHandKg: z.string(),
  /** Cost of the stock on hand, pro rata by kg per batch. */
  onHandCost: z.string(),
  items: z.array(
    z.object({
      catalogueItemId: Uuid,
      onHandKg: z.string(),
      onHandCost: z.string(),
      batches: z.number().int(),
    }),
  ),
  /** Confirmed purchases dated in the last 7 days (including today). */
  purchasesLast7Days: z.object({ count: z.number().int(), total: z.string() }),
  /** Fulfilled sales dated in the last 7 days, with their gross margin. */
  salesLast7Days: z.object({ count: z.number().int(), total: z.string(), margin: z.string() }),
});
export type StockSummary = z.infer<typeof StockSummarySchema>;

// --- Storage locations, losses, counts and transfers (3.5) ---

export const STORAGE_KINDS = ['cold_room', 'freezer', 'ambient', 'ice_box', 'vehicle'] as const;
export type StorageKind = (typeof STORAGE_KINDS)[number];
export const LOSS_REASONS = [
  'spoilage',
  'rejection',
  'damage',
  'theft',
  'shrinkage_drying',
  'weighing_variance',
  'other',
] as const;
export type LossReason = (typeof LOSS_REASONS)[number];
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
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const StorageLocationSchema = z.object({
  id: Uuid,
  name: z.string(),
  kind: z.enum(STORAGE_KINDS),
  isDefault: z.boolean(),
  archived: z.boolean(),
  /** Kilograms currently stored here. */
  quantityKg: z.string(),
  version: z.number().int(),
});
export type StorageLocation = z.infer<typeof StorageLocationSchema>;

const LocationName = z.string().trim().min(1).max(80);

export const CreateStorageLocationSchema = z.strictObject({
  name: LocationName,
  kind: z.enum(STORAGE_KINDS),
  /** Make this where purchases are received by default. */
  isDefault: z.boolean().default(false),
});

export const UpdateStorageLocationSchema = z.strictObject({
  version: z.number().int().positive(),
  name: LocationName.optional(),
  kind: z.enum(STORAGE_KINDS).optional(),
  /** Only `true`: to change the default, make another location the default. */
  isDefault: z.literal(true).optional(),
  archived: z.boolean().optional(),
});

/** Positive kilograms, up to the gram. */
export const Kilograms = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Use a number of kilograms like 12.5')
  .refine((value) => Number(value) > 0, 'Must be more than 0 kg');

/** Kilograms that may be zero (a count can find nothing left). */
export const KilogramsOrZero = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Use a number of kilograms like 12.5');

const Note = z.string().trim().min(1).max(500);

/**
 * A stock adjustment on one batch in one location:
 * - `loss`: fish lost (spoiled, rejected, damaged, stolen, dried out...), with a reason;
 * - `count`: what a physical count found; the difference is recorded as a gain or loss, and a
 *   note explaining it is required.
 */
export const AdjustStockSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('loss'),
    batchId: Uuid,
    storageLocationId: Uuid,
    quantityKg: Kilograms,
    reason: z.enum(LOSS_REASONS),
    note: Note.optional(),
  }),
  z.strictObject({
    type: z.literal('count'),
    batchId: Uuid,
    storageLocationId: Uuid,
    countedKg: KilogramsOrZero,
    note: Note,
  }),
]);
export type AdjustStock = z.input<typeof AdjustStockSchema>;

export const TransferStockSchema = z
  .strictObject({
    batchId: Uuid,
    fromLocationId: Uuid,
    toLocationId: Uuid,
    quantityKg: Kilograms,
    note: Note.optional(),
  })
  .refine((t) => t.fromLocationId !== t.toLocationId, {
    message: 'Choose a different location to move to',
    path: ['toLocationId'],
  });
export type TransferStock = z.input<typeof TransferStockSchema>;

export const StockMovementSchema = z.object({
  id: Uuid,
  batchId: Uuid,
  storageLocationId: Uuid,
  type: z.enum(MOVEMENT_TYPES),
  /** Signed: positive into stock, negative out. */
  quantityKg: z.string(),
  lossReason: z.enum(LOSS_REASONS).nullable(),
  note: z.string().nullable(),
  referenceType: z.string(),
  referenceId: Uuid,
  occurredAt: z.iso.datetime({ offset: true }),
});
export type StockMovement = z.infer<typeof StockMovementSchema>;
