import type { Metadata } from 'next';
import PricingContent from './PricingContent';
import { offeredPlan } from '@/lib/billing/plans';

export const metadata: Metadata = {
  title: 'Business pricing and SmartTag stickers | RenewalDesk',
  description: 'Compare monthly and annual pricing for service reminders, customer records and QR stickers.',
};

// Render the chosen interval in the first response, even on a slow phone connection.
export default function PricingPage({ searchParams }: { searchParams: { plan?: string | string[] } }) {
  const id = offeredPlan(searchParams.plan)?.id ?? null;
  return <PricingContent requestedId={id} />;
}
