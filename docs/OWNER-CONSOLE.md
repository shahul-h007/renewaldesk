# RenewalDesk owner console

This branch adds the owner console at `/admin`, shop support at `/support`, and an opt-in physical pack flow within `/smarttags`. No admin account is granted by these migrations. Public prices and existing plan limits are unchanged. Start with a disposable staging project. A real Google login, an authenticator and a separate factor approval are needed for a real operator.

## Daily operation

- Use Overview for unshipped packs, unanswered tickets and failed payment counts. It refreshes every minute while visible. Businesses, active customers and accounts are separate totals. The sign-in metric includes all registered accounts. Test shops are excluded from commercial totals.
- Look up a shop by name, full owner email, UUID or the printed short sticker code. Counts and customer records are masked. Open a matching unresolved support ticket to view one verified contact. Confirm why you need it. The database logs the action. Avoid copying private details into replies or notes.
- Account managers use Help & support for tickets. A customer’s appliance issue still reaches the shop in SmartTags. Reply before resolving. A new message reopens the case. Notes are internal. Each thread shows its most recent 80 messages. Shops see the 50 most recent tickets and have a 10-open-ticket limit.
- Extend a qualifying active trial once, by seven days. Use Payments to inspect receipts and open Razorpay for an independently verified refund or dispute. Keep actual payment collection, upgrades and cancellations tied to provider confirmation. No owner button can grant an arbitrary paid plan, edit a customer's service history, impersonate a shop, run SQL or create another administrator.
- Open Sticker orders to check the delivery address and acknowledge a request. Wait for included entitlement or verified payment. Prepare the sheet, print privately, scan samples and verify the 50 labels before confirming print. Reopening the sheet uses the same codes. Confirmation removes the private seed. Mark the pack shipped with courier and tracking. The shop confirms receipt before it can assign labels. The address is removed from the operational record at receipt. Backups follow the hosting retention policy.
- If a payment needs review or a batch is lost, stop fulfilment and open a case. Resolve the provider record and retire compromised labels through a controlled procedure. Do not mark an unpaid order as paid. A verified payment is a point-in-time result. Automatic dispute and refund reconciliation for packs requires further integration.
- Review system health for current database size, active connections, available historical samples and failed jobs. Unknown metrics require checking the worker or hosting console. Check the Vercel and Supabase dashboards for costs, detailed logs, backups, slow queries and provider-specific limits.

## Complimentary access for a client

In Businesses, open the shop and review **Subscription → Complimentary access**. The operator must pass the existing Google and authenticator checks. Choose 250 or 1,000 active customers for 7, 30 or 90 days, select a reason and type the first eight characters of the displayed shop ID. A change replaces the previous term starting now. Revocation is immediate. The activity log records the decision. If the screen is stale, refresh and check the current grant before retrying.

Only businesses without a plan or on a free trial, including expired trials, qualify. A verified active owner is required. Admin memberships, supervisor tests, paid plans, captured payments and open checkouts block grants. A later verified purchase takes precedence. The trial clock continues. When access ends the underlying allowance applies and all records remain. This does not activate SmartTags, packs, payments, or automatic renewals.

For isolated staging, review `supabase/staging/manual-grants.sql` after `access-review.sql`. It wraps the existing console and capacity RPCs, stores decisions privately, and checks new active records in grant workspaces. Apply once after earlier schema patches. Deploy the matching app only after database verification. No grant controls appear on an older database. Rehearse with `node --import tsx test/manual-grants.test.ts` and the local preview launcher.

## Permanent deletion

Open Businesses and select a shop directly. Use Delete next to a masked customer, or Delete business below the records. Check the name, short ID and counts. Cancel if the target is uncertain. The owner must choose a reason and type the displayed phrase within three minutes. Only the most recent review in that session can be confirmed. Reviews and successful deletions are logged. There is no undo button.

- Removing a customer deletes linked assets, service history, schedules, reminders, activities and requests. Linked SmartTags are retired. Other customers and the shop's subscription stay.
- Removing a business deletes its workspace, including archived customers, membership links, support conversations, grants, sticker packs and trial data. Sign-in accounts and the owner audit log remain.
- Close any open SmartTag requests first. Supervisor workspaces, active billing, payment history, checkout links and unfinished or payment-linked sticker orders prevent workspace deletion. Keep payment records intact. The hourly limits per owner are three businesses and twenty customers deleted individually.

