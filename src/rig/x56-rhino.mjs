import { modelAssetsByRig, x56Id } from './model-assets.mjs';
import { createSchematic } from './schematic.js';
import { x56ControlsByDevice } from './x56-controls.mjs';

// +Z faces the pilot. A location and an outward direction identify each
// physical control, including switches with several DirectInput numbers.
const stick = {
  motion:    [[ .006,-.447, .046], [0,.25,1]],
  trigger:   [[ .024, .437,-.358], [0,.15,-1]],
  a:         [[-.015, .889,-.182], [0,.55,.83]],
  b:         [[ .267, .699,-.404], [1,.12,-.1]],
  ministick: [[-.223, .376,-.159], [-.79,.58,-.17]],
  pinky:     [[ .024,-.062,-.226], [0,.08,-1]],
  lever:     [[-.059, .000,-.397], [-.2,.1,-1]],
  h1:        [[ .126, .897,-.172], [.12,.55,.83]],
  h2:        [[ .134, .733,-.129], [.04,.51,.86]],
  'pov-hat': [[-.104, .776,-.162], [-.33,.73,.60]],
};

// The staggered TGL row starts nearest the pilot. The first switch sits
// under RTY 1 when viewed from above, so approach it from the right.
const throttle = {
  'left-lever':  [[-.306, .302, .109], [-.22,.77,.60]],
  'right-lever': [[ .087, .331, .161], [-.09,.72,.69]],
  rty1: [[ .364, .536, .028], [.02,.98,.17]],
  rty2: [[ .490, .211, .011], [.98,.17,-.02]],
  h3: [[ .350, .074, .101], [.96,-.22,.26]],
  h4: [[ .343,-.035, .105], [.95,-.28,.15]],
  e: [[ .260, .092, .164], [.72,-.19,.67]],
  ministick: [[ .251,-.015, .252], [.56,.05,.82]],
  slider: [[ .350, .254, .219], [.74,.31,.60]],
  h: [[ .173, .228,-.189], [0,-.13,-.99]],
  i: [[ .017, .220,-.189], [0,-.15,-.99]],
  rocker: [[-.277, .216,-.205], [.02,-.18,-.98]],
  scroll: [[-.527, .235,-.070], [-1,.05,0]],
  sw12: [[-.105,-.134, .548], [0,1,.3]],
  sw34: [[ .094,-.134, .556], [0,1,.3]],
  sw56: [[ .295,-.134, .551], [0,1,.3]],
  tgl1: [[ .370,-.114, .018], [.62,1,.16]],
  tgl2: [[ .474,-.116,-.114], [.26,1,.16]],
  tgl3: [[ .370,-.112,-.283], [.26,1,.16]],
  tgl4: [[ .475,-.113,-.418], [.26,1,.16]],
  mode: [[-.475,-.155, .517], [0,1,.35]],
  rty3: [[ .478,-.112, .206], [.22,1,.18]],
  rty4: [[ .352,-.116, .314], [.22,1,.18]],
};

const anchors = { left: {}, right: {} };
const surfaceNormals = { left: {}, right: {} };
for (const [device, layout] of Object.entries({ left: throttle, right: stick })) {
  for (const [key, [point, normal]] of Object.entries(layout)) {
    anchors[device][key] = point;
    surfaceNormals[device][key] = normal;
  }
}

// The fallback uses the same positions as the scan, so controls stay
// selectable if the model cannot be loaded.
function buildSchematic(device, { append, housing, box, disk, control }) {
  const body = 0x253443, grip = 0x3c4d62, cap = 0x839cb2, metal = 0xb5c7cc;
  const block = (x,y,z,w,h,d,color) => append(box(w,h,d).translate(x,y,z), color);
  if (device === 'right') {
    block(0,-.736,0,1.19,.32,1.43,body);
    append(disk(.33,.065).translate(0,-.56,-.038), grip);
    append(disk(.092,.27).translate(0,-.408,-.038), metal);
    append(disk(.176,.076).translate(0,-.298,-.038), grip);
    append(housing([
      [-.27,0,-.045,.14,.15],[-.13,0,-.045,.16,.17],[.17,-.01,-.096,.15,.15],
      [.47,.024,-.21,.127,.142],[.58,.027,-.30,.17,.165],[.70,.027,-.36,.212,.191],
      [.82,.027,-.37,.209,.15],[.90,.027,-.333,.162,.071]
    ]),grip);
    block(.069,-.166,-.011,.49,.055,.53,body);
    control('trigger',box(.103,.05,.206),.05,cap);
    control('lever',box(.058,.053,.204),.053,metal);
    for (const id of ['a','b','pinky','h1','h2','pov-hat','ministick']) {
      control(id,disk(id==='pov-hat' ? .076 : .05,.074),.074,id==='a' || id==='pov-hat' ? metal : cap);
    }
    return;
  }
  block(0,-.395,0,1.18,.306,1.43,body);
  for (const x of [-.286,.086]) {
    block(x,-.238,0,.154,.04,.703,0x101b28);
    block(x,-.13,.066,.091,.245,.09,cap);
    append(housing([[-.04,x,.098,.148,.092],[.103,x,.052,.179,.176],
      [.226,x,.013,.18,.168],[.316,x,.027,.173,.108],[.369,x,.035,.163,.075]]),grip);
  }
  block(.305,.267,.011,.206,.344,.154,grip);
  block(.258,.078,.097,.104,.207,.121,grip);
  for (const x of [-.213,-.008,.193,.397]) {
    block(x,-.119,.559,.02,.02,.206,metal);
    for (const z of [.456,.662]) block(x,-.181,z,.02,.13,.02,metal);
  }
  for (const key of Object.keys(throttle)) {
    if (key.endsWith('-lever')) continue;
    const toggle = /^(sw|tgl)/.test(key);
    const radius = toggle ? .018 : /^(rty|mode)/.test(key) ? .062 : .037;
    const length = toggle ? .154 : key === 'ministick' ? .165 : .095;
    control(key,disk(radius,length),length,toggle || key==='rty1' ? metal : cap);
  }
}

export const x56Rhino = {
  id: x56Id, family: 'x56', name: 'Logitech / Saitek X56 Rhino HOTAS',
  shortName: 'X56 Rhino HOTAS', starterLayout: 'starter:x56',
  devices: {
    left: { name: 'Left throttle', focus: 'Throttle', prefix: 'T',
      focusView: [.72,.78,1], compactUnassigned: true,
      model: modelAssetsByRig[x56Id].left, scale: 1, bounds: [[-.613,-.549,-.734],[.599,.550,.765]] },
    right: { name: 'Right stick', focus: 'Stick', prefix: 'R',
      model: modelAssetsByRig[x56Id].right, scale: 1, bounds: [[-.610,-.897,-.772],[.610,.940,.727]] },
  },
  controlsByDevice: x56ControlsByDevice, anchors, surfaceNormals,
  deskPositions: () => ({ left: [-.88,0], right: [.88,0] }),
  markerFacing: (device, group) => surfaceNormals[device][group],
  createFallback: device => createSchematic(device, { anchors, surfaceNormals, build: buildSchematic }),
};
