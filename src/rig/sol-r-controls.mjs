// Sol-R Flightstick user manual, Test Input and button diagrams (pp. 17–22, 29–31).
// https://ts.thrustmaster.com/download/accessories/Manuals/SOL-R/Sol-R_FlightStick_user-manual_21L.pdf
// The underside hand selector moves the POV function to the outside hat.
// The printed button numbers on the grip and the base stay in place.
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
  function hat(side, first) {
    const group = side + '-hat';
    const outer = device === side;
    const title = (side === 'left' ? 'Left' : 'Right') + ' hat';
    button(first, group, title + ' · press', slot('press'));
    if (outer) {
      for (const [key, direction] of pov) {
        controls.push({ device, key: 'hat1_' + key, kind: 'hat', group, label: title + ' · POV ' + direction,
          ...slot(direction), hatMode: 'pov' });
      }
    }
    // Disabling POV in the Thrustmaster panel exposes four regular buttons.
    ['left', 'up', 'right', 'down'].forEach((direction, index) => {
      button(first + 1 + index, group, title + ' · ' + direction + (outer ? ' (POV off)' : ''),
        { ...slot(direction), ...(outer ? { hatMode: 'buttons' } : {}) });
    });
  }
  function rocker(first, name) {
    button(first, 'switch' + first, name + ' · up', { ...slot('up'), detailOnly: true });
    button(first + 1, 'switch' + first, name + ' · down', { ...slot('down'), detailOnly: true });
  }

  axis('x', 'motion', 'Grip · X axis');
  axis('y', 'motion', 'Grip · Y axis');
  axis('rotz', 'motion', 'Grip · twist axis');
  button(24, 'trigger', 'Main trigger · first stage', slot('press'));
  button(25, 'trigger', 'Main trigger · second stage', slot('second-press'));
  button(26, 'lever', 'Black trigger · pull', slot('Pull'));
  button(27, 'lever', 'Black trigger · push', slot('Push'));
  button(28, 'pinky', 'Lower grip button');
  button(29, 'ministick', 'Ministick · press', slot('press'));
  axis('rotx', 'ministick', 'Ministick · horizontal', {
    ...slot('horizontal'), prompt: 'Move the ' + device + ' ministick left or right',
  });
  axis('roty', 'ministick', 'Ministick · vertical', {
    ...slot('vertical'), prompt: 'Move the ' + device + ' ministick up or down',
  });
  hat('left', 30);
  hat('right', 40);
  button(35, 'face-left', 'Left face button');
  button(39, 'face-right', 'Right face button');
  button(36, 'scroll', 'Scroll wheel · press', slot('press'));
  button(37, 'scroll', 'Scroll wheel · up', slot('up'));
  button(38, 'scroll', 'Scroll wheel · down', slot('down'));

  // The Windows control panel names the physical throttle Z and the
  // optional encoder and wheel axes S0 and S1 (SLIDER1/2 in Star Citizen).
  axis('slider2', 'scroll', 'Scroll wheel · virtual axis', { ...slot('Axis'), virtualAxis: true });
  axis('z', 'throttle', 'Base throttle', { prompt: 'Slide the throttle on the ' + device + ' base' });
  rocker(1, 'Left outer switch');
  rocker(3, 'Left inner switch');
  rocker(14, 'Right inner switch');
  rocker(12, 'Right outer switch');
  for (const [row, numbers] of [['far', [5, 6, 17, 16]], ['near', [7, 8, 19, 18]]]) {
    numbers.forEach((number, i) => {
      const bank = i < 2 ? 'left' : 'right';
      const position = i === 0 || i === 3 ? 'outer' : 'inner';
      button(number, 'base' + number, `Base ${bank} · ${row} row, ${position}`);
    });
  }
  button(9, 'encoder', 'Base encoder · clockwise', slot('right'));
  button(10, 'encoder', 'Base encoder · counterclockwise', slot('left'));
  button(11, 'encoder', 'Base encoder · press', slot('press'));
  axis('slider1', 'encoder', 'Base encoder · virtual axis', { ...slot('Axis'), virtualAxis: true });
  for (let position = 1; position <= 4; position++) {
    button(19 + position, 'selector', 'Base selector · ' + position, { position, discoverable: true });
  }
  return controls;
}

export const solRControlsByDevice = { left: controlsFor('left'), right: controlsFor('right') };
