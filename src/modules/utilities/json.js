const MAX_INPUT = 1024 * 1024;
const MAX_OUTPUT = 8 * 1024 * 1024;

// Some browsers omit offsets from JSON.parse errors. Locate the syntax failure
// without relying on browser-specific error wording or evaluating payloads.
function locateSyntaxError(source) {
  let index = 0; let depth = 0;
  const fail = () => { throw index; };
  const whitespace = () => { while (/[\t\n\r ]/.test(source[index] || '\0')) index++; };
  const string = () => {
    if (source[index] !== '"') fail();
    index++;
    while (index < source.length) {
      const character = source[index++];
      if (character === '"') return;
      if (character.charCodeAt(0) < 32) { index--; fail(); }
      if (character === '\\') {
        if (source[index] === 'u') {
          index++;
          for (let count = 0; count < 4; count++, index++) if (!/[\da-fA-F]/.test(source[index] || '\0')) fail();
        } else if (/^["\\/bfnrt]$/.test(source[index] || '')) index++;
        else fail();
      }
    }
    fail();
  };
  function value() {
    whitespace(); if (++depth > 200) fail();
    const start = source[index];
    if (start === '"') string();
    else if (start === '{' || start === '[') {
      index++; whitespace();
      const end = start === '{' ? '}' : ']';
      if (source[index] !== end) {
        while (true) {
          if (start === '{') { whitespace(); string(); whitespace(); if (source[index] !== ':') fail(); index++; }
          value(); whitespace();
          if (source[index] !== ',') break;
          index++;
        }
      }
      if (source[index] !== end) fail();
      index++;
    } else if (['t', 'f', 'n'].includes(start)) {
      const literal = { t: 'true', f: 'false', n: 'null' }[start];
      for (const character of literal) { if (source[index] !== character) fail(); index++; }
    } else {
      const number = source.slice(index).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
      if (!number) fail();
      index += number[0].length;
    }
    depth--;
  }
  try { value(); whitespace(); if (index < source.length) fail(); }
  catch (position) { return position; }
  return source.length;
}

/** Validate with the platform parser, then format tokens without converting their values. */
export function processJson(source, action = 'format', indent = 2) {
  if (!['format', 'minify', 'validate'].includes(action) || ![2, 4].includes(indent)) throw new Error('Choose a supported JSON action and indentation.');
  if (source.length > MAX_INPUT) throw new Error('Use JSON up to 1 million characters.');
  try { JSON.parse(source); }
  catch (error) {
    const position = Number(error.message.match(/position (\d+)/)?.[1] ?? locateSyntaxError(source));
    const before = source.slice(0, position).split('\n');
    const location = error.message.match(/line (\d+) column (\d+)/);
    throw new Error(`Invalid JSON at line ${location?.[1] || before.length}, column ${location?.[2] || before.at(-1).length + 1}: ${error.message}`);
  }
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/g);
  let depth = 0; let length = 0; let largeNumbers = false;
  const output = [];
  const append = value => {
    length += value.length;
    if (length > MAX_OUTPUT) throw new Error('Formatted output is too large. Minify this JSON or reduce its size.');
    output.push(value);
  };
  const newline = () => { if (action === 'format') append('\n' + ' '.repeat(depth * indent)); };
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (/^-?\d/.test(token)) {
      const number = Number(token);
      if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) largeNumbers = true;
    }
    if (token === '{' || token === '[') {
      append(token); depth++;
      if (depth > 200) throw new Error('Use JSON nested no more than 200 levels deep.');
      if (tokens[index + 1] !== (token === '{' ? '}' : ']')) newline();
    } else if (token === '}' || token === ']') {
      depth--;
      if (!['{', '['].includes(tokens[index - 1])) newline();
      append(token);
    } else if (token === ',') { append(token); newline(); }
    else if (token === ':') append(action === 'format' ? ': ' : ':');
    else append(token);
  }
  return { text: action === 'validate' ? '' : output.join(''), warning: largeNumbers ? 'Large numbers are preserved exactly. Other JSON applications may round them.' : '' };
}
