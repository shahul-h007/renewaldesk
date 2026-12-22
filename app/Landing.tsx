'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { UpcomingPlans } from '@/components/UpcomingPlans';
import { useAuth } from '@/lib/auth-context';
import Image from 'next/image';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Menu,
  X,
  Play,
  Rotate3D,
  RotateCcw,
  CalendarDays,
  MessageCircle,
  CircleCheck,
  Calculator,
  ChevronRight,
  ScanLine,
  BellRing,
} from 'lucide-react';
import {
  FREE_TRIAL_DURATION_DAYS,
  FREE_TRIAL_MAX_CUSTOMERS,
  PLANS_LIST,
  PLANS,
} from '@/lib/billing/plans';
import { formatINR } from '@/lib/format';
import s from './landing.module.css';

const services = [
  {
    name: 'AC service',
    customer: 'Faisal',
    service: 'AC cleaning',
    business: 'Kochi Chill AC Care',
    cycle: 6,
    next: '24 December',
    value: 1200,
  },
  {
    name: 'Water purifiers',
    customer: 'Priya',
    service: 'filter replacement',
    business: 'Clear Water Care',
    cycle: 3,
    next: '24 September',
    value: 850,
  },
  {
    name: 'Vehicle service',
    customer: 'Arjun',
    service: 'car service',
    business: 'Metro Auto Works',
    cycle: 6,
    next: '24 December',
    value: 2500,
  },
  {
    name: 'Pest control',
    customer: 'Maya',
    service: 'pest treatment',
    business: 'Home Pest Care',
    cycle: 3,
    next: '24 September',
    value: 1500,
  },
];

const navigation = [
  ['How it works', '#how-it-works'],
  ['SmartTags', '#smarttags'],
  ['Calculator', '#roi-calculator'],
  ['Pricing', '/pricing'],
];

function Logo() {
  return (
    <Link href="/" className={s.logo}>
      <Image src="/brand/renewaldesk-icon.png" width={42} height={42} alt="" priority />
      <span>
        Renewal<b>Desk</b>
      </span>
    </Link>
  );
}

function Header({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <header
      className={s.header}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <Logo />
      <nav className={open ? s.open : ''} id="landing-nav" aria-label="Main navigation">
        {signedIn ? (
          <>
            <Link href="/customers">Customers</Link>
            <Link href="/services">Services</Link>
            <Link href="/templates">Templates</Link>
            <Link href="/results">Results</Link>
          </>
        ) : (
          navigation.map(([label, url]) => (
            <a onClick={() => setOpen(false)} key={url} href={url}>
              {label}
            </a>
          ))
        )}
        {signedIn ? (
          <Link className={s.mobileLogin} href="/settings">
            Settings
          </Link>
        ) : (
          <Link className={s.mobileLogin} href="/login">
            Log in
          </Link>
        )}
      </nav>
      <div className={s.account}>
        {signedIn ? (
          <>
            <Link href="/settings" className={s.login}>
              Settings
            </Link>
            <Link href="/dashboard" className={s.dark}>
              Dashboard
            </Link>
          </>
        ) : (
          <>
            <Link href="/login" className={s.login}>
              Log in
            </Link>
            <Link href="/signup" className={s.dark}>
              Start free
            </Link>
          </>
        )}
        <button
          className={s.toggle}
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-controls="landing-nav"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}

const frameUrl = (frame: number) => '/desk/desk' + frame + '.webp';
function Calendar({ show }: { show: (step: number) => void }) {
  const [frame, setFrame] = useState(0);
  const drag = useRef<{ start: number; initial: number } | null>(null);
  const frames = useRef<HTMLImageElement[]>([]);
  function preload() {
    if (frames.current.length) return;
    for (const i of [1, -1, 2, -2, 3, -3, 4, -4, 5, 6, 7, 8, 9, 10]) {
      const image = new window.Image();
      image.src = frameUrl(i);
      frames.current.push(image);
    }
  }
  function turn(n: number) {
    setFrame(Math.min(10, Math.max(-4, n)));
  }
  return (
    <div className={s.scene}>
      <div
        className={s.calendar}
        tabIndex={0}
        role="slider"
        aria-label="Rotate the desk calendar"
        aria-valuemin={-4}
        aria-valuemax={10}
        aria-valuenow={frame}
        aria-valuetext={Math.abs(frame * 7) + ' degrees ' + (frame < 0 ? 'left' : 'right')}
        onPointerDown={(e) => {
          preload();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { start: e.clientX, initial: frame };
        }}
        onPointerMove={(e) => {
          if (drag.current)
            turn(
              drag.current.initial +
                Math.round((e.clientX - drag.current.start) / (e.currentTarget.clientWidth * 0.046)),
            );
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            preload();
            turn(
              e.key === 'Home' ? -4 : e.key === 'End' ? 10 : frame + (e.key === 'ArrowRight' ? 1 : -1),
            );
          }
        }}
      >
        <Image
          src={frameUrl(frame)}
          width={1200}
          height={984}
          alt="A blue desk calendar showing 24 June"
          unoptimized
          priority={frame === 0}
          draggable={false}
        />
      </div>
      <button
        className={s.bell}
        aria-label="See a service due example"
        title="See a service due example"
        onClick={() => show(0)}
      >
        <Image
          src="/desk/bell0.webp"
          width={448}
          height={448}
          alt=""
          priority
          unoptimized
          draggable={false}
        />
      </button>
      <button
        className={s.chat}
        aria-label="Preview a WhatsApp reminder"
        title="Preview a WhatsApp reminder"
        onClick={() => show(1)}
      >
        <Image
          src="/desk/chat0.webp"
          width={448}
          height={448}
          alt=""
          priority
          unoptimized
          draggable={false}
        />
      </button>
      <button
        className={s.rotate}
        onClick={() => {
          preload();
          turn(frame === 0 ? 7 : 0);
        }}
      >
        {frame === 0 ? (
          <>
            <Rotate3D /> Drag to rotate
          </>
        ) : (
          <>
            <RotateCcw /> Reset view
          </>
        )}
      </button>
    </div>
  );
}

