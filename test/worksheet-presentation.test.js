import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecision } from '../src/modules/thinking/domain.js';
import { notedSteps, trailSignature, renderThinkingTrail, renderSummaryCanvas } from '../src/modules/thinking/worksheet-presentation.js';

const method = { id: 'saved-method', name: 'Saved approach', description: 'Original prompts', version: 3, steps: [
  { id: 'facts', title: 'Gather the facts', prompt: 'What do you know?' },
  { id: 'people', title: 'People affected', prompt: 'Who is involved?' }
] };

test('trail separates current position from notes and treats whitespace-only answers as empty', () => {
  const entry = createDecision(method); const initial = trailSignature(entry);
  entry.title = 'A question'; entry.decision = 'An outcome'; entry.answers.people = '  \n';
  assert.equal(notedSteps(entry), 0); assert.equal(trailSignature(entry), initial);
  entry.answers.facts = 'A note'; entry.step = 1;
  const trail = renderThinkingTrail(entry);
  assert.equal(notedSteps(entry), 1); assert.notEqual(trailSignature(entry), initial);
  assert.match(trail, /1 of 2 steps have notes/);
  assert.match(trail, /data-step="1" aria-current="step"/);
  assert.equal((trail.match(/aria-current="step"/g) || []).length, 1);
  assert.equal((trail.match(/data-note-state="written"/g) || []).length, 1);
  assert.match(trail, /Every step is optional/);
});

test('canvas preserves original snapshots, full notes, safe text and revisitable empty steps', () => {
  const entry = createDecision(method); entry.step = method.steps.length;
  entry.answers.facts = '<img src=x onerror=alert(1)>\n' + 'Full notes. '.repeat(1500);
  const snapshot = structuredClone(entry); const canvas = renderSummaryCanvas(entry);
  assert.deepEqual(entry, snapshot);
  assert.equal((canvas.match(/data-canvas-step=/g) || []).length, 2);
  assert.match(canvas, /Gather the facts/); assert.match(canvas, /People affected/);
  assert.match(canvas, /&lt;img/); assert.doesNotMatch(canvas, /<img/);
  assert.ok(canvas.includes('Full notes. '.repeat(1500)));
  assert.match(canvas, /No notes here yet/);
  assert.match(canvas, /aria-label="Revisit step 2: People affected"/);
  assert.match(canvas, /id="decision-choice"/); assert.match(canvas, /Your next action/);
  assert.match(renderThinkingTrail(entry), /data-step="2" aria-current="step"/);
});

test('reflection canvas uses insight/experiment labels and supports saved custom framework steps', () => {
  const entry = createDecision({ ...method, kind: 'reflection', steps: [method.steps[1]] });
  const canvas = renderSummaryCanvas(entry);
  assert.match(canvas, /Your reflection, at a glance/);
  assert.match(canvas, /Your insight/); assert.match(canvas, /One small experiment/);
  assert.doesNotMatch(canvas, /Your decision|Your next action/);
  assert.equal((canvas.match(/data-canvas-step=/g) || []).length, 1);
});
