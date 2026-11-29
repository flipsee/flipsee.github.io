import { transformText } from './codecs.js';
import { extraToolsMarkup, connectExtraTools } from './extra-tools.js';
import { UTILITY_TOOLS, findTools } from './catalog.js';
import { escapeHtml as html } from '../../ui/html.js';

function tool(id, title, description, formats) {
  return `<section class="utility-tool" aria-labelledby="${id}-title" data-tool="${id}">
    <h2 id="${id}-title">${title}</h2><p class="utility-help" id="${id}-help">${description}</p>
    ${formats ? `<label class="field" for="${id}-format">Format<select id="${id}-format"><option value="url">URL component</option><option value="html">HTML entities</option></select></label>` : ''}
    <label class="field" for="${id}-input">Input<textarea id="${id}-input" rows="6" spellcheck="false" autocapitalize="off" aria-describedby="${id}-help" placeholder="Paste or type your text"></textarea></label>
    <div class="utility-actions"><button class="button primary" type="button" data-action="encode">Encode</button><button class="button secondary" type="button" data-action="decode">Decode</button><button class="button secondary" type="button" data-action="clear">Clear</button></div>
    <label class="field" for="${id}-output">Output<textarea id="${id}-output" rows="6" readonly spellcheck="false" placeholder="Your result appears here"></textarea></label>
    <div class="utility-actions"><button class="button secondary" type="button" data-action="copy" disabled>Copy output</button><button class="button secondary" type="button" data-action="use" disabled>Use output as input</button></div>
    <p class="utility-status" role="status" aria-live="polite"></p><p class="form-error" role="alert"></p>
  </section>`;
}

export function mountUtilities({ root }) {
  const groups = [...new Set(UTILITY_TOOLS.map(tool => tool.group))];
  root.innerHTML = `<p class="eyebrow">SMALL TOOLS, LESS FRICTION</p><h1 id="utilities-title" tabindex="-1">Work &amp; Dev Utilities</h1>
    <p class="utilities-intro">Find a tool, focus on one task, and get back to your work. Your text stays in this browser and is not saved.</p>
    <div class="utilities-layout"><aside class="utility-directory" aria-label="Tool index">
      <label class="field" for="utility-search">Find a tool<input id="utility-search" type="search" placeholder="Search tools, e.g. JSON" autocomplete="off"></label>
      <p id="utility-search-status" role="status" aria-live="polite"></p>
      <nav aria-label="Utility quick links">${groups.map(group => `<section data-tool-group="${html(group)}"><h2>${html(group)}</h2><div class="utility-index-links">${UTILITY_TOOLS.filter(tool => tool.group === group).map(tool => `<a href="#/utilities/${tool.id}" data-tool-link="${tool.id}"><strong>${html(tool.title)}</strong><span>${html(tool.description)}</span></a>`).join('')}</div></section>`).join('')}</nav>
    </aside><div id="utility-workspace" hidden>
      <div class="utility-toolbar"><a href="#/utilities">All tools</a><label class="field utility-switcher" for="utility-switcher">Switch tool<select id="utility-switcher">${groups.map(group => `<optgroup label="${html(group)}">${UTILITY_TOOLS.filter(tool => tool.group === group).map(tool => `<option value="${tool.id}">${html(tool.title)}</option>`).join('')}</optgroup>`).join('')}</select></label></div>
      ${tool('web-codec', 'HTML / URL encode &amp; decode', 'Choose URL component for a query value or path segment (spaces become %20; + stays literal when decoding), or HTML entities for markup characters.', true)}${tool('base64', 'Base64 encode &amp; decode', 'Convert UTF-8 text, including emoji and international characters, to and from standard Base64.', false)}${extraToolsMarkup()}</div></div>`;
  const search = root.querySelector('#utility-search');
  function filterTools() {
    const matches = new Set(findTools(search.value).map(tool => tool.id));
    for (const link of root.querySelectorAll('[data-tool-link]')) link.hidden = !matches.has(link.dataset.toolLink);
    for (const group of root.querySelectorAll('[data-tool-group]')) group.hidden = ![...group.querySelectorAll('[data-tool-link]')].some(link => !link.hidden);
    root.querySelector('#utility-search-status').textContent = matches.size ? `${matches.size} tools available` : 'No tools found. Try JSON, HTML, Base64 or date.';
  }
  search.addEventListener('input', filterTools);
  root.querySelector('#utility-switcher').addEventListener('change', event => { location.hash = '#/utilities/' + event.target.value; });
  filterTools();
  connectExtraTools(root);
  for (const panel of root.querySelectorAll('[data-tool="web-codec"], [data-tool="base64"]')) {
    const id = panel.dataset.tool;
    const input = panel.querySelector(`#${id}-input`);
    const output = panel.querySelector(`#${id}-output`);
    const format = panel.querySelector('select');
    const status = panel.querySelector('[role="status"]');
    const error = panel.querySelector('[role="alert"]');
    const copy = panel.querySelector('[data-action="copy"]');
    const use = panel.querySelector('[data-action="use"]');
    const reset = () => { output.value = ''; status.textContent = ''; error.textContent = ''; copy.disabled = use.disabled = true; };
    input.addEventListener('input', reset);
    format?.addEventListener('change', reset);
    panel.addEventListener('click', async event => {
      const action = event.target.closest('button')?.dataset.action;
      if (!action) return;
      error.textContent = ''; status.textContent = '';
      if (action === 'clear') { input.value = ''; reset(); input.focus(); return; }
      if (action === 'use') { input.value = output.value; reset(); input.focus(); return; }
      if (action === 'copy') {
        try { await navigator.clipboard.writeText(output.value); status.textContent = 'Output copied.'; }
        catch { output.focus(); output.select(); error.textContent = 'Clipboard is unavailable. Copy the selected output manually.'; }
        return;
      }
      reset();
      try {
        output.value = transformText(input.value, format?.value || 'base64', action);
        copy.disabled = use.disabled = output.value.length === 0;
        status.textContent = action === 'encode' ? 'Text encoded.' : 'Text decoded.';
      } catch (failure) { error.textContent = failure.message; }
    });
  }
  return { activate(route = '/utilities') {
    const selected = UTILITY_TOOLS.find(tool => route === '/utilities/' + tool.id);
    root.hidden = false;
    root.dataset.activeTool = selected?.id || '';
    root.querySelector('#utility-workspace').hidden = !selected;
    for (const panel of root.querySelectorAll('[data-tool]')) panel.hidden = panel.dataset.tool !== selected?.id;
    for (const link of root.querySelectorAll('[data-tool-link]')) {
      if (link.dataset.toolLink === selected?.id) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    search.value = ''; filterTools();
    if (selected) {
      root.querySelector('#utility-switcher').value = selected.id;
      const heading = root.querySelector(`[data-tool="${selected.id}"] h2`); heading.tabIndex = -1; heading.focus();
      document.title = `${selected.title} · Shiori`;
    } else root.querySelector('h1').focus();
  } };
}