function FollowUpPreview({ show }: { show: (n: number, index: number) => void }) {
  const [chosen, setChosen] = useState(0);
  const current = services[chosen];
  return (
    <section className={s.board} aria-label="Sample follow-up list">
      <Calendar show={(step) => show(step, chosen)} />
      <div className={s.boardHead}>
        <small>Sample workspace · 24 June</small>
        <h2>Today’s follow-ups</h2>
      </div>
      <div className={s.contacts} role="group" aria-label="Choose a sample customer">
        {services.slice(0, 3).map((item, i) => (
          <button
            type="button"
            key={item.customer}
            aria-pressed={i === chosen}
            onClick={() => setChosen(i)}
          >
            <Image alt="" width={47} height={47} src={'/desk/item' + i + '.webp'} unoptimized />
            <span>
              <strong>{item.customer}</strong>
              <small>{item.service}</small>
            </span>
            <span className={s.due}>Due today</span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <div className={s.draft}>
        <div>
          <MessageCircle size={16} />
          WhatsApp draft
        </div>
        <p aria-live="polite">
          Hi {current.customer}, your {current.service} is due. Would you like to book a visit this week?
        </p>
        <button type="button" onClick={() => show(1, chosen)}>
          Try this follow-up <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}

function SmartTagPreview() {
  return (
    <section id="smarttags" className={s.tags}>
      <div className={s.stickerArt}>
        <div className={s.sticker}>
          <div>
            <Image alt="" src="/brand/renewaldesk-icon.png" width={26} height={26} />
            Aqua Care
          </div>
          <QRCodeSVG
            value="https://renewaldesk.chronyx.in/demo/smarttags"
            size={148}
            marginSize={4}
            fgColor="#10284b"
            title="Scan to open the public SmartTag demo"
          />
          <strong>Scan for service</strong>
          <small>Sample sticker</small>
        </div>
        <div className={s.request}>
          <span>
            <BellRing size={20} />
          </span>
          <div>
            <strong>Service requested</strong>
            <small>Kitchen purifier · Water leak</small>
          </div>
        </div>
      </div>
      <div>
        <div className={s.label}>
          <ScanLine size={18} /> SmartTags · Private pilot
        </div>
        <h2>One scan brings them back to your shop.</h2>
        <p>
          Stick a QR label on the appliance and link it to the customer’s record. When they need help,
          they can scan it and request a visit without an account.
        </p>
        <Link href="/demo/smarttags" className={s.demo}>
          Try a sample SmartTag <ArrowRight size={17} />
        </Link>
      </div>
    </section>
  );
}

function ServiceWalkthrough({
  step,
  setStep,
  index,
  setIndex,
}: {
  step: number;
  setStep: (n: number) => void;
  index: number;
  setIndex: (n: number) => void;
}) {
  const item = services[index];
  const steps = [
    {
      icon: CalendarDays,
      title: 'See who’s due',
      note: 'Add customers individually or import a CSV. Set a service interval and RenewalDesk tracks the next due date.',
    },
    {
      icon: MessageCircle,
      title: 'Follow up on WhatsApp',
      note: 'Review the personal reminder, make any edits and press send in WhatsApp. You control every message.',
    },
    {
      icon: CircleCheck,
      title: 'Start the next cycle',
      note: 'Once the job is done, record the bill and completion date. The next reminder follows the service interval.',
    },
  ];
  return (
    <section className={s.examples} id="how-it-works" aria-label="Interactive service example">
      <div className={s.exampleTitle}>Choose a business to see how it works</div>
      <div className={s.types} role="group" aria-label="Choose a service business">
        {services.map((type, i) => (
          <button
            type="button"
            key={type.name}
            aria-pressed={index === i}
            onClick={() => {
              setIndex(i);
              setStep(0);
              document.getElementById('how-it-works')?.scrollIntoView({ block: 'start' });
            }}
          >
            <Image src={'/desk/item' + i + '.webp'} alt="" width={300} height={300} unoptimized />
            {type.name}
            <span>
              <Check size={14} strokeWidth={3} />
            </span>
          </button>
        ))}
      </div>
      <div className={s.walkthrough}>
        <div>
          <div className={s.label}>How it works</div>
          <h2>From due date to booked visit.</h2>
          <div className={s.steps}>
            {steps.map(({ icon: Icon, title, note }, i) => (
              <button key={title} aria-pressed={step === i} onClick={() => setStep(i)}>
                <Icon aria-hidden="true" size={24} />
                <span>
                  {title}
                  {step === i && <small>{note}</small>}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className={s.preview}>
          <div className={s.noteCard}>
            <div className={s.sampleHeader}>
              <span>Sample customer</span>
              <strong>{step === 2 ? 'Completed' : 'Due 24 June'}</strong>
            </div>
            <div className={s.person}>
              <Image src={'/desk/item' + index + '.webp'} alt="" width={75} height={75} unoptimized />
              <div>
                <h3>{item.customer}</h3>
                <span>
                  {item.service} · Every {item.cycle} months
                </span>
              </div>
            </div>
            <div aria-live="polite" key={item.name + step} className={s.sampleText}>
              {step === 0 && (
                <>
                  <span>Next service</span>
                  <b>24 June</b>
                  <span>Estimated bill · ₹{formatINR(item.value)}</span>
                </>
              )}
              {step === 1 && (
                <p>
                  Hi {item.customer}, this is {item.business}. Your {item.service} is due on 24 June.
                  Would you like to book a visit this week?
                </p>
              )}
              {step === 2 && (
                <>
                  <span>Service completed on 24 June</span>
                  <b>₹{formatINR(item.value)}</b>
                  <span>Next service due {item.next}</span>
                </>
              )}
            </div>
            <button className={s.primary} onClick={() => setStep((step + 1) % 3)}>
              {step === 0
                ? 'Preview reminder'
                : step === 1
                  ? 'Simulate completed job'
                  : 'Replay example'}
              {step === 2 ? <RotateCcw size={18} /> : <ArrowRight size={18} />}
            </button>
            <div className={s.caption}>Interactive example · No messages are sent</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Estimate() {
  const [due, setDue] = useState(100);
  const [bill, setBill] = useState(1200);
  const [rate, setRate] = useState(10);
  const jobs = Math.round((due * rate) / 100);
  const controls = [
    {
      title: 'Customers due this month',
      val: due,
      change: setDue,
      max: 2000,
      min: 10,
      step: 10,
      text: formatINR(due),
    },
    {
      title: 'Average service bill',
      val: bill,
      change: setBill,
      max: 10000,
      min: 100,
      step: 100,
      text: '₹' + formatINR(bill),
    },
    {
      title: 'Extra bookings from reminders',
      val: rate,
      change: setRate,
      max: 100,
      min: 0,
      step: 1,
      text: rate + '%',
    },
  ];
  return (
    <section className={s.estimate} id="roi-calculator">
      <div className={s.wrap}>
        <div className={s.input}>
          <div className={s.label}>
            <Calculator size={17} /> Revenue calculator
          </div>
          <h2>What could repeat visits earn?</h2>
          {controls.map((c) => (
            <label key={c.title}>
              <span>
                {c.title}
                <strong>{c.text}</strong>
              </span>
              <input
                type="range"
                min={c.min}
                max={c.max}
                step={c.step}
                value={c.val}
                aria-label={c.title}
                aria-valuetext={c.text}
                onChange={(e) => c.change(Number(e.target.value))}
              />
            </label>
          ))}
        </div>
        <div className={s.result}>
          <p>Potential extra revenue this month</p>
          <output aria-live="polite">₹{formatINR(jobs * bill)}</output>
          <b>
            {formatINR(jobs)} additional {jobs === 1 ? 'job' : 'jobs'} × ₹{formatINR(bill)}
          </b>
          <p>
            Based on your assumptions, rounded to whole bookings. Actual bookings and costs will vary.
          </p>
          <Link className={s.light} href="/demo">
            Try the live demo
          </Link>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  const monthly = PLANS_LIST.filter((p) => p.interval === 'monthly');
  const [selection, setSelection] = useState(1);
  const plan = monthly[selection];
  return (
    <section id="pricing" className={s.pricing}>
      <div>
        <div className={s.label}>Pricing</div>
        <h2>Find a plan for your shop.</h2>
        <p>
          Try {FREE_TRIAL_DURATION_DAYS} days free with up to {FREE_TRIAL_MAX_CUSTOMERS} active
          customers. Paid plans start at ₹{PLANS.starter.priceINR} a month.
        </p>
        <strong className={s.limit}>Choose an active customer limit</strong>
        <div className={s.planChoices} role="group" aria-label="Active customer limit">
          {monthly.map((p, i) => (
            <button key={p.id} onClick={() => setSelection(i)} aria-pressed={selection === i}>
              {formatINR(p.maxActiveCustomers)}
            </button>
          ))}
        </div>
      </div>
      <div className={s.price} aria-live="polite">
        <h3>{plan.name}</h3>
        <div>
          <strong>₹{formatINR(plan.priceINR)}</strong> / month
        </div>
        <p>Up to {formatINR(plan.maxActiveCustomers)} active customers</p>
        <Link className={s.primary} href="/pricing">
          Compare current plans
        </Link>

        <small>
          Founding Lifetime · ₹{formatINR(PLANS.founding_lifetime.priceINR)} once, subject to
          availability.
        </small>
      </div>
    </section>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [index, setIndex] = useState(0);
  function show(n: number, selected: number) {
    setIndex(selected);
    setStep(n);
    document.getElementById('how-it-works')?.scrollIntoView({ block: 'start' });
  }
  return (
    <div className={s.site}>
      <div className={s.mast}>
        <div className={s.wrap}>
          <Header signedIn={Boolean(user)} />
        </div>
      </div>
      <main>
        <div className={s.sky}>
          <div className={s.wrap}>
            <section className={s.hero}>
              <div className={s.copy}>
                <h1>
                  Turn one visit into <span>repeat business.</span>
                </h1>
                <p>
                  See who’s due for service, prepare a personal WhatsApp reminder and track the next
                  booking in one place.
                </p>
                <div className={s.actions}>
                  <Link href={user ? '/dashboard' : '/signup'} className={s.primary}>
                    {user ? 'Open dashboard' : 'Start free trial'} <ArrowRight size={19} />
                  </Link>
                  <Link href="/demo" className={s.demo}>
                    <Play size={15} fill="currentColor" />
                    Try demo
                  </Link>
                </div>
                {!user && (
                  <div className={s.trial}>
                    <Check size={16} /> {FREE_TRIAL_DURATION_DAYS} days free <span>·</span> No card
                    required
                  </div>
                )}
              </div>
              <FollowUpPreview show={show} />
            </section>
          </div>
        </div>
        <div className={s.wrap}>
          <ServiceWalkthrough step={step} setStep={setStep} index={index} setIndex={setIndex} />
          <SmartTagPreview />
        </div>
        <Estimate />
        <div className={s.wrap}>
          <Pricing />
          <div className={s.upcoming}>
            <UpcomingPlans />
          </div>
          <section className={s.faq}>
            <h2>Common questions</h2>
            <div>
              {[
                [
                  'Do reminders go out automatically?',
                  'RenewalDesk works out who is due and prepares a message. You review it in WhatsApp and choose when to send it.',
                ],
                [
                  'Can I bring my existing customer list?',
                  'Yes. Import a CSV file or enter customers individually. Check the service dates and intervals so the right people appear in your queue.',
                ],
                [
                  'Can I use different service intervals?',
                  'Yes. Set the interval for each service. For example, you can schedule filter changes every three months and AC cleaning every six months.',
                ],
                [
                  'Can I try it without an account?',
                  'Yes. The live demo uses sample customers, so you can explore the follow-up queue before adding your own records.',
                ],
              ].map(([q, a]) => (
                <details key={q}>
                  <summary>
                    {q}
                    <ChevronDown />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>
        <section className={s.closing}>
          <h2>{user ? 'Ready for your next follow-up?' : 'Start with your next service visit.'}</h2>
          <Link href={user ? '/customers' : '/signup'} className={s.primary}>
            {user ? 'View customer list' : 'Create a free account'}
            <ArrowRight size={18} />
          </Link>
        </section>
      </main>
      <footer className={s.wrap}>
        <Logo />
        <Link href="/demo">Live demo</Link>
        <Link href="/pricing">Pricing</Link>
        {user ? (
          <Link href="/dashboard">Dashboard</Link>
        ) : (
          <>
            <Link href="/login">Log in</Link>
            <Link href="/signup">Sign up</Link>
          </>
        )}
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </footer>
    </div>
  );
}
