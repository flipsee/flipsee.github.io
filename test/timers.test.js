import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimerEngine, focusPlan, routinePlan, validateRoutine, ROUTINE_PRESETS, formatTime } from '../src/modules/timers/domain.js';
import { createWorkspaceRepository } from '../src/shared/storage/workspace-repository.js';
import { exportBackup, readBackup } from '../src/shared/storage/backup.js';
import { routeFromHash } from '../src/shell/router.js';
import { createTimerScheduler } from '../src/modules/timers/scheduler.js';

function clock() {
  let time = 100000;
  const transitions = [];
  const engine = createTimerEngine({ now: () => time, onTransition: value => transitions.push(value) });
  return { engine, transitions, advance: value => { time += value; }, now: () => time };
}
const shortRoutine = () => routinePlan({ name: 'Intervals', repeats: 3, steps: [{ name: 'Work', seconds: 2 }, { name: 'Rest', seconds: 1 }] });

test('timer routes are directly addressable and reject unsupported modes', () => {
  for (const mode of ['', '/focus', '/stopwatch', '/routine']) assert.equal(routeFromHash('#/timers' + mode), '/timers' + mode);
  assert.equal(routeFromHash('#/timers/missing'), '/not-found');
});

test('focus plans include long breaks and validate finite whole durations and rounds', () => {
  const plan = focusPlan();
  assert.equal(plan.phases.filter(phase => phase.focus).length, 4);
  assert.equal(plan.phases.at(-1).name, 'Long break');
  assert.equal(plan.phases.at(-1).duration, 900000);
  assert.equal(focusPlan({ rounds: 8 }).phases.filter(phase => phase.name === 'Long break').length, 2);
  for (const options of [{ focus: 0 }, { focus: Infinity }, { rounds: 13 }, { shortBreak: 1.5 }, { longEvery: 0 }]) assert.throws(() => focusPlan(options));
});

test('countdowns catch up across many delayed callbacks and signal once without drifting', () => {
  const { engine, advance, transitions } = clock();
  engine.start(shortRoutine(), true);
  advance(6500);
  const current = engine.snapshot();
  assert.equal(current.index, 4); assert.equal(current.remaining, 1500); assert.equal(current.phase.round, 3);
  assert.equal(transitions.length, 1);
  advance(2500); assert.equal(engine.snapshot().status, 'complete');
  advance(300000); engine.snapshot(); assert.equal(transitions.length, 2);
});

test('manual advancement waits for the user and pause excludes paused time', () => {
  const { engine, advance } = clock();
  engine.start(shortRoutine()); advance(20000);
  assert.equal(engine.snapshot().status, 'ready'); assert.equal(engine.snapshot().index, 1);
  engine.resume(); advance(400); engine.pause(); advance(100000);
  assert.equal(engine.snapshot().remaining, 600);
  engine.resume(); advance(600); assert.equal(engine.snapshot().index, 2); assert.equal(engine.snapshot().status, 'ready');
});

test('skipping focus phases does not award completion; natural completion counts once', () => {
  const { engine, advance } = clock();
  engine.start(focusPlan({ focus: 1, shortBreak: 1, rounds: 2 }), true);
  engine.skip(); assert.equal(engine.snapshot().completedFocus, 0);
  advance(120000); assert.equal(engine.snapshot().status, 'complete'); assert.equal(engine.snapshot().completedFocus, 1);
  engine.snapshot(); assert.equal(engine.snapshot().completedFocus, 1);
  engine.reset(); assert.equal(engine.snapshot(), null);
});

test('skip at or after expiry advances the displayed phase once in automatic and manual mode', () => {
  for (const auto of [false, true]) for (const delay of [2000, 2500]) {
    const { engine, advance } = clock();
    engine.start(shortRoutine(), auto);
    const displayed = engine.snapshot().index;
    advance(delay);
    assert.equal(engine.skip(displayed), false);
    assert.equal(engine.snapshot().index, 1);
    assert.equal(engine.snapshot().phase.name, 'Rest');
    assert.equal(engine.snapshot().status, auto ? 'running' : 'ready');
  }
  const { engine, advance } = clock();
  engine.start(shortRoutine(), true); advance(2000);
  engine.snapshot(); // Another clock read processed the deadline before the click.
  assert.equal(engine.skip(0), false); assert.equal(engine.snapshot().index, 1);
  assert.equal(engine.skip(1), true); assert.equal(engine.snapshot().index, 2);
  engine.start(shortRoutine(), true); advance(2000);
  engine.skip(); assert.equal(engine.snapshot().index, 1, 'Default calls also respect the pre-expiry phase');
});

