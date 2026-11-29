# Shiori

A calm, browser-local home for thinking, learning and everyday tools. The current site includes guided decision/reflection worksheets, option comparison boards, a Quick Decision Picker, the flashcard Learning workspace, encoding and beautification utilities, a Unix timestamp converter, and a Test Lab containing Free Kick. Saved-list Life & Quick Pickers remain planned.

## Run locally

Use Node.js 22.13 or newer:

```sh
npm start
```

Open http://localhost:3000. No package installation, build, account or backend API is required. The command starts an allowlisted static file server; it does not open or modify the old account database.

Use the same browser profile and address to return to saved work. Opening HTML directly through `file://` is unsupported; use an HTTP static host.

```sh
npm test
node scripts/browser-check.mjs
```

The optional browser check uses an installed Chrome/Edge/Chromium (or `CHROME_PATH`), creates an isolated temporary browser profile, checks real IndexedDB and desktop/mobile navigation, and writes screenshots to ignored `.artifacts/`. It does not install a browser or touch your regular browser profile.

## Navigation

| Route | Destination |
| --- | --- |
| `#/` | Shiori homepage, with four intent zones |
| `#/thinking` | Decision method selection and saved decisions |
| `#/thinking/method/option-comparison` | Option comparison board introduction and creation |
| `#/thinking/picker` | Quick Decision Picker for low-stakes choices |
| `#/thinking/method/eight-step-decision` | Method introduction, eight-step preview and Start a decision |
| `#/thinking/decision/<id>` | Resume or review a saved worksheet |
| `#/learning` | Learning: decks, Study and All cards |
| `#/flashcards` | Compatibility alias for Learning |
| `#/utilities` | Searchable utility index, grouped by task |
| `#/utilities/web-codec`, `#/utilities/base64` | HTML / URL and Base64 encoding tools |
| `#/utilities/json`, `#/utilities/markup` | JSON beautifier/validator and XML / HTML beautifier |
| `#/utilities/timestamp` | Unix timestamp converter |
| `#/lab` | Test Lab experiment index |
| `#/lab/freekick` | Free Kick simulator |

Home, Thinking, Learning and Test Lab remain accessible from the shared navigation. Learning mounts once; leaving stops speech, closes the mobile deck panel and pauses its local refresh timer. Returning keeps the study position. Close a draft dialog before navigating; unsaved dialogs and in-flight saves block route changes. The simulation unloads when leaving Test Lab. `freekick.html` forwards old bookmarks to the lab route; the standalone simulation lives in `test-lab/freekick.html`.

Settings and full workspace backup/restore are available in the header on every page. Settings includes a global appearance section and the existing Learning preferences. Opening either action first flushes pending Thinking edits; a failed save keeps the worksheet available for retry. Open dialogs and in-flight saves block competing actions and navigation. After restoring while viewing a Thinking worksheet, Shiori returns to the refreshed Thinking index, including when the backup removed that worksheet. Life & Quick Pickers remains a descriptive placeholder.

## Local data and backups

IndexedDB database `shiori.workspace`, schema version 1, is the authoritative database. One workspace belongs to each browser profile and origin (scheme, hostname and port). Different browsers, devices, hostnames or ports do not share data automatically. Clearing site data removes this workspace. Private browsing or restrictive browser settings may prevent durable storage.

- Cards/images, schedules, preferences, saved session/rest state, review history and reward sessions persist locally.
- Rating changes, history, session position and completion rewards save in one IndexedDB transaction. UI advances only after commit; failed saves stay retryable.
- Writes check a monotonically increasing revision. A stale tab gets a conflict rather than overwriting another tab. Use **Load latest data** to explicitly discard a draft and adopt the newest workspace. Active Learning checks local time/revisions every 30 seconds and on returning to the tab; these are local reads, not network polling.
- **Backup / restore** downloads version-1 `shiori-workspace` JSON with all durable workspace fields, including embedded images. Backups are limited to 50 MB. Restore validates and previews first, then asks before atomically replacing the workspace. Download the current backup before replacing it. Restore failures leave saved data intact; a stale restore must be previewed again.
- To move to another browser/device, download and restore a full workspace backup. No automatic sync is included. Browser-local persistence does not guarantee offline startup; installable/offline PWA support is later work.

## Thinking and decisions

