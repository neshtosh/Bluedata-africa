'use client';

import { Button, cn } from '@blue/ui';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface TourStep {
  /** Short name for the step list, e.g. "Buy at the landing site". */
  title: string;
  /** Where it is in the app, e.g. "Purchases → Record purchase". */
  where: string;
  /** What the person does, in order. */
  actions: string[];
  /** What they get from it. */
  result: ReactNode;
  tip?: ReactNode;
  /** A worked example; always labelled as illustrative. */
  example: { title: string; rows: [string, string][]; note?: string };
}

/**
 * A step-by-step walkthrough: a list of steps (tabs) and the chosen step's detail, with
 * previous/next. Arrow keys move between steps, as for any tab list.
 */
export function GuidedTour({ steps, label }: { steps: TourStep[]; label: string }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);

  // On phones the steps are a sideways-scrolling strip: keep the chosen one in view, moving the
  // strip only (never the page, which scrollIntoView would do).
  useEffect(() => {
    const list = listRef.current;
    const tab = document.getElementById(`${id}-tab-${active}`);
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    const offset = tab.getBoundingClientRect().left - list.getBoundingClientRect().left;
    list.scrollTo({ left: list.scrollLeft + offset - 16, behavior: 'smooth' });
  }, [active, id]);

  const step = steps[active];
  if (!step) return null;

  const go = (index: number) => setActive((index + steps.length) % steps.length);
  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      go(active + 1);
      document.getElementById(`${id}-tab-${(active + 1) % steps.length}`)?.focus();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      go(active - 1);
      document.getElementById(`${id}-tab-${(active - 1 + steps.length) % steps.length}`)?.focus();
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        aria-orientation="vertical"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
      >
        {steps.map((s, index) => {
          const selected = index === active;
          return (
            <button
              key={s.title}
              id={`${id}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onKey}
              className={cn(
                'flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[13.5px] font-medium transition-colors',
                selected
                  ? 'bg-accent text-white shadow-accent'
                  : 'bg-white text-mist-700 shadow-raised hover:text-mist-900',
              )}
            >
              <span
                className={cn(
                  'tabular flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold',
                  selected ? 'bg-white/20 text-white' : 'bg-accent-soft text-accent',
                )}
              >
                {index + 1}
              </span>
              <span className="whitespace-nowrap lg:whitespace-normal">{s.title}</span>
            </button>
          );
        })}
      </div>

      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-${active}`}
        className="rounded-2xl bg-white p-5 shadow-raised sm:p-7"
      >
        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-accent">
          Step {active + 1} of {steps.length} · {step.where}
        </p>
        <h3 className="mt-2 text-[22px] font-bold tracking-[-0.01em] text-mist-900">
          {step.title}
        </h3>

        <div className="mt-5 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
          <div className="flex flex-col gap-5">
            <Block title="What you do">
              <ol className="flex flex-col gap-2">
                {step.actions.map((action, index) => (
                  <li key={index} className="flex gap-3 text-[13.5px] leading-6 text-mist-700">
                    <span className="tabular mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-mist-100 text-[11px] font-semibold text-mist-600">
                      {index + 1}
                    </span>
                    <span>{action}</span>
                  </li>
                ))}
              </ol>
            </Block>
            <Block title="What you get">
              <p className="text-[13.5px] leading-6 text-mist-700">{step.result}</p>
            </Block>
            {step.tip ? (
              <p className="rounded-xl bg-warning-50 px-4 py-3 text-[13px] leading-6 text-warning-700">
                <span className="font-semibold">Tip: </span>
                {step.tip}
              </p>
            ) : null}
          </div>

          <figure className="self-start rounded-xl border border-mist-100 bg-mist-25 p-4">
            <div className="flex items-center justify-between gap-3">
              <figcaption className="text-[13px] font-semibold text-mist-900">
                {step.example.title}
              </figcaption>
              <span className="rounded-full bg-mist-100 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-mist-500">
                Example
              </span>
            </div>
            <dl className="mt-3 divide-y divide-mist-100 text-[13px]">
              {step.example.rows.map(([term, value]) => (
                <div key={term} className="flex justify-between gap-4 py-2">
                  <dt className="text-mist-500">{term}</dt>
                  <dd className="tabular text-right font-medium text-mist-900">{value}</dd>
                </div>
              ))}
            </dl>
            {step.example.note ? (
              <p className="mt-2 text-[12px] leading-5 text-mist-500">{step.example.note}</p>
            ) : null}
          </figure>
        </div>

        <div className="mt-7 flex items-center justify-between gap-3 border-t border-mist-100 pt-5">
          <Button variant="ghost" size="sm" onClick={() => go(active - 1)} disabled={active === 0}>
            ← Previous
          </Button>
          <span className="text-[12px] text-mist-500">
            {active + 1} / {steps.length}
          </span>
          <Button size="sm" onClick={() => go(active + 1)} disabled={active === steps.length - 1}>
            Next step →
          </Button>
        </div>
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-mist-500">{title}</p>
      <div className="mt-2">{children}</div>
    </div>
  );
}
