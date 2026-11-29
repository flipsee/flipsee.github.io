# Still — Codebase Requirements Specification

Date: 2026-11-16  
Status: Implementation-derived baseline, not an approved future product scope  
Related review: [Shiori requirements comparison](Shiori%20Requirements%20Review.md)  
Target product reference: [Shiori Project Requirements](Shiori%20Project%20Requirements.md)

Historical baseline: This records Still before the Shiori foundation refactor. The browser now uses a local IndexedDB workspace and shared homepage/navigation; see [Shiori Foundation Implementation](Shiori%20Foundation%20Implementation.md) for delivered behavior and current source paths. Account/server requirements below describe the retained legacy service, not the browser's mandatory runtime.

Target revision note: Shiori now specifies a browser-local MVP and optional post-MVP backend synchronization. This document remains the as-built Still baseline: its account/server requirements describe existing code, not requirements to retain a mandatory server in the Shiori MVP. See the target's `LOCAL-*` and `SYNC-F*` requirements for the replacement/adaptation contracts.

## 1. Purpose and scope

This document captures the observable requirements implemented by this repository. “Shall” describes the current behavior to preserve when changing or integrating the application; it does not imply that these requirements override the separate Shiori blueprint. Proposed Shiori work is recorded in the related review.

The main application is **Still**, an account-based flashcard study application. A learner manages decks, studies scheduled or practice queues, rates recall, and resumes account data across devices. Kids mode adapts wording for the same learner capabilities; it is not a separate permission role. A server operator runs the application and maintains persistent backups.

The repository also preserves a separate football simulation at `freekick.html`. It is not integrated into the study workflow or the Shiori shell.

Evidence reviewed: `index.html`, `styles.css`, `src/app.js`, all domain modules, storage and UI adapters, sample data, server modules, `README.md`, `package.json`, and the existing tests. Source paths and tests below are relative to the repository root. Evidence reflects this working tree, without an immutable commit reference.

## 2. Architecture and operating requirements

| ID | Requirement | Implementation evidence |
| --- | --- | --- |
| ARCH-01 | The application shall run with Node.js 22.13 or newer using `npm start`, without a frontend build step or third-party package installation. | `package.json`, `server.js` |
| ARCH-02 | Browser UI shall use native HTML, CSS and JavaScript modules. Pure study rules shall remain independent of DOM and persistence adapters. | `index.html`, `src/domain/`, `src/ui/`, `src/storage/` |
| ARCH-03 | The Node HTTP server shall serve the browser application and authenticated API. Account data shall persist in SQLite, using WAL and foreign keys. Static-only hosting is insufficient for the current application. | `server/http-app.js`, `server/account-store.js` |
| ARCH-04 | Each account shall own a revisioned snapshot of decks, preferences and study position. Review history and reward records shall persist separately in the same database. | `server/account-store.js`, `server/study-statistics.js`, `server/gamification.js` |
| ARCH-05 | Host, port, public origin and data location shall be configurable through `HOST`, `PORT`, `APP_ORIGIN` and `DATA_DIR`. Defaults shall be `127.0.0.1`, `3000`, development request origin and `.data/still.sqlite`, respectively. Production startup shall require an HTTPS application origin. | `server.js` |
| ARCH-06 | Persistent database backups shall be the recovery mechanism for full accounts, history and rewards. Independent replicas with separate database copies shall not be treated as synchronized deployments. | `README.md`, `server.js` |

## 3. Functional requirements

