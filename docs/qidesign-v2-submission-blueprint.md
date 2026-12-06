# QiDesign v2 — Submission Hub Web Refactor Blueprint

## Goals
1. **Eliminate CSS Patch Debt**: Retire/remove the 70+ cascading patch CSS files (`final-polish.css`, `final-contract-hotfix.css`, `luminous-x-*`, `ui-regression-fixes.css`, etc.) and runtime DOM-patching scripts (`header-action-coherence.ts`, `submission-card-hover-layout.ts`, `global-navigation-search-enhancements.ts`, etc.) once replaced by clean React components + `src/styles/qidesign-v2.css` + a single clean domain stylesheet `src/styles/submission-workbench.css`.
2. **Academic Workbench 3-View Information Architecture**:
   - **Floating L2 Liquid Glass Navigation Rail / Top Command Capsule**: Unified navigation across 3 primary workspaces + global search + theme toggle + account/settings drawer:
     1. **投稿管线 (Submission Pipeline)**: Clean status-grouped Kanban / dense tabular list toggle, `tabular-nums` for dates/IF/APC/days-in-review, quick filter pills.
     2. **文稿准备室 (Manuscript Prep Room)**: Drafts, attachments, figure composer, and submission checklist organized in clean L1 glass cards without cluttered nested toolbars.
     3. **期刊库与指标 (Journal Library & Metrics)**: High-density comparable table/cards for IF, JCR/CAS quartiles, APC currency conversion, and historical turnaround metrics.
   - **Slide-Over L3 Glass Detail Drawer**: Inspecting/editing a submission, manuscript, or journal opens a smooth right-hand L3 glass drawer instead of jarring full-page switches or stacked modals.
3. **Preserve Business Logic & Contracts**:
   - Keep all Supabase queries, auth/email flows, APC currency logic, file preview/attachments, figure composer, and timeline analysis intact.
   - Maintain compatibility with existing `tests/` and `ui-contract` expectations (update outdated CSS-class assertions only where necessary to reflect the clean architecture).
