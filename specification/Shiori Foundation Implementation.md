# Shiori foundation implementation

Date: 2026-11-16  
Scope: Homepage, code organization, Learning navigation/local storage and Test Lab. This completes the agreed foundation work, not all Shiori MVP modules.

Update 2026-11-17: Thinking & Decisions now includes method selection, the eight-step worksheet, local autosave, saved decisions and exports. See [Thinking and Decisions Implementation](Thinking%20and%20Decisions%20Implementation.md). Remaining-scope statements below describe the original foundation checkpoint.

## Delivered behavior

| Area | Implementation |
| --- | --- |
| Homepage | Four intent zones, working Learning entry and a Test Lab link. Thinking, utilities and pickers are clearly marked as coming later. |
| Navigation | `#/`, `#/learning`, compatibility alias `#/flashcards`, `#/lab`, and `#/lab/freekick`. Unknown routes show a recovery link. Routes and assets work under a static-host project subpath. |
| Learning lifecycle | A controller mounts once, activates on entry and deactivates on exit. Returning preserves its queue and transient answer draft; reload restores persisted state. Leaving stops speech and its local refresh timer. Open draft dialogs and saves block navigation. |
| Learning actions | Settings and Backup / restore are shown only while Learning is open, including its `#/flashcards` alias. Home, Test Lab and other routes hide these controls. |
| Local persistence | IndexedDB schema version 1 holds one workspace per browser profile/origin. Revision checks prevent stale-tab overwrites. A scheduled rating, schedule update, history event, study position and any reward are written atomically. No mandatory login or account API call. |
| Learning parity | Existing card types, scheduling, tags, practice modes, difficulty recovery, statistics, local goals/rewards, Kids mode, settings, speech and imports are retained. Shared review-event validation is used by the local adapter and retained server implementation. |
| Samples | `data/decks.json` is the source of starter content; runtime loading and validation live in the Learning module. The old sample-module export remains as a compatibility adapter for existing tests/consumers. |
| Backup/restore | Complete version-1 `shiori-workspace` JSON contains decks/images/schedules, preferences, review events, reward ledger, study position and shared-workspace collections. Maximum file size is 50 MB. Restore previews before explicit replacement and commits atomically; invalid/stale/failed restores do not partially replace saved state. |
| Existing data | Still deck CSV/JSON and explicit legacy localStorage imports remain compatible. Deck imports do not restore account-wide history/rewards/preferences/sessions; the UI explains this. Existing SQLite account data is untouched. |
| Test Lab | Free Kick is hosted at `test-lab/freekick.html`, linked from the Test Lab index and embedded by its hash route. Leaving unloads the simulation. The former root URL forwards to Test Lab. Third-party font loading was removed. |
| Hosting | `npm start` serves only public static assets; no database is opened. `npm run start:accounts` retains the old account service for later development, without connecting the browser UI to it. `.nojekyll` and relative asset URLs support static deployment. |
| Speech privacy | A voice not identified as local, including an unknown default, requires permission for the current visit before processing card text. Hidden answers are not spoken. |

## Code boundaries

- `src/app.js`: Shiori composition root, shared services, route views and theme coordination.
- `src/shell/`: guarded router and full-workspace backup interactions.
- `src/modules/learning/`: Learning controller lifecycle and sample catalog loader.
- `src/domain/`, `src/ui/`, `src/storage/`: preserved learning-rule/component/import paths. Keeping these paths avoids a broad mechanical rewrite; new features should enter through their module controller and repository port.
- `src/shared/storage/`: IndexedDB connection/transactions, workspace repository and backup validation.
- `styles/`: shared shell/tokens plus retained learning presentation; root `styles.css` is the stylesheet entry point.
- `server/static-app.js`, `scripts/serve.js`: database-free static development hosting with an explicit public asset allowlist.
- `server/`, `server.js`: retained account-service implementation for optional future integration.

The repository interface currently exposes the existing learning snapshot shape to preserve tested domain behavior. Naming compatibility in shared domain files and DOM IDs does not imply active account ownership. The browser composition root selects the local repository.

## Verification

- `npm test`: 100 tests passed, 0 failed, including retained server tests and new repository/router/static-host/storage-unavailable regressions.
- Real Chrome/IndexedDB checks: navigation, draft protection, saved study reload, local transaction abort rollback, stale-connection rejection, statistics, full backup preview/restore, database restore/reopen, desktop/mobile overflow, Free Kick controls and no `/api/` requests.
- `scripts/browser-check.mjs`: repeatable installed-Chromium checks with an isolated temporary profile and ignored screenshots in `.artifacts/`.
- `git diff --check`: no whitespace errors.

## Remaining scope and limits

Thinking worksheets, developer utilities, configurable pickers, favorites, unified reflection history, command palette, PWA installation/offline startup and optional server synchronization remain future work. Reserved shared collections are included in backups but do not provide those tools yet.

Browser data does not cross devices automatically and can be lost if site storage is cleared. Full backup/restore is the current cross-device/recovery path. Local rewards are personal progress records, not server-verified achievements. A single transactional record favors initial correctness; whole-workspace cloning and growing event/reward arrays are not load-tested capacity guarantees. IndexedDB upgrades are versioned and blocked upgrades report errors; later schema versions still need their explicit migrations.

The [original codebase baseline](Codebase%20Requirements%20Specification.md) and [initial gap review](Shiori%20Requirements%20Review.md) describe the repository before this refactor. Use this implementation record together with the [Shiori target requirements](Shiori%20Project%20Requirements.md) for current planning.
