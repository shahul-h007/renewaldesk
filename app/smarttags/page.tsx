'use client';
import { TestLabel } from './TestLabel';
import { InviteButton, PendingSetups } from './Invitations';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ContactRound,
  Package,
  RefreshCw,
  ScanLine,
  Inbox,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { useRenewalDesk } from '@/lib/store';
import { calculateNextDueDate } from '@/lib/due-date-engine';
import { createClient } from '@/lib/supabase/client';
import { type Desk, type Ticket, mobile, parseSticker, packPrice } from '@/lib/smarttags';
import s from '@/components/Tags.module.css';

type Run = (op: string, args?: Record<string, unknown>) => Promise<boolean>;
async function readPhoto(photo: File) {
  if (photo.size > 15 * 1024 * 1024) throw new Error();
  const { default: decode } = await import('jsqr');
  const bitmap = await createImageBitmap(photo);
  try {
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error();
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = decode(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
    );
    if (!result) throw new Error();
    return result.data;
  } finally {
    bitmap.close();
  }
}

function Attach({ desk, run, initial }: { desk: Desk; run: Run; initial: string }) {
  const { assets, customers, isLoadingDb, dbError } = useRenewalDesk();
  const [asset, setAsset] = useState(initial),
    [input, setInput] = useState(''),
    [hint, setHint] = useState('');
  const [reading, setReading] = useState(false),
    [review, setReview] = useState(false);
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const machine = assets.find((a) => a.id === asset && names.has(a.customerId));
  const previous = desk.tags.find((t) => t.asset === asset && t.state === 'active');
  const [find, setFind] = useState('');
  const matching = assets.filter(
    (a) =>
      names.has(a.customerId) &&
      [names.get(a.customerId), a.name, a.location, a.model]
        .join(' ')
        .toLowerCase()
        .includes(find.toLowerCase()),
  );
  const origin =
    (!desk.testLabels && process.env.NEXT_PUBLIC_SMARTTAG_ORIGIN) ||
    (typeof window === 'undefined' ? '' : window.location.origin);
  const parsed = parseSticker(input, origin);
  async function save() {
    if (!parsed || !machine) return;
    const args: Record<string, unknown> = { asset, customer: machine.customerId, oldCode: previous?.code };
    if (parsed.token) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parsed.token));
      args.digest = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
    } else args.code = parsed.code;
    if (await run(previous ? 'replace' : 'attach', args)) {
      setInput('');
      setAsset('');
      setFind('');
    }
    setReview(false);
  }
  if (dbError || isLoadingDb) return <p>Waiting for the appliance list…</p>;
  if (!assets.length)
    return (
      <Link href="/customers" className={s.link}>
        Add a customer and appliance first →
      </Link>
    );
  return (
    <div className={s.stack}>
      <h2>{previous ? 'Replace a sticker' : 'Attach a sticker'}</h2>
      <label>
        Find a customer or appliance
        <input
          type="search"
          value={find}
          placeholder="Name, model or room"
          onChange={(e) => {
            setFind(e.target.value);
            setAsset('');
            setReview(false);
          }}
        />
      </label>
      <label>
        Appliance
        <select
          value={machine?.id || ''}
          onChange={(e) => {
            setAsset(e.target.value);
            setReview(false);
          }}
        >
          <option value="">{matching.length ? 'Choose a machine' : 'No matches'}</option>
          {matching.map((a) => (
            <option key={a.id} value={a.id}>
              {[names.get(a.customerId), a.name, a.model, a.location].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </label>
      {previous && !desk.manager ? (
        <p>A manager can replace {previous.code}.</p>
      ) : (
        <>
          {desk.testLabels && (
            <label>
              Choose a test sticker
              <select
                value={desk.testLabels[input] ? input : ''}
                disabled={reading}
                onChange={(e) => {
                  setInput(e.target.value);
                  setHint('');
                  setReview(false);
                }}
              >
                <option value="">Select an unused code</option>
                {desk.tags
                  .filter(
                    (t) =>
                      t.state === 'unused' &&
                      desk.testLabels?.[t.code] &&
                      !desk.invites.some((i) => i.code === t.code),
                  )
                  .map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            Unused sticker code or QR link
            <input
              autoComplete="off"
              value={input}
              disabled={reading}
              onChange={(e) => {
                setInput(e.target.value);
                setReview(false);
                setHint('');
              }}
              placeholder="RD-1234ABCD"
            />
          </label>
          <label className={s.photo}>
            <Camera size={18} />
            {reading ? 'Reading photo…' : 'Scan a QR photo'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={reading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = '';
                setReading(true);
                setReview(false);
                setHint('');
                setInput('');
                try {
                  const text = await readPhoto(file);
                  if (!parseSticker(text, origin)) throw new Error();
                  setInput(text);
                } catch {
                  setHint('Couldn’t read that sticker. Enter the printed code instead.');
                } finally {
                  setReading(false);
                }
              }}
            />
          </label>
          <small>
            {hint ||
              (input && !parsed
                ? 'Enter an RD code with eight characters or the original tag link.'
                : 'QR photos are read on this device.')}
          </small>
          {review && machine && parsed ? (
            <div className={s.notice}>
              <strong>
                {names.get(machine.customerId)} · {machine.name} {machine.location}
              </strong>
              <p>
                {previous ? 'This permanently turns off ' + previous.code + '. ' : ''}Confirm the machine
                before sticking the label on it.
              </p>
              <button
                className={s.main}
                onClick={() =>
                  void save().catch(() => setHint('Could not scan here. Use the printed code.'))
                }
              >
                {previous ? 'Confirm replacement' : 'Confirm assignment'}
              </button>
              <button className={s.back} onClick={() => setReview(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              className={s.main}
              disabled={!machine || !parsed || reading}
              onClick={() => setReview(true)}
            >
              Review assignment <ArrowRight size={17} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

function VisitForm({ ticket, run }: { ticket: Ticket; run: Run }) {
  const { services, reloadFromDb } = useRenewalDesk();
  const schedules = services.filter((item) => item.assetId === ticket.asset);
  const dateInIndia = (date: Date) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(date);
  const [day, setDay] = useState(dateInIndia(new Date()));
  const [schedule, setSchedule] = useState('');
  const [open, setOpen] = useState(false);
  const booking = ticket.status === 'contacted';
  const action = booking ? 'Schedule visit' : 'Record completed visit';
  const selected = schedules.find((a) => a.id === schedule);
  if (!open)
    return (
      <button className={s.alt} onClick={() => setOpen(true)}>
        {action}
      </button>
    );
  return (
    <form
      className={s.stack}
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        const ok = await run('status', {
          id: ticket.id,
          from: ticket.status,
          to: booking ? 'booked' : 'completed',
          ...fields,
        });
        if (ok && !booking) await reloadFromDb?.();
      }}
    >
      {booking ? (
        <label>
          Agreed visit time (IST)
          <input type="datetime-local" required name="slot" />
        </label>
      ) : (
        <>
          <label>
            Visit date
            <input
              type="date"
              required
              name="date"
              min={dateInIndia(new Date(ticket.created))}
              max={dateInIndia(new Date())}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <label>
            Amount collected (₹)
            <input
              type="number"
              inputMode="decimal"
              required
              name="fee"
              min="0"
              step="0.01"
              max="9999999.99"
            />
          </label>
          <label>
            Update a service schedule
            <select name="schedule" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
              <option value="">Repair only · Keep existing dates</option>
              {schedules.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.serviceName} · Due {a.nextDueDate}
                </option>
              ))}
            </select>
          </label>
          {selected && day && (
            <small>
              Next due{' '}
              {calculateNextDueDate(
                day,
                selected.intervalValue ?? selected.intervalMonths,
                selected.intervalUnit,
              )}
            </small>
          )}
          <small>Only save visits that you haven’t already recorded in Customers.</small>
        </>
      )}
      <div className={s.wrap}>
        <button className={s.main}>{booking ? 'Confirm booking' : 'Save visit and finish'}</button>
        <button className={s.back} type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function InboxList({ desk, run }: { desk: Desk; run: Run }) {
  const { assets, customers } = useRenewalDesk();
  const [history, setHistory] = useState(false);
  const rows = desk.requests.filter((r) => ['closed', 'completed'].includes(r.status) === history);
  return (
    <div className={s.stack}>
      <div className={s.split}>
        <h2>{history ? 'Last 30 days' : 'Open requests'}</h2>
        <button className={s.link} onClick={() => setHistory(!history)}>
          {history ? 'View open' : 'View history'}
        </button>
      </div>
      {!rows.length && (
        <p>
          {history
            ? 'No recent closed requests.'
            : 'No open requests. New requests from your stickers will appear here.'}
        </p>
      )}
      {rows.map((r) => {
        const machine = assets.find((a) => a.id === r.asset);
        const customer = customers.find((c) => c.id === machine?.customerId);

        return (
          <article key={r.id} className={s.entry}>
            <div className={s.split}>
              <b>
                {r.issue} · {r.code}
              </b>
              <span className={s.chip}>{r.status}</span>
            </div>
            <p>
              {customer?.name || 'Unavailable customer'} · {machine?.name} {machine?.location}
            </p>
            <small>
              #{r.id.slice(0, 8).toUpperCase()} ·{' '}
              {new Date(r.created).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
            </small>
            <a className={s.link} href={'tel:+91' + r.phone}>
              Call +91 {r.phone} · {r.time}
            </a>
            {r.status === 'new' && <small>Confirm who’s calling before discussing service records.</small>}
            {r.slot && (
              <p>Visit · {new Date(r.slot).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
            )}
            {!history && desk.paid && (
              <div className={s.stack}>
                {r.status === 'new' ? (
                  <button
                    className={s.alt}
                    onClick={() => void run('status', { id: r.id, from: r.status, to: 'contacted' })}
                  >
                    Mark contacted
                  </button>
                ) : (
                  <VisitForm ticket={r} key={r.status} run={run} />
                )}
                <button
                  className={s.back}
                  onClick={() => {
                    if (window.confirm('Close this request without recording a visit?'))
                      void run('status', { id: r.id, from: r.status, to: 'closed' });
                  }}
                >
                  Close request
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function HistoryCode({ code, asset, run }: { code: string; asset: string; run: Run }) {
  const { customers, assets } = useRenewalDesk();
  const [pass, setPass] = useState('');
  const [problem, setProblem] = useState('');
  const person = customers.find((c) => c.id === assets.find((a) => a.id === asset)?.customerId);
  const number = mobile(person?.phone);
  useEffect(() => {
    if (!pass) return;
    const timeout = setTimeout(() => setPass(''), 600000);
    return () => clearTimeout(timeout);
  }, [pass]);
  if (!person || !number) return null;
  const message =
    'Your single-use service history code for ' +
    code +
    ' is ' +
    pass +
    '. It expires in 10 minutes. Do not share it.';
  return (
    <div>
      {pass ? (
        <a
          className={s.link}
          href={'https://api.whatsapp.com/send?phone=91' + number + '&text=' + encodeURIComponent(message)}
        >
          Send code to •••• {number.slice(-4)}
        </a>
      ) : (
        <button
          className={s.link}
          onClick={async () => {
            if (
              !window.confirm(
                'Prepare a 10-minute access code for the registered number ending in ' +
                  number.slice(-4) +
                  '? Verify the owner before sending it.',
              )
            )
              return;
            setProblem('');
            try {
              const value = Array.from(crypto.getRandomValues(new Uint8Array(6)), (v) =>
                v.toString(16).padStart(2, '0'),
              )
                .join('')
                .toUpperCase();
              const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
              const hash = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join(
                '',
              );
              if (await run('history_code', { code, registered: person.phone, customer: person.id, hash }))
                setPass(value);
            } catch {
              setProblem('Can’t create a secure code. Try a secure browser.');
            }
          }}
        >
          Prepare history code
        </button>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}

function Workspace({ businessId }: { businessId: string }) {
  const { assets, customers } = useRenewalDesk();
  const params = useSearchParams();
  const [desk, setDesk] = useState<Desk>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [tab, setTab] = useState(params.get('view') === 'requests' ? 'Requests' : 'Stickers');
  const [filter, setFilter] = useState('active'),
    [query, setQuery] = useState(''),
    [limit, setLimit] = useState(20);
  const initialLoad = useRef(true);
  const [destination, setDestination] = useState('');
  const requestKey = useRef<string>('');
  const locked = useRef(false);
  const run: Run = useCallback(
    async (op, args = {}) => {
      if (locked.current) return false;
      locked.current = true;
      setBusy(true);
      setError('');
      setNotice('');
      try {
        const { data, error } = await createClient()
          .rpc('rd_tag_desk', { b: businessId, op, args })
          .abortSignal(AbortSignal.timeout(15000));
        if (error || !data) {
          if (error?.code === '42501') setDesk(undefined);
          setError(
            error?.code === '42501'
              ? 'Permission or subscription changed. Refresh before continuing.'
              : op === 'list'
                ? 'SmartTags could not load. Check the workspace setup or retry.'
                : 'No change confirmed. Refresh and check the label, machine and current status.',
          );
          return false;
        }
        if (
          initialLoad.current &&
          data.testLabels &&
          !data.tags.some((t: Desk['tags'][number]) => t.state === 'active')
        ) {
          setFilter('unused');
        } else if (data.testLabels && (op === 'attach' || op === 'replace')) {
          setFilter('active');
          setQuery('');
        }
        initialLoad.current = false;
        setDesk(data);
        if (op === 'order') {
          requestKey.current = '';
          setDestination('');
        }
        const messages: Record<string, string> = {
          withdraw: 'Invitation removed. Sticker available again.',
          attach: 'Sticker linked. Scan it to check the public page.',
          replace: 'Old sticker retired. New sticker linked.',
          retire: 'Sticker permanently retired.',
          order: 'Pack requested. We’ll confirm delivery details before dispatch.',
          publish: 'Shop contact published.',
          unpublish: 'Public access paused.',
          receive: 'Pack received. Your labels are ready.',
          status: 'Request updated.',
        };
        setNotice(messages[op] || '');
        return true;
      } catch {
        setError('No confirmation yet. Check your connection and refresh.');
        return false;
      } finally {
        locked.current = false;
        setBusy(false);
      }
    },
    [businessId],
  );
  useEffect(() => {
    void run('list');
  }, [run]);
  const byId = new Map(assets.map((a) => [a.id, a]));
  const owners = new Map(customers.map((c) => [c.id, c.name]));
  const labels =
    desk?.tags.filter((t) => t.state === filter && t.code.toLowerCase().includes(query.toLowerCase())) ||
    [];
  const unused = desk?.tags.filter((t) => t.state === 'unused').length || 0;
  const incoming = desk?.requests.filter((t) => t.status === 'new').length || 0;
  return (
    <div className={s.workspace}>
      <div className={s.split}>
        <Link href="/demo/smarttags" className={s.link}>
          Try a sample sticker <ArrowRight size={16} />
        </Link>
        <button className={s.back} onClick={() => void run('list')} disabled={busy}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      {process.env.NEXT_PUBLIC_RD_STAGE_READY === 'yes' && (
        <p className={s.notice}>Private preview · Use sample data only. Try a sample sticker above to see the customer flow. No packs will be shipped.</p>
      )}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {notice && (
        <div role="status" className={s.notice}>
          <CheckCircle2 size={18} className="inline" /> {notice}
        </div>
      )}
      {desk?.manager && desk.invites?.length > 0 && (
        <fieldset className={s.field} disabled={busy}>
          <PendingSetups desk={desk} run={run} />
        </fieldset>
      )}
      {!desk && busy && <p role="status">Opening SmartTags…</p>}
      {desk && (
        <>
          <div className={s.tabs}>
            {['Stickers', ...(desk.manager ? ['Requests', 'Shop & packs'] : [])].map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  setTab(t);
                  setNotice('');
                }}
              >
                {t === 'Stickers' ? (
                  <ScanLine size={17} />
                ) : t === 'Requests' ? (
                  <Inbox size={17} />
                ) : (
                  <Package size={17} />
                )}
                {t}
                {t === 'Requests' && incoming > 0 ? ' (' + incoming + ')' : ''}
              </button>
            ))}
          </div>
          {!desk.paid && (
            <div className={s.notice}>
              Physical tags require an active paid plan. Try the sample above or{' '}
              <Link className={s.link} href="/billing">
                review billing
              </Link>
              .
            </div>
          )}
          <fieldset className={s.field} disabled={busy}>
            {tab === 'Requests' && desk.manager ? (
              <div className={s.panel}>
                <InboxList desk={desk} run={run} />
              </div>
            ) : tab === 'Shop & packs' && desk.manager ? (
              <div className={s.columns}>
                <div className={s.panel}>
                  <form
                    key={desk.contact?.phone + '-' + desk.contact?.label}
                    className={s.stack}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const phone = mobile(f.get('phone'));
                      const label = String(f.get('label')).trim();
                      if (!phone || label.length < 2) {
                        setError('Enter a shop name and valid Indian mobile number.');
                        return;
                      }
                      void run('publish', { label, phone });
                    }}
                  >
                    <h2>
                      <ContactRound size={20} /> Public contact
                    </h2>
                    <p>Only publish details customers can use to reach the shop.</p>
                    <label>
                      Shop name
                      <input name="label" required maxLength={60} defaultValue={desk.contact?.label} />
                    </label>
                    <label>
                      Shop WhatsApp number
                      <input
                        name="phone"
                        type="tel"
                        required
                        maxLength={20}
                        defaultValue={desk.contact?.phone}
                      />
                    </label>
                    <button className={s.main} disabled={!desk.paid}>
                      Publish contact
                    </button>
                    {desk.contact && (
                      <button
                        type="button"
                        className={s.back}
                        onClick={() => {
                          if (window.confirm('Pause all public tag pages for this shop?'))
                            void run('unpublish');
                        }}
                      >
                        Pause public pages
                      </button>
                    )}
                  </form>
                </div>
                <div className={s.panel}>
                  <div className={s.stack}>
                    <h2>
                      <Package size={20} /> Pack of 50
                    </h2>
                    {desk.testLabels ? (
                      <>
                        <strong>50 digital test stickers included</strong>
                        <p>
                          Use a code from the Stickers tab, then select Show QR to try the customer page. No
                          order, payment or shipment is needed.
                        </p>
                        <button type="button" className={s.main} onClick={() => setTab('Stickers')}>
                          View stickers
                        </button>
                      </>
                    ) : desk.pack ? (
                      <>
                        <strong>
                          Pack {desk.pack.status} · {desk.pack.included ? 'Included' : '₹' + packPrice}
                        </strong>
                        <p>
                          Reference #{desk.pack.id.slice(0, 8)}.{' '}
                          {desk.shipping?.tracking && (
                            <strong>
                              {desk.shipping.courier} · {desk.shipping.tracking}{' '}
                            </strong>
                          )}
                          {desk.shipping?.paid && 'Payment confirmed. '}
                          Confirm only after all 50 labels arrive.
                        </p>
                        {!desk.pack.included &&
                          !desk.shipping?.paid &&
                          (desk.shipping?.pay &&
                          /^https:\/\/(rzp\.io|razorpay\.com)\/[a-zA-Z0-9/_-]+$/.test(desk.shipping.pay) ? (
                            <a
                              className={s.main}
                              href={desk.shipping.pay}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              Pay ₹499 via Razorpay
                            </a>
                          ) : (
                            <p>Waiting for payment details. Refresh in a few minutes or contact support.</p>
                          ))}
                        {desk.pack.status === 'dispatched' && (
                          <button
                            className={s.main}
                            onClick={() => void run('receive', { pack: desk.pack?.id })}
                          >
                            Confirm delivery
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <strong>
                          {desk.welcome
                            ? 'Included with your first annual purchase'
                            : '₹' + packPrice + ' per pack'}
                        </strong>
                        {(desk.welcome ? desk.welcomeOpen : desk.refills) ? (
                          <>
                            <label>
                              Business delivery address, including PIN code
                              <input
                                value={destination}
                                onChange={(e) => setDestination(e.target.value)}
                                minLength={12}
                                maxLength={320}
                                autoComplete="off"
                              />
                            </label>
                            <p>
                              Use your shop address only. We share it with the courier and remove it from
                              this order when you confirm receipt.
                            </p>
                            <button
                              disabled={!desk.paid || destination.trim().length < 12 || busy}
                              className={s.main}
                              onClick={() => {
                                requestKey.current ||= crypto.randomUUID();
                                void run('order', {
                                  included: desk.welcome,
                                  destination,
                                  key: requestKey.current,
                                });
                              }}
                            >
                              {desk.welcome ? 'Request 50 included stickers' : 'Request 50 stickers · ₹499'}
                            </button>
                          </>
                        ) : (
                          <p>Ordering is paused for this shop.</p>
                        )}
                      </>
                    )}
                    <Link className={s.link} href="/support">Contact support</Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className={s.columns}>
                <div className={s.panel}>
                  {desk.paid && unused > 0 && desk.contact ? (
                    <Attach desk={desk} run={run} initial={params.get('asset') || ''} />
                  ) : (
                    <div className={s.stack}>
                      <h2>
                        <ShieldCheck size={22} /> Set up your stickers
                      </h2>
                      <p>
                        {desk.testLabels
                          ? 'Your digital pack is ready. Publish a contact number you control and add a sample customer with an appliance.'
                          : 'Publish the shop contact, confirm your pack arrived and link one sticker to each machine.'}
                      </p>
                      {desk.manager ? (
                        <button className={s.alt} onClick={() => setTab('Shop & packs')}>
                          Shop & packs <ArrowRight size={17} />
                        </button>
                      ) : (
                        <p>Ask the shop owner to finish setup.</p>
                      )}
                    </div>
                  )}
                </div>
                <div className={s.panel}>
                  <div className={s.stack}>
                    <h2>Tag inventory</h2>
                    <div className={s.wrap}>
                      {['active', 'unused', 'retired'].map((f) => (
                        <button
                          className={s.pill}
                          key={f}
                          aria-pressed={filter === f}
                          onClick={() => {
                            setFilter(f);
                            setLimit(20);
                          }}
                        >
                          {desk.tags.filter((t) => t.state === f).length} {f}
                        </button>
                      ))}
                    </div>
                    {!desk.testLabels && desk.manager && unused <= 10 && desk.paid && (
                      <button className={s.link} onClick={() => setTab('Shop & packs')}>
                        {desk.pack ? 'Check your pack' : 'Order stickers'} →
                      </button>
                    )}
                    <input
                      aria-label="Find sticker by code"
                      type="search"
                      placeholder="Find sticker by code"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value.trim());
                        setLimit(20);
                      }}
                    />
                    {!labels.length && (
                      <p>{query ? 'No matching stickers.' : 'No ' + filter + ' stickers yet.'}</p>
                    )}
                    {labels.slice(0, limit).map((t) => {
                      const a = t.asset && byId.get(t.asset);
                      return (
                        <div key={t.code} className={s.inventoryRow}>
                          <div className={s.inventoryDetails}>
                            <b>{t.code}</b>
                            {desk.testLabels?.[t.code] && t.state !== 'retired' && (
                              <div>
                                <TestLabel
                                  token={desk.testLabels[t.code]}
                                  code={t.code}
                                  ready={
                                    !!desk.contact &&
                                    (t.state === 'active' ||
                                      desk.invites.some((i) => i.code === t.code && !i.phone))
                                  }
                                />
                              </div>
                            )}
                            {t.state === 'unused' && desk.manager && desk.paid && desk.contact && (
                              <InviteButton
                                code={t.code}
                                run={run}
                                pending={desk.invites?.some((i) => i.code === t.code)}
                              />
                            )}
                            {a && (
                              <p>
                                {owners.get(a.customerId) || 'Archived'} · {a.name}
                              </p>
                            )}
                            {a && desk.manager && desk.paid && desk.contact && t.state === 'active' && (
                              <HistoryCode code={t.code} asset={a.id} run={run} />
                            )}
                          </div>
                          {desk.manager && t.state !== 'retired' && (
                            <button
                              className={s.back}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    'Retire ' + t.code + ' permanently? Its public page will stop working.',
                                  )
                                )
                                  void run('retire', { code: t.code, asset: t.asset });
                              }}
                            >
                              Retire
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {labels.length > limit && (
                      <button className={s.alt} onClick={() => setLimit(limit + 20)}>
                        Show more
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}

export default function SmartTags() {
  const { business, user, supervisor, supervisorLoading, supervisorError, packPilot, pilotLoading } =
    useAuth();
  return (
    <AppShell title="SmartTags" subtitle="Connect a sticker to a machine and manage service requests.">
      {supervisorLoading || pilotLoading ? (
        <p role="status">Checking access…</p>
      ) : supervisorError ? (
        <button className={s.alt} onClick={() => window.location.reload()}>
          Retry access check
        </button>
      ) : (packPilot || (supervisor?.active && supervisor.businessId === business?.id)) &&
        business &&
        user ? (
        <Suspense fallback={<p>Opening SmartTags…</p>}>
          <Workspace businessId={business.id} key={user.id + business.id} />
        </Suspense>
      ) : supervisor ? (
        <Link className={s.link} href="/supervisor">
          Open supervisor test access <ArrowRight size={16} />
        </Link>
      ) : (
        <div className={s.panel}>
          <p>This workspace does not have access to the private SmartTag pilot.</p>
          <Link className={s.link} href="/dashboard">
            Back to dashboard
          </Link>
        </div>
      )}
    </AppShell>
  );
}
