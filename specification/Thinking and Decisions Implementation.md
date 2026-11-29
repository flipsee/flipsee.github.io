# Thinking & Decisions implementation

Date: 2026-11-17

Extension: [Authenticity and Growth Implementation](Authenticity%20and%20Growth%20Implementation.md) adds Self-reflection alongside Decision-making, with type-specific labels and exports. Older method snapshots continue to behave as decisions.

## Navigation and scope

The homepage's Thinking & Decisions card and shared Thinking navigation open `#/thinking`. This page presents method cards before any worksheet is created, followed by saved decisions with Draft/Completed status, method/version and last update time. Selecting a method opens `#/thinking/method/<method-id>` with an introduction, step preview and **Start a decision**. Creating a worksheet opens `#/thinking/decision/<decision-id>`; direct links and reloads restore saved progress in the same browser.

The initial **Eight-Step Decision Worksheet** follows the supplied reference: don't rush; look at all the facts; consult experts; identify who is affected; consider past experiences; consider likely outcomes; consider good and bad luck; be clearheaded when deciding. It includes original writing prompts, an optional title, notes for each step, and optional final decision/next action.

## Behavior and data integrity

- Definitions live in versioned `data/frameworks.json`. Additional method entries generate additional method cards without changing the controller. Every saved worksheet retains its method ID, version and full definition snapshot. Resuming a saved worksheet does not require fetching the current catalog.
- Back/Next and the step overview navigate the worksheet. Review shows all answers and permits returning to any step. All fields are optional; there is no forced cooling-off period or required completion of every step.
- Local autosave runs after 500 ms without typing. Save & pause and route changes flush pending writes. Failed writes preserve the draft, show retry/load-saved-copy controls and prevent navigation from discarding it. Closing a tab with an unsaved draft uses the browser's native confirmation.
- Mark complete saves completion status/timestamp. Editing a completed worksheet reopens it as a draft and enables completion again. Creation time and method identity remain immutable when updating the saved record.
- Decisions live in the existing IndexedDB workspace's `shared.worksheets` collection. Per-decision revisions reject stale decision edits without treating unrelated learning writes as decision conflicts. Writes preserve learning data; learning writes preserve decisions. Full restores advance decision revisions so stale tabs cannot overwrite restored decisions.
- Markdown export is readable; JSON export includes the full worksheet and method snapshot. A draft can still be exported after a failed local save. Thinking's JSON importer validates the entire file (maximum 2 MB), creates a new decision identity and leaves existing records intact. Full workspace backups include and validate decisions; their replacement preview discloses decision counts.
- Learning Settings and Backup / restore remain scoped to Learning. Decision export/import controls are within Thinking. No server/API connection is introduced.

## Source organization

`src/modules/thinking/domain.js` owns method/decision validation, snapshot creation, catalog loading and exports/imports. `thinking.js` owns the mounted controller, method/index views, worksheet UI and autosave lifecycle. `styles/thinking.css` provides desktop/mobile layouts. The shared router supports asynchronous leave guards so pending saves complete before navigation. The shared workspace repository exposes decision-specific reads/saves within its existing atomic transaction boundary; no IndexedDB schema migration is needed because the worksheets collection already existed.

## Validation

`npm test` passed 106 tests with no failures. Domain/repository tests cover extensible catalogs, immutable method snapshots, optional answers, independent learning/decision writes, conflict rejection, failed-save retries, JSON/Markdown exports, fresh import identities, full backup validation and stale edits after restore. Installed-Chrome checks passed for method selection, worksheet creation, immediate navigation/autosave, list resume, reload, review/completion/reopening, narrow-screen layout and continued Learning/Test Lab operation without API calls.
