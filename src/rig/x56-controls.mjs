// X56 physical layout, Logitech manual pp. 3–4
// https://www.logitech.com/assets/65324/3/x56-hotas.pdf
// DirectInput numbers and axes cross-checked against the two device tables
// https://www.sportys.com/media/pdf/buttonconfig.pdf
// https://forum.dcs.world/applications/core/interface/file/attachment.php?id=98046
// Each USB device starts at button 1. The only POV is on the stick. H1–H4
// are ordinary groups of four buttons. Some drivers mirror the throttle mode
// onto stick B15–17; these aren't separate physical buttons on the stick.
const cardinal = ['up', 'right', 'down', 'left'];
const pov = [
  ['up', 'up'], ['rightup', 'up-right'], ['right', 'right'], ['rightdown', 'down-right'],
  ['down', 'down'], ['leftdown', 'down-left'], ['left', 'left'], ['leftup', 'up-left'],
];

function controlsFor(device) {
  const controls = [];
  function axis(key, group, label, extra = {}) {
    controls.push({ device, key, kind: 'axis', group, label, ...extra });
  }
  function button(number, group, label, extra = {}) {
    controls.push({ device, key: 'button' + number, kind: 'button', group, label, ...extra });
  }
  function slot(direction) {
    return { direction, hat: true, discoverable: true };
  }
  function directions(first, group, name, ways = cardinal) {
    ways.forEach((direction, index) => button(first + index, group, name + ' · ' + direction, slot(direction)));
  }
  function ministick(number, name, host) {
    button(number, 'ministick', name + ' · press', slot('press'));
    axis('rotx', 'ministick', name + ' · horizontal', {
      ...slot('horizontal'), prompt: 'Move the ' + host + ' ministick left or right',
    });
    axis('roty', 'ministick', name + ' · vertical', {
      ...slot('vertical'), prompt: 'Move the ' + host + ' ministick up or down',
    });
  }
  if (device === 'right') {
    axis('x', 'motion', 'Grip · X axis');
    axis('y', 'motion', 'Grip · Y axis');
    axis('rotz', 'motion', 'Grip · twist axis');
    button(1, 'trigger', 'Trigger');
    button(2, 'a', 'A · top button');
    button(3, 'b', 'B · side button');
    ministick(4, 'C ministick', 'right stick’s');
    button(5, 'pinky', 'D · pinky button');
    button(6, 'lever', 'Pinky lever');
    directions(7, 'h1', 'H1 upper hat');
    directions(11, 'h2', 'H2 lower hat');
    for (const [key, direction] of pov) {
      controls.push({ device, key: 'hat1_' + key, kind: 'hat', group: 'pov-hat',
        label: 'POV hat · ' + direction, ...slot(direction) });
    }
    return controls;
  }

  axis('x', 'left-lever', 'Left throttle lever', { prompt: 'Move the left throttle lever forward or back' });
  axis('y', 'right-lever', 'Right throttle lever', { prompt: 'Move the right throttle lever forward or back' });
  button(1, 'e', 'E · thumb button');
  button(2, 'rty1', 'RTY 1 · F press', slot('press'));
  axis('z', 'rty1', 'RTY 1 · top dial', slot('Turn'));
  button(3, 'rty2', 'RTY 2 · G press', slot('press'));
  axis('rotz', 'rty2', 'RTY 2 · bottom dial', slot('Turn'));
  button(4, 'i', 'I · middle finger button');
  button(5, 'h', 'H · index finger button');
  for (const n of [1, 3, 5]) {
    const group = 'sw' + n + (n + 1);
    const name = 'SW ' + n + '/' + (n + 1);
    button(5 + n, group, name + ' · SW' + n + ' up', slot('up'));
    button(6 + n, group, name + ' · SW' + (n + 1) + ' down', slot('down'));
  }
  for (const n of [1, 2, 3, 4]) directions(10 + 2 * n, 'tgl' + n, 'TGL ' + n, ['up', 'down']);
  directions(20, 'h3', 'H3 upper hat');
  directions(24, 'h4', 'H4 lower hat');
  directions(28, 'rocker', 'K1 pinky rocker', ['up', 'down']);
  button(30, 'scroll', 'Scroll wheel · forward', slot('up'));
  button(31, 'scroll', 'Scroll wheel · back', slot('down'));
  ministick(32, 'Throttle ministick', 'throttle');
  button(33, 'slider', 'SLD · slider switch');
  for (const [index, position] of ['M1', 'M2', 'S1'].entries()) {
    button(34 + index, 'mode', 'Mode switch · ' + position, { position, discoverable: true });
  }
  axis('slider1', 'rty3', 'RTY 3 · base dial');
  axis('slider2', 'rty4', 'RTY 4 · base dial');
  return controls;
}

export const x56ControlsByDevice = { left: controlsFor('left'), right: controlsFor('right') };
