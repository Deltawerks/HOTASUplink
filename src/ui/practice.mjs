import { canLocate } from './rig-labels.mjs';
import { hasAxisTravel } from './live-input.mjs';

// Drills travel as game action IDs. Controls, gestures, and joystick slots
// always come from the recipient's current sheet.
const drills = {
  landing: [
    'spaceship_movement/v_atc_request',
    'spaceship_movement/v_space_brake',
    'spaceship_movement/v_toggle_landing_system',
    'lights_controller/v_lights',
  ],
  contact: [
    'spaceship_radar/v_invoke_ping',
    'spaceship_targeting_advanced/v_target_under_reticle',
    'spaceship_targeting/v_target_pin_selected',
    'spaceship_targeting/v_target_unlock',
  ],
};
const storageKey = 'practice-drill-v1';
const maxActions = 24;
const validId = /^[\w.-]+\/[\w.-]+$/;
const clean = text => text.replace(/\\n/g, ' ').trim();

export function parseDrill(text) {
  if (typeof text !== 'string' || text.length > 8192) throw new Error('Paste a short list of action IDs.');
  const ids = [...new Set(text.split(/\s+/).filter(Boolean))];
  if (!ids.length || ids.length > maxActions) throw new Error('Choose 1 to ' + maxActions + ' different actions.');
  if (!ids.every(id => id.length <= 240 && validId.test(id))) throw new Error('Use one context/action ID per line.');
  return ids;
}

export function practiceCatalog(sheet) {
  const catalog = new Map();
  for (const item of sheet) {
    if (!canLocate(item)) continue;
    for (const row of item.rows) {
      if (!row.context || !row.action || !row.input) continue;
      const id = row.context + '/' + row.action;
      if (!catalog.has(id)) catalog.set(id, {
        id, title: clean(row.label || row.action), context: row.contextLabel || row.context, answers: new Map(),
      });
      const answers = catalog.get(id).answers;
      if (!answers.has(item.id)) answers.set(item.id, { item, gesture: row.gesture || '' });
    }
  }
  // Duplicate game labels are common. Give the pilot enough information to
  // distinguish two actions in the same category before grading an answer.
  const seen = new Map();
  for (const card of catalog.values()) {
    const key = card.context + '/' + card.title;
    if (seen.has(key)) {
      const prior = seen.get(key);
      prior.detail = prior.id;
      card.detail = card.id;
    } else seen.set(key, card);
  }
  return catalog;
}

