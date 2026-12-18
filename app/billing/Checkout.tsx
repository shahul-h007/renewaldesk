'use client';

import { useState } from 'react';
import Script from 'next/script';
import { LockKeyhole } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { buildRazorpayCheckoutOptions } from '@/lib/billing/checkout-options';
import { BillingPlan } from '@/lib/billing/plans';

declare global {
  interface Window {
    Razorpay?: new (options: ReturnType<typeof buildRazorpayCheckoutOptions>) => {
      open(): void;
      on(event: 'payment.failed', handler: (response: { error?: { description?: string } }) => void): void;
    };
  }
}

interface CheckoutProps {
  plan: BillingPlan;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onVerified: () => Promise<void>;
}

export function Checkout({ plan, busy, setBusy, onVerified }: CheckoutProps) {
  const { user, business } = useAuth();
  const [sdk, setSdk] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<object>();
  const [verifying, setVerifying] = useState(false);

  async function verify(payload: object) {
    setVerifying(true);
    setError('');
    try {
      const res = await fetch('/api/billing/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if(res.status===202 && result.pending){
        setRetry(payload);
        return;
      }
      if (!res.ok || !result.success) throw new Error('Verification pending');
      setRetry(undefined);
      await onVerified();
      setBusy(false);
    } catch {
      // Keep the original payment and lock further purchases until it is verified.
      setRetry(payload);
    } finally {
      setVerifying(false);
    }
  }

  async function checkout() {
    if (!business || !user || !window.Razorpay || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId: business.id, planId: plan.id }),
      });
      const session = await res.json();
      if (!res.ok || session.error) throw new Error(session.error || 'Unable to start checkout.');
      let paid = false;
      const options = buildRazorpayCheckoutOptions({
        session, plan,
        customer: {
          businessId: business.id, businessName: business.name,
          businessPhone: business.phone, userEmail: user.email,
        },
        onSuccess: payload => {
          paid = true;
          return verify(payload);
        },
        onDismiss: () => { if (!paid) setBusy(false); },
      });
      const payment = new window.Razorpay(options);
      payment.on('payment.failed', response => {
        setError(response.error?.description || 'Payment failed. Please try again.');
      });
      payment.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open checkout.');
      setBusy(false);
    }
  }

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive"
        onReady={() => setSdk(window.Razorpay ? 'ready' : 'failed')} onError={() => setSdk('failed')} />
      {error && <div role="alert" className="text-red-700 text-sm mb-3">{error}</div>}
      {retry ? (
        <>
          <div role="alert" className="mb-3 text-sm">We couldn’t confirm your payment yet. Retry verification without paying again.</div>
          <button className="rd-cta" disabled={verifying} onClick={() => verify(retry)}>
            {verifying ? 'Verifying payment…' : 'Retry verification'}
          </button>
        </>
      ) : sdk === 'failed' ? (
        <div role="alert" className="text-sm">Checkout couldn’t load. Check your connection and reload this page.</div>
      ) : (
        <button className="rd-cta" disabled={busy || sdk !== 'ready'} onClick={checkout}>
          <LockKeyhole size={16} />
          {verifying ? 'Verifying payment…' : busy || sdk === 'loading' ? 'Preparing checkout…' : 'Continue to checkout'}
        </button>
      )}
    </>
  );
}
