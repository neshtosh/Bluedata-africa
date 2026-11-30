'use client';

import {
  endpoints,
  type Balances,
  type Payment,
  type PaymentDirection,
  type PaymentMethod,
  type TradingPartner,
} from '@blue/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  FolderTabs,
  IconFinance,
  IconPlus,
  Input,
  KpiTile,
  Select,
  Spinner,
} from '@blue/ui';
import { describeError, useApi, useI18n } from '@blue/web-shell';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { fromScaled, grouped, minorUnits, todayLocal, toScaled } from '../../../lib/numbers';
import { METHOD_LABEL, MONEY_KEYS, REFERENCE_LABEL } from '../../../lib/payments';
import { useMembership } from '../organisation-context';

type Tab = 'balances' | PaymentDirection;

export default function PaymentsPage() {
  const { organisation, permissions } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const orgId = organisation.id;
  const currency = organisation.defaultCurrency;
  const canManage = permissions.includes('samakios.payments.manage');

  const [tab, setTab] = useState<Tab>('balances');
  const [recording, setRecording] = useState<PaymentDirection | null>(null);

  const partners = useQuery({
    queryKey: ['orgs', orgId, 'partners', { includeArchived: true }],
    queryFn: () =>
      api.call(endpoints.partners.list, { params: { orgId }, query: { includeArchived: 'true' } }),
  });
  const balances = useQuery({
    queryKey: ['orgs', orgId, 'balances'],
    queryFn: () => api.call(endpoints.payments.balances, { params: { orgId } }),
  });
  const list = useQuery({
    queryKey: ['orgs', orgId, 'payments', { tab }],
    queryFn: () =>
      api.call(endpoints.payments.list, {
        params: { orgId },
        query: tab === 'balances' ? {} : { direction: tab },
      }),
    enabled: tab !== 'balances',
    placeholderData: keepPreviousData,
  });

  if (partners.isPending || balances.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  const failed = [partners, balances, list].find((q) => q.isError);
  if (failed || !partners.data || !balances.data) {
    return <Alert tone="danger">{describeError(failed?.error, t)}</Alert>;
  }
  const partnerName = (id: string) => partners.data.find((p) => p.id === id)?.name ?? '—';

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-mist-900">Payments</h1>
          <p className="mt-1 max-w-2xl text-sm text-mist-500">
            Money in from buyers and out to suppliers, by cash, mobile money or bank. A payment
            settles the oldest unpaid invoices or purchases first; anything left is an advance or
            credit, used later.
          </p>
        </div>
        {canManage && !recording ? (
          <div className="flex gap-2">
            <Button onClick={() => setRecording('in')}>
              <IconPlus className="size-4" />
              Money received
            </Button>
            <Button variant="secondary" onClick={() => setRecording('out')}>
              <IconPlus className="size-4" />
              Money paid out
            </Button>
          </div>
        ) : null}
      </div>

      {recording ? (
        <PaymentForm
          key={recording}
          initialDirection={recording}
          partners={partners.data.filter((p) => !p.archived)}
          currency={currency}
          onDone={(saved) => {
            setRecording(null);
            if (saved) setTab(saved.direction);
          }}
        />
      ) : null}

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile
          label="Owed to you"
          value={grouped(balances.data.receivable)}
          unit={currency}
          footnote={`Overdue ${currency} ${grouped(balances.data.overdue)}`}
        />
        <KpiTile
          label="You owe suppliers"
          value={grouped(balances.data.payable)}
          unit={currency}
          footnote="Received purchases not yet paid"
        />
        <KpiTile
          label="Advances out"
          value={grouped(balances.data.advances)}
          unit={currency}
          footnote="Paid ahead, not yet used against fish"
        />
        <KpiTile
          label="Buyers' credit"
          value={grouped(balances.data.credit)}
          unit={currency}
          footnote="Paid to you, not yet used on invoices"
        />
      </section>

      <div>
        <FolderTabs
          label="Show"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'balances', label: 'Who owes whom' },
            { value: 'in', label: 'Money in' },
            { value: 'out', label: 'Money out' },
          ]}
        />
        <Card className="rounded-tl-none">
          {tab === 'balances' ? (
            <BalancesTable balances={balances.data} partnerName={partnerName} />
          ) : !list.data ? (
            <div className="flex justify-center py-10">
              <Spinner label={t('common.loading')} />
            </div>
          ) : list.data.length === 0 ? (
            <EmptyState
              icon={<IconFinance />}
              title={tab === 'in' ? 'No money received yet' : 'No money paid out yet'}
              description="Payments appear here as you record them, or when you pay with a purchase or sale."
            />
          ) : (
            <PaymentsTable payments={list.data} partnerName={partnerName} canManage={canManage} />
          )}
        </Card>
      </div>
    </div>
  );
}

