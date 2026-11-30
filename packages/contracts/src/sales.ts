import { z } from 'zod';
import { Uuid } from './common.js';
import { DocumentPaymentSchema, PayNowSchema } from './payments.js';
import { IsoDate, MoneyAmount, Quantity } from './supply.js';

/** `quoted` (not delivered yet), `fulfilled` (stock left, invoice issued), `cancelled`. */
export const SALE_STATUSES = ['quoted', 'confirmed', 'fulfilled', 'cancelled'] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SaleAllocationSchema = z.object({
  batchId: Uuid,
  batchNumber: z.string(),
  storageLocationId: Uuid,
  quantityKg: z.string(),
  /** What those kilograms cost (pro rata from the batch). */
  cost: z.string(),
});

export const SaleLineSchema = z.object({
  id: Uuid,
  lineNo: z.number().int(),
  catalogueItemId: Uuid,
  /** Set when the line had to come from one particular batch. */
  batchId: Uuid.nullable(),
  quantity: z.string(),
  unitCode: z.string(),
  quantityKg: z.string(),
  unitPrice: z.string(),
  lineTotal: z.string(),
  /** Known once fulfilled. */
  cost: z.string().nullable(),
  margin: z.string().nullable(),
  allocations: z.array(SaleAllocationSchema),
});
export type SaleLine = z.infer<typeof SaleLineSchema>;

export const InvoiceSummarySchema = z.object({
  id: Uuid,
  number: z.string(),
  issueDate: IsoDate,
  dueDate: IsoDate.nullable(),
});

export const SaleSchema = z.object({
  id: Uuid,
  number: z.string(),
  partnerId: Uuid,
  saleDate: IsoDate,
  /** When the buyer should pay (agreed on the quote, or set at sale). */
  dueDate: IsoDate.nullable(),
  status: z.enum(SALE_STATUSES),
  currency: z.string(),
  total: z.string(),
  totalKg: z.string(),
  /** Cost of the stock sold and the resulting gross margin, once fulfilled. */
  cost: z.string().nullable(),
  margin: z.string().nullable(),
  notes: z.string().nullable(),
  invoice: InvoiceSummarySchema.nullable(),
  /** What the buyer has paid against the invoice (null until fulfilled). */
  payment: DocumentPaymentSchema.nullable(),
  fulfilledAt: z.iso.datetime({ offset: true }).nullable(),
  lines: z.array(SaleLineSchema),
  version: z.number().int(),
});
export type Sale = z.infer<typeof SaleSchema>;

export const CreateSaleLineSchema = z.strictObject({
  catalogueItemId: Uuid,
  quantity: Quantity,
  /** Defaults to the catalogue item's default unit. */
  unitCode: z.string().min(1).max(20).optional(),
  /** Price per unit, in the organisation's currency. */
  unitPrice: MoneyAmount,
  /** Sell from this batch only. Otherwise the oldest catch of the item goes first. */
  batchId: Uuid.optional(),
});
export type CreateSaleLine = z.input<typeof CreateSaleLineSchema>;

export const CreateSaleSchema = z.strictObject({
  /** The buyer. */
  partnerId: Uuid,
  /** Defaults to today in the organisation's timezone. */
  saleDate: IsoDate.optional(),
  /**
   * true (default): the fish leaves now: stock is taken and the invoice issued. false: a quote
   * or order, fulfilled later.
   */
  fulfilNow: z.boolean().default(true),
  /** Take stock only from this location. Otherwise from wherever the batches are. */
  storageLocationId: Uuid.optional(),
  /** When the buyer should pay; on or after the sale date. */
  dueDate: IsoDate.optional(),
  notes: z.string().trim().min(1).max(1000).optional(),
  /** Paid on the spot (only with fulfilNow): recorded as money received for the invoice. */
  payment: PayNowSchema.optional(),
  lines: z.array(CreateSaleLineSchema).min(1, 'Add at least one line').max(50),
});
export type CreateSale = z.input<typeof CreateSaleSchema>;

export const FulfilSaleSchema = z.strictObject({
  version: z.number().int().positive(),
  storageLocationId: Uuid.optional(),
  dueDate: IsoDate.optional(),
  /** Paid on delivery: recorded as money received for the invoice. */
  payment: PayNowSchema.optional(),
});

export const SaleActionSchema = z.strictObject({ version: z.number().int().positive() });

export const ListSalesQuerySchema = z.object({
  status: z.enum(SALE_STATUSES).optional(),
  partnerId: Uuid.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});
