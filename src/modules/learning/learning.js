import { createCard, createDeck, updateDeck, removeDeck, upsertCard, removeCard } from '../../domain/library.js';
import { createStudySession, revealAnswer, rateCard, studyOptions, isPractice } from '../../domain/study-session.js';
import { getDueCards, scheduleReview } from '../../domain/review-schedule.js';
import { renderApp, renderEditor, updateEditorType, escapeHtml } from '../../ui/render.js';
import { cardText, MAX_IMAGE_BYTES, correctChoices } from '../../domain/card-types.js';
import { createCardReader } from '../../ui/card-reader.js';
import { getDailyProgress, localDay } from '../../domain/preferences.js';
import { connectSettings } from '../../ui/settings.js';
import { restoreAccountStudy, accountSnapshot } from '../../domain/account-data.js';
import { browserLibraries, mergeBrowserLibrary } from '../../storage/browser-import.js';
import { createSampleDecks, loadSampleDecks } from './sample-decks.js';
import { connectDeckTransfer } from '../../ui/deck-transfer.js';
import { connectStudyStatistics } from '../../ui/study-statistics.js';
import { connectCustomStudy } from '../../ui/custom-study.js';
import { parseTags } from '../../domain/tags.js';
import { resetDifficulty } from '../../domain/difficult-cards.js';
import { encouragingRating } from '../../ui/study-copy.js';
import { connectMobileNavigation } from '../../ui/mobile-navigation.js';
import { hasOpenDialog } from '../../shell/global-actions.js';

