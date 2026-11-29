import { worksheetCopy } from './domain.js';
import { escapeHtml as html } from '../../ui/html.js';

export const notedSteps = entry => entry.method.steps.filter(step => entry.answers[step.id]?.trim()).length;
export const trailSignature = entry => `${entry.step}:${entry.method.steps.map(step => Boolean(entry.answers[step.id]?.trim())).join(',')}`;

export function renderThinkingTrail(entry) {
  const copy = worksheetCopy(entry.method);
  const count = entry.method.steps.length;
  return `<nav id="thinking-trail" class="decision-steps thinking-trail" aria-label="${copy.noun} steps">
    <div class="trail-heading"><span class="eyebrow">A LITTLE AT A TIME</span><h2>Your thinking trail</h2><p id="trail-progress" role="status" aria-live="polite">${notedSteps(entry)} of ${count} steps have notes.</p></div>
    <ol>${entry.method.steps.map((step, index) => {
      const written = Boolean(entry.answers[step.id]?.trim());
      return `<li data-note-state="${written ? 'written' : 'empty'}"><button type="button" data-step="${index}" ${entry.step === index ? 'aria-current="step"' : ''}><span class="trail-marker" aria-hidden="true">${index + 1}</span><span class="trail-copy"><span class="trail-title">${html(step.title)}</span><span class="trail-state">${written ? 'Notes added' : 'Space to explore'}</span></span></button></li>`;
    }).join('')}<li class="trail-review"><button type="button" data-step="${count}" ${entry.step === count ? 'aria-current="step"' : ''}><span class="trail-marker" aria-hidden="true">✦</span><span class="trail-copy"><span class="trail-title">${html(copy.reviewAction)}</span><span class="trail-state">See the whole picture</span></span></button></li></ol>
    <p class="trail-help">Follow your own path. Every step is optional, and you can revisit any time.</p></nav>`;
}

export function renderSummaryCanvas(entry) {
  const copy = worksheetCopy(entry.method);
  return `<section class="decision-review summary-canvas" aria-labelledby="canvas-title">
    <div class="canvas-heading"><p class="eyebrow">BRING IT ALL TOGETHER</p><h2 id="canvas-title">Your ${copy.lower}, at a glance.</h2><p>Read what you have written, notice what stands out, and return to anything you want to explore.</p></div>
    <div class="canvas-grid">${entry.method.steps.map((step, index) => {
      const value = entry.answers[step.id]; const written = Boolean(value.trim());
      return `<article class="canvas-card canvas-tone-${index % 4}" data-canvas-step="${index}"><div class="canvas-card-meta"><span>Step ${index + 1}</span><span>${written ? 'Notes added' : 'Space to explore'}</span></div><h3>${html(step.title)}</h3><div class="canvas-note ${written ? '' : 'canvas-empty'}" ${written ? `tabindex="0" role="region" aria-label="Notes for ${html(step.title)}"` : ''}>${html(written ? value : 'No notes here yet. You can leave this space open.')}</div><button class="text-button" type="button" data-step="${index}" aria-label="Revisit step ${index + 1}: ${html(step.title)}">Revisit this step</button></article>`;
    }).join('')}</div></section>
    <section class="worksheet-outcomes" aria-labelledby="outcomes-title"><h2 id="outcomes-title">${copy.lower === 'reflection' ? 'What are you taking with you?' : 'Where do you go from here?'}</h2><div class="outcome-grid">
    <div class="outcome-card"><span class="eyebrow">${copy.lower === 'reflection' ? 'A NEW PERSPECTIVE' : 'YOUR WAY FORWARD'}</span><label class="field" for="decision-choice">${html(copy.summaryLabel)} (optional)<textarea id="decision-choice" data-field="decision" maxlength="20000" rows="4">${html(entry.decision)}</textarea></label></div>
    <div class="outcome-card outcome-next"><span class="eyebrow">A SMALL NEXT STEP</span><label class="field" for="decision-next">${html(copy.nextLabel)} (optional)<textarea id="decision-next" data-field="nextAction" maxlength="20000" rows="4" ${copy.nextPrompt ? 'aria-describedby="experiment-prompt"' : ''}>${html(entry.nextAction)}</textarea></label>${copy.nextPrompt ? `<p id="experiment-prompt" class="thinking-prompt">${html(copy.nextPrompt)}</p>` : ''}</div></div><p class="settings-help">Keep this as a draft, or mark it complete whenever you are ready. Editing a completed worksheet reopens it as a draft. Every field is optional.</p></section>`;
}