### 3.1 Accounts and data isolation

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| ACC-01 | A learner shall be able to register, sign in and sign out. Usernames shall be case-insensitive, contain 3–32 letters, digits, dots, underscores or hyphens, and be unique. Passwords shall contain 12–128 characters. Display names shall be nonblank after trimming and at most 60 characters; registration may fall back to the username. | `server/account-store.js`, `src/domain/account-data.js`; `test/accounts.test.js` |
| ACC-02 | A new account shall receive one empty “My first deck” deck and default preferences. Existing browser data shall not be automatically assigned to a new account. | `src/domain/account-data.js`, `src/app.js`; `test/accounts.test.js` |
| ACC-03 | Decks, schedules, settings, study position, history and rewards shall be scoped to the authenticated account. A client-supplied account identity shall not select another account's data. | `server/http-app.js`, server stores; `test/accounts.test.js`, `test/difficult-cards.test.js` |
| ACC-04 | Device sessions shall expire after 30 days. Signing out shall revoke the current session and clear displayed private data; other device sessions shall remain independent. | `server/account-store.js`, `src/app.js`; `test/accounts.test.js`, `test/app.test.js` |

### 3.2 Library and content management

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| LIB-01 | Learners shall create, rename and delete decks. Authored names shall be nonblank and at most 80 characters; descriptions shall be at most 240 characters. Renaming shall preserve deck identity, cards, schedules and study position. | `src/domain/library.js`, `src/app.js`; `test/domain.test.js` |
| LIB-02 | Deck deletion shall require confirmation and remove its cards and schedules while retaining independent recorded history and rewards. Deleting the final deck shall create a new empty deck. | `src/app.js`, `src/domain/library.js`; `test/domain.test.js`, `test/study-statistics.test.js`, `test/gamification.test.js` |
| LIB-03 | Learners shall add, edit and delete cards and browse all cards in the selected deck. Card deletion shall require confirmation. Content edits, including card-type changes, shall preserve existing review records unless explicitly resetting difficulty evidence. Card mutations shall rebuild the active queue to avoid stale references. | `src/domain/library.js`, `src/app.js`; `test/domain.test.js`, `test/card-types.test.js` |
| LIB-04 | Cards shall support up to 10 tags of at most 40 characters each. Authoring shall trim tags, normalize them to lowercase and remove duplicates. | `src/domain/tags.js`; `test/custom-study.test.js` |
| LIB-05 | Adding sample decks shall create fresh identities, cover all five card types and add only samples not already present. Existing sample edits and progress shall remain intact. Samples currently come from JavaScript rather than static JSON configuration. | `src/data/sample-decks.js`; `test/sample-decks.test.js` |

### 3.3 Card types and answer handling

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| CARD-01 | Basic cards shall present a nonblank question and answer. Legacy cards without an explicit type shall behave as basic cards. | `src/domain/card-types.js`; `test/card-types.test.js` |
| CARD-02 | Cloze cards shall accept one or more nonblank `{{answer}}` markers, hide every marked section until reveal and reveal/schedule them together as one card. Malformed markers shall be rejected. | `src/domain/card-types.js`; `test/card-types.test.js` |
| CARD-03 | Image cards shall support a question-side or answer-side embedded PNG, JPEG, GIF or WebP, require alternative text, and enforce a 512 KiB upload limit. Domain validation shall check the data URL format and encoded-size bound; it does not decode image bytes. Images shall travel with account data and exports. | `src/app.js`, `src/domain/card-types.js`; `test/card-types.test.js`, `test/deck-transfer.test.js` |
| CARD-04 | Typed-answer cards shall compare answers after Unicode NFKC normalization, case folding, trimming and collapsing whitespace. Spelling and punctuation differences shall remain significant. Checking shall reveal feedback; learners may reveal without typing. | `src/domain/card-types.js`, `src/app.js`; `test/card-types.test.js` |
| CARD-05 | Multiple-choice cards shall contain 2–6 distinct nonblank options, each at most 500 characters, one or more correct options and an optional explanation of at most 5,000 characters. Single-answer inputs shall use radio buttons; multiple-answer inputs shall use checkboxes and require exactly the correct set. | `src/domain/card-types.js`, `src/ui/render.js`; `test/card-types.test.js` |
| CARD-06 | Multiple-choice options shall shuffle by default, remain stable within a saved session across reveal/reload/resume and be reshuffled for new session seeds. Learners shall be able to retain authored order. Legacy single-answer cards shall remain readable. | `src/domain/card-types.js`, `src/domain/study-session.js`; `test/card-types.test.js` |
| CARD-07 | Typed/choice feedback shall not automatically determine scheduling. All card types shall require an explicit recall rating after reveal. Typed drafts and choice selections shall remain transient and clear on reload/sign-out or advancing the session. | `src/app.js`; `test/card-types.test.js`, `test/maintenance.test.js` |

