/** Coordinate cancellable presentation phases; the caller selects the outcome once. */
export function createDrawSequence({ animate, reveal, onBusy, onError }) {
  let current;
  const stop = run => { for (const animation of run.animations) animation.cancel(); run.animations.clear(); };
  const commit = run => { if (!run.revealed) { run.revealed = true; reveal(run.value); } };
  return {
    get busy() { return Boolean(current); },
    async start(value, immediate = false) {
      if (current) return false;
      if (immediate) { reveal(value); return true; }
      const run = { value, revealed: false, animations: new Set() }; current = run;
      onBusy(true);
      try {
        for (const phase of ['shuffle', 'turn', 'reveal']) {
          if (current !== run) return false;
          if (phase === 'reveal') commit(run);
          const animations = animate(phase);
          for (const animation of animations) run.animations.add(animation);
          await Promise.all(animations.map(animation => animation.finished));
          for (const animation of animations) run.animations.delete(animation);
        }
        return true;
      } catch (error) { if (current === run) onError(error); return false; }
      finally { if (current === run) { current = null; stop(run); onBusy(false); } }
    },
    skip() {
      if (!current) return;
      const run = current; current = null; stop(run); commit(run); onBusy(false);
    },
    cancel() {
      if (!current) return;
      const run = current; current = null; stop(run); onBusy(false);
    }
  };
}
