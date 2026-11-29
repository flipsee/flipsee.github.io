import { newComparison, validateComparison, COMPARISON_FIELDS } from './comparison-domain.js';
const key = value => typeof value === 'string' && /^[a-z0-9-]{1,100}$/.test(value);
const text = (value, max) => typeof value === 'string' && value.length <= max;
const timestamp = value => Number.isFinite(value) && value >= 0 && value <= 8.64e15;

/** Missing kind preserves older decision snapshots and version-1 exports. */
export const frameworkKind = method => method.kind ?? 'decision';
export function worksheetCopy(method) {
  if (method.layout === 'comparison') return { noun: 'Comparison', lower: 'comparison', untitled: 'Untitled comparison', start: 'Create comparison board', titlePrompt: 'What decision are you comparing?', placeholder: 'For example: Which role should I take?', reviewTitle: 'See your options clearly.', reviewAction: 'Compare options', summaryLabel: 'Your decision', nextLabel: 'Your next action', nextPrompt: '', pauseHelp: 'Take your time. Every field is optional.' };
  return frameworkKind(method) === 'reflection'
    ? { noun: 'Reflection', lower: 'reflection', untitled: 'Untitled reflection', start: 'Start a reflection',
      titlePrompt: 'What would you like to reflect on?', placeholder: 'For example: Growing into a new role',
      reviewTitle: 'Make room for a new perspective.', reviewAction: 'Review & reflect',
      summaryLabel: 'Your insight', nextLabel: 'One small experiment',
      nextPrompt: 'What could you try that stretches your current habits while respecting your values?',
      pauseHelp: 'There is no right answer. You can pause and return whenever you like.' }
    : { noun: 'Decision', lower: 'decision', untitled: 'Untitled decision', start: 'Start a decision',
      titlePrompt: 'What decision are you considering?', placeholder: 'For example: Should I change roles?',
      reviewTitle: 'Look at the whole picture.', reviewAction: 'Review & decide', summaryLabel: 'Your decision',
      nextLabel: 'Your next action', nextPrompt: '', pauseHelp: 'No need to decide yet. You can pause and return whenever you like.' };
}

export function validateMethod(method) {
  if (!method || !key(method.id) || !Number.isSafeInteger(method.version) || method.version < 1
    || !text(method.name, 160) || !method.name.trim() || !text(method.description, 2000)
    || !['decision', 'reflection'].includes(frameworkKind(method))
    || (method.layout !== undefined && (method.layout !== 'comparison' || frameworkKind(method) !== 'decision' || method.steps?.length !== 1))
    || (method.sourceNote !== undefined && !text(method.sourceNote, 2000))
    || !Array.isArray(method.steps) || !method.steps.length || method.steps.length > 30
    || new Set(method.steps.map(step => step?.id)).size !== method.steps.length
    || !method.steps.every(step => step && key(step.id) && text(step.title, 300) && step.title.trim() && text(step.prompt, 2000))) {
    throw new Error('This framework is invalid. Check its configuration and reload.');
  }
  return method;
}

export function validateDecision(decision) {
  if (!decision || !key(decision.id) || !Number.isSafeInteger(decision.revision) || decision.revision < 0) throw new Error('Invalid saved decision.');
  validateMethod(decision.method);
  if (!text(decision.title, 160) || !text(decision.decision, 20000) || !text(decision.nextAction, 20000)
    || !['draft', 'completed'].includes(decision.status) || !timestamp(decision.createdAt) || !timestamp(decision.updatedAt)
    || decision.updatedAt < decision.createdAt || !Number.isInteger(decision.step) || decision.step < 0 || decision.step > decision.method.steps.length
    || (decision.status === 'completed' ? !timestamp(decision.completedAt) || decision.completedAt < decision.createdAt : decision.completedAt !== null)
    || !decision.answers || typeof decision.answers !== 'object' || Array.isArray(decision.answers)
    || Object.keys(decision.answers).length !== decision.method.steps.length
    || !decision.method.steps.every(step => Object.hasOwn(decision.answers, step.id) && text(decision.answers[step.id], 20000))) {
    throw new Error('This decision contains invalid answers or progress.');
  }
  if (decision.method.layout === 'comparison') validateComparison(decision.comparison);
  else if (decision.comparison !== undefined) throw new Error('Comparison data requires a comparison framework.');
  return decision;
}

