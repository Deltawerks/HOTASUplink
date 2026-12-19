import { isApacheBox, isPedals, matchesPedals, stickFamily, stickHand } from '../rig/device-identity.mjs';
import { canonicalToeAxis, falconStarterActions, falconStarterId } from '../rig/falcon-starter.mjs';

// Rig keys describe the reference sheets. Profile slots and Windows device IDs
// are independent identifiers that can change when a module moves.
const hands = new Set(['left', 'right']);
const directionNames = {
  n: 'up', ne: 'rightup', e: 'right', se: 'rightdown',
  s: 'down', sw: 'leftdown', w: 'left', nw: 'leftup',
  up: 'up', rightup: 'rightup', upright: 'rightup', right: 'right',
  rightdown: 'rightdown', downright: 'rightdown', down: 'down',
  leftdown: 'leftdown', downleft: 'leftdown', left: 'left', leftup: 'leftup', upleft: 'leftup',
};
const axisNames = { rx: 'rotx', ry: 'roty', rz: 'rotz' };

export function isWheelAxis(key) {
  return key === 'z' || key === 'slider1' || key === 'slider2';
}

function canonical(raw) {
  const value = raw.toLowerCase().trim();
  const hat = /^hat(\d+)_(.+)$/.exec(value);
  if (hat) {
    const direction = directionNames[hat[2].replace(/[-_]/g, '')];
    if (direction) return 'hat' + hat[1] + '_' + direction;
  }
  return Object.hasOwn(axisNames, value) ? axisNames[value] : value;
}

export function isPedalToeAxis(raw) {
  return canonicalToeAxis(raw) !== null;
}

// A starter records its own devices. Use live hardware and the saved preference
// to choose the variant, then keep its controls together until a new one loads.
export function starterForRig(rig, visibility, hardware) {
  const pedals = rig.devices.pedals;
  const enabled = visibility[rig.id] ?? (rig.family === 'virpil' || (pedals && hardware.some(pedals.matches)));
  return enabled && pedals?.starterLayout ? pedals.starterLayout : rig.starterLayout;
}

export function showPedals(rig, visibility, hardware, profile) {
  const pedals = rig.devices.pedals;
  if (!pedals) return false;
  if (profile.source.kind === 'starter') return profile.source.path === pedals.starterLayout;
  return visibility[rig.id] ?? (profile.devices.some(pedals.matches) || hardware.some(pedals.matches));
}

// A signed XML binding identifies a toe on this profile. Other layouts can
// use the axes identified in Settings. An ambiguous axis stays a raw row.
function pedalAxes(bindings, slot, calibrated) {
  const confirmed = new Map(), fallback = new Map();
  for (const toe of ['left-toe', 'right-toe']) {
    const observed = new Set(bindings.filter(row => row.slot === slot && row.physicalDevice === 'pedals' &&
      row.physicalKey === toe && isPedalToeAxis(row.input)).map(row => canonical(row.input)));
    if (observed.size === 1) confirmed.set(toe, [...observed][0]);
    else if (!observed.size && isPedalToeAxis(calibrated?.[toe])) fallback.set(toe, canonical(calibrated[toe]));
  }
  const usable = new Map();
  for (const [toe, axis] of [...confirmed, ...fallback]) {
    const other = toe === 'left-toe' ? 'right-toe' : 'left-toe';
    if (confirmed.get(other) === axis || (!confirmed.has(toe) && fallback.get(other) === axis)) continue;
    usable.set(toe, axis);
  }
  return usable;
}

function hasSem(product) {
  return /\bSEM\b/i.test(product || '');
}

export function liveHand(product, family) {
  return !family || stickFamily(product) === family ? stickHand(product) : 'unknown';
}

function uniqueHand(source, family, devices) {
  const side = liveHand(source, family);
  return side !== 'unknown' && devices.some(d => d.id !== source.id && liveHand(d, family) === side)
    ? 'unknown' : side;
}

export function ambiguousSolR(device, devices) {
  return stickFamily(device) === 'sol-r' && uniqueHand(device, 'sol-r', devices) === 'unknown';
}

export const solRHandHint = 'Check the switch under each Sol-R base. Set the left stick to LEFT HANDED and the right stick to RIGHT HANDED.';

