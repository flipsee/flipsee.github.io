# Shiori (栞) — Project Requirements & Architecture Blueprint

> **Shiori (*栞*)**: Meaning both *bookmark* and *trail marker*—a calm, local-first personal command center for structured thinking, lifelong learning, daily utilities, and friction-free decisions.

Revision: 2026-11-30 — Browser-local MVP; Quick Pick consolidated under Thinking & Decisions with a homepage shortcut; Option Comparison Board, guided thinking trail/summary canvas and animated Quick Pick implemented alongside utilities and global settings/backup; optional backend after MVP. See the [requirements review](Shiori%20Requirements%20Review.md) for the implementation gap and migration decisions. The [codebase specification](Codebase%20Requirements%20Specification.md) describes existing Still behavior; this document defines the Shiori target.

---

## 1. Core Vision & Principles
* **Intent-Driven Navigation:** Organized by *what you are trying to solve or do*, rather than static categories.
* **Calm & Unhurried UX:** Minimalist, distraction-free interface that encourages clearheaded thinking (inspired by Aristotle's *"Don't rush"* principle).
* **Local-First & Privacy-First:** The MVP runs client-side on GitHub Pages without accounts or a backend. Personal application data stays in the current browser unless the user explicitly exports it. After MVP, users may opt into server-backed storage and cross-device synchronization; local-only use remains fully supported. Developer utility inputs and outputs remain local even when synchronization is enabled.
* **Data-Driven Extensibility:** New book frameworks, randomizer lists, and base flashcard decks can be added simply by updating static `.json` files in the repository.

---

## 2. Technical Architecture & Hosting
* **Hosting:** MVP: GitHub Pages (static files, zero build step required if using Vanilla HTML/CSS/JS, or lightweight static build). Core workflows must work without `/api/*` endpoints, a Node process, or sign-in. Static asset/configuration downloads are allowed; application data must not be uploaded automatically.
* **Storage Strategy:**
  * **Static Configs (Read-Only):** `.json` files stored in `/data/` for mental model templates, default picker lists, and starter flashcard decks.
  * **User State (Read/Write):** Browser `IndexedDB` is the authoritative MVP database for worksheets, picker customizations, decks/cards/images, schedules, review events, rewards, study position, favorites and history. `localStorage` may hold lightweight display/bootstrap settings, with defined defaults and inclusion in backups. One local workspace per browser origin is sufficient for MVP; separate local profiles are out of scope.
* **Data Portability:** Global **Export Backup (JSON)** and **Restore Backup (JSON)** functionality is required before the first public MVP release. Backups allow recovery after browser data loss and manual cross-device transfers; browser persistence alone is not a backup. Data is scoped to the browser profile and origin, including scheme, host and port; a different device, browser or origin does not automatically share it.

### 2.1 MVP local persistence contract

* **LOCAL-01 — Shared storage boundary:** UI/domain modules access a repository interface rather than calling IndexedDB or account APIs directly. The MVP adapter persists locally; later synchronization reuses stable record IDs and versioned schemas. Retain the existing separation of domain, UI and storage modules where useful; the repository tree below is illustrative rather than a required restructuring.
* **LOCAL-02 — Save integrity:** Display “Saved on this device” only after a successful local transaction. A scheduled rating, its schedule update, session position, review event and any completion reward commit together. Storage failure must leave retryable input/current study state available without reporting success. Concurrent-tab edits must use revision checks or equivalent transaction protection and expose conflicts rather than silently overwrite data.
* **LOCAL-03 — Schema and storage failures:** Use versioned, transactional migrations that retain existing data. If storage is unavailable, blocked, full or an upgrade cannot complete, show an actionable error and do not silently fall back to temporary memory while claiming persistence. Handle stale tabs during upgrades. Existing card/import limits remain the initial validation policy; the current 5 MiB HTTP request cap is not a browser-database quota.
* **LOCAL-04 — Full backup:** Export a versioned JSON envelope containing all durable workspace data, preferences and embedded card images. Exclude authentication secrets, transient form/answer drafts and utility payloads. Validate a restore completely before replacing the workspace in one transaction; show the contents/counts and require explicit replacement confirmation. A failed restore leaves existing data intact. An unsupported backup version must produce a clear error. Deck-only CSV/JSON import stays additive and separate from full restore.
* **LOCAL-05 — Flashcard parity:** Preserve all five card types, configurable scheduling, practice modes, difficulty detection, statistics, goals/rewards, Kids mode, themes, speech controls, completion/rest state and deck transfer from the existing application. Replace account ownership with local-workspace ownership. Reload and same-browser-tab coordination replace automatic cross-device resume in MVP; transfers to another device require a backup. Local reward transactions prevent accidental duplicates but do not provide server-verified achievements or tamper resistance.
* **LOCAL-06 — Existing data migration:** Existing Still deck CSV/JSON files remain importable, with schedules retained only by explicit choice. Existing browser libraries remain available through an explicit import that preserves the source. Direct account login/migration is not required for the static MVP: deck exports do not include historical review events, rewards, preferences or saved sessions, and those omissions must be disclosed before import. Do not fabricate missing history/rewards. Keep existing server data intact for later optional account migration.
* **LOCAL-07 — Scope of offline/privacy claims:** Browser-local storage does not itself make the app available offline; guaranteed offline startup/installability belongs to the PWA phase. Bundle application assets/configs without third-party analytics or hosted-font dependencies. Optional read-aloud must explain that voice processing depends on the device/provider, require explicit enablement before sending card text to a voice not identified as local, and provide no automatic remote-voice fallback.

### 2.2 Post-MVP optional server storage and synchronization

* **SYNC-F01 — Optional accounts:** Users explicitly enable a server connection and authenticate before any local records are uploaded. No account, server availability or subscription may be required for existing local workflows. Retain IndexedDB as the working database/cache when connected; the server supplies an optional synchronized copy rather than a mandatory replacement.
* **SYNC-F02 — Initial connection:** Show the remote account/workspace and preview what will be uploaded/downloaded. Define merge/replace choices and identity collision handling before implementation; never silently attach local content to whoever signs in on a shared browser. A prior local backup must be available before replacement.
* **SYNC-F03 — Synchronization integrity:** Support queued local changes while disconnected, visible pending/error/conflict status, stable IDs, deletion records, revision-aware updates and idempotent review/reward synchronization. Concurrent edits must not silently overwrite user work, duplicate history or award completion twice. Exact merge rules and server authority for rewards are post-MVP design work and release blockers for sync, not MVP requirements.
* **SYNC-F04 — Disconnect and privacy:** Disconnect stops uploads and automatic downloads while retaining the local workspace. Server sign-out removes credentials and remote-only displayed data without deleting the user's local workspace. Explain this behavior on shared devices. Remote deletion and local deletion are distinct explicit actions. Clearly disclose sync scope; raw Base64/JSON utility inputs/outputs must never enter history, backups or synchronization.
* **SYNC-F05 — Backend reuse:** The existing Node/SQLite implementation may seed the optional service. Review its authentication, authorization, recovery, limits and deployment before reuse. Its current whole-account API, server-owned rewards and stale-write rejection do not by themselves implement offline synchronization. Static hosting remains available for users who never connect a server.

---

## 3. Repository Structure

```text
shiori/
├── index.html                  # Main shell, homepage dashboard, & Cmd/Ctrl+K modal
├── README.md                   # Project overview & setup instructions
├── REQUIREMENTS.md             # This requirements specification
├── assets/
│   └── styles/
│       └── main.css            # Calm, responsive theme (Light/Dark mode variables)
├── data/
│   ├── frameworks.json         # Mental models & book frameworks (e.g., Aristotle's 8 Steps)
│   ├── pickers.json            # Default lists for food, boredom, & quick choices
│   └── decks.json              # Base flashcard decks
└── src/
    ├── app.js                  # Core router, state management, & IndexedDB wrapper
    ├── command-palette.js      # Keyboard-triggered (Ctrl+K / Cmd+K) quick launcher
    └── modules/
        ├── frameworks.js       # Dynamic renderer for JSON-defined thinking tools
        ├── flashcards.js       # Integrated existing flip-card learning module
        ├── dev-utils.js        # Base64 encode/decode, JSON formatter, etc.
        └── randomizer.js       # List/wheel picker engine
```

---

## 4. Functional Requirements

### 4.1 Global Shell & Navigation
* **Homepage Dashboard:** Clean layout grouped into four intent-based zones in a responsive 2 × 2 desktop grid:
  1. *Thinking & Decisions* (Trail Markers)
  2. *Learning & Retention* (Bookmarks)
  3. *Work & Dev Utilities*
  4. *Timers & Routines* (Focus, move, or pause)
* **Decision navigation:** Thinking & Decisions contains guided frameworks, comparison boards and Quick Pick. Its homepage card offers **Explore decision tools** and a smaller **Quick Pick** shortcut to `#/thinking/picker`. Use **Quick Pick** as the feature name and **Make a quick pick** as the action. Saved lists and everyday presets extend Quick Pick rather than introducing a separate homepage category.
* **Quick Triage / Search (`Ctrl+K` / `Cmd+K`):** Instant fuzzy search across all frameworks, flashcard decks, utilities, and saved history logs.
* **Pinned Favorites:** Ability to pin 3–4 frequently used tools (e.g., Base64, Lunch Picker) to the top bar.
* **Unified History / Log:** Searchable archive of past decision exercises and reflections across all frameworks.
* **Global Settings & Backup (implemented):** Keep Settings and full workspace Backup / restore available in the header on all routes. Place appearance controls in a separate global section of Settings; retain Learning preferences in the same dialog. Save pending Thinking edits before opening either action. Failed saves retain the draft and block opening; open dialogs and in-flight actions block competing navigation/actions. Settings cancellation discards the draft; preferences apply only after a successful local save. Refresh mounted Learning state after restore and return an open Thinking worksheet to the refreshed Thinking index so restored/deleted entries cannot remain stale or be recreated by autosave. Preserve restore preview, confirmation, revision checks and atomic replacement. Opening Settings outside Learning must not activate the Learning page.

---

### 4.2 Module 1: Thinking & Mental Models (Trail Markers)
* **Framework Groups:** Group available approaches into Decision-making and Self-reflection. Saved entries display Decision/Reflection separately from their draft/completed status. Framework type and source attribution travel with each saved definition snapshot; missing type defaults to decision for compatibility.
* **Initial Self-reflection Framework — Authenticity & Growth:** Explore evolving identity, constructive expression, and values in changing contexts. Finish with an optional insight and small experiment. Include the source note crediting Herminia Ibarra as attributed in the supplied slide, use adapted prompts, and retain local autosave, resume and worksheet export/import.
* **Method Selection:** Home and main navigation open `#/thinking`, showing available methods and saved decisions. Choose a method to view its introduction at `#/thinking/method/<id>` before selecting **Start a decision**. Future methods appear as additional cards.
* **Saved Worksheets:** Use `#/thinking/decision/<id>` to resume or review. Retain the chosen method ID, version and full step snapshot so catalog changes do not alter existing worksheets. Display Draft/Completed status and allow completed decisions to be reopened through editing.
* **Thinking trail (2026-11-27):** Present the existing steps as a connected, keyboard-accessible trail, with separate current-step and notes-added states plus a final review stop. Show how many steps contain notes without treating it as a score or requiring all steps to be filled. Reflect empty/nonempty answer changes immediately without rerendering the active input or moving focus. All steps remain freely accessible; flush pending saves before moving and keep drafts retryable after failures. Adapt the trail to small screens and respect reduced-motion settings for gentle step/save/completion feedback.
* **Summary canvas (2026-11-27):** Replace the plain final answer list with visually grouped cards using each saved method's original step titles and complete notes. Include explicit, neutral empty states and a Revisit this step action on every card. Group the existing decision/next-action or insight/experiment fields into distinct outcome cards. Preserve the saved method's type, wording, attribution, order and version; do not invent summaries, scores, recommended answers or new worksheet data. Long notes must remain fully readable via accessible scrolling. Editing a completed worksheet reopens it as a draft, and returning from a card must preserve all notes and current save/restore/export behavior. Support both themes and mobile layouts.
* **Guided visual implementation & verification (2026-11-27):** `src/modules/thinking/worksheet-presentation.js` renders the snapshot-driven trail and summary canvas without changing persisted schemas or exports. The full suite passed 136 tests, including notes/current-step separation, optional/empty steps, custom reflection snapshots, full long-note retention and escaped output. Installed-Chrome checks passed for live trail updates without input focus loss, review-to-step navigation, saved notes, completion/reopening, desktop light/dark and mobile decision/reflection layouts, alongside the existing app regression suite.
* **Dynamic Template Engine:** Reads step definitions from `data/frameworks.json` and renders a guided, step-by-step worksheet.
* **Initial Framework — Aristotle’s 8-Step Decision Method:**
  1. *Don't rush.* (Includes automatic creation timestamp to encourage a cooling-off period)
  2. *Look at ALL the facts.*
  3. *Consult experts.*
  4. *Who is affected?*
  5. *Think about past experiences.*
  6. *What's the likely outcome?*
  7. *Consider the impact of luck (good and bad).*
  8. *Be clearheaded when deciding.*
* **Worksheet Actions:**
  * Auto-save drafts locally.
  * Export completed worksheet as a clean `.md` (Markdown) file.
  * Optional "Outcome Check-in" note to revisit past decisions later.

---

### 4.2.1 Quick Pick

* **Purpose & entry points:** Offer **Think it through** and **Make a quick pick** on the Thinking landing page. The picker opens at `#/thinking/picker`, with direct links, reload and normal Back/Forward support. Describe it as **For quick, low-stakes choices** and keep guided frameworks a click away. It is a random selection, not a recommendation based on the options' merits.
* **Inputs:** Optional question (up to 160 characters) and 2–50 distinct options, one per line, up to 120 characters per option and 10,000 input characters total. Trim options and ignore blank lines. Deduplicate case-insensitively after Unicode normalization, keeping the first label, and disclose this behavior. Display validation errors without losing input.
* **Actions:** **Shuffle & pick** selects one enabled option; **Shuffle & pick again** makes another independent selection and may repeat the previous result. **Skip animation** immediately reveals that same selection without drawing again. **Edit options** returns focus to the options field. **Coin flip preset** supplies editable Heads/Tails options. **Clear** removes the question, options, exclusions, result and reflection.
* **Temporary exclusions & fairness:** Provide labeled include/exclude checkboxes without deleting options, show the enabled count and require at least two enabled choices. Give each enabled option the same probability using browser cryptographic randomness with rejection sampling to avoid modulo bias. Disabled or duplicate options must not gain a chance of selection. Changing the question/options/exclusions clears stale results and reflection. Handle unavailable randomness with a visible error.
* **Result & reflection:** Announce the selected option as plain text, retaining the question for context. Offer optional **How does that feel?** reflection (up to 500 characters). Use only a short reveal animation and respect reduced-motion preferences. Keep controls keyboard accessible and the layout usable on mobile and in both themes.
* **Visual interaction:** Use a two-panel layout with an editor and an always-visible draw stage; stack them on mobile. The stage shows an inviting empty card before the first pick and a prominent result card afterward. Shuffle the cards for 700 ms, turn the front card for 150 ms, then reveal the selected card with a 260 ms flip and a concurrent 480 ms sparkle burst. Select the outcome once before the animation; animation timing must never influence probabilities. Provide Skip animation throughout the sequence, disable concurrent draws and announce the busy/result states. Reduced motion or missing browser animation support reveals immediately; switching to reduced motion during a draw skips the remaining sequence. Do not play sound. Cancel animation work on edits, presets, Clear, restore and navigation, without delayed results or duplicate pick counts. Present options as keyboard-accessible include/exclude chips with visible checkbox state, and display exact equal odds as **1 in N chance each**. Offer editable **Coin flip**, **Take a break**, and **Where to start?** starter presets; presets populate options without making a pick. Keep the pick count separate from the option label and retain it during session navigation. Place one primary draw button in the stage, with Edit options and a compact optional reflection after a result. Support light/dark themes, safe long-label wrapping, and bounded scrolling for large option lists. Animations must not write data or leave navigation timers running.
* **Privacy & lifecycle:** Question, options, exclusions, results and reflection live only in page memory; retain them when navigating within the current page session, clear them on reload, and exclude them from storage, backups, worksheet history and synchronization. Picking never creates a worksheet or changes Learning progress. Leaving during a reveal must not cause delayed writes or navigation; restore clears transient picker state. Existing worksheet draft/save guards remain in force when navigating to the picker.
* **Visible animation preference (2026-11-27):** Show an **Animate draws** switch above the main action with an explicit On/Off explanation. Initially follow the device's reduced-motion setting; explain when that preference disables animation. Allow explicit opt-in to animation even when the device requests reduced motion, and retain the user's choice only for the current page session. Turning animation off mid-draw reveals the already selected outcome immediately. Device preference changes apply automatically only before an explicit choice. Label the primary action **Pick instantly** when animation is off. Disable the switch and explain when browser animation support is unavailable. Verify actual running card animations under emulated reduced motion after user opt-in.
* **Stable viewport (2026-11-27):** Drawing and skipping must not scroll the page. Keep the idle/shuffling/result card area a fixed height, allow long content to scroll inside the card, reserve space for secondary controls and reflection, and suppress scroll anchoring inside the stage. Hidden reflection space must remain inert and excluded from assistive navigation. Restore keyboard focus without scrolling. Verify page scroll position, stage height and primary button position across animation frames on desktop and mobile, including natural completion and Skip animation. Users must remain free to scroll manually.
* **First-version scope:** Equal chances, one result, editable coin-flip preset, temporary exclusions and optional reflection. Saved lists, weighted chances, multiple picks without replacement and everyday presets within Quick Pick are future extensions.
* **Acceptance checks:** Verify boundaries/duplicates, exclusions, deterministic rejection-sampling tests, validation recovery, repeat picks, safe text rendering, preset/edit/clear, session retention/reload reset, direct-route navigation, keyboard/mobile/reduced-motion behavior, and no picker payload in a full workspace backup.
* **Implementation & verification (2026-11-26):** Selection rules live in `src/modules/thinking/quick-pick.js`; transient UI/lifecycle state lives in `quick-picker.js`; `draw-sequence.js` coordinates cancellable shuffle/turn/reveal phases. The full automated suite passed 133 tests, including phase order, same-outcome skipping, cancellation isolation and immediate reduced-motion results. Installed-Chrome checks cover natural animation completion, Skip animation, blocked concurrent draws, navigation during a shuffle, keyboard focus recovery, picker routing, deduplication/exclusions, reflection retention, preset/edit/clear controls, reload reset, backup exclusion, mobile overflow and reduced motion, alongside existing app regression checks. Weighted picks, saved lists and multi-pick behavior remain out of scope.

### 4.2.2 Option Comparison Board

* **Entry & purpose:** Add an Option comparison board framework and a direct entry on Thinking & Decisions. Its introduction opens at `#/thinking/method/option-comparison`; saved boards use the existing `#/thinking/decision/<id>` route. Compare alternatives without automatic scores, random selection or recommendations.
* **Board:** Start with two editable options; support 2–6 options with stable unique IDs, optional names (up to 120 characters), and Benefits, Drawbacks, Uncertainties, and People affected notes (up to 2,000 characters per field). Align the same criteria across option columns; provide keyboard-accessible horizontal scrolling on smaller screens. Support adding/removing options, confirming removal when the option contains text, and optionally marking one alternative as the user's preference. Removing that option clears its preference. Preserve at least two options.
* **Context & conclusion:** Include an optional decision title, a context/what-matters-most field, and the existing Your decision and Your next action fields. Fields remain optional; completing a board does not select an option automatically. Editing a completed board reopens it as a draft.
* **Persistence & compatibility:** Use the existing local worksheet repository, autosave, revision checks, retry/load-saved-copy behavior, saved-entry list and delete flow. Save a versioned comparison payload and full method snapshot. Validate option count, IDs, supported fields, text limits and preferred-option references on save/import/restore. Old worksheets and version-1 exports/backups remain readable; comparison data must round-trip through worksheet JSON and full backups and be included in Markdown exports. Restore must remain atomic on malformed board data. No server or account is required.
* **Verification:** Cover domain boundaries, safe rendering, optional blanks, preferred-option removal, autosave/reload, save failures/conflicts, JSON/Markdown and backup/restore, completion/reopening, and desktop/mobile/light/dark usability.
* **Implementation & verification (2026-11-27):** `comparison-domain.js` validates the nested payload and option operations; `comparison.js` renders the board using existing worksheet lifecycle/storage. The full automated suite passed 140 tests. Installed-Chrome checks passed for creation, editable criteria, option limits, cancelled/confirmed removal, preference removal, autosave/reload, completion/reopening, deletion, mobile-contained scrolling, and desktop/light/dark presentation, alongside the existing app regression checks. Automated tests also confirm JSON/Markdown fidelity, backup round-trips, stale-save rejection, failed-write preservation and atomic rejection of malformed restores.

### 4.3 Module 2: Learning & Retention (Flip Cards)
* **Integration:** Mount existing flip-card web app as a native route (`#/flashcards`) sharing Shiori's styling and storage layer.
* **Features:**
  * Load starter decks from `data/decks.json` and allow custom user decks in IndexedDB.
  * Track review progress locally.
  * *(Future)* Cross-tool integration: "Send to Flashcards" button from reading notes or frameworks.

---

### 4.4 Module 3: Work & Dev Utilities
* **Execution:** 100% client-side. Editing, converting, formatting and copying payloads trigger zero network requests; payloads are neither persisted nor synchronized. Downloading the app's own static assets is separate from utility execution.
* **Navigation:** The homepage's Work & Dev Utilities section and the main **Utilities** navigation link open a searchable index at `#/utilities`, grouped into Encoding, Formatting, and Dates & time. Search by tool name, category and related terms, announcing result counts or an empty state. Show one tool at a time, with a desktop sidebar and mobile Switch tool/All tools controls. Support direct links at `#/utilities/web-codec`, `#/utilities/base64`, `#/utilities/json`, `#/utilities/markup` and `#/utilities/timestamp`, including Back/Forward, reload, focus and active-link state. Keep a shared catalog as the source for index entries and allowed tool routes. Use the shared theme and a responsive layout with labeled, keyboard-accessible controls and announced conversion/error messages.
* **Implemented Toolset:**
  * **HTML / URL Encoder & Decoder:** Provide a format selector for **URL component** or **HTML entities**, with explicit **Encode** and **Decode** actions. URL mode encodes query values/path segments, encodes spaces as `%20`, preserves literal `+` on decode, and reports malformed percent escapes or invalid UTF-8. HTML mode escapes ampersands, angle brackets and quotes, and decodes named/numeric entities without executing or rendering the resulting markup.
  * **Base64 Encoder & Decoder:** Encode/decode standard Base64 using UTF-8, preserving international characters and emoji. Accept ASCII whitespace and optional omitted ending padding when decoding. Reject malformed Base64 and binary data that is not valid UTF-8 with an actionable error.
  * **JSON Beautifier & Validator:** Provide Beautify / format (2/4-space indentation), Minify, Validate, copy and `.json` download actions. Report invalid syntax with a line/column location. Preserve original number literals, key order, duplicate keys and string escapes by changing only whitespace; show a portability notice for large numbers that other applications may round. Support scalar JSON as well as objects/arrays. Limit input to 1,048,576 characters, nesting to 200 levels and generated output to 8,388,608 characters; fail clearly when limits are exceeded. Validation alone does not generate output.
  * **XML / HTML Beautifier:** Provide XML/HTML and 2/4-space selectors plus Beautify, Clear, copy, use-output-as-input and `.xml`/`.html` download actions. Check XML well-formedness and show parser errors without stale output. Preserve original attributes, entities, comments, CDATA, processing instructions, mixed text, `xml:space="preserve"`, inline HTML, and preformatted/script/style content. Never render/execute payload markup or load its referenced resources. Format HTML without promising syntax repair. Apply the same input/depth/output limits as JSON.
  * **Unix Timestamp Converter:** Convert numeric Unix timestamps in explicit seconds/milliseconds to dates and date/time inputs back to timestamps. Provide Now, Clear, copy and text-download actions. Support dates before the epoch and exact millisecond precision. Date input explicitly selects UTC or browser local time; output always shows Unix seconds, Unix milliseconds, UTC ISO time and browser local time with timezone identification. Reject malformed input, nonexistent calendar/local daylight-saving times, sub-millisecond precision and dates outside the JavaScript date range. During a repeated local hour, choose the earlier occurrence and disclose that convention.
* **Shared Tool Controls:** Each tool has labeled input and read-only output fields, task-specific conversion actions, **Clear**, and **Copy output**. Encoding and beautifier tools offer **Use output as input**; beautifier and timestamp tools offer downloads. Copy/reuse/download controls are disabled when output is empty. Input or format changes clear stale output; conversion failures clear output and show an error. If clipboard access is unavailable, select the output and explain how to copy manually.
* **Payload Lifecycle:** Keep input/output only in page memory; switching tools retains their values for the current session, but reloading clears them. Browser navigation history may record tool routes, never payloads. Exclude payloads from browser storage, saved history, workspace backups and synchronization.
* **Planned Extensions:**
  * Maintain modular conversion and UI code so URL inspection, Base64URL support or JWT decoding can be added later.
* **Implementation & Verification (2026-11-25):** Controllers/conversion functions and the shared tool catalog live in `src/modules/utilities/`, with presentation in `styles/utilities.css`; global action coordination lives in `src/shell/global-actions.js`. The automated suite passed 126 tests, including HTML preservation/idempotence, catalog search/routes, JSON literal preservation/errors/limits, timestamp/daylight-saving cases, and global action sequencing/save failures. Installed-Chrome checks exercise index filtering, one-tool visibility, retained in-memory input, XML validation and mixed text/CDATA, inert HTML/resource handling, deep-link reload, desktop/mobile navigation, global settings/backup, and retained Learning/Test Lab behavior.

---

### 4.5 Planned Quick Pick extensions (within Thinking & Decisions)
* **Flexible Randomizer Engine:** Single reusable UI supporting multiple customizable lists.
* **Initial Lists (`data/pickers.json`):**
  * *What to Eat:* Customizable list of local spots, cuisines, or meal ideas.
  * *Boredom Buster:* Curated quick activities, reading, or side-project tasks.
* **Features:** Add/remove/toggle items temporarily (e.g., excluding places eaten at recently) and save custom lists to browser storage.

### 4.6 Test Lab

* **Purpose:** A separate navigation section for experiments outside the four primary intent zones.
* **Initial Experiment:** Preserve the Free Kick simulator under `#/lab/freekick`, accessible from the `#/lab` index and shared navigation.
* **Lifecycle:** Leaving the experiment stops/unloads its animation and input handlers. Provide a return link to Test Lab and a standalone full-screen option.
* **Compatibility:** Existing `freekick.html` bookmarks forward to the new Test Lab route. Experiments do not change learning progress or require a backend.

---

### 4.7 Timers & Routines

* **Navigation:** Add a fourth homepage card, **04 / TIME · Timers & Routines**, and a **Timers** navigation entry. Support `#/timers`, `#/timers/focus`, `#/timers/stopwatch` and `#/timers/routine`. A compact header timer opens the active tool and provides pause/resume across routes.
* **Focus Timer:** Editable focus/short-break/long-break durations of 1–180 whole minutes, 1–12 focus rounds and a configurable long-break frequency. Default to 25/5/15 minutes, four focus rounds and a long break after four rounds. Automatic progression is opt-in; otherwise each completed phase waits for the user. Count naturally completed focus rounds, excluding skips.
* **Stopwatch & Laps:** Upward clock, pause/resume and up to 500 laps with individual and cumulative times. Exclude paused time; retain laps across page navigation and tab reload until reset or replacement.
* **Routine Timer:** Editable exercise, meditation and breathing presets. Support 1–20 named steps of 1–86,400 whole seconds, optional inhale/exhale/hold cues, and 1–99 repeats of the whole sequence. Provide step add/remove, automatic progression, local save/update/load/delete and explicit start. Support up to 100 saved routines; report failed or stale writes without losing the editor.
* **Timing & lifecycle:** One active timer per tab, with confirmation before replacement/reset. Compute elapsed time from absolute timestamps, catch up after delayed callbacks, and wait at the next phase when auto-advance is off. Recover active state through tab-scoped session storage when available. Keep the clock running across routes, offer distraction-free view and Escape to exit, and honor reduced motion. Do not request notification permission until the user chooses notifications. Sound and notifications are optional, best-effort foreground/background alerts; browser/device suspension may delay them.
* **Persistence:** Store saved routines in the canonical workspace and include them in validated full-workspace backups. Accept older backups without routines, reject malformed or duplicate routine entries atomically and increase restored routine revisions to reject stale writes. Keep running clocks/laps outside workspace backups. Backup restore replaces saved routines while preserving the current clock and detaching the editor from any saved revision.
* **Verification:** Cover deadline catch-up, manual phase waits, pause/resume, skipped/completed focus counts, lap arithmetic, reload recovery, routine limits, stale writes and backup compatibility. Browser checks exercise entry points, persistent header controls, replacement cancellation, saved routines, real step transitions, reload and mobile layout.

## 5. Development Roadmap (Phased Rollout)

**MVP release boundary:** Phases 1–3 deliver the browser-local product. Accounts, backend storage and automatic cross-device synchronization are post-MVP and optional. PWA installation/offline startup is implemented as Phase 4; local persistence is required from Phase 1.

* **Phase 1 — Foundation & Core Thinking Tool**
  * Set up GitHub repository and GitHub Pages deployment.
  * Build responsive HTML/CSS shell (`index.html`, `main.css`) with calm typography and color palette.
  * Establish the versioned IndexedDB repository, save-failure/concurrent-tab behavior and full-workspace JSON backup/restore foundation. Extend backup coverage whenever a module adds durable data.
  * Implement `frameworks.json` schema and build **Aristotle’s 8-Step Decision Method** with Markdown export.
* **Phase 2 — Utilities & Integration**
  * **Implemented:** **HTML / URL Encode/Decode**, **Base64 Encode/Decode**, **JSON Beautifier & Validator**, **XML / HTML Beautifier**, and **Unix Timestamp Converter**, available through a searchable index and individual tool routes under `#/utilities`.
  * **Implemented:** Global Settings and full workspace Backup / restore access, with draft-save protection and refreshed views after restore.
  * Port/integrate existing **Flip Card** app into the unified shell.
* **Phase 3 — Randomizers & Power Features**
  * Extend **Quick Pick** within Thinking & Decisions with customizable saved lists and everyday presets.
  * Implement `Ctrl+K` Command Palette, favorites and unified history; verify global JSON Backup/Restore covers every MVP module before release.
* **Phase 4 — Post-MVP Polish & Offline PWA**
  * **Implemented:** Relative `manifest.webmanifest`, standalone launch, 192/512-pixel and maskable icons, Apple touch icon, app shortcuts and browser-aware installation help. Support HTTPS/localhost and both domain-root and project-subpath hosting.
  * **Offline bundle:** Generate `service-worker.js` with `npm run pwa:build` (also run automatically before `npm start`) and commit it with each app change. Precache the complete static app, including modules not visited yet, styles, static catalogs and Free Kick. Do not cache APIs, databases, arbitrary requests or personal payloads. Saved work remains in IndexedDB and full-workspace backups.
  * **Lifecycle:** Report offline readiness, network state, setup failures/retry and waiting updates. Install each complete content-versioned bundle atomically; preserve the old offline version if installation fails. Allow updates to activate only after all old Shiori windows close; never force a reload or skip waiting. Clean only caches belonging to the same deployment scope. Installation help respects existing worksheet-save and modal guards.
  * **Acceptance:** Verify manifest/installability and icon sizes, all precached asset URLs, failed-install recovery, scope-safe cleanup, excluded private requests, actual offline reload, first-use lazy modules, local save/reload and standalone Free Kick with HTTP caching disabled. Browser/device storage eviction still requires reconnecting; installation does not add cross-device sync or closed-app timer execution.
* **Phase 5 — Post-MVP Optional Backend & Sync**
  * Offer optional accounts/server storage, explicit local-to-account onboarding, offline change synchronization, conflict handling and account recovery.
  * Preserve browser-only mode and static hosting. Validate disconnect, reconnect, deletion, duplicate prevention and migration behavior before enabling sync publicly.
