import { isT16000m } from './device-identity.mjs';

// A Duo has two Windows instance IDs but one USB product ID. SC identifies its
// XML rows by slot. Keep the pilot's two confirmations independent.
export function duoSignature(devices) {
  return JSON.stringify([...devices].filter(isT16000m)
    .sort((a, b) => a.slot - b.slot)
    .map(d => [d.slot, d.product.toLowerCase(), d.device]));
}

export function confirmedDuoDevices(devices, pairing) {
  if (!pairing || pairing.signature !== duoSignature(devices)) return devices;
  const roles = new Map();
  for (const hand of ['left', 'right']) {
    const slot = pairing[hand];
    if (slot == null) continue;
    const match = devices.find(d => d.slot === slot && isT16000m(d));
    if (!match || roles.has(slot) || (match.device !== 'unknown' && match.device !== hand) ||
        devices.some(d => d.slot !== slot && d.device === hand && isT16000m(d))) return devices;
    roles.set(slot, hand);
  }
  return devices.map(d => roles.has(d.slot) && d.device === 'unknown'
    ? { ...d, device: roles.get(d.slot), confirmedDuoSlot: true } : d);
}

export function pairDuoProfile(profile, pairing) {
  if (!pairing) return profile;
  const devices = confirmedDuoDevices(profile.devices, pairing);
  const hands = new Map(devices.filter(d => d.confirmedDuoSlot).map(d => [d.slot, d.device]));
  if (!hands.size) return profile;
  const unknown = devices.filter(d => d.device === 'unknown').map(d => d.slot);
  const diagnostics = (profile.diagnostics || []).filter(d => !d.startsWith('Unidentified saved joystick slots:'));
  if (unknown.length) diagnostics.push('Unidentified saved joystick slots: ' + unknown.join(', ') + '.');
  return { ...profile, devices, diagnostics,
    bindings: profile.bindings.map(row => hands.has(row.slot) ? { ...row, device: hands.get(row.slot) } : row) };
}

export function pairWindowsSticks(devices, pairing = {}) {
  return devices.map(d => {
    if (!isT16000m(d) || !d.id) return d;
    const left = d.id === pairing.left, right = d.id === pairing.right;
    return { ...d, confirmedHand: left === right ? undefined : left ? 'left' : 'right' };
  });
}
