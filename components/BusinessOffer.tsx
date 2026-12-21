'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Package, ScanLine, ArrowRight } from 'lucide-react';
import { businessCapacity, businessOffer, compareYear, packSize } from '@/lib/billing/pilot-offer';
import { formatINR } from '@/lib/format';
import { packPrice } from '@/lib/smarttags';
import s from './BusinessOffer.module.css';

export function BusinessOffer() {
  const [annual, setAnnual] = useState(true);
  const [packs, setPacks] = useState(1);
  const [first, setFirst] = useState(true);
  const costs = compareYear(packs, first);
  const charged = annual ? costs.extra : packs;
  const software = annual
    ? businessOffer.business_v2_annual.price
    : businessOffer.business_v2_monthly.price * 12;
  return (
    <section id="plans" className={s.layout} aria-label="Compare Business prices">
      <div className={s.column}>
        <div>
          <h2>One Business plan</h2>
          <p>Up to {formatINR(businessCapacity)} active customers per shop.</p>
        </div>
        <fieldset className={s.choices}>
          <legend>Choose how to pay</legend>
          {([false, true] as const).map((year) => {
            const offer = year ? businessOffer.business_v2_annual : businessOffer.business_v2_monthly;
            return (
              <label key={offer.name} className={s.choice} data-selected={year === annual}>
                <input
                  type="radio"
                  name="payment-period"
                  checked={year === annual}
                  onChange={() => setAnnual(year)}
                />
                <span>
                  <strong>{year ? 'Annual' : 'Monthly'}</strong>
                  <small>
                    {year
                      ? 'First 50 stickers included once per eligible shop'
                      : 'Buy packs when you need them'}
                  </small>
                </span>
                <b>
                  ₹{formatINR(offer.price)}
                  <small>per {year ? 'year' : 'month'}</small>
                </b>
              </label>
            );
          })}
        </fieldset>
        <ul>
          {[
            'Recurring service schedules and reminders',
            'WhatsApp drafts you review before sending',
            'SmartTag registration and service requests',
          ].map((t) => (
            <li key={t}>
              <Check size={17} />
              {t}
            </li>
          ))}
        </ul>
        <Link className={s.demo} href="/demo/smarttags">
          <ScanLine size={19} />
          Try a sample sticker <ArrowRight size={16} />
        </Link>
      </div>
      <div className={s.panel}>
        <h2>Estimate a full year</h2>
        <p>
          <Package size={17} /> ₹{packPrice} per extra pack of {packSize}
        </p>
        <label className={s.field}>
          Stickers needed this year
          <select value={packs} onChange={(e) => setPacks(Number(e.target.value))}>
            {Array.from({ length: 21 }, (_, n) => (
              <option key={n} value={n}>
                {n === 0
                  ? 'No stickers'
                  : formatINR(n * packSize) + ' stickers · ' + n + (n === 1 ? ' pack' : ' packs')}
              </option>
            ))}
          </select>
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />
          Eligible for the first annual pack
        </label>
        <div aria-live="polite" aria-atomic="true" className={s.total}>
          <div>
            <span>{annual ? 'Annual payment' : '12 monthly payments'}</span>
            <b>₹{formatINR(software)}</b>
          </div>
          <div>
            <span>
              {charged} paid {charged === 1 ? 'pack' : 'packs'}
            </span>
            <b>₹{formatINR(charged * packPrice)}</b>
          </div>
          <div>
            <span>Yearly total</span>
            <strong>₹{formatINR(annual ? costs.annual : costs.monthly)}</strong>
          </div>
          <p>Annual saves ₹{formatINR(costs.difference)} over 12 monthly payments with this selection.</p>
        </div>
        <small>
          Private preview only. No payment or order is placed. The included pack does not repeat on renewal.
        </small>
      </div>
    </section>
  );
}
