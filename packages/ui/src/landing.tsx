import type { ReactNode } from 'react';
import { cn } from './cn.js';
import { IconCheck } from './icons.js';

export interface LandingItem {
  icon?: ReactNode;
  title: ReactNode;
  description: ReactNode;
  /** For modules: `available` now, or `coming` (shown plainly, never as if it works). */
  status?: 'available' | 'coming';
  /** A short label above the title, e.g. which product an audience uses. */
  tag?: ReactNode;
}

export interface LandingSection {
  id: string;
  /** Small line above the title, e.g. the product name. */
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  /**
   * tiles: modules or principles; cards: audiences; checks: benefits; steps: numbered;
   * pairs: a problem (title) and how it is solved (description); faq: question and answer,
   * expandable; custom: `body` only.
   */
  kind: 'tiles' | 'cards' | 'checks' | 'steps' | 'pairs' | 'faq' | 'custom';
  items: LandingItem[];
  /** For `pairs`: the two labels, e.g. ['Today', 'With SamakiOS']. */
  pairLabels?: [string, string];
  /** For `custom`: the section's content (e.g. an interactive walkthrough). */
  body?: ReactNode;
  /** Shown after the items, e.g. a legend. */
  extra?: ReactNode;
  /** Buttons under the section, e.g. "Open SamakiOS". */
  actions?: ReactNode;
  background?: 'canvas' | 'white';
}

export interface LandingContent {
  /** Wordmark for the light header. */
  brand: ReactNode;
  /** Section links in the header (desktop). */
  nav: { id: string; label: string }[];
  /** Buttons at the right of the header. */
  headerActions: ReactNode;
  hero: {
    eyebrow: ReactNode;
    title: ReactNode;
    lead: ReactNode;
    actions: ReactNode;
    /** Illustration on the right; must not show figures that look like real data. */
    visual: ReactNode;
  };
  sections: LandingSection[];
  closing: { title: ReactNode; lead: ReactNode; actions: ReactNode };
  footer: ReactNode;
}

/**
 * Public landing page layout: a header with section links and actions, a dark hero, any number
 * of sections, and a closing call to action. Content comes from the apps; this only lays it out.
 */
export function LandingPage({ content }: { content: LandingContent }) {
  const { hero } = content;
  return (
    <div className="min-h-screen bg-canvas text-mist-900">
      <header className="sticky top-0 z-20 border-b border-mist-100/80 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center gap-6 px-4 sm:px-6">
          {content.brand}
          <nav aria-label="On this page" className="ml-auto hidden items-center gap-6 lg:flex">
            {content.nav.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="text-[13px] font-medium text-mist-600 hover:text-mist-900"
              >
                {item.label}
              </a>
            ))}
          </nav>
          {/* Phones: the hero's buttons sit right below, and two more here would not fit. */}
          <div className="ml-auto hidden items-center gap-2 sm:flex lg:ml-0">
            {content.headerActions}
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden bg-navy-950 text-white">
          <Swells />
          <div className="relative mx-auto grid max-w-[1160px] items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[12px] font-medium text-white/80">
                <span className="size-1.5 rounded-full bg-teal-500" aria-hidden />
                {hero.eyebrow}
              </p>
              <h1 className="mt-5 text-[34px] font-bold leading-[1.1] tracking-[-0.025em] sm:text-[46px]">
                {hero.title}
              </h1>
              <p className="mt-5 max-w-xl text-[16px] leading-7 text-white/75">{hero.lead}</p>
              <div className="mt-8 flex flex-wrap items-center gap-3">{hero.actions}</div>
            </div>
            <div className="relative">{hero.visual}</div>
          </div>
        </section>

        {content.sections.map((section) => (
          <Section key={section.id} section={section} />
        ))}

        <section className="px-4 pb-20 pt-4 sm:px-6">
          <div className="relative mx-auto max-w-[1160px] overflow-hidden rounded-3xl bg-gradient-to-br from-card-blue-from to-card-blue-to px-6 py-12 text-white shadow-[0_10px_24px_rgb(52_102_240/0.28)] sm:px-12">
            <Swells subtle />
            <div className="relative max-w-2xl">
              <h2 className="text-[26px] font-bold tracking-[-0.02em] sm:text-[30px]">
                {content.closing.title}
              </h2>
              <p className="mt-3 text-[15px] leading-7 text-white/85">{content.closing.lead}</p>
              <div className="mt-7 flex flex-wrap gap-3">{content.closing.actions}</div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-mist-100 bg-white">
        <div className="mx-auto flex max-w-[1160px] flex-col gap-3 px-4 py-8 text-[12.5px] text-mist-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {content.footer}
        </div>
      </footer>
    </div>
  );
}

function Section({ section }: { section: LandingSection }) {
  return (
    <section
      id={section.id}
      className={cn(
        'scroll-mt-16 px-4 py-16 sm:px-6 md:py-20',
        section.background === 'white' && 'bg-white',
      )}
    >
      <div className="mx-auto max-w-[1160px]">
        {section.eyebrow ? (
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-accent">
            {section.eyebrow}
          </p>
        ) : null}
        <h2 className="mt-2 max-w-2xl text-[26px] font-bold tracking-[-0.02em] text-mist-900 sm:text-[30px]">
          {section.title}
        </h2>
        {section.lead ? (
          <p className="mt-3 max-w-2xl text-[15px] leading-7 text-mist-500">{section.lead}</p>
        ) : null}
        <div className="mt-10">
          <Items section={section} />
        </div>
        {section.extra ? <div className="mt-8">{section.extra}</div> : null}
        {section.actions ? (
          <div className="mt-8 flex flex-wrap gap-3">{section.actions}</div>
        ) : null}
      </div>
    </section>
  );
}