function shuffled(values) {
  const list = [...values];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function practiceRound(catalog, deck, custom = []) {
  const ids = deck === 'mix' ? shuffled(catalog.keys()).slice(0, 10) : deck === 'custom' ? custom : drills[deck];
  const cards = ids.map(id => catalog.get(id)).filter(Boolean);
  return { cards, missed: [], unavailable: ids.filter(id => !catalog.has(id)), pos: 0 };
}

export function practiceChoices(card, cards, catalog) {
  const correct = card.answers;
  const choices = new Map();
  const add = item => choices.set(item.id, item);
  add(shuffled(correct.values())[0].item);
  // Show only one valid answer in the multiple-choice list. Any alternate
  // physical control or a matching input on the model is also accepted.
  for (const pool of [cards, catalog.values()]) {
    for (const peer of shuffled(pool)) {
      if (choices.size >= 4) break;
      for (const { item } of peer.answers.values()) {
        if (!correct.has(item.id)) { add(item); break; }
      }
    }
    if (choices.size >= 4) break;
  }
  return shuffled(choices.values());
}

export function practiceInput(event, mapped, item, card, origins) {
  if (!card || !item || !canLocate(item) || !mapped || mapped.host === 'unknown') return false;
  if (event.type === 'button') return !!event.pressed;
  if (event.type === 'hat') return !!event.direction;
  // Incidental grip motion while pressing a button must not count as a miss.
  return event.type === 'axis' && [...card.answers.values()].some(answer => answer.item.kind === 'axis')
    && hasAxisTravel(origins, event, 0.3);
}

function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

function button(id, label, click, cls = 'practice-button') {
  const el = node('button', label, cls);
  el.type = 'button';
  if (id) el.id = id;
  el.addEventListener('click', click);
  return el;
}

function getCustom() {
  try { return parseDrill(localStorage.getItem(storageKey)); }
  catch { return []; }
}

function editDrill(catalog, selection, use) {
  const dialog = node('dialog');
  dialog.id = 'practice-dialog';
  dialog.setAttribute('aria-label', 'Edit practice drill');
  const head = node('div', '', 'dialog-head');
  head.append(node('h2', 'Custom drill'), button('', 'Cancel', () => dialog.close(), 'text-button'));
  const form = node('div', '', 'practice-form');
  const search = node('input');
  search.type = 'search';
  search.placeholder = 'Search mapped actions';
  search.setAttribute('aria-label', search.placeholder);
  const results = node('select');
  results.id = 'practice-actions';
  results.setAttribute('aria-label', 'Mapped actions');
  results.size = 5;
  const code = node('textarea');
  code.id = 'practice-code';
  code.maxLength = 8192;
  code.value = selection.join('\n');
  code.spellcheck = false;
  const label = node('label', 'Add up to 24 actions, or paste a shared drill below. Only action IDs are shared.');
  label.htmlFor = code.id;
  const status = node('p');
  status.setAttribute('role', 'status');
  function attempt(fn) {
    try { fn(); } catch (error) { status.textContent = error.message; }
  }
  const add = button('practice-add', 'Add action', () => attempt(() => {
    if (!results.value) return;
    const ids = parseDrill(code.value + '\n' + results.value);
    const duplicate = code.value.split(/\s+/).includes(results.value);
    code.value = ids.join('\n');
    code.scrollTop = code.scrollHeight;
    status.textContent = duplicate ? 'Already in this drill.' : ids.length + ' / ' + maxActions + ' added';
  }));
  function filter() {
    const query = search.value.toLowerCase().trim();
    results.replaceChildren();
    for (const card of catalog.values()) {
      const title = card.title + ' · ' + (card.detail || card.context);
      if ((title + ' ' + card.id).toLowerCase().includes(query)) results.add(new Option(title, card.id));
    }
    results.selectedIndex = results.length ? 0 : -1;
    add.disabled = !results.length;
  }
  search.addEventListener('input', filter);
  results.addEventListener('dblclick', () => add.click());
  code.addEventListener('input', () => { status.textContent = ''; });
  filter();
  const tools = node('div', '', 'practice-tools');
  const copy = button('practice-copy', 'Copy drill', () => attempt(() => {
    code.value = parseDrill(code.value).join('\n');
    code.select();
    status.textContent = 'Press Ctrl+C to copy the selected drill.';
    navigator.clipboard?.writeText(code.value).then(() => {
      status.textContent = 'Drill copied. Paste it into a message to share.';
    }).catch(() => { /* Text stays selected for manual copy. */ });
  }));
  const save = button('practice-use', 'Use drill', () => attempt(() => {
    const ids = parseDrill(code.value);
    try { localStorage.setItem(storageKey, ids.join('\n')); } catch { /* usable for this session */ }
    dialog.close();
    use(ids);
  }), 'practice-button primary');
  tools.append(copy, save);
  form.append(search, results, add, label, code, status, tools);
  dialog.append(head, form);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function createPractice({ panel, context, reveal, exit }) {
  const head = node('div', '', 'sub-head');
  head.append(node('strong', 'Practice'), button('practice-exit', 'Exit practice', exit, 'text-button'));
  const content = node('div', '', 'practice-content');
  const source = node('p', '', 'practice-source');
  const deck = node('select');
  deck.id = 'practice-deck';
  deck.setAttribute('aria-label', 'Practice drill');
  for (const [key, label] of [['landing', 'Landing approach'], ['contact', 'Find a contact'],
    ['mix', 'My bindings · random 10'], ['custom', 'Custom drill']]) deck.add(new Option(label, key));
  const deckTools = node('div', '', 'practice-tools');
  const edit = button('practice-custom', 'Edit drill…', () => {
    const ids = deck.value === 'custom' ? custom : drills[deck.value] || round.cards.map(card => card.id);
    dialog = editDrill(catalog, ids, list => {
      custom = list;
      deck.value = 'custom';
      restart();
    });
  }, 'text-button');
  deckTools.append(deck, edit);
  const step = node('p', '', 'practice-step');
  const title = node('h3');
  title.id = 'practice-title';
  title.setAttribute('aria-live', 'polite');
  const prompt = node('p', '', 'practice-prompt');
  const options = node('div', '', 'practice-options');
  const feedback = node('p');
  feedback.id = 'practice-feedback';
  feedback.setAttribute('role', 'status');
  const skip = node('details');
  const aside = node('p', '', 'practice-note');
  const tools = node('div', '', 'practice-tools practice-bottom');
  const reset = button('practice-reset', 'Restart', () => restart(), 'text-button');
  const next = button('practice-next', 'Show me', advance, 'practice-button primary');
  tools.append(reset, next);
  content.append(source, deckTools, step, title, prompt, options, feedback, skip, aside);
  panel.replaceChildren(head, content, tools);

  let round, catalog, choices, solved, reviewing, dialog, devices;
  let custom = getCustom();
  const origins = new Map();
  deck.addEventListener('change', () => {
    restart();
    if (deck.value === 'custom' && !custom.length) edit.click();
  });

  function caption(item) {
    const device = devices[item.device]?.focus || item.device;
    const raw = item.reportedInput || item.rows[0]?.input || item.key;
    const code = raw.replace(/^button(\d+)$/, 'B$1').replace(/^hat1_/, 'POV ').toUpperCase();
    return device + ' ' + code;
  }

  function restart(missed = null) {
    reviewing = Boolean(missed);
    round = practiceRound(catalog, deck.value, custom);
    if (reviewing) round.cards = missed;
    skip.hidden = !round.unavailable.length;
    skip.open = false;
    skip.replaceChildren(node('summary', round.unavailable.length + ' skipped on this setup'),
      node('p', 'No mapped control found on the displayed devices.'));
    for (const key of round.unavailable) skip.append(node('p', key));
    present();
  }

  function present() {
    const { cards, pos, missed } = round;
    const card = cards[pos];
    solved = false;
    origins.clear();
    reveal(null);
    content.scrollTop = 0;
    options.replaceChildren();
    feedback.textContent = '';
    step.textContent = card ? (reviewing ? 'Review ' : 'Action ') + (pos + 1) + ' / ' + cards.length + ' · ' + (card.detail || card.context) : '';
    if (!cards.length) {
      title.textContent = catalog.size ? 'No mapped actions in this drill' : 'No mapped controls';
      prompt.textContent = catalog.size ? 'Choose another drill or add actions from your layout.' :
        'Open a layout with mapped controls or check the selected controllers.';
      next.textContent = catalog.size ? 'Try my bindings' : 'Back to controls';
      return;
    }
    if (!card) {
      title.textContent = missed.length ? 'Review your controls' : 'All clear';
      prompt.textContent = (cards.length - missed.length) + ' of ' + cards.length + ' correct without a hint this round.';
      for (const problem of missed) options.append(node('p', problem.title + ' · ' + caption(problem.answers.values().next().value.item)));
      next.textContent = missed.length ? 'Practice misses' : 'Practice again';
      return;
    }
    title.textContent = card.title;
    prompt.textContent = context().compatibilityMode ? 'Choose a control below or on the model.' :
      'Use the physical control or select it here.';
    next.textContent = 'Show me';
    choices = practiceChoices(card, cards, catalog);
    for (const item of choices) {
      const answer = button('', '', () => pick(item), 'practice-pick');
      answer.dataset.control = item.id;
      answer.append(node('strong', caption(item)), node('span', item.label));
      options.append(answer);
    }
  }

  function advance() {
    if (!round) return;
    if (!round.cards.length) {
      if (!catalog.size) return exit();
      deck.value = 'mix';
      restart();
    } else if (!round.cards[round.pos]) {
      restart(round.missed.length ? round.missed : null);
    } else if (solved) {
      round.pos++;
      present();
    } else pick(null);
  }

  function pick(item) {
    const card = round?.cards[round.pos];
    if (!card || solved || dialog?.open) return;
    solved = true;
    const hit = card.answers.get(item?.id);
    const answer = hit || card.answers.get(choices.find(choice => card.answers.has(choice.id)).id);
    if (!hit) round.missed.push(card);
    for (const btn of options.children) {
      btn.disabled = true;
      if (card.answers.has(btn.dataset.control)) btn.classList.add('correct');
      else if (btn.dataset.control === item?.id) btn.classList.add('wrong');
    }
    const gesture = answer.gesture && answer.gesture.toLowerCase() !== 'all' ? ' · ' + answer.gesture : '';
    feedback.dataset.result = hit ? 'correct' : 'review';
    feedback.textContent = (hit ? 'Correct. ' : item ? 'Try again later. ' : 'Shown on the model. ') +
      caption(answer.item) + ' · ' + answer.item.label + gesture;
    reveal(answer.item);
    next.textContent = round.pos + 1 < round.cards.length ? 'Next action' : 'See results';
    next.focus({ preventScroll: true });
    content.scrollTop = content.scrollHeight;
  }

  function record(event, mapped, item) {
    if (!round || solved || !item || document.hidden || !document.hasFocus() || dialog?.open) return;
    if (practiceInput(event, mapped, item, round.cards[round.pos], origins)) pick(item);
  }

  function start() {
    const { profile, sheet, controllerSetup, sourceName, compatibilityMode } = context();
    devices = controllerSetup.devices;
    catalog = practiceCatalog(sheet);
    const kind = { starter: 'Starter', active: 'Active', export: 'Saved layout', builtin: 'Game preset' }[profile.source.kind];
    source.textContent = (kind && kind !== 'Active' ? kind + ' · ' : '') + sourceName;
    aside.textContent = 'Checks control location only.' + (compatibilityMode ? ' Compatibility mode uses mouse input.' :
      ' Star Citizen can still receive physical inputs. Practice with the game closed.');
    if (!drills.landing.some(id => catalog.has(id))) deck.value = 'mix';
    restart();
  }

  function stop() {
    dialog?.close();
    round = catalog = choices = null;
    options.replaceChildren();
    origins.clear();
  }
  return { start, stop, pick, record };
}
