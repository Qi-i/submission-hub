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
