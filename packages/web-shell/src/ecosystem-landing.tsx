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
import { GuidedTour, type TourStep } from './guided-tour.js';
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
 * A first week with SamakiOS, step by step, following one fisher's catch from purchase to
 * payment. The figures are a worked example (each panel says so) and add up across the steps.
 */
const SAMAKIOS_TOUR: TourStep[] = [
  {
    title: 'Set up your business',
    where: 'Catalogue · Suppliers & buyers · Members',
    actions: [
      'Add the fish you trade: the species, its form (fresh, smoked, sun-dried…) and how you usually sell it.',
      'For basins, crates or pieces, enter how many kilograms one weighs for you. SamakiOS converts everything to kilograms with your own weights.',
      'Add the fishers, BMUs and farms you buy from and the hotels, markets and processors you sell to, with their phone numbers and landing sites.',
      'Invite your staff by phone number and choose what each may do.',
    ],
    result:
      'Every purchase and sale from now on is a few taps: the item, the person and the unit are already there, and totals are worked out for you.',
    tip: 'Start with the five items and partners you deal with most. You can add the rest as they come up.',
    example: {
      title: 'A trader’s set-up',
      rows: [
        ['Nile perch', 'fresh whole, sold by kg'],
        ['Omena', 'sun-dried, 1 basin = 18.5 kg'],
        ['Supplier', 'a fisher at Dunga beach'],
        ['Buyer', 'a hotel in Kisumu'],
        ['Team', 'you (owner) + a viewer'],
      ],
    },
  },
  {
    title: 'Buy at the landing site',
    where: 'Purchases → Record purchase',
    actions: [
      'Choose the fisher, then the fish, the quantity and the price per kg, basin or crate.',
      'Leave “Received now” ticked: the fish goes straight into stock as a batch, in the store you pick.',
      'If you paid on the spot, say how: cash, or mobile money with the transaction code. Paid only part? Enter what you paid.',
    ],
    result:
      'A numbered purchase, a traceable batch with its catch date and cost, and an exact record of what you still owe the fisher.',
    tip: 'Planning a purchase for tomorrow? Untick “Received now” to save a draft, and receive it when the fish arrives.',
    example: {
      title: 'Purchase PO-2026-000001',
      rows: [
        ['30 kg Nile perch × KES 300', 'KES 9,000'],
        ['Into stock as', 'batch B-2026-000001'],
        ['Paid in cash now', 'KES 5,000'],
        ['Still owed to the fisher', 'KES 4,000'],
      ],
    },
  },
  {
    title: 'Look after the stock',
    where: 'Inventory → Record loss · Count · Move',
    actions: [
      'See every batch: what it is, who caught it, when, where it is now and what it cost.',
      'Record losses with a reason (spoilage, drying, damage, theft, a weighing difference) instead of quietly adjusting the numbers.',
      'Move fish between the cold room, freezer or vehicle, and count stock to correct it.',
    ],
    result:
      'Stock you can trust, by batch and by place, with a history of every change and why it happened.',
    tip: 'Record losses the day they happen. They show up in your stock history and, later, in your margins.',
    example: {
      title: 'Batch B-2026-000001',
      rows: [
        ['Received', '30 kg'],
        ['Loss recorded (spoilage)', '−2 kg'],
        ['Moved to the freezer', '10 kg'],
        ['Now: cold room / freezer', '18 kg / 10 kg'],
      ],
    },
  },
  {
    title: 'Sell and invoice',
    where: 'Sales → Record sale',
    actions: [
      'Choose the buyer, the fish, the quantity and your price. You see how much is available as you type.',
      'SamakiOS takes the oldest catch first (or the batch you pick) and refuses to sell fish you don’t have.',
      'Agree when the buyer should pay; open the invoice and print it or save it as a PDF.',
    ],
    result:
      'An invoice, stock that goes down by exactly what left, and the real margin on the sale, costed from the batches that were sold.',
    tip: 'Not delivering today? Untick “Delivered now” to save a quote, and deliver it later in one tap.',
    example: {
      title: 'Sale SO-2026-000001',
      rows: [
        ['20 kg Nile perch × KES 450', 'KES 9,000'],
        ['Taken from', 'B-2026-000001 (oldest)'],
        ['Cost of that fish', 'KES 6,000'],
        ['Margin', 'KES 3,000 (33%)'],
        ['Invoice', 'INV-2026-000001, due in 7 days'],
      ],
    },
  },
  {
    title: 'Get paid and pay',
    where: 'Payments → Money received · Money paid out',
    actions: [
      'When a buyer pays, record the amount, how, and the M-Pesa or bank reference. It settles their oldest unpaid invoices first.',
      'When you pay a fisher, it settles your oldest unpaid purchases from them first.',
      'Paying a fisher ahead of the catch? Record it as an advance; it is used against the fish they bring later.',
    ],
    result:
      'Part-payments, advances and credit all add up, and each partner has a statement showing every invoice, purchase and payment with a running balance.',
    tip: 'A payment entered by mistake is reversed with a reason, never deleted. The same M-Pesa code can’t be recorded twice.',
    example: {
      title: 'Settling up',
      rows: [
        ['Hotel paid by M-Pesa', 'KES 6,000'],
        ['INV-2026-000001', 'KES 3,000 left to pay'],
        ['You paid the fisher (cash)', 'KES 4,000'],
        ['PO-2026-000001', 'paid in full'],
      ],
    },
  },
  {
    title: 'See your business',
    where: 'Dashboard · Payments → Who owes whom',
    actions: [
      'Open the dashboard: stock on hand, purchases and sales this week, your margin, what you are owed and what is overdue.',
      'Open “Who owes whom” to see every partner’s balance, and any partner’s account for their statement.',
    ],
    result:
      'In a minute, you know where your money is: in stock, with buyers, or owed to suppliers. Where nothing is recorded, it says so, never a made-up zero.',
    example: {
      title: 'The dashboard after this week',
      rows: [
        ['Stock on hand', '8 kg (cost KES 2,400)'],
        ['Sales this week', 'KES 9,000, margin KES 3,000'],
        ['Owed to you', 'KES 3,000, none overdue'],
        ['You owe suppliers', 'KES 0'],
      ],
      note: 'The same figures as the steps before: 30 kg bought, 2 kg lost, 20 kg sold.',
    },
  },
];

