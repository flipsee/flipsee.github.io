export function encodeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

export function decodeHtml(value) {
  // A detached textarea decodes entities without interpreting the result as markup.
  const textarea = document.createElement('textarea');
  textarea.innerHTML = value.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return textarea.value;
}

export function encodeBase64(value) {
  const bytes = new TextEncoder().encode(value);
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(''));
}

export function decodeBase64(value) {
  const normalized = value.replace(/[\t\n\f\r ]/g, '');
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==)?|[A-Za-z0-9+/]{3}=?|)$/.test(normalized)) {
    throw new Error('Enter valid Base64 text using A–Z, a–z, 0–9, + and /, with optional ending padding.');
  }
  const bytes = Uint8Array.from(atob(normalized), character => character.charCodeAt(0));
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error('This Base64 contains binary data rather than valid UTF-8 text.'); }
}

export function transformText(value, format, direction) {
  if (format === 'html') return direction === 'encode' ? encodeHtml(value) : decodeHtml(value);
  if (format === 'base64') return direction === 'encode' ? encodeBase64(value) : decodeBase64(value);
  if (format === 'url') {
    try { return direction === 'encode' ? encodeURIComponent(value) : decodeURIComponent(value); }
    catch { throw new Error(direction === 'decode' ? 'Enter valid URL-encoded text. Check percent escapes and UTF-8 characters.' : 'This text contains an invalid Unicode character.'); }
  }
  throw new Error('Choose a supported format.');
}
