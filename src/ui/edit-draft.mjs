import { normalizeActivationMode } from './binding-gesture.mjs';
import { falconPedalName, isApacheBox, logitechPedalName, matchesPedals, stickFamily, stickHand } from '../rig/device-identity.mjs';
import { isPedalToeAxis, primaryLabel } from './bindings.mjs';

const hands = new Set(['left', 'right']);
const validSlot = value => Number.isInteger(value) && value >= 1 && value <= 8;

export function actionKey({ context, action }) {
  return encodeURIComponent(context) + '/' + encodeURIComponent(action);
}

function controlInput(raw) {
  const name = String(raw || '').trim().toLowerCase();
  const axes = { rx: 'rotx', ry: 'roty', rz: 'rotz' };
  const value = Object.hasOwn(axes, name) ? axes[name] : name;
  return /^(?:[xyz]|rot[xyz]|slider[1-9]\d*|button[1-9]\d{0,2}|hat[1-9]\d*_(?:up|rightup|right|rightdown|down|leftdown|left|leftup))$/.test(value) ? value : null;
}

function slotOptions(profile) {
  return Array.from({ length: 8 }, (_, i) => {
    const slot = i + 1;
    const saved = profile?.devices?.find(d => d.slot === slot);
    const hint = saved?.product || primaryLabel(saved?.device, saved?.family).toLowerCase();
    return { slot, label: 'Joystick ' + slot + (hint ? ' · ' + hint : '') };
  });
}

function pedalTarget(result, control, profile, slots, capture) {
  const saved = profile?.devices || [];
  const fixed = control.family === 'sol-r';
  const product = fixed ? logitechPedalName : falconPedalName;
  const matches = device => matchesPedals(device, control.family || 'virpil');
  const candidates = saved.filter(d => matches(d) && validSlot(d.slot));
  const chosen = slots.pedals || (candidates.length === 1 ? candidates[0].slot : null);
  const slot = Number(chosen);
  const recorded = saved.find(d => d.slot === slot);
  const fail = (reason, extra) => ({ ...result, slotKey: 'pedals', reason, ...extra });
  if (fixed && candidates.length > 1) return fail('This layout lists multiple Logitech pedal sets. The pedals need a unique game slot.');
  if (!validSlot(slot) || (recorded?.product && !matches(recorded)) ||
      (fixed && candidates.length === 1 && slot !== candidates[0].slot) ||
      hands.has(recorded?.device) || [slots.left, slots.right].some(stick => Number(stick) === slot)) {
    return fail('Choose a separate game joystick slot for the ' + product + '.', { needsSlot: true });
  }
  if (fixed && !['x', 'y', 'rotz'].includes(control.key)) return fail('Choose a rudder or toe brake axis.');
  const isToe = control.key === 'left-toe' || control.key === 'right-toe';
  const input = controlInput(capture ? capture.raw : isToe ? control.reportedInput : control.key);
  if (isToe && ((capture && capture.host !== 'pedals') || !isPedalToeAxis(input) || input === control.otherToeInput)) {
    return fail('Capture this toe brake by moving it on its own.', { slot, needsCapture: true });
  }
  if (!input || (!isToe && capture && (capture.host !== 'pedals' || input !== control.key))) {
    return fail('Move this pedal axis to capture its input.', { slot, needsCapture: true });
  }
  return { ...result, ok: true, host: 'pedals', slotKey: 'pedals', slot, input, assignedRows: control.rows || [],
    reason: 'Pedals · js' + slot + '_' + input + '.',
    deviceRecord: { slot, device: 'pedals', product: recorded?.product || product } };
}

/** Resolve a physical control against *game* slots. Windows enumeration order
 * and the SEM's visual mounting position are never game slot identifiers. */