test('timer scheduler sleeps when idle or paused and slows down outside the visible tool', () => {
  const { engine } = clock(); const tasks = new Map(); let id = 0; let visible = { active: true, mode: 'stopwatch', hidden: false };
  const scheduler = createTimerScheduler({ read: () => engine.snapshot(), paint() {}, view: () => visible,
    schedule(callback, delay) { const key = ++id; tasks.set(key, { callback, delay }); return key; }, cancel(key) { tasks.delete(key); } });
  scheduler.refresh(); assert.equal(tasks.size, 0, 'Idle clock must schedule no work');
  engine.start({ kind: 'stopwatch' }); scheduler.refresh(); assert.equal([...tasks.values()][0].delay, 100);
  visible.active = false; scheduler.refresh(); assert.equal(tasks.size, 1); assert.equal([...tasks.values()][0].delay, 1000);
  visible.active = true; visible.hidden = true; scheduler.refresh(); assert.equal([...tasks.values()][0].delay, 1000);
  engine.pause(); scheduler.refresh(); assert.equal(tasks.size, 0);
  engine.resume(); scheduler.refresh(); assert.equal(tasks.size, 1);
  engine.reset(); scheduler.refresh(); assert.equal(tasks.size, 0);
  engine.start({ kind: 'stopwatch' }); scheduler.refresh(); scheduler.stop(); assert.equal(tasks.size, 0);
});

test('scheduler reaches short deadlines, paints completion and stops without a polling loop', () => {
  const { engine, advance } = clock(); let callback; let pendingDelay; let painted;
  let view = { active: true, mode: 'routine', hidden: false };
  const scheduler = createTimerScheduler({ read: () => engine.snapshot(), paint: state => { painted = state; }, view: () => view,
    schedule(task, delay) { callback = task; pendingDelay = delay; return 1; }, cancel() { callback = null; pendingDelay = null; } });
  engine.start(routinePlan({ name: 'Breathe', repeats: 1, steps: [{ name: 'Inhale', seconds: 1, cue: 'inhale' }] }), true);
  scheduler.refresh(); assert.equal(pendingDelay, 100);
  view = { active: true, mode: 'focus', hidden: false };
  advance(950); scheduler.refresh(); assert.equal(pendingDelay, 50, 'Slow updates must still meet the next phase deadline');
  advance(50); callback(); assert.equal(painted.status, 'complete'); assert.equal(callback, null);
});

test('stopwatch laps have individual and cumulative times and exclude pauses', () => {
  const { engine, advance } = clock();
  engine.start({ kind: 'stopwatch' }); advance(1234); engine.lap(); engine.pause(); advance(90000);
  engine.lap(); assert.equal(engine.snapshot().laps.length, 1);
  engine.resume(); advance(2000); engine.lap();
  assert.deepEqual(engine.snapshot().laps, [{ total: 1234, duration: 1234 }, { total: 3234, duration: 2000 }]);
  assert.equal(formatTime(3234, true), '00:03.2'); assert.equal(formatTime(3661000), '1:01:01');
});

