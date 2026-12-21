'use client';
import { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ScanLine,
  CheckCircle2,
  RotateCcw,
  PackageOpen,
  Inbox,
  CalendarCheck2,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { QRCodeSVG } from 'qrcode.react';
import { PublicHeader } from '@/components/PublicHeader';
import { ServiceCard } from '@/components/ServiceCard';
import { type Submission } from '@/lib/smarttags';
import s from '@/components/Tags.module.css';

const machines = ['Kitchen purifier', 'Upstairs purifier'];
const sample = { shop: 'Aqua Care · Kochi', phone: '', code: 'RD-02AE0427', canRequest: true };
const scenes = [
  [
    'Shop owner',
    'One sticker, one machine.',
    'Asha has two water purifiers. Choose the one you serviced and attach a blank sticker from your pack.',
  ],
  [
    'In Asha’s home',
    'The filter starts leaking.',
    'Asha needs help before the next check. She can scan the sticker instead of looking for a phone number.',
  ],
  [
    'Customer',
    'Asha opens your service page.',
    'Try a service request. Anyone scanning sees the shop contact and sticker code. Only Asha can unlock her service dates with a code from the shop.',
  ],
  [
    'Shop inbox',
    'The request reaches your shop.',
    'You can see which machine needs help. Asha suggests a time for a callback. Confirm the visit with her first.',
  ],
  [
    'Shop owner',
    'Saturday is booked.',
    'On Saturday you fix the leak and change the filter. Finish this sample visit to see how RenewalDesk remembers the next one.',
  ],
  [
    'Follow-up',
    'You know when to call again.',
    'In six months, Asha will appear on your follow-up list. Review the reminder and send it yourself in WhatsApp.',
  ],
];
export default function TryTags() {
  const [step, setStep] = useState(0),
    [machine, setMachine] = useState(machines[0]),
    [ticket, setTicket] = useState<Pick<Submission, 'issue' | 'time'>>();
  const lastStep = useRef(step);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    heading.current?.focus({ preventScroll: true });
    if (window.scrollY > 40) window.scrollTo(0, 0);
  }, [step]);
  const [label, title, note] = scenes[step];
  function reset() {
    setStep(0);
    setTicket(undefined);
    setMachine(machines[0]);
  }
  return (
    <div className="rd-public">
      <PublicHeader />
      <main className={s.example}>
        <div className={s.demoTop}>
          <div className={s.eyebrow}>
            <ScanLine size={19} /> SmartTag demo
          </div>
          <button className={s.back} onClick={reset}>
            <RotateCcw size={16} /> Start over
          </button>
        </div>
        <div className={s.stage}>
          <div className={s.narrative} aria-live="polite">
            <div className={s.eyebrow}>
              {step + 1} / 6 · {label}
            </div>
            <h1 ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <p>{note}</p>
            <div className={s.steps} aria-hidden="true">
              {scenes.map(([_, key], i) => (
                <i key={key} data-done={i <= step} />
              ))}
            </div>
            <small>Illustrative data only. No messages, bookings or charges.</small>
          </div>
          <div className={s.scene}>
            {step === 2 ? (
              <ServiceCard
                shop={sample}
                onSample={(v) => {
                  setTicket(v);
                  setStep(3);
                }}
              />
            ) : (
              <section className={s.demoCard} aria-live="polite">
                {step === 0 && (
                  <>
                    <div className={s.split}>
                      <div className={s.eyebrow}>
                        <PackageOpen size={18} />
                        50 unused
                      </div>
                      <span className={s.chip}>Asha · Kochi</span>
                    </div>
                    <h2>Select an appliance</h2>
                    {machines.map((m) => (
                      <button
                        type="button"
                        className={s.machine}
                        key={m}
                        aria-pressed={machine === m}
                        onClick={() => setMachine(m)}
                      >
                        <Image src="/desk/item1.webp" unoptimized alt="" width={52} height={52} />
                        {m}
                        {machine === m && <CheckCircle2 size={18} />}
                      </button>
                    ))}
                    <button className={s.main} onClick={() => setStep(1)}>
                      Attach sample sticker <ArrowRight size={17} />
                    </button>
                  </>
                )}
                {step === 1 && (
                  <>
                    <div className={s.split}>
                      <span className={s.chip}>1 linked</span>
                      <small>49 unused</small>
                    </div>
                    <h2>{machine}</h2>
                    <div className={s.label}>
                      <QRCodeSVG
                        value="Sample sticker only. Use the Scan sample sticker button in the RenewalDesk demo."
                        size={102}
                        marginSize={2}
                      />
                      <div>
                        <strong>Aqua Care</strong>
                        <small>{sample.code}</small>
                        <small>Sample only</small>
                      </div>
                    </div>
                    <button className={s.main} onClick={() => setStep(2)}>
                      <ScanLine size={19} />
                      Scan sample sticker
                    </button>
                  </>
                )}
                {step === 3 && ticket && (
                  <>
                    <div className={s.eyebrow}>
                      <Inbox size={18} /> New request
                    </div>
                    <h2>{ticket.issue}</h2>
                    <p>Asha · {machine}</p>
                    <small>
                      {sample.code} · Callback · {ticket.time}
                    </small>
                    <div className={s.notice}>Asha agrees to Saturday at 10 am.</div>
                    <button className={s.main} onClick={() => setStep(4)}>
                      Confirm sample booking
                    </button>
                  </>
                )}
                {step === 4 && (
                  <>
                    <div className={s.eyebrow}>
                      <CalendarCheck2 size={18} />
                      Saturday · 10 am
                    </div>
                    <h2>Asha · {machine}</h2>
                    <p>Filter change · 3 July 2027</p>
                    <small>Check again in six months</small>
                    <button className={s.main} onClick={() => setStep(5)}>
                      Finish visit
                    </button>
                  </>
                )}
                {step === 5 && (
                  <>
                    <div className={s.eyebrow}>
                      <ShieldCheck size={18} /> Next check · 3 January 2028
                    </div>
                    <h2>Asha · {machine}</h2>
                    <div className={s.notice}>
                      Hi Asha, your purifier is due for a filter check. Would you like us to visit this
                      week?
                    </div>
                    <small>WhatsApp draft · Unsent</small>
                    <Link className={s.main} href="/pricing">
                      Explore pricing <ArrowRight size={17} />
                    </Link>
                    <Link className={s.link} href="/demo">
                      Try the follow-up list
                    </Link>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