/**
 * The one public landing page for both products, shown at `/` on either site to visitors who
 * aren't signed in. Buttons open each product's sign-in: on this site directly, on the other
 * through its configured address. Claims only what is built; the rest is marked "Coming". The
 * only figures are the walkthrough's worked example, labelled as such.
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
      { id: 'why', label: 'Why' },
      { id: 'samakios', label: 'SamakiOS' },
      { id: 'tour', label: 'Guided tour' },
      { id: 'bluedata', label: 'BlueData Africa' },
      { id: 'faq', label: 'Questions' },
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
      lead: 'Two connected products, one account. SamakiOS replaces the notebook, the calculator and the scroll through M-Pesa messages: what you bought, what is in stock, what you sold, what it made, and who owes whom. BlueData Africa turns trusted, labelled data into intelligence for everyone who depends on the sector.',
      actions: (
        <>
          {open('samakios', { size: 'lg' })}
          {open('bluedata', { size: 'lg', variant: 'onColor' })}
          <a
            href="#tour"
            className="text-[14px] font-semibold text-white/80 underline-offset-4 hover:text-white hover:underline"
          >
            Take the guided tour ↓
          </a>
        </>
      ),
      visual: (
        <div className="grid gap-4">
          <ProductCard
            tone="from-card-blue-from to-card-blue-to"
            name="SamakiOS"
            subtitle="Fisheries operations"
            description="Purchases, stock, sales, invoices, payments and who owes whom, for businesses that buy and sell fish."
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
        id: 'why',
        eyebrow: 'Why you need it',
        title: 'Fish businesses lose money in the gaps between notebooks',
        lead: 'Most traders keep their business in their head, a notebook and their phone. It works until the business grows, a buyer disputes a payment, or fish goes missing. These are the gaps SamakiOS closes.',
        kind: 'pairs',
        pairLabels: ['Today', 'With SamakiOS'],
        background: 'canvas',
        items: [
          {
            icon: <IconPurchases />,
            title: 'Purchases are scattered across notebooks and M-Pesa messages.',
            description:
              'Every purchase is one record: who, what, how many kilograms, at what price, and what was paid. Find any of them in seconds.',
          },
          {
            icon: <IconSales />,
            title: 'You know what you sold, but not what each sale really made.',
            description:
              'Each sale is costed from the exact batches it took, so the margin on every sale, and every week, is there without a calculator.',
          },
          {
            icon: <IconFinance />,
            title: 'Advances to fishers are remembered, not recorded.',
            description:
              'An advance is recorded the day you give it and used against the fish that fisher brings later. Nothing is forgotten, by either side.',
          },
          {
            icon: <IconPartners />,
            title: 'Buyers and suppliers argue about who paid what.',
            description:
              'Each partner has a statement: every invoice, purchase and payment, with the M-Pesa or bank reference and a running balance you can show them.',
          },
          {
            icon: <IconInventory />,
            title: 'Fish spoils or goes missing and nobody can say how much.',
            description:
              'Stock is kept by batch and by store. Losses are recorded with a reason and moves between stores are logged, so a gap shows up the same day.',
          },
          {
            icon: <IconProduction />,
            title: 'Buyers and processors ask where the fish came from.',
            description:
              'Every batch traces back to the fisher or farm, the landing site and the catch date, and forward to the buyer who received it.',
          },
        ],
        actions: open('samakios', { size: 'lg' }),
      },
      {
        id: 'samakios',
        eyebrow: 'SamakiOS · Fisheries operations',
        title: 'Everything a fish business records, in one place',
        lead: 'Built for the way fish is actually traded in East Africa: spot purchases at the landing site, basins and crates as well as kilograms, cash and mobile money, credit to trusted buyers and advances to fishers. Here is what it does today and what is on the way.',
        kind: 'tiles',
        background: 'white',
        items: [
          {
            icon: <IconPartners />,
            title: 'Suppliers and buyers',
            description:
              'Fishers, BMUs, cooperatives, farms, hotels, markets and processors in one list: their phone, landing site, what they supply and whether they are a supplier, buyer or both.',
            status: 'available',
          },
          {
            icon: <IconProduction />,
            title: 'Supply',
            description:
              'Record what fishers have now or expect to land, reserve it, and turn it into a purchase in one step when you buy.',
            status: 'available',
          },
          {
            icon: <IconPurchases />,
            title: 'Purchases',
            description:
              'Spot purchases at the landing site or planned ones received later. Each line becomes a numbered batch in stock, with its catch date and cost.',
            status: 'available',
          },
          {
            icon: <IconInventory />,
            title: 'Inventory',
            description:
              'Stock by batch and by store (cold room, freezer, vehicle…). Losses with reasons, counts, moves, and the full history of each batch.',
            status: 'available',
          },
          {
            icon: <IconSales />,
            title: 'Sales and invoices',
            description:
              'Sell from stock, oldest catch first; quotes delivered later; the margin on every sale; a printable invoice with its due date.',
            status: 'available',
          },
          {
            icon: <IconFinance />,
            title: 'Payments and balances',
            description:
              'Money in and out by cash, mobile money or bank, part-payments, advances and credit, what is overdue, and a statement for every partner.',
            status: 'available',
          },
          {
            icon: <IconPrices />,
            title: 'Expenses and margins after costs',
            description:
              'Transport, ice, levies, wages and rent, added to the cost of the fish, so you see what you made after everything.',
            status: 'coming',
          },
          {
            icon: <IconPurchases />,
            title: 'Works offline',
            description:
              'Record purchases at the landing site with no connection; they are saved on the phone and sent when the signal returns.',
            status: 'coming',
          },
          {
            icon: <IconLogistics />,
            title: 'Deliveries',
            description:
              'Plan deliveries to buyers, record what was loaded and what arrived, and keep the cold chain on record.',
            status: 'coming',
          },
        ],
        actions: open('samakios', { size: 'lg' }),
      },
      {
        id: 'tour',
        eyebrow: 'Guided tour',
        title: 'Your first week with SamakiOS, step by step',
        lead: 'Follow one fisher’s catch from the landing site to the money in your pocket. Each step shows where to go in the app, what to do, and what you get, with a worked example whose figures add up from step to step.',
        kind: 'custom',
        background: 'canvas',
        items: [],
        body: <GuidedTour steps={SAMAKIOS_TOUR} label="Steps of the SamakiOS tour" />,
        actions: open('samakios', { size: 'lg', label: 'Try it in SamakiOS' }),
      },
      {
        id: 'who',
        title: "Who it's for",
        lead: 'Fish businesses run SamakiOS; anyone who needs to understand the sector reads BlueData Africa. Many will use both.',
        kind: 'cards',
        background: 'white',
        items: [
          {
            icon: <IconPurchases />,
            tag: 'SamakiOS',
            title: 'Traders and aggregators',
            description:
              'Buying from many fishers at the landing site and selling to markets, hotels and processors, often on credit both ways.',
          },
          {
            icon: <IconInventory />,
            tag: 'SamakiOS',
            title: 'Processors',
            description:
              'Receiving fish in batches, storing it in cold rooms and freezers, and needing to know cost, origin and losses.',
          },
          {
            icon: <IconProduction />,
            tag: 'SamakiOS',
            title: 'Fish farmers',
            description:
              'Selling harvests from ponds and cages to many buyers, and tracking who has paid and who hasn’t.',
          },
          {
            icon: <IconPartners />,
            tag: 'SamakiOS',
            title: 'Cooperatives and BMUs',
            description:
              'Recording members’ catch, sales and payments in one shared record that everyone can trust.',
          },
          {
            icon: <IconSources />,
            tag: 'BlueData',
            title: 'Fisheries departments',
            description:
              'Evidence on landings, prices and markets to plan, monitor and evaluate policy.',
          },
          {
            icon: <IconPartners />,
            tag: 'BlueData',
            title: 'Researchers and development partners',
            description:
              'Comparable data across places and seasons, with sources and methods in the open.',
          },
          {
            icon: <IconPrices />,
            tag: 'BlueData',
            title: 'Lenders and investors',
            description:
              'A grounded view of supply and prices across the sector before backing fisheries businesses.',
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
        id: 'bluedata',
        eyebrow: 'BlueData Africa · Fisheries intelligence',
        title: 'The sector runs on guesses. BlueData Africa is built to change that.',
        lead: 'Prices travel by word of mouth, production figures arrive late or not at all, and numbers are quoted without saying where they came from. BlueData Africa brings market prices, production and supply together, step by step, and labels every figure with its source and how far to trust it.',
        kind: 'pairs',
        pairLabels: ['Today', 'With BlueData Africa'],
        background: 'canvas',
        items: [
          {
            icon: <IconPrices />,
            title: 'Prices are known one market at a time, by phone and word of mouth.',
            description:
              'Prices by species and market, collected in the field and labelled. Coming: field price collection starts first.',
          },
          {
            icon: <IconSources />,
            title: 'Numbers are quoted without a source, and guesses look like facts.',
            description:
              'Every figure carries a label: official, verified, user-submitted, estimate or forecast. Available now, and applied to everything that comes.',
          },
          {
            icon: <IconMap />,
            title: 'Nobody can see landings, markets and farms on one map.',
            description:
              'A map of landing sites, markets, farms and processors, starting around Lake Victoria. Coming.',
          },
          {
            icon: <IconProduction />,
            title: 'Plans are made on old or missing production data.',
            description:
              'Production and supply by place, species and season, then forecasts that always show their uncertainty. Coming.',
          },
        ],
        extra: (
          <div className="rounded-2xl bg-white p-5 shadow-raised">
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
        id: 'bluedata-modules',
        eyebrow: 'BlueData Africa · what exists today',
        title: 'Built step by step, and honest about it',
        lead: 'BlueData Africa is in early access. Here is what you can use today and what arrives next; sections still being built say so instead of showing placeholders.',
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
      },
      {
        id: 'bluedata-steps',
        title: 'Using BlueData Africa today',
        kind: 'steps',
        background: 'canvas',
        items: [
          {
            title: 'Sign in with your account',
            description:
              'Use the same phone number and password as SamakiOS. Your organisation opens on the BlueData overview.',
          },
          {
            title: 'Learn the five labels',
            description:
              'Before relying on any figure, check its label: an official statistic and a field report deserve different weight.',
          },
          {
            title: 'See what is coming',
            description:
              'The overview shows each module and when it arrives. Empty sections say so rather than showing invented numbers.',
          },
          {
            title: 'Come back as it grows',
            description:
              'Prices come first, then the map and production. Each appears in the same place as soon as it can be sourced.',
          },
        ],
        actions: open('bluedata', { size: 'lg' }),
      },
      {
        id: 'benefits',
        title: 'What you gain',
        kind: 'checks',
        background: 'white',
        items: [
          {
            title: 'Know your real margin',
            description:
              'Each sale is costed from the exact batches it took, so you see what every sale, and every week, really made.',
          },
          {
            title: 'Collect what you are owed',
            description:
              'What each buyer owes and what is overdue, with a statement you can show them, so credit doesn’t turn into losses.',
          },
          {
            title: 'Trace every kilogram',
            description:
              'From the fisher and the catch date to the buyer who received it, for your customers and for any inspection.',
          },
          {
            title: 'Works in your units',
            description:
              'Basins, crates and pieces are converted with your own weights; money is exact to the cent, or the whole shilling or franc where that is the rule.',
          },
          {
            title: 'Trust the numbers you read',
            description:
              'BlueData shows each figure’s source and label, so an official statistic and a field report are weighed differently.',
          },
          {
            title: 'A record that can back a loan',
            description:
              'A clean history of purchases, sales and payments is the kind of evidence a lender asks for, kept as you work rather than gathered in a rush.',
          },
        ],
      },
      {
        id: 'how',
        title: 'How to start',
        lead: 'Access is by invitation during the pilot. From invitation to your first recorded purchase takes a few minutes.',
        kind: 'steps',
        background: 'canvas',
        items: [
          {
            title: 'Get your link',
            description:
              'You receive a private setup link. Open it on your phone or computer and choose a password (at least 10 characters).',
          },
          {
            title: 'Register your business',
            description:
              'Enter its name, country and what kind of business it is. You become its owner and can invite your team.',
          },
          {
            title: 'Follow the guided tour',
            description:
              'Set up your items and partners, then record your next real purchase as it happens at the landing site.',
          },
          {
            title: 'Open BlueData Africa',
            description:
              'Sign in there with the same phone number and password to see the sector view as it grows.',
          },
        ],
      },
      {
        id: 'faq',
        eyebrow: 'Questions',
        title: 'Common questions',
        kind: 'faq',
        background: 'white',
        items: [
          {
            title: 'What does it cost?',
            description:
              'There is no charge during the pilot. Pricing will be agreed with pilot users before the pilot ends.',
          },
          {
            title: 'Do I need a computer or an app?',
            description:
              'No. It runs in the web browser of an ordinary smartphone, tablet or computer; there is nothing to install.',
          },
          {
            title: 'Does it work without internet?',
            description:
              'Not yet: you need a connection while recording. Recording purchases offline at the landing site, sent when the signal returns, is on the way.',
          },
          {
            title: 'Is my business data private?',
            description:
              'Yes. Each organisation’s records are separated in the database itself, not just hidden in the app, so other businesses can’t see them. Nothing goes to BlueData Africa without your organisation’s consent.',
          },
          {
            title: 'What if someone records a mistake?',
            description:
              'Nothing is silently edited. Stock is corrected with a loss or a count that gives a reason, a payment is reversed with a reason, and every change is logged with who made it and when.',
          },
          {
            title: 'Can my staff use it?',
            description:
              'Yes. Invite them by phone number and give each a role: owners and administrators can record and change things; viewers can see everything but change nothing.',
          },
          {
            title: 'Which countries, currencies and units?',
            description:
              'Kenya, Uganda and Tanzania today, each in its own currency and precision; Rwanda is planned. Kilograms, grams and tonnes, plus your own basins, crates or pieces with the weight you set.',
          },
          {
            title: 'Does it connect to M-Pesa?',
            description:
              'Not yet. You record each payment with its M-Pesa or bank transaction code, and the same code can’t be entered twice, which catches double entries.',
          },
          {
            title: 'How do I get access?',
            description:
              'During the pilot, access is by invitation: you receive a private setup link, choose a password, and from then on sign in with your phone number and password.',
          },
          {
            title: 'How are SamakiOS and BlueData Africa related?',
            description:
              'They share one account and one organisation. SamakiOS is for running your business; BlueData Africa is the sector view. Your SamakiOS records stay private unless your organisation chooses to share them.',
          },
        ],
      },
      {
        id: 'principles',
        title: 'How your data is handled',
        kind: 'tiles',
        background: 'canvas',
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
