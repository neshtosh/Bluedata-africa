'use client';

// Payment pieces shared by the purchase, sale and payment screens.
import type { DocumentPayment, PaymentMethod, PayNow } from '@blue/contracts';
import { Badge, Field, Input, Select } from '@blue/ui';
import { grouped } from './numbers';

/** Query keys that show money owed or paid; refreshed after any payment. */
export const MONEY_KEYS = ['payments', 'balances', 'sales', 'purchases'] as const;

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  mobile_money: 'Mobile money',
  bank: 'Bank',
};

/** The reference field's label for each method (required only for mobile money). */
export const REFERENCE_LABEL: Record<PaymentMethod, string> = {
  cash: 'Receipt no. (optional)',
  mobile_money: 'Transaction code',
  bank: 'Bank reference (optional)',
};

const STATUS: Record<
  DocumentPayment['status'],
  { tone: 'success' | 'warning' | 'neutral'; label: string }
> = {
  paid: { tone: 'success', label: 'Paid' },
  partially_paid: { tone: 'warning', label: 'Part paid' },
  unpaid: { tone: 'neutral', label: 'Unpaid' },
};

/** "Paid", "Part paid" or "Unpaid", with what is still owed. */
export function PaymentStatus({
  payment,
  currency,
}: {
  payment: DocumentPayment | null;
  currency: string;
}) {
  if (!payment) return null;
  const { tone, label } = STATUS[payment.status];
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Badge tone={tone}>{label}</Badge>
      {payment.status === 'partially_paid' ? (
        <span className="tabular text-[12px] text-mist-500">
          {currency} {grouped(payment.outstanding)} left
        </span>
      ) : null}
    </div>
  );
}

export interface PayNowState {
  mode: 'none' | 'full' | 'part';
  method: PaymentMethod;
  reference: string;
  amount: string;
}

export const NO_PAYMENT: PayNowState = { mode: 'none', method: 'cash', reference: '', amount: '' };

/** The request body's `payment`, or undefined when nothing was paid now. */
export function payNowBody(state: PayNowState): PayNow | undefined {
  if (state.mode === 'none') return undefined;
  const reference = state.reference.trim();
  return {
    method: state.method,
    ...(reference ? { reference } : {}),
    ...(state.mode === 'part' ? { amount: state.amount.trim().replace(/,/g, '') } : {}),
  };
}

/**
 * "Paid now?" on a purchase or sale: not yet (on credit), in full, or in part, with how and the
 * transaction code. Recorded as a payment settling that document.
 */
export function PayNowFields({
  value,
  onChange,
  currency,
  direction,
  errors,
}: {
  value: PayNowState;
  onChange: (next: PayNowState) => void;
  currency: string;
  /** `out`: you pay the supplier; `in`: the buyer pays you. */
  direction: 'in' | 'out';
  errors: Record<string, string>;
}) {
  const set = (patch: Partial<PayNowState>) => onChange({ ...value, ...patch });
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Field label={direction === 'out' ? 'Paid to the supplier' : 'Paid by the buyer'}>
        <Select
          value={value.mode}
          onChange={(e) => set({ mode: e.target.value as PayNowState['mode'] })}
        >
          <option value="none">Not yet (on credit)</option>
          <option value="full">In full, now</option>
          <option value="part">Part, now</option>
        </Select>
      </Field>
      {value.mode === 'none' ? null : (
        <>
          <Field label="How" error={errors['payment.method']}>
            <Select
              value={value.method}
              onChange={(e) => set({ method: e.target.value as PaymentMethod })}
            >
              {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={REFERENCE_LABEL[value.method]} error={errors['payment.reference']}>
            <Input
              value={value.reference}
              onChange={(e) => set({ reference: e.target.value.toUpperCase() })}
              maxLength={60}
              autoCapitalize="characters"
            />
          </Field>
          {value.mode === 'part' ? (
            <Field label={`Amount paid (${currency})`} error={errors['payment.amount']}>
              <Input
                inputMode="decimal"
                value={value.amount}
                onChange={(e) => set({ amount: e.target.value })}
                className="tabular"
              />
            </Field>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Whether the pay-now choice is complete enough to submit. */
export function payNowIncomplete(state: PayNowState): boolean {
  if (state.mode === 'none') return false;
  if (state.method === 'mobile_money' && !state.reference.trim()) return true;
  return state.mode === 'part' && !state.amount.trim();
}
