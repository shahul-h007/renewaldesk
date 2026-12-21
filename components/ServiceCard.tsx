'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Phone, MessageCircle, Send, ScanLine, Clock3 } from 'lucide-react';
import { type PublicShop, type Submission, requestFields, issues, times } from '@/lib/smarttags';
import s from './Tags.module.css';

type Props = { shop: PublicShop } & (
  | { token: string; onSample?: never }
  | { token?: never; onSample: (data: Pick<Submission, 'issue' | 'time'>) => void }
);

function History({ token }: { token?: string }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [dates, setDates] = useState<{ visits: string[]; next: string | null }>();
  const close = () => {
    setOpen(false);
    setDates(undefined);
    setError('');
  };
  useEffect(() => {
    if (!dates) return;
    const timer = setTimeout(close, 120000);
    window.addEventListener('pagehide', close);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', close);
    };
  }, [dates]);
  if (!open)
    return (
      <button className={s.link} onClick={() => setOpen(true)}>
        View service dates
      </button>
    );
  const pretty = (date: string) =>
    new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { dateStyle: 'medium' });
  async function unlock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const code = String(new FormData(e.currentTarget).get('code')).trim().toUpperCase();
    try {
      if (!token) {
        if (code === 'DEMO') setDates({ visits: ['2027-01-03', '2026-07-03'], next: '2027-07-03' });
        else setError('Use DEMO for this example.');
        return;
      }
      const res = await fetch('/api/tags/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, code }),
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        setError('Code unavailable or expired. Ask the shop for a new code.');
        return;
      }
      setDates(await res.json());
    } catch {
      setError('Could not check the code. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.notice}>
      {dates ? (
        <div role="status">
          <b>Next check · {dates.next ? pretty(dates.next) : 'No date set'}</b>
          <p>Recent visits</p>
          {dates.visits.length
            ? dates.visits.map((d, i) => <div key={i}>{pretty(d)}</div>)
            : 'No visits recorded.'}
          <small>This view closes in two minutes.</small>
        </div>
      ) : (
        <form className={s.stack} onSubmit={unlock}>
          <small>
            {token
              ? 'Ask the shop to send a 10-minute code to the number on file.'
              : 'Use DEMO as your sample code.'}
          </small>
          <label>
            One-time code
            <input required autoComplete="one-time-code" maxLength={12} name="code" />
          </label>
          {error && (
            <p role="alert" className={s.error}>
              {error}
            </p>
          )}
          <button className={s.alt} disabled={busy}>
            {busy ? 'Checking…' : 'Check code'}
          </button>
        </form>
      )}
      <button className={s.back} disabled={busy} onClick={close}>
        Close private view
      </button>
    </div>
  );
}

export function ServiceCard({ shop, token, onSample }: Props) {
  const [form, setForm] = useState(false),
    [error, setError] = useState(''),
    [ref, setRef] = useState(''),
    [busy, setBusy] = useState(false);
  const [sample, setSample] = useState('');
  const key = useRef('');
  const draft = 'Hi ' + shop.shop + ', I need service for ' + shop.code + '.';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      if (onSample) {
        const issue = issues.find((value) => value === data.issue);
        const time = times.find((value) => value === data.time);
        if (!issue || !time || data.consent !== 'on') {
          setError('Choose an issue and time, then confirm the practice request.');
          return;
        }
        onSample({ issue, time });
        setRef('SAMPLE24');
        return;
      }
      key.current ||= crypto.randomUUID();
      const fields = requestFields({ ...data, consent: data.consent === 'on', key: key.current });
      if (!fields) {
        setError('Enter a valid Indian mobile number and allow the shop to call you.');
        return;
      }
      const res = await fetch('/api/tags/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, token }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        setError(
          res.status === 429
            ? 'Too many requests. Please call the shop or try again later.'
            : res.status === 404
              ? 'This tag is no longer accepting requests. Please call the shop.'
              : 'Couldn’t send this request. Try again or call the shop.',
        );
        return;
      }
      const { reference } = await res.json();
      if (!reference) throw new Error();
      setRef(reference);
    } catch {
      setError('No confirmation yet. Check your connection and retry the same request.');
    } finally {
      setBusy(false);
    }
  }
  const Heading = onSample ? 'h2' : 'h1';
  return (
    <section className={s.phone} aria-label="Customer service page">
      <header>
        <div className={s.eyebrow}>
          <ScanLine size={18} /> {onSample ? 'Sample SmartTag' : 'Service desk'}
        </div>
        <Heading>{shop.shop}</Heading>
        <span className={s.serial}>{shop.code}</span>
      </header>
      <div className={s.body}>
        {ref ? (
          <div role="status" className={s.stack}>
            <CheckCircle2 size={34} color="#087558" />
            <h3>Request received</h3>
            <p>
              Reference <strong>{ref}</strong>
            </p>
            <p>
              <Clock3 size={16} className="inline" /> Waiting for the shop to confirm a visit.
            </p>
          </div>
        ) : form ? (
          <form onSubmit={submit} className={s.stack}>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                setForm(false);
              }}
              className={s.back}
            >
              <ArrowLeft size={17} /> Contact options
            </button>
            <label>
              What do you need?
              <select name="issue">
                {issues.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
            {onSample ? (
              <small>Practice request · No phone number needed</small>
            ) : (
              <label>
                Callback number
                <input
                  type="tel"
                  maxLength={20}
                  required
                  name="phone"
                  autoComplete="tel"
                  placeholder="10-digit mobile number"
                />
              </label>
            )}
            <label>
              Best time for a call
              <select name="time">
                {times.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className={s.check}>
              <input required type="checkbox" name="consent" />{' '}
              {onSample
                ? 'Simulate permission to call.'
                : 'I agree to share this number and request with the shop for a service call.'}
            </label>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
            <button className={s.main} disabled={busy}>
              <Send size={17} />
              {busy ? 'Sending…' : onSample ? 'Send sample request' : 'Send request'}
            </button>
          </form>
        ) : (
          <div className={s.stack}>
            <h3>How can we help?</h3>
            {shop.canRequest ? (
              <button
                className={s.main}
                onClick={() => {
                  setForm(true);
                  setSample('');
                }}
              >
                Request service
              </button>
            ) : (
              <p>Contact the shop directly for service.</p>
            )}
            {onSample ? (
              <>
                <button
                  className={s.alt}
                  onClick={() => setSample('Demo call only. No number was dialled.')}
                >
                  <Phone size={18} />
                  Call the shop
                </button>
                <button className={s.alt} onClick={() => setSample('WhatsApp preview · ' + draft)}>
                  <MessageCircle size={18} />
                  WhatsApp the shop
                </button>
                {sample && <p role="status">{sample}</p>}
              </>
            ) : (
              <>
                <a className={s.alt} href={'tel:+91' + shop.phone}>
                  <Phone size={17} /> +91 {shop.phone}
                </a>
                <a
                  className={s.alt}
                  referrerPolicy="no-referrer"
                  href={
                    'https://api.whatsapp.com/send?phone=91' +
                    shop.phone +
                    '&text=' +
                    encodeURIComponent(draft)
                  }
                >
                  <MessageCircle size={18} /> WhatsApp the shop
                </a>
              </>
            )}
          </div>
        )}
        {!form && !ref && shop.canRequest && <History token={token} />}
        <div className={s.caption}>
          {onSample ? 'Practice only · No messages leave this demo' : 'Powered by RenewalDesk'}
        </div>
      </div>
    </section>
  );
}