export function resolveTarget({ control, profile, hardware = [], slots = {}, capture = null }) {
  const device = control?.device;
  const result = { ok: false, host: device, physicalDevice: device, physicalKey: control?.key,
    input: null, slot: null, reason: '', needsSlot: false, needsCapture: false,
    slotOptions: slotOptions(profile), deviceRecord: null };
  const fail = (reason, extra = {}) => ({ ...result, reason, ...extra });
  if (!control || control.group === 'inactive' || control.group === 'unmapped') return fail('Choose a configured physical control on the model.');
  const armed = capture?.controlId === (control.id || device + ':' + control.key) ? capture : null;
  if (device === 'apache') {
    const saved = profile?.devices || [];
    const candidates = saved.filter(isApacheBox);
    if (candidates.length > 1) return fail('This layout lists multiple MFD controllers. The Apache box needs a unique MFD entry.');
    const slot = Number(slots.apache || (candidates.length === 1 ? candidates[0].slot : null));
    const recorded = saved.find(d => d.slot === slot);
    if (!validSlot(slot) || (candidates.length === 1 && candidates[0].slot !== slot) || (recorded && !isApacheBox(recorded)) ||
        [slots.left, slots.right].some(stick => Number(stick) === slot)) {
      return fail('Choose the separate game joystick slot for MFD.', { slotKey: 'apache', needsSlot: true });
    }
    const input = controlInput(control.reportedInput || control.key);
    return { ...result, ok: true, host: 'apache', slotKey: 'apache', slot, input,
      assignedRows: control.rows || [], reason: 'MFD · js' + slot + '_' + input + '.',
      deviceRecord: { slot, device: 'apache', product: recorded?.product || 'MFD' } };
  }
  if (device === 'pedals') return pedalTarget(result, control, profile, slots, armed);
  if (!hands.has(device) && device !== 'sem') return fail('Choose a configured physical control.');
  let input = controlInput(armed ? armed.raw : control.key);
  if (armed && (!input || (control.needsCapture && (control.kind === 'axis') !== !/^(?:hat|button)/.test(input)))) {
    return fail(control.kind === 'axis' ? 'Move this axis to capture its reported input.' : 'Press this control to capture its reported button.', { needsCapture: true });
  }
  result.input = input;
  const saved = profile?.devices || [];
  const family = control.family || 'vkb';
  const matchingHardware = hardware.filter(d => stickFamily(d) === family);
  const currentSem = matchingHardware.filter(d => /\bSEM\b/i.test(d.name));
  const priorSem = saved.filter(d => stickFamily(d) === family && hands.has(d.device) && /\bSEM\b/i.test(d.product));
  let host = device;
  let reported = null;
  if (device === 'sem') {
    if (armed && (!hands.has(armed.host) || (currentSem.length && !currentSem.some(d => stickHand(d) === armed.host)))) {
      return fail('The captured input does not match a connected SEM host. Capture this control again.', { needsCapture: true });
    }
    if (armed) host = armed.host;
    else if (currentSem.length === 1 && hands.has(stickHand(currentSem[0]))) host = stickHand(currentSem[0]);
    if (hands.has(host)) reported = currentSem.find(d => stickHand(d) === host);
  } else {
    if (armed && (armed.host !== host || input !== controlInput(control.key))) {
      return fail('The captured input differs from this control. Select its reported control or capture again.', { needsCapture: true });
    }
    const matching = matchingHardware.filter(d => stickHand(d) === host);
    if (matching.length === 1) reported = matching[0];
  }
  result.host = host;
  result.slotKey = host;
  const chosen = slots[host];
  const hasChoice = chosen !== undefined && chosen !== null && chosen !== '';
  const candidates = hands.has(host) ? saved.filter(d => stickFamily(d) === family && d.device === host && validSlot(d.slot)) : [];
  let slot = hasChoice ? Number(chosen) : candidates.length === 1 ? candidates[0].slot : null;
  // With no reporting SEM, an already mapped contact has a destination in the
  // layout itself. An unbound contact or one spanning several slots still needs a choice.
  if (!hasChoice && host === 'sem' && !currentSem.length && control.rows?.length) {
    const savedSlot = control.rows[0].slot;
    if (control.rows.every(row => row.slot === savedSlot) && saved.some(d => d.slot === savedSlot && hands.has(d.device))) {
      slot = savedSlot;
    }
  }
  if (!validSlot(slot)) {
    if (hasChoice) return fail('Choose a supported game joystick slot from 1 through 8.', { needsSlot: true });
    const reason = host === 'sem'
      ? 'The SEM host is unconfirmed. Choose its game joystick slot or capture a control on the module.'
      : 'Choose the game joystick slot for the ' + primaryLabel(host, family).toLowerCase() + '. ' +
        (candidates.length > 1 ? 'Multiple saved slots match.' : 'The layout has no unique slot for this device.');
    return fail(reason, { needsSlot: true, needsCapture: Boolean(control.needsCapture || host === 'sem') });
  }
  result.slot = slot;
  if (Number(slots.apache) === slot) return fail('This slot belongs to MFD. Choose a separate stick slot.', { needsSlot: true });
  if (Number(slots.pedals) === slot) return fail('This slot is assigned to the pedals. Choose a separate slot for the stick.', { needsSlot: true });
  if (hands.has(host) && Number(slots[host === 'left' ? 'right' : 'left']) === slot) {
    return fail('The two controllers need different game joystick slots.', { needsSlot: true });
  }
  const recorded = saved.find(d => d.slot === slot);
  if (recorded && (recorded.product || hands.has(recorded.device)) && stickFamily(recorded) !== family) {
    return fail('Joystick ' + slot + ' belongs to a different controller. Choose a separate slot.', { needsSlot: true });
  }
  if (host === 'sem') {
    const confirmedHands = [...hands].filter(hand => Number(slots[hand]) === slot);
    if (confirmedHands.length === 1) host = confirmedHands[0];
    else if (hands.has(recorded?.device)) host = recorded.device;
  }
  result.host = host;
  const savedHost = hands.has(recorded?.device) ? recorded.device : stickHand(recorded);
  if (hands.has(host) && hands.has(savedHost) && savedHost !== host) {
    return fail('Joystick ' + slot + ' belongs to the ' + primaryLabel(savedHost, family).toLowerCase() +
      ' in this layout. Choose the game slot for the ' + primaryLabel(host, family).toLowerCase() + '.', { needsSlot: true });
  }
  if (device === 'sem' && !armed) {
    const identified = new Set((profile?.bindings || []).filter(row => row.slot === slot && row.physicalDevice === 'sem' &&
      (row.physicalKey || row.input) === control.key).map(row => controlInput(row.input)).filter(Boolean));
    if (identified.size > 1) return fail('This control has different recorded inputs in this slot. Capture it again.', { needsCapture: true });
    if (identified.size === 1) input = [...identified][0];
  }
  if (!input) return fail('Capture this control to identify the input Windows reports.', { needsCapture: true });
  const evidence = [];
  if (device === 'sem' && hands.has(host) && (currentSem.length || armed)) {
    evidence.push((armed ? 'Captured SEM input' : 'Windows reports the SEM') + ' on the ' + host + ' stick.');
    if (priorSem.length === 1 && priorSem[0].device !== host) evidence.push('The saved SEM was on the ' + priorSem[0].device + ' stick.');
  }
  evidence.push((hasChoice ? 'Selected' : 'Saved') + ' game slot · js' + slot + '_' + input + '.');
  // For some sticks only the USB ID identifies the hand. A generic Windows
  // name would lose that role when the layout is reopened.
  const reportedName = reported?.name || '';
  const identifiable = !['x56', 'sol-r'].includes(family) || (stickFamily(reportedName) === family && stickHand(reportedName) === host);
  const product = recorded?.product || (identifiable ? reportedName : '');
  return { ...result, ok: true, host, slot, input, assignedRows: control.rows || [], reason: evidence.join(' '),
    deviceRecord: hands.has(host) ? { slot, device: host, product, ...(!product && family !== 'vkb' ? { family } : {}) } : null };
}

