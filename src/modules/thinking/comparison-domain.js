export const COMPARISON_FIELDS = [
  { id: 'benefits', label: 'Benefits', prompt: 'What could go well?' },
  { id: 'drawbacks', label: 'Drawbacks', prompt: 'What would this cost or make harder?' },
  { id: 'uncertainties', label: 'Uncertainties', prompt: 'What do you still need to find out?' },
  { id: 'people', label: 'People affected', prompt: 'Who benefits, and who carries the impact?' }
];
export const newComparisonOption = () => ({ id: crypto.randomUUID(), name: '', ...Object.fromEntries(COMPARISON_FIELDS.map(field => [field.id, ''])) });
export const newComparison = () => ({ version: 1, options: [newComparisonOption(), newComparisonOption()], preferredId: null });
const only = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(field => fields.includes(field));
export function validateComparison(value) {
  const invalid = () => { throw new Error('This comparison board contains invalid options or a preference that is no longer available.'); };
  if (!only(value, ['version', 'options', 'preferredId']) || value.version !== 1 || !Array.isArray(value.options) || value.options.length < 2 || value.options.length > 6) invalid();
  const ids = new Set();
  for (const option of value.options) {
    if (!only(option, ['id', 'name', ...COMPARISON_FIELDS.map(field => field.id)])
      || typeof option.id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(option.id) || ids.has(option.id)
      || typeof option.name !== 'string' || option.name.length > 120
      || COMPARISON_FIELDS.some(field => typeof option[field.id] !== 'string' || option[field.id].length > 2000)) invalid();
    ids.add(option.id);
  }
  if (value.preferredId !== null && !ids.has(value.preferredId)) invalid();
  return value;
}
export function removeComparisonOption(board, id) {
  validateComparison(board);
  if (board.options.length <= 2) throw new Error('Keep at least two options to compare.');
  if (!board.options.some(option => option.id === id)) throw new Error('This option is no longer available.');
  return { ...board, options: board.options.filter(option => option.id !== id), preferredId: board.preferredId === id ? null : board.preferredId };
}
