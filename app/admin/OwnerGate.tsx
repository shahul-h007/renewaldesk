'use client';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import Console from './Console';

type Gate = { state: 'ready' | 'challenge' | 'enrol'; seconds?: number; factor?: string };
export function OwnerGate({ initial, user }: { initial: Gate; user: string }) {
  const [locked, setLocked] = useState(false);
  const [factor, setFactor] = useState(initial.factor || '');
  const [uri, setUri] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const client = createClient();
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || session?.user.id !== user) setLocked(true);
    });
    const expire = Date.now() + (initial.seconds || 0) * 1000;
    const check = () => {
      if (initial.state === 'ready' && Date.now() >= expire) setLocked(true);
    };
    const timer = setInterval(check, 1000);
    const hide = () => setLocked(true);
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) setLocked(true);
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    document.addEventListener('visibilitychange', check);
    return () => {
      data.subscription.unsubscribe();
      clearInterval(timer);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      document.removeEventListener('visibilitychange', check);
    };
  }, [initial, user]);
  async function verify() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const mfa = createClient().auth.mfa;
      if (!factor) {
        const list = await mfa.listFactors();
        if (list.error) throw list.error;
        if (list.data.totp.length) {
          setFactor(list.data.totp[0].id);
          setPending(true);
          return;
        }
        const r = await mfa.enroll({
          factorType: 'totp',
          issuer: 'RenewalDesk',
          friendlyName: 'Owner ' + crypto.randomUUID().slice(0, 6),
        });
        if (r.error) throw r.error;
        setFactor(r.data.id);
        setUri(r.data.totp.uri);
        return;
      }
      const r = await mfa.challengeAndVerify({ factorId: factor, code });
      setCode('');
      if (r.error) throw r.error;
      setUri('');
      if (initial.state === 'enrol') setPending(true);
      else window.location.replace('/admin');
    } catch {
      setMessage('Verification was not completed. Check your authenticator and try again.');
    } finally {
      setBusy(false);
    }
  }
  if (!locked && initial.state === 'ready') return <Console lock={() => setLocked(true)} />;
  return (
    <main className="ops gate">
      <section className="panel">
        <ShieldCheck size={32} />
        <div className="kicker">RenewalDesk · Owner access</div>
        <h1>
          {locked
            ? 'Console locked'
            : pending
              ? 'Approval pending'
              : initial.state === 'enrol'
                ? 'Connect an authenticator'
                : 'Verify your identity'}
        </h1>
        {locked ? (
          <p>Reload to check your sign-in and two-step verification again.</p>
        ) : pending ? (
          <>
            <p>
              Confirm this factor ID privately with the database operator. Enrolment alone grants no
              platform access.
            </p>
            <code>{factor}</code>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            {!factor ? (
              <p>
                Set up a time-based code generator. A separate approval is required before you can open
                Admin.
              </p>
            ) : (
              <>
                {uri && (
                  <>
                    <p>Scan with your authenticator. Never share or save this QR code.</p>
                    <QRCodeSVG size={200} marginSize={4} value={uri} />
                  </>
                )}
                <label>
                  Six-digit authenticator code
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
              </>
            )}
            <button className="primary" disabled={busy}>
              {busy ? 'Verifying…' : factor ? 'Verify code' : 'Set up authenticator'}
            </button>
            {message && <p role="alert">{message}</p>}
          </form>
        )}
        {(locked || pending) && (
          <button className="primary" onClick={() => window.location.reload()}>
            Check access
          </button>
        )}
        <a href="/dashboard">Back to workspace</a>
      </section>
    </main>
  );
}