// The left and right routing keys describe desk position, not device type.
export function primaryLabel(device, family, compact = false) {
  if (!hands.has(device)) return '';
  if (family === 'x56') {
    if (device === 'left') return compact ? 'Throttle' : 'Left throttle';
    if (compact) return 'Stick';
  }
  return (device === 'left' ? 'Left' : 'Right') + (compact ? '' : ' stick');
}

function configuredSem(inventory, setup) {
  const controls = [...inventory];
  for (const group of ['flaps', 'gear']) {
    const start = controls.findIndex(control => control.group === group);
    if (start === -1) continue;
    const mode = setup[group];
    const lever = group === 'flaps' ? 'Flaps' : 'Landing gear';
    if (mode === 'axis') {
      controls.splice(start, 0, { device: 'sem', key: group + '-axis', label: lever + ' · analog travel', group, kind: 'axis', needsCapture: true });
    } else if (group === 'flaps' && mode === '4') {
      // The reference sheet identifies a center detent in the three-position setup.
      // Neither intermediate detent's reported button is established for four positions.
      const middle = [2, 3].map(number => ({ device: 'sem', key: 'flaps-position-' + number,
        label: 'Flaps · intermediate ' + (number - 1), group, kind: 'button', needsCapture: true }));
      controls.splice(start + 1, 0, ...middle);
    }
  }
  return controls;
}

function inactive(control, setup) {
  if (control.device !== 'sem' || (control.group !== 'flaps' && control.group !== 'gear')) return false;
  const mode = setup[control.group] || '2';
  if (mode === 'axis') return control.kind !== 'axis';
  return Boolean(control.optionalPosition && mode !== '3');
}

function rawLabel(key) {
  const button = /^button(\d+)$/.exec(key);
  return button ? 'Button ' + button[1] : key;
}

/** A full sheet in reference inventory order. Original binding objects retain
 * origin, gesture and action context. Empty controls have rows: []. Unrecognized
 * imports retain the recorded controller and slot. Visual placement never reroutes them. */