The Thinking landing page offers **Think it through** for guided frameworks, **Compare your options** for a side-by-side board, and **Make a quick pick** for low-stakes decisions. The Quick Decision Picker accepts an optional question and 2–50 options, one per line. Blank lines and case-insensitive Unicode-normalized duplicates are ignored. Options allow up to 120 characters each; the question allows 160 characters. Include/exclude checkboxes temporarily remove options from the draw without deleting them; at least two distinct choices must remain enabled.

**Option Comparison Board:** Open **Compare your options**, review the four criteria, and choose **Create comparison board**. Start with two alternatives and add up to six. Give each an optional name and compare Benefits, Drawbacks, Uncertainties, and People affected. Mark one as your preference or click it again to clear the preference; the board does not score or rank alternatives. Removing an option containing text asks for confirmation, clears its preference if selected, and always preserves at least two options. Columns scroll horizontally inside the board on smaller screens.

Add optional context, a decision and next action. Boards autosave locally, appear as **Comparison** entries in the saved list, and support resume, completion, reopening through edits, deletion and retry after save conflicts/failures. Option names allow 120 characters and criterion notes allow 2,000 characters each. Worksheet JSON and full workspace backups preserve option IDs, all notes, order and preference; Markdown exports include every criterion. The new comparison layout and nested version-1 payload are additive; existing worksheets, version-1 files and backups remain supported.

The picker pairs an editor with an always-visible stack of cards, showing an inviting empty state before the first draw. Options appear as colorful include/exclude chips, with exact **1 in N chance each** odds. **Shuffle & pick** and **Shuffle & pick again** select independently with equal chances, using browser cryptographic randomness and rejection sampling. Cards shuffle for 700 ms, one turns forward and flips open, and a brief sparkle burst marks the result. **Skip animation** reveals the same preselected choice immediately; reduced-motion users and browsers without animation support get an immediate result. Repeat draws are blocked until the reveal finishes. Navigating away, editing, clearing or applying a preset cancels unfinished animations without a later reveal. A repeat result is possible. **Coin flip**, **Take a break**, and **Where to start?** supply editable starter options. **Edit options** returns focus to the options field; **Clear** resets everything. After a result, add an optional reaction under **How does that feel?** A separate pick count survives navigation during the session. Changing the question/options/exclusions clears the old result and reaction. No sound plays.

Picker content stays in page memory when navigating within the session, clears on reload or workspace restore, and never enters saved worksheets, history, backups or synchronization. Picking does not change study progress. Guided frameworks remain available for choices that need more thought.

**Animate draws** is a visible switch above the pick button. It follows the device's reduced-motion setting initially and explains when that setting disables animation. Turn it on to explicitly opt into shuffle/flip/sparkles, including on devices requesting reduced motion, or turn it off for instant results. This presentation preference lasts only for the page session; it does not change device settings. Browsers without animation support show an unavailable message.

Draws keep the page in place: no automatic scrolling, a fixed-size card area, and reserved space for secondary controls and reflection prevent layout jumps during shuffle, reveal or Skip animation. Long card content scrolls inside the card. Keyboard focus recovery uses `preventScroll`.

Choose **Thinking** in the main navigation or **Explore methods** on the homepage. The method selection page separates choosing an approach from starting a decision. The first method is the eight-step worksheet from the supplied reference; future methods are additional entries in `data/frameworks.json`, with their own IDs and versions.

The Thinking page groups frameworks into **Decision-making** and **Self-reflection**. Choose a framework, review its introduction, then start a decision or reflection. Write a title and notes and navigate using Back/Next or the connected **thinking trail**. The trail marks the current step separately from steps with notes and updates as you write without moving focus. On mobile, the trail scrolls horizontally. Notes counts indicate where you have written, without scoring your answers or requiring completion of every step.

The final **summary canvas** groups original step titles and notes into cards with **Revisit this step** controls. Empty cards remain available to explore, and long notes can be read in keyboard-accessible scrolling regions. Separate outcome cards contain **Your decision / Your next action**, or **Your insight / One small experiment** for reflections. Cards use the saved method snapshot, so older/custom frameworks keep their original prompts and order. Step transitions, confirmed-save feedback and completion indicators respect reduced motion. Autosave, exports, restore and optional-field behavior are retained.

Every field is optional. **Save & pause** returns to the framework list, where drafts and completed entries are labeled Decision or Reflection, with their method and last update time. Editing a completed entry reopens it as a draft.

