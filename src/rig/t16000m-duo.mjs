import { modelAssetsByRig, t16000mDuoId } from './model-assets.mjs';
import { createSchematic } from './schematic.js';
import { t16000mControls } from './t16000m.mjs';
import { apachePanel, apacheControls, apacheAnchors, apacheGroup } from './apache-box.mjs';

// Local +Z faces the pilot. Each pair is a point on the mesh and the outward
// normal at that point. Both exports have the same base, slider, and shaft.
const baseMarkers = {
  'base-left-far-outer':   [[-.628,-.555,-.358], [-.27,.93,-.25]],
  'base-left-far-middle':  [[-.532,-.509,-.278], [-.31,.93,-.20]],
  'base-left-far-inner':   [[-.422,-.461,-.190], [-.29,.94,-.16]],
  'base-left-near-outer':  [[-.646,-.547,-.174], [-.30,.95,-.11]],
  'base-left-near-middle': [[-.554,-.505,-.086], [-.34,.94,-.08]],
  'base-left-near-inner':  [[-.436,-.453, .064], [-.36,.93, .01]],
  'base-right-far-inner':  [[ .430,-.463,-.190], [ .29,.94,-.16]],
  'base-right-far-middle': [[ .532,-.509,-.278], [ .31,.93,-.20]],
  'base-right-far-outer':  [[ .628,-.556,-.358], [ .26,.93,-.25]],
  'base-right-near-inner': [[ .438,-.454, .064], [ .35,.94, .00]],
  'base-right-near-middle':[[ .554,-.505,-.086], [ .35,.93,-.08]],
  'base-right-near-outer': [[ .648,-.549,-.174], [ .30,.95,-.12]],
  throttle:                [[ .000,-.434, .610], [-.01,.96, .30]],
  motion:                  [[ .006,-.434, .103], [ .11,.00, .99]],
};
const rightGripMarkers = {
  trigger:       [[-.001,.543,-.445], [.00,-.15,-.99]],
  'face-left':   [[-.143,.827,-.193], [-.60,.56,.57]],
  'face-right':  [[ .143,.826,-.194], [ .62,.54,.56]],
  'face-center': [[ .001,.753,-.037], [ .02,.87,.50]],
  'pov-hat':     [[ .000,.931,-.137], [ .00,.85,.53]],
};

const anchors = { left: {}, right: {}, apache: apacheAnchors };
const surfaceNormals = { left: {}, right: {}, apache: Object.fromEntries(Object.keys(apacheAnchors).map(key => [key, [0,1,0]])) };
for (const hand of ['left', 'right']) {
  for (const [group, [point, normal]] of Object.entries(baseMarkers)) {
    anchors[hand][group] = point;
    surfaceNormals[hand][group] = normal;
  }
}
// The grip was reflected about the shaft (x = -.0005). B3 remains on the
// pilot's left and B4 on the right, so those caps trade geometry on the mirror.
const mirroredFace = { 'face-left': 'face-right', 'face-right': 'face-left' };
for (const [group, [point, normal]] of Object.entries(rightGripMarkers)) {
  anchors.right[group] = point;
  surfaceNormals.right[group] = normal;
  const leftGroup = mirroredFace[group] || group;
  anchors.left[leftGroup] = [-.001 - point[0], point[1], point[2]];
  surfaceNormals.left[leftGroup] = [-normal[0], normal[1], normal[2]];
}

function buildSchematic(hand, { append, housing, box, disk, control }) {
  const frame = 0x263747, grip = 0x354858, cap = 0x687887, orange = 0xcd792d;
  if (hand === 'apache') {
    append(box(1.82,.24,1.74).translate(0,-.11,-.075), frame);
    for (const [label, kind] of apachePanel) {
      control(apacheGroup(label), kind === 'dial' ? disk(.063,.08) : box(.13,.055,.13), .055, cap);
    }
    return;
  }
  append(housing([[-.95,0,0,.68,.70],[-.82,0,0,.80,.81],[-.66,0,.01,.825,.80],
    [-.60,0,.01,.71,.69],[-.49,0,.04,.47,.49],[-.42,0,.05,.30,.31]]), frame);
  append(disk(.25,.035).translate(0,-.422,.053), orange);
  append(disk(.067,.20).translate(0,-.345,.053), frame);
  const palm = hand === 'right' ? .035 : -.035;
  append(housing([[-.275,palm,.049,.21,.30],[-.212,palm,.049,.25,.31],
    [-.165,palm,.049,.23,.27],[-.13,0,.042,.15,.18],[.15,0,-.002,.138,.17],
    [.44,0,-.085,.16,.19],[.58,0,-.171,.20,.20],[.69,0,-.19,.175,.21],
    [.83,0,-.225,.16,.16],[.89,0,-.274,.13,.098]]), grip);
  for (const key of Object.keys(baseMarkers)) {
    if (key.startsWith('base-')) control(key, box(.088,.034,.118), .034, cap);
  }
  control('throttle', box(.16,.052,.19), .052, cap);
  for (const group of ['face-left','face-right','face-center']) {
    control(group, box(.075,.045,.08), .045, cap);
  }
  control('pov-hat', disk(.053,.051,16), .051, cap);
  control('trigger', box(.115,.065,.16), .065, orange);
}

function deviceSpec(hand) {
  const name = hand === 'left' ? 'Left' : 'Right';
  return { name, focus: name, prefix: name.charAt(0), model: modelAssetsByRig[t16000mDuoId][hand],
    scale: 1, bounds: [[-.826,-.952,-.824],[.826,.949,.825]] };
}

export const t16000mDuo = {
  id: t16000mDuoId, family: 'thrustmaster', name: 'Thrustmaster T.16000M FCS Space Sim Duo',
  shortName: 'T.16000M FCS Duo', gamePreset: 'builtin:t16000m-dual', starterLayout: 'starter:t16000m-duo',
  devices: { left: deviceSpec('left'), right: deviceSpec('right'),
    apache: { name: 'Apache Button Box', focus: 'Box', prefix: 'MFD', model: modelAssetsByRig[t16000mDuoId].apache,
      scale: .85, bounds: [[-.913,-.230,-.952],[.912,.230,.951]] } },
  controlsByDevice: { ...t16000mControls, apache: apacheControls }, anchors, surfaceNormals,
  deskPositions: placement => ({ left: [-.99,0], right: [.99,0],
    ...(['left', 'right'].includes(placement) ? { apache: [placement === 'left' ? -2.70 : 2.70,.05] } : {}) }),
  markerFacing: (hand, group) => surfaceNormals[hand][group],
  createFallback: hand => createSchematic(hand, { anchors, surfaceNormals, build: buildSchematic }),
};
