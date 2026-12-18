import assert from 'node:assert/strict';
import test from 'node:test';
import { solRControlsByDevice as controls } from '../rig/sol-r-controls.mjs';
import { solRDuo } from '../rig/sol-r-duo.mjs';
import { ambiguousSolR, buildSheet, physicalInput } from './bindings.mjs';
import { applyDraft, draftDevices, previewEdit, resolveTarget } from './edit-draft.mjs';
import { preflightReport } from './preflight.mjs';
import { rigLabels } from './rig-labels.mjs';

const family = 'sol-r';
const hardware = [
  { id: 'L', name: 'Sol-R [L] Flightstick', vid: '044F', pid: '042A' },
  { id: 'R', name: 'Sol-R [R] Flightstick', vid: '044F', pid: '0422' },
  { id: 'other', name: 'T.16000M', confirmedHand: 'right' },
];
const devices = [
  { slot: 4, device: 'right', product: hardware[1].name },
  { slot: 2, device: 'left', product: hardware[0].name },
  { slot: 1, device: 'right', product: hardware[2].name },
];
const profile = { devices, bindings: [], source: { kind: 'active' } };
const setup = { leftWheel: 'slider2', rightWheel: 'slider1', apachePlacement: 'left' };
const sheet = buildSheet(profile, controls, setup, family);
const preflight = hardware => preflightReport({ hardware, profile, sheet, controllerSetup: { family } });

test('Sol-R grips swap sides while the faceplate, triggers and base retain their positions', () => {
  const { left, right } = solRDuo.anchors;
  assert.equal(solRDuo.devices.left.model, solRDuo.devices.right.model);
  assert.equal(solRDuo.devices.left.mirrorNode, 'Grip');
  assert.equal(Object.keys(left).length, 25);
  assert.equal(left.pinky[0], -right.pinky[0]);
  assert.ok(left.pinky[0] > 0);
  for (const id of Object.keys(right)) {
    if (id !== 'pinky') assert.deepEqual(left[id], right[id], id);
  }
  assert.ok(left.lever[2] < left.trigger[2]);
  assert.ok(left['left-hat'][0] < left['right-hat'][0]);
  for (const row of [[5,6,17,16], [7,8,19,18]]) {
    const xs = row.map(n => left['base' + n][0]);
    assert.deepEqual(xs, [...xs].sort((a,b) => a - b));
  }
  assert.ok(left.base5[2] < left.base7[2] && left.encoder[0] < left.selector[0]);
});

test('Sol-R empty rockers keep a clickable marker and reveal their label on selection, editing or assignment', () => {
  const rocker = (data, selected, editing = false) => rigLabels(data, 'all', selected, { compact: true, editing })
    .find(item => item.device === 'left' && item.group === 'switch1');
  assert.ok(rocker(sheet).detailOnly);
  assert.ok(!rocker(sheet, 'left:button2').detailOnly);
  assert.ok(!rocker(sheet, null, true).detailOnly);
  const bound = buildSheet({ devices, bindings: [{ slot: 2, input: 'button1', action: 'ping' }] }, controls, {}, family);
  assert.ok(!rocker(bound).detailOnly);
});

test('Sol-R edits keep the correct hand across nonsequential game slots and unrelated hardware', () => {
  assert.equal(sheet.length, 120);
  assert.equal(new Set(sheet.map(c => c.id)).size, sheet.length);
  for (const control of sheet) {
    const target = resolveTarget({ profile, control, hardware });
    assert.ok(target.ok, control.id);
    assert.equal(target.input, control.key);
    assert.equal(target.slot, control.device === 'left' ? 2 : 4);
  }
  const control = sheet.find(c => c.id === 'left:button24');
  for (const left of [1, 4]) assert.equal(resolveTarget({ profile, control, slots: { left } }).ok, false);
  const report = preflight(hardware);
  assert.deepEqual(report.devices.map(d => [d.id, d.slotText]), [['R', 'JS4'], ['L', 'JS2']]);
  for (const id of ['L', 'R']) {
    const steps = report.steps.filter(s => s.id === id);
    assert.deepEqual(steps.map(s => s.key), ['x', 'y', 'rotz', 'rotx', 'roty', 'z']);
    assert.match(steps[5].prompt, /throttle/i);
  }
});

