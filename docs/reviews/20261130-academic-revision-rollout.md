# Beta P0: academic record revision and atomic promotion

Production metadata inspected read-only on 2026-11-30:
`papers`, `journal_profiles`, `research_topics`, and `manuscript_drafts`
all have a timestamptz `updated_at` and no user-defined triggers.
`papers.updated_at` is nullable; the other three are not.
The existing papers RLS policies check ownership on SELECT, INSERT, UPDATE and DELETE.

## Changes and compatibility

- Web preparation and journal center updates/deletes require the original
  owner, row ID and exact observed version, plus a returned row receipt.
  An absent confirmed row is a conflict, never an automatic new insertion.
  An explicitly tracked, unconfirmed automatic journal suggestion can still
  be saved as a new entry; this is not an update fallback.
- Journal deletion now refuses linked primary/target manuscripts, consistently
  with the native client. Unlink the references explicitly before deleting.
- Paper deletion uses the null predicate for legacy null timestamps.
- Migration 045 makes all four tables advance a non-increasing or missing
  update timestamp, while preserving a valid new client timestamp for existing
  Android/Relay retry and readback contracts.
- Draft promotion locks the source draft, inserts the paper and links the
  draft in one owner-scoped invoker transaction. The existing link is returned
  on retry, instead of a second insertion or a compensating destructive delete.
  The Web client verifies the actual linked result.
- Existing pre-migration clients which submit unconditional whole-row updates
  cannot be made fully conflict-safe merely by a trigger; upgrade or retire
  those clients before formal Beta. Journal link check is a client guard,
  not a database foreign-key constraint for the UUID array.

## Verification and rollout order

1. Run `npm ci`, `npm run verify`, `npm audit --audit-level=low`.
   The version tests execute migration 045 against a local PostgreSQL engine
   (PGlite, development-only dependency), with synthetic records and RLS roles.
2. On a separately authorized staging database, apply migration 045 using the
   repository's numbered SQL procedure; verify all four table triggers,
   owner-scoped grants, two-device CAS and native lost-response retry.
3. With a verified backup and explicit release approval, apply migration
   before deploying the matching Web client. There is deliberately no fallback
   to the non-atomic two-request promotion if the new RPC is absent.
4. Verify both Web and Android against isolated test accounts before opening
   release acceptance. Production migration and account mutation are not part
   of this source-only branch.
5. If rollback is required, first revert the Web release that depends on the RPC.
   Preserve existing business records; a schema rollback can remove the four
   `academic_revision_*` triggers and the two functions after dependency review.
   Never remove promoted papers or reset version timestamps as rollback.

No production business rows, credentials, or private content are part of the
fixture, and local SQL execution does not imply production migration.
