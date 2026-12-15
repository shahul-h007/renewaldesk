import type { Metadata } from 'next';
import Landing from './Landing';

export const metadata: Metadata = {
  title: 'RenewalDesk | Service reminders and WhatsApp follow-ups',
  description: 'Track the next service date for each customer, prepare personal WhatsApp reminders and follow up on repeat bookings with RenewalDesk.',
  alternates: { canonical: '/' },
};

export default function Home() {
  return <Landing />;
}