const taps = row => Number(row?.multiTap) || 1;
const activation = row => String(row?.activationMode || '');

function identity(row) {
  return { slot: row.slot, input: row.input, multiTap: taps(row), activationMode: activation(row) };
}

function matchesPrevious(row, previous) {
  return row.slot === previous.slot && row.input === previous.input &&
    (previous.multiTap == null || taps(row) === Number(previous.multiTap)) &&
    (previous.activationMode == null || activation(row) === previous.activationMode);
}

function gestureName(multiTap, mode) {
  if (multiTap > 1) return multiTap === 2 ? 'Double tap' : multiTap + ' taps';
  return mode.replace(/_/g, ' ').replace(/^./, first => first.toUpperCase());
}

function sameGesture(a, b) {
  return taps(a) === taps(b) && normalizeActivationMode(a.activationMode) === normalizeActivationMode(b.activationMode);
}

function removal(row) {
  return { context: row.context, action: row.action, slot: row.slot, input: null, previous: identity(row) };
}

/** Preview against the current effective profile, including prior staged operations. */
export function previewEdit({ profile, action, target, previous = null, mode = 'replace', gesture = {} }) {
  const bindings = profile?.bindings || [];
  const before = action ? bindings.filter(r => r.context === action.context && r.action === action.action) : [];
  const preview = { ok: false, before, after: before, conflicts: [],
    needsPrevious: false, edit: null, edits: [], reason: '' };
  const fail = (reason, flags) => ({ ...preview, reason, ...flags });
  if (!action?.context || !action?.action) return fail('Select a game action.');
  if (!['replace', 'add', 'remove'].includes(mode)) return fail('Choose how to edit this action.');
  if (mode !== 'remove' && (!target?.ok || !validSlot(target.slot) || !controlInput(target.input))) {
    return fail(target?.reason || 'Choose a joystick control and game slot.');
  }
  if (mode === 'add' && previous) return fail('Adding an alternate input does not replace an existing row.');
  let old = null;
  if (previous) {
    if ((previous.context && previous.context !== action.context) || (previous.action && previous.action !== action.action)) return fail('The chosen binding belongs to a different game action.');
    const matches = before.filter(row => matchesPrevious(row, previous));
    if (matches.length !== 1) return fail('The chosen binding is missing or cannot be distinguished from another row.', { needsPrevious: true });
    old = matches[0];
  } else if (mode !== 'add') {
    if (before.length > 1) return fail('Select the existing joystick binding to change, or add an alternate input.', { needsPrevious: true });
    old = before[0] || null;
  }
  if (old && !validSlot(old.slot)) return fail('This existing assignment uses an unsupported game joystick slot.');
  if (mode === 'remove') {
    if (!old) return fail('This action has no joystick binding to remove.');
    const edit = removal(old);
    return { ...preview, ok: true, after: before.filter(row => row !== old), edit, edits: [edit] };
  }
  const multiTap = gesture?.multiTap == null ? (Number(old?.multiTap ?? action.multiTap) || 1) : Number(gesture.multiTap);
  const requestedMode = gesture?.activationMode;
  const activationMode = requestedMode === undefined ? (old?.activationMode || action.activationMode || '') : (requestedMode || action.activationMode || '');
  if (!Number.isInteger(multiTap) || multiTap < 1 || (gesture?.multiTap != null && multiTap > 4) ||
      (requestedMode !== undefined && (typeof requestedMode !== 'string' || !/^\w{0,64}$/.test(requestedMode)))) return fail('The activation gesture is invalid.');
  const row = { ...(old || {}), action: action.action, context: action.context, label: action.label || old?.label || action.action,
    contextLabel: action.contextLabel || old?.contextLabel || action.context, device: hands.has(target.host) || ['pedals', 'apache'].includes(target.host) ? target.host : 'unknown',
    slot: target.slot, input: target.input, multiTap, activationMode, gesture: gestureName(multiTap, activationMode), origin: 'draft' };
  delete row.physicalDevice;
  delete row.physicalKey;
  const physical = {};
  if (target.physicalDevice === 'sem') {
    physical.physicalDevice = 'sem';
    if (target.physicalKey && target.physicalKey !== target.input) physical.physicalKey = target.physicalKey;
  }
  if (target.physicalDevice === 'pedals' && ['left-toe', 'right-toe'].includes(target.physicalKey)) {
    physical.physicalDevice = 'pedals';
    physical.physicalKey = target.physicalKey;
  }
  Object.assign(row, physical);
  const atDestination = binding => binding.slot === row.slot && binding.input === row.input;
  // A SEM contact can still have saved rows on its former host. The sheet
  // identifies those physical rows independently of the new game slot.
  const onControl = new Set(target.assignedRows);
  preview.conflicts = bindings.filter(binding => (atDestination(binding) || onControl.has(binding)) &&
    (binding.context !== action.context || binding.action !== action.action));
  const clears = preview.conflicts.map(removal);
  if (clears.some(clear => bindings.filter(r => r.context === clear.context && r.action === clear.action && matchesPrevious(r, clear.previous)).length !== 1)) {
    return fail('Two identical bindings on this control cannot be distinguished.');
  }
  const explicitGesture = gesture?.multiTap != null || requestedMode !== undefined;
  const alreadyBound = before.some(sibling => sibling !== old && atDestination(sibling) &&
    ((!old && !explicitGesture) || sameGesture(sibling, row)));
  if (alreadyBound) {
    if (old) clears.push(removal(old));
    if (!clears.length) return fail('This action already has that joystick binding.');
    return { ...preview, ok: true, after: before.filter(r => r !== old), edits: clears };
  }
  const unchanged = old && matchesPrevious(old, identity(row)) &&
    (old.physicalDevice || null) === (row.physicalDevice || null) && (old.physicalKey || null) === (row.physicalKey || null);
  if (unchanged && !clears.length) return fail('This action is already assigned to that input and gesture.');
  const edit = { context: row.context, action: row.action, slot: row.slot, input: row.input, ...physical,
    ...(hands.has(target.host) || ['pedals', 'apache'].includes(target.host) ? { device: target.host } : {}),
    ...(old ? { previous: identity(old) } : mode === 'add' ? { mode: 'add' } : {}),
    ...(gesture?.multiTap != null ? { multiTap } : {}),
    ...(requestedMode !== undefined ? { activationMode: requestedMode } : {}),
    ui: { row, deviceRecord: target.deviceRecord } };
  const after = old ? before.map(r => r === old ? row : r) : [...before, row];
  return { ...preview, ok: true, after: unchanged ? before : after, edit: unchanged ? null : edit, edits: unchanged ? clears : [...clears, edit] };
}

