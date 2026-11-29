import test from 'node:test';
import assert from 'node:assert/strict';
import { createCardReader } from '../src/ui/card-reader.js';

test('read aloud requests consent before an unknown/remote voice and remembers approval only for the visit', () => {
  let allowed = false; let requests = 0; let spoken = 0;
  const platform = {
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speak() { spoken++; }, cancel() {}, getVoices: () => [{ voiceURI: 'local', localService: true }, { voiceURI: 'remote', localService: false }] }
  };
  const reader = createCardReader({ platform, requestRemotePermission: () => { requests++; return allowed; } });
  reader.toggle('Question', 'en', { voiceURI: 'remote' });
  assert.equal(spoken, 0); assert.equal(requests, 1);
  allowed = true; reader.toggle('Question', 'en', { voiceURI: 'remote' }); reader.stop();
  reader.toggle('Answer', 'en', { voiceURI: 'remote' }); reader.stop();
  assert.equal(requests, 2); assert.equal(spoken, 2);
  reader.toggle('Question', 'en', { voiceURI: 'local' }); reader.stop();
  assert.equal(requests, 2); assert.equal(spoken, 3);
  reader.toggle('Question', 'en'); reader.stop();
  assert.equal(requests, 3, 'Unknown browser default requires separate consent');
});

function setup() {
  const spoken = [];
  const changes = [];
  let cancellations = 0;
  let errors = 0;
  const platform = {
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: {
      speak(utterance) { spoken.push(utterance); },
      cancel() { cancellations++; }
    }
  };
  const reader = createCardReader({ platform, onChange: value => changes.push(value), onError: () => errors++ });
  return { reader, platform, spoken, changes, get cancellations() { return cancellations; }, get errors() { return errors; } };
}

test('speech reads exact text with the page language and resets when finished', () => {
  const { reader, spoken, changes } = setup();
  reader.toggle('A question?\nSecond line.', 'en');
  assert.equal(spoken[0].text, 'A question?\nSecond line.');
  assert.equal(spoken[0].lang, 'en');
  assert.equal(reader.speaking, true);
  spoken[0].onend();
  assert.equal(reader.speaking, false);
  assert.deepEqual(changes, [true, false]);
});

test('stop cancels speech and late events cannot interrupt a new reading', () => {
  const fixture = setup();
  const { reader, spoken } = fixture;
  reader.toggle('Question');
  reader.toggle('Question');
  assert.equal(reader.speaking, false);
  assert.equal(spoken.length, 1);
  assert.equal(fixture.cancellations, 2);
  reader.toggle('Answer');
  spoken[0].onerror();
  spoken[0].onend();
  assert.equal(reader.speaking, true);
  assert.equal(fixture.errors, 0);
  reader.stop();
  assert.equal(reader.speaking, false);
});

test('speech failures restore the control and allow retry', () => {
  const fixture = setup();
  fixture.reader.toggle('Question');
  fixture.spoken[0].onerror();
  assert.equal(fixture.reader.speaking, false);
  assert.equal(fixture.errors, 1);
  fixture.platform.speechSynthesis.speak = () => { throw new Error('Unavailable'); };
  fixture.reader.toggle('Question');
  assert.equal(fixture.reader.speaking, false);
  assert.equal(fixture.errors, 2);
});

test('unsupported browsers and empty content are safe', () => {
  const reader = createCardReader({ platform: {} });
  assert.equal(reader.supported, false);
  reader.toggle('Question');
  reader.stop();
  assert.equal(reader.speaking, false);
  const fixture = setup();
  fixture.reader.toggle(' \n ');
  assert.equal(fixture.spoken.length, 0);
});

test('selected voice and speed are used with a fallback when the voice is unavailable', () => {
  const { reader, platform, spoken } = setup();
  const voice = { voiceURI: 'selected', lang: 'fr-FR' };
  platform.speechSynthesis.getVoices = () => [voice];
  reader.toggle('Bonjour', 'en', { voiceURI: 'selected', readingSpeed: 0.75 });
  assert.equal(spoken[0].voice, voice);
  assert.equal(spoken[0].lang, 'fr-FR');
  assert.equal(spoken[0].rate, 0.75);
  reader.stop();
  reader.toggle('Hello', 'en', { voiceURI: 'missing', readingSpeed: 1.25 });
  assert.equal(spoken[1].voice, undefined);
  assert.equal(spoken[1].lang, 'en');
  assert.equal(spoken[1].rate, 1.25);
});
