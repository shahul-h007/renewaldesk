# RenewalDesk main release checklist

## Before publishing code

- Compare main and the protected preview. Record the prior main revision and deployment in the private release log.
- Keep live accounts, businesses, service histories, payment records and subscriptions in place. Never copy practice records, login sessions, keys or staging owners to production.
- Use the production domain for live links, keep the preview build guard separate, and retain the existing checkout. Show the proposed ₹149 and ₹299 options only as coming soon.
- Check access controls, subscription expiry, SmartTag actions, offline provider behavior, mobile navigation, billing and public layouts using synthetic accounts.
- Review the public diff for credentials, local references, personal information and unrelated changes.

## Before merging

- Verify the source revision and changed file list. Check the pull request build and tests.
- Review the installed schema and function signatures. Apply the console, relationship checks, verified invitations, transfer safety and manual access in a guarded transaction. Verify permissions before commit. Keep sales switches closed.
- Check that counts are unchanged and signed-out users cannot access private functions. Enrol only the verified operator, pending separate authenticator confirmation.
- On failure roll back the transaction. If the application needs rollback, restore the previous deployment or revert the merge. Keep support data, lock owner access and leave fulfilment off while investigating.

## After merging

- Check the deployed revision, homepage, pricing, sample SmartTag, protected routes, anonymous billing refusal and admin cache headers.
- The invited operator must sign in at /admin, pair an authenticator privately and confirm the nonsecret factor ID independently. Do not share the authenticator QR, seed, session or one-time codes.
- Separately verify real provider credentials, delivery, payment settlement, refund and shipping procedures before opening physical orders. Verify recurring checkout identifiers before selling the proposed prices.