function Items({ section }: { section: LandingSection }) {
  const onWhite = section.background === 'white';
  switch (section.kind) {
    case 'tiles':
      return (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {section.items.map((item, index) => (
            <Tile key={index} item={item} onWhite={onWhite} />
          ))}
        </div>
      );
    case 'cards':
      return (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {section.items.map((item, index) => (
            <div
              key={index}
              className={cn(
                'rounded-2xl p-5',
                onWhite ? 'border border-mist-100 bg-mist-25' : 'bg-white shadow-raised',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                {item.icon ? <IconBubble>{item.icon}</IconBubble> : null}
                {item.tag ? (
                  <span className="rounded-full bg-mist-100 px-2.5 py-0.5 text-[11px] font-semibold text-mist-600">
                    {item.tag}
                  </span>
                ) : null}
              </div>
              <h3 className="mt-4 text-[15px] font-semibold text-mist-900">{item.title}</h3>
              <p className="mt-1.5 text-[13px] leading-6 text-mist-500">{item.description}</p>
            </div>
          ))}
        </div>
      );
    case 'checks':
      return (
        <ul className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {section.items.map((item, index) => (
            <li key={index} className="flex gap-4">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                <IconCheck className="size-4" />
              </span>
              <div>
                <h3 className="text-[15px] font-semibold text-mist-900">{item.title}</h3>
                <p className="mt-1 text-[13.5px] leading-6 text-mist-500">{item.description}</p>
              </div>
            </li>
          ))}
        </ul>
      );
    case 'pairs': {
      const [before, after] = section.pairLabels ?? ['Today', 'With it'];
      return (
        <div className="grid gap-4 md:grid-cols-2">
          {section.items.map((item, index) => (
            <div
              key={index}
              className={cn(
                'flex flex-col overflow-hidden rounded-2xl',
                onWhite ? 'border border-mist-100' : 'bg-white shadow-raised',
              )}
            >
              <div className={cn('flex gap-3 p-5', onWhite ? 'bg-mist-25' : 'bg-white')}>
                {item.icon ? <IconBubble>{item.icon}</IconBubble> : null}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-danger-700">
                    {before}
                  </p>
                  <h3 className="mt-1 text-[15px] font-semibold text-mist-900">{item.title}</h3>
                </div>
              </div>
              <div className="flex flex-1 gap-3 border-t border-mist-100 bg-teal-50/60 p-5">
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700">
                  <IconCheck className="size-3.5" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-700">
                    {after}
                  </p>
                  <p className="mt-1 text-[13.5px] leading-6 text-mist-700">{item.description}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      );
    }
    case 'faq':
      // Native <details>: expandable without script, and readable by screen readers.
      return (
        <div className="grid gap-3 lg:grid-cols-2">
          {section.items.map((item, index) => (
            <details
              key={index}
              className={cn(
                'group rounded-2xl p-5 open:shadow-raised',
                onWhite ? 'border border-mist-100 bg-mist-25' : 'bg-white shadow-raised',
              )}
            >
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-[15px] font-semibold text-mist-900 [&::-webkit-details-marker]:hidden">
                {item.title}
                <span
                  aria-hidden
                  className="mt-0.5 text-[18px] leading-none text-accent transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <div className="mt-3 text-[13.5px] leading-6 text-mist-600">{item.description}</div>
            </details>
          ))}
        </div>
      );
    case 'custom':
      return <>{section.body}</>;
    case 'steps':
      return (
        <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {section.items.map((item, index) => (
            <li
              key={index}
              className={cn(
                'rounded-2xl p-5',
                onWhite ? 'border border-mist-100 bg-mist-25' : 'bg-white shadow-raised',
              )}
            >
              <span className="tabular flex size-8 items-center justify-center rounded-full bg-accent text-[13px] font-bold text-white shadow-accent">
                {index + 1}
              </span>
              <h3 className="mt-4 text-[15px] font-semibold text-mist-900">{item.title}</h3>
              <p className="mt-1.5 text-[13px] leading-6 text-mist-500">{item.description}</p>
            </li>
          ))}
        </ol>
      );
  }
}

function IconBubble({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
      {children}
    </span>
  );
}

function Tile({ item, onWhite }: { item: LandingItem; onWhite: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-col rounded-2xl p-5',
        onWhite ? 'border border-mist-100 bg-mist-25' : 'bg-white shadow-raised',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        {item.icon ? <IconBubble>{item.icon}</IconBubble> : null}
        {item.status ? (
          <span
            className={cn(
              'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
              item.status === 'available'
                ? 'bg-teal-50 text-teal-700'
                : 'bg-mist-100 text-mist-500',
            )}
          >
            {item.status === 'available' ? 'Available' : 'Coming'}
          </span>
        ) : null}
      </div>
      <h3 className="mt-4 text-[15px] font-semibold text-mist-900">{item.title}</h3>
      <p className="mt-1.5 text-[13px] leading-6 text-mist-500">{item.description}</p>
    </div>
  );
}

/** Decorative swells behind dark and gradient bands (echoes the brand mark). */
function Swells({ subtle = false }: { subtle?: boolean }) {
  return (
    <svg
      viewBox="0 0 1200 400"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[70%] w-full"
      aria-hidden
      fill="none"
    >
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={`M0 ${220 + i * 40} C 200 ${170 + i * 40}, 400 ${270 + i * 40}, 600 ${220 + i * 40} S 1000 ${170 + i * 40}, 1200 ${220 + i * 40}`}
          stroke="white"
          strokeOpacity={(subtle ? 0.12 : 0.07) - i * 0.012}
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}
