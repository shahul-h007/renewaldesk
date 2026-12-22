'use client';
import Link from 'next/link';

export default function PageError({ reset }: { reset: () => void }) {
  return (
    <main className="rd-message">
      <section>
        <strong>RenewalDesk</strong>
        <h1>We couldn’t open this page</h1>
        <p>
          Check your connection and try again. If you just submitted a request, check its status before
          submitting again.
        </p>
        <button type="button" className="rd-cta" onClick={reset}>
          Try again
        </button>
        <Link prefetch={false} className="rd-quiet" href="/">
          Go to homepage
        </Link>
      </section>
    </main>
  );
}
