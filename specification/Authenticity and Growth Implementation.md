# Authenticity & Growth reflection

Implemented: 2026-11-17

## Placement and flow

Home → Thinking & Decisions → Choose a framework → Self-reflection → Authenticity & Growth → Start a reflection.

The Thinking index groups framework cards under Decision-making and Self-reflection. Saved entries display a Decision or Reflection badge independently of Draft/Completed status. The existing eight-step decision worksheet remains available under Decision-making.

## Reflection content

The three perspectives explore evolving identity; constructive expression of feelings, words and actions; and interpreting values in new roles or circumstances. Prompts retain the slide's warning that rigid ideas of authenticity can inhibit growth. They do not suggest that authenticity requires immediate disclosure of every thought or unquestioning adherence to past habits.

Final review asks for **Your insight** and **One small experiment**, with a prompt about stretching habits while respecting values. A source note credits Herminia Ibarra as attributed in the supplied slide. The introduction, saved worksheet and Markdown export retain the note; the graphic itself is not reproduced.

## Compatibility and persistence

The catalog adds a version-1 `authenticity-growth` definition with optional `kind: reflection` and `sourceNote`. Definitions without `kind` remain decisions. These fields are retained within each worksheet's immutable method snapshot; existing saved decisions need no migration or rewriting.

Reflections reuse browser-local autosave, pause/resume, completion/reopening, per-record conflicts, full-workspace backups and JSON import/export. The existing `shiori-decision` version-1 envelope and internal storage field names are retained for compatibility; UI labels and Markdown headings use the entry type. Learning data and Learning-only settings/backup visibility are unchanged.

Saved-list entries also offer **Delete**, with entry-specific confirmation for decisions and reflections. Deletion commits locally against the displayed entry revision, preserves unrelated entries/learning data, and removes the item from subsequent workspace backups. Failed or stale deletes leave saved records intact; stale autosaves cannot recreate deleted entries. Canceling does not write. Keyboard focus returns to the saved-entry heading after successful deletion.

## Validation

`npm test`: 109 tests passed, including grouped framework presentation, legacy type fallback, reflection labels, source/type preservation through JSON/Markdown and full backups, plus safe rendering of authored titles. The installed-Chrome workflow covers both framework groups, reflection creation/autosave/reload/completion and mobile layout alongside the existing decision, Learning and Test Lab flows.
