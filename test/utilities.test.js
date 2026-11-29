import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeHtml, encodeBase64, decodeBase64, transformText } from '../src/modules/utilities/codecs.js';

test('Base64 preserves UTF-8 text, whitespace and large inputs', () => {
  for (const value of ['', 'hello', '\uFEFFkeep the leading character', '栞 café 🌱\nline two\t', '🌍'.repeat(25000)]) {
    const encoded = encodeBase64(value);
    assert.equal(encoded, Buffer.from(value).toString('base64'));
    assert.equal(decodeBase64(encoded), value);
  }
  assert.equal(decodeBase64(' aG Vs\nbG8=\r\n'), 'hello');
  assert.equal(decodeBase64('aGk'), 'hi');
});

test('Base64 rejects invalid syntax and binary UTF-8 rather than losing data', () => {
  for (const value of ['a', 'a===', 'aG=k', 'hello!', 'aGk===', '____']) assert.throws(() => decodeBase64(value), /valid Base64/);
  assert.throws(() => decodeBase64('/w=='), /binary data/);
});

test('URL components round-trip reserved characters, Unicode and literal plus signs', () => {
  const value = 'a+b & path/栞?x=🌱';
  const encoded = transformText(value, 'url', 'encode');
  assert.equal(encoded, 'a%2Bb%20%26%20path%2F%E6%A0%9E%3Fx%3D%F0%9F%8C%B1');
  assert.equal(transformText(encoded, 'url', 'decode'), value);
  assert.equal(transformText('a+b', 'url', 'decode'), 'a+b');
  for (const value of ['%', '%GG', '%FF']) assert.throws(() => transformText(value, 'url', 'decode'), /valid URL-encoded/);
});

test('HTML encoding escapes markup, quotes and ampersands', () => {
  assert.equal(encodeHtml(`<a title="x" data-y='z'>&栞</a>`), '&lt;a title=&quot;x&quot; data-y=&#39;z&#39;&gt;&amp;栞&lt;/a&gt;');
});
