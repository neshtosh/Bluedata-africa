import {
  Badge,
  Button,
  IconFinance,
  IconInventory,
  IconLogistics,
  IconMap,
  IconPartners,
  IconPrices,
  IconProduction,
  IconPurchases,
  IconSales,
  IconSettings,
  IconSources,
  LandingPage,
  ProductWordmark,
  type BadgeTone,
  type ButtonSize,
  type ButtonVariant,
  type LandingContent,
} from '@blue/ui';
import type { ReactNode } from 'react';
import type { ProductCode } from './organisations.js';

/** Where each product's site is. `null` when the address isn't configured (no button then). */
export type ProductLinks = Record<ProductCode, string | null>;

const NAMES: Record<ProductCode, string> = {
  samakios: 'SamakiOS',
  bluedata: 'BlueData Africa',
};

/** The labels every BlueData figure carries (ARCHITECTURE.md §12.1, ADR-012). */
const PROVENANCE: { tone: BadgeTone; label: string; meaning: string }[] = [
  { tone: 'official', label: 'Official statistic', meaning: 'Published by a government body.' },
  { tone: 'verified', label: 'Verified', meaning: 'Checked by a data steward against its source.' },
  {
    tone: 'submitted',
    label: 'User-submitted',
    meaning: 'Reported from the field; not yet verified.',
  },
  { tone: 'estimate', label: 'Estimate', meaning: 'From incomplete data; the method is shown.' },
  { tone: 'forecast', label: 'Forecast', meaning: 'A model’s outlook with its uncertainty range.' },
];

/**
 * The one public landing page for both products, shown at `/` on either site to visitors who
 * aren't signed in. Buttons open each product's sign-in: on this site directly, on the other
 * through its configured address. Claims only what is built; the rest is marked "Coming", and
 * no example figures are shown.
 */
