import { modelAssetsByRig, solRDuoId } from './model-assets.mjs';
import { createSchematic } from './schematic.js';
import { solRControlsByDevice } from './sol-r-controls.mjs';
import { isLogitechPedals, logitechPedalName } from './device-identity.mjs';
import { solRPedalStarterId } from './falcon-starter.mjs';

// +Z faces the pilot. Only the lower grip button changes sides. The hand
// switch on the base changes the POV function, not the physical hat positions.
const locations = {
  motion:       [[-.0096, -.3656,  .2266], [0,.19,1]],
  trigger:      [[     0,  .4221, -.2418], [.75,-.1,-1]],
  lever:        [[     0,  .4725, -.4627], [.25,.06,-1]],
  ministick:    [[     0,  .8562,  .0611], [0,.43,.90]],
  'left-hat':   [[-.1625,  .8172,  .0660], [0,.42,.91]],
  'right-hat':  [[ .1609,  .8162,  .0640], [0,.36,.93]],
  'face-left':  [[-.1102,  .6975,  .1086], [0,.32,.95]],
  'face-right': [[ .1109,  .7007,  .1082], [0,.35,.94]],
  scroll:       [[ .0008,  .6359,  .1486], [0,.65,.76]],
  switch1:      [[-.5565, -.5354, -.2960], [0,1,-.12]],
  switch3:      [[-.3903, -.5361, -.2960], [0,1,-.21]],
  switch14:     [[ .3919, -.5352, -.2960], [0,1,-.14]],
  switch12:     [[ .5500, -.5365, -.2960], [0,1,-.12]],
  encoder:      [[-.4565, -.4810,  .2879], [0,1,.01]],
  selector:     [[ .4581, -.4801,  .2927], [0,1,.01]],
  throttle:     [[     0, -.5638,  .3976], [0,1,.10]],
};
const columns = [-.545, -.393, .393, .545];
for (const [z, row] of [[-.107, [5,6,17,16]], [.082, [7,8,19,18]]]) {
  row.forEach((n, i) => {
    locations['base' + n] = [[columns[i], -.544, z], [0,1,.01]];
  });
}

const anchors = {
  left: {}, right: {},
  // Mark the sliding assembly below the mechanical tension dial.
  pedals: { rudder: [0,-.3143,-.1834], 'left-toe': [-.5795,.3893,-.4423], 'right-toe': [.5795,.389,-.4423] },
};
const surfaceNormals = {
  left: {}, right: {},
  pedals: { rudder: [0,1,.01], 'left-toe': [0,.70,.71], 'right-toe': [0,.70,.71] },
};
for (const hand of ['left', 'right']) {
  const sign = hand === 'left' ? 1 : -1;
  anchors[hand].pinky = [sign*.1065, -.0527, -.0346];
  surfaceNormals[hand].pinky = [sign*.79, 0, -.61];
  for (const [key, [point, normal]] of Object.entries(locations)) {
    anchors[hand][key] = point;
    surfaceNormals[hand][key] = normal;
  }
}

