// T.16000M user manual, figures 3 and 4:
// https://ts.thrustmaster.com/download/accessories/Manuals/T16000M/T16000M-User_manual.pdf#page=2
// The underside selector changes the twelve base button numbers. Group IDs
// describe physical positions, viewed from the pilot with the throttle nearest.
const baseButtons = [
  // Bank, row, position in bank, right-hand number, left-hand number.
  ['left',  'far',  'outer',   5, 11],
  ['left',  'far',  'middle',  6, 12],
  ['left',  'far',  'inner',   7, 13],
  ['left',  'near', 'outer',  10, 16],
  ['left',  'near', 'middle',  9, 15],
  ['left',  'near', 'inner',   8, 14],
  ['right', 'far',  'inner',  13,  7],
  ['right', 'far',  'middle', 12,  6],
  ['right', 'far',  'outer',  11,  5],
  ['right', 'near', 'inner',  14,  8],
  ['right', 'near', 'middle', 15,  9],
  ['right', 'near', 'outer',  16, 10],
];

const povDirections = [
  ['up', 'up'], ['rightup', 'up-right'], ['right', 'right'], ['rightdown', 'down-right'],
  ['down', 'down'], ['leftdown', 'down-left'], ['left', 'left'], ['leftup', 'up-left'],
];

function controlsFor(device) {
  const button = (number, group, label) => ({ device, key: 'button' + number, kind: 'button', group, label });
  const axis = (key, group, label) => ({ device, key, kind: 'axis', group, label });
  const controls = [
    button(1, 'trigger', 'Trigger'),
    button(2, 'face-center', 'Center face button'),
    button(3, 'face-left', 'Left face button'),
    button(4, 'face-right', 'Right face button'),
  ];
  for (const [bank, row, position, rightNumber, leftNumber] of baseButtons) {
    const number = device === 'right' ? rightNumber : leftNumber;
    controls.push(button(number, `base-${bank}-${row}-${position}`, `Base ${bank} · ${row} row, ${position}`));
  }
  for (const [input, direction] of povDirections) {
    controls.push({ device, key: 'hat1_' + input, kind: 'hat', group: 'pov-hat',
      label: 'POV hat · ' + direction, direction, hat: true, discoverable: true });
  }
  controls.push(
    axis('x', 'motion', 'Grip · X axis'),
    axis('y', 'motion', 'Grip · Y axis'),
    axis('rotz', 'motion', 'Grip · twist axis'),
    axis('slider1', 'throttle', 'Base throttle · slider'),
  );
  return controls;
}

export const t16000mControls = { left: controlsFor('left'), right: controlsFor('right') };
