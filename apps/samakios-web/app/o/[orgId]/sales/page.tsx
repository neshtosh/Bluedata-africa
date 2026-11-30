'use client';

import {
  endpoints,
  type Batch,
  type CatalogueItem,
  type Sale,
  type SaleStatus,
  type StorageLocation,
  type TradingPartner,
  type Vocabulary,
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
  IconPlus,
  IconSales,
  Input,
  Select,
  Spinner,
} from '@blue/ui';
import { describeError, useApi, useI18n } from '@blue/web-shell';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import {
  fromScaled,
  grouped,
  minorUnits,
  previewLineTotal,
  sumKg,
  todayLocal,
} from '../../../lib/numbers';
import {
  MONEY_KEYS,
  NO_PAYMENT,
  payNowBody,
  PayNowFields,
  payNowIncomplete,
  PaymentStatus,
  type PayNowState,
} from '../../../lib/payments';
import { useMembership } from '../organisation-context';

type Tab = SaleStatus | 'all';

const STATUS_BADGE: Record<SaleStatus, { tone: 'success' | 'accent' | 'neutral'; label: string }> =
  {
    fulfilled: { tone: 'success', label: 'Sold' },
    quoted: { tone: 'accent', label: 'Quote' },
    confirmed: { tone: 'accent', label: 'Confirmed' },
    cancelled: { tone: 'neutral', label: 'Cancelled' },
  };

/** "18.2%" of revenue, or null when there is no revenue. */
function marginPercent(margin: string, total: string): string | null {
  const t = Number(total);
  return t > 0 ? `${((Number(margin) / t) * 100).toFixed(1)}%` : null;
}

export default function SalesPage() {
  const { organisation, permissions } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const orgId = organisation.id;
  const canManage = permissions.includes('samakios.sales.manage');

  const [tab, setTab] = useState<Tab>('fulfilled');
  const [partnerId, setPartnerId] = useState('');
  const [adding, setAdding] = useState(false);

  const vocabulary = useQuery({
    queryKey: ['ref', 'vocabulary'],
    queryFn: () => api.call(endpoints.ref.vocabulary),
    staleTime: 10 * 60_000,
  });
  const items = useQuery({
    queryKey: ['orgs', orgId, 'catalogue'],
    queryFn: () => api.call(endpoints.catalogue.list, { params: { orgId }, query: {} }),
  });
  const buyers = useQuery({
    queryKey: ['orgs', orgId, 'partners', { role: 'buyer', includeArchived: true }],
    queryFn: () =>
      api.call(endpoints.partners.list, {
        params: { orgId },
        query: { role: 'buyer', includeArchived: 'true' },
      }),
  });
  const stock = useQuery({
    queryKey: ['orgs', orgId, 'inventory', 'batches', { tab: 'in-stock', catalogueItemId: '' }],
    queryFn: () =>
      api.call(endpoints.inventory.batches, { params: { orgId }, query: { inStock: 'true' } }),
    enabled: canManage,
  });
  const locations = useQuery({
    queryKey: ['orgs', orgId, 'inventory', 'locations'],
    queryFn: () => api.call(endpoints.inventory.locations, { params: { orgId } }),
    enabled: canManage,
  });
  const list = useQuery({
    queryKey: ['orgs', orgId, 'sales', { tab, partnerId }],
    queryFn: () =>
      api.call(endpoints.sales.list, {
        params: { orgId },
        query: { ...(tab === 'all' ? {} : { status: tab }), ...(partnerId ? { partnerId } : {}) },
      }),
    placeholderData: keepPreviousData,
  });

  const queries = [vocabulary, items, buyers, list];
  if (queries.some((q) => q.isPending)) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  const failed = [...queries, stock, locations].find((q) => q.isError);
  if (failed || !vocabulary.data || !items.data || !buyers.data || !list.data) {
    return <Alert tone="danger">{describeError(failed?.error, t)}</Alert>;
  }

  const activeBuyers = buyers.data.filter((p) => !p.archived);
  const activeItems = items.data.filter((i) => !i.archived);
  const ready = activeBuyers.length > 0 && activeItems.length > 0;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-mist-900">Sales</h1>
        <p className="mt-1 max-w-2xl text-sm text-mist-500">
          What you sold, to whom, and what you made on it. A sale takes the oldest catch first (or
          the batch you choose) and issues an invoice; a quote waits until you deliver.
        </p>
      </div>

      {canManage && !ready ? (
        <Alert>
          Before recording sales, add your items to the{' '}
          <Link className="font-medium underline" href={`/o/${orgId}/catalogue`}>
            catalogue
          </Link>{' '}
          and at least one buyer under{' '}
          <Link className="font-medium underline" href={`/o/${orgId}/partners`}>
            Suppliers & buyers
          </Link>
          .
        </Alert>
      ) : null}

      {adding && ready ? (
        <SaleForm
          buyers={activeBuyers}
          items={activeItems}
          stock={stock.data ?? []}
          locations={(locations.data ?? []).filter((l) => !l.archived)}
          vocabulary={vocabulary.data}
          currency={organisation.defaultCurrency}
          onDone={(saved) => {
            setAdding(false);
            if (saved) setTab(saved.status);
          }}
        />
      ) : null}

      <div>
        <FolderTabs
          label="Show"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'fulfilled', label: 'Sold' },
            { value: 'quoted', label: 'Quotes' },
            { value: 'cancelled', label: 'Cancelled' },
            { value: 'all', label: 'All' },
          ]}
        />
        <Card className="rounded-tl-none">
          <CardBody className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-mist-100">
            <Field label="Buyer" layout="inline" className="w-full sm:w-[280px]">
              <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                <option value="">All buyers</option>
                {buyers.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            {canManage && ready && !adding ? (
              <Button className="ml-auto" onClick={() => setAdding(true)}>
                <IconPlus className="size-4" />
                Record sale
              </Button>
            ) : null}
          </CardBody>
          {list.data.length === 0 ? (
            <EmptyState
              icon={<IconSales />}
              title={tab === 'quoted' ? 'No quotes' : 'No sales yet'}
              description="Record what you sell; stock goes down and an invoice is issued."
            />
          ) : (
            <SalesTable
              sales={list.data}
              items={items.data}
              buyers={buyers.data}
              vocabulary={vocabulary.data}
              canManage={canManage}
            />
          )}
        </Card>
      </div>
    </div>
  );
}

