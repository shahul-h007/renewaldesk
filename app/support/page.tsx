'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { ArrowLeft, MessageSquarePlus } from 'lucide-react';
import '../admin/console.css';
type Ticket = { id: string; state: string; category: string; updated: string };
type Message = { id: number; body: string; sender: string; created: string };
function Help({ shop }: { shop: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [id, setId] = useState(''),
    [thread, setThread] = useState<Message[]>([]),
    [category, setCategory] = useState('Billing'),
    [body, setBody] = useState(''),
    [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const run = useCallback(
    async (op: string, args: Record<string, string> = {}) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      setMessage('');
      try {
        const { data, error } = await createClient()
          .rpc('rd_shop_support', { b: shop, op, args })
          .abortSignal(AbortSignal.timeout(10000));
        if (error || !data) {
          if (error?.code === '42501') {
            setTickets([]);
            setThread([]);
            setId('');
          }
          throw Error(error?.code || '');
        }
        if (op === 'list') {
          setTickets(data.tickets);
          setId('');
          setThread([]);
        } else {
          setThread(data.messages);
          setId(data.id);
        }
        setBody('');
      } catch (e) {
        setMessage(
          e instanceof Error && e.message === '54000'
            ? 'Please use an existing ticket or wait before sending again.'
            : 'Could not confirm that request. Check your ticket list before retrying.',
        );
      } finally {
        setBusy(false);
        lock.current = false;
      }
    },
    [shop],
  );
  useEffect(() => {
    void run('list');
  }, [run]);
  const active = id && id !== 'new';
  return (
    <div className="ops help">
      <section className="panel">
        <div className="bar">
          <h2>{active ? 'Ticket #' + id.slice(0, 8) : id ? 'New request' : 'Your requests'}</h2>
          {id ? (
            <button disabled={busy} onClick={() => void run('list')}>
              <ArrowLeft size={16} />
              All requests
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                setId('new');
                setMessage('');
              }}
            >
              <MessageSquarePlus size={16} /> New request
            </button>
          )}
        </div>
        {!id ? (
          <>
            <p>
              Ask RenewalDesk about your account, payments or stickers. Service requests from your customers
              stay in SmartTags.
            </p>
            {tickets.map((t) => (
              <button
                className="line"
                key={t.id}
                disabled={busy}
                onClick={() => void run('thread', { id: t.id })}
              >
                <span>
                  <strong>{t.category}</strong>
                  <small>
                    #{t.id.slice(0, 8)} · {new Date(t.updated).toLocaleDateString('en-IN')}
                  </small>
                </span>
                <span className="badge">{t.state}</span>
              </button>
            ))}
            {!tickets.length && !busy && !message && <p>No requests yet.</p>}
            <button onClick={() => void run('list')} disabled={busy}>
              Refresh
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(active ? 'reply' : 'open', active ? { id, body } : { category, body });
            }}
          >
            {active ? (
              thread.map((m) => (
                <article className="bubble" key={m.id}>
                  <strong>{m.sender}</strong>
                  <small>{new Date(m.created).toLocaleString('en-IN')}</small>
                  <p>{m.body}</p>
                </article>
              ))
            ) : (
              <label>
                Topic
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {['Billing', 'Delivery', 'SmartTag', 'Account', 'Other'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {active ? 'Reply to support' : 'How can we help?'}
              <textarea
                required
                rows={4}
                maxLength={1600}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <small>
              Use an order reference or the last three phone digits. Leave out passwords, verification codes
              and customer details. Managers in this shop can read this thread.
            </small>
            <button className="primary" disabled={busy || body.trim().length < 2}>
              {active ? 'Send reply' : 'Send request'}
            </button>
          </form>
        )}
        {busy && <p role="status">Checking…</p>}
        {message && <p role="alert">{message}</p>}
      </section>
    </div>
  );
}
export default function Support() {
  const { business, user } = useAuth();
  return (
    <AppShell title="Help & support" subtitle="Contact RenewalDesk and follow your requests.">
      {business && user && business.role !== 'staff' ? (
        <Help shop={business.id} key={business.id + user.id} />
      ) : (
        <p>Ask a shop owner or manager to open a support request.</p>
      )}
    </AppShell>
  );
}
