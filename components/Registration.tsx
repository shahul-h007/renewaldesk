'use client';
import { useState } from 'react';
import { mobile } from '@/lib/smarttags';
import s from './Tags.module.css';

export function Registration({ token, shop, code }: { token: string; shop: string; code: string }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  return (
    <section className={s.phone}>
      <header>
        <div className={s.eyebrow}>Appliance registration</div>
        <h1>{shop}</h1>
        <span>{code}</span>
      </header>
      <div className={s.body}>
        {done ? (
          <div role="status">
            <h2>Sent for review</h2>
            <p>
              The shop will confirm your details before activating this sticker. You can close this page.
            </p>
          </div>
        ) : (
          <form
            className={s.stack}
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const fields = new FormData(e.currentTarget);
              const phone = mobile(fields.get('phone'));
              if (!phone) {
                setError('Check your Indian mobile number.');
                return;
              }
              setBusy(true);
              setError('');
              try {
                const res = await fetch('/api/tags/register', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    token,
                    code: String(fields.get('code')).trim().toUpperCase(),
                    name: fields.get('name'),
                    phone,
                    appliance: fields.get('appliance'),
                    consent: fields.get('consent') === 'on',
                  }),
                  signal: AbortSignal.timeout(12000),
                });
                if (res.ok) setDone(true);
                else setError('Check your details or ask the shop for a fresh invitation.');
              } catch {
                setError('No confirmation yet. Check with the shop before trying again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Setup code from the shop
              <input name="code" required minLength={12} maxLength={12} autoComplete="one-time-code" />
            </label>
            <label>
              Your name
              <input name="name" required minLength={2} maxLength={60} />
            </label>
            <label>
              Mobile number
              <input type="tel" name="phone" required maxLength={20} />
            </label>
            <label>
              Appliance
              <input
                name="appliance"
                required
                minLength={2}
                maxLength={80}
                placeholder="Kitchen water purifier"
              />
            </label>
            <label className={s.check}>
              <input type="checkbox" required name="consent" />
              Share these details with the shop for verification and service.
            </label>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
            <button className={s.main} disabled={busy}>
              {busy ? 'Sending…' : 'Submit for shop approval'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
