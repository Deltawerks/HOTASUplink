import { createRig } from '../rig/index.js';
import { defaultRig, rigForId, rigProfiles } from '../rig/profiles.mjs';
import { isApacheBox, isT16000m, stickFamily } from '../rig/device-identity.mjs';
import { apacheControls, assignApacheInput } from '../rig/apache-box.mjs';
import { duoSignature, pairDuoProfile, pairWindowsSticks } from '../rig/t16000m-routing.mjs';
import { ambiguousSolR, buildSheet, isPedalToeAxis, isWheelAxis, liveHand, physicalInput, showPedals, solRHandHint, starterForRig } from './bindings.mjs';
import { actionNames, canLocate, orderedActions, rigLabels } from './rig-labels.mjs';
import { createMonitor } from './monitor.js';
import { hasAxisTravel, startLiveInput } from './live-input.mjs';
import { addIcons } from './icons.js';
import { createEditSession } from './edit-session.mjs';
import { createGameHandoff } from './game-handoff.mjs';
import { createNextLaunch } from './next-launch.mjs';
import { createUpdateControls } from './app-updates.mjs';
import { createPreflight } from './preflight.mjs';
import { createPractice } from './practice.mjs';
import { createPinnedReference } from './pinned.mjs';

const $ = (id) => document.getElementById(id);
const pages = { rig: 'Controls', sheet: 'Binding sheet', monitor: 'Input monitor' };
const searchAliases = { v_atc_request: 'ATC ask to land landing clearance contact tower' };
const blank = () => ({
  source: { kind: 'blank', name: 'Blank layout' },
  devices: [],
  bindings: [],
  diagnostics: [],
});
const textSizeRange = { min: 80, max: 160, step: 5 };
const defaults = { rigId: defaultRig.id, placement: 'off', apachePlacement: 'off', apacheInputs: {}, flaps: '2', gear: '2', textSize: 100, pedalVisibility: {}, pedalAxesByRig: {} };
let setup = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem('rig-setup') || '{}');
  setup.rigId = rigForId(saved.rigId).id;
  setup.controllerChosen = saved.controllerChosen === true && setup.rigId === saved.rigId;
  setup.welcomeGuideSeen = setup.controllerChosen && saved.welcomeGuideSeen === true;
  if (saved.apacheInputs && typeof saved.apacheInputs === 'object') {
    for (const { key } of apacheControls) {
      const raw = saved.apacheInputs[key];
      if (raw) setup.apacheInputs = assignApacheInput(setup.apacheInputs, key, raw);
    }
  }
  if (saved.duoWindows && typeof saved.duoWindows === 'object') setup.duoWindows = saved.duoWindows;
  for (const rig of rigProfiles) {
    if (rig.devices.pedals && typeof saved.pedalVisibility?.[rig.id] === 'boolean')
      setup.pedalVisibility[rig.id] = saved.pedalVisibility[rig.id];
    else if (Array.isArray(saved.enabledPedalRigs) && saved.enabledPedalRigs.includes(rig.id))
      setup.pedalVisibility[rig.id] = true;
    const savedAxes = saved.pedalAxesByRig?.[rig.id];
    if (!savedAxes || !rig.controlsByDevice.pedals?.some(control => control.needsCapture)) continue;
    const axes = {};
    for (const toe of ['left-toe', 'right-toe']) {
      if (typeof savedAxes[toe] === 'string' && isPedalToeAxis(savedAxes[toe]) && !Object.values(axes).includes(savedAxes[toe]))
        axes[toe] = savedAxes[toe];
    }
    setup.pedalAxesByRig[rig.id] = axes;
  }
  for (const [key, choices] of Object.entries({
    placement: ['left', 'right', 'off'], apachePlacement: ['left', 'right', 'off'],
    flaps: ['2', '3', '4', 'axis'],
    gear: ['2', '3', 'axis'],
  })) {
    if (choices.includes(saved[key])) setup[key] = saved[key];
  }
  for (const key of ['leftWheel', 'rightWheel']) {
    if (isWheelAxis(saved[key])) setup[key] = saved[key];
  }
  if (Number.isInteger(saved.textSize) && saved.textSize >= textSizeRange.min &&
      saved.textSize <= textSizeRange.max && saved.textSize % textSizeRange.step === 0) {
    setup.textSize = saved.textSize;
  }
} catch {
  /* Fall back to the two-stick desk if the saved setup is unreadable. */
}
document.documentElement.style.setProperty('--text-scale', String(setup.textSize / 100));
let controllerSetup = rigForId(setup.rigId);
function modulePlacement() {
  return controllerSetup.devices.apache ? setup.apachePlacement : setup.placement;
}
function boxEnabled() {
  return Boolean(controllerSetup.devices.apache && setup.apachePlacement !== 'off');
}
function pedalsEnabled(data = profile) {
  return showPedals(controllerSetup, setup.pedalVisibility, hardware, data);
}
function currentSheet(source, visiblePedals = pedalsEnabled(source)) {
  return buildSheet(source, controllerSetup.controlsByDevice, { ...setup, pedalsEnabled: visiblePedals,
    pedalAxes: setup.pedalAxesByRig[controllerSetup.id] }, controllerSetup.family);
}
function matchesSetupDevice(device) {
  return (boxEnabled() && isApacheBox(device)) || stickFamily(device) === controllerSetup.family || (pedalsEnabled() && controllerSetup.devices.pedals.matches(device));
}

let profile = blank(),
  livePath = '',
  sourceId = 'active',
  layoutChoice = 'auto',
  autoNotice = '',
  checkedActive = null,
  needsGameFolder = false,
  page = 'rig';
let sheet = [],
  hardware = [],
  selected = null,
  focus = 'all',
  query = '';
let streamStatus = { level: 'info', message: 'Starting Windows input reader' };
let observed = null,
  requestId = 0,
  sourceError = '',
  loading = false,
  rig = null;
let inputFrame = 0, axisTimer = 0, latestAxis = null, lastAxisTime = -Infinity;
let compatibilityMode = false;
let controlById = new Map(), learnedControls = new Map(), slotByHost = new Map();
const heldButtons = new Map();
const wheelPositions = new Map();
let axisIdentifiers = [];
let duoCapture = null;
let identifyBoxPress = null;
const activeInputs = new Set();
const monitor = createMonitor();
const nextLaunch = createNextLaunch({
  bridge: window.viewer,
  isEditing: () => editSession.active,
  async onRestored() {
    if ($('picker').open) $('picker').close();
    await load('active');
  },
});
const handoff = createGameHandoff((id, revision, scope) => window.viewer.verifyLayout(id, revision, scope), nextLaunch);
let reference = false, returnToEdit = null, labelContext = 'flying', buttonLabels = true;
let pinned = false, practicing = false, practiceOrigin = null;
let editedIds = new Set();
try {
  pinned = localStorage.getItem('reference-view') === 'pins';
  if (localStorage.getItem('rig-label-context') === 'all') labelContext = 'all';
  // Earlier builds stored an optional label overlay. Start upgraded profiles
  // in Quick view and remember subsequent explicit view choices.
  buttonLabels = localStorage.getItem('rig-start-view') !== 'desk';
} catch {}
const editSession = createEditSession({
  context: () => ({
    profile, sheet, sourceSheet: () => currentSheet(profile),
    hardware: hardware.filter(matchesSetupDevice),
    sourceId: profile.source.kind === 'starter' ? profile.source.path : sourceId, livePath, loading, sourceName: sourceName(),
    control: sheet.find(item => item.id === selected) || null,
  }),
  redraw: rebuild,
  onMode(open) {
    reference = false;
    returnToEdit = null;
    showWorkspace(open);
    if (open) {
      updatePage('rig');
    } else if (starterChanged()) {
      // Closing the editor can also start a save, layout load or rig switch.
      // Let those actions take priority over deferred plug/unplug changes.
      setTimeout(() => { if (starterChanged()) void load(layoutChoice); }, 0);
    }
  },
  async onSaved(result) {
    await load(result.sourceId, result);
  },
});
// All three tools share the same controller descriptions, paired hands and
// resolved inputs as the binding sheet. None needs a second device reader.
function flightContext() {
  return { sheet, profile, setup, hardware, controllerSetup, sourceName: sourceName(),
    sourceId, sourceError, compatibilityMode, streamStatus, editing: editSession.active };
}
const preflight = createPreflight({ context: flightContext });
const pins = createPinnedReference({
  root: $('pinned-reference'), context: flightContext,
  locate(item) {
    setReferenceView(false);
    selectControl(item.id);
    setFocus(item.device);
    rig?.focusControl(item.device, item.key);
  },
});
const practice = createPractice({
  panel: $('practice-panel'), context: flightContext, exit: () => stopPractice(true),
  reveal(item) {
    if (!practicing) return;
    if (item && canLocate(item)) {
      setFocus(item.device);
      rig?.focusControl(item.device, item.key);
    } else {
      rig?.highlight(null, null);
      setFocus('all');
    }
  },
});

