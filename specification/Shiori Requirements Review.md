# Shiori Requirements Review Against the Current Codebase

Review date: 2026-11-16  
Reference: [Shiori Project Requirements](Shiori%20Project%20Requirements.md)  
Implementation baseline: [Codebase Requirements Specification](Codebase%20Requirements%20Specification.md)

Implementation update: The initial homepage/Learning/local-storage/Test Lab foundation is now implemented. See [Shiori Foundation Implementation](Shiori%20Foundation%20Implementation.md) for current evidence. The table below is the original pre-refactor audit; its mandatory-server conflicts and missing shell/storage entries are historical rather than current implementation status. The broader thinking, utilities, pickers, search and PWA gaps remain.

Revision note, 2026-11-16: The target requirements now adopt a browser-local MVP with optional server storage/synchronization after MVP. The architectural direction is resolved at the requirements level; the current code still requires a local persistence adapter. The table below retains the original implementation assessment, with “Conflict” indicating code that must be adapted for the MVP rather than a remaining disagreement about the target architecture. See Shiori §2.1 (`LOCAL-*`) and §2.2 (`SYNC-F*`) for the revised contracts.

## 1. Review result and method

The repository implements **Still**, a substantial standalone flashcard application, rather than the multi-tool **Shiori** product described in the reference. Its learning features provide reusable behavior for Shiori, but the current application does not satisfy Shiori's central browser-only persistence and zero-backend hosting requirements. Porting it requires an explicit storage/deployment design, not only mounting an existing page.

This review compares the completed implementation-derived specification with every major section of the supplied blueprint. “Aligned” means the capability or principle exists in the reviewed code; “Partial” means some behavior exists but the full contract does not; “Missing” means no implementation was found; “Conflict” means the current design directly contradicts the blueprint; “Future” preserves the blueprint's explicitly deferred scope. Statuses describe repository evidence, not deployed infrastructure or approved changes.

## 2. Requirements traceability and gaps