### 3.4 Scheduled study and review policy

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| STUDY-01 | Scheduled queues shall include new cards and cards whose due timestamp is at or before the current time, excluding future cards. Original library order shall be preserved unless randomization is enabled. | `src/domain/review-schedule.js`, `src/domain/study-session.js`; `test/review-schedule.test.js` |
| STUDY-02 | Learners shall reveal an answer and then rate it `again`, `okay` or `good`. Unrevealed and completed cards shall not advance through ratings; each accepted rating shall advance exactly one position. | `src/domain/study-session.js`; `test/domain.test.js` |
| STUDY-03 | Default intervals shall be: `again` = 10 minutes; `okay` = maximum of 1 day and rounded previous interval × 1.2; `good` = maximum of 3 days and rounded previous interval × 2.5. Each result shall be capped at 365 days by default. A day shall mean 24 elapsed hours. | `src/domain/review-schedule.js`, `src/domain/preferences.js`; `test/review-schedule.test.js` |
| STUDY-04 | Scheduling shall persist due time, last review time, interval in minutes, lifetime review count, latest rating and bounded difficulty evidence. Existing due dates shall remain unchanged when preferences are edited. | `src/domain/review-schedule.js`; `test/preferences.test.js` |
| STUDY-05 | A configurable account-wide daily limit shall accept 0–10,000, with 0 meaning unlimited. It shall count current distinct cards whose latest saved review is on the device's local day, across all decks. Re-rating the same card shall not increase the count. Imported schedules may count; deleting a reviewed card removes it from this derived count. | `src/domain/preferences.js`; `test/preferences.test.js` |
| STUDY-06 | At the daily limit, scheduled ratings shall stop while browsing and editing remain available. Randomization and limit changes shall restart the current queue; reshuffling shall not reorder stored cards. | `src/app.js`, `src/domain/study-session.js`; `test/preferences.test.js`, `test/domain.test.js` |
| STUDY-07 | Completed non-empty scheduled sessions shall retain their summary for the local day. Empty queues shall refresh when eligible cards become due. Local day changes shall rebuild scheduled queues unless a saved resting state prevents restart. | `src/app.js`, `src/domain/account-data.js`; `test/accounts.test.js`, `test/study-ux.test.js` |

### 3.5 Practice modes, completion and difficulty

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| PRACT-01 | The study-mode dialog shall preview and start scheduled reviews, short practice, cram-all, latest-missed, selected-tag and difficult-card practice. Short practice shall accept 3, 4 or 5 cards, default to 3 and use fewer when the deck is smaller. Tag practice shall match any of up to 10 selected tags. Missed practice shall include only cards whose latest scheduled rating is `again`. | `src/domain/study-session.js`, `src/ui/custom-study.js`; `test/custom-study.test.js`, `test/short-practice.test.js`, `test/difficult-cards.test.js` |
| PRACT-02 | Practice shall include future cards, ignore the scheduled daily limit and respect card-order preferences. Ratings shall advance the practice queue without modifying schedules, scheduled-review statistics or difficulty evidence. Practice completion may earn separate session rewards. | `src/app.js`; `test/custom-study.test.js`, `test/gamification.test.js` |
| PRACT-03 | Practice queues, mode options, ratings, visible side, selected short-session size and completed state shall resume across reloads, devices and local midnight. Starting another mode shall replace the session; switching decks shall start scheduled reviews for that deck. | `src/domain/account-data.js`, `src/app.js`; `test/custom-study.test.js`, `test/short-practice.test.js` |
| PRACT-04 | Non-empty completed sessions shall offer a completion summary and “Finish for now.” Finishing shall save a resting state across devices and midnight, without adding rewards or signing out. Explicit study actions shall allow a new session. Failed saves shall retain the completion screen for retry. | `src/app.js`, `src/ui/render.js`; `test/study-ux.test.js` |
| DIFF-01 | A card shall be flagged difficult after at least 3 `again` ratings in its last 8 tracked scheduled reviews. Two consecutive `good` ratings shall clear prior miss evidence; `okay` shall count as neither a miss nor full recovery. | `src/domain/difficult-cards.js`; `test/difficult-cards.test.js` |
| DIFF-02 | Difficult cards shall have list badges, filtering, study guidance, a rewrite action and a dedicated practice mode. An explicit rewrite reset shall clear difficulty evidence while preserving schedule, lifetime review count and recorded history. | `src/ui/render.js`, `src/app.js`; `test/difficult-cards.test.js` |
| DIFF-03 | Legacy difficulty evidence shall be hydrated only from matching recorded history. The system shall not invent old misses from a lifetime review count. Schedule-inclusive exports shall preserve difficulty evidence; schedule-free sharing shall omit it. | `server/study-statistics.js`, `src/storage/deck-transfer.js`; `test/difficult-cards.test.js`, `test/review-compatibility.test.js` |

