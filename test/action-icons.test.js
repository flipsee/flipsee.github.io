import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('deck and settings icon buttons retain accessible names, tooltips and existing action IDs', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [id, label] of [['edit-deck', 'Edit deck'], ['delete-deck', 'Delete deck'], ['add-card', 'Add card'], ['open-settings', 'Settings']]) {
    const button = html.match(new RegExp(`<button\\b[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?</button>`))?.[0];
    assert.ok(button, `Missing ${id} button`);
    assert.ok(button.includes('action-icon'));
    assert.ok(button.includes(`aria-label="${label}"`));
    assert.ok(button.includes('type="button"'));
    assert.match(button, /<svg[^>]*aria-hidden="true"[^>]*focusable="false"/);
    assert.ok(button.includes(`<span class="action-tooltip" aria-hidden="true">${label}</span>`));
  }
  const css = readFileSync(new URL('../styles/learning.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.action-icon:hover .action-tooltip,.action-icon:focus-visible .action-tooltip'));
});
