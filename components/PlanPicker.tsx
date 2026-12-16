'use client';

import { ReactNode, useState } from 'react';
import { Check, ChevronDown, Sparkles } from 'lucide-react';
import { BillingPlan, PLANS, PLANS_LIST, FOUNDING_LIFETIME_MAX_SLOTS } from '@/lib/billing/plans';
import { formatINR } from '@/lib/format';
import s from './PlanPicker.module.css';

interface PlanPickerProps {
  currentId?: string;
  requestedId?: string | null;
  soldOut?: boolean;
  busy?: boolean;
  children: (plan: BillingPlan) => ReactNode;
}

const features = [
  'WhatsApp reminders', 'Recurring service schedules',
  'Multiple appliances per customer', 'Excel and CSV imports',
];

export function PlanPicker({ currentId, requestedId, soldOut, busy, children }: PlanPickerProps) {
  const [choice, setChoice] = useState<BillingPlan>();
  const selected = choice ?? PLANS_LIST.find(plan => plan.id === requestedId)
    ?? PLANS_LIST.find(plan => plan.id === currentId) ?? PLANS.business;

  return (
    <section id="plans" aria-labelledby="plans-heading" className={s.plans}>
      <h2 id="plans-heading">Compare plans</h2>
      <p>Every plan includes all features. Choose how many active customers you need.</p>
      <div className={s.layout}>
        <fieldset className={s.choices} disabled={busy}>
          <legend className="sr-only">Choose a plan</legend>
          {PLANS_LIST.map(plan => {
            const current = plan.id === currentId;
            const limit = formatINR(plan.maxActiveCustomers);
            return (
              <label key={plan.id} className={s.row} data-selected={selected.id === plan.id}>
                <input type="radio" name="plan" value={plan.id} checked={selected.id === plan.id}
                  onChange={() => setChoice(plan)} />
                <span>
                  <span className={s.name}>
                    {plan.name}
                    {current ? <small>Current</small> : plan.isLifetime && soldOut ? <small>Sold out</small>
                      : plan.isRecommended && <small><Sparkles size={12} aria-hidden />Recommended</small>}
                  </span>
                  <span className={s.limit}>{limit} active customers</span>
                </span>
                <span className={s.rate}>
                  ₹{formatINR(plan.priceINR)}<span>{plan.isLifetime ? 'once' : '/ month'}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className={s.summary}>
          <div className={s.price} aria-live="polite" aria-atomic="true">
            <h3>{selected.name}</h3>
            <div><strong>₹{formatINR(selected.priceINR)}</strong> {selected.isLifetime ? 'one time' : '/ month'}</div>
            <p>Up to {formatINR(selected.maxActiveCustomers)} active customers</p>
          </div>
          <div className={s.details}>
            <ul>
              {features.map(feature => <li key={feature}><Check size={16} aria-hidden />{feature}</li>)}
            </ul>
            <p>{selected.isLifetime
              ? `No recurring fees while RenewalDesk operates. Limited to the first ${FOUNDING_LIFETIME_MAX_SLOTS} purchases.`
              : 'Renews automatically each month. You can cancel in Billing.'}</p>
            {children(selected)}
          </div>
        </div>
      </div>
      <div className={s.help}>
        <details>
          <summary>Which customers count toward my limit?<ChevronDown size={18} aria-hidden /></summary>
          <p>Only active customers count, even if they have several appliances. Archive inactive customers to free up space and keep their history.</p>
        </details>
        <details>
          <summary>How do cancellations and refunds work?<ChevronDown size={18} aria-hidden /></summary>
          <p>The workspace owner can cancel a monthly subscription in Billing. Access continues until the paid period ends. Partially used months are generally non-refundable. <a href="mailto:shahulhmd.connect@gmail.com">Contact support</a> for help.</p>
        </details>
        <details>
          <summary>What does Founding Lifetime cover?<ChevronDown size={18} aria-hidden /></summary>
          <p>Pay ₹{formatINR(PLANS.founding_lifetime.priceINR)} once for up to {PLANS.founding_lifetime.maxActiveCustomers} active customers in one workspace. Access lasts as long as RenewalDesk operates. Availability is limited to {FOUNDING_LIFETIME_MAX_SLOTS} purchases.</p>
        </details>
      </div>
    </section>
  );
}
