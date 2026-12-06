// Physical centers measured on the owner-supplied scan. Starter button numbers
// run left to right by row. The owner can identify the firmware's actual inputs.
export const apachePanel = [
  ['Left rear dial', 'dial', [-0.362, 0.215, -0.828]],
  ['Rear toggle', 'toggle', [0.000, 0.028, -0.828]],
  ['Right rear dial', 'dial', [0.359, 0.215, -0.828]],
  ['Upper left rocker', 'rocker', [-0.787, 0.112, -0.662]],
  ['Left front dial', 'dial', [-0.625, 0.232, -0.662]],
  ['Top row 1', 'key', [-0.453, 0.152, -0.662]],
  ['Top row 2', 'key', [-0.272, 0.152, -0.662]],
  ['Top row 3', 'key', [-0.094, 0.148, -0.662]],
  ['Top row 4', 'key', [0.087, 0.148, -0.662]],
  ['Top row 5', 'key', [0.263, 0.152, -0.662]],
  ['Top row 6', 'key', [0.444, 0.148, -0.662]],
  ['Right front dial', 'dial', [0.619, 0.232, -0.662]],
  ['Upper right rocker', 'rocker', [0.784, 0.112, -0.662]],
  ['Left edge 1', 'key', [-0.769, 0.152, -0.491]],
  ['Left inner 1', 'key', [-0.453, 0.153, -0.491]],
  ['Keypad 1', 'key', [-0.181, 0.153, -0.491]],
  ['Keypad 2 / N', 'key', [0.000, 0.153, -0.491]],
  ['Keypad 3', 'key', [0.175, 0.153, -0.491]],
  ['Right inner 1', 'key', [0.447, 0.152, -0.491]],
  ['Right edge 1', 'key', [0.766, 0.146, -0.491]],
  ['Left edge 2', 'key', [-0.769, 0.154, -0.312]],
  ['Left inner 2', 'key', [-0.453, 0.154, -0.312]],
  ['Keypad 4 / W', 'key', [-0.181, 0.154, -0.312]],
  ['Keypad 5', 'key', [0.000, 0.154, -0.312]],
  ['Keypad 6 / E', 'key', [0.175, 0.154, -0.312]],
  ['Right inner 2', 'key', [0.447, 0.154, -0.312]],
  ['Right edge 2', 'key', [0.766, 0.146, -0.312]],
  ['Left edge 3', 'key', [-0.769, 0.152, -0.138]],
  ['Left inner 3', 'key', [-0.453, 0.154, -0.138]],
  ['Keypad 7', 'key', [-0.181, 0.154, -0.138]],
  ['Keypad 8 / S', 'key', [0.000, 0.154, -0.138]],
  ['Keypad 9', 'key', [0.175, 0.154, -0.138]],
  ['Right inner 3', 'key', [0.447, 0.154, -0.138]],
  ['Right edge 3', 'key', [0.766, 0.148, -0.138]],
  ['Left edge 4', 'key', [-0.769, 0.150, 0.037]],
  ['Left inner 4', 'key', [-0.453, 0.154, 0.037]],
  ['Keypad CLR', 'key', [-0.181, 0.151, 0.037]],
  ['Keypad 0', 'key', [0.000, 0.151, 0.037]],
  ['Keypad ENT', 'key', [0.175, 0.151, 0.037]],
  ['Right inner 4', 'key', [0.447, 0.153, 0.037]],
  ['Right edge 4', 'key', [0.766, 0.146, 0.037]],
  ['Left edge 5', 'key', [-0.769, 0.148, 0.212]],
  ['Left inner 5', 'key', [-0.453, 0.152, 0.212]],
  ['Right inner 5', 'key', [0.447, 0.152, 0.212]],
  ['Right edge 5', 'key', [0.766, 0.145, 0.212]],
  ['Left edge 6', 'key', [-0.769, 0.148, 0.391]],
  ['Lower row 1', 'key', [-0.537, 0.148, 0.391]],
  ['Lower row 2', 'key', [-0.359, 0.148, 0.391]],
  ['Lower row 3', 'key', [-0.181, 0.148, 0.391]],
  ['Lower row 4', 'key', [-0.003, 0.148, 0.391]],
  ['Lower row 5', 'key', [0.172, 0.148, 0.391]],
  ['Lower row 6', 'key', [0.350, 0.148, 0.391]],
  ['Lower row 7', 'key', [0.531, 0.148, 0.391]],
  ['Right edge 6', 'key', [0.766, 0.146, 0.391]],
  ['Lower left rocker', 'rocker', [-0.791, 0.111, 0.569]],
  ['Bottom row 1', 'key', [-0.628, 0.148, 0.569]],
  ['Bottom row 2', 'key', [-0.453, 0.145, 0.569]],
  ['Bottom row 3', 'key', [-0.272, 0.145, 0.569]],
  ['Bottom row 4', 'key', [-0.094, 0.143, 0.569]],
  ['Bottom row 5', 'key', [0.084, 0.144, 0.569]],
  ['Bottom row 6', 'key', [0.263, 0.144, 0.569]],
  ['Bottom row 7', 'key', [0.441, 0.144, 0.569]],
  ['Bottom row 8', 'key', [0.619, 0.148, 0.569]],
  ['Lower right rocker', 'rocker', [0.784, 0.110, 0.569]],
];

// Keep the physical-to-Windows mapping one-to-one when the firmware uses
// a different order. Swapping also lets fully populated panels be identified.
export function assignApacheInput(mapping, key, raw) {
  if (!apacheControls.some(c => c.key === key) || !/^button[1-9]\d{0,2}$/.test(raw) || Number(raw.slice(6)) > 128) return mapping;
  const next = { ...mapping };
  const other = apacheControls.find(c => c.key !== key && (mapping[c.key] || c.key) === raw);
  if (other) next[other.key] = mapping[key] || key;
  next[key] = raw;
  return next;
}

export const apacheAnchors = {};
export const apacheControls = [];
const positions = { key: [''], dial: ['counterclockwise', 'clockwise'], toggle: ['up', 'down'], rocker: ['up', 'down'] };
export function apacheGroup(label) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}
for (const [label, kind, anchor] of apachePanel) {
  const group = apacheGroup(label);
  apacheAnchors[group] = anchor;
  for (const position of positions[kind]) {
    const key = 'button' + (apacheControls.length + 1);
    apacheControls.push({ device: 'apache', group, key, kind: 'button',
      label: position ? label + ' · ' + position : label });
  }
}
