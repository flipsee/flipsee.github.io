import { parsePickOptions, pickOption } from './quick-pick.js';
import { escapeHtml as html } from '../../ui/html.js';
import { createDrawSequence } from './draw-sequence.js';

const empty = () => ({ question: '', source: '', excluded: new Set(), result: '', reflection: '', draws: 0 });

/** Transient picker state belongs to this controller, never to the workspace repository. */
export function createQuickPicker() {
  let state = empty();
  let animationPreference = null;
  let leave = () => {};
  return {
    reset() { leave(); state = empty(); },
    deactivate() { leave(); },
    activate(root) {
      leave();
      root.innerHTML = `<a class="quick-back" href="#/thinking">Thinking &amp; Decisions</a><p class="eyebrow">LESS OVERTHINKING. MORE DOING.</p>
        <h1 id="thinking-title" tabindex="-1">Quick Decision Picker</h1>
        <p class="thinking-intro quick-intro">A little stuck? Put your possibilities on the table. Let a little chance give you a nudge.</p>
        <form id="quick-picker" class="quick-picker">
        <div class="quick-picker-inputs"><div class="quick-panel-heading"><h2>The possibilities</h2><button class="text-button" type="button" data-pick="clear">Clear</button></div>
        <label class="field" for="pick-question">What are you choosing? <span class="quick-optional">Optional</span><input id="pick-question" maxlength="160" value="${html(state.question)}" placeholder="What should I do next?"></label>
        <label class="field" for="pick-options">Add your options<textarea id="pick-options" rows="5" maxlength="10000" spellcheck="false" placeholder="Read a chapter&#10;Go for a walk&#10;Make something" aria-describedby="pick-options-help">${html(state.source)}</textarea></label>
        <p id="pick-options-help" class="quick-help">One per line. Add at least two, then make a pick.</p>
        <div class="quick-presets" aria-label="Try a starting point"><span>Or try a little inspiration</span><div><button type="button" data-pick="preset">Coin flip</button><button type="button" data-pick="break">Take a break</button><button type="button" data-pick="start">Where to start?</button></div></div>
        <fieldset id="pick-includes"><legend>In the mix <span class="quick-optional">Tap to include or exclude</span></legend><div id="pick-option-list"></div></fieldset>
        <p id="pick-count" class="quick-help" role="status" aria-live="polite"></p><p id="pick-error" class="form-error" role="alert"></p>
        <details class="quick-rules"><summary>A few small details</summary><p class="quick-help">Add 2–50 distinct options, up to 120 characters each. Blank lines and duplicate options are ignored, including differences in letter case. Every included option has an equal chance. Each pick is independent, so a result can repeat.</p></details></div>
        <div class="quick-stage" id="pick-stage"><div class="quick-stage-heading"><span>A LITTLE SERENDIPITY</span><span id="pick-odds" class="quick-odds">Your choice awaits</span></div>
        <div class="quick-draw-area"><div class="quick-card-stack" aria-hidden="true"><span></span><span></span><span></span></div><div class="quick-sparkles" aria-hidden="true">${'<span>✦</span>'.repeat(8)}</div>
        <div id="pick-idle" class="quick-idle"><span class="quick-star" aria-hidden="true">✦</span><h2>Room for a possibility.</h2><p id="pick-stage-hint">Add a couple of options.<br>We’ll take it from there.</p></div>
        <section id="pick-result" class="quick-result" aria-labelledby="pick-result-title" hidden><span class="quick-star quick-winner-star" aria-hidden="true">✦</span><h2 id="pick-result-title">Your little nudge</h2><p id="pick-result-question"></p><p id="pick-result-label" class="quick-result-label"></p><span id="pick-round" class="quick-round"></span><p class="quick-result-note">Try it on. The final choice is always yours.</p></section></div>
        <p id="pick-announcement" class="quick-sr-only" role="status" aria-live="polite" aria-atomic="true"></p>
        <div class="quick-motion"><label for="pick-animate"><input id="pick-animate" type="checkbox" role="switch" aria-describedby="pick-motion-status"><span>Animate draws</span></label><p id="pick-motion-status" role="status" aria-live="polite"></p></div>
        <button id="pick-submit" class="button primary quick-draw-button" type="submit" aria-controls="pick-result">Shuffle &amp; pick</button>
        <div class="quick-secondary-actions"><button id="pick-skip" class="text-button quick-edit" type="button" data-pick="skip" hidden>Skip animation</button>
        <button id="pick-edit" class="text-button quick-edit" type="button" data-pick="edit" hidden>Edit options</button></div>
        <div id="pick-reaction" class="quick-reaction quick-reaction-placeholder" inert aria-hidden="true"><label class="field" for="pick-reflection">How does that feel? <span class="quick-optional">Optional</span><textarea id="pick-reflection" rows="2" maxlength="500" placeholder="Relieved? Excited? Wishing for another?">${html(state.reflection)}</textarea></label><p class="quick-help">Your first reaction might tell you something.</p></div>
        <p class="quick-privacy">Just for this moment. Nothing here is saved.</p></div></form>
        <p class="quick-footer">For quick, low-stakes choices. Something bigger on your mind? <a href="#/thinking">Think it through with a framework.</a></p>`;
      const $ = id => root.querySelector('#' + id);
      const form = $('quick-picker');
      let options = []; let problem = ''; let draws = state.draws;
      const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
      const supported = typeof $('pick-idle').animate === 'function';
      const animateEnabled = () => supported && (animationPreference ?? !motion?.matches);
      function updateMotion() {
        $('pick-animate').checked = animateEnabled();
        $('pick-animate').disabled = !supported;
        $('pick-motion-status').textContent = !supported ? 'Animation is unavailable in this browser.'
          : animateEnabled() ? 'On — shuffle, flip and sparkles.'
          : animationPreference === null && motion?.matches ? 'Off — your device requests reduced motion. Turn on Animate draws to play the animation.'
          : 'Off — results appear instantly. Turn on Animate draws to see the shuffle.';
      }
      const sequence = createDrawSequence({
        animate(phase) {
          const play = (element, frames, duration) => element.animate(frames, { duration, easing: 'ease-in-out' });
          if (phase === 'shuffle') {
            const cards = [...root.querySelectorAll('.quick-card-stack span')];
            return cards.map((card, index) => play(card, [
              { transform: `translateX(0) rotate(${index % 2 ? 3 : -4}deg)` },
              { transform: `translateX(${index % 2 ? -65 : 65}px) rotate(${index % 2 ? -12 : 12}deg)`, offset: .25 },
              { transform: `translateX(${index % 2 ? 50 : -50}px) rotate(${index % 2 ? 10 : -10}deg)`, offset: .55 },
              { transform: `translateX(${index % 2 ? -30 : 30}px) rotate(${index % 2 ? -6 : 6}deg)`, offset: .8 },
              { transform: 'translateX(0) rotate(0)' }
            ], 700)).concat(play($('pick-idle'), [{ transform: 'rotate(0)' }, { transform: 'rotate(2deg)', offset: .3 }, { transform: 'rotate(-2deg)', offset: .65 }, { transform: 'rotate(0)' }], 700));
          }
          if (phase === 'turn') return [play($('pick-idle'), [{ transform: 'translateY(0) rotateY(0)' }, { transform: 'translateY(-8px) rotateY(90deg)' }], 150)];
          return [play($('pick-result'), [{ opacity: .2, transform: 'translateY(-8px) rotateY(-90deg)' }, { opacity: 1, transform: 'translateY(0) rotateY(0)' }], 260),
            ...[...root.querySelectorAll('.quick-sparkles span')].map((spark, index) => {
              const angle = index * Math.PI / 4;
              return play(spark, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 1, offset: .2 }, { opacity: 0, transform: `translate(calc(-50% + ${Math.cos(angle) * 120}px),calc(-50% + ${Math.sin(angle) * 130}px)) scale(.7) rotate(65deg)` }], 480);
            })];
        },
        reveal(value) { state.result = value; state.reflection = ''; draws++; showResult(); },
        onBusy(busy) {
          const skipFocused = document.activeElement === $('pick-skip');
          $('pick-stage').setAttribute('aria-busy', String(busy));
          $('pick-stage').dataset.drawing = String(busy);
          $('pick-skip').hidden = !busy;
          if (busy) {
            $('pick-idle').hidden = false; $('pick-result').hidden = true;
            showReaction(false); $('pick-edit').hidden = true;
            $('pick-idle').querySelector('h2').textContent = 'A little shuffle…';
            $('pick-stage-hint').textContent = 'Mixing the possibilities. Your card is coming.';
            $('pick-announcement').textContent = 'Shuffling your options.';
            $('pick-submit').disabled = true; $('pick-submit').textContent = 'Drawing your card…';
          } else {
            $('pick-idle').querySelector('h2').textContent = 'Room for a possibility.';
            showResult(); counts();
            if (skipFocused) $('pick-submit').focus({ preventScroll: true });
          }
        },
        onError() { invalidate(); $('pick-error').textContent = 'The animation could not finish. Try again or enable reduced motion.'; }
      });
      const reduceChanged = () => { updateMotion(); if (!animateEnabled()) sequence.skip(); if (!sequence.busy) showResult(); };
      motion?.addEventListener('change', reduceChanged);
      leave = () => { sequence.cancel(); motion?.removeEventListener('change', reduceChanged); };
      function showReaction(visible) {
        $('pick-reaction').classList.toggle('quick-reaction-placeholder', !visible);
        $('pick-reaction').inert = !visible;
        $('pick-reaction').setAttribute('aria-hidden', String(!visible));
      }
      function showResult() {
        state.draws = draws;
        $('pick-result').hidden = !state.result;
        $('pick-idle').hidden = Boolean(state.result);
        $('pick-edit').hidden = sequence.busy || !state.result;
        showReaction(Boolean(state.result));
        $('pick-stage').dataset.hasResult = String(Boolean(state.result));
        $('pick-result-question').textContent = state.question;
        $('pick-result-label').textContent = state.result;
        $('pick-round').textContent = draws ? `Pick ${draws}` : '';
        $('pick-announcement').textContent = state.result ? `Pick ${draws}: ${state.result}` : '';
        $('pick-reflection').value = state.reflection;
        $('pick-submit').textContent = sequence.busy ? 'Drawing your card…' : animateEnabled() ? (state.result ? 'Shuffle & pick again' : 'Shuffle & pick') : (state.result ? 'Pick again instantly' : 'Pick instantly');
      }
      function invalidate() { sequence.cancel(); state.result = ''; state.reflection = ''; draws = 0; showResult(); }
      function counts() {
        const enabled = options.filter(option => !state.excluded.has(option.key)).length;
        $('pick-count').textContent = problem || `${enabled} of ${options.length} options included.${enabled < 2 ? ' Include at least two distinct options to make a pick.' : ''}`;
        $('pick-error').textContent = problem;
        $('pick-submit').disabled = sequence.busy || Boolean(problem) || enabled < 2;
        $('pick-odds').textContent = enabled >= 2 && !problem ? `1 in ${enabled} chance each` : 'Your choice awaits';
        $('pick-stage-hint').textContent = enabled >= 2 && !problem ? `${enabled} possibilities. One little nudge. Ready when you are.` : 'Add a couple of options. We’ll take it from there.';
      }
      function refreshOptions() {
        problem = '';
        try { options = parsePickOptions(state.source); }
        catch (error) { options = []; problem = error.message; }
        // Retain exclusions for unchanged labels, while new options start included.
        if (!problem) state.excluded = new Set([...state.excluded].filter(key => options.some(option => option.key === key)));
        $('pick-option-list').innerHTML = options.map((option, index) => `<label class="quick-option" for="pick-include-${index}"><input id="pick-include-${index}" type="checkbox" data-option="${index}" ${state.excluded.has(option.key) ? '' : 'checked'}><span>${html(option.label)}</span></label>`).join('');
        $('pick-includes').hidden = !options.length; counts();
      }
      form.addEventListener('input', event => {
        if (event.target.id === 'pick-question') { state.question = event.target.value; invalidate(); }
        else if (event.target.id === 'pick-options') { state.source = event.target.value; invalidate(); refreshOptions(); }
        else if (event.target.id === 'pick-reflection') state.reflection = event.target.value;
      });
      form.addEventListener('change', event => {
        if (event.target.id === 'pick-animate') {
          animationPreference = event.target.checked;
          updateMotion();
          if (!animateEnabled()) sequence.skip();
          if (!sequence.busy) showResult();
          return;
        }
        if (event.target.dataset.option === undefined) return;
        const option = options[Number(event.target.dataset.option)]; if (!option) return;
        if (event.target.checked) state.excluded.delete(option.key); else state.excluded.add(option.key);
        invalidate(); counts();
      });
      form.addEventListener('click', event => {
        const action = event.target.closest('[data-pick]')?.dataset.pick;
        if (action === 'skip') { sequence.skip(); $('pick-submit').focus({ preventScroll: true }); return; }
        if (action === 'edit') { invalidate(); $('pick-options').focus(); }
        const presets = { preset: 'Heads\nTails', break: 'Go for a walk\nRead a chapter\nMake a cup of tea\nStretch for five minutes', start: 'Do the smallest task\nTackle the biggest task\nClear my inbox\nMake something creative' };
        if (presets[action]) { state.source = presets[action]; state.excluded.clear(); $('pick-options').value = state.source; invalidate(); refreshOptions(); $('pick-options').focus(); }
        if (action === 'clear') { state = empty(); $('pick-question').value = ''; $('pick-options').value = ''; invalidate(); refreshOptions(); $('pick-question').focus(); }
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
        if ($('pick-submit').disabled) return;
        try {
          const selected = pickOption(options, state.excluded).label;
          $('pick-error').textContent = '';
          void sequence.start(selected, !animateEnabled());
        } catch (error) { invalidate(); $('pick-error').textContent = error.message; }
      });
      refreshOptions(); updateMotion(); showResult(); $('thinking-title').focus();
    }
  };
}
