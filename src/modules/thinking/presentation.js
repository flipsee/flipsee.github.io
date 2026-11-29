import { frameworkKind, worksheetCopy } from './domain.js';
import { escapeHtml as html } from '../../ui/html.js';

/** Framework grouping comes from each definition, while old snapshots remain decisions. */
export function frameworkGroups(methods) {
  return [{ kind: 'decision', title: 'Decision-making' }, { kind: 'reflection', title: 'Self-reflection' }]
    .map(group => ({ ...group, methods: methods.filter(method => frameworkKind(method) === group.kind) }))
    .filter(group => group.methods.length);
}

export function renderFrameworkGroups(methods) {
  return frameworkGroups(methods).map(group => `<section class="framework-group" aria-labelledby="framework-${group.kind}"><h3 id="framework-${group.kind}">${group.title}</h3><div class="method-grid">${group.methods.map(method => `<article class="method-card" data-framework-kind="${group.kind}"><p class="eyebrow">${method.layout === 'comparison' ? 'SIDE BY SIDE' : `${method.steps.length} ${group.kind === 'reflection' ? 'PERSPECTIVES' : 'GUIDED STEPS'}`}</p><h4>${html(method.name)}</h4><p>${html(method.description)}</p><a class="button primary" href="#/thinking/method/${method.id}">${method.layout === 'comparison' ? 'Compare options' : group.kind === 'reflection' ? 'Explore this framework' : 'Use this method'}</a></article>`).join('')}</div></section>`).join('');
}

export function renderSavedEntries(entries) {
  if (!entries.length) return '<p class="thinking-empty">Your decisions and reflections will appear here after you start a worksheet. Drafts are saved in this browser.</p>';
  return `<ul class="decision-list">${entries.map(item => {
    const copy = worksheetCopy(item.method);
    return `<li><div><a href="#/thinking/decision/${item.id}">${html(item.title.trim() || copy.untitled)}</a><p>${html(item.method.name)} · Version ${item.method.version} · ${html(new Date(item.updatedAt).toLocaleString())}</p></div><span class="decision-badge entry-kind">${copy.noun}</span><span class="decision-badge">${item.status === 'completed' ? 'Completed' : 'Draft'}</span><a class="text-button" href="#/thinking/decision/${item.id}">${item.status === 'completed' ? 'Review' : 'Resume'} →</a><button type="button" class="text-button entry-delete" data-action="delete" data-entry-id="${item.id}" data-entry-revision="${item.revision}" data-entry-kind="${copy.lower}" aria-label="Delete ${copy.lower}: ${html(item.title.trim() || copy.untitled)}">Delete</button></li>`;
  }).join('')}</ul>`;
}