| Ref. | Shiori requirement | Status | Repository evidence / gap | Related baseline IDs |
| --- | --- | --- | --- | --- |
| §1 | Intent-driven navigation across thinking, learning, work and life | Missing | `index.html` and `src/app.js` expose a deck sidebar and study/cards views only; no multi-tool dashboard or intent taxonomy. | UX-07, §7 exclusions |
| §1 | Calm, unhurried experience | Partial | Restrained study layout, themes, explicit completion/rest and encouraging wording exist. No product-wide design system or usability acceptance criteria define Shiori alignment. | UX-02/03/07/08, PRACT-04 |
| §1–2 | Zero backend; personal data never leaves the browser | Conflict | `src/storage/account-api.js` sends cards, schedules, preferences and study state to Node APIs; SQLite owns account state and history. There is no browser-authoritative mode. | ARCH-03/04, ACC-03, SYNC-01 |
| §1–3 | Extensibility through `data/frameworks.json`, `pickers.json`, `decks.json` | Missing | Sample decks are JavaScript in `src/data/sample-decks.js`; no `/data/` JSON configuration or framework/picker loader exists. | LIB-05 |
| §2 | GitHub Pages static hosting | Conflict | Sign-in/data APIs and Node's SQLite module are required. Current flashcard workflows cannot run solely on GitHub Pages. Zero frontend build is already compatible. | ARCH-01/03/05 |
| §2 | IndexedDB user state; localStorage for lightweight settings | Conflict | Legacy localStorage readers/importers exist, but active state is saved to account APIs. No IndexedDB adapter or local-first write path exists. | PORT-05, SYNC-01 |
| §2 | Global JSON backup and restore across all tools | Partial | Deck CSV/JSON transfer exists. It excludes preferences, sessions, review history and rewards, and cannot cover future tools. Full current recovery requires a server database backup. | PORT-01/02, ARCH-06 |
| §3 | Proposed Shiori repository structure | Partial | Vanilla shell and module separation are reusable. Current directories follow domain/UI/storage/server responsibilities, not the proposed `src/modules/`, config files and palette layout. Exact folder names need not block functional work unless made contractual. | ARCH-02 |
| §4.1 | Four-zone homepage dashboard | Missing | No thinking/learning/work/life dashboard or tool registry. | §7 exclusions |
| §4.1 | Ctrl/Cmd+K fuzzy search across tools, decks and saved logs | Missing | Current keyboard handlers support study operations only. No command palette, search index or global history search exists. | UX-06 |
| §4.1 | Three or four pinned tools | Missing | No favorite/pin model, persistence or top-bar tool launcher. | §7 exclusions |
| §4.1 | Searchable unified exercise/reflection history | Missing | Flashcard review-event history is present, but it is not a decision/reflection log and has no cross-tool search. | STAT-01/02 |
| §4.2 | JSON-defined step-by-step worksheet engine | Missing | No framework schema, worksheet renderer or worksheet state. | §7 exclusions |
| §4.2 | Aristotle's eight decision steps and creation timestamp | Missing | No decision workflow, timestamped exercise or cooling-off interaction. | §7 exclusions |
| §4.2 | Local worksheet draft autosave | Missing | Server-backed study state does not provide local worksheet autosave. | SYNC-01 |
| §4.2 | Markdown worksheet export | Missing | Current file downloads cover deck CSV/JSON, not worksheet Markdown. | PORT-01 |
| §4.2 | Optional outcome check-in | Missing | No exercise/check-in record or revisit UI; retain as optional scope. | §7 exclusions |
| §4.3 | Flashcards mounted as native `#/flashcards` route with shared styling/storage | Partial | Flashcards are the root application. There is no Shiori route, shell or shared browser-storage layer; style reuse is possible. | ARCH-02/03, UX-07 |
| §4.3 | JSON starter decks and custom decks in IndexedDB | Partial | Custom deck/card management and optional samples exist. Starter content is JavaScript and custom data requires a server account. | LIB-01–05, ARCH-03 |
| §4.3 | Review progress tracked locally | Conflict | Review rules run in browser domain code, but durable progress is server-authoritative; legacy browser imports do not supply current local persistence. | STUDY-01–07, SYNC-01 |
| §4.3 | Send reading notes/framework material to flashcards | Future | Explicitly future in Shiori; neither source-tool content nor a cross-tool creation contract exists. | LIB-03 |
| §4.4 | Client-only utilities with zero network requests | Missing | No developer utility module exists. Existing account APIs cannot be used as the utilities' execution path under this requirement. | §7 exclusions |
| §4.4 | UTF-8 Base64 encoder/decoder with live output and copy | Missing | Deck image data URLs are not a user-facing text conversion tool. | CARD-03 |
| §4.4 | JSON pretty-print, minify and syntax validation | Missing | Import parsing/validation is not an interactive JSON developer utility. | PORT-02/03 |
| §4.4 | Extensible additional utility layout | Missing | No utility registry/host exists. URL, timestamp and JWT tools are examples of later extensions, not implemented launch requirements. | §7 exclusions |
| §4.5 | Reusable list-picker engine | Missing | Card shuffling and the standalone football simulation do not implement a customizable picker. | STUDY-06, §6 simulation |
| §4.5 | What to Eat and Boredom Buster JSON lists | Missing | Neither list/configuration exists. | §7 exclusions |
| §4.5 | Add/remove/temporarily toggle and locally save picker entries | Missing | No picker domain model or browser persistence path. | §7 exclusions |
| §5 Phase 1 | Repository/deployment foundation, responsive calm shell and Aristotle method | Partial | Repository and responsive flashcard shell exist. No Pages workflow/configuration or deployment evidence was found, and the thinking module is absent. Existing server requirements conflict with a static deployment. | ARCH-01–05, UX-07 |
| §5 Phase 2 | Developer utilities and integrated flashcards | Partial | Flashcard functionality exists, but neither utilities nor unified-shell integration is implemented. | CARD-01–07, STUDY-01–07 |
| §5 Phase 3 | Pickers, command palette and global backup | Missing | Deck transfer provides reusable parsing/download patterns, not these completed features. | PORT-01–04 |
| §5 Phase 4 | Offline installable mobile/desktop PWA | Future | No service worker, install manifest, offline app-shell cache or offline write/recovery policy exists. This is a later roadmap phase, not a present capability. | ARCH-03, §7 exclusions |

The traceability table intentionally avoids a single completion percentage: several rows are principles, some are optional/future items, and the reference supplies no weighting or requirement IDs.

## 3. Decisions and specification clarifications

The storage/hosting direction and initial migration scope below have been incorporated into the revised Shiori requirements. Other clarifications remain recommendations unless explicitly covered there. Documentation changes do not implement these capabilities.