function startPractice() {
  if (practicing || editSession.active || reference || sourceError || loading) return;
  clearAxis();
  practiceOrigin = { focus, selected, observed };
  practicing = true;
  selected = observed = null;
  showWorkspace();
  setRigControls();
  practice.start();
}
function stopPractice(restoreFocus = false) {
  if (!practicing) return;
  clearAxis();
  practicing = false;
  practice.stop();
  showWorkspace();
  setRigControls();
  selected = practiceOrigin.selected;
  observed = practiceOrigin.observed;
  setFocus(focusOptions().some(([id]) => id === practiceOrigin.focus) ? practiceOrigin.focus : 'all');
  practiceOrigin = null;
  refreshSelection();
  if (restoreFocus) $('practice').focus();
}
function setReferenceView(usePins) {
  pinned = usePins;
  try { localStorage.setItem('reference-view', pinned ? 'pins' : 'model'); } catch {}
  clearAxis();
  showWorkspace();
  refreshSelection();
}
window.addEventListener('beforeunload', event => {
  if (editSession.dirty || nextLaunch.writing) {
    event.preventDefault();
    event.returnValue = '';
  }
});

function el(tag, cls, value) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (value !== undefined) n.textContent = value;
  return n;
}
function assignedButton(label, handler, cls) {
  const b = el('button', cls, label);
  b.addEventListener('click', handler);
  return b;
}
function friendlyKey(k) {
  return (k || '')
    .replace(/^button(\d+)$/, 'B$1')
    .replace(/^hat1_/, 'POV ')
    .toUpperCase();
}
function sourceName() {
  if (profile.source.kind === 'active') return 'Active game profile';
  return profile.source.name || 'Blank layout';
}
function codeFor(item) {
  const device = controllerSetup.devices[item.device];
  const name = device?.code || device?.name || 'Saved input';
  return name.toUpperCase() + ' / ' + friendlyKey(item.reportedInput || item.key);
}
function deviceName(id) {
  return controllerSetup.devices[id]?.name || (id === 'unknown' ? 'Other saved inputs' : id);
}
function focusOptions() {
  return [['all', 'All'], ...Object.entries(controllerSetup.devices)
    .filter(([id]) => (id !== 'pedals' || pedalsEnabled()) && (id !== 'apache' || boxEnabled())).map(([id, spec]) => [id, spec.focus])];
}
function renderControllerSetup() {
  $('controller-setup').value = controllerSetup.id;
  $('controller-setup').title = controllerSetup.name;
  $('module-controls').hidden = !(controllerSetup.devices.sem || controllerSetup.devices.apache);
  const moduleName = controllerSetup.devices.apache?.name || 'SEM module';
  $('module-name').textContent = moduleName;
  $('placement').setAttribute('aria-label', moduleName + ' placement');
  $('identify-box').hidden = !boxEnabled();
  $('pedal-controls').hidden = !controllerSetup.devices.pedals;
  if (controllerSetup.devices.pedals) $('pedal-name').textContent = controllerSetup.devices.pedals.name;
  for (const b of document.querySelectorAll('[data-pedals]')) {
    const pressed = (b.dataset.pedals === 'on') === pedalsEnabled();
    b.classList.toggle('selected', pressed);
    b.setAttribute('aria-pressed', String(pressed));
  }
  monitor.setShowSem(Boolean(controllerSetup.devices.sem));
  $('camera-focus').replaceChildren(...focusOptions().map(([id, name]) => {
    const button = assignedButton(name, () => setFocus(id));
    button.dataset.focus = id;
    button.classList.toggle('selected', id === focus);
    button.setAttribute('aria-pressed', String(id === focus));
    return button;
  }));
}
function syncPedalView() {
  if (!controllerSetup.devices.pedals) return;
  const enabled = pedalsEnabled();
  if (!enabled && focus === 'pedals') setFocus('all');
  rig?.setPedals(enabled);
  renderControllerSetup();
}
function rememberSetup() {
  try {
    localStorage.setItem('rig-setup', JSON.stringify(setup));
  } catch {}
}
function showWorkspace(editing = editSession.active) {
  const onBoard = reference && pinned;
  $('rig-page').classList.toggle('reference-mode', reference);
  $('rig-page').classList.toggle('practice-mode', practicing);
  $('rig-page').classList.toggle('pinned-mode', onBoard);
  $('rig-heading').textContent = practicing ? 'Practice' : reference ? 'Reference sheet' : 'Desk view';
  $('practice-panel').hidden = !practicing;
  $('practice').hidden = $('preflight').hidden = practicing || editing || reference;
  $('reference-views').hidden = !reference;
  $('reference-pins').setAttribute('aria-pressed', String(pinned));
  $('reference-model').setAttribute('aria-pressed', String(!pinned));
  $('pinned-reference').hidden = !onBoard;
  rig?.setVisible(page === 'rig' && !onBoard);
  if (onBoard) pins.render();
  $('button-labels').setAttribute('aria-pressed', String(buttonLabels && !reference));
  $('reference-layout').setAttribute('aria-pressed', String(reference));
  $('reference-layout').textContent = reference ? (editing ? 'Back to editing' : 'Back to desk') : 'Reference sheet';
  $('reference-layout').title = reference ? 'Leave reference sheet' : 'Read-only reference sheet';
  $('edit-layout').hidden = reference || practicing;
  $('bindings-panel').hidden = reference || editing || practicing;
  $('layout-editor').hidden = reference || !editing;
  $('mode-status').textContent = practicing ? 'Practice' : onBoard ? 'Pinned actions' :
    reference ? 'Reference sheet' : editing ? 'Editing layout' : 'Viewing layout';
}
function toggleReference() {
  if (editSession.saving) return;
  clearAxis();
  if (!reference && editSession.active) {
    editSession.cancelCapture();
    returnToEdit = { selected, focus, observed };
  }
  reference = !reference;
  showWorkspace();
  if (!reference && returnToEdit) {
    const previous = returnToEdit;
    returnToEdit = null;
    selected = previous.selected;
    observed = previous.observed;
    if (focus !== previous.focus) setFocus(previous.focus);
    const control = sheet.find(item => item.id === selected);
    rig?.highlight(control?.device, control?.key);
  }
  if (!reference) renderBindings();
  renderDetails();
  labelRig();
}
function setNotice() {
  const currentHost = hardware.find((d) => /\bSEM\b/i.test(d.name));
  const previousHost = profile.devices.find((d) => /\bSEM\b/i.test(d.product));
  const liveSide =
    currentHost &&
    (/\b(?:R|RH|right)\b/i.test(currentHost.name)
      ? 'right'
      : /\b(?:L|LH|left)\b/i.test(currentHost.name)
        ? 'left'
        : null);
  let text = '';
  let level = 'info';
  const missing = sourceId === 'active' && profile.source.missing;
  const unidentifiedHardware = controllerSetup.family === 'thrustmaster' &&
    hardware.some(d => d.readable !== false && isT16000m(d) && liveHand(d, controllerSetup.family) === 'unknown');
  if (sourceError) {
    text = sourceError;
    level = 'error';
  } else if (missing === 'game-data') {
    text = 'Choose your Star Citizen LIVE folder to load your bindings.';
  } else if (missing === 'active-profile') {
    text = 'This installation has no saved active profile. Save a binding in Star Citizen, then reload the profile here.';
  } else if (needsDuoHands()) {
    text = 'These T.16000M sticks share a product name. Match the game slots to your hands to see their bindings.';
  } else if (autoNotice) {
    text = autoNotice;
  } else if (profile.source.kind === 'starter' && !profile.source.canSave) {
    text = 'Choose your Star Citizen LIVE folder to save this starter as a game layout.';
  } else if (profile.diagnostics?.some((d) => /unavailable|failed|could not/i.test(d))) {
    text = 'Some game data could not be read. See Profile details.';
    level = 'warning';
  } else if (unidentifiedHardware) {
    text = 'Identify the connected T.16000M sticks to see live button presses on the models.';
  } else if (controllerSetup.devices.sem && liveSide && ['left', 'right'].includes(previousHost?.device) && previousHost.device !== liveSide) {
    text = `Saved SEM bindings use the ${previousHost.device} stick. Windows sees the SEM on the ${liveSide} stick.`;
    if (currentHost.readable !== false) text += ' Live input is available in Input monitor.';
  }
  if (!sourceError && controllerSetup.family === 'sol-r' && hardware.some(d => ambiguousSolR(d, hardware))) {
    text = [solRHandHint, text].filter(Boolean).join(' ');
    level = 'warning';
  }
  const notice = $('notice');
  notice.dataset.level = level;
  $('notice-message').textContent = text;
  $('notice-folder').hidden = !missing && !needsGameFolder && !(profile.source.kind === 'starter' && !profile.source.canSave);
  $('notice-active').hidden = !autoNotice || !checkedActive || checkedActive.missing || !!sourceError;
  $('match-saved-sticks').hidden = !needsDuoHands() || !!sourceError;
  $('notice-duo').hidden = !(needsDuoHands() || unidentifiedHardware) || !!sourceError;
  notice.hidden = !text;
}
function rebuild() {
  // The draft can declare new slots. Keep it on the same visible devices as
  // the underlying layout and the desk, including when USB devices change.
  sheet = currentSheet(editSession.draft || profile, pedalsEnabled());
  controlById = new Map(sheet.map(item => [item.id, item]));
  slotByHost = new Map();
  for (const device of (editSession.draft || profile).devices) {
    if (!matchesSetupDevice(device)) continue;
    slotByHost.set(device.device, slotByHost.has(device.device) ? null : device.slot);
  }
  learnedControls = new Map();
  for (const item of sheet) for (const row of item.rows) {
    if (!row.physicalKey) continue;
    const id = row.slot + '/' + row.input;
    // Multiple physical controls claiming the same route are ambiguous.
    if (learnedControls.has(id) && learnedControls.get(id) !== item) learnedControls.set(id, null);
    else learnedControls.set(id, item);
  }
  syncHeldControls();
  editedIds = editSession.stagedControlIds;
  setRigControls();
  if (!sheet.some((c) => c.id === selected)) selected = null;
  for (const b of document.querySelectorAll('[data-place]')) {
    b.classList.toggle('selected', b.dataset.place === modulePlacement());
    b.setAttribute('aria-pressed', String(b.dataset.place === modulePlacement()));
  }
  const semFocus = document.querySelector('[data-focus="sem"]');
  if (semFocus) semFocus.disabled = setup.placement === 'off';
  if (setup.placement === 'off' && focus === 'sem') setFocus('all');
  drawTools();
  renderBindings();
  renderDetails();
  labelRig();
  setNotice();
  monitor.setProfile(profile);
  if (reference && pinned) pins.render();
  if (preflight.active) preflight.refresh();
}
function labelRig() {
  if (practicing || (reference && pinned)) {
    $('button-labels-empty').hidden = true;
    rig?.setLabels([]);
    return;
  }
  const compact = buttonLabels && !reference;
  const items = rigLabels(sheet, focus, selected, {
    reference, compact, placement: modulePlacement(), context: labelContext, editing: editSession.active && !reference, editedIds,
  });
  $('button-labels-empty').hidden = !compact || items.length > 0 || loading || !sheet.length || !!sourceError;
  $('use-automatic').hidden = layoutChoice === 'auto' || focus !== 'all' || editSession.active;
  rig?.setLabels(items);
}
function setRigControls() {
  rig?.setControls(sheet.map(item => ({ ...item, rows: practicing ? [] : orderedActions(item, labelContext) })));
}
function setFocus(unit) {
  const current = sheet.find(control => control.id === selected);
  if (unit !== 'all' && current?.device !== unit) {
    selected = null;
    rig?.highlight(null, null);
  }
  focus = unit;
  rig?.focus(unit);
  labelRig();
  drawTools();
  renderBindings();
  renderDetails();
  for (const b of document.querySelectorAll('[data-focus]')) {
    b.classList.toggle('selected', b.dataset.focus === focus);
    b.setAttribute('aria-pressed', String(b.dataset.focus === focus));
  }
}
function updatePage(next) {
  if (next !== 'rig') stopPractice();
  if (next !== 'rig') editSession.cancelCapture();
  const wasMonitor = page === 'monitor';
  page = next;
  $('page-title').textContent = pages[page];
  document.title = 'HOTAS Uplink · ' + pages[page];
  for (const p of Object.keys(pages)) $(p + '-page').hidden = p !== page;
  for (const b of document.querySelectorAll('[data-page]')) {
    const on = b.dataset.page === page;
    b.classList.toggle('active', on);
    b.setAttribute('aria-current', on ? 'page' : 'false');
  }
  rig?.setVisible(page === 'rig' && !(reference && pinned));
  monitor.setVisible(page === 'monitor' && !document.hidden);
  if (wasMonitor && page !== 'monitor' && latestAxis) {
    if (editSession.active && !reference) clearAxis();
    else flushAxis();
  }
  if (page === 'sheet' || page === 'rig') renderBindings();
  if (page === 'rig') refreshSelection();
}

