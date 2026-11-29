import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { sampleDecks, createSampleDecks } from '../src/data/sample-decks.js';
import { isLibrary } from '../src/domain/library.js';

test('samples cover all card types with decodable PNG images on both sides', () => {
  assert.ok(isLibrary(sampleDecks));
  const cards = sampleDecks.flatMap(deck => deck.cards);
  assert.deepEqual(new Set(cards.map(card => card.type || 'basic')), new Set(['basic', 'cloze', 'image', 'typed', 'choice']));
  const images = cards.filter(card => card.type === 'image');
  assert.deepEqual(new Set(images.map(card => card.imageSide)), new Set(['question', 'answer']));
  for (const card of images) {
    const png = Buffer.from(card.imageData.split(',')[1], 'base64');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const chunks = [];
    for (let offset = 8; offset < png.length;) {
      const length = png.readUInt32BE(offset);
      if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
      offset += length + 12;
    }
    assert.equal(inflateSync(Buffer.concat(chunks)).length, (120 * 3 + 1) * 80);
  }
});

test('sample copies have fresh IDs, preserve edits, and skip samples already loaded', () => {
  const first = createSampleDecks();
  const second = createSampleDecks();
  assert.ok(isLibrary(first));
  assert.notEqual(first[0].id, second[0].id);
  assert.notEqual(first[0].cards[0].id, second[0].cards[0].id);
  first[0].name = 'My edited name';
  first[0].cards[0].question = 'My question';
  assert.notEqual(first[0].cards[0].question, sampleDecks[0].cards[0].question);
  assert.deepEqual(createSampleDecks(first), []);
  const restored = createSampleDecks(first.slice(1));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].sampleDeckId, sampleDecks[0].id);
  assert.notEqual(restored[0].id, first[0].id);
});