| Priority | Decision / clarification | Proposed acceptance criteria |
| --- | --- | --- |
| P0 — resolved direction | Browser-local MVP; optional backend after MVP. | Implement Shiori `LOCAL-01–07`: static hosting, no mandatory sign-in/API, IndexedDB workspace and complete backup/restore. `SYNC-F01–05` defer optional accounts and automatic multi-device sync while retaining local-only use. The current server implementation remains an implementation gap for MVP, not the MVP runtime. |
| P0 — defined initial scope | Migrate existing deck files without claiming complete account recovery. | Per `LOCAL-06`, import current deck CSV/JSON and legacy browser libraries explicitly, preserve the source, disclose missing account history/rewards/preferences/session data and never invent it. A full account migration is deferred to optional server onboarding. New Shiori full-workspace backups must include all durable local data. |
| P1 | Specify shared app shell and module lifecycle. | Direct navigation to `#/flashcards` and refresh shall work; tools shall appear in the four named dashboard zones; route changes shall safely stop speech and preserve or resolve drafts. Shared theme and keyboard/focus behavior shall be defined. |
| P1 | Define framework/config schemas and worksheet persistence. | Framework definitions shall have stable IDs, ordered steps and validated input definitions. Aristotle's method shall include all eight named steps and a creation timestamp. Drafts shall survive reload locally; completed worksheets shall export readable Markdown. Invalid/missing configs shall show actionable errors. |
| P1 | Define global backup as a complete application contract. | A versioned JSON envelope shall include every agreed tool's durable data and settings, with explicit history/media scope. Restore shall validate before mutation, define merge versus replace semantics and identity collision handling, and recover from storage failure without partial data loss. |
| P1 | Specify utility correctness and privacy boundaries. | UTF-8 Base64 shall round-trip Unicode and report invalid input; JSON format/minify shall preserve values and show syntax errors; copy shall show success/failure. Utility payloads shall stay in-browser with no network calls triggered by editing or transforming them. Clarify whether the zero-network requirement also excludes fonts, analytics and device speech services. |
| P1 | Specify picker data and behavior. | Both initial lists shall load from validated JSON; users shall add/remove/toggle entries and retain customizations after reload. Disabled entries shall never be selected; no-enabled-item and one-enabled-item cases shall be defined. State the randomness and repetition policy. |
| P2 | Define search, favorites and history contracts. | Specify searchable fields, fuzzy-ranking behavior, empty/no-result states and local indexing. Ctrl/Cmd+K shall open a keyboard-operable palette with Escape/focus return. Define whether the pin limit is three or four, ordering, and deletion behavior. Define saved history entries and optional outcome check-ins. |
| P2 | Define offline PWA and compatibility criteria. | Specify install metadata, offline availability after first successful load, update/recovery behavior, storage migrations and quota failures. Agree a supported browser/device matrix and measurable keyboard/accessibility criteria. |

P0 items govern feasibility and data ownership; P1 items define functional contracts; P2 items cover further clarifications. The revised roadmap moves backup/restore infrastructure to Phase 1, covers all MVP modules before release at the end of Phase 3, and makes PWA/synchronization post-MVP. Favorites and history remain within MVP; the P2 clarification priority does not defer those features.

## 4. Existing learning behavior worth preserving

The Shiori learning section is brief compared with Still's implemented behavior. Before porting, explicitly classify the baseline requirements as preserve, adapt or retire. In particular, preserve or consciously replace:

- All five card types, answer comparison rules, multiple-choice stability and accessible image content (`CARD-*`).
- Scheduling defaults/customization, daily limits, practice semantics, resumable queues, completion/rest and difficulty recovery (`STUDY-*`, `PRACT-*`, `DIFF-*`).
- Independent statistics definitions, history integrity and reward idempotency (`STAT-*`, `REWARD-*`). A browser-only reward store cannot retain the current server-owned trust model without redesign.
- Kids mode, themes, speech cancellation, keyboard controls and mobile navigation (`UX-*`).
- Legacy imports, CSV/JSON round trips, schedule retention and failure handling (`PORT-*`, `SYNC-*`). Browser-only storage will need different transaction/conflict behavior, while retaining protection against lost or partially restored data.

The separate `freekick.html` demo is outside the supplied Shiori scope. Keeping it as a standalone artifact or adding it as a future tool should be an explicit product decision; it does not count as the required picker or utility module.

## 5. Recommended integration sequence

1. Implement the resolved local-workspace/storage contract and documented deck-file migration policy. Introduce IndexedDB transactions and versioning before replacing account saves.
2. Establish the Shiori shell, route/tool registry, theme and browser persistence abstraction. Preserve the existing pure flashcard domain logic behind an appropriate storage adapter.
3. Follow Shiori Phase 1 by adding versioned framework JSON, the Aristotle worksheet, local draft persistence and Markdown export.
4. Follow Phase 2 by adding client-only utilities and mounting the preserved flashcard workflows as `#/flashcards`; validate migration and scheduling behavior.
5. Follow Phase 3 by adding picker configurations/customizations and palette/favorites/history integration; extend and verify full-workspace backup/restore across every module before MVP release.
6. Follow post-MVP Phase 4 by defining and validating offline installation/update behavior. Browser/device/accessibility checks also apply to the MVP and are not deferred until this phase.
7. Follow optional post-MVP Phase 5 with account onboarding, server synchronization, explicit conflict/deletion rules and migration tests. Keep the browser-only product fully usable.

## 6. Verification and review boundaries

The implementation baseline was documented first and compared with the original Shiori reference. A subsequent documentation revision incorporated the user's browser-local MVP / optional post-MVP backend direction. Repository inspection found no implementation for the missing modules listed above. The earlier baseline run of `npm test` passed **90 tests with 0 failures and 0 skips** on Node.js v22.23.4 on 2026-11-16. Those tests validate existing Still behavior, not the proposed IndexedDB or sync behavior; tests were not rerun for this documentation-only revision.

Only requirements/review documentation changed in the subsequent revision; no application code, infrastructure or deployment settings changed. No external deployment status, browser layout, performance capacity, offline readiness or complete security compliance was certified. The codebase specification remains an as-built record; the revised Shiori requirements define the phased target.
