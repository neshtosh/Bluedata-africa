'use client';

import { endpoints, type PartnerAccount } from '@blue/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  IconFinance,
  KpiTile,
  Spinner,
} from '@blue/ui';
import { describeError, useApi, useI18n } from '@blue/web-shell';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { grouped } from '../../../../lib/numbers';
import { MONEY_KEYS } from '../../../../lib/payments';
import { useMembership } from '../../organisation-context';

const KIND_LABEL: Record<PartnerAccount['statement'][number]['kind'], string> = {
  invoice: 'Invoice',
  purchase: 'Purchase',
  payment_in: 'Money received',
  payment_out: 'Money paid',
};

const isZero = (value: string) => /^-?0(\.0+)?$/.test(value);

/** One partner's account: what is open either way, unused credit, and the full statement. */
export default function PartnerAccountPage() {
  const { partnerId } = useParams<{ partnerId: string }>();
  const { organisation, permissions } = useMembership();
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const orgId = organisation.id;
  const currency = organisation.defaultCurrency;
  const canManage = permissions.includes('samakios.payments.manage');
  const [error, setError] = useState<string | null>(null);

  const partners = useQuery({
    queryKey: ['orgs', orgId, 'partners', { includeArchived: true }],
    queryFn: () =>
      api.call(endpoints.partners.list, { params: { orgId }, query: { includeArchived: 'true' } }),
  });
  const partner = {
    isPending: partners.isPending,
    error: partners.error,
    data: partners.data?.find((p) => p.id === partnerId),
  };
  const account = useQuery({
    queryKey: ['orgs', orgId, 'balances', 'account', partnerId],
    queryFn: () => api.call(endpoints.payments.account, { params: { orgId, partnerId } }),
  });

  if (partner.isPending || account.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  if (!partner.data || !account.data) {
    return <Alert tone="danger">{describeError(partner.error ?? account.error, t)}</Alert>;
  }
  const { balance } = account.data;
  const net = balance.net.startsWith('-') ? balance.net.slice(1) : balance.net;

  async function applyCredit(paymentId: string) {
    setError(null);
    try {
      await api.call(endpoints.payments.allocate, {
        params: { orgId, paymentId },
        body: {},
      });
    } catch (caught) {
      setError(describeError(caught, t));
    }
    await Promise.all(
      MONEY_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: ['orgs', orgId, key] })),
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div>
        <Link
          href={`/o/${orgId}/payments`}
          className="text-[13px] font-semibold text-accent hover:underline"
        >
          ← Payments
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-mist-900">
          {partner.data.name}
        </h1>
        <p className="mt-1 text-sm text-mist-500">
          {isZero(balance.net)
            ? 'Nothing owed either way.'
            : balance.net.startsWith('-')
              ? `You owe ${partner.data.name} ${currency} ${grouped(net)} overall.`
              : `${partner.data.name} owes you ${currency} ${grouped(net)} overall.`}
        </p>
      </div>

      <section aria-label="Balance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile
          label="Owes you"
          value={grouped(balance.receivable)}
          unit={currency}
          footnote={`Overdue ${currency} ${grouped(balance.overdue)}`}
        />
        <KpiTile label="You owe" value={grouped(balance.payable)} unit={currency} />
        <KpiTile
          label="Advances out"
          value={grouped(balance.advances)}
          unit={currency}
          footnote="Paid ahead of fish"
        />
        <KpiTile
          label="Their credit"
          value={grouped(balance.credit)}
          unit={currency}
          footnote="Paid to you, not yet used"
        />
      </section>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {account.data.unallocatedPayments.length > 0 ? (
        <Card>
          <CardHeader
            title="Unused advances and credit"
            description="Use them against the oldest unpaid invoices or purchases."
          />
          <ul className="divide-y divide-mist-100">
            {account.data.unallocatedPayments.map((p) => (
              <li key={p.paymentId} className="flex items-center gap-4 px-6 py-3 text-[13px]">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-mist-900">{p.number}</p>
                  <p className="text-[12px] text-mist-500">
                    {p.paymentDate} · {p.direction === 'out' ? 'advance' : 'credit'} of {currency}{' '}
                    {grouped(p.amount)}
                  </p>
                </div>
                <span className="tabular font-semibold text-mist-900">
                  {currency} {grouped(p.unallocated)} unused
                </span>
                {canManage ? (
                  <Button size="sm" onClick={() => void applyCredit(p.paymentId)}>
                    Use {p.direction === 'out' ? 'advance' : 'credit'}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Unpaid invoices"
            description="What they still owe you, oldest first."
          />
          {account.data.openInvoices.length === 0 ? (
            <CardBody className="text-[13px] text-mist-500">None.</CardBody>
          ) : (
            <ul className="divide-y divide-mist-100">
              {account.data.openInvoices.map((i) => (
                <li key={i.invoiceId} className="flex items-center gap-4 px-6 py-3 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <Link
                      className="font-medium text-mist-900 hover:underline"
                      href={`/o/${orgId}/sales/${i.saleId}/invoice`}
                    >
                      {i.number}
                    </Link>
                    <p className="text-[12px] text-mist-500">
                      {i.issueDate}
                      {i.dueDate ? ` · due ${i.dueDate}` : ''} · total {grouped(i.total)}
                    </p>
                  </div>
                  {i.overdue ? <Badge tone="danger">Overdue</Badge> : null}
                  <span className="tabular font-semibold text-mist-900">
                    {currency} {grouped(i.outstanding)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader
            title="Unpaid purchases"
            description="What you still owe them, oldest first."
          />
          {account.data.openPurchases.length === 0 ? (
            <CardBody className="text-[13px] text-mist-500">None.</CardBody>
          ) : (
            <ul className="divide-y divide-mist-100">
              {account.data.openPurchases.map((p) => (
                <li key={p.purchaseId} className="flex items-center gap-4 px-6 py-3 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-mist-900">{p.number}</p>
                    <p className="text-[12px] text-mist-500">
                      {p.purchaseDate} · total {grouped(p.total)}
                    </p>
                  </div>
                  <span className="tabular font-semibold text-mist-900">
                    {currency} {grouped(p.outstanding)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Statement"
          description="Everything with this partner in date order. The balance is what they owe you (negative: what you owe them)."
        />
        {account.data.statement.length === 0 ? (
          <EmptyState
            icon={<IconFinance />}
            title="No transactions yet"
            description="Invoices, purchases and payments with this partner appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-mist-100 text-[12px] uppercase tracking-[0.04em] text-mist-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-5 py-2.5 font-medium">What</th>
                  <th className="px-5 py-2.5 font-medium">Number</th>
                  <th className="px-5 py-2.5 text-right font-medium">Adds</th>
                  <th className="px-5 py-2.5 text-right font-medium">Takes off</th>
                  <th className="px-5 py-2.5 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-mist-100">
                {account.data.statement.map((e) => (
                  <tr key={`${e.kind}-${e.id}`}>
                    <td className="whitespace-nowrap px-5 py-2.5 text-mist-700">{e.date}</td>
                    <td className="px-5 py-2.5 text-mist-700">{KIND_LABEL[e.kind]}</td>
                    <td className="px-5 py-2.5 font-medium text-mist-900">{e.number}</td>
                    <td className="px-5 py-2.5 text-right text-mist-700">
                      {isZero(e.debit) ? '' : grouped(e.debit)}
                    </td>
                    <td className="px-5 py-2.5 text-right text-mist-700">
                      {isZero(e.credit) ? '' : grouped(e.credit)}
                    </td>
                    <td
                      className={`px-5 py-2.5 text-right font-semibold ${e.balance.startsWith('-') ? 'text-danger-700' : 'text-mist-900'}`}
                    >
                      {grouped(e.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
