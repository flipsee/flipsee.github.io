import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePickOptions, pickOption } from '../src/modules/thinking/quick-pick.js';
import { routeFromHash } from '../src/shell/router.js';

test('quick pick parses trimmed distinct labels while retaining the first original spelling', () => {
  const parsed = parsePickOptions('  Tea \n\ncoffee\r\nTEA\n café\ncafe\u0301');
  assert.deepEqual(parsed.map(option => option.label), ['Tea', 'coffee', 'café']);
  assert.equal(parsePickOptions('').length, 0);
  assert.equal(parsePickOptions('a\nA').length, 1);
  assert.throws(() => parsePickOptions('a'.repeat(121)), /120/);
  assert.throws(() => parsePickOptions('a'.repeat(10001)), /10,000/);
  assert.equal(parsePickOptions(Array.from({ length: 50 }, (_, i) => `Choice ${i}`).join('\n')).length, 50);
  assert.throws(() => parsePickOptions(Array.from({ length: 51 }, (_, i) => `Choice ${i}`).join('\n')), /50/);
});

test('equal-chance draws reject the incomplete bucket instead of biasing results', () => {
  const options = parsePickOptions('A\nB\nC');
  const draws = [0xffffffff, 2];
  assert.equal(pickOption(options, new Set(), () => draws.shift()).label, 'C');
  assert.equal(draws.length, 0, 'The out-of-range bucket must be retried');
  for (let index = 0; index < 3; index++) assert.equal(pickOption(options, new Set(), () => index).label, options[index].label);
  assert.equal(pickOption(options, new Set(['b']), () => 1).label, 'C');
  assert.throws(() => pickOption(options, new Set(['a', 'b'])), /at least two/);
  assert.throws(() => pickOption([], new Set()), /at least two/);
  assert.throws(() => pickOption(options, new Set(), () => NaN), /failed/);
  assert.throws(() => pickOption(options, new Set(), () => { throw new Error('Randomness unavailable'); }), /unavailable/);
});

test('repeated picks can repeat and the direct picker route is accepted', () => {
  const options = parsePickOptions('Heads\nTails');
  assert.equal(pickOption(options, new Set(), () => 0).label, 'Heads');
  assert.equal(pickOption(options, new Set(), () => 0).label, 'Heads');
  assert.equal(pickOption(options, new Set(), () => 0xffffffff).label, 'Tails');
  assert.equal(routeFromHash('#/thinking/picker'), '/thinking/picker');
});
