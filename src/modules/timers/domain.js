const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const only = (value, keys) => plain(value) && Object.keys(value).every(key => keys.includes(key));
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 80;
export const ROUTINE_PRESETS = {
  exercise: { name: 'Move & rest', repeats: 6, steps: [{ name: 'Work', seconds: 30 }, { name: 'Rest', seconds: 30 }] },
  meditation: { name: 'A quiet moment', repeats: 1, steps: [{ name: 'Settle in', seconds: 30 }, { name: 'Meditate', seconds: 300 }, { name: 'Finish gently', seconds: 15 }] },
  breathing: { name: 'Gentle breathing', repeats: 6, steps: [{ name: 'Inhale', seconds: 4, cue: 'inhale' }, { name: 'Exhale', seconds: 6, cue: 'exhale' }] }
};

export function validateRoutine(value) {
  if (!only(value, ['id', 'revision', 'name', 'repeats', 'steps']) || !text(value.name)
    || !integer(value.repeats, 1, 99) || !Array.isArray(value.steps) || value.steps.length < 1 || value.steps.length > 20
    || value.steps.some(step => !only(step, ['name', 'seconds', 'cue']) || !text(step.name) || !integer(step.seconds, 1, 86400)
      || (step.cue !== undefined && !['inhale', 'exhale', 'hold', 'none'].includes(step.cue)))
    || (value.id !== undefined && (typeof value.id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(value.id)))
    || (value.revision !== undefined && !integer(value.revision, 0, Number.MAX_SAFE_INTEGER))) {
    throw new Error('Use a routine name, 1–20 named steps of 1–86,400 whole seconds, and 1–99 rounds.');
  }
  return structuredClone(value);
}

export function routinePlan(routine) {
  const valid = validateRoutine(routine);
  return { kind: 'routine', title: valid.name.trim(), phases: Array.from({ length: valid.repeats }, (_, round) => valid.steps.map(step =>
    ({ name: step.name.trim(), duration: step.seconds * 1000, round: round + 1, cue: step.cue || 'none', focus: false }))).flat() };
}

export function focusPlan({ focus = 25, shortBreak = 5, longBreak = 15, rounds = 4, longEvery = 4 } = {}) {
  if (![focus, shortBreak, longBreak].every(value => integer(value, 1, 180)) || !integer(rounds, 1, 12) || !integer(longEvery, 1, 12)) {
    throw new Error('Use 1–180 whole minutes and 1–12 rounds.');
  }
  const phases = [];
  for (let round = 1; round <= rounds; round++) {
    phases.push({ name: 'Focus', duration: focus * 60000, round, cue: 'none', focus: true });
    if (round < rounds || round % longEvery === 0) phases.push({ name: round % longEvery === 0 ? 'Long break' : 'Short break', duration: (round % longEvery === 0 ? longBreak : shortBreak) * 60000, round, cue: 'none', focus: false });
  }
  return { kind: 'focus', title: 'Focus Timer', phases };
}

