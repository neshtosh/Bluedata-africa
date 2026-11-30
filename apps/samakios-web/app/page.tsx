import { connection } from 'next/server';
import { Home } from './home';

/** Development defaults: the local dev servers (pnpm dev). */
const DEV_LINKS = { samakios: 'http://localhost:3000', bluedata: 'http://localhost:3002' };

/**
 * Each product's public address, read on every request (not at build time): on the pilot the
 * tunnel addresses change, and the pilot script restarts the web apps with the current ones.
 */
function linkFrom(value: string | undefined, fallback: string): string | null {
  const configured = value?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  return process.env.NODE_ENV === 'development' ? fallback : null;
}

export default async function Page() {
  await connection();
  return (
    <Home
      links={{
        samakios: linkFrom(process.env.SAMAKIOS_PUBLIC_URL, DEV_LINKS.samakios),
        bluedata: linkFrom(process.env.BLUEDATA_PUBLIC_URL, DEV_LINKS.bluedata),
      }}
    />
  );
}