Use **Delete** beside Resume/Review to remove a saved decision or reflection, including drafts and completed entries. Confirmation identifies the entry before removing its notes and answers from this browser. Cancel keeps it unchanged. Failed or conflicting deletes retain the list for retry; stale tabs cannot overwrite newer edits or recreate a deleted entry through autosave. Learning data and other entries are preserved.

**Authenticity & Growth** explores three perspectives: evolving identity, constructive expression of feelings, and adapting how values guide new situations. Its final review asks for **Your insight** and **One small experiment**. The introduction, worksheet and Markdown export include a source note crediting Herminia Ibarra as attributed in the supplied slide; prompts are original adaptations. The existing eight-step decision worksheet keeps its decision/next-action wording. Older saved methods without a type remain decisions.

Answers autosave locally after a brief pause. Navigation flushes pending saves before leaving; failures keep the draft open with retry/load-saved-copy controls. An unsaved tab prompts before closing. Saved worksheets include the full original method definition and version, so later catalog updates do not change existing decisions. Each decision has its own revision check; learning saves and decision saves preserve each other's data.

**Export Markdown** produces a readable worksheet with type-appropriate headings. **Export JSON** includes method/type/source, answers, status and timestamps; **Import worksheet JSON** on the Thinking index adds a separate copy (up to 2 MB) without replacing existing entries. The existing version-1 JSON format remains compatible with older decision exports. Full workspace backups also include decisions and reflections and are accessible from every page.

## Work & Dev Utilities

Open **Utilities** in the navigation or the homepage's **Open utilities** link. The index groups tools into Encoding, Formatting, and Dates & time, with search by name, category or related terms. Open one tool at a time using its direct link. Desktop keeps a compact searchable sidebar; mobile provides **Switch tool** and **All tools** controls. Browser Back/Forward and reload support individual tool URLs. Switching tools keeps their inputs/results in page memory; reload clears them. All conversion runs locally, with payloads excluded from backups/storage/sync.

- **HTML / URL:** Encode or decode HTML entities or URL components. URL mode encodes spaces as `%20` and preserves literal `+` when decoding.
- **Base64:** Encode and decode UTF-8 text, including emoji, using standard Base64. Invalid syntax and non-UTF-8 binary data show errors.
- **JSON beautifier:** Beautify/format with 2 or 4 spaces, minify, validate, copy or download JSON. Formatting changes whitespace only, preserving original number literals, duplicate keys, key order and string escapes. Large numbers display a portability notice; invalid syntax displays a line/column error. Limits: 1,048,576 input characters, 200 nesting levels and 8,388,608 output characters.
- **XML / HTML beautifier:** Choose XML or HTML and 2/4-space indentation, then beautify, copy, reuse or download the result. XML is checked for well-formedness. Formatting preserves original attributes, entities, comments, CDATA, processing instructions, mixed text, `xml:space="preserve"`, inline HTML and script/style/pre/textarea content. Output is text only; markup is never rendered or executed. HTML is formatted without repairing invalid markup. Limits match JSON (1,048,576 input characters, 200 nesting levels and 8,388,608 output characters).
- **Unix timestamps:** Choose seconds or milliseconds, convert in either direction, or use **Now**. Date input has an explicit UTC/browser-local selector; output includes both UTC and the browser's named local timezone. Supports negative timestamps and millisecond precision. Invalid calendar dates and nonexistent local daylight-saving times are rejected; repeated local hours use the earlier occurrence. Copy or download results as text.

Changing inputs/options clears stale results. Clipboard failures select the output for manual copying.

## Learning

Learning retains basic front/back, cloze, image, typed-answer and multiple-choice cards. It includes deck/card editing, tags, sample decks, configurable spaced repetition, randomized order, daily limits, short/cram/missed/tag/difficult practice, difficulty rewriting, statistics, goals/rewards, Kids mode, themes, speech controls and keyboard shortcuts.

New cards are due immediately. Default rating intervals are retry after 10 minutes, partly recalled after at least 1 day (previous interval times 1.2), and recalled after at least 3 days (previous interval times 2.5), capped at 365 days. A day means 24 elapsed hours. Editing cards preserves schedules. Practice advances its queue without changing schedules or scheduled-review statistics. Finishing a tracked non-empty session earns 10 local points/stars once; these are personal progress markers, not server-verified achievements.

