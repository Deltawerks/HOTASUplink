export const falconPedalName = 'VPC R1-FALCON Pedals';
export const logitechPedalName = 'Logitech G Pro Flight Rudder Pedals';

// The owner's controller reports exactly "MFD" in Windows Game Controllers.
export function isApacheBox(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  return /^MFD$/i.test(product.split('{')[0].trim());
}

export function isStickFamily(family) {
  return ['vkb', 'virpil', 'thrustmaster', 'x56', 'sol-r'].includes(family);
}

// The Sol-R base's handedness switch changes both its PID and the [L]/[R]
// in its Windows name. The R in the model name alone is never a hand.
// https://absolutegaming.store/starcitizen6-solr2.html
function solRIdentity(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const guid = product.match(/\{([\da-f]{4})([\da-f]{4})-/i);
  const vid = (device?.vid || guid?.[2] || '').toLowerCase();
  const pid = (device?.pid || guid?.[1] || '').toLowerCase();
  if (vid && vid !== '044f') return null;
  const name = product.split('{')[0].trim().toLowerCase().replace(/\s+flight\s*stick\b/, '');
  const match = /^(?:thrustmaster\s+)?sol[- ]?r(?:\s*[12])?(?:\s*\[([lr])\]|\s+(left|right|l|r))?$/.exec(name);
  const label = match?.[1] || match?.[2];
  const hand = label ? (label[0] === 'l' ? 'left' : 'right') : null;
  if (!pid) return match ? hand || 'unknown' : null;
  if (vid !== '044f' || (!match && /\b(?:sol[- ]?r|t\.?16000m|twcs)\b/.test(name))) return null;
  const byProduct = pid === '042a' ? 'left' : pid === '0422' ? 'right' : null;
  return hand && hand !== byProduct ? null : byProduct;
}

export function isSolR(device) {
  return solRIdentity(device) !== null;
}

export function solRHand(device) {
  const hand = solRIdentity(device);
  return hand === 'unknown' ? null : hand;
}

// Both the Saitek Rhino and Logitech X56 report two distinct USB products.
// DirectInput encodes the PID before the VID in Star Citizen's Product GUID.
// Older exports can have a product name alone. A bare "X56" has no known side.
export function x56Role(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const guid = product.match(/\{([\da-f]{4})([\da-f]{4})-/i);
  const vid = (device?.vid || guid?.[2] || '').toLowerCase();
  const pid = (device?.pid || guid?.[1] || '').toLowerCase();
  if (vid && vid !== '0738') return null;
  const name = product.split('{')[0].replace(/[\s.-]/g, '').toLowerCase();
  const match = /^(?:logitechg?|madcatz|saitek)?(?:proflight)?x56(?:rhino)?(?:hotas)?(stick|joystick|throttle)(?:\(hid\))?$/.exec(name);
  const role = match ? match[1] === 'throttle' ? 'left' : 'right' : null;
  if (!pid) return role;
  if (vid !== '0738' || /x5[25]/.test(name)) return null;
  const byProduct = pid === '2221' ? 'right' : pid === 'a221' ? 'left' : null;
  return role && role !== byProduct ? null : byProduct;
}

export function isT16000m(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const guid = product.match(/\{([\da-f]{4})([\da-f]{4})-/i);
  const vid = (device?.vid || guid?.[2] || '').toLowerCase();
  const pid = (device?.pid || guid?.[1] || '').toLowerCase();
  if (vid && vid !== '044f') return false;
  if (pid) return vid === '044f' && pid === 'b10a';
  const name = product.split('{')[0].trim();
  return /^(?:Thrustmaster\s+)?T\.?16000M(?:\s+FCS)?(?:\s+(?:left|right|[lr]h?))?$/i.test(name);
}

export function isFalconPedals(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const guid = product.match(/\{([\da-f]{4})([\da-f]{4})-/i);
  const vid = (device?.vid || guid?.[2] || '').toLowerCase();
  const pid = (device?.pid || guid?.[1] || '').toLowerCase();
  if (vid && vid !== '3344') return false;
  if (vid === '3344' && pid === '01fa') return true;
  const name = product.split('{')[0].trim();
  return /^(?:(?:vpc|virpil)\s+)?r1[-\s]+falcon\s+(?:rudder\s+)?pedals$/i.test(name);
}

// Logitech kept the Saitek USB identity. A matching product name alone is
// useful for older layout exports, but never overrides a different USB ID.
export function isLogitechPedals(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const guid = product.match(/\{([\da-f]{4})([\da-f]{4})-/i);
  const vid = (device?.vid || guid?.[2] || '').toLowerCase();
  const pid = (device?.pid || guid?.[1] || '').toLowerCase();
  if (vid && vid !== '06a3') return false;
  if (pid) return vid === '06a3' && pid === '0763';
  const name = product.split('{')[0].trim().replace(/\s+/g, ' ');
  return /^(?:(?:logitech(?: ?g)?|saitek|mad ?catz) )?pro ?flight rudder pedals(?: \((?:usb|hid)\))?$/i.test(name) ||
    /^logitech(?: ?g)? flight rudder pedals$/i.test(name);
}

export function isPedals(device) {
  return isFalconPedals(device) || isLogitechPedals(device);
}

export function matchesPedals(device, family) {
  if (family === 'sol-r') return isLogitechPedals(device);
  return (family === 'virpil' || family === 'vkb') && isFalconPedals(device);
}

// A VIRPIL grip can report the name of its base. A vendor ID alone also covers
// pedals, throttles and panels, so it cannot identify a stick or its hand.
export function stickFamily(device) {
  const product = typeof device === 'string' ? device : device?.product || device?.name || '';
  const name = product.split('{')[0];
  const vid = (typeof device === 'object' && device?.vid || product.match(/\{[\da-f]{4}([\da-f]{4})-/i)?.[1] || '').toLowerCase();
  if (isApacheBox(device)) return null;
  if (vid === '0738' || (!vid && /\bx[- ]?56\b/i.test(name))) return x56Role(device) ? 'x56' : null;
  if (isT16000m(device)) return 'thrustmaster';
  if (isSolR(device)) return 'sol-r';
  if (isPedals(device) || /\b(?:pedals?|rudder)\b/i.test(name)) return null;
  if (vid === '231d' || (!vid && /vkb/i.test(name))) return 'vkb';
  if (vid === '3344' || (!vid && /\b(?:vpc|virpil)\b/i.test(name))) {
    if (/\b(?:throttle|panel|collective)\b/i.test(name)) return null;
    return /\b(?:stick|joystick|alpha|warbrd|grip)\b|\bMT-50CM3\b/i.test(name) ? 'virpil' : null;
  }
  // Uplink's manually assigned, unnamed slots predate the controller selector.
  if (!product && (device?.device === 'left' || device?.device === 'right')) return device.family || 'vkb';
  return null;
}

export function stickHand(device) {
  const family = stickFamily(device);
  if (!family) return 'unknown';
  if (family === 'x56') return x56Role(device) || 'unknown';
  if (family === 'sol-r') return solRHand(device) || 'unknown';
  if ((device?.confirmedHand === 'left' || device?.confirmedHand === 'right') && isT16000m(device)) return device.confirmedHand;
  const name = (typeof device === 'string' ? device : device?.product || device?.name || '').split('{')[0];
  const left = /\b(?:l|lh|left)\b/i.test(name);
  const right = /\b(?:r|rh|right)\b/i.test(name);
  return left === right ? 'unknown' : left ? 'left' : 'right';
}
