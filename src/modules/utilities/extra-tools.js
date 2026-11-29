import { processJson } from './json.js';
import { timestampToDate, dateToTimestamp, dateInputValue, timestampDetails, unixSeconds } from './timestamp.js';
import { downloadDeckFile } from '../../ui/deck-transfer.js';
import { beautifyMarkup } from './markup.js';

function outputFields(id, reuse = false) {
  return `<label class="field" for="${id}-output">Output<textarea id="${id}-output" rows="8" readonly spellcheck="false" placeholder="Your result appears here"></textarea></label>
    <div class="utility-actions"><button class="button secondary" type="button" data-action="copy" disabled>Copy output</button><button class="button secondary" type="button" data-action="download" disabled>Download ${id === 'json' ? 'JSON' : id === 'markup' ? 'markup' : 'text'}</button>${reuse ? '<button class="button secondary" type="button" data-action="use" disabled>Use output as input</button>' : ''}</div>
    <p class="utility-status" role="status" aria-live="polite"></p><p class="form-error" role="alert"></p>`;
}

export function extraToolsMarkup() {
  return `<section class="utility-tool" data-tool="json" aria-labelledby="json-title">
    <h2 id="json-title">JSON beautifier &amp; validator</h2><p class="utility-help" id="json-help">Beautify, minify, or validate JSON. Number values and duplicate keys are preserved exactly. Up to 1 million characters and 200 nesting levels.</p>
    <label class="field" for="json-indent">Indentation<select id="json-indent"><option value="2">2 spaces</option><option value="4">4 spaces</option></select></label>
    <label class="field" for="json-input">Input<textarea id="json-input" rows="8" spellcheck="false" autocapitalize="off" aria-describedby="json-help" placeholder="Paste your JSON"></textarea></label>
    <div class="utility-actions"><button class="button primary" type="button" data-action="format">Beautify / format</button><button class="button secondary" type="button" data-action="minify">Minify</button><button class="button secondary" type="button" data-action="validate">Validate</button><button class="button secondary" type="button" data-action="clear">Clear</button></div>${outputFields('json', true)}</section>
    <section class="utility-tool" data-tool="markup" aria-labelledby="markup-title">
    <h2 id="markup-title">XML / HTML beautifier</h2><p class="utility-help" id="markup-help">Indent XML or HTML without rendering it. Mixed text, inline HTML, preformatted content, scripts, styles, attributes and entities stay intact. XML must be well formed; HTML formatting does not repair invalid markup.</p>
    <label class="field" for="markup-format">Markup format<select id="markup-format"><option value="xml">XML</option><option value="html">HTML</option></select></label>
    <label class="field" for="markup-indent">Indentation<select id="markup-indent"><option value="2">2 spaces</option><option value="4">4 spaces</option></select></label>
    <label class="field" for="markup-input">Input<textarea id="markup-input" rows="12" spellcheck="false" autocapitalize="off" aria-describedby="markup-help" placeholder="Paste your XML or HTML"></textarea></label>
    <div class="utility-actions"><button class="button primary" type="button" data-action="beautify">Beautify</button><button class="button secondary" type="button" data-action="clear">Clear</button></div>${outputFields('markup', true)}</section>
    <section class="utility-tool" data-tool="timestamp" aria-labelledby="timestamp-title">
    <h2 id="timestamp-title">Unix timestamp converter</h2><p class="utility-help" id="timestamp-help">Convert seconds or milliseconds since 1970-01-01 UTC. Results show UTC and your browser's local timezone. During a repeated local hour, the earlier occurrence is used.</p>
    <label class="field" for="timestamp-unit">Timestamp unit<select id="timestamp-unit"><option value="seconds">Seconds</option><option value="milliseconds">Milliseconds</option></select></label>
    <label class="field" for="timestamp-input">Unix timestamp<input id="timestamp-input" type="text" inputmode="decimal" spellcheck="false" aria-describedby="timestamp-help" placeholder="e.g. 1700000000"></label>
    <div class="utility-actions"><button class="button primary" type="button" data-action="to-date">Timestamp to date</button><button class="button secondary" type="button" data-action="now">Now</button></div>
    <label class="field" for="timestamp-zone">Date input timezone<select id="timestamp-zone"><option value="utc">UTC</option><option value="local">Browser local time</option></select></label>
    <label class="field" for="timestamp-date">Date and time<input id="timestamp-date" type="datetime-local" step="0.001"></label>
    <div class="utility-actions"><button class="button primary" type="button" data-action="to-timestamp">Date to timestamp</button><button class="button secondary" type="button" data-action="clear">Clear</button></div>${outputFields('timestamp')}</section>`;
}

export function connectExtraTools(root) {
  for (const id of ['json', 'markup', 'timestamp']) {
    const panel = root.querySelector(`[data-tool="${id}"]`);
    const find = suffix => panel.querySelector(`#${id}-${suffix}`);
    const input = find('input'); const output = find('output');
    const status = panel.querySelector('[role="status"]');
    const error = panel.querySelector('[role="alert"]');
    const resultButtons = panel.querySelectorAll('[data-action="copy"], [data-action="download"], [data-action="use"]');
    const reset = () => { output.value = ''; status.textContent = ''; error.textContent = ''; for (const button of resultButtons) button.disabled = true; };
    panel.addEventListener('input', event => { if (event.target !== output) reset(); });
    panel.addEventListener('change', event => { if (event.target !== output) reset(); });
    panel.addEventListener('click', async event => {
      const action = event.target.closest('button')?.dataset.action;
      if (!action) return;
      if (action === 'clear') { input.value = ''; if (id === 'timestamp') find('date').value = ''; reset(); input.focus(); return; }
      if (action === 'use') { input.value = output.value; reset(); input.focus(); return; }
      if (action === 'copy') {
        error.textContent = '';
        try { await navigator.clipboard.writeText(output.value); status.textContent = 'Output copied.'; }
        catch { output.focus(); output.select(); error.textContent = 'Clipboard is unavailable. Copy the selected output manually.'; }
        return;
      }
      if (action === 'download') {
        const extension = id === 'markup' ? find('format').value : id === 'json' ? 'json' : 'txt';
        try { downloadDeckFile({ text: output.value, mime: 'text/plain', extension }, id === 'timestamp' ? 'timestamp' : 'formatted'); status.textContent = 'Download started.'; }
        catch (failure) { error.textContent = failure.message; }
        return;
      }
      reset();
      try {
        if (id === 'json') {
          const result = processJson(input.value, action, Number(find('indent').value));
          output.value = result.text;
          status.textContent = `Valid JSON.${result.warning ? ' ' + result.warning : ''}`;
        } else if (id === 'markup') {
          output.value = beautifyMarkup(input.value, find('format').value, Number(find('indent').value));
          status.textContent = `${find('format').value.toUpperCase()} beautified. Text and code are preserved; the output is not rendered.`;
        } else {
          const unit = find('unit').value; const zone = find('zone').value;
          const date = action === 'now' ? new Date() : action === 'to-date' ? timestampToDate(input.value, unit) : dateToTimestamp(find('date').value, zone);
          if (action !== 'to-date') input.value = unit === 'seconds' ? unixSeconds(date) : String(date.getTime());
          const year = date[zone === 'utc' ? 'getUTCFullYear' : 'getFullYear']();
          find('date').value = year >= 1 && year <= 9999 ? dateInputValue(date, zone) : '';
          output.value = timestampDetails(date);
          status.textContent = 'Timestamp converted. UTC and browser local time are shown below.';
        }
        for (const button of resultButtons) button.disabled = !output.value;
      } catch (failure) { error.textContent = failure.message; }
    });
  }
}