export function formatTime(milliseconds, tenths = false) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const value = `${hours ? hours + ':' : ''}${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  return value + (tenths ? '.' + Math.floor(Math.max(0, milliseconds) % 1000 / 100) : '');
}

/** Absolute deadlines keep time correct after throttling, suspension, and reload. */
export function createTimerEngine({ now = Date.now, onTransition = () => {} } = {}) {
  let state = null;
  function tick() {
    if (!state || state.status !== 'running' || state.kind === 'stopwatch') return;
    let changed = false;
    while (state.status === 'running' && now() >= state.deadline) {
      changed = true;
      const end = state.deadline;
      if (state.phases[state.index].focus) state.completedFocus++;
      if (++state.index >= state.phases.length) {
        state.index = state.phases.length - 1; state.status = 'complete'; state.remaining = 0;
      } else {
        state.remaining = state.phases[state.index].duration;
        state.deadline = end + state.remaining;
        if (!state.autoAdvance) state.status = 'ready';
      }
    }
    if (changed) onTransition(snapshot(false));
  }
  function snapshot(update = true) {
    if (update) tick();
    if (!state) return null;
    const elapsed = state.kind === 'stopwatch' ? state.elapsed + (state.status === 'running' ? Math.max(0, now() - state.anchor) : 0) : 0;
    const remaining = state.kind === 'stopwatch' ? 0 : state.status === 'running' ? Math.max(0, state.deadline - now()) : state.remaining;
    return { ...structuredClone(state), elapsed, remaining, phase: state.phases?.[state.index] };
  }
  return {
    snapshot,
    start(plan, autoAdvance = false) {
      if (plan.kind === 'stopwatch') state = { kind: 'stopwatch', title: 'Stopwatch & Laps', status: 'running', anchor: now(), elapsed: 0, laps: [] };
      else {
        if (!['focus', 'routine'].includes(plan.kind) || !text(plan.title) || !Array.isArray(plan.phases) || !plan.phases.length || plan.phases.length > 1980
          || plan.phases.some(p => !text(p.name) || !integer(p.duration, 1000, 86400000) || !integer(p.round, 1, 99) || !['none', 'inhale', 'exhale', 'hold'].includes(p.cue) || typeof p.focus !== 'boolean')) throw new Error('Invalid timer sequence.');
        state = { ...structuredClone(plan), status: 'running', index: 0, completedFocus: 0, remaining: plan.phases[0].duration, deadline: now() + plan.phases[0].duration, autoAdvance: Boolean(autoAdvance) };
      }
      return snapshot();
    },
    pause() {
      tick();
      if (state?.status !== 'running') return;
      if (state.kind === 'stopwatch') state.elapsed += Math.max(0, now() - state.anchor);
      else state.remaining = Math.max(0, state.deadline - now());
      state.status = 'paused';
    },
    resume() {
      if (!state || !['paused', 'ready'].includes(state.status)) return;
      state.anchor = now(); state.deadline = now() + (state.remaining || 0); state.status = 'running';
    },
    skip(expectedIndex = state?.index) {
      tick();
      // Expiry may already have advanced the phase the user was looking at.
      if (!state || state.kind === 'stopwatch' || state.status === 'complete' || state.index !== expectedIndex) return false;
      if (state.index + 1 >= state.phases.length) { state.status = 'complete'; state.remaining = 0; }
      else { state.index++; state.remaining = state.phases[state.index].duration; state.deadline = now() + state.remaining; if (state.status === 'ready') state.status = 'paused'; }
      return true;
    },
    lap() {
      const current = snapshot();
      if (current?.kind !== 'stopwatch' || current.status !== 'running' || state.laps.length >= 500) return;
      state.laps.push({ total: current.elapsed, duration: current.elapsed - (state.laps.at(-1)?.total || 0) });
    },
    reset() { state = null; },
    serialize() { tick(); return JSON.stringify({ version: 1, state }); },
    restore(serialized) {
      state = null;
      try {
        const value = JSON.parse(serialized);
        const saved = value.state;
        if (value.version !== 1 || !plain(saved) || !['running', 'paused', 'ready', 'complete'].includes(saved.status)) return false;
        if (saved.kind === 'stopwatch') {
          if (!Number.isFinite(saved.anchor) || !Number.isFinite(saved.elapsed) || saved.elapsed < 0 || !Array.isArray(saved.laps) || saved.laps.length > 500) return false;
          let previous = 0;
          for (const lap of saved.laps) { if (!Number.isFinite(lap.total) || !Number.isFinite(lap.duration) || lap.total < previous || lap.duration !== lap.total - previous) return false; previous = lap.total; }
          state = { kind: 'stopwatch', title: 'Stopwatch & Laps', status: saved.status, elapsed: saved.elapsed, anchor: saved.anchor, laps: saved.laps };
        } else {
          if (!Number.isFinite(saved.deadline) || !Number.isFinite(saved.remaining) || saved.remaining < 0 || !integer(saved.index, 0, (saved.phases?.length || 0) - 1) || !integer(saved.completedFocus, 0, 12)) return false;
          this.start({ kind: saved.kind, title: saved.title, phases: saved.phases }, saved.autoAdvance);
          state = { ...state, index: saved.index, completedFocus: saved.completedFocus, status: saved.status, deadline: saved.deadline, remaining: Math.min(saved.remaining, saved.phases[saved.index].duration) };
        }
        return true;
      } catch { state = null; return false; }
    }
  };
}
