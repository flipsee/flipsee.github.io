import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawSequence } from '../src/modules/thinking/draw-sequence.js';

function fixture() {
  const phases = []; const results = []; const busy = []; const errors = [];
  const sequence = createDrawSequence({
    animate(phase) {
      let finish; let reject;
      const animation = { finished: new Promise((resolve, fail) => { finish = resolve; reject = fail; }), cancel: () => reject(new Error('cancelled')) };
      phases.push({ phase, finish }); return [animation];
    },
    reveal: value => results.push(value), onBusy: value => busy.push(value), onError: error => errors.push(error)
  });
  return { sequence, phases, results, busy, errors };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('draw sequence shuffles and turns before revealing the already chosen outcome once', async () => {
  const f = fixture(); const pending = f.sequence.start('Heads');
  assert.equal(f.sequence.busy, true); assert.deepEqual(f.results, []);
  assert.equal(await f.sequence.start('Tails'), false);
  f.phases[0].finish(); await settle();
  assert.equal(f.phases[1].phase, 'turn'); assert.deepEqual(f.results, []);
  f.phases[1].finish(); await settle();
  assert.equal(f.phases[2].phase, 'reveal'); assert.deepEqual(f.results, ['Heads']);
  f.phases[2].finish(); assert.equal(await pending, true);
  assert.deepEqual(f.busy, [true, false]); assert.equal(f.sequence.busy, false);
});

test('skip reveals the same selection immediately and cancelled phases cannot reveal twice', async () => {
  for (const phase of [0, 1, 2]) {
    const f = fixture(); const pending = f.sequence.start('Original choice');
    for (let index = 0; index < phase; index++) { f.phases[index].finish(); await settle(); }
    f.sequence.skip(); f.sequence.skip(); await pending;
    assert.deepEqual(f.results, ['Original choice']); assert.deepEqual(f.errors, []);
    assert.equal(f.sequence.busy, false);
  }
});

test('navigation/edit cancellation discards an unrevealed draw and does not affect the next draw', async () => {
  const f = fixture(); const first = f.sequence.start('Old');
  f.sequence.cancel(); const next = f.sequence.start('New');
  await first; f.sequence.skip(); await next;
  assert.deepEqual(f.results, ['New']); assert.deepEqual(f.errors, []);
});

test('reduced motion reveals immediately without starting animation phases', async () => {
  const f = fixture(); await f.sequence.start('Instant', true);
  assert.deepEqual(f.phases, []); assert.deepEqual(f.results, ['Instant']); assert.equal(f.sequence.busy, false);
});