Apply `supabase/staging/admin-deletions.sql` once after `manual-grants.sql` with the workspace constraints validated. It installs the review table and authenticated operations without deleting existing records. Rehearse with `node --import tsx test/admin-deletions.test.ts` and the local browser checks. Use only disposable test workspaces. To disable these actions, revoke EXECUTE on both `public.rd_admin_deletion(text,jsonb)` and `rd_ops.admin_deletion(text,jsonb)` from authenticated and deploy the previous UI. The existing console stays unchanged. Keep the private schema inaccessible to client roles.

## Reproduce locally

Use Node 24, Git, Chromium and Poppler in the isolated preview checkout. The browser launcher expects ports 3013, 3014, 3568 and 54489 to be free. It copies the tracked application and test files into a temporary directory, builds against loopback fixtures, checks both pages of the test print sheet, then removes the copy. It leaves the deployment settings and hosted data alone. Set `RD_BROWSER` to your Chromium executable.

```sh
npm ci
npm run lint
npm test
node scripts/check-empty-stage.mjs
RD_BROWSER=/usr/bin/chromium node scripts/check-local-preview.mjs
```

The browser checks use simulated session and HTTP responses. The owner and public SmartTag suites run the database functions in local PostgreSQL. The workspace test checks navigation with a separate fixture. The tests intercept WhatsApp navigation without sending messages. Only use the synthetic QR origin for test sheets.

## Stage the database and identity

1. Back up the staging database and verify recovery. Check that the three previous Business, SmartTags and Supervisor migrations are installed. Apply `20261218090400_owner_console.sql` and then `20261218090500_workspace_links.sql` using the database migration role. The new foreign keys protect new and changed relationships. Existing rows require validation. Each statement is subject to the migration lock and statement timeouts. On large databases, review the index build time before scheduling this work.
2. On staging, run the query below. Review and execute the resulting validation statements in a controlled window. Investigate any older inconsistent relationships with the affected shop. Do not delete records automatically. Retest PostgREST joins that embed related resources because additional foreign keys can change relationship selection.

```sql
select format('alter table %s validate constraint %I',conrelid::regclass,conname)
from pg_constraint
where contype='f' and connamespace='public'::regnamespace
and conname like 'rd\_%' escape '\' and not convalidated;
```

3. Verify the provider's Auth schema contains the standard sessions, factor and JWT fields used by `rd_admin_access`. Enable TOTP and confirm the exact OAuth callback, HTTPS application origin and allowed redirects. Set the production build's `NEXT_PUBLIC_SMARTTAG_ORIGIN` to the canonical HTTPS host without a path. The brand's QR host must stay stable for printed stickers.
4. Have the owner sign in through Google. Independently verify the Auth user UUID, the matching verified Google identity and email. In a trusted database session, replace the example placeholders with those verified identifiers. Confirm exactly one row was returned. This creates an invitation only. There is no email allowlist in client code.

```sql
insert into rd_ops.owners(user_id,identity_id)
select user_id,identity_id from rd_supervisor.verified_google
where user_id='<verified-user-uuid>'::uuid and email=lower('<verified-email>')
returning user_id;
```

5. The invited owner opens `/admin`, sets up their authenticator privately and confirms a code. Verify the nonsecret factor ID shown in person or on a separately trusted channel. Never request a QR seed, code, password or session cookie. An existing authenticator can also be approved. Confirm exactly one update below. A session must have the approved factor and a recent TOTP verification. Test re-verification after lock and after 15 minutes on the actual staging Auth service.

```sql
update rd_ops.owners o set factor_id=f.id
from auth.mfa_factors f
where o.user_id='<verified-user-uuid>'::uuid and f.user_id=o.user_id
and f.id='<verified-factor-uuid>'::uuid and f.status='verified'
and f.factor_type='totp' and o.revoked_at is null and o.factor_id is null
returning o.user_id;
```

6. Check that an ordinary shop, a staff account, a Supervisor, a signed-out user, a revoked session and a different authenticator all fail. Review database access to private schemas and audit records. Keep `rd_ops` and `rd_supervisor` outside the exposed PostgREST schemas. Test the new two-step check with real Auth before a production grant. The owner can be revoked immediately with `update rd_ops.owners set revoked_at=now() where user_id='<verified-user-uuid>'::uuid`. Revoke the associated Auth sessions too. Require fresh identity verification for recovery.

## Alerts, payments and monitoring
### Offline alert and payment rehearsal

The local changes in `supabase/staging/notification-claims.sql` and `supabase/staging/refill-checks.sql` are opt-in test scripts. Review the installed functions before scheduling jobs. Do not run the second script twice in the same database. It wraps the original print and shipping checks. The isolated preview has its own health collector, and the delivery worker refuses to run against its project.

Run the following from the preview worktree with Node 24. These tests use a disposable in-memory database and simulated provider responses. They need no credentials. They leave the hosted notification queue and demo pack untouched.