### 3.6 Statistics, goals and rewards

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| STAT-01 | Each successfully saved scheduled-review event shall be recorded atomically with its account update. Failed/conflicting saves, practice ratings and imported schedules shall not create scheduled-review events. | `server/account-store.js`, `server/study-statistics.js`; `test/study-statistics.test.js` |
| STAT-02 | Statistics shall support all-deck or deck-ID filtering, 7-day/30-day/all-time summaries and newest-saved-first history pages of 50 events using an exclusive ID cursor. History shall retain review-time question/deck snapshots after edits or deletion. | `src/ui/study-statistics.js`, `server/study-statistics.js`; `test/study-statistics.test.js` |
| STAT-03 | Retention shall equal repeat reviews rated `good` divided by all repeat reviews. First reviews shall be excluded; no repeat reviews shall display no percentage. Current/longest streaks shall use recorded local calendar days; the current streak may extend through yesterday and longest streak shall be independent of summary period. | `src/domain/study-statistics.js`; `test/study-statistics.test.js` |
| STAT-04 | Statistics shall show the last 14 days of activity and the next 14 days of current workload. Today shall include new/overdue cards; future workload shall neither predict rescheduling nor apply the daily limit. Review days shall use the reviewing device's recorded timezone offset. | `src/domain/study-statistics.js`, `src/ui/study-statistics.js`; `test/study-statistics.test.js` |
| STAT-05 | Tracking shall begin when the feature/account is created. Missing historical events shall not be reconstructed from last-review-only records. | `server/study-statistics.js`; `test/study-statistics.test.js` |
| REWARD-01 | The daily short-session goal shall default to 1 and be configurable from 1–5. Goals shall be separate from the scheduled daily card limit. | `src/domain/preferences.js`, `src/ui/settings.js`; `test/gamification.test.js` |
| REWARD-02 | Finishing any tracked non-empty session shall earn 10 points, called stars in Kids mode, regardless of rating outcomes. Only short sessions shall count toward the short-session goal. Empty, abandoned, imported or already-partially-completed legacy sessions shall not receive retroactive completion rewards. | `server/gamification.js`; `test/gamification.test.js` |
| REWARD-03 | Achievements shall recognize a first session, five sessions, studying on three separate days and completing a session containing an `again` rating. A seven-day tracker shall count completed sessions; rest days shall not remove rewards. | `server/gamification.js`, `src/ui/gamification.js`; `test/gamification.test.js` |
| REWARD-04 | Server-owned session identities and validated one-card transitions shall prevent duplicate rewards on reload, retry or stale saves. Rewards shall use server time with the saved study timezone offset and commit atomically with account/history changes. | `server/gamification.js`, `server/account-store.js`; `test/gamification.test.js`, `test/maintenance.test.js` |

