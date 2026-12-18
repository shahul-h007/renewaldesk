# RenewalDesk tests

Run commands from the repository root using Node 24. Start with `npm ci` to install the locked dependencies.

| Command | Coverage |
| --- | --- |
| `npm run test:list` | Print every test, diagnostic and script in this checkout. |
| `npm test` | Run the credential-free test files independently and report all failures. |
| `npm run test:tutorial` | Check the six-step practice flow, saved progress, billing input, service dates and data isolation. |
| `npm run lint` | Check application code with ESLint. |
| `npm run build` | Type-check and build the production app. |
| `npm run test:browser` | Exercise the public demo tutorial at 320, 390, 768 and 1440 pixels. |
| `npm run test:workspace` | Follow sign-in, menus and controls across nine workspace routes using a local Supabase fixture. Runs the SmartTag scan checks afterwards. |
| `npm run test:tags` | Check public scans and registration using Chromium, Next.js and disposable PostgreSQL. |
| `npm run test:viewport` | Check ten public routes at six sizes, plus nine workspace routes when a test session is supplied. |
| `npm run test:integration` | Run the three live Supabase suites against a disposable test environment. |

## Browser checks

Start a local build with `npm run build` and `npm start`. Use a second terminal to run the browser scripts. Set `RD_BROWSER` to the path of Chrome or Chromium, or use the Chromium version installed by Playwright. `RD_BASE_URL` defaults to `http://localhost:3000`.

The [tutorial script](../scripts/tutorial-qa.ts) selects a sample customer, changes the interval, checks the WhatsApp draft, exits, reloads and resumes. It tests incorrect and correct booking responses, validates the fee, checks the next visit date and verifies that the original queue stays unchanged. It checks for unexpected writes and WhatsApp requests. It also checks replay and Escape.

The [viewport script](../scripts/check-viewport-overflow.mjs) checks page width and visible controls. For protected routes, set `RD_TEST_STORAGE` to a Playwright storage-state file for a test workspace. Keep that file outside the repository. The script reports any skipped protected pages.

## Coverage map

| Area | Local test files |
| --- | --- |
| Guided practice | [Practice flow](practice.test.ts), [dialog and older positioning utilities](tutorial-coach-positioning.test.ts), [original lesson engine regression checks](interactive-tutorial.test.ts) |
| Workspace UI | [Menus](dropdown-portal-positioning.test.ts), [undo](queue-status-undo.test.ts) |
| Customer records | [Addresses](customer-address.test.ts), [archive and restore](customer-archive-and-restore.test.ts), [duplicate detection](import-duplicate-detection.test.ts), [missing assets](import-asset-fallback.test.ts) |
| Service work | [Catalog presets](category-catalog-presets.test.ts), [recurrence](recurrence-and-service-types.test.ts), [messages](whatsapp-templates.test.ts), [template prompts](ai-prompt-generator.test.ts), [revenue](analytics-and-revenue.test.ts) |
| Account and storage | [Schema checks](backend-schema-and-rls.test.ts), [loading and persistence](cloud-loading-and-persistence.test.ts), [hardening](security-hardening.test.ts) |
| SmartTags | [Assignments, requests and access](smarttags.test.ts), [signed Business payments](business-payment.test.ts) |
| Billing | [Limits](billing-and-limits.test.ts), [trial rules](trial-and-billing.test.ts), [checkout configuration](razorpay-config-id.test.ts), [webhook simulations](webhook-audit.test.ts) |

The old lesson engine and positioning tests cover legacy utilities. The active tutorial uses [practice state](../lib/practice.ts) and a native dialog. Use the practice and browser tests for that flow.

## Tests that require separate services

The [billing access](billing-access.integration.test.ts) suite checks database permissions. The [isolation](customer-multi-tenant-isolation.test.ts) and [end-to-end](live-e2e-workflow.test.ts) suites create accounts and data. Configure a disposable Supabase project in `.env.local`, review the scripts and set `RD_TEST_WORKSPACE=disposable` before invoking the integration command. The local runner reports these separately.

Additional diagnostics cover [connectivity](check-live-connection.ts), [billing providers](check-billing-db-and-razorpay.ts), [category seeding](verify-remote-category-seeding.ts), [readiness](production-readiness-audit.ts) and [live smoke testing](../scripts/live-production-smoke-test.ts). Review the target environment and side effects before use. These scripts can access remote data, create records or perform cleanup. They run separately from the default tests.


## Signed-in navigation checks

The [workspace test](../scripts/workspace-qa.mjs) uses a synthetic owner, customer, service and payment history. It runs the real application, including the login page and middleware, against an HTTP fixture bound to the loopback interface. It exercises the phone menu, sidebar, Settings links, forms, CSV review, job completion dialog and history. It follows the WhatsApp link in the current tab from both Today and Customers, checks the recipient and draft, then goes back. A local response replaces the external destination so no test data reaches WhatsApp. The fixture rejects unexpected database writes. Confirm the final handoff separately on a phone with WhatsApp installed. No production credentials are required. This checks the UI and routing only. Live database permissions and payments require separate integration tests.

Use a fresh checkout without local credentials. Export these values in both terminals before building and testing, as in [the CI workflow](../.github/workflows/quality.yml).

```sh
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54489
export NEXT_PUBLIC_SUPABASE_ANON_KEY=local-fixture-anon
export NEXT_PUBLIC_SITE_URL=http://localhost:3013
```

In the first terminal run `npm run build && node_modules/.bin/next start -H 127.0.0.1 -p 3013`. In the second, set `RD_BROWSER` as described above and run `npm run test:workspace`. Keep these settings local to the test checkout.


## Sticker and payment checks

The [SmartTag browser check](../scripts/tag-qa.ts) uses the fixture environment above and a production build. It starts a separate local Next server on port 3014 and a loopback API on 54489. Run it separately with `npm run test:tags` or as part of `npm run test:workspace`. Keep both ports free for this check. The API runs the tag procedures from the migrations in disposable PostgreSQL. It checks anonymous service requests, private dates, one-time codes, pending registrations and a fresh scan after retirement.

The local payment test signs fixture events and exercises the webhook route against the migrated test database. Complete hosted Supabase, Razorpay test-mode, mobile WhatsApp and physical print checks with the [pilot guide](../docs/SMARTTAGS.md) before rollout.