test('Sol-R blank layouts preserve the hand even if Windows only identifies it by USB ID', () => {
  const blank = { devices: [], bindings: [] };
  const control = sheet.find(c => c.id === 'left:button28');
  const target = resolveTarget({ control, profile: blank, slots: { left: 6 },
    hardware: [{ ...hardware[0], name: 'USB Controller' }] });
  const action = { context: 'spaceship_movement', action: 'v_atc_request', label: 'Request landing' };
  const { edits } = previewEdit({ profile: blank, action, target });
  assert.deepEqual(draftDevices(blank, edits), [{ family, product: '', slot: 6, device: 'left' }]);
  const edited = buildSheet(applyDraft(blank, edits), controls, {}, family);
  assert.equal(edited.find(c => c.id === control.id).rows[0].action, action.action);
});

test('Sol-R duplicate or unidentified bases show the switch hint without routing by connection order', () => {
  const press = (devices, id) => physicalInput({ id, type: 'button', button: 24 }, devices, controls, family);
  assert.equal(press(hardware, 'L').host, 'left');
  assert.equal(press([...hardware].reverse(), 'R').host, 'right');
  assert.equal(press(hardware, 'other').host, 'unknown');
  assert.ok(!hardware.some(d => ambiguousSolR(d, hardware)));
  for (const sticks of [[hardware[0], { ...hardware[0], id: 'second' }], [{ id: 'generic', name: 'Sol-R Flightstick' }]]) {
    assert.ok(sticks.every(d => ambiguousSolR(d, sticks) && press(sticks, d.id).host === 'unknown'));
    const report = preflight(sticks);
    assert.equal(report.steps.length, 0);
    assert.ok(report.notes.some(note => /LEFT HANDED.*RIGHT HANDED/.test(note)));
  }
});

test('Sol-R Quick view keeps both hat modes editable, showing the directions in use for each hand', () => {
  const labels = (bindings, selected) => rigLabels(buildSheet({ devices, bindings }, controls, {}, family),
    'all', selected, { compact: true, editing: true });
  for (const [hand, slot, up] of [['left', 2, 'button32'], ['right', 4, 'button42']]) {
    const find = (items, group) => items.find(item => item.device === hand && item.group === group);
    const outer = hand + '-hat';
    const initial = labels([]);
    assert.equal(find(initial, outer).hatSlots.length, 9);
    assert.equal(find(initial, outer).groupEntries.length, 13);
    assert.equal(find(initial, hand === 'left' ? 'right-hat' : 'left-hat').hatSlots.length, 5);
    assert.equal(find(initial, 'selector').hatSlots.length, 4);
    assert.equal(find(initial, 'scroll').hatSlots.length, 3);
    assert.equal(find(initial, 'encoder').hatSlots.length, 3);
    assert.equal(find(initial, 'trigger').hatSlots.length, 2);
    assert.equal(find(initial, 'lever').hatSlots.length, 2);
    const pressed = find(labels([], hand + ':' + up), outer);
    assert.equal(pressed.hatSlots.length, 5);
    assert.ok(pressed.hatSlots.some(s => s.key === up && s.active));
    const active = labels([up, 'slider1', 'slider2'].map(input => ({ slot, input, action: 'test' })));
    assert.equal(find(active, outer).hatSlots.length, 5);
    assert.equal(find(active, 'scroll').hatSlots.length, 4);
    assert.equal(find(active, 'encoder').hatSlots.length, 4);
    const mixed = labels([{ slot, input: 'hat1_up', action: 'ping' }, { slot, input: up, action: 'boost' },
      { slot, input: up === 'button32' ? 'button34' : 'button44', action: 'brake' }]);
    const slots = find(mixed, outer).hatSlots;
    assert.deepEqual(slots.filter(s => s.direction === 'up').map(s => s.compactName),
      ['POV · Ping', up.replace('button', 'B') + ' · Boost']);
    assert.equal(slots.filter(s => s.direction === 'down').length, 1);
  }
});