function refreshSelection() {
  if (practicing) return;
  const item = controlById.get(selected);
  rig?.highlight(item?.device, item?.key);
  labelRig();
  renderDetails();
}
function drawTools() {
  for (const [id, label] of [
    ['directory-tools', 'Search bindings'],
    ['sheet-tools', 'Search binding sheet'],
  ]) {
    const host = $(id);
    host.replaceChildren();
    const wrap = el('label', 'searchbox'),
      magnify = el('i');
    magnify.dataset.icon = 'search';
    const input = el('input');
    input.type = 'search';
    input.placeholder = 'Search controls or actions';
    input.setAttribute('aria-label', label);
    input.value = query;
    input.addEventListener('input', () => {
      query = input.value;
      for (const other of document.querySelectorAll('.searchbox input'))
        if (other !== input) other.value = query;
      renderBindings();
    });
    wrap.append(magnify, input);
    host.append(wrap);
    const chips = el('div', 'filter-tabs');
    for (const [key, name] of focusOptions()) {
      if (key === 'sem' && setup.placement === 'off') continue;
      const btn = assignedButton(name, () => setFocus(key));
      btn.classList.toggle('selected', key === focus);
      btn.setAttribute('aria-pressed', String(key === focus));
      chips.append(btn);
    }
    host.append(chips);
    addIcons(host);
  }
}
function matches(item) {
  if (focus !== 'all' && item.device !== focus) return false;
  if (!query.trim()) return true;
  const text = [
    item.key,
    item.label,
    item.group,
    item.productName,
    deviceName(item.device),
    friendlyKey(item.reportedInput || item.key),
    ...item.rows.flatMap((r) => [
      r.action,
      r.label,
      r.context,
      r.contextLabel,
      r.gesture,
      searchAliases[r.action],
    ]),
  ]
    .join(' ')
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((token) => text.includes(token));
}
function makeRow(item, isSheet) {
  const b = assignedButton(
    '',
    () => {
      selectControl(item.id);
      if (isSheet) updatePage('rig');
    },
    isSheet ? 'sheet-row' : 'binding-row',
  );
  b.dataset.control = item.id;
  b.classList.toggle('chosen', item.id === selected);
  b.classList.toggle('pressed', activeInputs.has(item.id));
  const line = el('div', 'label-line');
  line.append(el('strong', 'row-name', item.label), el('span', 'physical', friendlyKey(item.reportedInput || item.key)));
  b.append(line);
  const names = actionNames(item, labelContext);
  if (isSheet) {
    for (const value of names) b.append(el('span', 'action-name', value));
  } else if (names.length) {
    const a = el('span', 'action-name', names[0]);
    if (names.length > 1) a.append(el('span', 'overflow', '+' + (names.length - 1)));
    b.append(a);
  }
  if (!names.length)
    b.append(
      el('span', 'action-name empty', item.needsCapture ? 'Input number unverified' : 'Unassigned'),
    );
  return b;
}
function renderBindings() {
  const visible = sheet.filter(matches);
  $('binding-total').textContent =
    String(visible.reduce((total, item) => total + item.rows.length, 0)) + ' binds';
  const dir = $('directory-list'),
    grid = $('sheet-grid');
  const buildList = page === 'rig' && !$('bindings-panel').hidden,
    buildGrid = page === 'sheet';
  if (!buildList && !buildGrid) return;
  const target = buildList ? dir : grid;
  const scroll = target.scrollTop;
  const fragment = document.createDocumentFragment();
  for (const device of [...new Set(visible.map((c) => c.device))]) {
    const items = visible.filter((c) => c.device === device);
    let box = fragment;
    if (buildGrid) {
      box = el('section', 'sheet-card');
      const head = el('div', 'sub-head');
      head.append(
        el('h2', '', deviceName(device)),
        el('span', 'count', String(items.length)),
      );
      box.append(head);
      fragment.append(box);
    }
    let group = '';
    for (const item of items) {
      const next = item.group === 'unmapped' && item.slot
        ? ['JS' + item.slot, item.productName].filter(Boolean).join(' · ')
        : item.group || 'Controls';
      if (next !== group) {
        group = next;
        box.append(
          el(
            'div',
            'group-name',
            buildGrid ? group : deviceName(device) + ' / ' + group,
          ),
        );
      }
      box.append(makeRow(item, buildGrid));
    }
  }
  if (!visible.length)
    fragment.append(
      el(
        'p',
        'blank-message',
        loading ? 'Reading the local profile…' : 'No controls match this search.',
      ),
    );
  target.replaceChildren(fragment);
  target.scrollTop = scroll;
}
function selectControl(id, source = 'ui', activity = null) {
  const item = controlById.get(id);
  if (!item) return;
  if (editSession.active && !reference && !editSession.acceptControl(id, source)) return;
  if (activity) observed = activity;
  const previous = selected;
  selected = id;
  if (document.hidden || page === 'monitor') return;
  if (page === 'rig') {
    rig?.highlight(item.device, item.key);
    renderDetails();
    if (previous !== id) labelRig();
  }
  if (previous !== id) {
    markControl(previous, 'chosen', false);
    markControl(id, 'chosen', true);
  }
}
function renderDetails() {
  if (reference) return;
  editSession.render();
  const item = sheet.find((c) => c.id === selected),
    target = $('control-detail');
  target.replaceChildren();
  $('inspect-code').textContent = item ? codeFor(item) : '';
  $('locate').disabled =
    !rig || !item || !canLocate(item);
  if (!item) {
    target.append(el('p', 'plain-detail', 'Press a control or select one on the model to see its assignments.'));
    return;
  }
  const grid = el('div', 'detail-content'),
    title = el('div'),
    list = el('div', 'detail-items');
  title.append(
    el('span', 'small-label', deviceName(item.device)),
    el('h3', '', item.label),
  );
  const saved = [...new Set(item.rows.map((r) => 'JS' + r.slot + ' / ' + friendlyKey(r.input)))];
  if (saved.length) title.append(el('p', '', (editSession.draft ? 'Layout · ' : 'Saved · ') + saved.join(', ')));
  if (observed?.id === item.id) title.append(el('p', '', 'Observed · ' + observed.raw));
  if (!item.rows.length)
    list.append(
      el(
        'div',
        'detail-action muted',
        item.suggestedAction
          ? 'This starter suggests ' + item.suggestedAction + '. Identify the footplate in Settings → Toe brake axes to bind it.'
          : item.needsCapture
          ? 'The physical position is configured. Its reported input still needs verification.'
          : 'Unassigned',
      ),
    );
  for (const r of orderedActions(item, labelContext)) {
    const action = el('div', 'detail-action', r.label);
    action.append(
      el(
        'small',
        '',
        [r.contextLabel, r.gesture, r.origin === 'draft' ? 'Staged binding' : r.origin === 'default' ? 'Game default' :
          profile.source.kind === 'starter' ? 'Uplink starter binding' : profile.source.kind === 'builtin' ? 'Game preset binding' : 'Saved binding']
          .filter(Boolean)
          .join(' · '),
      ),
    );
    list.append(action);
  }
  grid.append(title, list);
  target.append(grid);
}
function starterChanged() {
  return !loading && !sourceError && !editSession.active && profile.source.kind === 'starter' &&
    profile.source.path !== starterForRig(controllerSetup, setup.pedalVisibility, hardware);
}
async function readLayout(id) {
  const rig = controllerSetup;
  if (id !== rig.starterLayout || !rig.devices.pedals) return window.viewer.profile(id);
  const token = requestId;
  const variant = () => starterForRig(rig, setup.pedalVisibility, hardware);
  let requested, data;
  do {
    requested = variant();
    const axes = requested === rig.starterLayout ? undefined : setup.pedalAxesByRig[rig.id];
    data = await window.viewer.profile(requested, axes);
    // Windows can report a connection change while the starter is loading.
  } while (token === requestId && requested !== variant());
  return data;
}
async function automaticLayout() {
  const { gamePreset, starterLayout } = controllerSetup;
  const hasMappedControls = data => currentSheet(data).some(control =>
    (control.device === 'left' || control.device === 'right' ||
      (controllerSetup.family === 'sol-r' && control.device === 'pedals')) && canLocate(control) && control.rows.length);
  let reason;
  let activeSource = null;
  let needsFolder = false;
  try {
    const active = await window.viewer.profile('active');
    const paired = controllerSetup.family === 'thrustmaster' ? pairDuoProfile(active, savedDuoHands('active')) : active;
    const unpaired = paired.devices.filter(d => controllerSetup.family === 'thrustmaster' && isT16000m(d) && d.device === 'unknown');
    if (hasMappedControls(paired) || paired.bindings.some(row => unpaired.some(d => d.slot === row.slot))) {
      return { id: 'active', data: active };
    }
    activeSource = active.source;
    needsFolder = Boolean(active.source.missing);
    reason = active.source.missing === 'game-data' ? 'Choose your LIVE folder to see your game bindings.' :
      active.source.missing ? 'No active game profile was found in this installation.' :
        'Your active profile has no mapped controls on these devices.';
  } catch (error) {
    reason = 'Could not read your active profile. ' + error.message;
    needsFolder = true;
  }
  if (gamePreset) {
    try {
      if ((await window.viewer.sources()).some(source => source.id === gamePreset)) {
        const data = await window.viewer.profile(gamePreset);
        if (hasMappedControls(data)) return { id: gamePreset, data, notice: 'Showing a Star Citizen preset. ' + reason, needsFolder, activeSource };
      }
    } catch {
      // The installed preset may have disappeared during a game update. The packaged starter is still available.
    }
  }
  return { id: starterLayout, data: await readLayout(starterLayout),
    notice: 'Showing the HOTAS Uplink starter. ' + reason, needsFolder, activeSource };
}
async function load(choice, justSaved = null) {
  if (editSession.active && !(await editSession.requestClose())) return;
  stopPractice();
  const token = ++requestId;
  loading = true;
  handoff.show(null);
  sourceError = '';
  $('profile-name').textContent = 'Loading layout…';
  $('refresh').disabled = true;
  $('edit-layout').disabled = true;
  $('practice').disabled = $('preflight').disabled = true;
  try {
    const result = choice === 'auto' ? await automaticLayout() :
      { id: choice, data: choice === 'blank' ? blank() : await readLayout(choice) };
    if (token !== requestId) return;
    sourceId = result.id;
    profile = controllerSetup.family === 'thrustmaster'
      ? pairDuoProfile(result.data, savedDuoHands(sourceId)) : result.data;
    layoutChoice = choice;
    autoNotice = result.notice || '';
    checkedActive = result.activeSource || null;
    needsGameFolder = Boolean(result.needsFolder);
    observed = null;
    // Previous builds also stored "active" after automatic loads.
    try { localStorage.setItem(layoutPreferenceKey(), choice === 'active' ? 'manual:active' : choice); } catch {}
  } catch (error) {
    if (token !== requestId) return;
    sourceError = 'Could not load layout. ' + error.message;
  }
  if (token !== requestId) return;
  loading = false;
  $('practice').disabled = Boolean(sourceError);
  $('preflight').disabled = false;
  $('refresh').disabled = false;
  $('profile-name').textContent = sourceName();
  $('game-context').textContent = ({ builtin: 'STAR CITIZEN / GAME PRESET', starter: 'HOTAS UPLINK / STARTER',
    export: 'STAR CITIZEN / SAVED LAYOUT', blank: 'STAR CITIZEN / LAYOUT' })[profile.source.kind] || 'STAR CITIZEN / LIVE';
  $('source').title = 'Choose layout · ' + sourceName();
  $('source-status').textContent = profile.source.build
    ? 'Star Citizen ' + profile.source.build
    : 'Local layout';
  syncPedalView();
  rebuild();
  showLayoutHandoff(justSaved);
  return !sourceError;
}
function showLayoutHandoff(justSaved = null) {
  if (sourceError || !(sourceId.startsWith('export:') || sourceId.startsWith('builtin:'))) return;
  const saved = justSaved || { sourceId, revision: profile.source.revision, name: sourceName() };
  handoff.show({ ...saved, setupName: controllerSetup.shortName || controllerSetup.name,
    scope: { family: controllerSetup.family, pedals: pedalsEnabled(), apache: boxEnabled(),
      ...(controllerSetup.family === 'thrustmaster' ? { sourceHands: savedDuoHands(sourceId), activeHands: savedDuoHands('active') } : {}) } }, Boolean(justSaved));
}
function layoutPreferenceKey() {
  return 'layout-source/' + livePath.toLowerCase() + '/' + controllerSetup.id;
}
function duoHandsKey(id) {
  return 't16000m-slots/' + livePath.toLowerCase() + '/' + id.toLowerCase();
}
function savedDuoHands(id) {
  try { return JSON.parse(localStorage.getItem(duoHandsKey(id))); } catch { return null; }
}
function needsDuoHands() {
  return controllerSetup.family === 'thrustmaster' && profile.devices.some(d => isT16000m(d) && d.device === 'unknown');
}
async function loadControllerLayout() {
  const request = requestId;
  let id = 'auto';
  try { id = localStorage.getItem(layoutPreferenceKey()) || id; } catch {}
  if (id === 'active') id = 'auto';
  else if (id === 'manual:active') id = 'active';
  // A named export can be renamed or removed in Star Citizen between sessions.
  if (!['auto', 'active', 'blank', controllerSetup.starterLayout].includes(id)) {
    try {
      if (!(await window.viewer.sources()).some(source => source.id === id)) id = 'auto';
    } catch { /* Try the remembered layout directly if listing the folder failed. */ }
  }
  if (request === requestId) await load(id);
}
function openDialog(title, className = '') {
  axisIdentifiers = [];
  duoCapture = null;
  identifyBoxPress = null;
  $('picker').className = className;
  $('dialog-title').textContent = title;
  const content = $('dialog-content');
  content.replaceChildren();
  if (!$('picker').open) $('picker').showModal();
  return content;
}
function section(parent, title) {
  const s = el('section', 'dialog-section');
  s.append(el('h3', '', title));
  parent.append(s);
  return s;
}
function duoSlotFields(root, id, data) {
  const area = section(root, id === 'active' ? 'Active game profile' : 'Saved layout');
  const records = data.devices.filter(isT16000m);
  if (!records.length) {
    area.append(el('p', 'dialog-note', 'No T.16000M joystick slots were found in this profile.'));
    return null;
  }
  const paired = pairDuoProfile(data, savedDuoHands(id));
  const controls = {};
  for (const hand of ['left', 'right']) {
    const label = el('label', 'monitor-host-label', hand === 'left' ? 'Left stick' : 'Right stick');
    const select = el('select', 'monitor-host-select');
    select.setAttribute('aria-label', label.textContent);
    const fixed = records.find(d => d.device === hand);
    select.add(new Option('Choose game slot', ''));
    for (const d of records.filter(d => fixed ? d === fixed : d.device === 'unknown')) {
      const actions = data.bindings.filter(row => row.slot === d.slot && row.origin === 'profile');
      const examples = [...new Set(actions.map(row => row.label))].slice(0, 2).join(', ');
      select.add(new Option('JS' + d.slot + (examples ? ' · ' + examples : ''), String(d.slot)));
    }
    select.value = String(paired.devices.find(d => isT16000m(d) && d.device === hand)?.slot || '');
    select.disabled = Boolean(fixed) || select.length === 1;
    controls[hand] = select;
    label.append(select);
    area.append(label);
  }
  return () => {
    const left = Number(controls.left.value) || null;
    const right = Number(controls.right.value) || null;
    if (left && left === right) throw new Error('Choose different game slots for the left and right sticks.');
    return [duoHandsKey(id), JSON.stringify({ signature: duoSignature(records), left, right })];
  };
}
async function openDuoSettings(layoutId = null) {
  stopPractice();
  if (editSession.active && !(await editSession.requestClose())) return;
  const root = openDialog('Identify T.16000M sticks', 'settings-dialog');
  const loadingNote = el('p', 'dialog-note', 'Reading joystick slots…');
  root.append(loadingNote);
  const matchingLayout = typeof layoutId === 'string';
  const ids = matchingLayout ? [layoutId] : sourceId.startsWith('export:') ? ['active', sourceId] : ['active'];
  const sources = await Promise.allSettled(ids.map(id => window.viewer.inspectProfile(id)));
  if (!loadingNote.isConnected || !$('picker').open) return;
  loadingNote.textContent = 'Match each hand to its saved Star Citizen joystick slot. You can do this with the sticks disconnected.';
  const fields = [];
  sources.forEach((source, i) => {
    if (source.status === 'fulfilled') {
      const read = duoSlotFields(root, ids[i], source.value);
      if (read) fields.push(read);
    } else root.append(el('p', 'dialog-note', 'Could not read the joystick slots for ' + ids[i] + '.'));
  });
  const windows = { ...setup.duoWindows };
  if (!matchingLayout) addLiveStickFields(root, windows);
  const error = el('p', 'dialog-note');
  error.setAttribute('role', 'alert');
  root.append(error, assignedButton('Save stick assignments', async () => {
    try {
      const settings = fields.map(read => read());
      for (const [key, value] of settings) localStorage.setItem(key, value);
    } catch (e) { error.textContent = e.message; return; }
    setup.duoWindows = windows;
    rememberSetup();
    duoCapture = null;
    $('picker').close();
    receiveDevices(hardware);
    await load(layoutChoice);
  }));
}
function addLiveStickFields(root, windows) {
  const area = section(root, 'Live input');
  area.append(el('p', 'dialog-note', 'Identify each connected stick to highlight its controls as you use them.'));
  const buttons = {};
  let listening = null;
  const message = el('p', 'dialog-note');
  message.setAttribute('role', 'status');
  function refresh() {
    const sticks = hardware.filter(d => isT16000m(d) && d.readable !== false);
    for (const hand of ['left', 'right']) {
      const button = buttons[hand];
      button.disabled = !sticks.length;
      button.textContent = 'Identify ' + hand + ' stick' +
        (sticks.some(d => d.id === windows[hand]) ? ' · connected' : windows[hand] ? ' · disconnected' : '');
    }
    message.textContent = !sticks.length ? 'Connect a T.16000M to identify it.' :
      listening ? 'Press a button on the ' + listening + ' stick.' : '';
  }
  for (const hand of ['left', 'right']) {
    buttons[hand] = assignedButton('', () => { listening = listening === hand ? null : hand; refresh(); });
    area.append(buttons[hand]);
  }
  area.append(message);
  duoCapture = { refresh, cancel() { listening = null; refresh(); }, press(id) {
    if (!listening || !hardware.some(d => d.id === id && isT16000m(d) && d.readable !== false)) return;
    const other = listening === 'left' ? 'right' : 'left';
    if (windows[other] === id) delete windows[other];
    windows[listening] = id;
    listening = null;
    refresh();
  } };
  refresh();
}
$('identify-box').onclick = () => {
  const root = openDialog('Identify Apache buttons', 'settings-dialog');
  const area = section(root, 'MFD button numbers');
  area.append(el('p', 'dialog-note', 'Choose a control and press it on the box, or enter its Windows button number. Changes update the diagram on this PC.'));
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Physical control');
  for (const c of apacheControls) select.add(new Option(c.label, c.key));
  const current = controlById.get(selected);
  if (current?.device === 'apache') select.value = current.key;
  const number = document.createElement('input');
  number.type = 'number'; number.min = '1'; number.max = '128';
  number.setAttribute('aria-label', 'Windows button number');
  const status = el('p', 'dialog-note');
  status.setAttribute('role', 'status');
  select.onchange = () => {
    number.value = (setup.apacheInputs[select.value] || select.value).slice(6);
    status.textContent = '';
  };
  select.onchange();
  identifyBoxPress = value => { number.value = value; status.textContent = 'MFD reported B' + value + '.'; };
  area.append(select, number, assignedButton('Save button number', () => {
    if (!number.value || !number.reportValidity()) return;
    setup.apacheInputs = assignApacheInput(setup.apacheInputs, select.value, 'button' + number.valueAsNumber);
    rememberSetup();
    rebuild();
    status.textContent = select.selectedOptions[0].text + ' uses B' + number.value + '.';
  }), status);
};
async function chooseSource(personalOnly = false) {
  const host = openDialog(personalOnly ? 'Load game bindings' : 'Choose layout');
  const personal = section(host, 'Your Star Citizen bindings');
  const location = el('p', 'dialog-note', livePath);
  const folder = assignedButton('Choose LIVE or Mappings folder…', () => chooseInstallation(personalOnly), 'text-button');
  personal.append(location, folder);
  const progress = el('p', 'dialog-note', 'Looking for saved bindings…');
  progress.setAttribute('role', 'status');
  personal.append(progress);

  function option(parent, id, name, label) {
    const b = assignedButton(name, async () => {
      $('picker').close();
      if (await load(id) && (id === 'active' || id.startsWith('export:')) && needsDuoHands()) {
        await openDuoSettings(id);
      }
    }, 'source-option');
    b.title = name;
    b.append(el('small', '', id === layoutChoice ? 'Selected' : id === sourceId ? 'Viewing' : label));
    parent.append(b);
  }
  let sources = [];
  let readError = false;
  try {
    sources = await window.viewer.sources(personalOnly);
  } catch (error) {
    readError = true;
    progress.textContent = 'Could not list saved bindings. ' + error.message;
  }
  if (!progress.isConnected || !$('picker').open) return;
  if (!readError) {
    progress.remove();
    if (sources.some(s => s.kind === 'active')) {
      option(personal, 'active', 'Active game profile', 'Current in-game bindings');
    } else {
      personal.append(el('p', 'dialog-note', 'No active profile found in this installation.'));
    }
    const exports = sources.filter(s => s.kind === 'export');
    const saved = section(host, 'Saved layouts · Controls/Mappings');
    if (!exports.length) saved.append(el('p', 'dialog-note', 'No exported XML layouts found in this folder.'));
    for (const s of exports) option(saved, s.id, s.name, new Date(s.modifiedAt).toLocaleDateString());
  }
  if (personalOnly) return;
  const current = section(host, 'Other layouts');
  option(current, 'auto', 'Automatic for these controllers', 'Recommended');
  option(current, 'blank', 'New blank layout', 'Empty');
  for (const [kind, title] of [['builtin', 'Game presets'], ['starter', 'HOTAS Uplink starters']]) {
    const list = sources.filter(s => s.kind === kind && (kind === 'starter'
      ? s.id === controllerSetup.starterLayout : s.manufacturer?.toLowerCase() === controllerSetup.family));
    if (list.length) {
      const group = section(host, title);
      for (const s of list) option(group, s.id, s.name, s.manufacturer);
    }
  }
  nextLaunch.addRestoreOption(section(host, 'Binding backup'));
}
async function chooseInstallation(personalOnly = false) {
  const fromPicker = $('picker').open;
  if (fromPicker) $('picker').close();
  if (!(await editSession.requestClose())) return;
  try {
    const changed = await window.viewer.chooseInstall();
    if (!changed) {
      if (fromPicker) await chooseSource(personalOnly === true);
      return;
    }
    if (changed !== livePath) {
      profile = blank();
      sourceId = 'active';
      observed = null;
    }
    livePath = changed;
    await loadControllerLayout();
    if (fromPicker) await chooseSource(personalOnly === true);
  } catch (error) {
    sourceError = error.message;
    setNotice();
  }
}
const addUpdateControls = createUpdateControls(window.viewer, () => {
  if (editSession.saving || nextLaunch.writing) return 'Wait for the binding file to finish saving before restarting.';
  if (editSession.dirty) return 'Save or discard your staged layout changes before restarting.';
  return '';
}, () => $('picker').close());