### 3.7 Preferences, reading and accessible interaction

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| UX-01 | Settings shall use drafts: Save shall persist before applying; Cancel, close and Escape shall discard drafts. Reset controls shall populate defaults requiring Save. Save failures shall retain the draft and active preferences. | `src/ui/settings.js`; `test/preferences.test.js` |
| UX-02 | Appearance shall support light, dark and system, default to system and follow device theme changes. Settings shall be account-wide and sync across devices. | `src/app.js`, `src/domain/preferences.js`; `test/preferences.test.js` |
| UX-03 | Kids mode shall default off and replace adult ratings with “Help me,” “Almost” and “Got it,” plus encouraging answer/difficulty/reward wording. It shall preserve rating keys, comparisons, schedules, keyboard shortcuts and statistics, and shall not restrict editing or deletion. Success encouragement shall follow a successful save. | `src/ui/study-copy.js`, `src/ui/render.js`; `test/kids-mode.test.js`, `test/gamification.test.js` |
| UX-04 | Read aloud shall use browser speech synthesis for visible text only, never speak hidden cloze answers and support voice selection, speeds 0.75/1/1.25 and auto-read off/questions/answers/both. Missing saved voices shall fall back to the browser default. Unsupported browsers shall receive an explanatory disabled control. | `src/ui/card-reader.js`, `src/ui/settings.js`; `test/card-reader.test.js`, `test/card-types.test.js` |
| UX-05 | Speech shall stop when the card context changes, a dialog opens or the page becomes hidden. Auto-read shall begin through study interactions, not initial page load or background refresh. | `src/app.js`, `src/ui/card-reader.js`; `test/card-reader.test.js` |
| UX-06 | Space shall flip cards and 1/2/3 shall rate revealed cards. Global study shortcuts shall respect dialogs, focused interactive controls, modifier keys, busy state and resting state. Hiding keyboard hints shall not disable shortcuts. | `src/app.js`, `src/domain/preferences.js`; `test/domain.test.js`, source inspection |
| UX-07 | The layout shall adapt to mobile with a collapsible Decks panel, accessible toggle/close/Escape/focus behavior, native modal dialogs, labeled controls and progress/status information. Icon actions shall retain accessible names and tooltips. | `index.html`, `styles.css`, `src/ui/mobile-navigation.js`; `test/study-ux.test.js`, `test/action-icons.test.js` |
| UX-08 | Completion shall group cards practiced, rating counts, server-confirmed rewards and goal progress. Expanded activity controls shall retain expansion during study. Empty sessions shall not imply earned completion rewards. | `src/ui/render.js`; `test/study-ux.test.js` |

### 3.8 Portability and legacy browser data

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| PORT-01 | Learners shall export the current deck or all decks as CSV or version-1 `still-decks` JSON, optionally including schedules. Exports shall preserve supported card content, tags, images and choice settings, but exclude account credentials, preferences, study position, history and rewards. | `src/storage/deck-transfer.js`, `src/ui/deck-transfer.js`; `test/deck-transfer.test.js` |
| PORT-02 | Imports shall parse and validate the full file, show a preview and add new deck/card identities only after confirmation and a successful save. Repeated imports shall add copies; schedules shall be discarded by default and retained only by explicit choice. Failed saves shall preserve the preview for retry. | `src/storage/deck-transfer.js`, `src/ui/deck-transfer.js`; `test/deck-transfer.test.js` |
| PORT-03 | CSV shall support `question,answer` or `front,back`, optional deck grouping/consistent descriptions, quoted commas, escaped quotes, multiline fields and UTF-8 BOM. Advanced fields shall support card types, tags, images, choices, explanations and review JSON; CSV correct-choice numbers shall be one-based. Export metadata shall distinguish equal deck names and reversibly escape spreadsheet formulas. | `src/storage/deck-transfer.js`; `test/deck-transfer.test.js` |
| PORT-04 | Import files shall be at most 10 MiB and 10,000 cards. Saving the resulting account shall also satisfy the separate 5 MiB JSON request limit, including embedded images. | `src/storage/deck-transfer.js`, `server/http-app.js`; `test/deck-transfer.test.js`, `test/accounts.test.js` |
| PORT-05 | Signed-in learners shall explicitly import detected legacy browser libraries, optionally with preferences. Import shall preserve schedules, avoid identity collisions and leave source browser storage unchanged. Browser library versions 1/2 and older optional fields shall remain compatible. | `src/storage/browser-import.js`, legacy repositories; `test/accounts.test.js`, `test/review-schedule.test.js` |

