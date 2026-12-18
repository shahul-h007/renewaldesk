# SmartTag pilot

Use `/demo/smarttags` for a walkthrough with a fictional Kochi shop. Pick one of Asha’s two purifiers, scan the sample sticker, request service, book the visit and complete it. The demo keeps changes in the page. Reload to start again. Its sample QR cannot activate a real sticker.

## What a shop can do

1. Open **SmartTags → Shop & packs** as an owner or manager. Publish the name and WhatsApp number the shop wants customers to see. Request 50 blank stickers. Confirm receipt only when the matching pack arrives.
2. Select the customer and appliance. Use a QR photo, the original tag URL or the printed RD code. Review the appliance before confirming the assignment. One customer can have several appliances, each with its own sticker.
3. Alternatively, invite the customer to register a blank sticker. Share the separate code privately. It expires after 24 hours. The customer scans the sticker, enters the code and submits their details. Call back to verify the customer, find or create the correct record, then approve the matching phone and appliance. Submission alone leaves the sticker unassigned.
4. A scan opens `/t/<token>` without a customer account. The public page shows the shop contact and sticker reference. A callback request does not change the registered phone. Confirm the appointment with the customer before booking in **Requests**. Visit times use India time. When completing a visit, select a schedule to advance its reminder. An unscheduled visit leaves the reminder alone.
5. To share service dates, prepare a history code and send the draft only to the registered phone. It works once, expires in ten minutes and allows five attempts. It unlocks up to ten completed visit dates and the next scheduled date. Customer names, addresses, payments and notes stay off the public page. The shop sends messages manually.

Retire a lost sticker or replace it on the same appliance. Retirement is permanent and the appliance retains its service records. An archived customer has no active public page. When paid access ends, a published active sticker can still show the shop contact. Unpublish the contact to pause the shop’s public pages and invalidate outstanding history codes and unused invitations.

## Prepare an isolated staging environment

Use Node 24 and `npm ci`. Follow the [test guide](../test/README.md) for local fixtures. No payment or hosted database credentials are needed for the demo or local regression tests.

- Set up a separate Supabase project with the existing RenewalDesk schema through the November migrations. Check migration history first. Apply [Business billing](../supabase/migrations/20261218090100_business_billing.sql) followed by [SmartTags](../supabase/migrations/20261218090200_smarttags.sql). Review grants, row security and staging data before enabling access.
- Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` and the server-only `SUPABASE_SERVICE_ROLE_KEY` for staging. Never use a production service key for a preview. Use a stable HTTPS origin with no path or trailing slash for `NEXT_PUBLIC_SMARTTAG_ORIGIN`. Rebuild after changing public configuration.
- Keep scan routes reachable without authentication. Exclude full tag paths, codes, phone numbers and request bodies from analytics, logs and error reporting. Use staging stickers only in staging. Before printing for a real shop, verify long-term control of the printed domain and its routes.
- Use two disposable shops to verify that neither can claim the other’s stickers or read its inbox. Test duplicate submissions, lost connectivity, appointment edits, completed visits, replacement and a fresh scan of the old sticker. Check WhatsApp on a phone and scan an actual printed sheet. Do not use real customer details.

## Business offer and checkout

The proposed trial lasts 14 days for up to 25 active customers. Business supports 1,000 active customers for ₹299 monthly or ₹2,990 annually. The annual offer includes one initial pack per shop. Other 50-sticker packs cost ₹499. Active older paid and lifetime plans retain their existing limits. Their IDs remain available to process historical events. There is no automatic plan conversion.

New checkout defaults to off. For Razorpay test mode, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_BUSINESS_V2_MONTHLY_ID` and `RAZORPAY_BUSINESS_V2_ANNUAL_ID` on the staging server. Use separate one-month and one-year INR plans at the exact prices above. Point the test webhook to `/api/billing/webhook`. Set `RD_BUSINESS_CHECKOUT=enabled` only in that test environment to exercise checkout.

For each interval, verify a signed `subscription.charged` event with a captured payment, a replay, a failed charge and cancellation. The provider event grants access. The browser confirmation waits for it. Check payment records, the provider period and the included pack entitlement. If a checkout is interrupted, reconcile `business_checkouts` with the provider before authorizing a retry or a plan change. Preserve pending reservations until the mandate status is known. Turning checkout off stops new sales. It does not cancel existing mandates. Keep the webhook handler available.

## Fulfil a pack

An operator checks `tag_packs` for rows with status `requested`, verifies the shop, confirms delivery details and handles any pack charge separately. Shipping and payment collection for extra packs are manual. The included pack also requires a request.

On a trusted machine use the full pack UUID from the database. Set `PACK_ID` to that UUID and use the matching environment file. Run from the repository root.

```sh
node --env-file=.env.local --import tsx scripts/print-pack.ts print "$PACK_ID"
```

The command writes a private `private-pack-<uuid>.html` file once and registers 50 label IDs and SHA-256 token digests together. The file contains the usable QR links. Keep it out of source control, web hosting and shared folders. If the command fails or its outcome is unclear, stop and reconcile the pack status and all 50 IDs before retrying. Never ship duplicate sheets.

After a successful registration, print the three A4 pages at 100% scale with headers and footers off. Verify label count, legibility and QR destinations. The sticker stays inactive until assigned or invited. After handing the pack to the carrier, record dispatch.

```sh
node --env-file=.env.local --import tsx scripts/print-pack.ts dispatch "$PACK_ID"
```

Have the shop confirm delivery. Retain or securely remove the print file according to the agreed fulfilment policy. If the pilot is paused, preserve the pack records, service history and printed routes. Disable checkout and pause affected shop pages while investigating. Avoid destructive schema rollback.