function openSettings() {
  const root = openDialog('Settings', 'settings-dialog');
  const appearance = section(root, 'Appearance');
  const heading = el('div', 'text-size-heading');
  const label = el('label', '', 'Text size');
  const value = el('output');
  const slider = el('input');
  slider.type = 'range';
  slider.id = 'text-size';
  label.htmlFor = slider.id;
  value.htmlFor.add(slider.id);
  value.setAttribute('aria-hidden', 'true');
  Object.assign(slider, textSizeRange);
  const describeValue = () => {
    value.value = slider.value + '%';
    slider.setAttribute('aria-valuetext', value.value);
  };
  function previewSize() {
    setup.textSize = slider.valueAsNumber;
    document.documentElement.style.setProperty('--text-scale', String(setup.textSize / 100));
    describeValue();
    rig?.refreshTextLayout();
  }
  slider.value = setup.textSize;
  describeValue();
  slider.oninput = previewSize;
  slider.onchange = rememberSetup;
  const reset = assignedButton('Reset to 100%', () => {
    slider.value = defaults.textSize;
    previewSize();
    rememberSetup();
  }, 'text-button');
  const hint = el('p', 'dialog-note', 'Includes Quick view labels.');
  hint.id = 'text-size-hint';
  slider.setAttribute('aria-describedby', hint.id);
  const notes = el('div', 'text-size-notes');
  notes.append(hint, reset);
  heading.append(label, value);
  appearance.append(heading, slider, notes);
  if (controllerSetup.devices.sem) addVkbSettings(root);
  if (controllerSetup.family === 'thrustmaster') {
    section(root, 'Thrustmaster sticks').append(assignedButton('Identify sticks…', openDuoSettings, 'text-button'));
  }
  if (pedalsEnabled() && controllerSetup.controlsByDevice.pedals.some(c => c.needsCapture)) addAxisSettings(root, 'pedals');
  addUpdateControls(section(root, 'App updates'));
  const about = section(root, 'About HOTAS Uplink');
  about.append(
    el('p', '', 'DeltaWerks made HOTAS Uplink to help Star Citizen players see and edit their joystick bindings. The 3D models are visual references for the controls on your desk.'),
    el('p', 'dialog-note', 'This community project is independent of Cloud Imperium Games, Roberts Space Industries, and the controller manufacturers.'),
  );
}
function addVkbSettings(root) {
  const area = section(root, 'SEM lever positions');
  area.append(
    el(
      'p',
      'dialog-note',
      'Match the detents installed on your SEM. Both levers keep their assignments across dial positions.',
    ),
  );
  for (const [key, label, choices] of [
    ['flaps', 'FLAPS', ['2', '3', '4', 'axis']],
    ['gear', 'LANDING GEAR', ['2', '3', 'axis']],
  ]) {
    const row = el('label', 'setup-row', label),
      select = el('select');
    select.setAttribute('aria-label', label + ' positions');
    for (const v of choices) {
      const o = el('option', '', v === 'axis' ? 'Analog axis' : v + ' positions');
      o.value = v;
      select.append(o);
    }
    select.value = setup[key];
    select.onchange = () => {
      setup[key] = select.value;
      rememberSetup();
      rebuild();
    };
    row.append(select);
    area.append(row);
  }
  addAxisSettings(root, 'wheels');
}
function addAxisSettings(root, kind) {
  const pedals = kind === 'pedals';
  const area = section(root, pedals ? 'Toe brake axes' : 'Center base wheels');
  const message = el('p', 'dialog-note');
  message.setAttribute('role', 'status');
  const buttons = new Map();
  const positions = new Map();
  let listening = null;
  function refresh() {
    for (const [side, { value, button }] of buttons) {
      const connected = hardware.filter(device => device.readable &&
        (pedals ? controllerSetup.devices.pedals.matches(device) : liveHand(device, 'vkb') === side));
      button.disabled = connected.length !== 1;
      if (side === listening && button.disabled) listening = null;
      const axis = pedals ? setup.pedalAxesByRig[controllerSetup.id]?.[side + '-toe'] : setup[side + 'Wheel'] || 'z';
      value.textContent = axis ? axis.toUpperCase() : 'Unidentified';
      const noun = pedals ? 'toe brake' : 'wheel';
      button.textContent = listening === side ? 'Cancel' : 'Identify ' + noun;
      button.setAttribute('aria-label', listening === side ? 'Cancel ' + side + ' ' + noun + ' identification' : 'Identify ' + side + ' ' + noun);
    }
    if (listening) message.textContent = pedals ? 'Press just the ' + listening + ' toe brake.' : 'Roll the ' + listening + ' center wheel a little way.';
    else if (compatibilityMode) message.textContent = 'Axis identification uses live input in the standard app.';
    else if (!pedals) message.textContent = 'If a wheel selects the wrong control or stays quiet, identify its input here.';
    else message.textContent = profile.source.kind === 'starter'
      ? 'Identify each footplate to include its suggested driving action when you save this starter.'
      : 'Identify each toe brake to show its saved bindings on the pedals.';
  }
  for (const side of ['left', 'right']) {
    const label = (side === 'left' ? 'Left' : 'Right') + (pedals ? ' toe brake' : ' stick');
    const row = el('div', 'setup-row');
    const value = el('span', 'physical');
    const button = assignedButton('', async () => {
      const next = listening === side ? null : side;
      if (next && pedals && profile.source.kind === 'starter' && editSession.active && !(await editSession.requestClose())) return;
      for (const id of axisIdentifiers) id.cancel();
      listening = next;
      positions.clear();
      refresh();
    }, 'text-button');
    row.append(el('span', '', label), value, button);
    area.append(row);
    buttons.set(side, { value, button });
  }
  area.append(message);
  axisIdentifiers.push({
    refresh,
    cancel() { listening = null; refresh(); },
    record(event, mapped) {
      if (!listening || !mapped) return;
      if (pedals ? mapped.host !== 'pedals' || !isPedalToeAxis(mapped.raw)
        : mapped.host !== listening || !isWheelAxis(mapped.raw)) return;
      if (!hasAxisTravel(positions, event, 0.16)) return;
      const side = listening;
      listening = null;
      let cleared = '';
      if (pedals) {
        const axes = setup.pedalAxesByRig[controllerSetup.id] ||= {};
        const other = side === 'left' ? 'right' : 'left';
        if (axes[other + '-toe'] === mapped.raw) {
          delete axes[other + '-toe'];
          cleared = ' Identify the ' + other + ' toe brake again.';
        }
        axes[side + '-toe'] = mapped.raw;
      } else setup[side + 'Wheel'] = mapped.raw;
      rememberSetup();
      wheelPositions.clear();
      if (pedals && profile.source.kind === 'starter') void load(layoutChoice);
      else rebuild();
      refresh();
      message.textContent = (side === 'left' ? 'Left' : 'Right') + (pedals ? ' toe brake' : ' wheel') +
        ' identified as ' + mapped.raw.toUpperCase() + '.' + cleared;
    },
  });
  refresh();
}
function detailsDialog() {
  const root = openDialog('Profile details'),
    src = section(root, 'Viewing');
  src.append(el('p', '', sourceName()));
  if (profile.source.path && !['starter', 'builtin'].includes(profile.source.kind))
    src.append(el('p', '', profile.source.path));
  if (profile.source.modifiedAt)
    src.append(el('p', '', 'Saved ' + new Date(profile.source.modifiedAt).toLocaleString()));
  if (sourceError || autoNotice) src.append(el('p', 'dialog-note', sourceError || autoNotice));
  const installation = section(root, 'Game installation');
  installation.append(el('p', '', livePath));
  if (checkedActive?.path) installation.append(el('p', 'dialog-note', 'Active file checked · ' + checkedActive.path));
  if (sourceId !== 'active') installation.append(assignedButton('View active game profile', () => {
    $('picker').close();
    load('active');
  }, 'text-button'));
  installation.append(assignedButton('Choose LIVE folder…', chooseInstallation, 'text-button'));
  const d = section(root, profile.source.kind === 'starter' ? 'Controllers in this starter' : 'Joysticks recorded in this profile');
  for (const device of profile.devices)
    d.append(
      el(
        'p',
        '',
        'JS' +
          device.slot +
          ' · ' +
          (device.product?.split('{')[0]?.trim() || 'Unidentified joystick'),
      ),
    );
  if (!profile.devices.length) d.append(el('p', '', 'No saved device assignments.'));
  if (profile.diagnostics.length) {
    const issues = section(root, 'Reader notes');
    for (const msg of profile.diagnostics) issues.append(el('p', '', msg));
  }
  const live = section(root, 'Windows input');
  live.append(el('p', '', streamStatus.message));
  live.append(
    assignedButton(
      'Open input monitor',
      () => {
        $('picker').close();
        updatePage('monitor');
      },
      'text-button',
    ),
  );
}
function renderDevices() {
  const available = hardware.filter((d) => d.readable !== false).length;
  $('device-count').textContent = compatibilityMode ? 'Compatibility mode' :
    available + ' controller' + (available === 1 ? '' : 's') + ' online';
  $('device-short').textContent = compatibilityMode ? 'Compatibility mode' : available + ' online';
  $('device-count').parentElement.title = compatibilityMode
    ? 'Software 3D rendering. Live joystick input is off.' : $('device-count').textContent;
  $('device-light').classList.toggle('on', available > 0);
  monitor.setDevices(hardware);
  setNotice();
  if (!reference) editSession.render();
}
function markControl(id, token, enabled) {
  if (!id || document.hidden || page === 'monitor') return;
  if (page === 'rig' && $('bindings-panel').hidden) return;
  const list = page === 'sheet' ? $('sheet-grid') : $('directory-list');
  list.querySelector('[data-control="' + CSS.escape(id) + '"]')?.classList.toggle(token, enabled);
}
function controlForInput(mapped) {
  if (!mapped) return null;
  if (mapped.host === 'apache') return boxEnabled() && sheet.find(c => c.device === 'apache' && c.reportedInput === mapped.raw);
  if (mapped.host === 'pedals') {
    if (!pedalsEnabled()) return null;
    return sheet.find(control => control.device === 'pedals' && control.kind === 'axis' &&
      (control.reportedInput || control.key) === mapped.raw);
  }
  // A wheel identified on this stick takes precedence when an older SEM
  // assignment uses the same logical axis in the saved game layout.
  if (setup[mapped.host + 'Wheel'] === mapped.raw) {
    const wheel = controlById.get(mapped.host + ':' + mapped.raw);
    if (wheel?.group === 'throttle') return wheel;
  }
  const slot = slotByHost.get(mapped.host);
  return learnedControls.get(slot + '/' + mapped.raw) || controlById.get(mapped.device + ':' + mapped.key);
}
function syncHeldControls() {
  activeInputs.clear();
  for (const [id, buttons] of heldButtons) for (const button of buttons) {
    const mapped = physicalInput({ type: 'button', id, button }, hardware, controllerSetup.controlsByDevice, controllerSetup.family);
    const item = controlForInput(mapped);
    if (item) activeInputs.add(item.id);
  }
}
function receiveDevices(devices) {
  const hadPedals = pedalsEnabled();
  hardware = pairWindowsSticks(devices, setup.duoWindows);
  if (starterChanged()) {
    void load(layoutChoice);
  } else if (hadPedals !== pedalsEnabled()) {
    stopPractice();
    syncPedalView();
    rebuild();
    if (!loading) showLayoutHandoff();
  }
  for (const identifier of axisIdentifiers) identifier.refresh();
  duoCapture?.refresh();
  heldButtons.clear();
  for (const device of devices) heldButtons.set(device.id, new Set(device.pressedButtons || []));
  syncHeldControls();
  if (!document.hidden && page !== 'monitor') {
    const list = page === 'sheet' ? $('sheet-grid') : $('directory-list');
    for (const button of list.querySelectorAll('[data-control]'))
      button.classList.toggle('pressed', activeInputs.has(button.dataset.control));
  }
  renderDevices();
  if (preflight.active) preflight.refresh();
}
function trackButton(event, item) {
  const buttons = heldButtons.get(event.id);
  if (event.pressed) buttons?.add(event.button);
  else buttons?.delete(event.button);
  if (!item) return;
  if (event.pressed) activeInputs.add(item.id);
  else activeInputs.delete(item.id);
  markControl(item.id, 'pressed', Boolean(event.pressed));
}
function applyInput(event, wheelMoved = false) {
  const mapped = physicalInput(event, hardware, controllerSetup.controlsByDevice, controllerSetup.family);
  if (!mapped || (mapped.host === 'apache' && !boxEnabled()) || (mapped.host === 'pedals' && !pedalsEnabled())) return;
  const item = controlForInput(mapped);
  const release = event.type === 'button' && !event.pressed;
  if (event.type === 'button') trackButton(event, item);
  if (document.hidden || $('controller-welcome').open) return;
  const editing = editSession.active && !reference;
  if (editing) {
    if (!document.hasFocus() || editSession.saving || page !== 'rig' || document.querySelector('dialog[open]')) return;
    if (editSession.capture(event, mapped) || (event.type === 'axis' && !wheelMoved)) return;
  }
  if (!item || release) return;
  if (event.type === 'axis' && item.group === 'throttle' && !wheelMoved) return;
  const picking = editing && editSession.waitingForTarget;
  if (focus !== 'all' && item.device !== focus) {
    if (!picking) return;
    setFocus(item.device);
  }
  const raw = deviceName(mapped.host) + ' / ' + friendlyKey(mapped.raw);
  if (!picking && selected === item.id && observed?.id === item.id && observed.raw === raw) return;
  selectControl(item.id, 'hardware', { id: item.id, raw });
}
function clearAxis() {
  cancelAnimationFrame(inputFrame);
  clearTimeout(axisTimer);
  inputFrame = axisTimer = 0;
  latestAxis = null;
}
function flushAxis() {
  const event = latestAxis;
  clearAxis();
  if (!event || document.hidden) return;
  lastAxisTime = performance.now();
  applyInput(event);
}
function input(event) {
  if (event.type === 'devices') {
    clearAxis();
    wheelPositions.clear();
    receiveDevices(event.devices);
    return;
  }
  if (event.type === 'status') {
    streamStatus = event;
    monitor.setStatus(event);
    if (preflight.active) preflight.refresh();
    return;
  }
  monitor.record(event);
  // A reference board must stay put while flying. Guided input is opt-in
  // and receives unsampled axis events only while Uplink has focus.
  const identifying = $('picker').open && (identifyBoxPress || duoCapture || axisIdentifiers.length);
  const board = reference && pinned && page === 'rig' && !identifying;
  if (preflight.active || practicing || board) {
    const listening = !board && !document.hidden && document.hasFocus() &&
      (preflight.active || !document.querySelector('dialog[open]'));
    if (!listening && event.type !== 'button') return;
    const mapped = physicalInput(event, hardware, controllerSetup.controlsByDevice, controllerSetup.family);
    const item = controlForInput(mapped);
    if (event.type === 'button') trackButton(event, item);
    if (listening) (preflight.active ? preflight : practice).record(event, mapped, item);
    return;
  }
  if ($('picker').open && (document.hidden || !document.hasFocus())) return;
  if (identifyBoxPress && $('picker').open) {
    if (event.type === 'button' && event.pressed && hardware.filter(isApacheBox).length === 1 &&
        hardware.some(device => device.id === event.id && isApacheBox(device))) identifyBoxPress(event.button);
    return;
  }
  if (duoCapture && $('picker').open) {
    if (event.type === 'button' && event.pressed) duoCapture.press(event.id);
    return;
  }
  if (event.type === 'axis') {
    if (document.hidden || (editSession.active && !reference && !document.hasFocus())) return;
    const mapped = physicalInput(event, hardware, controllerSetup.controlsByDevice, controllerSetup.family);
    if (axisIdentifiers.length && $('picker').open) {
      for (const identifier of axisIdentifiers) identifier.record(event, mapped);
      return;
    }
    // Capture needs each axis sample, even when another axis jitters in the same frame.
    if (editSession.capturing && !reference) {
      clearAxis();
      applyInput(event);
      return;
    }
    if (controlForInput(mapped)?.group === 'throttle' && hasAxisTravel(wheelPositions, event, 0.05) && page !== 'monitor') {
      clearAxis();
      applyInput(event, true);
      return;
    }
    latestAxis = event;
    // The raw monitor already follows each axis. Passive highlighting can sample ongoing motion.
    if (page === 'monitor' || inputFrame || axisTimer) return;
    // A visible second-monitor reference still follows the sticks while the
    // game has focus. Sample continuous axes less often in that case.
    const interval = document.hasFocus() ? 100 : 250;
    const delay = editSession.active && !reference ? 0 : interval - (performance.now() - lastAxisTime);
    if (delay > 0) axisTimer = setTimeout(flushAxis, delay);
    else inputFrame = requestAnimationFrame(flushAxis);
    return;
  }
  clearAxis();
  applyInput(event);
}

