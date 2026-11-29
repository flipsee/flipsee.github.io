export const UTILITY_TOOLS = [
  { id: 'web-codec', title: 'HTML / URL encode & decode', group: 'Encoding', description: 'Escape HTML entities or encode URL components.', keywords: 'percent escape unescape query' },
  { id: 'base64', title: 'Base64 encode & decode', group: 'Encoding', description: 'Convert international text and emoji to and from Base64.', keywords: 'utf8 payload' },
  { id: 'json', title: 'JSON beautifier & validator', group: 'Formatting', description: 'Beautify, minify, and validate JSON without rounding numbers.', keywords: 'format pretty print indent' },
  { id: 'markup', title: 'XML / HTML beautifier', group: 'Formatting', description: 'Indent XML or HTML while keeping mixed text and code intact.', keywords: 'format pretty print markup indent' },
  { id: 'timestamp', title: 'Unix timestamp converter', group: 'Dates & time', description: 'Convert seconds, milliseconds, UTC and local dates.', keywords: 'epoch now timezone' }
];

export function findTools(query) {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return UTILITY_TOOLS.filter(tool => {
    const words = `${tool.title} ${tool.group} ${tool.description} ${tool.keywords}`.toLowerCase().split(/[^a-z0-9]+/);
    return terms.every(term => words.some(word => word.startsWith(term)));
  });
}
