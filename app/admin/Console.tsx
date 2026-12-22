'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  BookOpenCheck,
  Building2,
  ChevronRight,
  CircleCheck,
  CreditCard,
  Headphones,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Package,
  Printer,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react';
import { DeletionReview, type Deletion } from './DeletionReview';
import { QRCodeSVG } from 'qrcode.react';
import { createClient } from '@/lib/supabase/client';
import { checkAdminResponse } from '@/lib/admin-response';
const nav = [
  ['dashboard', 'Overview', LayoutGrid],
  ['shops', 'Businesses', Building2],
  ['orders', 'Sticker orders', Package],
  ['tickets', 'Support', Headphones],
  ['billing', 'Payments', CreditCard],
  ['health', 'System health', Activity],
  ['audit', 'Activity log', BookOpenCheck],
] as const;
type Section = (typeof nav)[number][0] | 'details';
type Scope = { id: string; name: string };
type View = { section: Section; page: number; q: string; shop?: Scope; ticket?: string };
type Business = Scope & {
  plan: string;
  status: string;
  capacity: number;
  customers: number;
  people: number;
  trial: string;
  ends: string;
  cancelling: boolean;
  pilot: boolean;
};
type Detail = Omit<Business, 'people'> & {
  pilotUntil?: string;
  mayInvite: boolean;
  complimentary?: {
    version: string | null;
    blocked: string | null;
    current: boolean;
    effective: boolean;
    capacity: number | null;
    ends: string;
    reason: string;
    action: string;
  };
  people: { name: string; role: string; last: string }[];
  archived: number;
  assets: number;
  assigned: number;
  unused: number;
};
type Customer = Scope & { phone: string; archived: boolean; appliances: number };
type Order = Scope & {
  shop: string;
  amount: number;
  status: string;
  blocked: boolean;
  paid: string;
  tracking: string;
  courier: string;
  prepared: string;
  created: string;
};
type Ticket = Scope & { shop: string; category: string; updated: string; state: string };
type Payment = Scope & {
  plan: string;
  created: string;
  reference: string;
  currency: string;
  amount: number;
  status: string;
};
type Audit = {
  seq: number;
  operation: string;
  record_id: string;
  shop: string;
  actor: string;
  reason: string;
  happened: string;
};
type Thread = { state: string; messages: { id: number; sender: string; body: string; created: string }[] };
type Label = { code: string; token: string };
type Popup =
  | Deletion
  | { kind: 'order'; item: Order; address: string }
  | { kind: 'print'; item: Order; labels: Label[] }
  | { kind: 'ticket'; thread: Thread; item: Ticket }
  | { kind: 'reveal'; name: string; phone: string }
  | { kind: 'access'; action: 'grant' | 'replace' | 'revoke' }
  | { kind: 'trial' };
type Info = {
  users: number;
  active: number;
  customers: number;
  shops: number;
  paying: number;
  trials: number;
  orders: number;
  open: number;
  failures: number;
  now: string;
  inbox: {
    id: string;
    shop: string;
    name: string;
    section: 'orders' | 'tickets';
    label: string;
    moment: string;
  }[];
};
type Health = {
  db: number;
  active: number;
  connections: number;
  max: number;
  payments: number;
  failed: number;
  alerts: number;
  now: string;
  samples: {
    at: string;
    db_bytes: number;
    cpu: number | null;
    memory: number | null;
    files: number | null;
    disk: number | null;
    site_ms: number | null;
    connected: number;
  }[];
};
type Data = Partial<Info & Health & Detail> & {
  rows?: (Customer | Audit | Ticket | Order | Payment | Business)[];
  software?: number;
  packs?: number;
  refunds?: number;
};
const when = (s?: string) =>
  s
    ? new Date(s).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : '—';
const rupees = (n: number) => '₹' + (n / 100).toLocaleString('en-IN');
const label = (s: string) => {
  const display: Record<string, string> = {
    business_v2_annual: 'Business annual',
    business_v2_monthly: 'Business monthly',
    pack_50: '50 SmartTags',
  };
  if (Object.prototype.hasOwnProperty.call(display, s)) return display[s];
  return s ? s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ') : 'No plan';
};
const expiry = (s?: string) =>
  s
    ? new Date(s).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : '—';
const code = (s: string) => '#' + s.slice(0, 8).toUpperCase();
const size = (n?: number | null) =>
  n == null
    ? 'Unknown'
    : n > 1073741824
      ? (n / 1073741824).toFixed(2) + ' GB'
      : (n / 1048576).toFixed(1) + ' MB';