addIcons();
showWorkspace();
$('button-labels').onclick = () => {
  if (editSession.saving) return;
  buttonLabels = reference || !buttonLabels;
  try { localStorage.setItem('rig-start-view', buttonLabels ? 'quick' : 'desk'); } catch {}
  if (reference) toggleReference();
  else {
    showWorkspace();
    labelRig();
  }
};
$('reference-layout').onclick = toggleReference;
$('reference-pins').onclick = () => setReferenceView(true);
$('reference-model').onclick = () => setReferenceView(false);
$('practice').onclick = startPractice;
$('preflight').onclick = () => {
  clearAxis();
  preflight.open();
};
$('label-context').value = labelContext;
$('label-context').onchange = event => {
  labelContext = event.target.value;
  try { localStorage.setItem('rig-label-context', labelContext); } catch {}
  setRigControls();
  labelRig();
  renderBindings();
  renderDetails();
};
for (const b of document.querySelectorAll('[data-page]'))
  b.onclick = () => updatePage(b.dataset.page);
for (const b of document.querySelectorAll('[data-place]'))
  b.onclick = () => {
    if (loading || editSession.saving || nextLaunch.writing) return;
    if (controllerSetup.devices.apache) {
      setup.apachePlacement = b.dataset.place;
      if (!boxEnabled() && focus === 'apache') setFocus('all');
    } else setup.placement = b.dataset.place;
    rememberSetup();
    rig?.setPlacement(modulePlacement());
    renderControllerSetup();
    rebuild();
    showLayoutHandoff();
  };