test('running and paused timers recover on reload and reject corrupt session data', () => {
  const { engine, advance, now } = clock();
  engine.start(shortRoutine(), true); const serialized = engine.serialize(); advance(6500);
  const recovered = createTimerEngine({ now }); assert.equal(recovered.restore(serialized), true);
  assert.equal(recovered.snapshot().remaining, 1500);
  recovered.pause(); const paused = recovered.serialize(); advance(100000);
  assert.equal(recovered.restore(paused), true); assert.equal(recovered.snapshot().remaining, 1500);
  engine.start({ kind: 'stopwatch' }); advance(3000); const stopwatch = engine.serialize(); advance(5000);
  assert.equal(recovered.restore(stopwatch), true); assert.equal(recovered.snapshot().elapsed, 8000);
  assert.equal(recovered.restore('{broken'), false); assert.equal(recovered.snapshot(), null);
  assert.equal(recovered.restore(JSON.stringify({ version: 1, state: { kind: 'routine', status: 'running', phases: [] } })), false);
  assert.equal(recovered.snapshot(), null);
});

test('routines validate names, limits, cue types, and duplicate-free sequence generation', () => {
  for (const preset of Object.values(ROUTINE_PRESETS)) {
    validateRoutine(preset);
    assert.equal(routinePlan(preset).phases.length, preset.steps.length * preset.repeats);
  }
  for (const changes of [{ repeats: 0 }, { repeats: 100 }, { steps: [] }, { name: ' ' }, { steps: [{ name: 'Step', seconds: 0 }] }, { steps: [{ name: 'Step', seconds: 1, cue: '<script>' }] }, { steps: Array(21).fill({ name: 'Step', seconds: 1 }) }]) assert.throws(() => validateRoutine({ ...ROUTINE_PRESETS.exercise, ...changes }));
});

function memoryDatabase() {
  let stored; let fail = false;
  return { fail: () => { fail = true; }, async transact(change) { const outcome = change(structuredClone(stored)); if (outcome.record) { if (fail) { fail = false; throw new Error('Disk full'); } stored = structuredClone(outcome.record); } return structuredClone(outcome.result); }, close() {} };
}

test('saved routines persist in the workspace, detect stale writes and survive backups', async () => {
  const database = memoryDatabase(); const repository = createWorkspaceRepository({ database });
  const saved = await repository.saveRoutine({ ...ROUTINE_PRESETS.breathing, id: 'my-routine', revision: 0 });
  assert.equal(saved.revision, 1);
  const reopened = createWorkspaceRepository({ database }); assert.deepEqual(await reopened.routines(), [saved]);
  await assert.rejects(repository.saveRoutine({ ...saved, name: 'Stale' }, 0), { status: 409 });
  database.fail(); await assert.rejects(repository.saveRoutine({ ...saved, name: 'Not saved' }, 1), /Disk full/);
  assert.equal((await repository.routines())[0].name, saved.name);
  const backup = readBackup(exportBackup(await repository.exportWorkspace()).text);
  await repository.saveRoutine({ ...saved, name: 'Newer' }, 1);
  await repository.restoreWorkspace(backup, (await repository.session()).revision);
  const restored = (await repository.routines())[0]; assert.equal(restored.name, saved.name); assert.equal(restored.revision, 3);
  await assert.rejects(repository.saveRoutine(saved, 1), { status: 409 });
  await assert.rejects(repository.deleteRoutine(saved.id, 1), { status: 409 });
  await repository.deleteRoutine(restored.id, restored.revision); assert.deepEqual(await repository.routines(), []);
});

test('legacy backups remain readable and malformed routines are rejected atomically', async () => {
  const repository = createWorkspaceRepository({ database: memoryDatabase() });
  const legacy = await repository.exportWorkspace();
  assert.equal(readBackup(exportBackup(legacy).text).shared.routines, undefined);
  await repository.saveRoutine({ ...ROUTINE_PRESETS.exercise, id: 'keep', revision: 0 });
  const invalid = structuredClone(legacy); invalid.shared.routines = [{ ...ROUTINE_PRESETS.exercise, id: 'bad', revision: 1, repeats: -1 }];
  await assert.rejects(repository.restoreWorkspace(invalid, (await repository.session()).revision));
  assert.equal((await repository.routines())[0].id, 'keep');
  invalid.shared.routines = [{ ...ROUTINE_PRESETS.exercise, id: 'duplicate', revision: 1 }, { ...ROUTINE_PRESETS.exercise, id: 'duplicate', revision: 1 }];
  assert.throws(() => exportBackup(invalid));
});
