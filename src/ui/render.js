import { getSessionStats, isPractice, studyOptions, eligibleStudyCards } from '../domain/study-session.js';
import { getDueCards, getNextReviewAt, scheduleReview, formatInterval } from '../domain/review-schedule.js';
import { getDailyProgress } from '../domain/preferences.js';
import { CARD_TYPES, cardText, matchesAnswer, validImage, correctChoices, choiceOrder, isCorrectSelection } from '../domain/card-types.js';
import { isDifficult, difficultyInfo, difficultyReason } from '../domain/difficult-cards.js';
import { ratingOptions, studyModeLabels, difficultyMessage } from './study-copy.js';
import { renderGamification } from './gamification.js';
import { escapeHtml } from './html.js';

// Preserve the existing import contract for callers; new UI helpers use html.js directly.
export { escapeHtml } from './html.js';
const $ = id => document.getElementById(id);

/** Render committed account/UI state; never schedule, award rewards or persist here. */
export function renderApp(state, now = Date.now()) {
  renderGamification(state, escapeHtml);
  const deck = state.decks.find(item => item.id === state.activeDeckId);
  const kids = state.preferences.kidsMode === true;
  const ratings = ratingOptions(kids);
  const modes = studyModeLabels(kids);
  const stats = getSessionStats(state.session);
  const completedSession = stats.finished && stats.total > 0;
  const dueCount = getDueCards(deck.cards, now).length;
  const daily = getDailyProgress(state.decks, state.preferences.dailyLimit, now);
  const practice = isPractice(state.session);
  const selected = studyOptions(state.session);
  const matching = eligibleStudyCards(deck.cards, selected, now).length;
  const difficultCount = deck.cards.filter(isDifficult).length;
  $('difficult-count').textContent = difficultCount;
  $('difficult-only').checked = Boolean(state.difficultOnly);
  $('difficult-panel').hidden = !difficultCount;
  $('difficult-panel').setAttribute('aria-label', kids ? 'Extra practice' : 'Difficult cards');
  $('difficult-summary').textContent = difficultCount ? kids ? `You’re learning these! ${difficultCount} card${difficultCount === 1 ? ' is' : 's are'} ready for a little more practice.` : `${difficultCount} difficult card${difficultCount === 1 ? '' : 's'} in this deck: at least 3 misses in the last 8 tracked scheduled reviews. Extra practice or a clearer question may help.` : '';
  $('practice-difficult').textContent = kids ? 'Practice a little more' : 'Practice difficult cards';
  $('view-difficult').textContent = kids ? 'Look at practice cards' : 'Review / rewrite difficult cards';
  $('difficult-filter-label').textContent = kids ? 'Show extra-practice cards only' : 'Show difficult cards only';
  $('rewrite-current').textContent = kids ? 'Make this card clearer' : 'Rewrite this card';
  $('study-encouragement').hidden = completedSession || !kids || !state.encouragement;
  $('study-encouragement').textContent = kids && state.encouragement ? (stats.finished ? 'You kept learning. Nice effort!' : state.encouragement) : '';
  const nextReviewAt = getNextReviewAt(deck.cards, now);
  const nextReview = nextReviewAt === null ? '' : new Date(nextReviewAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('deck-list').innerHTML = state.decks.map(item => `<button class="deck-link ${item.id === deck.id ? 'selected' : ''}" data-deck-id="${escapeHtml(item.id)}" ${item.id === deck.id ? 'aria-current="true"' : ''}><span class="deck-symbol">▤</span><span>${escapeHtml(item.name)}</span><small>${item.cards.length}</small></button>`).join('');
  $('breadcrumb').textContent = deck.name;
  $('deck-title').textContent = deck.name;
  $('deck-description').textContent = deck.description || 'Your next little discovery starts here.';
  $('card-count').textContent = deck.cards.length;
  for (const view of ['study', 'cards']) {
    $(view + '-view').hidden = state.view !== view;
    $(view + '-tab').classList.toggle('active', state.view === view);
    $(view + '-tab').setAttribute('aria-pressed', String(state.view === view));
  }
  $('total-stat').textContent = deck.cards.length;
  $('known-stat').textContent = stats.good;
  $('okay-stat').textContent = stats.okay;
  $('review-stat').textContent = stats.again;
  for (const [index, id] of ['review-label', 'okay-label', 'known-label'].entries()) $(id).textContent = `${ratings[index].icon} ${ratings[index].label}`;
  $('schedule-info').textContent = `${dueCount} of ${deck.cards.length} cards due now. New cards are due immediately.${nextReview ? ` Next scheduled review: ${nextReview}.` : ''}${state.preferences.dailyLimit ? ` Today: ${daily.completed} of ${state.preferences.dailyLimit} cards reviewed across all decks.` : ''}`;
  if (practice) $('schedule-info').textContent = `${modes[selected.mode]}${selected.mode === 'tags' ? ` (${selected.tags.join(', ')})` : ''} · Practice only. Schedules, daily progress and study statistics are unchanged. ${matching} matching cards in this deck.`;
  if (selected.mode === 'short') $('schedule-info').textContent = `Short practice · Up to ${selected.cardLimit} cards. Practice only: schedules, daily progress and study statistics are unchanged. Available with Kids mode on or off.`;
  $('return-scheduled').hidden = !practice;
  $('progress').max = Math.max(stats.total, 1);
  $('progress').value = stats.completed;
  $('progress-label').innerHTML = `<strong>${stats.completed}</strong> of ${stats.total} cards completed`;
  $('randomize-order').checked = state.preferences.randomizeOrder;
  $('restart-session').disabled = practice ? !matching : !dueCount || daily.reached;
  $('restart-session').textContent = state.preferences.randomizeOrder ? '⇄ Reshuffle' : '↻ Restart';
  const card = deck.cards.find(item => item.id === state.session.cardIds[state.session.index]);
  const interactive = Boolean(card);
  $('study-difficulty').hidden = !card || !isDifficult(card);
  $('card-difficulty').textContent = card && isDifficult(card) ? kids ? difficultyMessage(card, true) : `Difficult card · ${difficultyReason(card)}` : '';
  $('flashcard').classList.toggle('answer', interactive && state.session.revealed);
  $('flashcard').classList.toggle('complete', !interactive);
  $('flashcard').setAttribute('role', interactive ? 'button' : 'region');
  $('flashcard').tabIndex = interactive ? 0 : -1;
  $('flashcard').setAttribute('aria-label', interactive ? (state.session.revealed ? 'Show question' : 'Reveal answer') : 'Session summary');
  $('card-side').textContent = interactive ? (state.session.revealed ? 'ANSWER' : 'QUESTION') : (deck.cards.length ? 'ALL CAUGHT UP' : 'A FRESH START');
  $('card-position').textContent = interactive ? `${state.session.index + 1} / ${stats.total}` : '✧';
  $('card-text').textContent = interactive ? cardText(card, state.session.revealed) : (deck.cards.length ? 'Your next review is on its way.' : 'Big ideas start with one card.');
  const showImage = card?.type === 'image' && validImage(card.imageData) && card.imageSide === (state.session.revealed ? 'answer' : 'question');
  $('card-image').hidden = !showImage;
  if (showImage) $('card-image').src = card.imageData;
  else $('card-image').removeAttribute?.('src');
  $('card-image').alt = showImage ? card.imageAlt : '';
  const typed = card?.type === 'typed';
  const attempt = card && state.typedAttempt?.cardId === card.id ? state.typedAttempt.value : '';
  $('typed-form').hidden = !typed;
  $('typed-answer').value = attempt;
  $('typed-answer').disabled = Boolean(state.session.revealed);
  $('check-answer').hidden = Boolean(state.session.revealed);
  $('typed-feedback').textContent = typed && state.session.revealed
    ? kids ? !attempt.trim() ? 'You’re learning this! Take a look at the answer, then choose Help me, Almost or Got it.'
      : `${matchesAnswer(attempt, card.answer) ? 'You got it! Nice work.' : 'Let’s try again. You’re learning this!'} Your answer: ${attempt}. Choose Help me, Almost or Got it below.`
      : !attempt.trim() ? 'No answer entered. Compare the answer above and choose your recall rating.'
        : `${matchesAnswer(attempt, card.answer) ? 'Correct!' : 'Not a match.'} Your answer: ${attempt}. Choose your recall rating below.` : '';
  const choice = card?.type === 'choice';
  const selectedChoices = card && state.choiceAttempt?.cardId === card.id ? state.choiceAttempt.indices : [];
  const correct = choice ? correctChoices(card) : [];
  const multiple = correct.length > 1;
  $('choice-form').hidden = !choice;
  $('choice-instructions').textContent = multiple ? 'Select all correct answers' : 'Choose one answer';
  $('check-choice').hidden = Boolean(state.session.revealed);
  $('choice-options').innerHTML = choice ? choiceOrder(card, state.session.choiceSeed).map(index => `<label class="choice-option"><input type="${multiple ? 'checkbox' : 'radio'}" name="choice" value="${index}" ${multiple ? '' : 'required'} ${selectedChoices.includes(index) ? 'checked' : ''} ${state.session.revealed ? 'disabled' : ''}><span>${escapeHtml(card.choices[index])}${state.session.revealed && correct.includes(index) ? ' (correct answer)' : ''}</span></label>`).join('') : '';
  $('choice-feedback').textContent = choice && state.session.revealed
    ? kids ? !selectedChoices.length ? 'You’re learning this! Take a look at the answer, then choose Help me, Almost or Got it.'
      : `${isCorrectSelection(card, selectedChoices) ? 'You got it! Nice work.' : 'Let’s try again. You’re learning this!'} Your answer: ${selectedChoices.map(index => card.choices[index]).join(', ')}. Here’s the answer: ${correct.map(index => card.choices[index]).join(', ')}. Choose Help me, Almost or Got it below.`
      : !selectedChoices.length ? 'No option selected. Compare the answer above and choose your recall rating.'
      : `${isCorrectSelection(card, selectedChoices) ? 'Correct!' : 'Not quite.'} Your answer: ${selectedChoices.map(index => card.choices[index]).join(', ')}. Correct answer: ${correct.map(index => card.choices[index]).join(', ')}. Choose your recall rating below.` : '';
  $('choice-explanation').hidden = !choice || !state.session.revealed || !card.explanation;
  $('choice-explanation').textContent = choice && state.session.revealed && card.explanation ? `Explanation: ${card.explanation}` : '';
  $('card-hint').textContent = interactive ? '' : (deck.cards.length ? `${stats.completed ? `Reviewed ${stats.completed} cards. ` : ''}${dueCount ? `${dueCount} cards are ready to review.` : 'No cards are due right now.'}${nextReview ? ` Next review: ${nextReview}.` : ''}` : 'Add your first question and answer to begin.');
  if (!interactive && practice) {
    $('card-side').textContent = stats.total ? 'PRACTICE COMPLETE' : 'NO MATCHING CARDS';
    $('card-text').textContent = stats.total ? 'A little extra practice, well done.' : 'No cards match this study mode.';
    $('card-hint').textContent = stats.total ? `Practiced ${stats.completed} cards. Restart to practice again, choose another mode, or return to scheduled reviews.` : 'Choose another mode, add tags to cards, or complete scheduled reviews to build a missed-card list.';
    if (kids && !stats.total) $('card-hint').textContent = 'Pick another way to practice or add a card. You can come back whenever you’re ready.';
  }
  if (!interactive && selected.mode === 'short' && stats.total) {
    $('card-side').textContent = 'SHORT PRACTICE COMPLETE';
    $('card-text').textContent = 'You’re done!';
    $('card-hint').textContent = `You practiced ${stats.completed} card${stats.completed === 1 ? '' : 's'}. Take a break, or start another short session when you’re ready.`;
  }
  if (!interactive && !practice && daily.reached) {
    $('card-side').textContent = 'DAILY LIMIT REACHED';
    $('card-text').textContent = 'A little learning, well done.';
    $('card-hint').textContent = `You reviewed ${daily.completed} cards today across all decks. Come back tomorrow or increase your daily limit in Settings.`;
  }
  $('completion-details').hidden = !completedSession || state.resting === true;
  $('completion-details').innerHTML = completedSession && !state.resting
    ? `<div class="completion-ratings">${ratings.map(option => `<span><strong>${stats[option.rating]}</strong> ${escapeHtml(option.label)}</span>`).join('')}</div><p>Today’s short-session goal: ${state.gamification?.todayShortSessions ?? 0} / ${state.preferences.dailySessionGoal ?? 1}${(state.gamification?.todayShortSessions ?? 0) >= (state.preferences.dailySessionGoal ?? 1) ? ' · Goal complete!' : ''}</p><p>Your progress is saved. Take a break—you can come back whenever you’re ready.</p>` : '';
  $('deck-session-summary').hidden = state.view === 'study' && completedSession;
  $('study-tools').hidden = completedSession || state.resting === true;
  if (completedSession) {
    $('card-text').textContent = 'You’re done!';
    $('card-hint').textContent = `You ${practice ? 'practiced' : 'reviewed'} ${stats.completed} card${stats.completed === 1 ? '' : 's'}.${!practice && daily.reached ? ' Your daily review limit is reached.' : ''}`;
    $('card-side').textContent = 'SESSION COMPLETE';
  }
  if (state.resting) {
    $('card-side').textContent = 'ALL DONE FOR NOW';
    $('card-text').textContent = 'See you next time!';
    $('card-hint').textContent = 'Your progress and rewards are saved. Enjoy your break—there’s nothing else you need to do.';
  }
  $('study-actions').setAttribute('data-interactive', String(interactive && !state.resting));
  $('flip-hint').hidden = !interactive;
  $('flip-hint').innerHTML = `${state.session.revealed ? 'Click to show question' : 'Click to reveal answer'} <kbd>Space</kbd>`;
  if (!interactive) {
    $('study-actions').innerHTML = practice
      ? `${matching ? `<button class="button secondary" data-action="restart">${selected.mode === 'short' ? 'Start another short session' : 'Practice again'}</button>` : ''}<button class="button primary" data-action="scheduled">Back to scheduled reviews</button>` : daily.reached
      ? '<button class="button primary" data-action="browse">Browse all cards</button>' : deck.cards.length
      ? '<button class="button secondary" data-action="restart">Check for due cards</button><button class="button primary" data-action="browse">Browse all cards</button>'
      : '<button class="button primary" data-action="add">+ Add your first card</button>';
  } else if (state.session.revealed) {
    const options = ratings;
    $('study-actions').innerHTML = options.map(option => {
      const next = practice ? null : scheduleReview(card, option.rating, now, state.preferences.review).review;
      return `<button class="button rating-button rating-${option.rating}" data-rating="${option.rating}"><span>${option.icon} ${option.label} <kbd>${option.key}</kbd></span><small>${practice ? 'Practice only · schedule unchanged' : `Review in ${formatInterval(next.intervalMinutes)}`}</small></button>`;
    }).join('');
  } else {
    $('study-actions').innerHTML = '<button class="button primary reveal-button" data-action="reveal">Reveal answer <span>↵</span></button>';
  }
  if (completedSession) {
    $('study-actions').innerHTML = state.resting
      ? `<button class="button secondary" data-action="short">Start a short practice</button>${dueCount && !daily.reached ? '<button class="button secondary" data-action="scheduled">Review due cards</button>' : ''}`
      : `<button class="button primary" data-action="finish">Finish for now</button>${practice && matching ? `<button class="button secondary" data-action="restart">${selected.mode === 'short' ? 'Start another short session' : 'Practice again'}</button>` : ''}${dueCount && !daily.reached ? '<button class="button secondary" data-action="scheduled">Review due cards</button>' : ''}`;
  }
  const visibleCards = deck.cards.map((item, index) => ({ item, index })).filter(({ item }) => !state.difficultOnly || isDifficult(item));
  $('cards-list').innerHTML = visibleCards.length ? visibleCards.map(({ item, index }) => {
    const schedule = !item.review ? 'New · Due now' : item.review.dueAt <= now ? 'Due now' : `Next review: ${new Date(item.review.dueAt).toLocaleString()}`;
    return `<article class="card-row"><span class="row-number">${String(index + 1).padStart(2, '0')}</span><div><small>${escapeHtml(CARD_TYPES[item.type || 'basic'])}</small>${isDifficult(item) ? `<p class="difficult-badge" title="${escapeHtml(difficultyMessage(item, kids))}">${kids ? 'You’re learning this' : `Difficult · ${difficultyInfo(item).misses} misses`}</p>` : ''}<h3>${escapeHtml(cardText(item))}</h3><p>${escapeHtml(cardText(item, true))}</p>${item.type === 'image' && validImage(item.imageData) ? `<img class="card-thumbnail" src="${escapeHtml(item.imageData)}" alt="${escapeHtml(item.imageAlt)}" loading="lazy">` : ''}${(item.tags || []).length ? `<div class="card-tags">${item.tags.map(tag => `<span class="card-tag">${escapeHtml(tag)}</span>`).join('')}</div>` : ''}<p class="card-schedule">${escapeHtml(schedule)}</p></div><div class="row-actions"><button class="text-button" data-edit="${escapeHtml(item.id)}" aria-label="Edit card ${index + 1}">${isDifficult(item) ? (kids ? 'Make clearer' : 'Rewrite') : 'Edit'}</button><button class="text-button delete-button" data-delete="${escapeHtml(item.id)}" aria-label="Delete card ${index + 1}">Delete</button></div></article>`;
  }).join('') : state.difficultOnly ? `<p class="empty-list">${kids ? 'No extra-practice cards right now.' : 'No difficult cards in this deck.'} Turn off the filter to see all cards.</p>` : '<p class="empty-list">No cards yet. Add one to get started.</p>';
}

/** Populate a draft editor; existing card schedules are preserved later by upsertCard(). */
export function renderEditor(mode, card, preferences = {}) {
  const kids = preferences.kidsMode === true;
  const isDeck = mode === 'deck' || mode === 'edit-deck';
  $('editor-title').textContent = isDeck ? (mode === 'edit-deck' ? 'Edit deck' : 'Create a new deck') : card ? 'Edit card' : 'Add a little knowledge';
  const fields = isDeck ? [{ name: 'name', label: 'Deck name', value: card?.name || '', max: 80 }, { name: 'description', label: 'Description (optional)', value: card?.description || '', optional: true, max: 240 }] : [{ name: 'question', label: 'Question', value: card?.question || '', max: 2000 }, { name: 'answer', label: 'Answer', value: card?.answer || '', max: 5000 }];
  $('editor-fields').innerHTML = fields.map(field => `<label class="field">${field.label}<textarea name="${field.name}" rows="${field.name === 'answer' ? 4 : 2}" maxlength="${field.max}" ${field.optional ? '' : 'required'}>${escapeHtml(field.value)}</textarea></label>`).join('');
  if (!isDeck) {
    $('editor-fields').innerHTML = `<label class="field">Card type<select name="type" id="card-type">${Object.entries(CARD_TYPES).map(([type, label]) => `<option value="${type}" ${type === (card?.type || 'basic') ? 'selected' : ''}>${label}</option>`).join('')}</select></label>` + $('editor-fields').innerHTML
      + `<p id="cloze-help" class="settings-help">Wrap hidden text in {{double braces}}. Example: The capital of France is {{Paris}}. All blanks are revealed together and share one review schedule.</p><p id="typed-help" class="settings-help">Answers ignore case and extra whitespace; spelling and punctuation must match. You choose the recall rating after checking.</p><div id="image-fields"><label class="field">Image (PNG, JPEG, GIF or WebP, up to 512 KB)<input name="imageFile" type="file" accept="image/png,image/jpeg,image/gif,image/webp"></label>${card?.type === 'image' && validImage(card.imageData) ? `<img class="card-thumbnail" src="${escapeHtml(card.imageData)}" alt="${escapeHtml(card.imageAlt)}"><p class="settings-help">Choose a file to replace this image, or leave it to keep it.</p>` : ''}<label class="field">Image description<input name="imageAlt" maxlength="500" value="${escapeHtml(card?.imageAlt || '')}"></label><label class="field">Show image on<select name="imageSide"><option value="question">Question</option><option value="answer" ${card?.imageSide === 'answer' ? 'selected' : ''}>Answer</option></select></label></div>`;
    const correct = card?.type === 'choice' ? correctChoices(card) : [0];
    $('editor-fields').innerHTML += `<div id="choice-fields"><label class="field">Choices (one per line)<textarea name="choices" rows="6" maxlength="3005" aria-describedby="choice-help">${escapeHtml((card?.choices || []).join('\n'))}</textarea></label><p id="choice-help" class="settings-help">Enter 2 to 6 distinct choices, one per line, up to 500 characters each. Blank lines are ignored. Mark every correct option below using its position in this list.</p><fieldset><legend>Correct options (select one or more)</legend><div class="correct-options">${Array.from({ length: 6 }, (_, index) => `<label><input type="checkbox" name="correctChoices" value="${index}" ${correct.includes(index) ? 'checked' : ''}> Option ${index + 1}</label>`).join('')}</div></fieldset><label class="shuffle-choices"><input type="checkbox" name="shuffleChoices" ${card?.shuffleChoices === false ? '' : 'checked'}> Shuffle options during study</label><label class="field">Explanation (optional)<textarea name="explanation" rows="3" maxlength="5000">${escapeHtml(card?.explanation || '')}</textarea></label><p class="settings-help">The explanation appears after checking or revealing the answer. For multiple correct answers, learners must select all correct options and no others.</p></div>`;
    $('editor-fields').innerHTML += `<label class="field">Tags (optional, separated by commas)<input name="tags" type="text" maxlength="418" value="${escapeHtml((card?.tags || []).join(', '))}" aria-describedby="tag-help"></label><p id="tag-help" class="settings-help">Up to 10 tags, 40 characters each. For example: biology, chapter 1. Tags are saved in lowercase and can be used for custom study.</p>`;
    if (card && isDifficult(card)) $('editor-fields').innerHTML += `<aside class="difficult-panel"><p>${escapeHtml(difficultyMessage(card, kids))}</p><label class="reset-difficulty"><input type="checkbox" name="resetDifficulty"> ${kids ? 'Start fresh after making this card clearer' : 'Reset difficult-card detection after this rewrite'}</label><p class="settings-help">${kids ? 'Keep your review schedule and history, and start a new practice pattern. Leave unchecked to keep the current pattern.' : 'Start tracking difficulty again from the next scheduled review. The existing schedule and review statistics are preserved. Leave unchecked to keep tracking the existing pattern.'}</p></aside>`;
    if (kids) $('typed-help').textContent = 'After checking, choose Help me, Almost or Got it to say how it felt.';
    updateEditorType();
  }
  $('form-error').textContent = '';
}

/** Match visible/required fields to the selected card type without discarding draft text. */
export function updateEditorType() {
  const form = $('editor-form');
  const type = form.elements.type.value;
  const cloze = type === 'cloze';
  const choice = type === 'choice';
  form.elements.answer.required = !cloze && !choice;
  form.elements.answer.closest('label').hidden = cloze || choice;
  $('choice-fields').hidden = !choice;
  form.elements.choices.required = choice;
  $('cloze-help').hidden = !cloze;
  $('typed-help').hidden = type !== 'typed';
  $('image-fields').hidden = type !== 'image';
  form.elements.imageAlt.required = type === 'image';
}