```sh
node --import tsx test/ops-roundtrip.test.ts
node --import tsx test/worker-boundary.test.ts
node --import tsx test/worker-delivery.test.ts
node --import tsx test/ops-jobs.test.ts
```

- Alert retries keep the original daily counts and delivery key. A missing receipt leaves the task pending. An ambiguous delivery over 23 hours old requires a manual check of the provider's records before resending. An acknowledged order's overdue reminder is dismissed separately.
- For a refill, find a previously created link by its unique pack reference. If none exists, the worker checks the release switch, shop invitation, subscription, order and recent job claim immediately before requesting a new link. Only an explicit approval allows creation. Pausing refills still allows reconciliation of an existing link for an active pilot. It cannot cancel a request already sent to the provider. Check outstanding links manually when closing a shop invitation.
- Fetch the individual link and check its ID and reference before using the transaction details. Confirm a single captured payment for ₹499 with matching currency, reference and Razorpay order ID. Hold the pack if the order ID is missing or the payment has a refund status or nonzero refund amount. Recheck paid packs that have not shipped. A failed lookup leaves the pack on hold until a new check succeeds. A detected refund or mismatched payment blocks dispatch and queues a review. The original capture stays in the ledger.
- Polling has a delay. A reversal between checks, a refund after shipping and a dispute still need reconciliation. Gross captured amounts are not net revenue.

Keep external delivery and real transactions disabled until a separate provider test, review of pending messages, security review and explicit release approval. Before any approved future worker installation, adapt both SQL scripts into a reviewed migration, test rollback, and make sure no older copy of the scheduler is still claiming tasks.

### Separate server worker

Run `npm run ops:worker` every five minutes from a trusted Node scheduler outside the web process. Install the locked dependencies including the tsx runner. The job has no public HTTP route. Use its own environment and never expose the server key or secrets to the browser. Keep staging and production provider credentials separate.

| Setting | Purpose |
| --- | --- |
| RD_OPS_WORKER | Set to `enabled` only for an approved job |
| NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Target Supabase project and server credential |
| NEXT_PUBLIC_SITE_URL | Approved HTTPS origin with no trailing slash |
| RD_OPS_METRICS | Set to `enabled` to scrape provider metrics |
| RESEND_API_KEY, RD_ALERT_FROM, RD_ALERT_TO | Verified sender and the single approved operator inbox |
| RD_PACK_PAYMENTS | Leave unset to keep payment jobs off. Use `test` only in a disposable project or `live` only after approval |
| RD_TEST_WORKSPACE, RD_TEST_PROJECT_REF | For a rehearsal, set the first to `disposable` and the second to the independently verified 20-character disposable project reference. It must match the database URL. Rehearsals forbid live payments and allow only `delivered@resend.dev` as an alert recipient. Keep both settings unset for a live worker. |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET | Matching mode for the hosted payment links |

Orders and tickets are saved with queued notifications. The worker uses leases, retry delays and provider idempotency keys. It attempts a two-hour reminder for unacknowledged orders and a daily summary during the 9 am India hour. Repeated failures appear in System health. Test mail delivery with an approved test recipient before relying on it. Monitor the scheduler externally. Two homepage check failures trigger a separate alert when email is configured. The worker samples database and file sizes separately. CPU, RAM and disk depend on available provider series. Check delayed readings at the provider.

Physical sales are off by default. Confirm shipping costs, carrier handling, payment terms, reconciliation and the mismatch between pricing and automatic renewal wording. Confirm cancellation failures show as unconfirmed. For a staging-only welcome pack, turn on `welcome` in `rd_ops.release_gate` and invite one eligible paid annual business from Businesses. Use an isolated paid-plan fixture, never a complimentary Supervisor account. The 30-day pilot is capped by the subscription end date. Renew it before it expires if a shipment is outstanding. Pausing the invitation stops normal workspace access. Existing public scan cards follow subscription and shop contact rules.

Enable `refills` separately only after the payment job and provider test flow work. Renew the shop invitation to pick up that setting. Confirm ₹499, INR, the bound hosted link, the unique payment ID and captured status. Confirm repeated delivery events and retries do not create extra batches. Check that a missing or incorrect payment cannot print. Public pricing and general access require a separate release.

## Stop or roll back

Stop the worker, set both release switches to false, and expire the relevant invites. Revoke owner grants and Auth sessions as needed. Use the previous application release if necessary. The prior Supervisor path remains supported. Keep history, order rows and audit logs intact. Review already-issued payment links, provider mandates and unshipped orders separately. A web rollback cannot cancel a payment or withdraw printed codes. Verify new access checks and billing in staging before turning on any production access.
