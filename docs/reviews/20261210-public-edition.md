# Public edition boundary (2026-12-10)

Submission Hub remains a public, independently accessible web application. Keep email registration, email/GitHub sign-in, account settings and sign-out. Public academic workflows are not dependent on a QiHub subscription, private installation or the administrator account.

- Signed-in users: personal submissions, timelines, journal library, preparation, figures, statistics, attachments and backup operations; cloud records scoped by authenticated user ID. Figure projects and their settings are scoped to the current account in the browser.
- Visitors: sample submissions and statistics, editable local journal library, preparation and figure projects. Visitor edits never upload to a cloud account or automatically become account data on login. Offline test fixtures retain a separate local store.
- Owner/admin: administrative and private integration entries remain available to the authorized owner. Existing authenticated same-owner source integration is unchanged. Normal accounts and visitors do not receive these entries. Existing owner-scoped server endpoints are not changed by hiding menu items.

Production academic-table RLS was inspected for `papers`, `timeline_events`, `journal_profiles`, `research_topics` and `manuscript_drafts`. The existing owner-only SELECT/INSERT/UPDATE/DELETE policies remain in place. Profile confidentiality is covered by migration `007_security_hardening.sql`.

The old unscoped figure database is not deleted or automatically attributed to any account; previously saved projects with ambiguous ownership require explicit recovery. New account and visitor databases are independent. No production academic records are copied or migrated.

Regression: `npm run verify` and `node tests/visual/public-edition-isolation-check.mjs`. The latter uses synthetic registration/login accounts in one browser, checks visitor network isolation and real scoped IndexedDB operations, and captures responsive light/dark/mobile screenshots. It is also part of the manually triggered visual review workflow. The offline harness is a test fixture only, not a released edition.
