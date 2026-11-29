import { eligibleStudyCards, studyOptions } from '../domain/study-session.js';
import { getDailyProgress } from '../domain/preferences.js';
import { deckTags } from '../domain/tags.js';
import { escapeHtml } from './html.js';
import { studyModeLabels } from './study-copy.js';

/** Preview queues without mutation; onStart owns persistence and failed drafts remain open. */
export function connectCustomStudy({ getState, stopSpeech, onStart }) {
  const $ = id => document.getElementById(id);
  function options() {
    const mode = $('custom-mode').value;
    return { mode, tags: mode === 'tags' ? new FormData($('custom-study-form')).getAll('studyTags') : [],
      ...(mode === 'short' ? { cardLimit: Number($('custom-short-size').value) } : {}) };
  }
  function preview() {
    const state = getState(); if (!state) return;
    const deck = state.decks.find(item => item.id === state.activeDeckId);
    $('custom-tags-field').hidden = $('custom-mode').value !== 'tags';
    $('custom-short-field').hidden = $('custom-mode').value !== 'short';
    $('custom-error').textContent = '';
    try {
      const selected = options();
      let count = eligibleStudyCards(deck.cards, selected).length;
      if (selected.mode === 'due') count = Math.min(count, getDailyProgress(state.decks, state.preferences.dailyLimit).remaining);
      if (selected.mode === 'short') count = Math.min(count, selected.cardLimit);
      $('custom-preview').textContent = `${count} matching card${count === 1 ? '' : 's'}${selected.mode === 'short' ? ` in this short session (up to ${selected.cardLimit})` : ' in this deck'}.${count ? '' : ' Choose another mode, add tags, or review cards first.'}`;
      $('custom-start').disabled = !count;
    } catch (error) { $('custom-preview').textContent = error.message; $('custom-start').disabled = true; }
  }
  $('open-custom-study').addEventListener('click', () => {
    const state = getState(); if (!state) return;
    stopSpeech();
    const deck = state.decks.find(item => item.id === state.activeDeckId);
    const selected = studyOptions(state.session);
    const kids = state.preferences.kidsMode === true;
    $('custom-mode').innerHTML = Object.entries(studyModeLabels(kids)).map(([mode, label]) => `<option value="${mode}">${escapeHtml(label)}${mode === 'short' ? ' (3–5 cards)' : ''}</option>`).join('');
    $('custom-mode-help').textContent = kids ? 'Choose how you want to practice this deck. Let’s try again helps with cards where you last chose Help me. Practice by topic uses your selected tags.' : 'Modes apply to the current deck. Cram includes every card, even future cards. Missed cards have a latest scheduled rating of Couldn’t recall. Tag practice includes cards matching any selected tag, regardless of due date.';
    $('custom-difficulty-help').textContent = kids ? 'You’re learning these! A little more practice helps with cards you’ve asked for help with several times. Practice keeps your usual review schedule.' : 'Difficult cards have at least 3 Couldn’t recall ratings among their last 8 tracked scheduled reviews. Two consecutive Recalled ratings clear the flag. Difficult-card practice includes future cards and does not change flags or schedules.';
    $('custom-mode').value = selected.mode;
    $('custom-short-size').value = String(selected.cardLimit ?? 3);
    $('custom-tag-list').innerHTML = deckTags(deck).map(tag => `<label><input type="checkbox" name="studyTags" value="${escapeHtml(tag)}" ${selected.tags.includes(tag) ? 'checked' : ''}> ${escapeHtml(tag)}</label>`).join('') || '<p class="settings-help">No tags in this deck yet. Add comma-separated tags when editing a card.</p>';
    preview(); $('custom-study').showModal();
  });
  $('custom-mode').addEventListener('change', preview);
  $('custom-short-size').addEventListener('change', preview);
  $('custom-tag-list').addEventListener('change', preview);
  $('close-custom-study').addEventListener('click', () => $('custom-study').close());
  $('custom-study').addEventListener('close', () => {
    $('custom-tag-list').innerHTML = ''; $('custom-preview').textContent = ''; $('custom-error').textContent = '';
  });
  $('custom-study-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!getState() || $('custom-start').disabled) return;
    try { await onStart(options()); $('custom-study').close(); }
    catch (error) { if (getState()) $('custom-error').textContent = error.message; }
  });
}
