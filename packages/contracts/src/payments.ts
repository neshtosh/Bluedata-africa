import { z } from 'zod';
import { Uuid } from './common.js';
import { IsoDate, MoneyAmount } from './supply.js';

/** `in`: money received (from a buyer); `out`: money paid (to a supplier, or an advance). */
export const PAYMENT_DIRECTIONS = ['in', 'out'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

/** Recorded by hand: no M-Pesa / MoMo / bank integration yet. */
export const PAYMENT_METHODS = ['cash', 'mobile_money', 'bank'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['unpaid', 'partially_paid', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const Text = (max: number) => z.string().trim().min(1).max(max);

/** M-Pesa / mobile-money transaction code, bank reference or cheque number. */
const Reference = Text(60);

/** How much of an invoice or confirmed purchase has been paid (reversed payments don't count). */
export const DocumentPaymentSchema = z.object({
  paid: z.string(),
  outstanding: z.string(),
  status: z.enum(PAYMENT_STATUSES),
});
export type DocumentPayment = z.infer<typeof DocumentPaymentSchema>;

export const PaymentAllocationSchema = z.object({
  id: Uuid,
  /** Exactly one of invoiceId (money in) and purchaseId (money out). */
  invoiceId: Uuid.nullable(),
  purchaseId: Uuid.nullable(),
  /** The sale an invoice belongs to, so the app can link to it. */
  saleId: Uuid.nullable(),
  /** INV-… or PO-… */
  documentNumber: z.string(),
  amount: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type PaymentAllocation = z.infer<typeof PaymentAllocationSchema>;

export const PaymentSchema = z.object({
  id: Uuid,
  /** RCT-YYYY-NNNNNN (money in) or PAY-YYYY-NNNNNN (money out). */
  number: z.string(),
  direction: z.enum(PAYMENT_DIRECTIONS),
  partnerId: Uuid,
  paymentDate: IsoDate,
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().nullable(),
  currency: z.string(),
  amount: z.string(),
  /** Allocated to invoices or purchases. */
  allocated: z.string(),
  /** Not yet allocated: an advance (out) or the buyer's credit (in). Zero once reversed. */
  unallocated: z.string(),
  notes: z.string().nullable(),
  reversed: z.object({ at: z.iso.datetime({ offset: true }), reason: z.string() }).nullable(),
  allocations: z.array(PaymentAllocationSchema),
  createdAt: z.iso.datetime({ offset: true }),
  version: z.number().int(),
});
export type Payment = z.infer<typeof PaymentSchema>;

export const AllocationInputSchema = z
  .strictObject({
    /** For money in. */
    invoiceId: Uuid.optional(),
    /** For money out. */
    purchaseId: Uuid.optional(),
    amount: MoneyAmount,
  })
  .refine((a) => (a.invoiceId === undefined) !== (a.purchaseId === undefined), {
    message: 'Give either an invoice or a purchase',
  });
export type AllocationInput = z.input<typeof AllocationInputSchema>;

const Allocations = z.array(AllocationInputSchema).min(1).max(50);

const needsReference = (p: { method: PaymentMethod; reference?: string | undefined }) =>
  p.method !== 'mobile_money' || p.reference !== undefined;
const referenceRule = {
  message: 'Enter the mobile-money transaction code',
  path: ['reference'],
};

export const CreatePaymentSchema = z
  .strictObject({
    partnerId: Uuid,
    direction: z.enum(PAYMENT_DIRECTIONS),
    /** Defaults to today in the organisation's timezone. */
    paymentDate: IsoDate.optional(),
    method: z.enum(PAYMENT_METHODS),
    /** Required for mobile money. */
    reference: Reference.optional(),
    amount: MoneyAmount,
    notes: Text(1000).optional(),
    /** Exactly what this payment settles. Otherwise see `apply`. */
    allocations: Allocations.optional(),
    /**
     * Without `allocations`: `oldest_first` (default) settles the partner's oldest open invoices
     * (money in) or purchases (money out) first; `none` keeps it all as credit, e.g. an advance
     * to a fisher. Anything left over stays as credit either way.
     */
    apply: z.enum(['oldest_first', 'none']).default('oldest_first'),
  })
  .refine(needsReference, referenceRule);
export type CreatePayment = z.input<typeof CreatePaymentSchema>;

/** Use a payment's unallocated credit: on the given documents, or the oldest open ones. */
export const AllocatePaymentSchema = z.strictObject({ allocations: Allocations.optional() });

export const ReversePaymentSchema = z.strictObject({
  version: z.number().int().positive(),
  reason: Text(500),
});

export const ListPaymentsQuerySchema = z.object({
  direction: z.enum(PAYMENT_DIRECTIONS).optional(),
  partnerId: Uuid.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});

/** Paid on the spot, with the purchase or sale: recorded as a payment allocated to it. */
export const PayNowSchema = z
  .strictObject({
    method: z.enum(PAYMENT_METHODS),
    reference: Reference.optional(),
    /** Defaults to the full total; less is a part-payment. */
    amount: MoneyAmount.optional(),
  })
  .refine(needsReference, referenceRule);
export type PayNow = z.input<typeof PayNowSchema>;

// --- Balances: who owes whom ---

export const PartnerBalanceSchema = z.object({
  partnerId: Uuid,
  /** Unpaid on the partner's invoices: they owe you. */
  receivable: z.string(),
  /** Part of `receivable` past its due date. */
  overdue: z.string(),
  /** Unpaid on purchases from the partner: you owe them. */
  payable: z.string(),
  /** Money they paid you that isn't allocated yet (you hold it for them). */
  credit: z.string(),
  /** Money you paid them that isn't allocated yet, e.g. an advance against future fish. */
  advances: z.string(),
  /** receivable − payable − credit + advances. Positive: they owe you; negative: you owe them. */
  net: z.string(),
});
export type PartnerBalance = z.infer<typeof PartnerBalanceSchema>;

export const BalancesSchema = z.object({
  currency: z.string(),
  receivable: z.string(),
  overdue: z.string(),
  payable: z.string(),
  credit: z.string(),
  advances: z.string(),
  /** Partners with anything open, largest net amount either way first. */
  partners: z.array(PartnerBalanceSchema),
});
export type Balances = z.infer<typeof BalancesSchema>;

export const STATEMENT_ENTRY_KINDS = ['invoice', 'purchase', 'payment_in', 'payment_out'] as const;

export const PartnerAccountSchema = z.object({
  partnerId: Uuid,
  currency: z.string(),
  balance: PartnerBalanceSchema,
  openInvoices: z.array(
    z.object({
      invoiceId: Uuid,
      saleId: Uuid,
      number: z.string(),
      issueDate: IsoDate,
      dueDate: IsoDate.nullable(),
      total: z.string(),
      paid: z.string(),
      outstanding: z.string(),
      overdue: z.boolean(),
    }),
  ),
  openPurchases: z.array(
    z.object({
      purchaseId: Uuid,
      number: z.string(),
      purchaseDate: IsoDate,
      total: z.string(),
      paid: z.string(),
      outstanding: z.string(),
    }),
  ),
  /** Payments with credit left to use (not reversed). */
  unallocatedPayments: z.array(
    z.object({
      paymentId: Uuid,
      number: z.string(),
      direction: z.enum(PAYMENT_DIRECTIONS),
      paymentDate: IsoDate,
      amount: z.string(),
      unallocated: z.string(),
    }),
  ),
  /**
   * Everything with the partner in date order, with a running balance (positive: they owe you).
   * Invoices and money paid to them add; purchases and money received from them subtract.
   * Reversed payments are left out.
   */
  statement: z.array(
    z.object({
      date: IsoDate,
      kind: z.enum(STATEMENT_ENTRY_KINDS),
      id: Uuid,
      number: z.string(),
      debit: z.string(),
      credit: z.string(),
      balance: z.string(),
    }),
  ),
});
export type PartnerAccount = z.infer<typeof PartnerAccountSchema>;
