'use client';

import { ReactNode, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, ScanLine } from 'lucide-react';
import { BillingPlan, PLANS_LIST, offeredPlan } from '@/lib/billing/plans';
import { formatINR } from '@/lib/format';
import { packPrice } from '@/lib/smarttags';
import s from './PlanPicker.module.css';

interface PlanPickerProps {
  currentId?: string;
  requestedId?: string | null;
  busy?: boolean;
  children: (plan: BillingPlan) => ReactNode;
}

const features = [
  'Multiple appliances per customer',
  'Recurring service schedules',
  'Editable WhatsApp reminders',
  'CSV imports and service history',
  'SmartTag inventory and service requests',
];

export function PlanPicker({ currentId, requestedId, busy, children }: PlanPickerProps) {
  const [choice, setChoice] = useState<BillingPlan>();
  const selected = choice ?? offeredPlan(requestedId) ?? offeredPlan(currentId) ?? PLANS_LIST[0];
  const annual = selected.interval === 'yearly';
  return (
    <section id="plans" aria-labelledby="plans-heading" className={s.plans}>
      <h2 id="plans-heading">Choose how to pay</h2>
      <p>One Business plan. The same tools with either billing period.</p>
      <div className={s.layout}>
        <div>
          <fieldset className={s.choices} disabled={busy}>
            <legend className="sr-only">Billing period</legend>
            {PLANS_LIST.map((plan) => {
              const yearly = plan.interval === 'yearly';
              return (
                <label key={plan.id} className={s.row} data-selected={selected.id === plan.id}>
                  <input
                    type="radio"
                    name="plan"
                    checked={selected.id === plan.id}
                    onChange={() => setChoice(plan)}
                    value={plan.id}
                  />
                  <span>
                    <span className={s.name}>
                      {yearly ? 'Annual' : 'Monthly'}
                      {currentId === plan.id ? <small>Current</small> : yearly && <small>Save ₹598</small>}
                    </span>
                    <span className={s.limit}>
                      {yearly ? 'First 50 stickers included' : 'Stickers sold separately'}
                    </span>
                  </span>
                  <span className={s.rate}>
                    ₹{formatINR(plan.priceINR)}
                    <span>/ {yearly ? 'year' : 'month'}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className={s.pack}>
            <ScanLine size={26} />
            <h3>SmartTag stickers</h3>
            <p>
              Link a QR sticker to each appliance. Customers can request a visit without creating an
              account.
            </p>
            <b>₹{packPrice} per pack of 50</b>
            <p>Order separately in SmartTags. We confirm delivery and any charges before dispatch.</p>
            <Link href="/demo/smarttags">Try a sample sticker →</Link>
          </div>
        </div>
        <div className={s.summary}>
          <div className={s.price} aria-live="polite" aria-atomic="true">
            <h3>{selected.name}</h3>
            <div>
              <strong>₹{formatINR(selected.priceINR)}</strong> / {annual ? 'year' : 'month'}
            </div>
            <p>Up to {formatINR(selected.maxActiveCustomers)} active customers</p>
          </div>
          <div className={s.details}>
            <ul>
              {features.map((feature) => (
                <li key={feature}>
                  <Check size={16} aria-hidden />
                  {feature}
                </li>
              ))}
            </ul>
            <p>
              {selected.description} Renews {annual ? 'annually' : 'monthly'} after payment approval. Cancel
              in Billing.
            </p>
            {children(selected)}
          </div>
        </div>
      </div>
      <div className={s.help}>
        <details>
          <summary>
            Do I need stickers to use RenewalDesk?
            <ChevronDown size={18} />
          </summary>
          <p>
            No. Track visits and prepare reminders without stickers. Annual members can claim one welcome
            pack per shop. Annual renewals do not include another pack.
          </p>
        </details>
        <details>
          <summary>
            Which customers count?
            <ChevronDown size={18} />
          </summary>
          <p>
            Each active customer counts once, even with several machines. Archived customers keep their
            history.
          </p>
        </details>
        <details>
          <summary>
            What happens to my existing plan?
            <ChevronDown size={18} />
          </summary>
          <p>
            Existing monthly and lifetime customers keep their original limits and prices. Contact support
            before changing plans.
          </p>
        </details>
        <details>
          <summary>
            What happens when I cancel?
            <ChevronDown size={18} />
          </summary>
          <p>
            Access continues to the paid end date. Sticker pages then show only published contact options.
            You can pause public pages at any time.{' '}
            <a href="mailto:shahulhmd.connect@gmail.com">Contact support</a> for billing help.
          </p>
        </details>
      </div>
    </section>
  );
}