export function stageEdit(edits, preview) {
  if (!preview?.ok) throw new Error(preview?.reason || 'The edit could not be staged.');
  return [...edits, ...preview.edits];
}

/** Strip display data before handing operations to the game XML writer. */
export function saveEdits(edits) {
  return edits.map(({ ui, ...operation }) => operation);
}

/** Only declare edited slots to the writer. It preserves the source options,
 * including unknown or out-of-range slots that are outside the user's change. */
export function draftDevices(profile, edits) {
  // Keep both manually identified hands when saving a named Duo profile,
  // including the hand whose bindings didn't need an edit.
  const devices = new Map((profile?.devices || []).filter(d => d.confirmedDuoSlot && validSlot(d.slot))
    .map(d => [d.slot, { slot: d.slot, device: d.device, product: d.product, family: 'thrustmaster' }]));
  for (const edit of edits) {
    const record = edit.ui?.deviceRecord;
    if (!record) continue;
    const prior = profile?.devices?.find(d => d.slot === record.slot);
    devices.set(record.slot, { ...record, product: prior?.product || record.product || '' });
  }
  return [...devices.values()];
}

/** Replay only selected joystick rows; untouched rows retain exact input and gesture data. */
export function applyDraft(profile, edits) {
  if (!edits.length) return profile;
  const bindings = [...profile.bindings];
  for (const edit of edits) {
    const matches = edit.previous ? bindings.filter(r => actionKey(r) === actionKey(edit) && matchesPrevious(r, edit.previous)) : [];
    if (edit.previous && matches.length !== 1) throw new Error('The source binding changed. Reopen the action before applying this draft.');
    const index = matches.length ? bindings.indexOf(matches[0]) : -1;
    if (edit.input === null) {
      if (index >= 0) bindings.splice(index, 1);
    } else if (index >= 0) bindings[index] = edit.ui.row;
    else bindings.push(edit.ui.row);
  }
  const devices = new Map((profile.devices || []).map(d => [d.slot, d]));
  for (const record of draftDevices(profile, edits)) {
    if (!hands.has(devices.get(record.slot)?.device)) devices.set(record.slot, record);
  }
  return { ...profile, devices: [...devices.values()], bindings };
}
