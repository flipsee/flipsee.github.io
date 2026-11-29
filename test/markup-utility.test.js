import test from 'node:test';
import assert from 'node:assert/strict';
import { beautifyMarkup } from '../src/modules/utilities/markup.js';
import { findTools, UTILITY_TOOLS } from '../src/modules/utilities/catalog.js';
import { routeFromHash } from '../src/shell/router.js';

test('HTML beautification indents block markup while preserving attributes and entities', () => {
  const source = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div data-x="a > b"><p>A &amp; B</p><hr></div></body></html>';
  const output = beautifyMarkup(source, 'html');
  assert.match(output, /<!DOCTYPE html>\n<html>\n  <head>\n    <meta charset="utf-8">\n  <\/head>/);
  assert.match(output, /<div data-x="a > b">\n      <p>A &amp; B<\/p>/);
  assert.equal(beautifyMarkup(output, 'html'), output, 'Formatting must be idempotent');
  assert.equal(beautifyMarkup('<div><section></section></div>', 'html', 4), '<div>\n    <section></section>\n</div>');
});

test('HTML mixed text, inline siblings and code remain intact', () => {
  for (const source of ['<p>Hello <b>world</b>!</p>', '<div><span>A</span><span>B</span></div>', '<pre>  first\n   second <b>raw</b></pre>', '<script>if (a < b) { run(">") }</script>', '<textarea>  hello\n world</textarea>', '<style>.a > .b { color: red; }</style>']) {
    assert.equal(beautifyMarkup(source, 'html'), source);
  }
  assert.match(beautifyMarkup('<ul><li>one<li>two</ul>', 'html'), /<li>one\n  <li>two/);
  assert.throws(() => beautifyMarkup('<div x="unfinished>', 'html'), /Unclosed/);
  assert.throws(() => beautifyMarkup('', 'html'), /Paste/);
  assert.throws(() => beautifyMarkup('<div>'.repeat(201), 'html'), /200 levels/);
});

test('tool search covers names, categories and synonyms and routes stay in sync with the index', () => {
  assert.equal(findTools('JSON pretty')[0].id, 'json');
  assert.equal(findTools('xml beautifier')[0].id, 'markup');
  assert.equal(findTools('date')[0].id, 'timestamp');
  assert.equal(findTools('encoding').length, 2);
  assert.equal(findTools('nothingmatches').length, 0);
  for (const tool of UTILITY_TOOLS) assert.equal(routeFromHash('#/utilities/' + tool.id), '/utilities/' + tool.id);
  assert.equal(routeFromHash('#/utilities/missing'), '/not-found');
});
