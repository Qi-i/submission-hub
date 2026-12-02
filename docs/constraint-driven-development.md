# Constraint-driven development — Submission Hub

## Scientific figures
The original grid/manual modes remain available. The new "原比例自由拼接" preset uses the same pure ratio geometry kernel as Live Memory, preserves source asset IDs, order, labels and the project history, and stores computed coordinates for all export formats. Auto frame fills its content region (excluding gap/margins); publication dimensions must be handled without stretching. Unlike concert sharing, scientific ordering and annotation fidelity are hard requirements. The algorithm is independently implemented; conceptual reference [PhoLo](https://kannmu.top/tools/pholo/).

## Broader redesign audit
- Journal cards: intrinsic content sizing, priority-based disclosure and measurable text readability; no equal-width chip waste, arbitrary font shrinkage or layout shifts.
- Academic mail: split-pane width constraints, resizable work areas, accessible keyboard focus and virtualized message lists. Thread and account identity stay independent of layout.
- Dashboard: measured content priorities, incremental view models, code splitting and module-scoped styles. Compare screenshots at realistic density instead of maximizing control count.
- Research figures: separate geometry, asset identity, physical export and undo history. Prefer pure kernels and geometry/property tests.
- Backend: authoritative row versions, CAS/rebase, atomic transactions, idempotent restore receipts, immutable snapshots and owner-qualified reference integrity; assess each legacy route before tightening its contract.
- Test real browser geometry, synthetic DB transactions and race scenarios, then release only when evidence supports it. No real user data or production migration in beta tests.

See [portfolio engineering guidance](https://github.com/Qi-i/Qi-Ledger/blob/fix/beta-ai-draft-receipts-20261201/docs/constraint-driven-development.md). This round added the ratio preset and tests; the full mail, dashboard and backend audit remains a separate engineering workstream.

## Incremental synchronization, cache lifecycle and viewport windowing
- Shared Web virtual-row module uses stable block identities, measured placeholder heights, viewport mounting/unmounting, focused-block pinning and a full-list accessibility fallback. Full corpus stays available to application search. Variable-height viewport behavior was verified with 1000 synthetic rows in Live Memory (12 initially mounted). Do not describe bounded server pagination as virtualization.
- Shared source files are identical across these two Web projects; no new package dependency. Incremental protocols must preserve identity, revision evidence, complete inventory boundaries and last acknowledged state.
- [Initial verification 46704722962](https://github.com/Qi-i/submission-hub/actions/runs/46704722962): targeted architecture tests passed; build stopped on duplicate JSX key in shared component. [Recheck 46705120576](https://github.com/Qi-i/submission-hub/actions/runs/46705120576): production build passed. Temporary read-only workflow retired; no deployment, production data or secrets used.

## Account-scoped academic record delta

The academic read service uses `academic_record_delta` (migration 048, not yet applied) for full projections of papers, journals, topics and drafts. Each request supplies the server-generated SHA-256 content fingerprints of its last confirmed inventory. A single owner-qualified PostgreSQL statement returns changed records plus confirmed removals and a complete count. It does not rely on timestamps advancing, and does not use a global time cursor. The server still scans the account inventory; this is record-level incremental **transfer**, not a durable event-log protocol or a guarantee of cross-table transactional reads.

The Web session caches one confirmed inventory per entity, within a 4 MiB-equivalent serialized-character budget per entity. Logout/account change clears the cache; late responses and earlier successful request generations cannot overwrite newer snapshots. Returned UI records are cloned. Malformed/partial responses, mismatched owner, duplicate IDs and inconsistent counts are rejected. Only PGRST202 (missing RPC) uses the older owner-filtered paginated reader; narrow projections still use the older reader. The fallback is not an atomic cross-page snapshot.

Independent isolated Node 22 tests: five passed (record replacement/deletion, invalid response rejection, account/cache boundaries, mock RPC read lifecycle, legacy fallback restriction); core helper and read service blob hashes match the tested source. Targeted strict TypeScript check passed with a mock Supabase client and the real pagination function. PGlite migration tests have been added to npm verify but not executed here; full application build, database migration, RLS verification on a staging instance and genuine multi-device browser/device tests remain release prerequisites. No production schema, records, or deployment changed.
