# Supervisor access for SmartTag testing

A supervisor can start one complimentary Business annual workspace from `/supervisor`. Its first activation starts a one-year test period. Retrying returns the existing workspace. The test shop includes capacity for 1,000 active customers and 50 virtual stickers. It uses the same registration, scheduling and service request flows as a shop.

The supervisor owns only that new shop and retains their existing memberships. The grant gives no authority over other tenants, billing settings for other shops or database administration. The app records a test entitlement, with no Razorpay IDs, mandate, payment transaction, delivery request or renewal. The original plan and records are independent. No contact is published automatically.

## Staging checklist

- This limited release keeps public pricing and all original plans in place. Only the approved test workspace has access to SmartTags. Use a disposable Supabase project with the existing schema. Match the project’s migration history, then apply the billing, SmartTag and [supervisor](../supabase/migrations/20261218090300_supervisor_access.sql) migrations in order. The last migration adds the supervisor controls and authorizes nobody. Keep the private schema out of the API’s exposed schemas. The migration owner must be able to read the managed authentication tables.
- Confirm Google sign-in on that staging domain and allow the exact callback and destination in the authentication configuration. Keep the service role key server-side. The test owner must have an existing confirmed account with a matching verified Google identity.
- Run the grant from a trusted SQL operator session against the intended project. Supply the approved address as a parameter. Keep the returned user UUID in the operator record for revocation. Never put account addresses in a browser allowlist or store the private enrollment file in Git.

```sql
select rd_supervisor.authorize_google($1);
```

The grant matches the confirmed address and Google identity once. It retains the user ID and identity ID. Missing, ambiguous and unverified matches are rejected. Revoked access cannot be restored by repeating the same grant. The browser cannot execute the operator function or read the private grant table.

## Try the flow

1. Sign in with the approved Google account. Refresh if you were signed in when the grant was issued. Open **More → Supervisor** on mobile, or **Supervisor** in the desktop sidebar. For a first sign-in without a shop, open `/supervisor` directly.
2. Select **Create test workspace**. After activation this becomes **Open test workspace**. Billing should show ₹0, the access end date and the included digital pack.
3. Under **SmartTags → Shop & packs**, publish a test contact you control. Anyone with an active QR link can see this name and number. Use fictional customer data. WhatsApp links open real drafts.
4. Add an appliance for a sample customer. Select an unused test sticker and confirm the assignment. Open **Show QR** to view the link on this device or scan it with another phone. The phone must be able to reach the same host. An unassigned label stays inactive until an invitation or assignment.
5. Submit a service request and check **Requests**. Try registration on a different unused label with a separate code. Check the approval, booking, reminder, replacement and retirement flows. Verify a second Google account cannot activate the workspace or retrieve its codes.
6. Use **Switch workspace** and select the original shop. Verify its customer count and billing details are unchanged. No test customer records are copied back.

## Revocation and release checks

In a trusted operator session supply the user UUID obtained at approval.

```sql
select rd_supervisor.revoke_access($1::uuid);
```

Revocation disables test access, detaches only the test membership, closes public test scans and removes outstanding access codes and registrations. Test customer records remain in the test workspace for deliberate retention review. Deleting a test workspace does not reset the grant clock.

Run `npm run lint`, `npm test`, `npm run build` and the [browser checks](../test/README.md) using the loopback fixture configuration. [Supervisor tests](../test/supervisor.test.ts) exercise identity matching, repeat activation, customer limits, QR matching, isolation, expiry and revocation. They use disposable PostgreSQL with simulated authentication tables. Verify actual Google OAuth, hosted permissions, two-device scanning and provider configuration separately in staging before approving release. No public checkout needs to be enabled to test this account.


## One-time installation

The operator can run `node scripts/install-supervisor.mjs --apply <selector>` after a clean build in a trusted environment that has the target project’s Postgres configuration. The selector is the SHA-256 hex digest of the lowercase verified address. It selects a record and grants no authority on its own. No action occurs during routine builds. The installer checks the Supabase project, a verified Google identity and the base schema before applying the three December migrations and the single authorization in one transaction. Keep database credentials out of source and logs.

Choose the installer or the manual migration and grant path, never both. The installer refuses a partial installation, a different migration checksum or an attempt to reauthorize a revoked account. It records the migration checksum under `rd_supervisor.installs`. Reconcile the three applied versions against the Supabase migration history before using a separate migration runner. In the private rollout the ordinary public plans are unchanged and customer requests are limited to the test workspace. Use the [test guide](../test/README.md) for the local fixture.