/** Keep the full method snapshot so later catalog changes never rewrite older worksheets. */
export function createDecision(method, now = Date.now()) {
  validateMethod(method);
  return { id: crypto.randomUUID(), revision: 0, method: structuredClone(method), title: '',
    answers: Object.fromEntries(method.steps.map(step => [step.id, ''])), step: 0,
    decision: '', nextAction: '', status: 'draft', createdAt: now, updatedAt: now, completedAt: null,
    ...(method.layout === 'comparison' ? { comparison: newComparison() } : {}) };
}

export async function loadMethods(fetcher = globalThis.fetch.bind(globalThis)) {
  const response = await fetcher(new URL('../../../data/frameworks.json', import.meta.url));
  if (!response.ok) throw new Error('Decision methods could not load. Check your connection and retry.');
  const catalog = await response.json();
  if (catalog.version !== 1 || !Array.isArray(catalog.methods) || !catalog.methods.length
    || new Set(catalog.methods.map(method => method?.id)).size !== catalog.methods.length) throw new Error('Invalid decision method catalog.');
  return catalog.methods.map(validateMethod);
}

export function exportDecision(decision, format) {
  validateDecision(decision);
  if (format === 'json') return { text: JSON.stringify({ format: 'shiori-decision', version: 1, decision }, null, 2), mime: 'application/json', extension: 'json' };
  // Quote multiline answers to distinguish the learner's notes from worksheet headings.
  const quote = value => (value.trim() || '(Not answered)').split(/\r?\n/).map(line => '> ' + line).join('\n');
  const copy = worksheetCopy(decision.method);
  const lines = [`# ${copy.noun} worksheet`, '', quote(decision.title || copy.untitled), '',
    `Method: ${decision.method.name} (version ${decision.method.version})`, `Status: ${decision.status}`,
    `Created: ${new Date(decision.createdAt).toISOString()}`, ''];
  if (decision.method.sourceNote) lines.push(`Source note: ${decision.method.sourceNote}`, '');
  decision.method.steps.forEach((step, index) => lines.push(`## ${index + 1}. ${step.title}`, '', quote(decision.answers[step.id]), ''));
  if (decision.comparison) {
    lines.push('## Option comparison', '');
    decision.comparison.options.forEach((option, index) => {
      lines.push(`### Option ${index + 1}`, '', quote(option.name || `Option ${index + 1}`), '', `Preferred: ${decision.comparison.preferredId === option.id ? 'Yes' : 'No'}`, '');
      for (const field of COMPARISON_FIELDS) lines.push(`#### ${field.label}`, '', quote(option[field.id]), '');
    });
  }
  lines.push(`## ${copy.noun === 'Reflection' ? 'Your insight' : 'Decision'}`, '', quote(decision.decision), '', `## ${copy.noun === 'Reflection' ? 'One small experiment' : 'Next action'}`, '', quote(decision.nextAction), '');
  return { text: lines.join('\n'), mime: 'text/markdown;charset=utf-8', extension: 'md' };
}

export function readDecision(text) {
  if (new TextEncoder().encode(text).length > 2 * 1024 * 1024) throw new Error('Choose a worksheet JSON file up to 2 MB.');
  let value;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('The worksheet file is not valid JSON.'); }
  if (value?.format !== 'shiori-decision' || value.version !== 1) throw new Error('Choose a supported Shiori worksheet JSON export.');
  const source = validateDecision(value.decision);
  return { ...structuredClone(source), id: crypto.randomUUID(), revision: 0 };
}
