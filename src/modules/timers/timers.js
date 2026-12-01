import { createTimerEngine, focusPlan, routinePlan, validateRoutine, ROUTINE_PRESETS, formatTime } from './domain.js';
import { escapeHtml as html } from '../../ui/html.js';
import { createTimerScheduler } from './scheduler.js';

const numberField = (id, label, value, max, min = 1) => `<label class="field" for="${id}">${label}<input id="${id}" type="number" min="${min}" max="${max}" step="1" value="${value}" required></label>`;
const modeNames = { focus: 'Focus Timer', stopwatch: 'Stopwatch & Laps', routine: 'Routine Timer' };
const STORAGE_KEY = 'shiori.timer.session.v1';

/** Mounted once: page navigation never owns the active clock. */
export function mountTimers({ root, mini, repository }) {
  let active = false; let mode = 'focus'; let sound = false; let notify = false; let audio;
  let routines = []; let editing = null; let busy = false;
  let displayedPhaseIndex = null;
  let storage;
  try { storage = globalThis.sessionStorage; } catch { /* A timer still works without session storage. */ }
  root.innerHTML = `<div class="timers-heading"><div><p class="eyebrow">A LITTLE TIME, WELL SPENT</p><h1 id="timers-title" tabindex="-1">Timers &amp; Routines</h1><p class="timers-intro">Make time to focus, move, or pause.</p></div><button class="button secondary" id="timer-immersive" type="button" aria-pressed="false">Distraction-free view</button></div>
    <nav class="timer-modes" aria-label="Timer tools">${Object.entries(modeNames).map(([id, title]) => `<a href="#/timers/${id}" data-timer-mode="${id}">${html(title)}</a>`).join('')}</nav>
    <div class="timers-layout"><section class="timer-stage" aria-labelledby="timer-session-name">
      <p class="eyebrow" id="timer-session-name">Your next small step</p><h2 id="timer-phase">Ready when you are</h2>
      <div class="timer-breath" id="timer-breath" aria-hidden="true" hidden><span id="timer-breath-orb"></span></div>
      <p class="timer-clock" id="timer-clock" role="timer" aria-live="off" aria-label="Time">25:00</p>
      <p class="timer-detail" id="timer-detail">Choose your settings, then begin.</p>
      <progress id="timer-progress" max="1" value="0" aria-label="Current step progress" hidden></progress>
      <div class="timer-controls"><button class="button primary" id="timer-start" type="button">Start focus</button><button class="button secondary" id="timer-pause" type="button" hidden>Pause</button><button class="button secondary" id="timer-lap" type="button" hidden>Lap</button><button class="button secondary" id="timer-skip" type="button" hidden>Skip phase</button><button class="text-button" id="timer-reset" type="button" hidden>Reset</button></div>
      <p id="timer-announcement" class="timer-announcement" role="status" aria-live="polite"></p>
      <div class="timer-cues"><label><input id="timer-sound" type="checkbox"> Sound cues</label><button class="text-button" id="timer-notifications" type="button" aria-pressed="false">Enable notifications</button></div>
      <p class="timer-help">One timer runs at a time in this tab. Time stays accurate when you return. Background alerts depend on your browser and device.</p>
      <p id="timer-storage-note" class="timer-help" hidden>Reload recovery is unavailable. Keep this tab open while your timer runs.</p>
    </section><div class="timer-settings">
      <form id="timer-focus-form" class="timer-panel" data-timer-panel="focus"><h2>A rhythm for your focus</h2><p class="timer-help">A focus session, a little breathing room, then another fresh start.</p><div class="timer-fields">${numberField('focus-minutes', 'Focus · minutes', 25, 180)}${numberField('focus-short', 'Short break · minutes', 5, 180)}${numberField('focus-long', 'Long break · minutes', 15, 180)}${numberField('focus-rounds', 'Focus rounds', 4, 12)}${numberField('focus-long-every', 'Long break after rounds', 4, 12)}</div><label class="timer-check"><input id="focus-auto" type="checkbox"> Start the next phase automatically</label><p class="timer-help">Otherwise, each phase waits for you. A longer break follows each set of focus rounds.</p><button class="button secondary" type="submit">Start with these settings</button></form>
      <section class="timer-panel" data-timer-panel="stopwatch" hidden><h2>One lap at a time</h2><p class="timer-help">Start the clock, then tap Lap to mark a set, circuit, or milestone. Paused time is excluded.</p><p id="timer-lap-empty">Your laps will appear here.</p><div class="timer-lap-scroll"><table class="timer-laps" id="timer-laps" hidden><caption>Recorded laps</caption><thead><tr><th scope="col">Lap</th><th scope="col">Lap time</th><th scope="col">Total</th></tr></thead><tbody id="timer-lap-list"></tbody></table></div><p class="timer-help">Up to 500 laps per session. Lap records stay in this tab until you reset or start another timer.</p></section>
      <section class="timer-panel" data-timer-panel="routine" hidden><h2>Find your own rhythm</h2><label class="field" for="routine-preset">Start with a preset<select id="routine-preset"><option value="exercise">Exercise · move &amp; rest</option><option value="meditation">Meditation · a quiet moment</option><option value="breathing">Breathing · gentle rhythm</option><option value="custom" disabled>Custom / saved routine</option></select></label><p class="timer-help">Adjust each step to suit you. The complete sequence repeats each round.</p>
      <form id="timer-routine-form"><label class="field" for="routine-name">Routine name<input id="routine-name" maxlength="80" required></label><div id="routine-steps"></div><button class="text-button" id="routine-add-step" type="button">+ Add a step</button>${numberField('routine-rounds', 'Rounds', 6, 99)}<label class="timer-check"><input id="routine-auto" type="checkbox" checked> Start the next step automatically</label><div class="timer-routine-actions"><button class="button secondary" type="submit">Start this routine</button><button class="text-button" id="routine-save" type="button">Save routine</button></div></form>
      <div class="timer-saved"><label class="field" for="routine-saved">Your saved routines<select id="routine-saved"><option value="">Choose a saved routine</option></select></label><div class="timer-routine-actions"><button class="button secondary" id="routine-load" type="button" disabled>Load</button><button class="text-button" id="routine-delete" type="button" disabled>Delete</button><button class="text-button" id="routine-refresh" type="button">Refresh list</button></div><p id="routine-save-status" role="status" aria-live="polite"></p><p class="timer-help">Saved on this device and included in workspace backups. Loading a routine fills the editor; press Start when ready.</p></div></section>
    </div></div><p id="timer-error" class="form-error" role="alert"></p>`;
  mini.innerHTML = `<a href="#/timers" id="timer-mini-link"><span id="timer-mini-name">Timer</span> <strong id="timer-mini-time"></strong></a><button id="timer-mini-toggle" class="text-button" type="button" aria-label="Pause timer">Pause</button>`;
  const $ = id => root.querySelector('#' + id);
  function error(message = '') { $('timer-error').textContent = message; }
  function announce(message) { $('timer-announcement').textContent = message; }
  function persist() {
    try { if (!storage) throw new Error(); storage.setItem(STORAGE_KEY, engine.serialize()); }
    catch { $('timer-storage-note').hidden = false; }
  }
  function cue(current) {
    const message = current.status === 'complete' ? `${current.title} complete.` : `${current.phase.name}. Round ${current.phase.round}.${current.status === 'ready' ? ' Start when you are ready.' : ''}`;
    announce(message);
    if (sound && audio?.state === 'running') {
      const oscillator = audio.createOscillator(); const gain = audio.createGain();
      oscillator.connect(gain); gain.connect(audio.destination); oscillator.frequency.value = 660;
      gain.gain.setValueAtTime(0.08, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.35);
      oscillator.start(); oscillator.stop(audio.currentTime + 0.4);
    }
    if (notify && document.hidden && globalThis.Notification?.permission === 'granted') {
      try { new Notification('Shiori timer', { body: message, tag: 'shiori-timer' }); } catch { /* Some mobile browsers require a service worker. */ }
    }
    persist();
  }
  const engine = createTimerEngine({ onTransition: cue });
  try { engine.restore(storage?.getItem(STORAGE_KEY)); } catch { $('timer-storage-note').hidden = false; }
  function unlockSound() {
    if (!sound) return;
    try { const Audio = globalThis.AudioContext || globalThis.webkitAudioContext; if (Audio) { audio ||= new Audio(); audio.resume().catch(() => {}); } } catch { announce('Sound is unavailable. The visual timer is still active.'); }
  }
  function readRoutine() {
    return validateRoutine({ name: $('routine-name').value.trim(), repeats: Number($('routine-rounds').value), steps: [...root.querySelectorAll('.routine-step')].map(row => ({ name: row.querySelector('[data-step-name]').value.trim(), seconds: Number(row.querySelector('[data-step-seconds]').value), cue: row.querySelector('[data-step-cue]').value })) });
  }
  function stepMarkup(step, index) {
    return `<div class="routine-step"><label class="field">Step ${index + 1}<input data-step-name maxlength="80" value="${html(step.name)}" required></label><label class="field">Seconds<input data-step-seconds type="number" min="1" max="86400" step="1" value="${step.seconds}" required></label><label class="field">Breathing cue<select data-step-cue>${[['none', 'None'], ['inhale', 'Inhale'], ['exhale', 'Exhale'], ['hold', 'Hold / pause']].map(([value, label]) => `<option value="${value}" ${step.cue === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><button class="text-button" type="button" data-remove-step aria-label="Remove step ${index + 1}">Remove</button></div>`;
  }
  function setRoutine(routine, saved = null) {
    editing = saved; $('routine-name').value = routine.name; $('routine-rounds').value = routine.repeats;
    if (saved) $('routine-preset').value = 'custom';
    $('routine-steps').innerHTML = routine.steps.map(stepMarkup).join(''); syncStepControls();
    $('routine-save').textContent = editing ? 'Update saved routine' : 'Save routine';
  }
  function syncStepControls() {
    const rows = [...root.querySelectorAll('.routine-step')];
    rows.forEach((row, index) => { row.querySelector('label').firstChild.textContent = `Step ${index + 1}`; const button = row.querySelector('[data-remove-step]'); button.disabled = rows.length === 1; button.setAttribute('aria-label', `Remove step ${index + 1}`); });
    $('routine-add-step').disabled = rows.length >= 20;
  }
  async function refreshRoutines() {
    const selected = $('routine-saved').value;
    routines = await repository.routines();
    $('routine-saved').innerHTML = '<option value="">Choose a saved routine</option>' + routines.map(item => `<option value="${html(item.id)}">${html(item.name)}</option>`).join('');
    $('routine-saved').value = routines.some(item => item.id === selected) ? selected : '';
    savedSelection();
  }
  function savedSelection() { $('routine-load').disabled = $('routine-delete').disabled = busy || !$('routine-saved').value; }
  function lockRoutineEditor(locked) {
    const panel = root.querySelector('[data-timer-panel="routine"]');
    panel.setAttribute('aria-busy', String(locked));
    for (const control of panel.querySelectorAll('input, select, button')) control.disabled = locked;
    if (!locked) syncStepControls();
    savedSelection();
  }
  async function savedAction(action) {
    if (busy) return;
    busy = true; lockRoutineEditor(true); error();
    try { await action(); } catch (failure) { error(failure.message); }
    finally { busy = false; lockRoutineEditor(false); }
  }
  setRoutine(ROUTINE_PRESETS.exercise);
  $('timer-focus-form').insertAdjacentHTML('beforeend', '<p class="timer-help">Settings apply to the next session you start.</p>');
  $('timer-routine-form').insertAdjacentHTML('beforeend', '<p class="timer-help">Settings apply to the next session you start.</p>');
  $('timer-routine-form').addEventListener('input', () => { $('routine-preset').value = 'custom'; });
  $('routine-preset').addEventListener('change', () => { if (busy) return; setRoutine(ROUTINE_PRESETS[$('routine-preset').value]); error(); });
  $('routine-add-step').addEventListener('click', () => {
    const count = root.querySelectorAll('.routine-step').length; if (count >= 20) return;
    $('routine-steps').insertAdjacentHTML('beforeend', stepMarkup({ name: '', seconds: 30 }, count)); syncStepControls();
    root.querySelector('.routine-step:last-child input').focus();
  });
  $('routine-steps').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-step]'); if (!remove || root.querySelectorAll('.routine-step').length < 2) return;
    remove.closest('.routine-step').remove(); syncStepControls(); $('routine-add-step').focus();
  });
  $('routine-saved').addEventListener('change', savedSelection);
  $('routine-load').addEventListener('click', () => { const item = routines.find(item => item.id === $('routine-saved').value); if (item) { setRoutine(item, { id: item.id, revision: item.revision }); announce('Routine loaded. Adjust the steps or start when ready.'); } });
  $('routine-refresh').addEventListener('click', () => savedAction(refreshRoutines));
  $('routine-save').addEventListener('click', () => {
    if (busy || !$('timer-routine-form').reportValidity()) return;
    return savedAction(async () => {
      const saved = await repository.saveRoutine({ ...readRoutine(), id: editing?.id || crypto.randomUUID(), revision: editing?.revision ?? 0 }, editing?.revision ?? null);
      editing = { id: saved.id, revision: saved.revision }; $('routine-save').textContent = 'Update saved routine';
      await refreshRoutines(); $('routine-saved').value = saved.id;
      $('routine-save-status').textContent = 'Routine saved on this device.';
    });
  });
  $('routine-delete').addEventListener('click', () => savedAction(async () => {
    const item = routines.find(item => item.id === $('routine-saved').value);
    if (!item || !confirm(`Delete saved routine “${item.name}”?`)) return;
    await repository.deleteRoutine(item.id, item.revision);
    if (editing?.id === item.id) { editing = null; $('routine-save').textContent = 'Save routine'; }
    await refreshRoutines(); $('routine-save-status').textContent = 'Saved routine deleted. The editor and active timer are kept.';
  }));
  function begin() {
    error();
    try {
      let plan; let auto = false;
      if (mode === 'focus') {
        if (!$('timer-focus-form').reportValidity()) return;
        plan = focusPlan({ focus: Number($('focus-minutes').value), shortBreak: Number($('focus-short').value), longBreak: Number($('focus-long').value), rounds: Number($('focus-rounds').value), longEvery: Number($('focus-long-every').value) }); auto = $('focus-auto').checked;
      } else if (mode === 'routine') {
        if (!$('timer-routine-form').reportValidity()) return;
        plan = routinePlan(readRoutine()); auto = $('routine-auto').checked;
      } else plan = { kind: 'stopwatch' };
      const previous = engine.snapshot();
      if (previous && previous.status !== 'complete' && !confirm(`Replace the current ${previous.title} and clear its progress?`)) return;
      unlockSound(); engine.start(plan, auto); announce(`${modeNames[mode]} started.`); persist(); render();
    } catch (failure) { error(failure.message); }
  }
  $('timer-focus-form').addEventListener('submit', event => { event.preventDefault(); begin(); });
  $('timer-routine-form').addEventListener('submit', event => { event.preventDefault(); begin(); });
  $('timer-start').addEventListener('click', () => { const state = engine.snapshot(); if (state?.kind === mode && ['paused', 'ready'].includes(state.status)) { unlockSound(); engine.resume(); announce('Timer resumed.'); persist(); render(); } else begin(); });
  function toggle() { const state = engine.snapshot(); if (!state || state.status === 'complete') return; unlockSound(); if (state.status === 'running') { engine.pause(); announce('Timer paused.'); } else { engine.resume(); announce('Timer resumed.'); } persist(); render(); }
  $('timer-pause').addEventListener('click', toggle);
  mini.querySelector('#timer-mini-toggle').addEventListener('click', toggle);
  $('timer-skip').addEventListener('click', () => { const skipped = engine.skip(displayedPhaseIndex); const state = engine.snapshot(); announce(state.status === 'complete' ? 'Session finished.' : `${skipped ? 'Skipped to' : 'Now on'} ${state.phase.name}.`); persist(); render(); });
  $('timer-lap').addEventListener('click', () => { engine.lap(); persist(); const state = engine.snapshot(); announce(`Lap ${state.laps.length} recorded: ${formatTime(state.laps.at(-1)?.duration || 0, true)}.`); render(); });
  $('timer-reset').addEventListener('click', () => { if (!confirm('Reset this timer and clear its progress and laps?')) return; engine.reset(); persist(); announce('Timer reset.'); render(); });
  $('timer-sound').addEventListener('change', () => { sound = $('timer-sound').checked; unlockSound(); });
  $('timer-notifications').disabled = !globalThis.Notification;
  $('timer-notifications').addEventListener('click', async () => {
    if (notify) { notify = false; } else {
      try { notify = await Notification.requestPermission() === 'granted'; } catch { notify = false; }
      if (!notify) announce('Notifications are unavailable or blocked. You can use sound cues and the visual timer.');
    }
    $('timer-notifications').textContent = notify ? 'Disable notifications' : 'Enable notifications'; $('timer-notifications').setAttribute('aria-pressed', String(notify));
  });
  $('timer-immersive').addEventListener('click', () => {
    const enabled = document.body.classList.toggle('timer-immersive'); $('timer-immersive').textContent = enabled ? 'Exit distraction-free view' : 'Distraction-free view'; $('timer-immersive').setAttribute('aria-pressed', String(enabled));
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') exitImmersive(); });
  function exitImmersive() { document.body.classList.remove('timer-immersive'); $('timer-immersive').textContent = 'Distraction-free view'; $('timer-immersive').setAttribute('aria-pressed', 'false'); }
  let lapSignature = '';
  function paint(current) {
    mini.hidden = !current;
    if (current) {
      mini.querySelector('#timer-mini-link').href = '#/timers/' + current.kind;
      mini.querySelector('#timer-mini-name').textContent = current.status === 'complete' ? 'Complete' : current.phase?.name || 'Stopwatch';
      mini.querySelector('#timer-mini-time').textContent = formatTime(current.kind === 'stopwatch' ? current.elapsed : Math.ceil(current.remaining / 1000) * 1000);
      const toggle = mini.querySelector('#timer-mini-toggle'); toggle.hidden = current.status === 'complete'; toggle.textContent = current.status === 'running' ? 'Pause' : 'Resume'; toggle.setAttribute('aria-label', current.status === 'running' ? 'Pause timer' : 'Resume timer');
    }
    if (!active) return;
    const matching = current?.kind === mode;
    displayedPhaseIndex = matching ? current.index : null;
    $('timer-session-name').textContent = matching ? current.title : 'Your next small step';
    $('timer-phase').textContent = matching ? current.status === 'complete' ? 'Nicely done.' : current.phase?.name || 'Stopwatch & Laps' : 'Ready when you are';
    $('timer-clock').textContent = matching ? formatTime(mode === 'stopwatch' ? current.elapsed : Math.ceil(current.remaining / 1000) * 1000, mode === 'stopwatch') : mode === 'focus' ? formatTime(Number($('focus-minutes').value || 25) * 60000) : '00:00';
    $('timer-detail').textContent = matching ? mode === 'stopwatch' ? `${current.status === 'running' ? 'Running' : 'Paused'} · ${current.laps.length} laps` : `${current.status === 'ready' ? 'Ready for the next phase' : current.status === 'paused' ? 'Paused' : current.status === 'complete' ? 'Session complete' : 'In progress'} · Round ${current.phase.round} of ${current.phases.at(-1).round}${mode === 'focus' ? ` · ${current.completedFocus} focus rounds completed` : ''}` : current && current.status !== 'complete' ? `${current.title} is active. Starting here will replace it.` : 'Choose your settings, then begin.';
    $('timer-start').hidden = matching && current.status === 'running';
    $('timer-start').textContent = matching && ['paused', 'ready'].includes(current.status) ? current.status === 'ready' ? 'Start next phase' : 'Resume' : matching && current.status === 'complete' ? 'Start again' : `Start ${mode === 'focus' ? 'focus' : mode === 'routine' ? 'routine' : 'stopwatch'}`;
    $('timer-pause').hidden = !matching || current.status !== 'running';
    $('timer-reset').hidden = !matching;
    $('timer-lap').hidden = !matching || mode !== 'stopwatch'; $('timer-lap').disabled = !matching || current.status !== 'running' || current.laps?.length >= 500;
    $('timer-skip').hidden = !matching || mode === 'stopwatch' || current.status === 'complete';
    const progress = $('timer-progress'); progress.hidden = !matching || mode === 'stopwatch';
    if (!progress.hidden) progress.value = 1 - current.remaining / current.phase.duration;
    const cue = matching && current.status !== 'complete' ? current.phase?.cue : 'none';
    $('timer-breath').hidden = !['inhale', 'exhale', 'hold'].includes(cue);
    if (!$('timer-breath').hidden) { const fraction = Math.max(0, Math.min(1, 1 - current.remaining / current.phase.duration)); $('timer-breath-orb').style.transform = `scale(${cue === 'inhale' ? 0.6 + 0.4 * fraction : cue === 'exhale' ? 1 - 0.4 * fraction : 0.8})`; }
    const laps = current?.kind === 'stopwatch' ? current.laps : [];
    const signature = JSON.stringify(laps);
    if (signature !== lapSignature) { $('timer-lap-list').innerHTML = laps.map((lap, index) => `<tr><th scope="row">${index + 1}</th><td>${formatTime(lap.duration, true)}</td><td>${formatTime(lap.total, true)}</td></tr>`).reverse().join(''); lapSignature = signature; }
    $('timer-laps').hidden = !laps.length; $('timer-lap-empty').hidden = Boolean(laps.length);
  }
  root.addEventListener('input', event => { if (event.target.id === 'focus-minutes') render(); });
  document.addEventListener('visibilitychange', render);
  globalThis.addEventListener('pagehide', persist);
  const scheduler = createTimerScheduler({ read: () => engine.snapshot(), paint, view: () => ({ active, mode, hidden: document.hidden }) });
  function render() { scheduler.refresh(); }
  render();
  return {
    async activate(route) {
      active = true; const selected = route.split('/')[2]; mode = Object.hasOwn(modeNames, selected) ? selected : engine.snapshot()?.kind || 'focus';
      root.hidden = false;
      for (const panel of root.querySelectorAll('[data-timer-panel]')) panel.hidden = panel.dataset.timerPanel !== mode;
      for (const link of root.querySelectorAll('[data-timer-mode]')) { if (link.dataset.timerMode === mode) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); }
      document.title = `${modeNames[mode]} · Shiori`; $('timers-title').focus(); render();
      try { await refreshRoutines(); } catch (failure) { error(failure.message + ' Timers are still available.'); }
    },
    deactivate() { active = false; exitImmersive(); render(); },
    canLeave() { return !busy; },
    async afterRestore() { editing = null; $('routine-save').textContent = 'Save routine'; await refreshRoutines(); },
    destroy() { scheduler.stop(); }
  };
}
