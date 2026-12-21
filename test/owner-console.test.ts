import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './ops-fixture';
async function checks() {
  const {
    db,
    actor,
    scalar,
    service,
    manage,
    shop,
    tags,
    worker,
    owner,
    shopper,
    other,
    staff,
    a,
    b,
    c,
    person,
    privatePerson,
    session,
    factor,
  } = await fixture();
  try {
    const access = () => scalar('select public.rd_admin_access()');
    await db.exec('set role anon');
    await assert.rejects(access());
    await assert.rejects(manage('dashboard'));
    await actor(shopper);
    assert.equal(await access(), null);
    await assert.rejects(manage('dashboard', { role: 'admin' }));
    await assert.rejects(worker('claim'));
    await assert.rejects(scalar('select * from rd_ops.owners'));
    await actor(owner, 'aal1');
    assert.equal((await access()).state, 'challenge');
    await assert.rejects(manage('orders'));
    await actor(owner, 'aal2', 901);
    await assert.rejects(manage('shops'));
    await actor(owner);
    assert.equal((await access()).state, 'ready');
    const home = await manage('dashboard');
    assert.deepEqual([home.users, home.shops, home.customers, home.paying], [4, 3, 2, 2]);
    assert.equal((await manage('shops', { q: 'shop@example.invalid' })).rows.length, 1);
    assert.equal((await manage('details', { shop: a })).rows[0].phone, '•••• 123');
    for (const op of ['shops', 'billing', 'health', 'audit', 'tickets', 'orders'])
      assert.ok(await manage(op));
    await assert.rejects(manage('role'));
    await assert.rejects(manage('invite', { shop: c }));
    await manage('invite', { shop: b });
    assert.equal((await manage('details', { shop: b })).pilot, true);
    await manage('pause', { shop: b });
    assert.equal((await manage('details', { shop: b })).pilot, false);
    await db.exec('reset role;update rd_ops.release_gate set welcome=false,refills=false;');
    await actor(owner);
    await assert.rejects(manage('invite', { shop: b }));
    await actor(shopper);
    await assert.rejects(
      tags(a, 'order', { included: true, destination: 'Example delivery location', key: randomUUID() }),
    );
    await db.exec('reset role;update rd_ops.release_gate set welcome=true,refills=true;');
    await actor(owner);

    await manage('trial', { shop: c, reason: 'Trial onboarding delay' });
    await assert.rejects(manage('trial', { shop: c, reason: 'Trial onboarding delay' }));
    await assert.rejects(manage('trial', { shop: a, reason: 'Service interruption' }));
    console.log('Passed owner, MFA age, role boundaries, dashboard and trial tests.');
    await actor(shopper);
    const ticket = await shop(a, 'open', { category: 'Account', body: 'Please review my customer.' });
    assert.equal(ticket.messages.length, 1);
    const t = { id: ticket.id, shop: a };
    await actor(other);
    await assert.rejects(shop(b, 'thread', t));
    await assert.rejects(shop(a, 'reply', { ...t, body: 'Wrong shop' }));
    await assert.rejects(tags(b));
    await actor(staff);
    await assert.rejects(shop(a));
    await actor(owner);
    await assert.rejects(manage('resolve', t));
    const reveal = { ...t, reason: 'Verified support request', customer: person };
    await assert.rejects(manage('reveal', { ...reveal, customer: privatePerson }));
    await assert.rejects(manage('reveal', { ...reveal, shop: b }));
    assert.equal((await manage('reveal', reveal)).phone, '9876500123');
    await manage('note', { ...t, body: 'Internal only' });
    await manage('reply', { ...t, body: 'Please retry.' });
    await manage('resolve', t);
    await assert.rejects(manage('reveal', reveal));
    await actor(shopper);
    assert.ok(!JSON.stringify(await shop(a, 'thread', t)).includes('Internal only'));
    await shop(a, 'reply', { ...t, body: 'Reopen please' });
    assert.equal((await shop(a)).tickets[0].state, 'Open');
    console.log('Passed ticket isolation, private notes, masked records and reason-gated reveals.');
    const order = {
      included: true,
      destination: 'Example delivery location, Kochi 682024',
      key: randomUUID(),
    };
    await actor(staff);
    await assert.rejects(tags(a, 'order', order));
    await actor(shopper);
    await assert.rejects(tags(a, 'order', { ...order, included: false }));
    const first = await tags(a, 'order', order);
    const pack = { id: first.pack.id, shop: a };
    assert.equal((await tags(a, 'order', order)).pack.id, pack.id);
    await assert.rejects(tags(a, 'receive', { pack: pack.id }));
    await actor(owner);
    await assert.rejects(manage('pause', { shop: a }));
    await assert.rejects(manage('address', { ...pack, shop: b }));
    await assert.rejects(manage('print', pack));
    assert.equal((await manage('address', pack)).address, order.destination);
    const labels = (await manage('print', pack)).labels;
    assert.equal(new Set(labels.map((x: any) => x.token)).size, 50);
    assert.deepEqual((await manage('print', pack)).labels, labels);
    await assert.rejects(manage('dispatch', { ...pack, courier: 'Test', tracking: '123' }));
    await manage('printed', pack);
    await assert.rejects(manage('print', pack));
    await manage('dispatch', { ...pack, courier: 'Demo courier', tracking: 'S123456' });
    await actor(shopper);
    assert.equal((await tags(a)).tags.length, 0);
    assert.equal((await tags(a, 'receive', { pack: pack.id })).tags.length, 50);
    await assert.rejects(tags(a, 'receive', { pack: pack.id }));
    const refill = {
      shop: a,
      id: (await tags(a, 'order', { ...order, included: false, key: randomUUID() })).pack.id,
    };
    await actor(owner);
    await assert.rejects(manage('address', pack));
    await manage('address', refill);
    await assert.rejects(manage('print', refill));
    await service();
    await assert.rejects(manage('dashboard'));
    const job = await worker('claim');
    assert.ok(job.lease);
    await assert.rejects(worker('sent', { id: job.id, lease: randomUUID() }));
    await worker('sent', job);
    assert.equal((await worker('payments'))[0].pack, refill.id);
    const payment = {
      pack: refill.id,
      link: 'plink_Test123',
      amount: 49900,
      currency: 'INR',
      payment: 'pay_Test123',
    };
    await assert.rejects(worker('paid', payment));
    await assert.rejects(worker('bind', { ...payment, url: 'https://example.invalid/123' }));
    await worker('bind', { ...payment, url: 'https://rzp.io/i/Test123' });
    await assert.rejects(worker('paid', { ...payment, amount: 1 }));
    await assert.rejects(worker('paid', { ...payment, currency: 'USD' }));
    await assert.rejects(worker('paid', { ...payment, link: 'plink_Wrong' }));
    await worker('paid', payment);
    await worker('paid', payment);
    await worker('sample', { cpu: 12, ms: 200 });
    await actor(owner);
    assert.equal((await manage('health')).samples[0].cpu, 12);
    assert.equal((await manage('billing')).packs, 49900);
    assert.equal((await manage('print', refill)).labels.length, 50);
    const audit = JSON.stringify(await manage('audit'));
    assert.ok(
      !audit.includes('9876500123') &&
        !audit.includes(order.destination) &&
        !audit.includes(labels[0].token),
    );
    console.log('Passed ordered fulfilment, duplicate payment, batch reuse and delivery checks.');
    await db.exec(`reset role;update auth.sessions set factor_id=gen_random_uuid();`);
    await actor(owner);
    await assert.rejects(manage('orders'));
    await db.exec(
      `reset role;update auth.sessions set factor_id='${factor}';delete from auth.sessions where id='${session}'`,
    );
    await actor(owner);
    await assert.rejects(manage('dashboard'));
    console.log('Passed changed authenticator and revoked session checks.');
  } finally {
    await db.close();
  }
}
checks().catch((e) => {
  console.error(e.message, e.where || e.stack?.slice(0, 450));
  process.exitCode = 1;
});
