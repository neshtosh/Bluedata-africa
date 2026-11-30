'use client';

import {
  endpoints,
  LOSS_REASONS,
  STORAGE_KINDS,
  type Batch,
  type LossReason,
  type StockMovement,
  type StorageKind,
  type StorageLocation,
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
  IconInventory,
  IconPlus,
  Input,
  KpiTile,
  Select,
  Spinner,
} from '@blue/ui';
import { describeError, useApi, useI18n } from '@blue/web-shell';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Fragment, useState, type FormEvent } from 'react';
import { grouped } from '../../../lib/numbers';
import { useMembership } from '../organisation-context';

type Tab = 'in-stock' | 'all';
type Action = { batch: Batch; mode: 'loss' | 'count' | 'move' };

const KIND_LABELS: Record<StorageKind, string> = {
  cold_room: 'Cold room',
  freezer: 'Freezer',
  ambient: 'Store (no cooling)',
  ice_box: 'Ice box',
  vehicle: 'Vehicle',
};
const REASON_LABELS: Record<LossReason, string> = {
  spoilage: 'Spoiled',
  rejection: 'Rejected by a buyer or inspector',
  damage: 'Damaged',
  theft: 'Stolen',
  shrinkage_drying: 'Weight lost in drying or smoking',
  weighing_variance: 'Weighing difference',
  other: 'Other',
};
const MOVEMENT_LABELS: Record<StockMovement['type'], string> = {
  receipt: 'Received',
  sale_issue: 'Sold',
  transfer_out: 'Moved out',
  transfer_in: 'Moved in',
  processing_in: 'From processing',
  processing_out: 'To processing',
  adjustment_gain: 'Count: more than recorded',
  adjustment_loss: 'Count: less than recorded',
  loss: 'Loss',
};

/** Refreshes everything that shows stock after a change. */
function useRefreshStock() {
  const { organisation } = useMembership();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['orgs', organisation.id, 'inventory'] });
}

