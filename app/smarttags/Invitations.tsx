'use client';
import { useState } from 'react';
import { type Desk, type Invite, mobile } from '@/lib/smarttags';
import { useRenewalDesk } from '@/lib/store';
import { AddCustomerModal } from '@/components/AddCustomerModal';
import s from '@/components/Tags.module.css';

type Run = (op: string, args?: Record<string, unknown>) => Promise<boolean>;

export function InviteButton({ code, run, pending }: { code: string; run: Run; pending: boolean }) {
  const [value, setValue] = useState(''),
    [error, setError] = useState('');
  if (pending)
    return value ? (
      <div className={s.notice}>
        <b>Setup code · {value}</b>
        <p>
          Give this to the customer separately. It expires in 24 hours. You cannot retrieve it after
          closing.
        </p>
        <button type="button" className={s.back} onClick={() => setValue('')}>
          Hide code
        </button>
      </div>
    ) : (
      <small>Reserved for registration</small>
    );
  return (
    <>
      <button
        type="button"
        className={s.link}
        onClick={async () => {
          setValue('');
          setError('');
          try {
            const pin = Array.from(crypto.getRandomValues(new Uint8Array(6)), (v) =>
              v.toString(16).padStart(2, '0'),
            )
              .join('')
              .toUpperCase();
            const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin));
            const hash = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
            if (await run('invite', { code, hash })) setValue(pin);
          } catch {
            setError('Use a secure browser to generate a code.');
          }
        }}
      >
        Invite customer
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

function Review({ item, desk, run }: { item: Invite; desk: Desk; run: Run }) {
  const { customers, assets } = useRenewalDesk();
  const [add, setAdd] = useState(false);
  const names = new Map(customers.filter((c) => mobile(c.phone) === item.phone).map((c) => [c.id, c.name]));
  const choices = assets.filter(
    (a) => names.has(a.customerId) && !desk.tags.some((t) => t.state === 'active' && t.asset === a.id),
  );
  return (
    <section className={s.entry}>
      <b>
        {item.code} · {item.name ? 'Awaiting approval' : 'Invitation open'}
      </b>
      {item.phone && item.name && item.appliance ? (
        <>
          <p>
            {item.name} · {item.appliance}
          </p>
          <a className={s.link} href={'tel:+91' + item.phone}>
            Call +91 {item.phone} to verify
          </a>
          {names.size === 0 ? (
            <>
              <button className={s.alt} onClick={() => setAdd(true)}>
                Review new customer
              </button>
              {add && (
                <AddCustomerModal
                  isOpen
                  onClose={() => setAdd(false)}
                  suggested={{ name: item.name, phone: item.phone, appliance: item.appliance }}
                />
              )}
            </>
          ) : choices.length ? (
            <form
              className={s.stack}
              onSubmit={(e) => {
                e.preventDefault();
                const asset = choices.find((a) => a.id === new FormData(e.currentTarget).get('asset'));
                if (asset)
                  void run('attach', {
                    customer: asset.customerId,
                    asset: asset.id,
                    approval: item.id,
                    code: item.code,
                  });
              }}
            >
              <label>
                Matching appliance
                <select name="asset" required defaultValue="">
                  <option value="">Choose a machine</option>
                  {choices.map((a) => (
                    <option key={a.id} value={a.id}>
                      {names.get(a.customerId)} · {a.name} {a.model} {a.location}
                    </option>
                  ))}
                </select>
              </label>
              <label className={s.check}>
                <input type="checkbox" required />I verified the customer and this appliance.
              </label>
              <button className={s.main} disabled={!desk.paid}>
                Approve and link sticker
              </button>
            </form>
          ) : (
            <p>No untagged machine on this number. Review the customer’s appliances first.</p>
          )}
        </>
      ) : (
        <p>Expires {new Date(item.expires).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
      )}
      <button
        type="button"
        className={s.back}
        onClick={() => {
          if (window.confirm('Remove this invitation and any submitted details?'))
            void run('withdraw', { id: item.id, code: item.code });
        }}
      >
        Remove invitation
      </button>
    </section>
  );
}
export function PendingSetups({ desk, run }: { desk: Desk; run: Run }) {
  return (
    <details className={s.panel}>
      <summary className="font-bold cursor-pointer">
        Customer registrations · {desk.invites.filter((i) => i.phone).length} to review ·{' '}
        {desk.invites.length} total
      </summary>
      {desk.invites.map((item) => (
        <Review key={item.id} item={item} desk={desk} run={run} />
      ))}
    </details>
  );
}
