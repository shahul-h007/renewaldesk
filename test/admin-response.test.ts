import assert from 'node:assert/strict';
import { checkAdminResponse } from '../lib/admin-response';
async function verify() {
  const original = global.fetch;
  try {
    const headers = {
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    };
    const signal = new AbortController().signal;
    let called = false;
    global.fetch = async (url, init) => {
      assert.equal(url, '/admin');
      assert.equal(init?.redirect, 'manual');
      assert.equal(init?.method, 'HEAD');
      assert.equal(init?.credentials, 'same-origin');
      assert.equal(init?.cache, 'no-store');
      called = true;
      return new Response(null, { headers });
    };
    assert.match(await checkAdminResponse(signal), /^\d+ ms$/);
    assert.ok(called);
    for (const status of [302, 307, 401, 403, 404, 500, 503]) {
      global.fetch = async () => new Response(null, { status, headers });
      assert.equal(await checkAdminResponse(signal), 'Unavailable');
    }
    global.fetch = async () => new Response(null, { status: 200 });
    assert.equal(await checkAdminResponse(signal), 'Unavailable');
    global.fetch = async () => {
      throw new Error('offline');
    };
    assert.equal(await checkAdminResponse(signal), 'Unavailable');
    const closed = new AbortController();
    closed.abort();
    assert.equal(await checkAdminResponse(closed.signal), 'Unavailable');
    console.log('PASS: only a protected response produces a timing reading.');
  } finally {
    global.fetch = original;
  }
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