### 3.9 Synchronization and failure behavior

| ID | Requirement | Verification evidence |
| --- | --- | --- |
| SYNC-01 | Mutations shall derive next state, project supported snapshot fields, save against the current revision and then adopt canonical server state before reporting success. Transient inputs, filters and derived rewards shall not become persisted snapshot fields. | `src/app.js`, `src/domain/account-data.js`; `test/app.test.js`, `test/maintenance.test.js` |
| SYNC-02 | Stale saves shall return conflict status 409 instead of silently overwriting another device. The user shall be able to load the latest data; automatic conflict merging shall not occur. Unauthorized responses shall return the UI to sign-in. | `server/account-store.js`, `src/storage/account-api.js`, `src/app.js`; `test/accounts.test.js`, `test/app.test.js` |
| SYNC-03 | Visible, idle clients shall poll every 30 seconds and refresh when returning to the tab. Polling shall pause during open dialogs, hidden-tab state and mutations. “Load latest data” shall explicitly reload server state and discard open drafts. | `src/app.js`; `test/app.test.js` and source inspection |
| SYNC-04 | Failed saves shall keep retryable input/current card available and shall not present successful progress or rewards. Account, review-event and reward changes, including response-summary queries, shall complete within one database transaction and roll back together on failure. | `src/app.js`, `server/account-store.js`; `test/app.test.js`, `test/maintenance.test.js`, `test/study-statistics.test.js` |

## 4. Security, quality and operational constraints

| ID | Requirement or constraint | Evidence |
| --- | --- | --- |
| NFR-01 | Passwords shall use salted scrypt hashes; session cookies shall contain random opaque tokens whose hashes are persisted. Cookies shall be HttpOnly and SameSite=Lax, and Secure for an HTTPS configured origin. | `server/account-store.js`, `server/http-app.js`; `test/accounts.test.js` |
| NFR-02 | API writes shall require the application request header and origin checks; authenticated writes shall additionally require a valid session CSRF token. API responses shall use `Cache-Control: no-store`. JSON bodies shall have byte-count limits and a JSON content type. | `server/http-app.js`; `test/accounts.test.js` |
| NFR-03 | Authentication shall be throttled by socket IP in process memory, defaulting to 40 login/registration requests per 10-minute window. This does not constitute a distributed throttle. | `server/http-app.js`; `test/accounts.test.js` |
| NFR-04 | User text shall be escaped/rendered as text. Static serving shall use an explicit allowlist and exclude the database, server source and tests. The flashcard app shall receive a restrictive same-origin content security policy; the preserved simulation has a separate inline-script/style exception. | `src/ui/html.js`, `server/http-app.js`; `test/domain.test.js`, `test/accounts.test.js` |
| NFR-05 | Stable identities and legacy optional-field defaults shall preserve older library/card/review/import formats. Existing history shall not be fabricated during migrations. | domain modules and server stores; compatibility/statistics tests |
| NFR-06 | Automated regressions shall run with `npm test`. Existing DOM adapter tests shall not be interpreted as browser layout, WCAG conformance, device compatibility or load certification. | `package.json`, `test/`, `README.md` |

No supported user-concurrency target, response-time SLA, browser-version matrix, backup recovery objective or verified accessibility conformance level is defined in the implementation. Whole-account writes are bounded by the request limit; synchronous SQLite, whole-library validation/rendering and growing history/reward ledgers are known scaling constraints, not measured capacity guarantees.

