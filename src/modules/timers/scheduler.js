/** Refresh only live clocks; keep faster drawing local to a visible stopwatch or breath cue. */
export function createTimerScheduler({ read, paint, view, schedule = setTimeout, cancel = clearTimeout }) {
  let pending = null;
  let stopped = false;
  function refresh() {
    if (pending !== null) cancel(pending);
    pending = null;
    if (stopped) return;
    const current = read();
    paint(current);
    if (current?.status !== 'running') return;
    const { active, mode, hidden } = view();
    const fast = active && mode === current.kind && !hidden
      && (current.kind === 'stopwatch' || ['inhale', 'exhale', 'hold'].includes(current.phase?.cue));
    const remaining = current.kind === 'stopwatch' ? 1000 - current.elapsed % 1000 : Math.max(1, current.remaining);
    const delay = fast ? Math.min(100, remaining) : Math.min(1000, remaining);
    pending = schedule(refresh, delay);
  }
  return {
    refresh,
    stop() { stopped = true; if (pending !== null) cancel(pending); pending = null; }
  };
}