export function buildSheet(profile, controlsByDevice, setup = {}, family = 'vkb') {
  const semInventory = controlsByDevice.sem || [];
  const pedalInventory = setup.pedalsEnabled ? controlsByDevice.pedals || [] : [];
  const boxInventory = setup.apachePlacement && setup.apachePlacement !== 'off' ? controlsByDevice.apache || [] : [];
  const inventory = [...(controlsByDevice.left || []), ...(controlsByDevice.right || []), ...configuredSem(semInventory, setup), ...pedalInventory, ...boxInventory];
  const entries = new Map();
  const semKeys = new Set(semInventory.filter(control => /^button\d+$/.test(control.key)).map(control => control.key));
  const savedDevices = new Map((profile?.devices || []).map(device => [device.slot, device]));
  const boxSlots = [...savedDevices.values()].filter(isApacheBox).map(d => d.slot);
  const boxKeys = new Map();
  const pedalSlots = [...savedDevices.values()].filter(d => matchesPedals(d, family)).map(d => d.slot);
  const pedalSlot = pedalSlots.length === 1 ? pedalSlots[0] : null;
  const toes = pedalInventory.some(c => c.needsCapture) ? pedalAxes(profile?.bindings || [], pedalSlot, setup.pedalAxes) : null;
  const matchingDevices = [...savedDevices.values()].filter(d => stickFamily(d) === family && hands.has(d.device));
  const uniqueSlots = new Set(matchingDevices.filter(d => matchingDevices.filter(other => other.device === d.device).length === 1).map(d => d.slot));
  const semHosts = matchingDevices.filter(d => uniqueSlots.has(d.slot) && hasSem(d.product));
  const semHostSlot = semHosts.length === 1 ? semHosts[0].slot : null;
  const inactiveEntries = new Map();
  const unidentified = new Map();
  for (const control of inventory) {
    if (control.device === 'sem' && setup.placement === 'off') continue;
    const wheel = setup[control.device + 'Wheel'];
    const key = family === 'vkb' && hands.has(control.device) && control.group === 'throttle' && isWheelAxis(wheel) ? wheel : control.key;
    const id = control.device + ':' + key;
    const entry = { ...control, family, key, id, rows: [] };
    if (control.device === 'apache') {
      entry.reportedInput = setup.apacheInputs?.[key] || key;
      boxKeys.set(entry.reportedInput, key);
    }
    if (control.device === 'pedals' && control.needsCapture) {
      entry.reportedInput = toes.get(key) || null;
      entry.needsCapture = !entry.reportedInput;
      if (entry.needsCapture && profile?.source?.path === falconStarterId) {
        entry.suggestedAction = falconStarterActions[key]?.label;
      }
      entry.otherToeInput = toes.get(key === 'left-toe' ? 'right-toe' : 'left-toe') || null;
    }
    if (inactive(control, setup)) inactiveEntries.set(id, { ...entry, group: 'inactive' });
    else entries.set(id, entry);
  }
  for (const row of profile?.bindings || []) {
    if (!row.input) continue;
    const key = canonical(row.input);
    const saved = savedDevices.get(row.slot);
    if (isPedals(saved) && (!pedalInventory.length || !matchesPedals(saved, family))) continue;
    if (isApacheBox(saved) && !boxInventory.length) continue;
    let device = saved && !uniqueSlots.has(row.slot) ? 'unknown' : saved?.device || row.device || 'unknown';
    if (boxSlots.length === 1 && boxSlots[0] === row.slot && boxInventory.length) device = 'apache';
    if (pedalSlot && row.slot === pedalSlot && pedalInventory.length) device = 'pedals';
    else if (device === 'pedals') device = 'unknown';
    const unrecorded = !saved || (!saved.product && !saved.family && !hands.has(saved.device));
    const signedSem = row.physicalDevice === 'sem' && (unrecorded || uniqueSlots.has(row.slot));
    if (family === 'vkb' && semInventory.length && (signedSem || (row.slot === semHostSlot && semKeys.has(key)))) {
      if (setup.placement === 'off') continue;
      device = 'sem';
    }
    let physicalKey = device === 'sem' && row.physicalKey ? row.physicalKey : key;
    if (device === 'apache') physicalKey = boxKeys.get(key) || 'raw-' + key;
    if (device === 'pedals' && toes) {
      const toe = [...toes].find(([, axis]) => axis === key)?.[0];
      physicalKey = row.physicalDevice === 'pedals' && row.physicalKey ? row.physicalKey : toe || key;
    }
    const id = (device === 'unknown' ? 'js' + row.slot : device) + ':' + physicalKey;
    const known = entries.get(id) || inactiveEntries.get(id);
    if (known) { known.rows.push(row); continue; }
    if (!unidentified.has(id)) {
      unidentified.set(id, { id, device, key, label: rawLabel(key), group: 'unmapped', kind: 'raw', slot: row.slot,
        productName: saved?.product?.split('{')[0].trim() || '', rows: [] });
    }
    unidentified.get(id).rows.push(row);
  }
  return [...entries.values(), ...[...inactiveEntries.values()].filter(entry => entry.rows.length), ...unidentified.values()];
}

/** Translate DirectInput events from the CURRENT host. The input monitor can
 * display the original event even for neutral hats and unknown object types. */
export function physicalInput(event, devices, controlsByDevice, family = 'vkb') {
  if (!event) return null;
  const source = devices?.find(d => d.id === event.id);
  let host = uniqueHand(source, family, devices);
  if (controlsByDevice.pedals && matchesPedals(source, family) &&
      !devices.some(d => d.id !== source.id && matchesPedals(d, family))) host = 'pedals';
  if (family === 'thrustmaster' && controlsByDevice.apache && isApacheBox(source) &&
      devices.filter(isApacheBox).length === 1) host = 'apache';
  let raw;
  if (event.type === 'button' && Number.isInteger(event.button) && event.button > 0) {
    raw = 'button' + event.button;
  } else if (event.type === 'hat' && Number.isInteger(event.hat) && event.hat > 0 && event.direction) {
    const direction = directionNames[String(event.direction).toLowerCase()];
    if (!direction) return null;
    raw = 'hat' + event.hat + '_' + direction;
  } else if (event.type === 'axis' && event.axis) {
    raw = canonical(String(event.axis));
  } else {
    return null;
  }
  const sem = hands.has(host) && hasSem(source?.name) && controlsByDevice.sem?.some(control => control.key === raw);
  return { device: sem ? 'sem' : host, key: raw, host, raw };
}
