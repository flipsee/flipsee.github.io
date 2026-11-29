import { DEFAULT_PREFERENCES, DEFAULT_REVIEW, validatePreferences, validateReview } from '../domain/preferences.js';
import { scheduleReview, formatInterval } from '../domain/review-schedule.js';
import { escapeHtml } from './html.js';
import { ratingLabels } from './study-copy.js';

const $ = id => document.getElementById(id);
const fields = {
  voiceURI: 'pref-voice', readingSpeed: 'pref-speed', autoRead: 'pref-auto-read',
  randomizeOrder: 'pref-order', dailyLimit: 'pref-daily-limit', dailySessionGoal: 'pref-session-goal', keyboardHints: 'pref-hints', appearance: 'pref-appearance'
};
const reviewFields = {
  againMinutes: 'pref-again', okayDays: 'pref-okay', goodDays: 'pref-good',
  okayMultiplier: 'pref-okay-multiplier', goodMultiplier: 'pref-good-multiplier', maxDays: 'pref-max'
};

/** Bind the settings draft once at startup; close only after onSave confirms persistence. */
export function connectSettings({ reader, getPreferences, onSave }) {
  /** Reconcile saved voice IDs with this device; unavailable voices are not silently erased. */
  function updateVoices(selected = $('pref-voice').value) {
    const voices = globalThis.speechSynthesis?.getVoices?.() || [];
    $('pref-voice').innerHTML = '<option value="">Browser default</option>'
      + voices.map(voice => `<option value="${escapeHtml(voice.voiceURI)}">${escapeHtml(voice.name)} (${escapeHtml(voice.lang)})</option>`).join('')
      + (selected && !voices.some(voice => voice.voiceURI === selected) ? `<option value="${escapeHtml(selected)}">Saved voice unavailable — using browser default</option>` : '');
    $('pref-voice').value = selected;
    $('pref-voice').disabled = !reader.supported;
    $('pref-speed').disabled = !reader.supported;
    $('pref-auto-read').disabled = !reader.supported;
    $('preview-voice').disabled = !reader.supported;
    $('voice-help').textContent = !reader.supported ? 'Speech synthesis is not supported in this browser.' : 'Voices depend on your browser and device. Some providers process text online. Shiori asks permission before using a voice not identified as local. Unavailable voices use the browser default with the same permission check.';
  }
  /** Parse numeric draft inputs; blanks become NaN so validation cannot accept them as zero. */
  function readReview() {
    return Object.fromEntries(Object.entries(reviewFields).map(([key, id]) => [key, $(id).value.trim() ? Number($(id).value) : NaN]));
  }
  /** Explain draft schedule settings without modifying existing due dates or preferences. */
  function preview() {
    const labels = ratingLabels($('pref-kids-mode').checked);
    $('pref-again-label').textContent = `${labels.again}: retry after (minutes)`;
    $('pref-okay-label').textContent = `${labels.okay}: first review (days)`;
    $('pref-good-label').textContent = `${labels.good}: first review (days)`;
    $('pref-okay-multiplier-label').textContent = `${labels.okay} multiplier`;
    $('pref-good-multiplier-label').textContent = `${labels.good} multiplier`;
    $('review-settings-help').textContent = `Applies to future ratings in every deck. Existing due dates stay as scheduled. ${labels.again} resets a card to the retry interval.`;
    try {
      const review = validateReview(readReview());
      const example = { review: { intervalMinutes: 3 * 1440, reviews: 1 } };
      const next = scheduleReview(example, 'good', 0, review).review.intervalMinutes;
      $('schedule-preview').textContent = `If you choose ${labels.good} for a card with a 3-day interval, its next review will be in ${formatInterval(next)}. ${labels.again} resets it to ${formatInterval(review.againMinutes)}.`;
    } catch (error) { $('schedule-preview').textContent = error.message; }
  }
  function fillReview(review) {
    for (const [key, id] of Object.entries(reviewFields)) $(id).value = String(review[key]);
    preview();
  }
  /** Populate an isolated form draft; Reset fills defaults but does not save them. */
  function fill(preferences) {
    for (const [key, id] of Object.entries(fields)) $(id).value = String(preferences[key] ?? DEFAULT_PREFERENCES[key]);
    $('pref-kids-mode').checked = preferences.kidsMode === true;
    updateVoices(preferences.voiceURI);
    fillReview(preferences.review);
    $('settings-error').textContent = '';
  }
  function close() { reader.stop(); $('settings').close(); }
  $('open-settings').addEventListener('click', () => {
    reader.stop();
    fill(getPreferences());
    $('settings').showModal();
  });
  for (const id of ['close-settings', 'cancel-settings']) $(id).addEventListener('click', close);
  $('settings').addEventListener('close', () => reader.stop());
  $('settings').addEventListener('cancel', () => reader.stop());
  $('settings-form').addEventListener('input', preview);
  $('reset-review').addEventListener('click', () => fillReview(DEFAULT_REVIEW));
  $('reset-settings').addEventListener('click', () => { reader.stop(); fill(DEFAULT_PREFERENCES); });
  $('preview-voice').addEventListener('click', () => reader.toggle('A little learning, every day.', document.documentElement.lang, {
    readingSpeed: Number($('pref-speed').value), voiceURI: $('pref-voice').value
  }));
  globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => { if ($('settings').open) updateVoices(); });
  $('settings-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const preferences = Object.fromEntries(Object.entries(fields).map(([key, id]) => [key, $(id).value]));
      preferences.readingSpeed = Number(preferences.readingSpeed);
      preferences.dailySessionGoal = Number(preferences.dailySessionGoal);
      preferences.dailyLimit = $('pref-daily-limit').value.trim() ? Number(preferences.dailyLimit) : NaN;
      preferences.randomizeOrder = preferences.randomizeOrder === 'true';
      preferences.keyboardHints = preferences.keyboardHints === 'true';
      preferences.kidsMode = $('pref-kids-mode').checked;
      preferences.review = readReview();
      await onSave(validatePreferences(preferences));
      close();
    } catch (error) { $('settings-error').textContent = error.message; }
  });
}
