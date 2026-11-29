const HTML_VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const HTML_BLOCK = new Set('html head body address article aside blockquote caption center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary table tbody td tfoot th thead tr ul script style title meta link'.split(' '));

/** Format original tokens rather than serializing a DOM, preserving entities and attributes. */
export function beautifyMarkup(source, format = 'xml', indent = 2) {
  if (!['xml', 'html'].includes(format) || ![2, 4].includes(indent)) throw new Error('Choose XML or HTML and 2 or 4 spaces.');
  if (!source.trim()) throw new Error('Paste XML or HTML to beautify.');
  if (source.length > 1024 * 1024) throw new Error('Use markup up to 1 million characters.');
  if (format === 'xml') {
    const parsed = new DOMParser().parseFromString(source, 'application/xml');
    const error = parsed.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror')[0]
      || parsed.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'parsererror')[0];
    if (error) throw new Error(`Invalid XML: ${error.textContent.trim().slice(0, 450)}`);
  }
  const root = { children: [] }; const stack = [root];
  let index = 0;
  const add = node => stack.at(-1).children.push(node);
  while (index < source.length) {
    const start = index;
    if (source[index] !== '<') {
      const end = source.indexOf('<', index);
      index = end < 0 ? source.length : end;
      add({ text: source.slice(start, index), kind: 'text' }); continue;
    }
    const terminator = source.startsWith('<!--', index) ? '-->' : source.startsWith('<![CDATA[', index) ? ']]>' : source.startsWith('<?', index) ? '?>' : null;
    if (terminator) {
      const end = source.indexOf(terminator, index + 2);
      if (end < 0) throw new Error('Unclosed comment, CDATA section or processing instruction.');
      index = end + terminator.length;
      add({ text: source.slice(start, index), kind: terminator === ']]>' ? 'text' : 'atom' }); continue;
    }
    // Scan quoted attributes and DTD subsets without splitting on their > characters.
    let quote = ''; let brackets = 0; const declaration = source.startsWith('<!', start); index++;
    for (; index < source.length; index++) {
      const character = source[index];
      if (quote) { if (character === quote) quote = ''; }
      else if (character === '"' || character === "'") quote = character;
      else if (declaration && character === '[') brackets++;
      else if (declaration && character === ']') brackets--;
      else if (character === '>' && brackets === 0) break;
    }
    if (index === source.length) throw new Error('Unclosed markup tag or declaration. Check angle brackets and quoted attributes.');
    const text = source.slice(start, ++index);
    const tag = text.match(/^<(\/?)\s*([^\s/<>=!?]+)(?=[\s/>])/u);
    if (!tag) { add({ text, kind: 'atom' }); continue; }
    const name = format === 'html' ? tag[2].toLowerCase() : tag[2];
    if (tag[1]) {
      const match = stack.findLastIndex(node => node.name === name);
      if (match <= 0) { add({ text, kind: 'atom' }); continue; }
      while (stack.length - 1 > match) stack.pop().end = start;
      const node = stack.pop(); node.close = text; node.end = index; continue;
    }
    if (format === 'html' && ['script', 'style', 'pre', 'textarea', 'title'].includes(name)) {
      const closing = new RegExp(`</${name}\\s*>`, 'ig'); closing.lastIndex = index;
      const match = closing.exec(source);
      index = match ? closing.lastIndex : source.length;
      add({ text: source.slice(start, index), kind: 'atom', name }); continue;
    }
    // Keep omitted sibling end tags at the same level without inserting new tags.
    if (format === 'html' && ['li', 'dt', 'dd', 'p', 'tr', 'td', 'th', 'option'].includes(name) && stack.at(-1).name === name) stack.pop().end = start;
    const node = { open: text, close: '', name, children: [], start, end: index, preserve: /\bxml:space\s*=\s*(['"])preserve\1/.test(text) };
    add(node);
    if (!/\/\s*>$/.test(text) && !(format === 'html' && HTML_VOID.has(name))) {
      stack.push(node);
      if (stack.length > 201) throw new Error('Use markup nested no more than 200 levels deep.');
    }
  }
  while (stack.length > 1) stack.pop().end = source.length;
  let outputLength = 0;
  function render(node, depth) {
    if (node.text !== undefined) return node.text;
    const children = node.children.filter(child => child.kind !== 'text' || child.text.trim());
    const mixed = children.some(child => child.kind === 'text' || (format === 'html' && child.name && !HTML_BLOCK.has(child.name)));
    if (node.preserve || mixed) return source.slice(node.start, node.end);
    if (!children.length) return node.open + node.children.map(child => child.text || '').join('') + node.close;
    const padding = ' '.repeat((depth + 1) * indent);
    const content = children.map(child => render(child, depth + 1)).join('\n' + padding);
    outputLength += padding.length * children.length;
    if (outputLength > 8 * 1024 * 1024) throw new Error('Formatted output is too large. Reduce the input size or indentation.');
    return node.open + '\n' + padding + content + (node.close ? '\n' + ' '.repeat(depth * indent) + node.close : '');
  }
  const result = root.children.filter(node => node.kind !== 'text' || node.text.trim()).map(node => render(node, 0)).join('\n');
  if (result.length > 8 * 1024 * 1024) throw new Error('Formatted output is too large. Reduce the input size or indentation.');
  return result;
}
