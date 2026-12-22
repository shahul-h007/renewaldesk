import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';

export default function NotFound() {
  return (
    <main className="rd-message">
      <section>
        <BrandLogo href="/" variant="mark" size="lg" />
        <h1>Page not found</h1>
        <p>This link may be out of date. Check the address or start again from the homepage.</p>
        <Link className="rd-cta" href="/">
          Go to homepage
        </Link>
        <Link className="rd-quiet" href="/login">
          Log in
        </Link>
      </section>
    </main>
  );
}