Read aloud uses browser voices. Shiori asks permission for the current visit before using a voice not identified as local, including an unknown browser default. Voice providers may process text online. Hidden answers are not spoken. Space flips and 1/2/3 rate revealed cards; focused inputs and dialogs retain their usual keyboard behavior.

Sample content is configured in `data/decks.json`. **Add sample decks** adds only missing samples without replacing edits or progress. Images are embedded; no third-party fonts, images or analytics are needed.

### Existing Still data

In Learning, **Import / export decks** accepts the existing Still version-1 JSON format or CSV (`question,answer` or `front,back`). Imports are additive with new IDs; repeated imports add copies. Preview before adding and choose explicitly whether to retain schedules. All five types, tags, choice options and images round-trip. The existing 10 MB / 10,000-card import and 512 KB image-upload bounds remain; the old server's 5 MB HTTP cap does not limit local IndexedDB.

Deck files omit account history, rewards, preferences and saved sessions. These cannot be recovered from a deck export and are not fabricated. **Import browser cards** appears when older Still localStorage libraries are detected; original data remains untouched. Existing server accounts/database are not automatically assigned to the local workspace.

## Code organization

```text
index.html                            Shared shell, route views and learning dialogs
styles.css                            Public stylesheet imports
styles/tokens.css                     Shared shell/theme tokens
styles/shell.css                      Homepage, navigation, backup and lab layout
styles/learning.css                   Preserved learning components and base styles
src/app.js                            Shiori startup and service composition
src/shell/router.js                   Hash routes and guarded transitions
src/shell/workspace-backup.js         Backup preview/download/replace interactions
src/modules/learning/learning.js      Learning lifecycle and orchestration
src/modules/learning/sample-decks.js  Static JSON catalog loading/copying
src/modules/thinking/thinking.js      Method selection, worksheets and autosave lifecycle
src/modules/thinking/domain.js        Method/decision validation and import/export
src/modules/utilities/                Tool catalog/search, encoding, JSON/XML/HTML and timestamps
src/shell/global-actions.js           Global-dialog coordination and draft-save guard
src/domain/                           Pure learning rules and local reward transitions
src/ui/                               Existing learning DOM/speech components
src/storage/                          Legacy file/browser import and optional account adapter
src/shared/storage/database.js        IndexedDB schema/atomic transaction boundary
src/shared/storage/workspace-repository.js  Local workspace, history and reward storage
src/shared/storage/backup.js          Versioned complete-backup validation
src/data/sample-decks.js              Compatibility exports using the JSON catalog
scripts/serve.js                      Static development server entry point
scripts/browser-check.mjs             Optional real Chromium regression checks
server/static-app.js                  Public asset allowlist, including project subpaths
test-lab/freekick.html                Standalone Free Kick experiment
server.js, server/                    Retained optional account-service implementation
```

Existing `src/domain`, `src/ui` and transfer-module paths are preserved so tested learning components need no wholesale rewrite. New feature controllers belong under `src/modules`; shared infrastructure belongs under `src/shared`. UI/domain code should use a repository port rather than direct database access. The database currently stores one transactional workspace record, so writes/clones grow with the workspace; this establishes correctness, not a measured large-library capacity target. Later schema versions can split stores while keeping transaction and backup contracts.

## Static hosting and future backend

Deploy `index.html`, `styles.css`, `styles/`, `src/`, `data/`, `test-lab/`, `freekick.html` and `.nojekyll` on GitHub Pages or another static host. Do not publish `.data/` or server database backups. Assets and hash routes support project subpaths. To exercise one locally, set `BASE_PATH=/shiori` before starting the static server and open `/shiori/`. `HOST` and `PORT` also configure the static server.

`npm run start:accounts` starts the retained Node/SQLite account service for future backend development; the Shiori browser app still uses local IndexedDB and makes no account API calls. The legacy service uses `APP_ORIGIN`, `DATA_DIR`, `HOST`, `PORT` and `NODE_ENV`; keep existing database/sidecar backups private and unchanged. This command does not restore the old sign-in UI or enable sync. Optional authentication, consent-based onboarding, offline sync, deletion/conflict rules and account migration remain post-MVP work.

The target and historical baseline are in `specification/`. The implementation progress document distinguishes this completed foundation from the remaining Shiori modules.