export function EcosystemLanding({
  current,
  links,
}: {
  /** The site this page is served from. */
  current: ProductCode;
  links: ProductLinks;
}) {
  const href = (product: ProductCode) =>
    product === current ? '/sign-in' : links[product] ? `${links[product]}/sign-in` : null;

  const open = (
    product: ProductCode,
    options: { size?: ButtonSize; variant?: ButtonVariant; label?: string } = {},
  ) => {
    const target = href(product);
    if (!target) return null;
    return (
      <Button size={options.size ?? 'md'} variant={options.variant ?? 'primary'} asChild>
        <a href={target}>{options.label ?? `Open ${NAMES[product]}`}</a>
      </Button>
    );
  };

  const content: LandingContent = {
    brand: (
      <ProductWordmark name="Blue Ecosystem" subtitle="SamakiOS · BlueData Africa" on="light" />
    ),
    nav: [
      { id: 'samakios', label: 'SamakiOS' },
      { id: 'bluedata', label: 'BlueData Africa' },
      { id: 'who', label: "Who it's for" },
      { id: 'benefits', label: 'Benefits' },
      { id: 'how', label: 'How to start' },
    ],
    headerActions: (
      <>
        {open('samakios', { size: 'sm', label: 'SamakiOS' })}
        {open('bluedata', { size: 'sm', variant: 'secondary', label: 'BlueData' })}
      </>
    ),
    hero: {
      eyebrow: 'Digital infrastructure for East African fisheries · now in pilot',
      title: 'Run your fish business. Understand the whole sector.',
      lead: 'Two connected products, one account. SamakiOS runs the day-to-day of fish businesses, from the landing site to the last shilling. BlueData Africa turns trusted data into intelligence for everyone who depends on the sector.',
      actions: (
        <>
          {open('samakios', { size: 'lg' })}
          {open('bluedata', { size: 'lg', variant: 'onColor' })}
        </>
      ),
      visual: (
        <div className="grid gap-4">
          <ProductCard
            tone="from-card-blue-from to-card-blue-to"
            name="SamakiOS"
            subtitle="Fisheries operations"
            description="Purchases, stock, sales, invoices, payments and who owes whom."
            action={open('samakios', { size: 'sm', variant: 'onColor' })}
          />
          <ProductCard
            tone="from-card-violet-from to-card-violet-to"
            name="BlueData Africa"
            subtitle="Fisheries intelligence"
            description="Prices, production and supply, with a label on every figure that says how far to trust it."
            action={open('bluedata', { size: 'sm', variant: 'onColor' })}
          />
        </div>
      ),
    },
    sections: [
      {
        id: 'samakios',
        eyebrow: 'SamakiOS · Fisheries operations',
        title: 'Run the trade from the landing site to payment',
        lead: 'For businesses that buy, hold and sell fish. Everything recorded on paper, in notebooks and in M-Pesa messages, kept together and adding up, in kilograms, basins and shillings.',
        kind: 'tiles',
        background: 'canvas',
        items: [
          {
            icon: <IconPartners />,
            title: 'Suppliers and buyers',
            description:
              'Fishers, BMUs, cooperatives, farms, hotels and processors, with their landing site and what they supply.',
            status: 'available',
          },
          {
            icon: <IconProduction />,
            title: 'Supply',
            description: 'What fishers have now or expect to land, so you can plan before you buy.',
            status: 'available',
          },
          {
            icon: <IconPurchases />,
            title: 'Purchases',
            description:
              'Spot purchases at the landing site or planned ones. Each line becomes a traceable batch in stock.',
            status: 'available',
          },
          {
            icon: <IconInventory />,
            title: 'Inventory',
            description:
              'Stock by batch and storage location; losses, counts and moves between cold room and freezer.',
            status: 'available',
          },
          {
            icon: <IconSales />,
            title: 'Sales and invoices',
            description:
              'Sell from stock, oldest catch first, see the margin on every sale and print the invoice.',
            status: 'available',
          },
          {
            icon: <IconFinance />,
            title: 'Payments and balances',
            description:
              'Cash, mobile money or bank; part-payments, advances to fishers, and a statement for every partner.',
            status: 'available',
          },
          {
            icon: <IconPrices />,
            title: 'Expenses and margins after costs',
            description: 'Transport, ice, levies and wages, and what you really made.',
            status: 'coming',
          },
          {
            icon: <IconPurchases />,
            title: 'Works offline',
            description:
              'Record purchases at the landing site without a connection; it syncs later.',
            status: 'coming',
          },
          {
            icon: <IconLogistics />,
            title: 'Deliveries',
            description: 'Plan and track deliveries to buyers, with what was loaded and received.',
            status: 'coming',
          },
        ],
        actions: open('samakios', { size: 'lg' }),
      },
      {
        id: 'bluedata',
        eyebrow: 'BlueData Africa · Fisheries intelligence',
        title: 'Fisheries data you can trust, and know why',
        lead: 'Market prices, production and supply across the Lake Victoria basin and beyond, built step by step. Every figure carries a label that says where it came from and how far to trust it.',
        kind: 'tiles',
        background: 'white',
        items: [
          {
            icon: <IconSources />,
            title: 'A label on every figure',
            description:
              'Official, verified, user-submitted, estimate or forecast, so nobody mistakes a guess for a fact.',
            status: 'available',
          },
          {
            icon: <IconSettings />,
            title: 'One account with SamakiOS',
            description:
              'The same phone number and password work in both products, with the same organisation and roles.',
            status: 'available',
          },
          {
            icon: <IconPrices />,
            title: 'Market prices',
            description:
              'Wholesale and landing prices by species and market, starting with field price collection.',
            status: 'coming',
          },
          {
            icon: <IconMap />,
            title: 'Fisheries map',
            description:
              'Landing sites, markets, farms and processors, starting around Lake Victoria.',
            status: 'coming',
          },
          {
            icon: <IconProduction />,
            title: 'Production and supply',
            description: 'Landings and harvests by place, species and season.',
            status: 'coming',
          },
          {
            icon: <IconPrices />,
            title: 'Forecasts',
            description: 'Supply and price outlooks, always shown with their uncertainty range.',
            status: 'coming',
          },
        ],
        extra: (
          <div className="rounded-2xl border border-mist-100 bg-mist-25 p-5">
            <p className="text-[13px] font-semibold text-mist-900">
              How to read BlueData: every number carries one of these labels
            </p>
            <ul className="mt-3 grid gap-x-8 gap-y-2 md:grid-cols-2">
              {PROVENANCE.map((item) => (
                <li
                  key={item.label}
                  className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3"
                >
                  <Badge tone={item.tone} className="self-start sm:w-[150px] sm:shrink-0">
                    {item.label}
                  </Badge>
                  <span className="text-[12.5px] leading-5 text-mist-500">{item.meaning}</span>
                </li>
              ))}
            </ul>
          </div>
        ),
        actions: open('bluedata', { size: 'lg' }),
      },
      {
        id: 'who',
        title: "Who it's for",
        lead: 'Fish businesses run SamakiOS; anyone who needs to understand the sector reads BlueData Africa. Many will use both.',
        kind: 'cards',
        background: 'canvas',
        items: [
          {
            icon: <IconPurchases />,
            tag: 'SamakiOS',
            title: 'Traders and aggregators',
            description:
              'Buying from many fishers at the landing site and selling to markets, hotels and processors.',
          },
          {
            icon: <IconInventory />,
            tag: 'SamakiOS',
            title: 'Processors',
            description:
              'Receiving fish in batches, storing it, and needing to know cost and origin.',
          },
          {
            icon: <IconProduction />,
            tag: 'SamakiOS',
            title: 'Fish farmers',
            description: 'Selling harvests from ponds and cages, and tracking who has paid.',
          },
          {
            icon: <IconPartners />,
            tag: 'SamakiOS',
            title: 'Cooperatives and BMUs',
            description:
              'Recording members’ catch, sales and payments in one shared, honest record.',
          },
          {
            icon: <IconSources />,
            tag: 'BlueData',
            title: 'Fisheries departments',
            description: 'Evidence on landings, prices and markets to plan and evaluate policy.',
          },
          {
            icon: <IconPartners />,
            tag: 'BlueData',
            title: 'Researchers and development partners',
            description:
              'Comparable data across places and seasons, with sources and methods shown.',
          },
          {
            icon: <IconPrices />,
            tag: 'BlueData',
            title: 'Lenders and investors',
            description:
              'A grounded view of supply and prices before backing fisheries businesses.',
          },
          {
            icon: <IconMap />,
            tag: 'BlueData',
            title: 'Traders looking wider',
            description: 'Prices beyond your own market, to know when and where to buy and sell.',
          },
        ],
      },
      {
        id: 'benefits',
        title: 'Why use them',
        kind: 'checks',
        background: 'white',
        items: [
          {
            title: 'Know your real margin',
            description:
              'Each sale is costed from the exact batches it took, so you see what every sale really made.',
          },
          {
            title: 'Never lose track of who owes whom',
            description:
              'Part-payments, advances to fishers and buyers’ credit in one place, with what is overdue and a statement per partner.',
          },
          {
            title: 'Trace every kilogram',
            description: 'From the fisher and the day it was caught to the buyer who received it.',
          },
          {
            title: 'Works in your units',
            description:
              'Basins, crates and pieces are converted with your own weights; money is exact to the cent.',
          },
          {
            title: 'Know where every number comes from',
            description:
              'BlueData shows each figure’s source and label, so an official statistic and a field report are weighed differently.',
          },
          {
            title: 'One account, both products',
            description:
              'Sign in once per site with the same phone number and password, with your organisation and roles in both.',
          },
        ],
      },
      {
        id: 'how',
        title: 'How to start',
        lead: 'Access is by invitation during the pilot.',
        kind: 'steps',
        background: 'canvas',
        items: [
          {
            title: 'Get access',
            description:
              'You receive a private setup link. Open it, choose your password, and register your business.',
          },
          {
            title: 'Set up SamakiOS',
            description:
              'Add the fish you trade (and how much a basin or crate weighs), then your suppliers and buyers.',
          },
          {
            title: 'Record the day',
            description:
              'Purchases go into stock, sales issue invoices, payments show who owes whom on the dashboard.',
          },
          {
            title: 'Open BlueData Africa',
            description:
              'Sign in there with the same phone number and password, and read each figure with its label.',
          },
        ],
      },
      {
        id: 'principles',
        title: 'How your data is handled',
        kind: 'tiles',
        background: 'white',
        items: [
          {
            title: 'Your records are yours',
            description:
              'SamakiOS records are private to your organisation. Nothing reaches BlueData Africa without your organisation’s consent.',
          },
          {
            title: 'No made-up numbers',
            description:
              'Where nothing is recorded or sourced, the page says so. Empty is better than invented.',
          },
          {
            title: 'Every change has a trail',
            description:
              'Corrections are reversals with a reason, and who did what, and when, is kept in an audit log.',
          },
        ],
      },
    ],
    closing: {
      title: 'Ready to start?',
      lead: 'Access is by invitation during the pilot. Sign in with the phone number and password you set up; the same account works in both products.',
      actions: (
        <>
          {open('samakios', { size: 'lg', variant: 'secondary' })}
          {open('bluedata', { size: 'lg', variant: 'onColor' })}
        </>
      ),
    },
    footer: (
      <>
        <span>Blue Ecosystem · SamakiOS and BlueData Africa</span>
        <span>Pilot preview. Each organisation sees only its own records.</span>
      </>
    ),
  };

  return <LandingPage content={content} />;
}

function ProductCard({
  tone,
  name,
  subtitle,
  description,
  action,
}: {
  tone: string;
  name: string;
  subtitle: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${tone} p-6 text-white shadow-overlay`}
    >
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white/75">
        {subtitle}
      </p>
      <h2 className="mt-1 text-[22px] font-bold tracking-[-0.01em]">{name}</h2>
      <p className="mt-2 max-w-sm text-[13.5px] leading-6 text-white/85">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
