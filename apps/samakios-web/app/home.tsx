'use client';

import { EcosystemLanding, FullPageSpinner, useSession, type ProductLinks } from '@blue/web-shell';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { lastOrganisation, PRODUCT } from './brand';

/**
 * Signed out: the shared landing page for both products. Signed in: straight to their
 * organisation (or the organisations page when they have none yet).
 */
export function Home({ links }: { links: ProductLinks }) {
  const router = useRouter();
  const session = useSession();

  useEffect(() => {
    if (session.status === 'signed-in') {
      const usable = session.me.organisations.filter(
        (o) => o.membershipStatus === 'active' && o.products.includes(PRODUCT),
      );
      const remembered = lastOrganisation();
      const target = usable.find((o) => o.organisation.id === remembered) ?? usable[0];
      router.replace(target ? `/o/${target.organisation.id}` : '/organisations');
    }
  }, [session, router]);

  // The landing page needs nothing from the API, so it also shows if the API can't be reached.
  return session.status === 'signed-out' || session.status === 'error' ? (
    <EcosystemLanding current={PRODUCT} links={links} />
  ) : (
    <FullPageSpinner />
  );
}
