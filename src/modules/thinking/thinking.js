import { createDecision, exportDecision, loadMethods, readDecision, worksheetCopy } from './domain.js';
import { renderFrameworkGroups, renderSavedEntries } from './presentation.js';
import { escapeHtml as html } from '../../ui/html.js';
import { downloadDeckFile } from '../../ui/deck-transfer.js';
import { createQuickPicker } from './quick-picker.js';
import { renderThinkingTrail, renderSummaryCanvas, trailSignature } from './worksheet-presentation.js';
import { renderComparisonBoard } from './comparison.js';
import { newComparisonOption, removeComparisonOption, COMPARISON_FIELDS } from './comparison-domain.js';

/** One mounted feature, with explicit flushing before route changes and retryable drafts. */
export function mountThinking({ repository, root, loadCatalog = loadMethods, onStatus = () => {} }) {
  const picker = createQuickPicker();
  let lastTrailSignature = '';
  let methods; let current; let dirty = false; let saving; let timer; let active = false; let starting = false;
  const $ = selector => root.querySelector(selector);
  const route = path => { location.hash = '#' + path; };
  function saveMessage(message, error = false, phase = 'saved') {
    const node = $('#decision-save-status');
    if (node) { node.textContent = message; node.classList.toggle('form-error', error); node.dataset.saveState = error ? 'error' : phase; }
    const retry = $('#decision-retry'); if (retry) retry.hidden = !error;
    const reload = $('#decision-reload'); if (reload) reload.hidden = !error;
  }
  async function flush() {
    clearTimeout(timer);
    if (saving) { await saving; if (!dirty) return true; }
    if (!dirty || !current) return true;
    const snapshot = structuredClone(current);
    dirty = false;
    saving = (async () => {
      try {
        saveMessage('Saving on this device…', false, 'saving');
        const saved = await repository.saveDecision(snapshot, snapshot.revision);
        current.revision = saved.revision; current.updatedAt = saved.updatedAt;
        saveMessage(dirty ? 'Changes waiting to save…' : 'Saved on this device', false, dirty ? 'pending' : 'saved');
        return true;
      } catch (error) {
        dirty = true;
        saveMessage(`${error.message} Your unsaved draft is kept here. Retry or load the saved copy.`, true);
        onStatus('Worksheet save not confirmed. Your draft is still open in Thinking.');
        return false;
      } finally { saving = null; }
    })();
    const success = await saving;
    if (success && dirty) return flush();
    return success;
  }
  function changed() {
    if (current.status === 'completed') {
      current.status = 'draft'; current.completedAt = null;
      const state = $('#decision-state'); if (state) { state.textContent = 'Draft'; state.dataset.status = 'draft'; }
      const complete = $('[data-action="complete"]');
      if (complete) { complete.disabled = false; complete.textContent = 'Mark complete'; }
    }
    dirty = true; saveMessage('Unsaved changes · saving shortly…', false, 'pending');
    if ($('#thinking-trail') && lastTrailSignature !== trailSignature(current)) {
      const trailScroll = $('#thinking-trail ol').scrollLeft;
      lastTrailSignature = trailSignature(current);
      $('#thinking-trail').outerHTML = renderThinkingTrail(current);
      $('#thinking-trail ol').scrollLeft = trailScroll;
    }
    clearTimeout(timer); timer = setTimeout(flush, 500);
  }
  const date = timestamp => new Date(timestamp).toLocaleString();
  function heading(eyebrow, title, description = '') {
    return `<p class="eyebrow">${html(eyebrow)}</p><h1 id="thinking-title" tabindex="-1">${html(title)}</h1>${description ? `<p class="thinking-intro">${html(description)}</p>` : ''}`;
  }
  function toolbar() {
    return `<div class="decision-toolbar"><a href="#/thinking">← Frameworks &amp; your entries</a><div class="decision-exports" aria-label="Export this worksheet"><button class="button secondary" data-action="markdown">Export Markdown</button><button class="button secondary" data-action="json">Export JSON</button></div></div>`;
  }
  function renderWorksheet(focus = false) {
    const trailScroll = $('#thinking-trail ol')?.scrollLeft || 0;
    const method = current.method; const review = current.step === method.steps.length;
    const comparison = method.layout === 'comparison';
    const copy = worksheetCopy(method); const step = method.steps[current.step];
    lastTrailSignature = trailSignature(current);
    root.innerHTML = toolbar() + heading(method.name, comparison ? copy.reviewTitle : review ? copy.reviewTitle : step.title)
      + `<p class="decision-meta">Started ${html(date(current.createdAt))} · Method version ${method.version} · <span id="decision-state" class="worksheet-state" data-status="${current.status}">${current.status === 'completed' ? 'Completed' : 'Draft'}</span></p>
      <div class="decision-save"><span id="decision-save-status" data-save-state="saved" role="status" aria-live="polite">Saved on this device</span><button id="decision-retry" class="text-button" data-action="retry" hidden>Retry save</button><button id="decision-reload" class="text-button" data-action="reload" hidden>Load saved copy</button></div>
      <div class="${comparison ? 'comparison-layout' : 'worksheet-layout'}">${comparison ? '' : renderThinkingTrail(current)}<div class="worksheet-body">
      <label class="field worksheet-title-field" for="decision-title">${html(copy.titlePrompt)}<input id="decision-title" data-field="title" maxlength="160" value="${html(current.title)}" placeholder="${html(copy.placeholder)}"></label>
      ${comparison ? renderComparisonBoard(current) : review ? renderSummaryCanvas(current) : `<section class="worksheet-note-card"><p class="eyebrow">SPACE TO EXPLORE</p><p id="decision-prompt" class="thinking-prompt">${html(step.prompt)}</p><label class="field" for="decision-answer">Your notes<textarea id="decision-answer" data-answer="${html(step.id)}" maxlength="20000" rows="9" aria-describedby="decision-prompt">${html(current.answers[step.id])}</textarea></label><p class="settings-help">${html(copy.pauseHelp)}</p></section>`}
      ${method.sourceNote ? `<p class="framework-source">Source note: ${html(method.sourceNote)}</p>` : ''}
      <div class="worksheet-controls">${comparison ? '' : `<button class="button secondary" data-step="${Math.max(0, current.step - 1)}" ${current.step === 0 ? 'disabled' : ''}>Back</button>`}<button class="button secondary" data-action="pause">Save &amp; pause</button>${review || comparison ? `<button class="button primary" data-action="complete" ${current.status === 'completed' ? 'disabled' : ''}>${current.status === 'completed' ? 'Completed' : 'Mark complete'}</button>` : `<button class="button primary" data-step="${current.step + 1}">${current.step + 1 === method.steps.length ? 'Review answers' : 'Next step'}</button>`}</div></div></div>`;
    if ($('#thinking-trail ol')) $('#thinking-trail ol').scrollLeft = trailScroll;
    if (dirty) saveMessage('Unsaved changes · saving shortly…', false, 'pending');
    if (focus) $('#thinking-title').focus();
  }
  async function renderIndex() {
    const decisions = (await repository.decisions()).sort((a, b) => b.updatedAt - a.updatedAt);
    root.innerHTML = heading('A LITTLE SPACE TO THINK', 'Thinking & Decisions', 'Choose an approach for a decision or some space for self-reflection, or pick up where you left off.')
      + `<section class="thinking-paths" aria-label="Choose how to decide"><article><h2>Think it through</h2><p>Explore a guided framework for decisions and self-reflection.</p><button class="button secondary" type="button" data-action="frameworks">Explore frameworks</button></article><article><h2>Compare your options</h2><p>Lay out the benefits, drawbacks, uncertainties and people affected, side by side.</p><a class="button secondary" href="#/thinking/method/option-comparison">Open comparison board</a></article><article><h2>Make a quick pick</h2><p>A random nudge for quick, low-stakes choices. Every included option has an equal chance.</p><a class="button secondary" href="#/thinking/picker">Open Quick Pick</a></article></section>
      <section aria-labelledby="methods-title"><h2 id="methods-title" tabindex="-1">Choose a framework</h2>${renderFrameworkGroups(methods)}</section>
      <section class="saved-decisions" aria-labelledby="decisions-title"><div class="thinking-section-heading"><h2 id="decisions-title" tabindex="-1">Your decisions &amp; reflections</h2><label class="button secondary decision-import">Import worksheet JSON<input id="decision-import" type="file" accept=".json,application/json"></label></div><p id="thinking-import-status" role="status" aria-live="polite"></p>${renderSavedEntries(decisions)}</section>`;
  }
  root.addEventListener('input', event => {
    if (!active || !current) return;
    if (event.target.dataset.comparisonField && current.comparison) {
      const field = event.target.dataset.comparisonField;
      const option = current.comparison.options.find(option => option.id === event.target.dataset.optionId);
      if (!option || !['name', ...COMPARISON_FIELDS.map(field => field.id)].includes(field)) return;
      option[field] = event.target.value;
    } else if (event.target.dataset.field) current[event.target.dataset.field] = event.target.value;
    else if (event.target.dataset.answer) current.answers[event.target.dataset.answer] = event.target.value;
    else return;
    changed();
  });
  root.addEventListener('click', async event => {
    const button = event.target.closest('button'); if (!button || !active || starting) return;
    if (button.dataset.action === 'frameworks') { $('#methods-title').focus(); $('#methods-title').scrollIntoView({ block: 'start' }); return; }
    if (button.dataset.action === 'delete') {
      const title = button.closest('li').querySelector('a').textContent;
      const kind = button.dataset.entryKind;
      if (!confirm(`Delete this ${kind}: "${title}"? Its notes and answers will be removed from this browser. This cannot be undone.`)) return;
      starting = true; button.disabled = true;
      let deleted = false;
      try {
        await repository.deleteDecision(button.dataset.entryId, Number(button.dataset.entryRevision));
        deleted = true;
        await renderIndex();
        $('#thinking-import-status').textContent = `${kind === 'reflection' ? 'Reflection' : 'Decision'} deleted.`;
        $('#decisions-title').focus();
      } catch (error) {
        const message = $('#thinking-import-status');
        message.textContent = deleted ? 'The entry was deleted, but the list could not refresh. Reload Thinking.'
          : `${error.message} The list has been kept; reload Thinking before trying again if another tab changed this entry.`;
        message.classList.add('form-error');
      } finally { starting = false; button.disabled = false; }
      return;
    }
    if (button.dataset.action === 'start') {
      const method = methods.find(item => item.id === button.dataset.method); if (!method) return;
      starting = true; button.disabled = true;
      try { const saved = await repository.saveDecision(createDecision(method)); route('/thinking/decision/' + saved.id); }
      catch (error) { $('#method-error').textContent = error.message; }
      finally { starting = false; button.disabled = false; }
      return;
    }
    if (!current) return;
    if (button.dataset.action?.startsWith('comparison-') && current.comparison) {
      starting = true;
      try {
        const action = button.dataset.action;
        const option = current.comparison.options.find(option => option.id === button.dataset.optionId);
        if (action === 'comparison-remove' && option && [option.name, ...COMPARISON_FIELDS.map(field => option[field.id])].some(value => value.trim())
          && !confirm(`Remove "${option.name.trim() || 'this option'}" and all of its comparison notes?`)) return;
        if (!await flush()) return;
        if (action === 'comparison-add') {
          if (current.comparison.options.length >= 6) throw new Error('Compare up to six options.');
          current.comparison.options.push(newComparisonOption());
        } else if (action === 'comparison-remove') current.comparison = removeComparisonOption(current.comparison, button.dataset.optionId);
        else if (action === 'comparison-prefer' && option) current.comparison.preferredId = current.comparison.preferredId === option.id ? null : option.id;
        else return;
        changed(); renderWorksheet();
        const columns = $('.comparison-columns');
        if (action === 'comparison-add') { columns.scrollLeft = columns.scrollWidth; columns.querySelector('article:last-child input').focus({ preventScroll: true }); }
        else if (action === 'comparison-prefer') $(`[data-comparison-option="${option.id}"] [data-action="comparison-prefer"]`).focus({ preventScroll: true });
        else $('[data-action="comparison-add"]').focus({ preventScroll: true });
        await flush();
      } catch (error) { saveMessage(error.message, true); }
      finally { starting = false; }
      return;
    }
    if (button.dataset.action === 'retry') { await flush(); return; }
    if (button.dataset.action === 'reload') {
      if (!confirm('Discard the unsaved changes in this tab and load the saved worksheet?')) return;
      clearTimeout(timer); if (saving) await saving;
      try {
        const latest = (await repository.decisions()).find(item => item.id === current.id);
        if (!latest) throw new Error('The saved worksheet is no longer available. Export your draft before leaving.');
        current = latest; dirty = false; renderWorksheet();
      } catch (error) { saveMessage(error.message, true); }
      return;
    }
    button.disabled = true;
    try {
      if (['markdown', 'json'].includes(button.dataset.action)) {
        const saved = await flush();
        downloadDeckFile(exportDecision({ ...current, updatedAt: Math.max(Date.now(), current.createdAt) }, button.dataset.action), current.title.trim() || `shiori-${worksheetCopy(current.method).lower}`);
        if (!saved) saveMessage('Your current draft was exported. The local save is still unconfirmed; retry before leaving.', true);
        return;
      }
      if (!await flush()) return;
      if (button.dataset.step !== undefined) {
        const previousStep = current.step;
        current.step = Number(button.dataset.step); dirty = true;
        if (await flush()) renderWorksheet(true);
        else { current.step = previousStep; dirty = true; }
      } else if (button.dataset.action === 'pause') route('/thinking');
      else if (button.dataset.action === 'complete') {
        current.status = 'completed'; current.completedAt = Date.now(); dirty = true;
        if (await flush()) { renderWorksheet(true); onStatus(`${worksheetCopy(current.method).noun} completed and saved on this device.`); }
        else { current.status = 'draft'; current.completedAt = null; dirty = true; }
      }
    } catch (error) { saveMessage(error.message, true); }
    finally { button.disabled = false; }
  });
  root.addEventListener('change', async event => {
    if (event.target.id !== 'decision-import' || !active || starting) return;
    const file = event.target.files?.[0]; if (!file) return;
    starting = true;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a worksheet JSON file up to 2 MB.');
      const imported = readDecision(await file.text());
      const saved = await repository.saveDecision(imported); route('/thinking/decision/' + saved.id);
    } catch (error) { $('#thinking-import-status').textContent = error.message; }
    finally { starting = false; event.target.value = ''; }
  });
  globalThis.addEventListener('beforeunload', event => { if (dirty || saving || starting) { event.preventDefault(); event.returnValue = ''; } });
  return {
    async activate(path) {
      active = true; current = null; dirty = false; root.hidden = false;
      if (path === '/thinking/picker') { picker.activate(root); return; }
      // Saved worksheets do not depend on the current catalog being reachable or unchanged.
      if (path.startsWith('/thinking/decision/')) {
        current = (await repository.decisions()).find(item => item.id === path.split('/').at(-1));
        if (!current) throw new Error('This saved worksheet was not found in this browser.');
        renderWorksheet(true); return;
      }
      methods = await loadCatalog();
      if (path === '/thinking') await renderIndex();
      else {
        const method = methods.find(item => item.id === path.split('/').at(-1));
        if (!method) throw new Error('This framework is not available.');
        const preview = method.layout === 'comparison'
          ? `<div class="comparison-preview">${COMPARISON_FIELDS.map(field => `<article><h2>${field.label}</h2><p>${field.prompt}</p></article>`).join('')}</div><p class="thinking-intro">Start with two options and add up to six. Mark a preference if you want, then record your decision and next action. Every field is optional.</p>`
          : `<ol class="method-preview">${method.steps.map(step => `<li><strong>${html(step.title)}</strong><p>${html(step.prompt)}</p></li>`).join('')}</ol>`;
        root.innerHTML = `<a href="#/thinking">← All frameworks</a>` + heading('CHOOSE YOUR APPROACH', method.name, method.description)
          + preview + `${method.sourceNote ? `<p class="framework-source">Source note: ${html(method.sourceNote)}</p>` : ''}<p class="settings-help">Your worksheet is private to this browser. Every field is optional, and you can pause at any time.</p><button class="button primary" data-action="start" data-method="${method.id}">${html(worksheetCopy(method).start)}</button><p id="method-error" class="form-error" role="alert"></p>`;
      }
      $('#thinking-title').focus();
    },
    beforeLeave: () => starting ? false : flush(),
    deactivate() { active = false; clearTimeout(timer); picker.deactivate(); root.hidden = true; },
    flush,
    resetTransient: () => picker.reset()
  };
}