## 5. Persistence and API contracts

### 5.1 Data model

| Entity | Persisted responsibilities |
| --- | --- |
| User/session | User identity, normalized username, display name, password salt/hash; session token hash, CSRF token and expiry. |
| Account snapshot | `decks`, `preferences`, nullable `study`; revision is maintained alongside the serialized snapshot. |
| Deck/card | Stable IDs; deck name/description/cards; question/answer/type/tags and applicable type-specific content. Optional sample identity and review data support compatibility. |
| Review record | `dueAt`, `lastReviewedAt`, `intervalMinutes`, `reviews`, `lastRating`; optional bounded `recentRatings` and rewrite-reset marker. Timestamps use epoch milliseconds. |
| Study position | Active deck, study/cards view, local-day key, timezone offset, resting flag; session card IDs, index, revealed state, rating prefix, mode, tags, choice/reward seed and optional short-session card limit. |
| Review event | Account/deck/card identity, review-time deck name/question/type, rating, review timestamp, local day and first/repeat-review marker. |
| Reward session | Account-scoped session seed, mode, deck/queue identity, validated progress, miss count and completion day. Server derives totals/badges from this ledger. |

All account snapshots shall contain at least one deck and internally consistent session references and rating prefixes. A timezone offset uses JavaScript's minutes-west-of-UTC convention, such as Singapore = -480. Account preferences default to original order, unlimited daily cards, one short-session daily goal, keyboard hints on, system appearance, Kids mode off, default voice, normal reading speed and auto-read off.

### 5.2 HTTP interface

| Method/path | Purpose and contract |
| --- | --- |
| `POST /api/register` | Accept username, password and optional name; create an account/device cookie; return authenticated session and account state. |
| `POST /api/login` | Accept credentials; create a device cookie; return authenticated session and account state. |
| `POST /api/logout` | Require authentication and write protections; revoke current session and expire its cookie. |
| `GET /api/session` | Return user, CSRF token, revision and account data with derived gamification. |
| `GET /api/data` | Return authenticated account revision/data with derived gamification. |
| `PUT /api/data` | Accept `{ data, revision, reviewEvent? }`; validate, atomically persist and return canonical next revision/data. |
| `GET /api/statistics?deckId=…&before=…` | Return account-scoped history page, all-time daily aggregates, tracking start, next cursor and current workload schedules; filters are optional. |

Expected failure cases include 400 invalid input, 401 missing/expired authentication, 403 request/CSRF rejection, 404 unavailable route, 409 revision/username conflict, 413 oversized request, 415 unsupported request content type and 429 authentication throttling. Unexpected failures shall return a generic 500 response without internal exception details.

## 6. Preserved standalone simulation

`freekick.html` implements a browser canvas free-kick simulator with adjustable power (45–125 km/h), launch angle (5–40 degrees), aim (-22 to +22 degrees) and sidespin (-10 to +10 rev/s), defensive-wall and trajectory-preview toggles, shoot/replay/reset controls, Space/R shortcuts, and speed/height/flight-time/bend outputs. Its model includes simplified gravity, drag, spin, wall and goal collisions. It has no account persistence or Shiori integration. Its CSS references Google Fonts, while the server's current policy allows only same-origin styles; external font loading must not be assumed to work.

## 7. Explicit exclusions and validation record

The current repository does not implement a Shiori intent dashboard, unified hash router, command palette, pinned tools, thinking worksheets, developer utilities, customizable pickers, global browser-state backup, IndexedDB account replacement, service worker or install manifest. There is no password recovery/email verification, account administration workflow, offline write queue, background review notification or automatic multi-device conflict merge.

On 2026-11-16, `npm test` completed on Node.js v22.23.4: **90 passed, 0 failed, 0 skipped**. Tests support the baseline behaviors; individual rows also identify source-only observations. No browser/device visual audit, live deployment check, load test or backup-restore drill was performed for this documentation task. Existing source files and the original Shiori blueprint were left unchanged.