// Composition root: bind UI modules once, coordinate saves, then render confirmed state.
// Keep business rules in domain/ and SQL/authentication in server/, not event callbacks.
export async function mountLearning({ repository, loadSamples = loadSampleDecks, onPreferencesChange = () => {} }) {
  const $ = id => document.getElementById(id);
  let active = false;
  let timer;
  // Live state contains persisted fields plus ephemeral drafts/filters; accountSnapshot
  // is the allowlist that prevents those transient fields from becoming stored data.
  let state = null;
  let user = null;
  let revision = 0;
  let sessionDay = localDay();
  let editor = null;
  let speechContext = '';
  let busy = false;
  let imports = [];
  let syncLabel = 'Saved on this device';
  const reader = createCardReader({ onChange: updateReadAloud,
    requestRemotePermission: () => confirm('This voice is not identified as local to your device. Your browser or voice provider may process card text online. Allow this voice for this visit?'),
    onError: () => notify('Could not read this card aloud. Please try again or check your browser speech settings.') });
  const closeMobileNavigation = connectMobileNavigation({ canInteract: () => Boolean(state) && !busy, stopSpeech: () => reader.stop() });
  const colorScheme = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
  const activeDeck = () => state.decks.find(deck => deck.id === state.activeDeckId);
  const dialogs = ['settings', 'editor', 'import-dialog', 'transfer-dialog', 'statistics', 'custom-study'];
  const currentSession = (decks = state.decks, preferences = state.preferences) => createStudySession(decks, state.activeDeckId, preferences, Date.now(), Math.random, studyOptions(state.session));
  function notify(message) { $('notice').textContent = message; $('notice').hidden = false; }
  /** Apply account preferences; browser theme changes never persist account data. */
  function appearance() {
    const preference = state?.preferences.appearance || 'system';
    document.documentElement.setAttribute('data-theme', preference === 'system' ? (colorScheme?.matches ? 'dark' : 'light') : preference);
    document.documentElement.setAttribute('data-keyboard-hints', String(state?.preferences.keyboardHints ?? true));
  }
  colorScheme?.addEventListener('change', appearance);
  /** Serialize user mutations by making the workspace inert until a save finishes. */
  function setBusy(value) {
    busy = value;
    for (const id of ['app-shell', ...dialogs]) $(id).inert = value;

    $('sync-status').textContent = value ? 'Saving…' : syncLabel;
  }
  /** Replace local state from a committed workspace revision; intentionally discard open drafts. */
  function loadWorkspace(result) {
    closeMobileNavigation();
    reader.stop();
    for (const id of dialogs) if ($(id).open) $(id).close();
    user = result.user; revision = result.revision;
    syncLabel = 'Saved on this device';
    state = { ...result.data, ...restoreAccountStudy(result.data) };
    sessionDay = localDay(); editor = null; speechContext = '';
    $('account-name').textContent = user.name;
    $('account-username').textContent = 'This browser only';
    $('settings-profile').textContent = 'Preferences are saved on this device. Changes take effect when you save.';
    $('app-shell').hidden = !active;
    $('notice').hidden = true;
    try { imports = browserLibraries(localStorage); } catch { imports = []; notify('Existing browser data could not be read. It has been preserved.'); }
    $('open-import').hidden = !imports.length;
    appearance(); onPreferencesChange(state.preferences); render();
  }
  /** Reflect speech lifecycle in accessible controls without starting speech. */
  function updateReadAloud() {
    if (!state) return;
    const button = $('read-aloud');
    const card = activeDeck().cards.find(item => item.id === state.session.cardIds[state.session.index]);
    button.hidden = !card; button.disabled = !reader.supported;
    button.setAttribute('aria-pressed', String(reader.speaking));
    button.setAttribute('aria-label', reader.speaking ? 'Stop reading' : `Read ${state.session.revealed ? 'answer' : 'question'} aloud`);
    button.title = reader.supported ? (reader.speaking ? 'Stop reading' : 'Read aloud') : 'Read aloud is not supported in this browser';
    $('speech-status').textContent = !card ? '' : !reader.supported ? button.title : reader.speaking ? 'Reading aloud…' : '';
  }
  /** Render current state and optionally read a newly visible side after a user interaction. */
  function render(autoRead = false) {
    if (!state) return;
    const card = activeDeck().cards.find(item => item.id === state.session.cardIds[state.session.index]);
    const context = JSON.stringify([user.id, state.activeDeckId, card?.id, state.session.revealed, state.view, card?.question, card?.answer]);
    const changed = context !== speechContext;
    if (changed) reader.stop();
    speechContext = context;
    renderApp(state); updateReadAloud();
    $('account-kids-mode').hidden = state.preferences.kidsMode !== true;
    const mode = state.preferences.autoRead;
    if (autoRead && changed && card && state.view === 'study' && !document.hidden && !hasOpenDialog()
      && (mode === 'both' || mode === (state.session.revealed ? 'answers' : 'questions'))) {
      reader.toggle(cardText(card, state.session.revealed), document.documentElement.lang, state.preferences);
    }
  }
  /**
   * Persist one revision before changing visible state. A failed/ambiguous request must
   * not optimistically advance cards or rewards. Adopt committed workspace metadata so
   * subsequent edits retain difficulty history in their next snapshot save.
   */
  async function commit(patch, day = sessionDay, reviewEvent) {
    if (patch.session && patch.session.choiceSeed !== state.session.choiceSeed) patch = { ...patch, resting: false };
    const next = { ...state, ...patch };
    const result = await repository.save(accountSnapshot(next, day), revision, reviewEvent);
    if (patch.session && patch.session.choiceSeed !== state.session.choiceSeed) {
      state.choiceAttempt = null; state.typedAttempt = null;
      state.encouragement = null;
    }
    if (patch.preferences && patch.preferences.kidsMode !== state.preferences.kidsMode) state.encouragement = null;
    revision = result.revision;
    Object.assign(state, patch, result.data ? { decks: result.data.decks, preferences: result.data.preferences, gamification: result.data.gamification } : {});
    sessionDay = day;
    syncLabel = 'Saved on this device';
  }
  /** Guard a mutation, surface recoverable errors, and always release the busy UI. */
  async function perform(action, errorTarget = null) {
    if (busy || !state) return;
    setBusy(true);
    try { await action(); }
    catch (error) {
      syncLabel = error.status === 409 ? 'Load latest data to continue' : 'Save not confirmed — retry or export a backup';
      if (errorTarget) $(errorTarget).textContent = error.message;
      else notify(error.message);
      return false;
    } finally { setBusy(false); }
    return true;
  }
  /** Start a fresh queue in the current mode; a new seed also clears local answer drafts. */
  async function restart(autoRead = true) {
    return perform(async () => {
      await commit({ session: currentSession() }, localDay());
      state.typedAttempt = null;
      state.choiceAttempt = null;
      reader.stop(); speechContext = ''; render(autoRead);
    });
  }
  /** Save the visible side so returning to Learning or reloading resumes consistently. */
  async function flip() {
    if (!state || state.session.index >= state.session.cardIds.length) return;
    return perform(async () => {
      await commit({ session: state.session.revealed ? { ...state.session, revealed: false } : revealAnswer(state.session) }); state.encouragement = null; render(true);
    });
  }
  /** Practice advances only the queue; due-mode ratings also schedule and record history. */
  async function rate(rating) {
    if (!state || (!isPractice(state.session) && getDailyProgress(state.decks, state.preferences.dailyLimit).reached)) return;
    const nextSession = rateCard(state.session, rating);
    if (nextSession === state.session) return;
    return perform(async () => {
      if (isPractice(state.session)) {
        await commit({ session: nextSession });
        state.encouragement = state.preferences.kidsMode ? encouragingRating(rating) : null;
        state.typedAttempt = null; state.choiceAttempt = null; $('notice').hidden = true; render(true); $('flashcard').focus(); return;
      }
      const card = activeDeck().cards.find(item => item.id === state.session.cardIds[state.session.index]);
      const now = Date.now();
      const deck = upsertCard(activeDeck(), scheduleReview(card, rating, now, state.preferences.review));
      const decks = state.decks.map(item => item.id === deck.id ? deck : item);
      const session = getDailyProgress(decks, state.preferences.dailyLimit).reached
        ? { ...nextSession, cardIds: nextSession.cardIds.slice(0, nextSession.index) } : nextSession;
      await commit({ decks, session }, sessionDay, { deckId: deck.id, cardId: card.id, rating, reviewedAt: now, timezoneOffset: new Date(now).getTimezoneOffset() }); state.encouragement = state.preferences.kidsMode ? encouragingRating(rating) : null; state.typedAttempt = null; state.choiceAttempt = null; $('notice').hidden = true; render(true); $('flashcard').focus();
    });
  }
  /** Open a local draft for this deck; submission is the only persistence step. */
  function openEditor(mode, cardId = null) {
    if (busy || !state) return;
    closeMobileNavigation();
    reader.stop(); editor = { mode, cardId, deckId: state.activeDeckId };
    renderEditor(mode, mode === 'edit-deck' ? activeDeck() : activeDeck().cards.find(card => card.id === cardId), state.preferences); $('editor').showModal();
  }
  connectSettings({ reader, getPreferences: () => state.preferences, onSave: async preferences => {
    let failure;
    const success = await perform(async () => {
      const restartNeeded = preferences.randomizeOrder !== state.preferences.randomizeOrder || preferences.dailyLimit !== state.preferences.dailyLimit;
      try { await commit({ preferences, ...(restartNeeded ? { session: currentSession(state.decks, preferences) } : {}) }, restartNeeded ? localDay() : sessionDay); }
      catch (error) { failure = error; throw error; }
      reader.stop(); appearance(); onPreferencesChange(state.preferences); render(); notify('Preferences saved.');
    }, 'settings-error');
    if (!success) throw failure || new Error('Settings could not be saved. Please try again.');
  } });

  connectDeckTransfer({ getState: () => state, stopSpeech: () => reader.stop(), onImport: async imported => {
    const success = await perform(async () => {
      await commit({ decks: [...state.decks, ...imported] });
      render(); notify(`Imported ${imported.length} deck(s). Select a deck in the sidebar to study.`);
    }, 'transfer-error');
    if (!success) throw new Error($('transfer-error').textContent || 'The decks could not be imported. Please try again.');
  } });

  connectStudyStatistics({ api: repository, getState: () => state, stopSpeech: () => reader.stop(),
    onUnauthorized: () => notify('Could not load local statistics. Reload and try again.') });

  /** Replace the current queue only after its mode/options are saved successfully. */
  function startMode(options, errorTarget = null) {
    return perform(async () => {
      const session = createStudySession(state.decks, state.activeDeckId, state.preferences, Date.now(), Math.random, options);
      await commit({ session, view: 'study' }, localDay());
      reader.stop(); render(); $('notice').hidden = true; $('flashcard').focus();
    }, errorTarget);
  }
  connectCustomStudy({ getState: () => state, stopSpeech: () => reader.stop(), onStart: async options => {
    const success = await startMode(options, 'custom-error');
    if (!success) throw new Error($('custom-error').textContent || 'The study mode could not be saved. Please try again.');
  } });
  $('return-scheduled').addEventListener('click', () => startMode({ mode: 'due', tags: [] }));
  $('practice-difficult').addEventListener('click', () => startMode({ mode: 'difficult', tags: [] }));
  $('start-daily-practice').addEventListener('click', () => startMode({ mode: 'short', tags: [], cardLimit: 3 }));
  $('view-difficult').addEventListener('click', () => perform(async () => {
    await commit({ view: 'cards' }); state.difficultOnly = true; render();
  }));
  $('difficult-only').addEventListener('change', event => { if (state && !busy) { state.difficultOnly = event.target.checked; render(); } });
  $('rewrite-current').addEventListener('click', () => {
    if (state) openEditor('card', state.session.cardIds[state.session.index]);
  });

  $('refresh-account').addEventListener('click', () => perform(async () => { loadWorkspace(await repository.session()); notify('Latest local data loaded.'); }));
  $('deck-list').addEventListener('click', event => {
    const button = event.target.closest('[data-deck-id]');
    if (!button || !state || busy) return;
    if (button.dataset.deckId === state.activeDeckId) { closeMobileNavigation('study-tab'); return; }
    perform(async () => { const activeDeckId = button.dataset.deckId; await commit({ activeDeckId, session: createStudySession(state.decks, activeDeckId, state.preferences) }, localDay()); state.difficultOnly = false; render(true); closeMobileNavigation('study-tab'); });
  });
  const changeView = view => perform(async () => { await commit({ view }); render(true); });
  for (const view of ['study', 'cards']) $(view + '-tab').addEventListener('click', () => changeView(view));
  for (const id of ['new-deck', 'new-deck-bottom']) $(id).addEventListener('click', () => openEditor('deck'));
  $('add-card').addEventListener('click', () => openEditor('card'));
  $('edit-deck').addEventListener('click', () => openEditor('edit-deck'));
  $('delete-deck').addEventListener('click', () => {
    if (!state || busy) return;
    const deck = activeDeck();
    reader.stop();
    if (!confirm(`Delete deck "${deck.name}" and all ${deck.cards.length} of its cards and their review schedules? This cannot be undone. Recorded study statistics will be kept.${state.decks.length === 1 ? ' A new empty deck will be created.' : ''}`)) return;
    return perform(async () => {
      const decks = removeDeck(state.decks, deck.id);
      const activeDeckId = decks[0].id;
      await commit({ decks, activeDeckId, view: 'study', session: createStudySession(decks, activeDeckId, state.preferences) }, localDay());
      state.typedAttempt = null; state.choiceAttempt = null;
      render(); notify('Deck deleted.');
    });
  });
  $('add-sample-decks').addEventListener('click', () => perform(async () => {
    const samples = createSampleDecks(state.decks, await loadSamples());
    if (!samples.length) { notify('All sample decks are already in your library.'); return; }
    await commit({ decks: [...state.decks, ...samples] });
    render(); notify(`Added ${samples.length} sample decks. Select a deck in the sidebar to try it.`);
  }));
  $('close-editor').addEventListener('click', () => $('editor').close());
  $('read-aloud').addEventListener('click', () => {
    if (!state) return;
    const card = activeDeck().cards.find(item => item.id === state.session.cardIds[state.session.index]);
    if (card && state.view === 'study') reader.toggle(cardText(card, state.session.revealed), document.documentElement.lang, state.preferences);
  });
  $('typed-answer').addEventListener('input', event => {
    if (!state || busy || state.session.revealed) return;
    state.typedAttempt = { cardId: state.session.cardIds[state.session.index], value: event.target.value };
  });
  $('typed-form').addEventListener('submit', event => { event.preventDefault(); if (state && !state.session.revealed) flip(); });
  $('choice-options').addEventListener('change', event => {
    if (!state || busy || state.session.revealed || event.target.name !== 'choice') return;
    const card = activeDeck().cards.find(item => item.id === state.session.cardIds[state.session.index]);
    const index = Number(event.target.value);
    if (card?.type !== 'choice' || !Number.isInteger(index) || index < 0 || index >= card.choices.length) return;
    let indices = [index];
    if (correctChoices(card).length > 1) {
      const previous = state.choiceAttempt?.cardId === card.id ? state.choiceAttempt.indices : [];
      indices = event.target.checked ? [...new Set([...previous, index])] : previous.filter(value => value !== index);
    }
    state.choiceAttempt = { cardId: card.id, indices };
  });
  $('choice-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!state || busy || state.session.revealed) return;
    if (!state.choiceAttempt?.indices?.length || state.choiceAttempt.cardId !== state.session.cardIds[state.session.index]) {
      notify('Select at least one answer before checking.'); return;
    }
    flip();
  });
  $('editor-fields').addEventListener('change', event => { if (event.target.id === 'card-type') updateEditorType(); });
  $('flashcard').addEventListener('click', flip);
  $('flashcard').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); flip(); } });
  $('randomize-order').addEventListener('change', event => perform(async () => {
    const preferences = { ...state.preferences, randomizeOrder: event.target.checked };
    await commit({ preferences, session: currentSession(state.decks, preferences) }, localDay()); render();
  }).then(success => { if (!success) render(); }));
  $('restart-session').addEventListener('click', () => restart());
  $('study-actions').addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'reveal') flip();
    const rating = event.target.closest('[data-rating]')?.dataset.rating;
    if (rating) rate(rating);
    if (action === 'restart') restart();
    if (action === 'scheduled') startMode({ mode: 'due', tags: [] });
    if (action === 'add') openEditor('card');
    if (action === 'browse') changeView('cards');
    if (action === 'short') startMode({ mode: 'short', tags: [], cardLimit: 3 });
    if (action === 'finish' && state?.session.cardIds.length && state.session.index === state.session.cardIds.length) perform(async () => {
      await commit({ resting: true }); reader.stop(); state.encouragement = null; render(); $('flashcard').focus();
    });
  });
  $('cards-list').addEventListener('click', event => {
    const editId = event.target.closest('[data-edit]')?.dataset.edit; if (editId) openEditor('card', editId);
    const deleteId = event.target.closest('[data-delete]')?.dataset.delete;
    if (!deleteId || !confirm('Delete this card? This cannot be undone. Recorded study statistics will be kept.')) return;
    perform(async () => { const deck = removeCard(activeDeck(), deleteId); const decks = state.decks.map(item => item.id === deck.id ? deck : item);
      await commit({ decks, session: currentSession(decks) }, localDay()); render(); });
  });
  $('editor-form').addEventListener('submit', event => {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    return perform(async () => {
      let decks; let activeDeckId = state.activeDeckId;
      if (editor.mode === 'edit-deck') {
        const original = state.decks.find(deck => deck.id === editor.deckId);
        if (!original) throw new Error('This deck no longer exists. Load the latest data.');
        const updated = updateDeck(original, values.get('name'), values.get('description'));
        await commit({ decks: state.decks.map(deck => deck.id === updated.id ? updated : deck) });
        $('editor').close(); render(); notify('Deck updated.'); return;
      }
      if (editor.mode === 'deck') { const deck = createDeck(values.get('name'), values.get('description')); decks = [...state.decks, deck]; activeDeckId = deck.id; }
      else {
        const type = values.get('type');
        const original = activeDeck().cards.find(card => card.id === editor.cardId);
        let imageData = original?.imageData || '';
        const file = values.get('imageFile');
        if (type === 'image' && file?.size) {
          if (file.size > MAX_IMAGE_BYTES || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG, GIF or WebP image up to 512 KB.');
          imageData = await new Promise((resolve, reject) => {
            const fileReader = new FileReader();
            fileReader.onload = () => resolve(fileReader.result);
            fileReader.onerror = () => reject(new Error('Could not read this image. Please choose it again.'));
            fileReader.readAsDataURL(file);
          });
        }
        let card = createCard(values.get('question'), values.get('answer'), editor.cardId || undefined,
          { type, imageData, imageAlt: values.get('imageAlt'), imageSide: values.get('imageSide'), tags: parseTags(String(values.get('tags') || '')),
            choices: String(values.get('choices') || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean),
            correctChoices: type === 'choice' ? values.getAll('correctChoices').map(Number) : [],
            shuffleChoices: values.get('shuffleChoices') === 'on', explanation: values.get('explanation') || '' });
        if (values.get('resetDifficulty') === 'on' && original?.review) card = { ...card, review: resetDifficulty(original).review };
        const deck = upsertCard(activeDeck(), card); decks = state.decks.map(item => item.id === deck.id ? deck : item);
      }
      await commit({ decks, activeDeckId, session: createStudySession(decks, activeDeckId, state.preferences, Date.now(), Math.random,
        editor.mode === 'deck' ? { mode: 'due', tags: [] } : studyOptions(state.session)) }, localDay()); $('editor').close(); render(true);
    }, 'form-error');
  });

  $('open-import').addEventListener('click', () => {
    reader.stop(); $('import-source').innerHTML = imports.map((source, index) => `<option value="${index}">${escapeHtml(source.name)} (${source.data.decks.reduce((sum, deck) => sum + deck.cards.length, 0)} cards)</option>`).join('');
    $('import-preferences').checked = false; $('import-error').textContent = ''; $('import-dialog').showModal();
  });
  for (const id of ['close-import', 'cancel-import']) $(id).addEventListener('click', () => $('import-dialog').close());
  $('import-form').addEventListener('submit', event => {
    event.preventDefault(); perform(async () => {
      const source = imports[Number($('import-source').value)]; if (!source) throw new Error('Choose a browser library.');
      const merged = mergeBrowserLibrary(state, source.data, $('import-preferences').checked);
      const activeDeckId = merged.decks[state.decks.length].id;
      await commit({ ...merged, activeDeckId, session: createStudySession(merged.decks, activeDeckId, merged.preferences), view: 'study' }, localDay());
      $('import-dialog').close(); appearance(); render(); notify('Browser cards imported. Your original browser data is unchanged.');
    }, 'import-error');
  });
  document.addEventListener('keydown', event => {
    if (!active || !state || busy || state.resting || hasOpenDialog() || state.view !== 'study' || event.ctrlKey || event.metaKey || event.altKey || ['INPUT', 'TEXTAREA', 'BUTTON', 'A', 'SELECT', 'SUMMARY'].includes(event.target.tagName)) return;
    if (event.code === 'Space') { event.preventDefault(); flip(); }
    if (!event.repeat && event.key === '1') rate('again');
    if (!event.repeat && event.key === '2') rate('okay');
    if (!event.repeat && event.key === '3') rate('good');
  });
  /** Refresh local time/other-tab revisions only while Learning is active and drafts are safe. */
  async function refresh() {
    if (!active || !state || busy || document.hidden || hasOpenDialog()) return;
    await perform(async () => {
      const result = await repository.session();
      if (result.user.id !== user.id || result.revision !== revision) {
        if (state.typedAttempt?.value || state.choiceAttempt?.indices?.length) {
          notify('This workspace changed in another tab. Your answer draft is kept. Use Load latest data when ready to discard the draft.'); return;
        }
        loadWorkspace(result); return;
      }
      if (state.resting) {
        if (sessionDay !== localDay()) await commit({}, localDay());
        render(); return;
      }
      if (isPractice(state.session)) {
        if (sessionDay !== localDay()) await commit({}, localDay());
        render(); return;
      }
      const daily = getDailyProgress(state.decks, state.preferences.dailyLimit);
      if (sessionDay !== localDay() || (!daily.reached && !state.session.cardIds.length && getDueCards(activeDeck().cards).length)) {
        await commit({ session: createStudySession(state.decks, state.activeDeckId, state.preferences) }, localDay());
      }
      render();
    });
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) reader.stop(); else if (active) refresh(); });
  globalThis.addEventListener?.('pagehide', () => reader.stop());
  appearance();
  setBusy(true);
  try { loadWorkspace(await repository.session()); }
  finally { setBusy(false); }
  return {
    async activate() { active = true; $('app-shell').hidden = false; await refresh(); render(); if (!timer) timer = setInterval(refresh, 30_000); },
    canLeave() { return !busy && !hasOpenDialog(); },
    deactivate() {
      active = false; clearInterval(timer); timer = null; reader.stop(); speechContext = ''; closeMobileNavigation(); $('notice').hidden = true;
      $('app-shell').hidden = true;
    },
    refresh,
    reload: async () => { loadWorkspace(await repository.session()); },
    settings: () => { if (state && !busy) $('open-settings').click(); }
  };
}