function SalesTable({
  sales,
  items,
  buyers,
  vocabulary,
  canManage,
}: {
  sales: Sale[];
  items: CatalogueItem[];
  buyers: TradingPartner[];
  vocabulary: Vocabulary;
  canManage: boolean;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? '—';
  const unitName = (code: string) =>
    vocabulary.units.find((u) => u.code === code)?.name.toLowerCase() ?? code;

  async function act(sale: Sale, action: 'fulfil' | 'cancel') {
    setError(null);
    try {
      await api.call(endpoints.sales[action], {
        params: { orgId: organisation.id, saleId: sale.id },
        body: { version: sale.version },
      });
    } catch (caught) {
      setError(describeError(caught, t));
    }
    await Promise.all(
      ['inventory', ...MONEY_KEYS].map((key) =>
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
              <th className="px-5 py-2.5 font-medium">Sale</th>
              <th className="px-5 py-2.5 font-medium">Buyer</th>
              <th className="px-5 py-2.5 font-medium">What</th>
              <th className="px-5 py-2.5 text-right font-medium">Total</th>
              <th className="px-5 py-2.5 text-right font-medium">Margin</th>
              <th className="px-5 py-2.5 font-medium">Status</th>
              <th className="px-5 py-2.5 font-medium">Paid</th>
              <th className="px-5 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-mist-100">
            {sales.map((sale) => {
              const percent = sale.margin ? marginPercent(sale.margin, sale.total) : null;
              return (
                <tr key={sale.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-3">
                    <p className="font-medium text-mist-900">{sale.number}</p>
                    <p className="mt-0.5 text-[12px] text-mist-500">
                      {sale.saleDate}
                      {sale.invoice ? ` · ${sale.invoice.number}` : ''}
                    </p>
                  </td>
                  <td className="px-5 py-3 text-mist-700">
                    {buyers.find((p) => p.id === sale.partnerId)?.name ?? '—'}
                  </td>
                  <td className="px-5 py-3 text-mist-700">
                    <ul className="flex flex-col gap-0.5">
                      {sale.lines.map((line) => (
                        <li key={line.id}>
                          {itemName(line.catalogueItemId)} ·{' '}
                          <span className="tabular">
                            {grouped(line.quantity)} {unitName(line.unitCode)}
                          </span>
                          {line.allocations.length ? (
                            <span className="text-[12px] text-mist-500">
                              {' '}
                              · {line.allocations.map((a) => a.batchNumber).join(', ')}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="tabular whitespace-nowrap px-5 py-3 text-right font-medium text-mist-900">
                    {sale.currency} {grouped(sale.total)}
                    <p className="text-[12px] font-normal text-mist-500">
                      {grouped(sale.totalKg)} kg
                    </p>
                  </td>
                  <td className="tabular whitespace-nowrap px-5 py-3 text-right">
                    {sale.margin === null ? (
                      <span className="text-mist-400">—</span>
                    ) : (
                      <>
                        <span
                          className={
                            sale.margin.startsWith('-') ? 'text-danger-700' : 'text-success-700'
                          }
                        >
                          {grouped(sale.margin)}
                        </span>
                        {percent ? <p className="text-[12px] text-mist-500">{percent}</p> : null}
                      </>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <Badge tone={STATUS_BADGE[sale.status].tone}>
                      {STATUS_BADGE[sale.status].label}
                    </Badge>
                  </td>
                  <td className="px-5 py-3">
                    <PaymentStatus payment={sale.payment} currency={sale.currency} />
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      {sale.invoice ? (
                        <Button variant="secondary" size="sm" asChild>
                          <Link href={`/o/${organisation.id}/sales/${sale.id}/invoice`}>
                            Invoice
                          </Link>
                        </Button>
                      ) : null}
                      {canManage && sale.status === 'quoted' ? (
                        <>
                          <Button size="sm" onClick={() => void act(sale, 'fulfil')}>
                            Deliver
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void act(sale, 'cancel')}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : null}
                    </div>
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

interface DraftLine {
  key: number;
  catalogueItemId: string;
  quantity: string;
  unitCode: string;
  unitPrice: string;
  batchId: string;
}

function SaleForm({
  buyers,
  items,
  stock,
  locations,
  vocabulary,
  currency,
  onDone,
}: {
  buyers: TradingPartner[];
  items: CatalogueItem[];
  stock: Batch[];
  locations: StorageLocation[];
  vocabulary: Vocabulary;
  currency: string;
  onDone: (saved: Sale | null) => void;
}) {
  const { organisation, permissions } = useMembership();
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const canPay = permissions.includes('samakios.payments.manage');
  const [payNow, setPayNow] = useState<PayNowState>(NO_PAYMENT);

  // Items in stock first, so the form opens on something that can be sold.
  const inStockItemIds = new Set(stock.map((b) => b.catalogueItemId));
  const firstItem = items.find((i) => inStockItemIds.has(i.id)) ?? items[0];
  const lineFor = (key: number, item: CatalogueItem | undefined): DraftLine => ({
    key,
    catalogueItemId: item?.id ?? '',
    quantity: '',
    unitCode: item?.defaultUnitCode ?? 'kg',
    unitPrice: '',
    batchId: '',
  });
  const [partnerId, setPartnerId] = useState(buyers[0]?.id ?? '');
  const [saleDate, setSaleDate] = useState(todayLocal());
  const [dueDate, setDueDate] = useState('');
  const [fulfilNow, setFulfilNow] = useState(true);
  const [fromLocation, setFromLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([lineFor(0, firstItem)]);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const scale = minorUnits(currency);
  const total = useMemo(
    () =>
      fromScaled(
        lines.reduce(
          (sum, l) => sum + (previewLineTotal(l.quantity, l.unitPrice, currency) ?? 0n),
          0n,
        ),
        scale,
      ),
    [lines, currency, scale],
  );

  const update = (key: number, patch: Partial<DraftLine>) =>
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const unitsFor = (itemId: string) => {
    const item = items.find((i) => i.id === itemId);
    return vocabulary.units.filter(
      (u) => u.dimension === 'mass' || item?.units.some((w) => w.unitCode === u.code),
    );
  };
  /** Kilograms of an item available (in the chosen location, if any). */
  const availableKg = (itemId: string, batchId = '') =>
    sumKg(
      stock
        .filter((b) => b.catalogueItemId === itemId && (!batchId || b.id === batchId))
        .flatMap((b) =>
          b.locations
            .filter((l) => !fromLocation || l.storageLocationId === fromLocation)
            .map((l) => l.quantityKg),
        ),
    );
  const unitWord = (code: string) =>
    vocabulary.units.find((u) => u.code === code)?.name.toLowerCase() ?? code;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const saved = await api.call(endpoints.sales.create, {
        params: { orgId: organisation.id },
        body: {
          partnerId,
          saleDate,
          fulfilNow,
          ...(dueDate ? { dueDate } : {}),
          ...(fulfilNow && fromLocation ? { storageLocationId: fromLocation } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(fulfilNow && payNowBody(payNow) ? { payment: payNowBody(payNow) } : {}),
          lines: lines.map((line) => ({
            catalogueItemId: line.catalogueItemId,
            quantity: line.quantity.trim().replace(/,/g, ''),
            unitCode: line.unitCode,
            unitPrice: line.unitPrice.trim().replace(/,/g, ''),
            ...(line.batchId ? { batchId: line.batchId } : {}),
          })),
        },
      });
      await Promise.all(
        ['inventory', ...MONEY_KEYS].map((key) =>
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

  const incomplete =
    lines.some((l) => !l.catalogueItemId || !l.quantity.trim() || !l.unitPrice.trim()) ||
    (fulfilNow && payNowIncomplete(payNow));

  return (
    <Card>
      <CardHeader
        title="Record a sale"
        description="Stock is taken oldest catch first unless you pick a batch. Totals are exact."
      />
      <CardBody>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Buyer" error={fieldErrors.partnerId}>
              <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                {buyers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Sale date" error={fieldErrors.saleDate}>
              <Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
            </Field>
            <Field label="Payment due (optional)" error={fieldErrors.dueDate}>
              <Input
                type="date"
                value={dueDate}
                min={saleDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </Field>
            {locations.length > 1 ? (
              <Field label="Take stock from">
                <Select value={fromLocation} onChange={(e) => setFromLocation(e.target.value)}>
                  <option value="">Anywhere (oldest first)</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-[13px] font-semibold text-mist-800">What you sold</legend>
            {lines.map((line, index) => {
              const path = `lines.${index}`;
              const lineTotal = previewLineTotal(line.quantity, line.unitPrice, currency);
              const itemBatches = stock.filter((b) => b.catalogueItemId === line.catalogueItemId);
              return (
                <div
                  key={line.key}
                  className="grid gap-3 rounded-xl bg-mist-50 p-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1.2fr_1.6fr_auto] lg:items-end"
                >
                  <Field
                    label="Item"
                    hint={`${grouped(availableKg(line.catalogueItemId, line.batchId))} kg available`}
                    error={fieldErrors[`${path}.catalogueItemId`]}
                  >
                    <Select
                      value={line.catalogueItemId}
                      onChange={(e) => {
                        const item = items.find((i) => i.id === e.target.value);
                        update(line.key, {
                          catalogueItemId: e.target.value,
                          unitCode: item?.defaultUnitCode ?? 'kg',
                          batchId: '',
                        });
                      }}
                    >
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Quantity" error={fieldErrors[`${path}.quantity`]}>
                    <Input
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) => update(line.key, { quantity: e.target.value })}
                      className="tabular"
                    />
                  </Field>
                  <Field label="Unit" error={fieldErrors[`${path}.unitCode`]}>
                    <Select
                      value={line.unitCode}
                      onChange={(e) => update(line.key, { unitCode: e.target.value })}
                    >
                      {unitsFor(line.catalogueItemId).map((u) => (
                        <option key={u.code} value={u.code}>
                          {u.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label={`Price per ${unitWord(line.unitCode)} (${currency})`}
                    error={fieldErrors[`${path}.unitPrice`]}
                  >
                    <Input
                      inputMode="decimal"
                      value={line.unitPrice}
                      onChange={(e) => update(line.key, { unitPrice: e.target.value })}
                      className="tabular"
                    />
                  </Field>
                  <Field label="From batch" error={fieldErrors[`${path}.batchId`]}>
                    <Select
                      value={line.batchId}
                      onChange={(e) => update(line.key, { batchId: e.target.value })}
                    >
                      <option value="">Oldest catch first</option>
                      {itemBatches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.number} · {grouped(b.quantityKgOnHand)} kg
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-center justify-between gap-3 lg:h-10 lg:justify-end">
                    <span className="tabular text-[13px] font-semibold text-mist-900">
                      {lineTotal === null
                        ? '—'
                        : `${currency} ${grouped(fromScaled(lineTotal, scale))}`}
                    </span>
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setLines((current) => current.filter((l) => l.key !== line.key))
                        }
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setLines((current) => [
                    ...current,
                    lineFor(Math.max(...current.map((l) => l.key)) + 1, firstItem),
                  ])
                }
              >
                <IconPlus className="size-4" />
                Add line
              </Button>
            </div>
          </fieldset>

          <Field label="Notes (optional)" className="sm:max-w-[560px]">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>

          <label className="flex items-start gap-2.5 text-[13px] text-mist-800">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={fulfilNow}
              onChange={(e) => setFulfilNow(e.target.checked)}
            />
            <span>
              <span className="font-medium">Delivered now</span>
              <span className="block text-mist-500">
                Untick to save a quote; stock is only taken, and the invoice issued, when you
                deliver it.
              </span>
            </span>
          </label>
          {fulfilNow && canPay ? (
            <PayNowFields
              value={payNow}
              onChange={setPayNow}
              currency={currency}
              direction="in"
              errors={fieldErrors}
            />
          ) : null}

          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={busy} disabled={!partnerId || incomplete}>
              {fulfilNow ? 'Record sale' : 'Save quote'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onDone(null)}>
              Cancel
            </Button>
            <span className="tabular ml-auto text-[15px] font-bold text-mist-900">
              Total {currency} {grouped(total)}
            </span>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