function BalancesTable({
  balances,
  partnerName,
}: {
  balances: Balances;
  partnerName: (id: string) => string;
}) {
  const { organisation } = useMembership();
  if (balances.partners.length === 0) {
    return (
      <EmptyState
        icon={<IconFinance />}
        title="Nothing owed either way"
        description="Unpaid invoices and purchases, advances and credit show here."
      />
    );
  }
  const amount = (value: string) =>
    value === '0' || /^0\.0+$/.test(value) ? (
      <span className="text-mist-400">—</span>
    ) : (
      grouped(value)
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="border-b border-mist-100 text-[12px] uppercase tracking-[0.04em] text-mist-500">
          <tr>
            <th className="px-5 py-2.5 font-medium">Partner</th>
            <th className="px-5 py-2.5 text-right font-medium">Owes you</th>
            <th className="px-5 py-2.5 text-right font-medium">Overdue</th>
            <th className="px-5 py-2.5 text-right font-medium">You owe</th>
            <th className="px-5 py-2.5 text-right font-medium">Advances</th>
            <th className="px-5 py-2.5 text-right font-medium">Their credit</th>
            <th className="px-5 py-2.5 text-right font-medium">Net</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody className="tabular divide-y divide-mist-100">
          {balances.partners.map((p) => {
            const negative = p.net.startsWith('-');
            return (
              <tr key={p.partnerId}>
                <td className="px-5 py-3 font-medium text-mist-900">{partnerName(p.partnerId)}</td>
                <td className="px-5 py-3 text-right text-mist-700">{amount(p.receivable)}</td>
                <td className="px-5 py-3 text-right text-danger-700">{amount(p.overdue)}</td>
                <td className="px-5 py-3 text-right text-mist-700">{amount(p.payable)}</td>
                <td className="px-5 py-3 text-right text-mist-700">{amount(p.advances)}</td>
                <td className="px-5 py-3 text-right text-mist-700">{amount(p.credit)}</td>
                <td className="whitespace-nowrap px-5 py-3 text-right font-semibold">
                  <span className={negative ? 'text-danger-700' : 'text-success-700'}>
                    {grouped(negative ? p.net.slice(1) : p.net)}
                  </span>
                  <p className="text-[11px] font-normal text-mist-500">
                    {negative ? 'you owe them' : 'they owe you'}
                  </p>
                </td>
                <td className="px-5 py-3 text-right">
                  <Button variant="secondary" size="sm" asChild>
                    <Link href={`/o/${organisation.id}/payments/${p.partnerId}`}>Account</Link>
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PaymentsTable({
  payments,
  partnerName,
  canManage,
}: {
  payments: Payment[];
  partnerName: (id: string) => string;
  canManage: boolean;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [reversing, setReversing] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  async function run(call: () => Promise<unknown>) {
    setError(null);
    try {
      await call();
      setReversing(null);
      setReason('');
    } catch (caught) {
      setError(describeError(caught, t));
    }
    await Promise.all(
      MONEY_KEYS.map((key) =>
        queryClient.invalidateQueries({ queryKey: ['orgs', organisation.id, key] }),
      ),
    );
  }

  return (
    <>
      {error ? (
        <CardBody>
          <Alert tone="danger">{error}</Alert>
        </CardBody>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-mist-100 text-[12px] uppercase tracking-[0.04em] text-mist-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Payment</th>
              <th className="px-5 py-2.5 font-medium">Partner</th>
              <th className="px-5 py-2.5 font-medium">How</th>
              <th className="px-5 py-2.5 text-right font-medium">Amount</th>
              <th className="px-5 py-2.5 font-medium">Settled</th>
              <th className="px-5 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-mist-100">
            {payments.map((payment) => {
              const hasCredit = !payment.reversed && !/^0(\.0+)?$/.test(payment.unallocated);
              return (
                <tr
                  key={payment.id}
                  className={payment.reversed ? 'align-top opacity-60' : 'align-top'}
                >
                  <td className="whitespace-nowrap px-5 py-3">
                    <p className="font-medium text-mist-900">{payment.number}</p>
                    <p className="mt-0.5 text-[12px] text-mist-500">{payment.paymentDate}</p>
                  </td>
                  <td className="px-5 py-3 text-mist-700">{partnerName(payment.partnerId)}</td>
                  <td className="px-5 py-3 text-mist-700">
                    {METHOD_LABEL[payment.method]}
                    {payment.reference ? (
                      <p className="text-[12px] text-mist-500">{payment.reference}</p>
                    ) : null}
                  </td>
                  <td className="tabular whitespace-nowrap px-5 py-3 text-right font-medium text-mist-900">
                    {payment.currency} {grouped(payment.amount)}
                  </td>
                  <td className="px-5 py-3 text-mist-700">
                    {payment.reversed ? (
                      <div>
                        <Badge tone="danger">Reversed</Badge>
                        <p className="mt-1 text-[12px] text-mist-500">{payment.reversed.reason}</p>
                      </div>
                    ) : (
                      <ul className="flex flex-col gap-0.5">
                        {payment.allocations.map((a) => (
                          <li key={a.id} className="tabular">
                            {a.saleId ? (
                              <Link
                                className="hover:underline"
                                href={`/o/${organisation.id}/sales/${a.saleId}/invoice`}
                              >
                                {a.documentNumber}
                              </Link>
                            ) : (
                              a.documentNumber
                            )}{' '}
                            · {grouped(a.amount)}
                          </li>
                        ))}
                        {hasCredit ? (
                          <li className="tabular text-[12px] text-accent-strong">
                            {payment.direction === 'out' ? 'Advance' : 'Credit'}{' '}
                            {grouped(payment.unallocated)} unused
                          </li>
                        ) : null}
                      </ul>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right">
                    {canManage && !payment.reversed ? (
                      reversing === payment.id ? (
                        <form
                          className="flex items-center justify-end gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void run(() =>
                              api.call(endpoints.payments.reverse, {
                                params: { orgId: organisation.id, paymentId: payment.id },
                                body: { version: payment.version, reason: reason.trim() },
                              }),
                            );
                          }}
                        >
                          <Input
                            aria-label="Why reverse it"
                            placeholder="Why? e.g. wrong buyer"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            className="h-8 w-48"
                            autoFocus
                          />
                          <Button size="sm" variant="danger" disabled={!reason.trim()}>
                            Reverse
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setReversing(null)}
                          >
                            Keep
                          </Button>
                        </form>
                      ) : (
                        <div className="flex justify-end gap-1.5">
                          {hasCredit ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                void run(() =>
                                  api.call(endpoints.payments.allocate, {
                                    params: { orgId: organisation.id, paymentId: payment.id },
                                    body: {},
                                  }),
                                )
                              }
                            >
                              Use {payment.direction === 'out' ? 'advance' : 'credit'}
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReversing(payment.id);
                              setReason('');
                            }}
                          >
                            Reverse
                          </Button>
                        </div>
                      )
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PaymentForm({
  initialDirection,
  partners,
  currency,
  onDone,
}: {
  initialDirection: PaymentDirection;
  partners: TradingPartner[];
  currency: string;
  onDone: (saved: Payment | null) => void;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const direction = initialDirection;
  // Buyers pay in, suppliers are paid; anyone may appear on either side if needed.
  const likely = partners.filter((p) =>
    direction === 'in' ? p.roles.includes('buyer') : p.roles.includes('supplier'),
  );
  const choices = likely.length > 0 ? likely : partners;
  const [partnerId, setPartnerId] = useState(choices[0]?.id ?? '');
  const [paymentDate, setPaymentDate] = useState(todayLocal());
  const [method, setMethod] = useState<PaymentMethod>(direction === 'in' ? 'mobile_money' : 'cash');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [apply, setApply] = useState<'oldest_first' | 'none'>('oldest_first');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const account = useQuery({
    queryKey: ['orgs', organisation.id, 'balances', 'account', partnerId],
    queryFn: () =>
      api.call(endpoints.payments.account, {
        params: { orgId: organisation.id, partnerId },
      }),
    enabled: Boolean(partnerId),
  });

  // Preview of what the payment would settle, oldest first (the server decides for real).
  const scale = minorUnits(currency);
  const open =
    direction === 'in'
      ? (account.data?.openInvoices ?? []).map((d) => ({ number: d.number, owed: d.outstanding }))
      : (account.data?.openPurchases ?? []).map((d) => ({ number: d.number, owed: d.outstanding }));
  const entered = toScaled(amount, scale);
  const preview: { number: string; amount: string }[] = [];
  let left = entered ?? 0n;
  if (apply === 'oldest_first') {
    for (const d of open) {
      if (left <= 0n) break;
      const owed = toScaled(d.owed, scale) ?? 0n;
      const take = left < owed ? left : owed;
      preview.push({ number: d.number, amount: fromScaled(take, scale) });
      left -= take;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const saved = await api.call(endpoints.payments.create, {
        params: { orgId: organisation.id },
        body: {
          partnerId,
          direction,
          paymentDate,
          method,
          ...(reference.trim() ? { reference: reference.trim() } : {}),
          amount: amount.trim().replace(/,/g, ''),
          apply,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
      });
      await Promise.all(
        MONEY_KEYS.map((key) =>
          queryClient.invalidateQueries({ queryKey: ['orgs', organisation.id, key] }),
        ),
      );
      onDone(saved);
    } catch (caught) {
      const issues =
        caught && typeof caught === 'object' && 'issues' in caught && Array.isArray(caught.issues)
          ? (caught.issues as { path: (string | number)[]; message: string }[])
          : null;
      if (issues) {
        setFieldErrors(Object.fromEntries(issues.map((i) => [i.path.join('.'), i.message])));
      }
      setError(describeError(caught, t));
    } finally {
      setBusy(false);
    }
  }

  const leftover = fromScaled(left, scale);
  const hasLeftover = left > 0n;

  return (
    <Card>
      <CardHeader
        title={direction === 'in' ? 'Money received from a buyer' : 'Money paid to a supplier'}
        description={
          direction === 'in'
            ? 'Settles their oldest unpaid invoices first. Anything extra is kept as their credit.'
            : 'Settles the oldest unpaid purchases first. Paying ahead of the fish is an advance.'
        }
      />
      <CardBody>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={direction === 'in' ? 'From' : 'To'} error={fieldErrors.partnerId}>
              <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`Amount (${currency})`} error={fieldErrors.amount}>
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="tabular"
              />
            </Field>
            <Field label="How" error={fieldErrors.method}>
              <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={REFERENCE_LABEL[method]} error={fieldErrors.reference}>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value.toUpperCase())}
                maxLength={60}
                autoCapitalize="characters"
              />
            </Field>
            <Field label="Date" error={fieldErrors.paymentDate}>
              <Input
                type="date"
                value={paymentDate}
                max={todayLocal()}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </Field>
            <Field label="Use it for" className="lg:col-span-2">
              <Select
                value={apply}
                onChange={(e) => setApply(e.target.value as 'oldest_first' | 'none')}
              >
                <option value="oldest_first">
                  {direction === 'in'
                    ? 'Oldest unpaid invoices first'
                    : 'Oldest unpaid purchases first'}
                </option>
                <option value="none">
                  {direction === 'in' ? 'Keep it all as their credit' : 'An advance (fish to come)'}
                </option>
              </Select>
            </Field>
            <Field label="Notes (optional)">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </Field>
          </div>

          {entered !== null && entered > 0n ? (
            <div className="rounded-xl bg-mist-50 p-4 text-[13px] text-mist-700">
              {preview.length > 0 ? (
                <p>
                  Settles{' '}
                  {preview.map((p, i) => (
                    <span key={p.number} className="tabular">
                      {i > 0 ? ', ' : ''}
                      <span className="font-medium text-mist-900">{p.number}</span> {currency}{' '}
                      {grouped(p.amount)}
                    </span>
                  ))}
                  .
                </p>
              ) : apply === 'oldest_first' ? (
                <p>
                  {direction === 'in'
                    ? 'This buyer has no unpaid invoices.'
                    : 'Nothing is owed to this supplier.'}
                </p>
              ) : null}
              {hasLeftover ? (
                <p className="mt-1">
                  {currency} <span className="tabular font-medium">{grouped(leftover)}</span> kept
                  as {direction === 'in' ? 'their credit' : 'an advance'}, to use against later{' '}
                  {direction === 'in' ? 'invoices' : 'purchases'}.
                </p>
              ) : null}
            </div>
          ) : null}

          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              loading={busy}
              disabled={
                !partnerId || !amount.trim() || (method === 'mobile_money' && !reference.trim())
              }
            >
              Record payment
            </Button>
            <Button type="button" variant="ghost" onClick={() => onDone(null)}>
              Cancel
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
