import { Registration } from '@/components/Registration';
import type { Metadata } from 'next';
import { portal } from '@/lib/tag-server';
import { ServiceCard } from '@/components/ServiceCard';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const metadata: Metadata = {
  title: 'Service request | RenewalDesk',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function TagPage({ params }: { params: { token: string } }) {
  let shop,
    offline = false;
  try {
    shop = await portal(params.token);
  } catch {
    offline = true;
  }
  return (
    <main className="px-4 py-10 sm:py-16 min-h-screen bg-gradient-to-b from-blue-50 to-white">
      {shop?.setup ? (
        <Registration shop={shop.shop} code={shop.code} token={params.token} />
      ) : shop ? (
        <ServiceCard shop={shop} token={params.token} />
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
