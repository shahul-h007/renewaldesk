'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowDown, CheckCircle2, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PlanPicker } from '@/components/PlanPicker';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth-context';
import { FREE_TRIAL_DURATION_DAYS, FREE_TRIAL_MAX_CUSTOMERS, TrialInfo, getPlanById } from '@/lib/billing/plans';
import { CustomerCapacityUsage } from '@/lib/billing/types';
import { formatINR } from '@/lib/format';
import { Checkout } from './Checkout';

interface BillingData {
  role: 'owner' | 'manager' | 'staff';
  trial: TrialInfo;
  usage: CustomerCapacityUsage & { currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean };
  subscription: { lifetime_slot_number?: number } | null;
  paymentsConfigured: boolean;
  lifetimeSlotsTotal: number;
  lifetimeSlotsClaimed: number;
}

function dateLabel(date: string) {
  return new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function CurrentPlan({ data, busy, startTrial, cancel }: {
  data: BillingData;
  busy: boolean;
  startTrial: () => void;
  cancel: () => void;
}) {
  const { trial, usage, role, subscription } = data;
  const plan = getPlanById(usage.planId);
  const isOwner = role === 'owner';
  const paused = plan && usage.status !== 'active';
  const recurring = plan && !plan.isLifetime && !paused;
  const slot = subscription?.lifetime_slot_number;
  const percentage = Math.min(100, Math.round(usage.activeCount / Math.max(1, usage.maxCapacity) * 100));
  const status = paused ? 'Inactive' : plan ? (usage.cancelAtPeriodEnd ? 'Ending' : 'Active') : trial.countdownLabel;

  function description() {
    if (paused) return 'New work is paused. Contact support to review your subscription before paying again.';
    if (plan?.isLifetime) return `₹${formatINR(plan.priceINR)} once · No recurring fees${slot ? ' · Seat #' + slot : ''}`;
    if (plan) {
      const end = usage.currentPeriodEnd && dateLabel(usage.currentPeriodEnd);
      const renewal = usage.cancelAtPeriodEnd ? `Access ends ${end || 'after this billing cycle'}`
        : end ? `Renews on ${end}` : plan.interval === 'yearly' ? 'Renews annually' : 'Renews monthly';
      return `₹${formatINR(plan.priceINR)}/${plan.interval === 'yearly' ? 'year' : 'month'} · ${renewal}`;
    }
    if (trial.isNotStarted) return `Try RenewalDesk with ${FREE_TRIAL_MAX_CUSTOMERS} active customers. No card required.`;
    if (trial.isExpired) return 'Your records are safe. Choose a plan to add or import customers again.';
    return `Ends ${trial.expiresAt ? dateLabel(trial.expiresAt) : 'soon'} · No automatic charge`;
  }

  return (
    <section aria-label="Current plan" className="grid gap-5 lg:grid-cols-2 lg:items-center">
      <div>
        <div className="text-xs font-bold text-slate-600">Current plan</div>
        <div className="flex flex-wrap items-center gap-2.5 my-1.5">
          <h2 className="font-bold text-2xl">{plan?.name || `${FREE_TRIAL_DURATION_DAYS}-day free trial`}</h2>
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${paused || trial.isExpired || usage.cancelAtPeriodEnd
            ? 'bg-orange-50 text-orange-800' : trial.isNotStarted ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-800'}`}>
            {status}
          </span>
        </div>
        <p className="text-sm text-slate-600">{description()}</p>
        {recurring && isOwner && !usage.cancelAtPeriodEnd && (
          <button className="text-sm text-red-700 underline underline-offset-4 min-h-11" disabled={busy} onClick={cancel}>
            Cancel subscription
          </button>
        )}
      </div>
      {!plan && trial.isNotStarted ? (
        <div className="lg:text-right">
          {isOwner ? (
            <button className="rd-cta" disabled={busy} onClick={startTrial}>
              Start {FREE_TRIAL_DURATION_DAYS}-Day Free Trial
            </button>
          ) : <p className="text-sm">Ask the workspace owner to start the trial.</p>}
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between flex-wrap gap-2 text-sm font-bold">
            <span className="inline-flex gap-2 items-center"><Users size={17} />Active customers</span>
            <span>{formatINR(usage.activeCount)} / {formatINR(usage.maxCapacity)}</span>
          </div>
          <div role="progressbar" aria-label="Customer capacity used" aria-valuenow={percentage}
            className="my-3 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full ${usage.isAtCapacity ? 'bg-orange-500' : 'bg-blue-600'}`}
              style={{ width: percentage + '%' }} />
          </div>
          <p className="text-sm text-slate-600">
            {paused || trial.isExpired ? 'New customers paused' : usage.isAtCapacity ? 'Limit reached. Archive customers or upgrade.'
              : `${formatINR(usage.remainingCapacity)} spots left`} · {formatINR(usage.archivedCount)} archived
          </p>
        </div>
      )}
    </section>
  );
}

function BillingWorkspace({ businessId }: { businessId?: string }) {
  const requestedId = useSearchParams().get('plan');
  const [data, setData] = useState<BillingData>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!businessId) return;
    setLoading(true);
    try {
      const res = await fetch('/api/billing/usage?businessId=' + encodeURIComponent(businessId), {
        signal, cache: 'no-store',
      });
      if (!res.ok) throw new Error('Billing unavailable');
      const result = await res.json();
      if (!signal?.aborted) setData(result.usage && result.trial ? result : undefined);
    } catch {
      if (!signal?.aborted) setData(undefined);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  async function update(action: 'trial/start' | 'cancel') {
    setConfirmCancel(false);
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/billing/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Could not update your plan.');
      toast.success(action === 'cancel' ? 'Cancellation scheduled.' : 'Your free trial has started.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your plan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="bg-white border rounded-2xl p-5 sm:p-6">
        {!businessId ? <p>Connect a business account to manage billing.</p>
          : loading ? <div className="animate-pulse min-h-24" role="status">Loading your current plan…</div>
          : !data ? (
            <div role="alert" className="flex items-center flex-wrap justify-between gap-3">
              <p>We couldn’t load your plan. You can still compare prices below.</p>
              <button className="rd-cta" onClick={() => refresh()}>Try again</button>
            </div>
          ) : (
            <CurrentPlan data={data} busy={busy} startTrial={() => update('trial/start')} cancel={() => setConfirmCancel(true)} />
          )}
        {error && <p role="alert" className="text-red-700 mt-3">{error}</p>}
      </div>

      <PlanPicker currentId={data?.usage.planId} requestedId={requestedId} busy={busy}>
        {plan => {
          if (loading && businessId) return <button disabled className="rd-cta">Checking your plan…</button>;
          if (!data) return <p>Load your account details above to check out.</p>;
          if (plan.id === data.usage.planId && data.usage.status==='active') return <div className="flex justify-center items-center gap-2 font-bold text-green-800"><CheckCircle2 size={18} />Current plan</div>;
          if (data.role !== 'owner' && data.role !== 'manager') return <p>Ask an owner or manager to change plans.</p>;
          if (plan.maxActiveCustomers < data.usage.activeCount) return <p>Your workspace has {formatINR(data.usage.activeCount)} active customers. Contact support before switching.</p>;
          const current = getPlanById(data.usage.planId);
          if (current) {
            // Checkout creates a new purchase. It cannot modify an existing mandate.
            return <div className="text-sm">
              <p className="mb-3">{current.isLifetime
                ? 'Contact support before replacing your lifetime access with a recurring plan.'
                : 'Contact support to switch plans without starting a second subscription.'}</p>
              <a className="rd-cta" href={`mailto:shahulhmd.connect@gmail.com?subject=RenewalDesk%20plan%20change%20to%20${encodeURIComponent(plan.name)}`}>Request plan change</a>
            </div>;
          }
          if (!data.paymentsConfigured) return <p>Online payments are paused. You can still use your trial or contact support.</p>;
          return <Checkout key={plan.id} plan={plan} busy={busy} setBusy={setBusy} onVerified={async () => {
            toast.success(`Payment confirmed for ${plan.name}.`);
            await refresh();
          }} />;
        }}
      </PlanPicker>

      <Modal isOpen={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel subscription?"
        footer={<div className="flex flex-wrap justify-end gap-2">
          <button className="rd-quiet" onClick={() => setConfirmCancel(false)}>Keep subscription</button>
          <button className="rd-cta !bg-red-700" disabled={busy} onClick={() => update('cancel')}>Confirm cancellation</button>
        </div>}>
        Your workspace will keep its current capacity until the end of this billing period.
      </Modal>
    </>
  );
}

export default function BillingPage() {
  const { user, business } = useAuth();
  return (
    <AppShell title="Billing" headerActions={<a className="rd-quiet rd-compare" href="#plans">Billing options <ArrowDown size={16} /></a>}>
      <Suspense fallback={<p role="status">Opening billing…</p>}>
        <BillingWorkspace key={user?.id + ':' + business?.id} businessId={business?.id} />
      </Suspense>
    </AppShell>
  );
}
