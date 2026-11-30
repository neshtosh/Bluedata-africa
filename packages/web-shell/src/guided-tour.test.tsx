import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { EcosystemLanding } from './ecosystem-landing.js';
import { GuidedTour, type TourStep } from './guided-tour.js';

afterEach(cleanup);

const STEPS: TourStep[] = ['Set up', 'Buy', 'Sell'].map((title) => ({
  title,
  where: `${title} page`,
  actions: [`Do ${title}`],
  result: `Get ${title}`,
  example: { title: `${title} example`, rows: [[`${title} row`, '1']] },
}));

const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;

describe('GuidedTour', () => {
  it('shows one step at a time, moved by the step list, next/previous and arrow keys', async () => {
    const user = userEvent.setup();
    render(<GuidedTour steps={STEPS} label="Tour" />);
    const panel = screen.getByRole('tabpanel');
    within(panel).getByText('Step 1 of 3 · Set up page');
    expect(isDisabled(screen.getByRole('button', { name: /Previous/ }))).toBe(true);

    await user.click(screen.getByRole('tab', { name: /Sell/ }));
    expect(screen.getByRole('tab', { name: /Sell/ }).getAttribute('aria-selected')).toBe('true');
    within(panel).getByText('Do Sell');
    expect(within(panel).queryByText('Do Set up')).toBeNull();
    expect(isDisabled(screen.getByRole('button', { name: /Next step/ }))).toBe(true);

    await user.click(screen.getByRole('button', { name: /Previous/ }));
    within(panel).getByText('Do Buy');

    screen.getByRole('tab', { name: /Buy/ }).focus();
    await user.keyboard('{ArrowUp}');
    within(panel).getByText('Do Set up');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Set up/ }));
  });

  it('labels every worked example as an example', () => {
    render(<GuidedTour steps={STEPS} label="Tour" />);
    within(screen.getByRole('figure')).getByText('Example');
  });
});

describe('EcosystemLanding', () => {
  it('links each product to its own sign-in: here directly, the other through its address', () => {
    render(
      <EcosystemLanding
        current="samakios"
        links={{ samakios: null, bluedata: 'https://bluedata.example' }}
      />,
    );
    const samakios = screen.getAllByRole('link', { name: 'Open SamakiOS' });
    const bluedata = screen.getAllByRole('link', { name: 'Open BlueData Africa' });
    expect(samakios.length).toBeGreaterThan(0);
    expect(bluedata.length).toBeGreaterThan(0);
    expect(new Set(samakios.map((l) => l.getAttribute('href')))).toEqual(new Set(['/sign-in']));
    expect(new Set(bluedata.map((l) => l.getAttribute('href')))).toEqual(
      new Set(['https://bluedata.example/sign-in']),
    );
  });

  it('shows no button for a product whose address is not configured', () => {
    render(<EcosystemLanding current="samakios" links={{ samakios: null, bluedata: null }} />);
    expect(screen.queryByRole('link', { name: 'Open BlueData Africa' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Open SamakiOS' }).length).toBeGreaterThan(0);
  });
});