for (const b of document.querySelectorAll('[data-pedals]'))
  b.onclick = async () => {
    const enable = b.dataset.pedals === 'on';
    if (!controllerSetup.devices.pedals || loading || editSession.saving || nextLaunch.writing) return;
    if (enable === pedalsEnabled()) {
      setup.pedalVisibility[controllerSetup.id] = enable;
      rememberSetup();
      return;
    }
    const starter = profile.source.kind === 'starter';
    if (starter && editSession.active && !(await editSession.requestClose())) return;
    const id = controllerSetup.id;
    const previous = setup.pedalVisibility[id];
    setup.pedalVisibility[id] = enable;
    clearAxis();
    if (starter) {
      if (!(await load(layoutChoice))) {
        if (previous === undefined) delete setup.pedalVisibility[id];
        else setup.pedalVisibility[id] = previous;
        syncPedalView();
        rebuild();
        return;
      }
    } else {
      syncPedalView();
      rebuild();
      showLayoutHandoff();
    }
    rememberSetup();
  };
$('home').onclick = () => {
  setFocus('all');
};
$('locate').onclick = () => {
  const item = sheet.find((c) => c.id === selected);
  if (!item || !rig) return;
  setFocus(item.device);
  rig.focusControl(item.device, item.key);
};
$('hardware').onclick = () => { stopPractice(); openSettings(); };
$('diagnostics').onclick = detailsDialog;
$('notice-folder').onclick = chooseInstallation;
$('notice-active').onclick = () => load('active');
$('notice-duo').onclick = () => openDuoSettings();
$('match-saved-sticks').onclick = () => openDuoSettings(sourceId);
$('source').onclick = () => chooseSource();
$('load-game-bindings').onclick = () => chooseSource(true);
$('use-automatic').onclick = () => load('auto');
$('refresh').onclick = () => load(layoutChoice);
$('close-dialog').onclick = () => $('picker').close();
$('picker').addEventListener('close', () => { if (!$('picker').open) { axisIdentifiers = []; duoCapture = null; identifyBoxPress = null; } });
$('picker').addEventListener('click', (e) => {
  if (e.target === $('picker')) {
    const r = $('picker').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('picker').close();
  }
});
function sceneUnavailable(message) {
  const status = $('scene-status');
  status.hidden = false;
  const open = assignedButton('Open binding sheet', () => updatePage('sheet'), 'text-button');
  status.replaceChildren(document.createTextNode(message + ' '), open);
}
const welcomeEntry = 'welcome-guide';
const welcome = $('controller-welcome');
const setupSelect = $('controller-setup');
setupSelect.add(new Option('Welcome guide', welcomeEntry));
for (const config of rigProfiles) setupSelect.add(new Option(config.shortName || config.name, config.id));
function showWelcomeGuide(startup) {
  welcome.classList.toggle('welcome-startup', startup);
  $('welcome-close').hidden = !setup.controllerChosen;
  return new Promise(resolve => {
    function finish(id) {
      welcome.close();
      resolve(id);
    }
    $('welcome-choices').replaceChildren(...rigProfiles.map(config => {
      const button = assignedButton(config.name, () => finish(config.id), 'source-option');
      if (setup.controllerChosen && config.id === controllerSetup.id) {
        button.classList.add('welcome-choice-current');
        button.setAttribute('aria-current', 'true');
        button.append(el('span', 'welcome-last-used', 'Last used'));
      }
      const arrow = el('i');
      arrow.dataset.icon = 'arrow';
      button.append(arrow);
      return button;
    }));
    addIcons(welcome);
    $('welcome-close').onclick = () => finish(null);
    welcome.oncancel = event => {
      event.preventDefault();
      if (setup.controllerChosen) finish(null);
    };
    welcome.showModal();
  });
}
async function welcomeOnStartup() {
  if (setup.welcomeGuideSeen) return;
  const id = await showWelcomeGuide(true);
  if (id) controllerSetup = rigForId(id);
  setup.rigId = controllerSetup.id;
  setup.controllerChosen = true;
  setup.welcomeGuideSeen = true;
  rememberSetup();
}
setupSelect.disabled = true;
const { initial, unsubscribe } = await startLiveInput(window.viewer, input, welcomeOnStartup);
function openControllerScene() {
  rig?.dispose();
  rig = null;
  $('scene-status').hidden = false;
  $('scene-status').textContent = 'Loading controller models…';
  try {
    rig = createRig($('rig-canvas'), {
      profile: controllerSetup,
      scanDevices: initial.scanDevicesByRig?.[controllerSetup.id] ?? initial.scanDevices,
      initialPlacement: modulePlacement(),
      initialPedals: pedalsEnabled(),
      onReady() {
        $('scene-status').hidden = true;
        labelRig();
      },
      onError: error => sceneUnavailable('3D view unavailable. ' + (error?.message || error)),
      onContextLost: () => sceneUnavailable('3D rendering was interrupted.'),
      onEdit(device, key) {
        const item = controlById.get(device + ':' + key);
        if (!item || loading || editSession.saving || reference || practicing) return;
        selectControl(item.id, 'label-edit');
        if (!editSession.active) editSession.open();
        else {
          $('editor-search').closest('.editor-scroll').scrollTop = 0;
          $('editor-search').focus({ preventScroll: true });
        }
      },
      onSelect(device, key) {
        const item = controlById.get(device + ':' + key);
        if (item && practicing) return practice.pick(item);
        if (item) selectControl(item.id);
      },
    });
    rig.setVisible(page === 'rig' && !(reference && pinned));
  } catch (error) {
    sceneUnavailable('3D view unavailable. ' + error.message);
  }
}
renderControllerSetup();
openControllerScene();
setupSelect.onchange = async () => {
  let id = setupSelect.value;
  setupSelect.value = controllerSetup.id;
  if (id === welcomeEntry) id = await showWelcomeGuide(false);
  if (!id || id === controllerSetup.id) return;
  const next = rigForId(id);
  if (editSession.saving || nextLaunch.writing) return;
  setupSelect.disabled = true;
  try {
    if (editSession.active && !(await editSession.requestClose())) return;
    stopPractice();
    ++requestId;
    controllerSetup = next;
    setup.rigId = next.id;
    rememberSetup();
    profile = blank();
    sourceId = 'blank';
    loading = true;
    handoff.show(null);
    clearAxis();
    wheelPositions.clear();
    observed = selected = null;
    focus = 'all';
    renderControllerSetup();
    openControllerScene();
    rebuild();
    await loadControllerLayout();
  } finally {
    setupSelect.disabled = false;
  }
};
window.addEventListener('blur', () => {
  clearAxis();
  wheelPositions.clear();
  editSession.cancelCapture();
  for (const identifier of axisIdentifiers) identifier.cancel();
  duoCapture?.cancel();
});
document.addEventListener('visibilitychange', () => {
  monitor.setVisible(page === 'monitor' && !document.hidden);
  if (document.hidden) { clearAxis(); return; }
  if (page === 'rig') refreshSelection();
  if (page !== 'monitor') renderBindings();
});
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  unsubscribe?.();
  clearAxis();
  monitor.dispose();
  rig?.dispose();
});
livePath = initial.livePath;
compatibilityMode = Boolean(initial.compatibilityMode);
renderDevices();
await loadControllerLayout();
setupSelect.disabled = false;
if (initial.startEditing && !sourceError) $('edit-layout').click();