export default function InventoryPage() {
  const { organisation, permissions } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const orgId = organisation.id;
  const canManage = permissions.includes('samakios.inventory.manage');
  const [tab, setTab] = useState<Tab>('in-stock');
  const [catalogueItemId, setCatalogueItemId] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);

  const summary = useQuery({
    queryKey: ['orgs', orgId, 'inventory', 'summary'],
    queryFn: () => api.call(endpoints.inventory.summary, { params: { orgId } }),
  });
  const locations = useQuery({
    queryKey: ['orgs', orgId, 'inventory', 'locations'],
    queryFn: () => api.call(endpoints.inventory.locations, { params: { orgId } }),
  });
  const items = useQuery({
    queryKey: ['orgs', orgId, 'catalogue'],
    queryFn: () => api.call(endpoints.catalogue.list, { params: { orgId }, query: {} }),
  });
  const suppliers = useQuery({
    queryKey: ['orgs', orgId, 'partners', { role: 'supplier', includeArchived: true }],
    queryFn: () =>
      api.call(endpoints.partners.list, {
        params: { orgId },
        query: { role: 'supplier', includeArchived: 'true' },
      }),
  });
  const batches = useQuery({
    queryKey: ['orgs', orgId, 'inventory', 'batches', { tab, catalogueItemId }],
    queryFn: () =>
      api.call(endpoints.inventory.batches, {
        params: { orgId },
        query: {
          inStock: tab === 'in-stock' ? 'true' : 'false',
          ...(catalogueItemId ? { catalogueItemId } : {}),
        },
      }),
    placeholderData: keepPreviousData,
  });

  const queries = [summary, locations, items, suppliers, batches];
  if (queries.some((q) => q.isPending)) {
    return (
      <div className="flex justify-center py-16">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  const failed = queries.find((q) => q.isError);
  if (
    failed ||
    !summary.data ||
    !locations.data ||
    !items.data ||
    !suppliers.data ||
    !batches.data
  ) {
    return <Alert tone="danger">{describeError(failed?.error, t)}</Alert>;
  }

  const itemName = (id: string) => items.data.find((i) => i.id === id)?.name ?? '—';
  const supplierName = (id: string | null) => suppliers.data.find((p) => p.id === id)?.name ?? '—';
  const locationName = (id: string) => locations.data.find((l) => l.id === id)?.name ?? '—';
  const activeLocations = locations.data.filter((l) => !l.archived);
  const shown = locationFilter
    ? batches.data.filter((b) => b.locations.some((l) => l.storageLocationId === locationFilter))
    : batches.data;
  const empty = summary.data.items.length === 0;
  const currency = summary.data.currency;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-mist-900">Inventory</h1>
        <p className="mt-1 max-w-2xl text-sm text-mist-500">
          Stock on hand by batch and by place: what came in, from whom, what it cost, and every
          loss, count and move since. Every change is kept in a ledger that can&apos;t be edited.
        </p>
      </div>

      <section aria-label="Stock figures" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiTile
          label="Stock on hand"
          value={empty ? null : grouped(summary.data.onHandKg)}
          unit="kg"
          footnote={
            empty
              ? 'Nothing in stock'
              : `${summary.data.items.length} ${summary.data.items.length === 1 ? 'item' : 'items'}`
          }
        />
        <KpiTile
          label="Stock at cost"
          value={empty ? null : grouped(summary.data.onHandCost)}
          unit={currency}
          footnote="What you paid for the stock left"
        />
        <KpiTile
          label="Purchases · 7 days"
          value={
            summary.data.purchasesLast7Days.count === 0
              ? null
              : grouped(summary.data.purchasesLast7Days.total)
          }
          unit={currency}
          footnote={`${summary.data.purchasesLast7Days.count} received`}
        />
        <KpiTile
          label="Batches in stock"
          value={empty ? null : String(summary.data.items.reduce((n, i) => n + i.batches, 0))}
          footnote="Each purchase line is a batch"
        />
      </section>

      {action ? (
        <StockActionForm
          key={`${action.batch.id}-${action.mode}`}
          action={action}
          title={`${itemName(action.batch.catalogueItemId)} · ${action.batch.number}`}
          locations={activeLocations}
          onDone={() => setAction(null)}
        />
      ) : null}

      <div>
        <FolderTabs
          label="Show"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'in-stock', label: 'In stock' },
            { value: 'all', label: 'All batches' },
          ]}
        />
        <Card className="rounded-tl-none">
          <CardBody className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-mist-100">
            <Field label="Item" layout="inline" className="w-full sm:w-[280px]">
              <Select value={catalogueItemId} onChange={(e) => setCatalogueItemId(e.target.value)}>
                <option value="">All items</option>
                {items.data.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Where" layout="inline" className="w-full sm:w-[240px]">
              <Select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
                <option value="">All locations</option>
                {activeLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
            {permissions.includes('samakios.purchases.manage') ? (
              <Link
                href={`/o/${orgId}/purchases`}
                className="ml-auto text-[13px] font-semibold text-accent hover:underline"
              >
                Record a purchase to add stock →
              </Link>
            ) : null}
          </CardBody>
          {shown.length === 0 ? (
            <EmptyState
              icon={<IconInventory />}
              title="No stock"
              description="Stock appears here when a purchase is received."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-mist-100 text-[12px] uppercase tracking-[0.04em] text-mist-500">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Batch</th>
                    <th className="px-5 py-2.5 font-medium">Item</th>
                    <th className="px-5 py-2.5 font-medium">Supplier</th>
                    <th className="px-5 py-2.5 font-medium">Where</th>
                    <th className="px-5 py-2.5 text-right font-medium">On hand</th>
                    <th className="px-5 py-2.5 text-right font-medium">Cost per kg</th>
                    <th className="px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-mist-100">
                  {shown.map((batch) => {
                    const inStock = batch.quantityKgOnHand !== '0';
                    return (
                      <Fragment key={batch.id}>
                        <tr className="align-top">
                          <td className="whitespace-nowrap px-5 py-3">
                            <p className="font-medium text-mist-900">{batch.number}</p>
                            <p className="mt-0.5 text-[12px] text-mist-500">
                              {batch.purchase ? batch.purchase.number : 'No purchase'} · caught{' '}
                              {batch.catchOrHarvestDate}
                            </p>
                          </td>
                          <td className="px-5 py-3">
                            <p className="text-mist-900">{itemName(batch.catalogueItemId)}</p>
                            <Badge className="mt-1">
                              {batch.origin === 'wild' ? 'Wild-caught' : 'Farmed'}
                            </Badge>
                          </td>
                          <td className="px-5 py-3 text-mist-700">
                            {supplierName(batch.supplierPartnerId)}
                          </td>
                          <td className="px-5 py-3 text-mist-700">
                            {batch.locations.length === 0 ? (
                              '—'
                            ) : (
                              <ul className="flex flex-col gap-0.5">
                                {batch.locations.map((l) => (
                                  <li key={l.storageLocationId} className="whitespace-nowrap">
                                    {locationName(l.storageLocationId)}{' '}
                                    <span className="tabular text-mist-500">
                                      {grouped(l.quantityKg)} kg
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td className="tabular whitespace-nowrap px-5 py-3 text-right">
                            <p className="font-medium text-mist-900">
                              {grouped(batch.quantityKgOnHand)} kg
                            </p>
                            <p className="text-[12px] text-mist-500">
                              of {grouped(batch.quantityKgReceived)} kg
                            </p>
                          </td>
                          <td className="tabular whitespace-nowrap px-5 py-3 text-right text-mist-700">
                            {batch.currency} {grouped(batch.costPerKg)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {canManage && inStock ? (
                                <>
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setAction({ batch, mode: 'loss' })}
                                  >
                                    Record loss
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setAction({ batch, mode: 'count' })}
                                  >
                                    Count
                                  </Button>
                                  {activeLocations.length > 1 ? (
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => setAction({ batch, mode: 'move' })}
                                    >
                                      Move
                                    </Button>
                                  ) : null}
                                </>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-expanded={historyOf === batch.id}
                                onClick={() =>
                                  setHistoryOf((current) =>
                                    current === batch.id ? null : batch.id,
                                  )
                                }
                              >
                                History
                              </Button>
                            </div>
                          </td>
                        </tr>
                        {historyOf === batch.id ? (
                          <tr>
                            <td colSpan={7} className="bg-mist-25 px-5 py-3">
                              <BatchHistory batchId={batch.id} locationName={locationName} />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <LocationsPanel locations={locations.data} canManage={canManage} />
    </div>
  );
}

/** A batch's stock ledger, oldest first. */
function BatchHistory({
  batchId,
  locationName,
}: {
  batchId: string;
  locationName: (id: string) => string;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const history = useQuery({
    queryKey: ['orgs', organisation.id, 'inventory', 'movements', batchId],
    queryFn: () =>
      api.call(endpoints.inventory.movements, { params: { orgId: organisation.id, batchId } }),
  });
  if (history.isPending) return <Spinner label={t('common.loading')} />;
  if (history.isError) return <Alert tone="danger">{describeError(history.error, t)}</Alert>;
  return (
    <ol className="flex flex-col gap-1.5 text-[12.5px]">
      {history.data.map((m) => (
        <li key={m.id} className="grid grid-cols-[150px_1fr_auto] items-baseline gap-3">
          <span className="tabular text-mist-500">
            {new Date(m.occurredAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </span>
          <span className="text-mist-800">
            <span className="font-medium">{MOVEMENT_LABELS[m.type]}</span>
            {m.lossReason ? ` · ${REASON_LABELS[m.lossReason]}` : ''} ·{' '}
            {locationName(m.storageLocationId)}
            {m.note ? <span className="text-mist-500"> · “{m.note}”</span> : null}
          </span>
          <span
            className={`tabular text-right font-semibold ${m.quantityKg.startsWith('-') ? 'text-danger-700' : 'text-success-700'}`}
          >
            {m.quantityKg.startsWith('-') ? '' : '+'}
            {grouped(m.quantityKg)} kg
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Record a loss, a count, or a move for one batch. */
function StockActionForm({
  action,
  title,
  locations,
  onDone,
}: {
  action: Action;
  title: string;
  locations: StorageLocation[];
  onDone: () => void;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const refresh = useRefreshStock();
  const { batch, mode } = action;
  const held = batch.locations;
  const nameOf = (id: string) => locations.find((l) => l.id === id)?.name ?? '—';

  const [locationId, setLocationId] = useState(held[0]?.storageLocationId ?? '');
  const [toChoice, setToLocationId] = useState('');
  // The destination shown is always a real choice: the picked one if it is still valid,
  // otherwise the first location other than "from" (so changing "from" never leaves a
  // hidden, stale destination behind).
  const destinations = locations.filter((l) => l.id !== locationId);
  const toLocationId = destinations.some((l) => l.id === toChoice)
    ? toChoice
    : (destinations[0]?.id ?? '');
  const [kg, setKg] = useState('');
  const [reason, setReason] = useState<LossReason>('spoilage');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const here = held.find((l) => l.storageLocationId === locationId)?.quantityKg ?? '0';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const amount = kg.trim().replace(/,/g, '');
    try {
      if (mode === 'move') {
        await api.call(endpoints.inventory.transfer, {
          params: { orgId: organisation.id },
          body: {
            batchId: batch.id,
            fromLocationId: locationId,
            toLocationId,
            quantityKg: amount,
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        });
      } else {
        await api.call(endpoints.inventory.adjust, {
          params: { orgId: organisation.id },
          body:
            mode === 'loss'
              ? {
                  type: 'loss',
                  batchId: batch.id,
                  storageLocationId: locationId,
                  quantityKg: amount,
                  reason,
                  ...(note.trim() ? { note: note.trim() } : {}),
                }
              : {
                  type: 'count',
                  batchId: batch.id,
                  storageLocationId: locationId,
                  countedKg: amount,
                  note: note.trim(),
                },
        });
      }
      await refresh();
      onDone();
    } catch (caught) {
      setError(describeError(caught, t));
    } finally {
      setBusy(false);
    }
  }

  const heading =
    mode === 'loss' ? 'Record a loss' : mode === 'count' ? 'Record a stock count' : 'Move stock';
  const help =
    mode === 'loss'
      ? 'Fish that spoiled, was rejected, damaged, stolen or lost weight. It comes off the stock and its value.'
      : mode === 'count'
        ? 'Weigh what is actually there. The difference from the record is saved as a gain or loss, with your note.'
        : 'Move part or all of this batch to another place. The total stays the same.';

  return (
    <Card>
      <CardHeader title={`${heading}: ${title}`} description={help} />
      <CardBody>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label={mode === 'move' ? 'From' : 'Where'}
              hint={`${grouped(here)} kg there now`}
            >
              <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                {held.map((l) => (
                  <option key={l.storageLocationId} value={l.storageLocationId}>
                    {nameOf(l.storageLocationId)}
                  </option>
                ))}
              </Select>
            </Field>
            {mode === 'move' ? (
              <Field label="To">
                <Select value={toLocationId} onChange={(e) => setToLocationId(e.target.value)}>
                  {destinations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label={mode === 'count' ? 'Counted (kg)' : 'Kilograms'}>
              <Input
                inputMode="decimal"
                value={kg}
                onChange={(e) => setKg(e.target.value)}
                className="tabular"
              />
            </Field>
            {mode === 'loss' ? (
              <Field label="Reason">
                <Select value={reason} onChange={(e) => setReason(e.target.value as LossReason)}>
                  {LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {REASON_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field
              label={mode === 'count' ? 'Why is it different?' : 'Note (optional)'}
              className={mode === 'move' ? '' : 'lg:col-span-2'}
            >
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex gap-2">
            <Button
              type="submit"
              loading={busy}
              disabled={!kg.trim() || (mode === 'count' && !note.trim()) || !locationId}
            >
              {mode === 'loss' ? 'Record loss' : mode === 'count' ? 'Save count' : 'Move'}
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

/** Where stock is kept: list, add, make default, archive when empty. */
function LocationsPanel({
  locations,
  canManage,
}: {
  locations: StorageLocation[];
  canManage: boolean;
}) {
  const { organisation } = useMembership();
  const api = useApi();
  const { t } = useI18n();
  const refresh = useRefreshStock();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<StorageKind>('cold_room');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
      return true;
    } catch (caught) {
      setError(describeError(caught, t));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const ok = await run(() =>
      api.call(endpoints.inventory.createLocation, {
        params: { orgId: organisation.id },
        body: { name: name.trim(), kind },
      }),
    );
    if (ok) {
      setName('');
      setAdding(false);
    }
  }

  const update = (location: StorageLocation, body: { isDefault?: true; archived?: boolean }) =>
    run(() =>
      api.call(endpoints.inventory.updateLocation, {
        params: { orgId: organisation.id, locationId: location.id },
        body: { version: location.version, ...body },
      }),
    );

  return (
    <Card>
      <CardHeader
        title="Storage locations"
        description="Cold rooms, freezers, stores, ice boxes and vehicles. Purchases go into the default one unless you choose another."
        actions={
          canManage && !adding ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              <IconPlus className="size-4" />
              Add location
            </Button>
          ) : null
        }
      />
      {adding ? (
        <CardBody className="border-b border-mist-100">
          <form
            onSubmit={(e) => void add(e)}
            noValidate
            className="grid gap-3 sm:grid-cols-[1fr_220px_auto_auto] sm:items-end"
          >
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            <Field label="Kind">
              <Select value={kind} onChange={(e) => setKind(e.target.value as StorageKind)}>
                {STORAGE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              Add
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </form>
        </CardBody>
      ) : null}
      {error ? (
        <CardBody>
          <Alert tone="danger">{error}</Alert>
        </CardBody>
      ) : null}
      {locations.length === 0 ? (
        <EmptyState
          icon={<IconInventory />}
          title="No locations yet"
          description='A "Main store" is created with your first purchase. Add cold rooms or freezers when you have them.'
        />
      ) : (
        <ul className="divide-y divide-mist-100">
          {locations.map((location) => (
            <li
              key={location.id}
              className={`flex flex-wrap items-center gap-3 px-6 py-3 text-[13px] ${location.archived ? 'text-mist-400' : ''}`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-mist-900">
                  {location.name}
                  {location.isDefault ? (
                    <Badge tone="accent" className="ml-2">
                      Default
                    </Badge>
                  ) : null}
                  {location.archived ? <Badge className="ml-2">Archived</Badge> : null}
                </p>
                <p className="text-[12px] text-mist-500">{KIND_LABELS[location.kind]}</p>
              </div>
              <span className="tabular w-28 text-right font-semibold text-mist-900">
                {grouped(location.quantityKg)} kg
              </span>
              {canManage && !location.archived ? (
                <div className="flex gap-1.5">
                  {!location.isDefault ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void update(location, { isDefault: true })}
                    >
                      Make default
                    </Button>
                  ) : null}
                  {!location.isDefault && location.quantityKg === '0' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => void update(location, { archived: true })}
                    >
                      Archive
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
