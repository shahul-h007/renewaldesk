import Link from 'next/link';
import { Registration } from '@/components/Registration';
import type { Metadata } from 'next';
import { hasServerDatabaseAccess } from '@/lib/supabase/service-role';
import { portal } from '@/lib/tag-server';
import { ServiceCard } from '@/components/ServiceCard';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const metadata: Metadata = {
  title: 'Service request | RenewalDesk',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function TagPage({ params }: { params: Promise<{ token: string }> }) {
  if (!hasServerDatabaseAccess() && process.env.NEXT_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:54489') {
    return (
      <main className="mx-auto max-w-md p-6 sm:py-16">
        <h1 className="text-2xl font-bold">This is a test sticker</h1>
        <p className="my-4">Private preview scans are paused. Try the sample to see the customer page without sharing any details.</p>
        <Link href="/demo/smarttags" className="font-bold text-blue-700 underline">Try a sample scan</Link>
      </main>
    );
  }
  const {token}=await params;
  let shop,
    offline = false;
  try {
    shop = await portal(token);
  } catch {
    offline = true;
  }
  return (
    <main className="px-4 py-10 sm:py-16 min-h-screen bg-gradient-to-b from-blue-50 to-white">
      {shop?.setup ? (
        <Registration shop={shop.shop} code={shop.code} token={token} />
      ) : shop ? (
        <ServiceCard shop={shop} token={token} />
      ) : (
        <section className="max-w-md mx-auto bg-white p-6 rounded-3xl border">
          <h1 className="text-2xl font-bold">
            {offline ? 'Connection unavailable' : 'This sticker isn’t active'}
          </h1>
          <p className="mt-3 text-slate-600">
            {offline
              ? 'Try scanning again in a moment or call the shop.'
              : 'Check the sticker or contact the shop that installed it. Only the shop can activate a tag.'}
          </p>
        </section>
      )}
    </main>
  );
}