function buildSchematic(hand, { append, housing, box, disk, control }) {
  const shell = 0xabb8c8, cap = 0x253447, orange = 0xff8020, trim = 0x259fba;
  if (hand === 'pedals') {
    append(box(1.68,.14,.78).translate(0,-.47,-.55),cap);
    append(box(.54,.10,.68).translate(0,-.366,-.476),shell);
    append(disk(.21,.121).translate(0,-.254,-.478),cap);
    append(disk(.184,.035).translate(0,-.184,-.478),shell);
    append(box(1.19,.09,.14).translate(0,-.316,-.226),cap);
    for (const x of [-.58,.58]) {
      append(box(.54,.14,1.88).translate(x,-.47,0),cap);
      append(box(.27,.33,.35).translate(x,-.24,-.22),cap);
      append(box(.46,.10,.32).rotateX(.41).translate(x,-.13,.05),cap);
      append(box(.28,.12,.68).rotateX(-.785).translate(x,.12,-.26),cap);
      append(box(.46,.12,.31).rotateX(-.785).translate(x,.389,-.527),cap);
      for (const y of [.395,.435,.475]) {
        append(box(.34,.015,.022).rotateX(-.785).translate(x,y,-y-.045),trim);
      }
    }
    return;
  }
  const side = hand === 'right' ? 1 : -1;
  append(housing([[-.946,0,0,.64,.66],[-.883,0,0,.69,.70],[-.679,0,0,.69,.70],
    [-.609,0,0,.658,.664]]), shell);
  append(box(1.245,.016,1.22).translate(0,-.606,0),cap);
  append(disk(.279,.033).translate(0,-.578,.039),trim);
  append(disk(.084,.29).translate(0,-.45,.038),cap);
  append(disk(.186,.093).translate(0,-.390,.038),shell);
  append(housing([[-.346,0,.038,.146,.155],[-.249,0,.04,.153,.16],
    [-.21,.07*side,.047,.25,.25],[-.155,.07*side,.047,.25,.25],
    [-.10,0,.068,.132,.15],[.34,0,.068,.132,.15],[.51,0,.025,.119,.16],
    [.59,0,-.12,.177,.25],[.71,0,-.182,.25,.25],[.85,0,-.15,.247,.173],
    [.937,0,-.072,.148,.097]]),shell);
  append(box(.26,.068,.21).translate(-side*.118,.35,.032),cap);
  append(box(.21,.054,.36).translate(side*.20,-.123,.047),cap);
  for (const key of Object.keys(locations)) {
    if (key.startsWith('switch')) control(key, box(.093,.089,.044),.089,cap);
    if (key.startsWith('base')) control(key, box(.121,.055,.141),.055,trim);
  }
  for (const key of ['encoder','selector']) control(key,disk(.070,.13),.13,cap);
  control('throttle',box(.225,.076,.113),.076,cap);
  control('trigger',box(.088,.068,.196),.068,orange);
  control('lever',box(.052,.050,.213),.05,cap);
  control('pinky',box(.072,.038,.046),.038,cap);
  for (const key of ['ministick','left-hat','right-hat']) control(key,disk(.065,.10),.10,cap);
  for (const key of ['face-left','face-right']) control(key,disk(.034,.075),.075,orange);
  control('scroll',box(.048,.085,.09),.085,cap);
}

function device(hand) {
  const name = hand === 'left' ? 'Left' : 'Right';
  return { name, focus: name, prefix: name.charAt(0), model: modelAssetsByRig[solRDuoId][hand],
    scale: 1, bounds: [[-.697,-.950,-.706],[.696,.950,.709]], compactUnassigned: true };
}

export const solRDuo = {
  id: solRDuoId, family: 'sol-r', name: 'Thrustmaster Sol-R 2 HOSAS Space Sim Duo',
  shortName: 'Sol-R 2 HOSAS Duo', starterLayout: 'starter:sol-r',
  devices: {
    left: { ...device('left'), mirrorOf: 'right', mirrorNode: 'Grip' },
    right: device('right'),
    pedals: { name: logitechPedalName, code: 'Pedals', focus: 'Pedals', prefix: 'Pedals', matches: isLogitechPedals,
      starterLayout: solRPedalStarterId, model: modelAssetsByRig[solRDuoId].pedals, scale: .92,
      bounds: [[-.866,-.542,-.952],[.865,.544,.952]] },
  },
  controlsByDevice: {
    ...solRControlsByDevice,
    pedals: [
      { device: 'pedals', key: 'rotz', kind: 'axis', group: 'rudder', label: 'Rudder axis', prompt: 'Slide the rudder pedals' },
      { device: 'pedals', key: 'x', kind: 'axis', group: 'left-toe', label: 'Left toe brake' },
      { device: 'pedals', key: 'y', kind: 'axis', group: 'right-toe', label: 'Right toe brake' },
    ],
  },
  anchors, surfaceNormals,
  deskPositions(_placement, pedals) {
    if (pedals) return { left: [-1.96,-.29], right: [1.96,-.29], pedals: [0,1.05] };
    return { left: [-.94,0], right: [.94,0] };
  },
  markerFacing: (hand, group) => surfaceNormals[hand][group],
  createFallback: hand => createSchematic(hand, { anchors, surfaceNormals, build: buildSchematic }),
};
