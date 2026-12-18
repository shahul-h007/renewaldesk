'use client';
import Link from 'next/link';
import { useState, useRef } from 'react';
import { ArrowRight, ArrowLeft, CalendarCheck2, ScanLine, ShieldCheck, Store, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { BrandLogo } from '@/components/BrandLogo';
import styles from './supervisor.module.css';

export default function SupervisorPage() {
  const { supervisor, supervisorLoading, supervisorError, businesses, business, isLoading, user } =
    useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);

  function open(id: string, destination: '/smarttags' | '/dashboard') {
    try {
      // Reload every provider so no queued edits or lists travel between workspaces.
      localStorage.setItem('rd_active_biz_id', id);
      window.location.assign(destination);
    } catch {
      locked.current = false;
      setBusy(false);
      setError('Allow site storage to switch workspaces, then retry.');
    }
  }

  async function enter() {
    if (!supervisor || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const { data, error } = await createClient()
        .rpc('rd_start_supervisor_test')
        .abortSignal(AbortSignal.timeout(18000));
      if (error || !data?.active || !data.businessId) throw new Error('Unavailable');
      open(data.businessId, '/smarttags');
    } catch {
      setError(
        'Couldn’t confirm access. Check your connection and try again. Retrying will reuse the same shop.',
      );
      setBusy(false);
      locked.current = false;
    }
  }

  const others = businesses.filter((b) => b.id !== supervisor?.businessId);
  const ended = supervisor?.started && !supervisor.active;
  const back = business ? '/dashboard' : '/';
  return (
    <div className={styles.page}>
      <header>
        <BrandLogo href="/" variant="mark" priority size="lg" />
        <Link href={back}>
          <ArrowLeft size={16} /> {business ? 'Dashboard' : 'Home'}
        </Link>
      </header>
      <main>
        {isLoading || supervisorLoading ? (
          <p role="status">Checking access…</p>
        ) : supervisorError ? (
          <section>
            <h1>Access check unavailable</h1>
            <p role="alert">Your connection or workspace setup needs attention.</p>
            <button className="rd-cta" onClick={() => window.location.reload()}>
              Try again
            </button>
          </section>
        ) : !user || !supervisor ? (
          <section>
            <h1>Supervisor access required</h1>
            <p>Sign in with the Google account approved for testing. Your current plan stays unchanged.</p>
            <Link className="rd-cta" href="/demo/smarttags">
              Try the public demo <ArrowRight size={17} />
            </Link>
          </section>
        ) : (
          <>
            <div className={styles.eyebrow}>
              <ShieldCheck size={18} /> Supervisor
            </div>
            <h1>Test your shop’s workflow</h1>
            <p>
              Try a service request, book a visit and check the next reminder. Your shop’s records and
              payments stay separate.
            </p>
            <section>
              <div className={styles.top}>
                <span>Business annual</span>
                <b>{ended ? 'Test ended' : supervisor.active ? 'Active test' : 'Test access'}</b>
              </div>
              <div className={styles.price}>
                ₹0 <small>· No charge or auto-renewal</small>
              </div>
              <ul>
                <li>
                  <Users /> Up to 1,000 active customers
                </li>
                <li>
                  <ScanLine /> 50 digital QR stickers, ready to scan
                </li>
                <li>
                  <CalendarCheck2 />{' '}
                  {supervisor.expires
                    ? 'Access ends ' +
                      new Date(supervisor.expires).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })
                    : 'One year from activation'}
                </li>
              </ul>
              {ended ? (
                <p>This test has ended. Starting again requires a new review.</p>
              ) : (
                <button disabled={busy} className="rd-cta" onClick={enter}>
                  {busy ? 'Opening…' : supervisor.started ? 'Open test workspace' : 'Create test workspace'}
                  <ArrowRight size={18} />
                </button>
              )}
              <p className={styles.note}>
                Use sample customers. If you publish a shop number, anyone with an active QR link can see
                it. WhatsApp links open real drafts. No physical stickers will be shipped.
              </p>
              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}
            </section>
            {others.length > 0 && (
              <div className={styles.others}>
                <h2>Your regular workspaces</h2>
                {others.map((b) => (
                  <button type="button" disabled={busy} key={b.id} onClick={() => open(b.id, '/dashboard')}>
                    <Store size={19} />
                    <span>{b.name}</span>
                    <ArrowRight size={17} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
