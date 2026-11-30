'use client';

import { endpoints } from '@blue/contracts';
import { Alert, Button, Card, Spinner } from '@blue/ui';
import { describeError, useApi, useI18n } from '@blue/web-shell';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { grouped } from '../../../../../lib/numbers';
import { useMembership } from '../../../organisation-context';

/** A printable invoice for a fulfilled sale. The sidebar and top bar are hidden when printing. */
export default function InvoicePage() {
  const { saleId } = useParams<{ saleId: string }>();
  const { organisation } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const orgId = organisation.id;

  const sale = useQuery({
    queryKey: ['orgs', orgId, 'sales', 'one', saleId],
    queryFn: () => api.call(endpoints.sales.get, { params: { orgId, saleId } }),
  });
  const items = useQuery({
    queryKey: ['orgs', orgId, 'catalogue'],
    queryFn: () => api.call(endpoints.catalogue.list, { params: { orgId }, query: {} }),
  });
  const buyers = useQuery({
    // Any partner, archived or not: the buyer's roles may have changed since the sale.
    queryKey: ['orgs', orgId, 'partners', { includeArchived: true }],
    queryFn: () =>
      api.call(endpoints.partners.list, {
        params: { orgId },
        query: { includeArchived: 'true' },
      }),
  });
  const vocabulary = useQuery({
    queryKey: ['ref', 'vocabulary'],
    queryFn: () => api.call(endpoints.ref.vocabulary),
    staleTime: 10 * 60_000,
  });

  const queries = [sale, items, buyers, vocabulary];
  if (queries.some((q) => q.isPending)) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  const failed = queries.find((q) => q.isError);
  if (failed || !sale.data || !items.data || !buyers.data || !vocabulary.data) {
    return <Alert tone="danger">{describeError(failed?.error, t)}</Alert>;
  }
  const data = sale.data;
  if (!data.invoice) {
    return (
      <Alert>
        This sale has no invoice yet; it is issued when the sale is delivered.{' '}
        <Link className="font-medium underline" href={`/o/${orgId}/sales`}>
          Back to sales
        </Link>
      </Alert>
    );
  }
  const buyer = buyers.data.find((p) => p.id === data.partnerId);
  const itemName = (id: string) => items.data.find((i) => i.id === id)?.name ?? '—';
  const unitName = (code: string) =>
    vocabulary.data.units.find((u) => u.code === code)?.name.toLowerCase() ?? code;

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/o/${orgId}/sales`} className="text-[13px] font-semibold text-accent">
          ← Sales
        </Link>
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
      </div>

      <Card className="px-8 py-8 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-mist-500">
              Invoice
            </p>
            <h1 className="tabular mt-1 text-2xl font-bold text-mist-900">{data.invoice.number}</h1>
            <p className="mt-1 text-[13px] text-mist-500">Sale {data.number}</p>
          </div>
          <div className="text-right text-[13px]">
            <p className="text-[15px] font-semibold text-mist-900">
              {organisation.tradingName ?? organisation.legalName}
            </p>
            {organisation.tradingName ? (
              <p className="text-mist-500">{organisation.legalName}</p>
            ) : null}
            <p className="text-mist-500">{organisation.countryCode}</p>
          </div>
        </div>

        <div className="mt-8 grid gap-6 text-[13px] sm:grid-cols-3">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-mist-500">
              Bill to
            </p>
            <p className="mt-1 font-medium text-mist-900">{buyer?.name ?? '—'}</p>
            {buyer?.phone ? <p className="tabular text-mist-600">{buyer.phone}</p> : null}
          </div>
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-mist-500">
              Issued
            </p>
            <p className="tabular mt-1 text-mist-900">{data.invoice.issueDate}</p>
          </div>
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-mist-500">
              Payment due
            </p>
            <p className="tabular mt-1 text-mist-900">{data.invoice.dueDate ?? 'On receipt'}</p>
          </div>
        </div>

        <table className="mt-8 w-full text-left text-[13px]">
          <thead className="border-b border-mist-200 text-[12px] uppercase tracking-[0.04em] text-mist-500">
            <tr>
              <th className="py-2 font-medium">Item</th>
              <th className="py-2 text-right font-medium">Quantity</th>
              <th className="py-2 text-right font-medium">Unit price</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-mist-100">
            {data.lines.map((line) => (
              <tr key={line.id}>
                <td className="py-2.5 text-mist-900">
                  {itemName(line.catalogueItemId)}
                  <span className="block text-[12px] text-mist-500">
                    Batch {line.allocations.map((a) => a.batchNumber).join(', ')}
                  </span>
                </td>
                <td className="tabular py-2.5 text-right text-mist-700">
                  {grouped(line.quantity)} {unitName(line.unitCode)}
                  {line.unitCode === 'kg' ? null : (
                    <span className="block text-[12px] text-mist-500">
                      {grouped(line.quantityKg)} kg
                    </span>
                  )}
                </td>
                <td className="tabular py-2.5 text-right text-mist-700">
                  {grouped(line.unitPrice)}
                </td>
                <td className="tabular py-2.5 text-right font-medium text-mist-900">
                  {grouped(line.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-mist-200">
              <td colSpan={3} className="pt-3 text-right text-[13px] font-semibold text-mist-800">
                Total ({data.currency})
              </td>
              <td className="tabular pt-3 text-right text-lg font-bold text-mist-900">
                {grouped(data.total)}
              </td>
            </tr>
          </tfoot>
        </table>

        {data.notes ? <p className="mt-6 text-[13px] text-mist-600">{data.notes}</p> : null}
        <p className="mt-8 border-t border-mist-100 pt-4 text-[11.5px] leading-5 text-mist-500">
          Commercial invoice issued with SamakiOS. It is not registered with a tax authority (KRA
          eTIMS, URA EFRIS or TRA EFD).
        </p>
      </Card>
    </div>
  );
}