function Badge({ value }: { value: string }) {
  return (
    <span
      className={
        'badge ' +
        (['failed', 'Open', 'requested', 'past_due', 'Review'].includes(value)
          ? 'warn'
          : ['active', 'captured', 'received', 'Resolved'].includes(value)
            ? 'good'
            : '')
      }
    >
      {label(value)}
    </span>
  );
}
function Tile({
  title,
  value,
  hint,
  children,
  onClick,
}: {
  title: string;
  value: string | number;
  hint: string;
  children?: ReactNode;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span>
        {title}
        {children}
      </span>
      <strong>{value.toLocaleString('en-IN')}</strong>
      <small>{hint}</small>
    </>
  );
  return onClick ? (
    <button className="tile" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="tile">{content}</div>
  );
}
function Dashboard({ d, go }: { d: Info; go: (section: Section, q?: string) => void }) {
  return (
    <>
      <div className="tiles">
        <Tile
          title="Businesses"
          value={d.shops}
          hint={d.paying + ' paid · ' + d.trials + (d.trials === 1 ? ' trial' : ' trials')}
          onClick={() => go('shops')}
        >
          <Building2 />
        </Tile>
        <Tile
          title="Active customers"
          value={d.customers}
          hint="Across live shops"
          onClick={() => go('shops')}
        >
          <UsersRound />
        </Tile>
        <Tile
          title="Packs to ship"
          value={d.orders}
          hint="50 stickers per pack"
          onClick={() => go('orders')}
        >
          <Package />
        </Tile>
        <Tile
          title="Needs a reply"
          value={d.open}
          hint="Open support tickets"
          onClick={() => go('tickets', 'Open')}
        >
          <Headphones />
        </Tile>
      </div>
      <div className="split">
        <section className="panel">
          <div className="bar">
            <h2>Needs attention</h2>
            <small>Oldest first</small>
          </div>
          {d.inbox.map((r) => (
            <button key={r.id} className="line" onClick={() => go(r.section, r.id.slice(0, 8))}>
              <span className={'symbol ' + r.section}>
                {r.section === 'orders' ? <Package /> : <Headphones />}
              </span>
              <span className="grow">
                <strong>{r.name}</strong>
                <small>
                  {code(r.id)} · {when(r.moment)}
                </small>
              </span>
              <span className="status">{r.label}</span>
              <ChevronRight />
            </button>
          ))}
          {!d.inbox.length && <p className="empty">You’re caught up on orders and support.</p>}
          <small>Updated {when(d.now)} IST</small>
        </section>
        <div className="stack">
          <section className="panel dark">
            <div className="kicker">Account activity</div>
            <h2>
              {d.active} <span>of {d.users}</span>
            </h2>
            <p>Registered users who signed in during the last 30 days</p>
            <progress value={d.active} max={d.users || 1} />
          </section>
          <section className="panel">
            <h2>Quick checks</h2>
            <button className="line" onClick={() => go('billing', 'failed')}>
              <CreditCard />
              <span className="grow">
                Failed payments<small>Last 7 days</small>
              </span>
              {d.failures}
              <ChevronRight />
            </button>
            <button className="line" onClick={() => go('health')}>
              <Activity />
              <span className="grow">System health</span>
              <ArrowUpRight />
            </button>
          </section>
        </div>
      </div>
      <small>
        Business and customer totals exclude supervisor test shops. Sign-ins count individual accounts.
      </small>
    </>
  );
}
function HealthView({ d, retry }: { d: Health; retry: () => void }) {
  const s = d.samples[0],
    stale = !s || Date.parse(d.now) - Date.parse(s.at) > 900000;
  const useDevice = stale || s?.site_ms == null;
  const [response, setResponse] = useState<string>('Checking…');
  useEffect(() => {
    if (!useDevice) return;
    const controller = new AbortController();
    setResponse('Checking…');
    void checkAdminResponse(controller.signal).then((reading) => {
      if (!controller.signal.aborted) setResponse(reading);
    });
    return () => controller.abort();
  }, [d.now, useDevice]);
  const pc = (n?: number | null) => (n == null || stale ? 'Unknown' : n + '%'),
    hint = (n?: number | null) => stale ? 'No recent sample' : n == null ? 'No provider reading' : when(s.at);
  return (
    <>
      <div className="tiles">
        <Tile title="Database" value={size(d.db)} hint="Database size" />
        <Tile
          title="Connections"
          value={d.connections + ' / ' + d.max}
          hint={d.active === 1 ? '1 active query' : d.active + ' active queries'}
        />
        <Tile title="CPU" value={pc(s?.cpu)} hint={hint(s?.cpu)} />
        <Tile title="Memory in use" value={pc(s?.memory)} hint={hint(s?.memory)} />
        <Tile title="Disk in use" value={pc(s?.disk)} hint={hint(s?.disk)} />
        <Tile title="File storage" value={size(stale ? null : s?.files)} hint={hint(s?.files)} />
        {stale || s?.site_ms == null ? (
          <Tile title="Admin response" value={response} hint="From this device" />
        ) : (
          <Tile title="Site response" value={s.site_ms < 0 ? 'Failed' : s.site_ms + ' ms'} hint={hint(s.site_ms)} />
        )}
        <Tile title="Payment events" value={d.payments} hint="Failed webhooks" />
      </div>
      <section className="panel">
        <h2>Operational alerts</h2>
        <p>
          Email alerts are off. Check Sticker orders and Support for new requests.
        </p>
        <p>
          {d.alerts} due now · {d.failed} out of retries · Checked {when(d.now)} IST
        </p>
        {d.failed > 0 && <button onClick={retry}>Requeue failed emails</button>}
        {stale && (
          <p className="callout">
            Scheduled monitoring has no recent readings. Check the worker and provider dashboards.
          </p>
        )}
        <div className="actions">
          <a target="_blank" rel="noreferrer" href="https://supabase.com/dashboard">
            Supabase reports ↗︎
          </a>
          <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">
            Vercel deployments ↗︎
          </a>
        </div>
      </section>
      <section className="panel">
        <h2>Recent samples</h2>
        {d.samples.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Time · IST</th>
                  <th>Database</th>
                  <th>Connections</th>
                  <th>CPU</th>
                </tr>
              </thead>
              <tbody>
                {d.samples.map((r) => (
                  <tr key={r.at}>
                    <td>{when(r.at)}</td>
                    <td>{size(r.db_bytes)}</td>
                    <td>{r.connected}</td>
                    <td>{r.cpu == null ? 'Unknown' : r.cpu + '%'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Waiting for the first sample.</p>
        )}
      </section>
    </>
  );
}
function PrintSheet({ item, labels }: { item: Order; labels: Label[] }) {
  const origin = process.env.NEXT_PUBLIC_SMARTTAG_ORIGIN?.replace(/\/$/, '');
  if (!origin || !/^https:\/\/[a-z0-9.-]+$/i.test(origin) || labels.length !== 50)
    return <p role="alert">Check the public SmartTag origin and batch before printing.</p>;
  return (
    <>
      <div className="bar">
        <h2>50 stickers · {code(item.id)}</h2>
        <button className="primary" onClick={() => window.print()}>
          <Printer size={16} /> Print A4
        </button>
      </div>
      <p>Print on A4 at 100% scale with headers off. Each label is 36 × 47 mm. Keep these sheets private.</p>
      <div className="sheet">
        {labels.map((x) => (
          <div key={x.code}>
            <QRCodeSVG level="M" marginSize={4} size={130} value={origin + '/t/' + x.token} />
            <b>{x.code}</b>
            <small>RenewalDesk · Test only</small>
          </div>
        ))}
      </div>
    </>
  );
}
function Overlay({
  close,
  children,
  printing,
}: {
  close: () => void;
  children: ReactNode;
  printing: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Review details"
      className={printing ? 'printing' : ''}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="bar">
        <span className="kicker">Owner review</span>
        <button aria-label="Close" onClick={close}>
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export default function Console({ lock }: { lock: () => void }) {
  const [view, setView] = useState<View>({ section: 'dashboard', page: 0, q: '' }),
    [data, setData] = useState<Data>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState<Popup>(),
    [text, setText] = useState(''),
    [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0),
    [message, setMessage] = useState(''),
    [selection, setSelection] = useState('reply');
  const active = useRef(0),
    inFlight = useRef(false),
    lockRef = useRef(lock);
  lockRef.current = lock;
  const { section, page, q, shop, ticket } = view,
    rows = data?.rows?.slice(0, 20) || [];
  const title = section === 'details' ? shop?.name : nav.find((n) => n[0] === section)?.[1];
  const go = (tab: Section, search = '', scope?: Scope, caseId?: string) => {
    if (inFlight.current) return;
    active.current++;
    setError('');
    setNotice('');
    setPopup(undefined);
    setText(search);
    setData(undefined);
    setView({ section: tab, q: search, page: 0, shop: scope, ticket: caseId });
    window.scrollTo(0, 0);
  };
  const call = useCallback(async (op: string, args: object = {}) => {
    const rpc = op === 'review_deletion' || op === 'confirm_deletion' ? 'rd_admin_deletion' : 'rd_console';
    const { data: result, error: e } = await createClient()
      .rpc(rpc, { op, args })
      .abortSignal(AbortSignal.timeout(15000));
    if (e?.code === '42501' || e?.code === 'PGRST301') lockRef.current();
    if (e || !result)
      throw Error(
        e?.code === '54000'
          ? 'Please wait a minute before retrying.'
          : 'Could not confirm this request. Refresh and check access, connection and status.',
      );
    return result;
  }, []);
  useEffect(() => {
    const execution = active;
    const key = ++execution.current;
    setBusy(true);
    setError('');
    void call(view.section, { shop: view.shop?.id, q: view.q, page: view.page })
      .then((result) => {
        if (active.current === key) setData(result);
      })
      .catch(() => {
        if (active.current === key) {
          setData(undefined);
          setError('Could not load this view. Check your connection or verify access again.');
        }
      })
      .finally(() => {
        if (active.current === key) setBusy(false);
      });
    return () => {
      execution.current++;
    };
  }, [view, refresh, call]);
  useEffect(() => {
    const tick = setInterval(() => {
      if (!document.hidden && !inFlight.current && !popup && (section === 'dashboard' || section === 'health'))
        setRefresh((x) => x + 1);
    }, 60000);
    const recheck = () => {
      if (!document.hidden && !inFlight.current && popup?.kind !== 'print') {
        setPopup(undefined);
        setData(undefined);
        setRefresh((x) => x + 1);
      }
    };
    document.addEventListener('visibilitychange', recheck);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [popup, section]);
  async function act(op: string, args: object = {}, then?: (v: any) => void) {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await call(op, args);
      if (then) then(result);
      else {
        setPopup(undefined);
        setNotice('Change confirmed.');
        setRefresh((x) => x + 1);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action could not be confirmed.');
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  function openOrder(item: Order) {
    void act('address', { id: item.id, shop: item.shop }, (r) =>
      setPopup({ kind: 'order', item, address: r.address }),
    );
  }
  function openTicket(item: Ticket) {
    setMessage('');
    setSelection('reply');
    void act('thread', { id: item.id, shop: item.shop }, (thread) =>
      setPopup({ kind: 'ticket', item, thread }),
    );
  }
  const close = () => {
    if (!inFlight.current) {
      setPopup(undefined);
      setError('');
      setMessage('');
      setRefresh((x) => x + 1);
    }
  };
  const move = (n: number) => {
    if (busy) return;
    setView({ ...view, page: n });
    setData(undefined);
    window.scrollTo(0, 0);
  };
  const details = data as Detail;
  const access = details?.complimentary;
  const order = popup?.kind === 'order' ? popup.item : null;
  const orderIds = { id: order?.id, shop: order?.shop };
  const thread = popup?.kind === 'ticket' ? popup : null;
  function reviewDeletion(scope: Deletion['scope'], target: string) {
    if (!shop || shop.id !== details?.id || ticket) return;
    const shopId = shop.id;
    void act('review_deletion', { kind: scope, shop: shopId, target }, (result) =>
      setPopup({ kind: 'deletion', scope, shopId, target, result }),
    );
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (popup?.kind === 'deletion') {
      const { scope, target, shopId, result } = popup;
      if (!result.review || result.blocked || shop?.id !== shopId || details?.id !== shopId) return;
      void act(
        'confirm_deletion',
        { ...fields, kind: scope, shop: shopId, target, review: result.review },
        (r) => {
          if (!r.ok || r.deleted !== target || r.kind !== scope) {
            setPopup({ ...popup, result: { ...result, review: null, blocked: r.blocked } });
            return;
          }
          setPopup(undefined);
          setData(undefined);
          setText('');
          setNotice(scope === 'business' ? 'Business deleted.' : 'Customer deleted.');
          setView(scope === 'business'
            ? { section: 'shops', q: '', page: 0 }
            : { section: 'details', shop, q: '', page: 0 });
          window.scrollTo(0, 0);
        },
      );
    } else if (order) void act('dispatch', { ...orderIds, ...fields });
    else if (popup?.kind === 'access' && access && shop && shop.id === details.id)
      void act('complimentary', {
        ...fields,
        shop: details.id,
        version: access.version,
        action: popup.action,
      });
    else if (popup?.kind === 'trial') void act('trial', { shop: shop?.id, ...fields });
  };
  const rowItems = () => {
    switch (section) {
      case 'shops':
        return (rows as Business[]).map((r) => (
          <button className="line" key={r.id} onClick={() => go('details', '', { id: r.id, name: r.name })}>
            <span className="symbol">
              <Building2 />
            </span>
            <span className="grow">
              <strong>{r.name}</strong>
              <small>
                {r.people} {r.people === 1 ? 'login' : 'logins'} · {r.customers}{' '}
                {r.customers === 1 ? 'active customer' : 'active customers'}
              </small>
            </span>
            <span className="wide">{label(r.plan)}</span>
            <Badge value={r.status || 'Unassigned'} />
            <ChevronRight />
          </button>
        ));
      case 'details':
        return (rows as Customer[]).map((r) => (
          <div className="line" key={r.id}>
            <span className="grow">
              <strong>
                {r.name} · {r.phone}
              </strong>
              <small>
                {r.appliances} appliances · {code(r.id)}
              </small>
            </span>
            <Badge value={r.archived ? 'Archived' : 'active'} />
            {!ticket && (
              <button
                className="danger"
                aria-label={'Delete customer ' + code(r.id)}
                disabled={busy}
                onClick={() => reviewDeletion('customer', r.id)}
              >
                Delete
              </button>
            )}
            {ticket && (
              <button
                onClick={() => {
                  if (
                    confirm('Reveal this record for the verified support request? This action is logged.')
                  )
                    void act(
                      'reveal',
                      { shop: shop?.id, id: ticket, customer: r.id, reason: 'Verified support request' },
                      (v) => setPopup({ kind: 'reveal', name: v.name, phone: v.phone }),
                    );
                }}
              >
                View
              </button>
            )}
          </div>
        ));
      case 'orders':
        return (rows as Order[]).map((r) => (
          <div className="line" key={r.id}>
            <span className="symbol orders">
              <Package />
            </span>
            <span className="grow">
              <strong>{r.name}</strong>
              <small>
                {code(r.id)} · 50 stickers · {when(r.created)}
              </small>
              <small>
                {r.amount ? rupees(r.amount) + (r.paid ? ' paid' : ' pending') : 'Annual welcome pack'}
                {r.tracking ? ' · ' + r.courier + ' ' + r.tracking : ''}
              </small>
            </span>
            <Badge value={r.blocked ? 'Review' : r.status} />
            {['requested', 'printed', 'dispatched'].includes(r.status) && (
              <button onClick={() => openOrder(r)}>Review</button>
            )}
          </div>
        ));
      case 'tickets':
        return (rows as Ticket[]).map((r) => (
          <button className="line" key={r.id} onClick={() => openTicket(r)}>
            <span className="symbol tickets">
              <Headphones />
            </span>
            <span className="grow">
              <strong>
                {r.name} · {r.category}
              </strong>
              <small>
                {code(r.id)} · {when(r.updated)}
              </small>
            </span>
            <Badge value={r.state} />
            <ChevronRight />
          </button>
        ));
      case 'billing':
        return (rows as Payment[]).map((r) => (
          <div className="line" key={r.id}>
            <span className="grow">
              <strong>{r.name}</strong>
              <small>
                {label(r.plan)} · {when(r.created)} · {r.reference || code(r.id)}
              </small>
            </span>
            <Badge value={r.status} />
            <strong>{r.currency === 'INR' ? rupees(r.amount) : r.currency + ' ' + r.amount / 100}</strong>
          </div>
        ));
      case 'audit':
        return (rows as Audit[]).map((r) => (
          <div className="line" key={r.seq}>
            <span className="grow">
              <strong>{r.operation}</strong>
              <small>
                Operator {code(r.actor)} {r.shop ? ' · Shop ' + code(r.shop) : ''}{' '}
                {r.record_id ? ' · Record ' + code(r.record_id) : ''} {r.reason ? ' · ' + r.reason : ''}
              </small>
            </span>
            <small>{when(r.happened)}</small>
          </div>
        ));
    }
  };

  return (
    <div className="ops console">
      <aside>
        <div className="brand">
          <i>
            <ScanLine size={22} />
          </i>
          RenewalDesk
        </div>
        <div className="kicker">Administration</div>
        <nav aria-label="Owner tools">
          {nav.map(([key, name, Icon]) => (
            <button
              key={key}
              aria-current={(section === 'details' ? 'shops' : section) === key ? 'page' : undefined}
              onClick={() => go(key)}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </nav>
        <div className="sideEnd">
          <div className="security">
            <ShieldCheck />
            <span>
              Owner access<small>Two-step verification</small>
            </span>
          </div>
          <a aria-label="Return to workspace" href="/dashboard">
            <ArrowLeft size={17} /> Workspace
          </a>
          <button
            onClick={() => {
              lock();
              void createClient()
                .auth.signOut({ scope: 'local' })
                .then(({ error }) => {
                  if (!error) window.location.replace('/login');
                });
            }}
          >
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <div>
            <div className="kicker">RenewalDesk · Administration</div>
            <h1>{title}</h1>
          </div>
          <div className="actions">
            <button
              aria-label="Refresh"
              disabled={busy}
              onClick={() => {
                setNotice('');
                setRefresh((x) => x + 1);
              }}
            >
              <RefreshCw size={16} />
              <span className="wide">Refresh</span>
            </button>
            <button
              aria-label="Lock console"
              title="Lock console"
              onClick={() => {
                lock();
                void createClient()
                  .rpc('rd_console', { op: 'lock', args: {} })
                  .then(({ error }) => {
                    if (error) void createClient().auth.signOut({ scope: 'local' });
                  });
              }}
            >
              <LockKeyhole size={16} />
            </button>
          </div>
        </header>
        {busy && (
          <div role="status" className="loading">
            Updating…
          </div>
        )}
        {error && !popup && <p role="alert">{error}</p>}
        {notice && (
          <p role="status" className="ok">
            <CircleCheck size={16} />
            {notice}
          </p>
        )}
        {shop && (
          <button onClick={() => (section === 'details' ? go('shops') : go('details', '', shop))}>
            <ArrowLeft size={16} />
            {section === 'details' ? 'All businesses' : shop.name}
          </button>
        )}
        {data && section === 'dashboard' && <Dashboard d={data as Info} go={go} />}
        {data && section === 'health' && <HealthView d={data as Health} retry={() => void act('retry')} />}
        {data && section === 'details' && (
          <>
            <div className="tiles">
              <Tile title="Customers" value={details.customers} hint={details.archived + ' archived'} />
              <Tile
                title="Appliances"
                value={details.assets}
                hint={details.people.length + ' shop accounts'}
              />
              <Tile
                title="SmartTags"
                value={details.assigned}
                hint={details.unused + ' unused · ' + (details.pilot ? 'Pilot' : 'Standard')}
              />
              <Tile
                title="Customer limit"
                value={(access?.effective ? access.capacity : details.capacity) ?? '—'}
                hint={access?.effective ? 'Complimentary' : label(details.plan)}
              />
            </div>
            <section className="panel">
              <div className="bar">
                <h2>Subscription</h2>
                <Badge value={details.status || 'Unassigned'} />
              </div>
              <p>
                {label(details.plan)} · {details.cancelling ? 'Cancels at period end' : 'Period end'}{' '}
                {expiry(details.ends || details.trial)}
              </p>
              <div className="actions">
                <button onClick={() => go('billing', '', shop)}>Payments</button>
                <button onClick={() => go('orders', '', shop)}>Sticker orders</button>
                <button onClick={() => go('tickets', '', shop)}>Support</button>
                {details.mayInvite && (
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          'Enable SmartTags for this paid shop for up to 30 days? This does not change its plan or collect payment.',
                        )
                      )
                        void act('invite', { shop: shop?.id });
                    }}
                  >
                    {details.pilot ? 'Renew pilot' : 'Invite to SmartTags'}
                  </button>
                )}
                {details.pilot && (
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          'Pause the shop’s pilot workspace? Existing published scan cards remain available. Complete pending shipments first.',
                        )
                      )
                        void act('pause', { shop: shop?.id });
                    }}
                  >
                    Pause pilot
                  </button>
                )}
                {details.status === 'trialing' && (
                  <button onClick={() => setPopup({ kind: 'trial' })}>Extend trial</button>
                )}
              </div>
              {access && (
                <section aria-label="Complimentary access">
                  <h3>Complimentary access</h3>
                  {access.current ? (
                    <p>
                      {access.effective ? 'Active' : 'Inactive'} ·{' '}
                      {access.capacity?.toLocaleString('en-IN')} customers · Ends {when(access.ends)} IST
                      · {access.reason}
                    </p>
                  ) : access.version ? (
                    <p>
                      {access.action === 'revoke' ? 'Revoked' : 'Expired'} · {access.reason}
                    </p>
                  ) : null}
                  <p>
                    {access.blocked || 'Temporary customer limit. No charge, auto-renewal or stickers.'}
                  </p>
                  <div className="actions">
                    {!access.blocked && (
                      <button
                        disabled={busy || details.customers > 1000}
                        onClick={() =>
                          setPopup({ kind: 'access', action: access.current ? 'replace' : 'grant' })
                        }
                      >
                        {access.current ? 'Change access' : 'Grant access'}
                      </button>
                    )}
                    {access.current && (
                      <button
                        disabled={busy}
                        onClick={() => setPopup({ kind: 'access', action: 'revoke' })}
                      >
                        Revoke access
                      </button>
                    )}
                  </div>
                  {!access.blocked && details.customers > 1000 && (
                    <small>Over the 1,000 customer limit.</small>
                  )}
                </section>
              )}
              {details.pilot && <small>SmartTag pilot through {expiry(details.pilotUntil)}</small>}
              <details>
                <summary>Shop accounts · {details.people.length}</summary>
                {details.people.map((p, i) => (
                  <div className="line" key={i}>
                    {p.name} · {p.role}
                    <small>Last login {when(p.last)}</small>
                  </div>
                ))}
              </details>
            </section>
          </>
        )}
        {data && section === 'billing' && (
          <>
            <div className="tiles">
              <Tile title="Software" value={rupees(data.software || 0)} hint="Captured · 30 days" />
              <Tile title="Sticker orders" value={rupees(data.packs || 0)} hint="Captured · 30 days" />
              <Tile title="Refunded records" value={data.refunds || 0} hint="Updated · 30 days" />
            </div>
            <small>
              Totals cover {shop ? shop.name : 'all live shops'} before fees. Search filters the list only.{' '}
              <a href="https://dashboard.razorpay.com/" target="_blank" rel="noopener noreferrer">
                Review refunds in Razorpay ↗︎
              </a>
            </small>
          </>
        )}
        {data && section !== 'health' && section !== 'dashboard' && (
          <section className="panel">
            <div className="bar">
              <h2>
                {section === 'details'
                  ? 'Customer records'
                  : section === 'audit'
                    ? 'Recent owner activity'
                    : shop?.name || title}
              </h2>
              <button className="mobileOnly" onClick={() => go('dashboard')}>
                Overview
              </button>
            </div>
            {section === 'details' && (
              <p>
                {ticket
                  ? 'Reviewing ticket ' + code(ticket) + '. Only open the affected customer record.'
                  : 'Contact details are masked. Open an active support ticket to review a specific record.'}
              </p>
            )}
            {section !== 'audit' && (
              <form
                className="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  go(section, text, shop, ticket);
                }}
              >
                <Search size={17} />
                <input
                  aria-label="Search records"
                  autoComplete="off"
                  maxLength={180}
                  value={text}
                  placeholder={
                    section === 'details'
                      ? 'Last 3 phone digits or ID'
                      : section === 'shops'
                        ? 'Business, owner email or tag code'
                        : 'Business, status or reference'
                  }
                  onChange={(e) => setText(e.target.value)}
                />
                {q && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => go(section, '', shop, ticket)}
                  >
                    <X size={14} />
                  </button>
                )}
                <button disabled={busy} type="submit">
                  Search
                </button>
              </form>
            )}
            {rowItems()}
            {!rows.length && <p className="empty">{q ? 'No matching records.' : 'No records yet.'}</p>}
            {(page > 0 || (data.rows?.length || 0) > 20) && (
              <div className="bar">
                <button disabled={!page || busy} onClick={() => move(page - 1)}>
                  Previous
                </button>
                Page {page + 1}
                <button disabled={busy || (data.rows?.length || 0) < 21} onClick={() => move(page + 1)}>
                  Next
                </button>
              </div>
            )}
          </section>
        )}
        {data && section === 'details' && !ticket && (
          <section className="panel deletion">
            <h2>Delete business</h2>
            <p>Review the entire workspace and its customer records before permanently removing it.</p>
            <div className="actions">
              <button className="danger" disabled={busy} onClick={() => reviewDeletion('business', details.id)}>
                Delete business
              </button>
            </div>
          </section>
        )}
        <footer>
          <ShieldCheck size={14} /> Private · Activity logged · Times in India
        </footer>
      </main>
      {popup && (
        <Overlay close={close} printing={popup.kind === 'print'}>
          {error && <p role="alert">{error}</p>}
          {popup.kind === 'deletion' && (
            <DeletionReview request={popup} busy={busy} close={close} submit={submit} />
          )}
          {order && popup.kind === 'order' && (
            <>
              <h2>
                {order.name} · {code(order.id)}
              </h2>
              <p>50 stickers · {order.amount ? rupees(order.amount) : 'Annual welcome pack'}</p>
              <div className="callout">
                <b>Delivery address</b>
                <p>{popup.address}</p>
              </div>
              {order.blocked || (!order.paid && order.amount > 0) ? (
                <p>
                  Printing is locked until payment is verified. Check the payment record before continuing.
                </p>
              ) : order.status === 'requested' ? (
                <div className="actions">
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() =>
                      void act('print', orderIds, (v) =>
                        setPopup({ kind: 'print', item: order, labels: v.labels }),
                      )
                    }
                  >
                    <Printer size={16} /> {order.prepared ? 'Open same sheet' : 'Prepare 50 QR codes'}
                  </button>
                  {order.prepared && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            'Confirm all 50 stickers are printed and checked? The print link will close permanently.',
                          )
                        )
                          void act('printed', orderIds);
                      }}
                    >
                      Confirm printed
                    </button>
                  )}
                </div>
              ) : order.status === 'printed' ? (
                <form onSubmit={submit}>
                  <label>
                    Courier
                    <input name="courier" required minLength={2} maxLength={60} />
                  </label>
                  <label>
                    Tracking ID
                    <input required name="tracking" minLength={3} maxLength={64} />
                  </label>
                  <button className="primary" disabled={busy}>
                    Mark as shipped
                  </button>
                </form>
              ) : (
                <p>
                  {order.courier} · {order.tracking} · Waiting for shop confirmation.
                </p>
              )}
            </>
          )}
          {thread && (
            <>
              <h2>
                {thread.item.name} · {thread.item.category}
              </h2>
              <div className="actions">
                <Badge value={thread.thread.state} />
                <button
                  onClick={() =>
                    go(
                      'details',
                      '',
                      { id: thread.item.shop, name: thread.item.name },
                      thread.thread.state === 'Resolved' ? undefined : thread.item.id,
                    )
                  }
                >
                  Open shop record <ArrowUpRight size={15} />
                </button>
              </div>
              <div className="chat">
                {thread.thread.messages.map((m) => (
                  <article className={'bubble ' + (m.sender === 'Private note' ? 'note' : '')} key={m.id}>
                    <b>{m.sender}</b>
                    <small>{when(m.created)}</small>
                    <p>{m.body}</p>
                  </article>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(
                    selection,
                    { id: thread.item.id, shop: thread.item.shop, body: message },
                    (result) => {
                      setMessage('');
                      setPopup({ ...thread, thread: result });
                    },
                  );
                }}
              >
                <label>
                  Message type
                  <select value={selection} onChange={(e) => setSelection(e.target.value)}>
                    <option value="reply">Reply to shop</option>
                    <option value="note">Private note</option>
                  </select>
                </label>
                <label>
                  {selection === 'note' ? 'Visible only to operators' : 'Visible to shop managers'}
                  <textarea
                    maxLength={1600}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={3}
                  />
                </label>
                <div className="actions">
                  <button className="primary" disabled={busy || message.trim().length < 2}>
                    {selection === 'reply' ? 'Send reply' : 'Save private note'}
                  </button>
                  {thread.thread.state === 'Waiting' && (
                    <button
                      type="button"
                      disabled={busy || !!message}
                      onClick={() => void act('resolve', { shop: thread.item.shop, id: thread.item.id })}
                    >
                      Resolve ticket
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
          {popup.kind === 'reveal' && (
            <>
              <h2>Customer contact</h2>
              <p>
                {popup.name} · {popup.phone}
              </p>
              <small>This review is logged. Close it when you finish.</small>
            </>
          )}
          {popup.kind === 'access' && access && (
            <form onSubmit={submit}>
              <h2>
                {popup.action === 'revoke' ? 'Revoke' : popup.action === 'replace' ? 'Change' : 'Grant'}{' '}
                complimentary access
              </h2>
              <p>
                <strong>{details.name}</strong> · {details.customers} active customers
              </p>
              {popup.action === 'revoke' ? (
                <p>End the grant immediately. The underlying plan applies. Existing records are kept.</p>
              ) : (
                <>
                  <p>
                    {popup.action === 'replace' ? 'This replaces the current limit and expiry. ' : ''}
                    Access starts now. No payment, automatic renewal, SmartTag pilot or sticker pack. The
                    original trial clock keeps running.
                  </p>
                  <label>
                    Customer limit
                    <select name="capacity" required defaultValue="">
                      <option value="" disabled>
                        Choose a limit
                      </option>
                      <option value="250" disabled={details.customers > 250}>
                        250 active customers
                      </option>
                      <option value="1000">1,000 active customers</option>
                    </select>
                  </label>
                  <label>
                    Duration from now
                    <select name="days" required defaultValue="">
                      <option value="" disabled>
                        Choose a duration
                      </option>
                      {[7, 30, 90].map((n) => (
                        <option key={n} value={n}>
                          {n} days
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label>
                Reason
                <select name="reason" required defaultValue="">
                  <option value="" disabled>
                    Choose a reason
                  </option>
                  <option>Client pilot</option>
                  <option>Service recovery</option>
                  <option>Partner promotion</option>
                  <option>Access correction</option>
                </select>
              </label>
              <label>
                Enter {code(details.id).slice(1)} to confirm the business
                <input
                  name="confirm"
                  required
                  maxLength={8}
                  minLength={8}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </label>
              <small>Your decision and reason will appear in the activity log.</small>
              <button className="primary" disabled={busy}>
                {popup.action === 'revoke'
                  ? 'Confirm revocation'
                  : popup.action === 'replace'
                    ? 'Confirm change'
                    : 'Confirm grant'}
              </button>
            </form>
          )}
          {popup.kind === 'trial' && (
            <form onSubmit={submit}>
              <h2>Give {shop?.name} 7 more days?</h2>
              <p>This one-time extension is logged. It does not start billing.</p>
              <label>
                Reason
                <select name="reason" required defaultValue="">
                  <option value="" disabled>
                    Select a reason
                  </option>
                  <option>Trial onboarding delay</option>
                  <option>Service interruption</option>
                </select>
              </label>
              <button className="primary" disabled={busy}>
                Confirm extension
              </button>
            </form>
          )}
          {popup.kind === 'print' && <PrintSheet item={popup.item} labels={popup.labels} />}
        </Overlay>
      )}
    </div>
  );
}
