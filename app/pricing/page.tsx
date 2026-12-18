'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PublicHeader } from '@/components/PublicHeader';
import { PlanPicker } from '@/components/PlanPicker';
import { FREE_TRIAL_DURATION_DAYS, FREE_TRIAL_MAX_CUSTOMERS } from '@/lib/billing/plans';
import { useAuth } from '@/lib/auth-context';

export default function PricingPage() {
  return (
    <Suspense fallback={<p role="status">Loading pricing…</p>}>
      <PricingContent />
    </Suspense>
  );
}
function PricingContent() {
  const requestedId = useSearchParams().get('plan');
  const { user } = useAuth();

  return (
    <div className="rd-public">
      <PublicHeader />
      <main className="w-[90%] max-w-6xl mx-auto py-8 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-5 pb-7 border-b border-gray-200">
          <div>
            <h1>RenewalDesk Business</h1>
            <p className="mt-3 text-[var(--rd-muted)]">
              Try RenewalDesk free for {FREE_TRIAL_DURATION_DAYS} days with up to {FREE_TRIAL_MAX_CUSTOMERS}{' '}
              active customers. No card required.
            </p>
          </div>
          <Link className="rd-cta" href={user ? '/billing' : '/signup'}>
            {user ? 'Open billing' : 'Start free trial'} <ArrowRight size={17} />
          </Link>
        </div>
        <PlanPicker requestedId={requestedId}>
          {(plan) => {
            const destination = `/billing?plan=${plan.id}#plans`;
            return (
              <Link
                className="rd-cta"
                href={user ? destination : '/login?redirectTo=' + encodeURIComponent(destination)}
              >
                {user ? 'Review in Billing' : 'Log in to continue'} <ArrowRight size={17} />
              </Link>
            );
          }}
        </PlanPicker>
        <nav aria-label="Footer" className="flex flex-wrap gap-6 pt-6 text-sm text-[var(--rd-muted)]">
          <Link href="/">Home</Link>
          <Link href="/privacy">Privacy policy</Link>
          <Link href="/terms">Terms of service</Link>
        </nav>
      </main>
    </div>
  );
}
