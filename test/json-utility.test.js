import test from 'node:test';
import assert from 'node:assert/strict';
import { processJson } from '../src/modules/utilities/json.js';

test('JSON formatting preserves number literals, duplicate keys, escapes and ordering', () => {
  const source = '{"id":900719925474099312345,"ratio":1.2300e-4,"id":-0,"nested":[{},[],"a, b: { \\\"x\\\" }","\\u0061"],"huge":1e400}';
  const formatted = processJson(source);
  assert.match(formatted.warning, /preserved exactly/);
  assert.match(formatted.text, /\n  "id": 900719925474099312345/);
  assert.equal(processJson(formatted.text, 'minify').text, source);
  assert.match(processJson('[true,false,null]', 'format', 4).text, /\n    true/);
  for (const scalar of ['null', 'false', '123', '"hello"', '[]', '{}']) assert.equal(processJson(scalar).text, scalar);
});

test('JSON validation reports locations and rejects invalid syntax and excessive work', () => {
  for (const source of ['', '{"x":}', '[1,]', '{x:1}', '{"x":NaN}', 'true false']) {
    assert.throws(() => processJson(source), /Invalid JSON at line \d+, column \d+/);
  }
  assert.throws(() => processJson('{\n  "x": 1,\n}'), /line 3, column 1/);
  assert.throws(() => processJson('{"name":"a","value":a}'), /line 1, column 21/);
  assert.throws(() => processJson('abc'), /line 1, column 1/);
  assert.equal(processJson('{"x":1}', 'validate').text, '');
  assert.throws(() => processJson(' '.repeat(1024 * 1024 + 1)), /million/);
  assert.throws(() => processJson('['.repeat(201) + '0' + ']'.repeat(201)), /200 levels/);
});
