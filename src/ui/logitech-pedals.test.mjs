import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rigProfiles } from '../rig/profiles.mjs';
import { falconPedalName, logitechPedalName } from '../rig/device-identity.mjs';
import { buildSheet, physicalInput, showPedals, starterForRig } from './bindings.mjs';
import { applyDraft, draftDevices, previewEdit, resolveTarget, saveEdits } from './edit-draft.mjs';
import { checkMovement, preflightReport } from './preflight.mjs';
import { practiceCatalog, practiceInput } from './practice.mjs';
import { rigLabels } from './rig-labels.mjs';

const solR = rigProfiles.find(r => r.family === 'sol-r');
const virpil = rigProfiles.find(r => r.family === 'virpil');
const logitech = { id: 'gpro', name: 'Saitek Pro Flight Rudder Pedals', vid: '06A3', pid: '0763' };
const falcon = { id: 'vpc', name: falconPedalName };
const hardware = [falcon, logitech];
const devices = [
  { slot: 1, device: 'right', product: 'Sol-R [R]' },
  { slot: 2, device: 'left', product: 'Sol-R [L]' },
  { slot: 3, device: 'pedals', product: falconPedalName },
  { slot: 5, device: 'pedals', product: 'Pro Flight Rudder Pedals {076306A3-0000-0000-0000-504944564944}' },
];
const profile = {
  source: { kind: 'active' }, devices,
  bindings: [
    { slot: 3, input: 'z', action: 'v_pitch', context: 'spaceship_movement' },
    { slot: 5, input: 'rz', action: 'v_roll', context: 'spaceship_movement' },
    { slot: 5, input: 'x', action: 'reverse', context: 'ground' },
    { slot: 5, input: 'y', action: 'forward', context: 'ground' },
  ],
};
const forRig = (rig, data = profile, pedalsEnabled = true) =>
  buildSheet(data, rig.controlsByDevice, { pedalsEnabled, pedalAxes: { 'left-toe': 'y', 'right-toe': 'x' } }, rig.family);
const pedals = sheet => sheet.filter(c => c.device === 'pedals');

test('Sol-R recognizes Logitech and Saitek aliases but rejects conflicting IDs and unrelated pedals', () => {
  const { matches } = solR.devices.pedals;
  for (const name of [logitechPedalName, 'Saitek Pro Flight Rudder Pedals (USB)', 'Pro Flight Rudder Pedals',
    'Logitech Flight Rudder Pedals', 'Mad Catz Pro Flight Rudder Pedals', 'USB {076306A3-0000-0000-0000-504944564944}']) {
    assert.ok(matches(name), name);
    assert.ok(!virpil.devices.pedals.matches(name), name);
  }
  for (const other of [falcon, 'Rudder Pedals', 'Sol-R [L] Flightstick', 'Pro Flight Rudder Pedals {01FA3344-0000-0000-0000-504944564944}',
    { ...logitech, vid: '044f' }, { ...logitech, pid: '0764' }]) assert.equal(matches(other), false);
});

test('optional Logitech model sits between the Sol-R bases with separate rudder and toe targets', () => {
  assert.equal(solR.deskPositions('off', false).pedals, undefined);
  const { left, right, pedals } = solR.deskPositions('off', true);
  assert.ok(left[0] < pedals[0] && pedals[0] < right[0] && pedals[1] > Math.max(left[1], right[1]));
  assert.notEqual(solR.devices.pedals.model, virpil.devices.pedals.model);
  const mesh = solR.createFallback('pedals');
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox;
  for (const { group } of solR.controlsByDevice.pedals) {
    const [x, y, z] = solR.anchors.pedals[group];
    assert.ok(x >= min.x && x <= max.x && y >= min.y && y <= max.y && z >= min.z && z <= max.z);
    assert.equal(Math.sign(x), { 'left-toe': -1, rudder: 0, 'right-toe': 1 }[group]);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('Sol-R pedal visibility follows matching hardware or profile until the user chooses On or Off', () => {
  const off = { [solR.id]: false }, on = { [solR.id]: true };
  const empty = { source: { kind: 'blank' }, devices: [] };
  assert.equal(showPedals(solR, {}, [falcon], empty), false);
  assert.equal(showPedals(solR, {}, hardware, empty), true);
  assert.equal(showPedals(solR, {}, [], profile), true);
  assert.equal(showPedals(solR, off, hardware, profile), false);
  assert.equal(showPedals(solR, on, [], empty), true);
  assert.equal(starterForRig(solR, {}, [falcon]), 'starter:sol-r');
  assert.equal(starterForRig(solR, {}, hardware), 'starter:sol-r-pedals');
  assert.equal(starterForRig(solR, off, hardware), 'starter:sol-r');
  assert.equal(starterForRig(solR, on, []), 'starter:sol-r-pedals');
  assert.equal(starterForRig(virpil, off, []), virpil.devices.pedals.starterLayout);
  assert.equal(showPedals(virpil, on, [logitech], empty), false);
  // A hardware change must not hide part of an in-progress starter edit.
  const loaded = { source: { kind: 'starter', path: 'starter:sol-r-pedals' }, devices };
  assert.equal(showPedals(solR, {}, [], loaded), true);
  assert.equal(starterForRig(solR, {}, []), 'starter:sol-r');
  assert.equal(showPedals(solR, {}, hardware, { source: { kind: 'starter', path: 'starter:sol-r' } }), false);
});

test('Sol-R pedals use three fixed axes in the sheet, Quick view, reference and practice', () => {
  const sheet = forRig(solR);
  assert.deepEqual(pedals(sheet).map(c => [c.key, c.rows[0]?.action]), [
    ['rotz', 'v_roll'], ['x', 'reverse'], ['y', 'forward'],
  ]);
  assert.ok(pedals(sheet).every(c => !c.needsCapture && !c.suggestedAction));
  assert.deepEqual(pedals(forRig(virpil)).flatMap(c => c.rows.map(row => row.slot)), [3]);
  assert.deepEqual(forRig(solR, profile, false).flatMap(c => c.rows), []);
  const quick = pedals(rigLabels(sheet, 'all', null, { compact: true }));
  assert.deepEqual(quick.map(c => c.group), ['rudder', 'left-toe', 'right-toe']);
  assert.deepEqual(pedals(rigLabels(sheet, 'all', null, { reference: true })).map(c => c.referenceSide),
    ['right', 'left', 'right']);
  assert.deepEqual([...practiceCatalog(sheet).keys()], ['spaceship_movement/v_roll', 'ground/reverse', 'ground/forward']);
});

test('mixed live pedal types match their own slots and preflight movement prompts', () => {
  const sheet = forRig(solR);
  const context = { hardware, profile, controllerSetup: solR, sheet };
  const { steps, devices: report, axes, notes } = preflightReport(context);
  assert.equal(report.find(d => d.role === 'pedals').slotText, 'JS5');
  assert.deepEqual(axes.find(a => a.title === 'Roll').routes, ['Pedals ROTZ']);
  assert.deepEqual(steps.map(step => step.prompt), ['Slide the rudder pedals', 'Press the left toe brake', 'Press the right toe brake']);
  assert.ok(!notes.some(note => note.includes('Identify toe brake')));
  const event = { id: logitech.id, type: 'axis', axis: 'RZ', value: 0.9, delta: 0.6 };
  const map = (e, rig, live = hardware) => physicalInput(e, live, rig.controlsByDevice, rig.family);
  const mapped = map(event, solR);
  assert.deepEqual(mapped, { host: 'pedals', device: 'pedals', raw: 'rotz', key: 'rotz' });
  const item = sheet.find(c => c.id === 'pedals:rotz');
  assert.ok(checkMovement(steps[0], event, mapped, item, new Map()).match);
  assert.ok(practiceInput(event, mapped, item, practiceCatalog(sheet).get('spaceship_movement/v_roll'), new Map()));
  assert.equal(map(event, virpil).host, 'unknown');
  assert.equal(map({ ...event, id: falcon.id }, solR).host, 'unknown');
  const duplicate = [...hardware, { ...logitech, id: 'second' }];
  assert.equal(map(event, solR, duplicate).host, 'unknown');
  const ambiguous = preflightReport({ ...context, hardware: duplicate });
  assert.deepEqual(ambiguous.steps, []);
  assert.equal(ambiguous.devices.find(d => d.role === 'pedals').state, 'Multiple matches');
});

test('pedal edits require a separate Logitech slot and never store Falcon toe hints', () => {
  const blank = { source: { kind: 'blank' }, devices: [], bindings: [] };
  for (const control of pedals(forRig(solR))) {
    const target = resolveTarget({ control, profile });
    assert.equal(target.slot, 5);
    assert.equal(target.input, control.key);
    for (const slot of [1, 3, 6]) {
      assert.ok(!resolveTarget({ control, profile, slots: { pedals: slot } }).ok);
    }
    assert.ok(!resolveTarget({ control, profile: blank, slots: { pedals: 4, right: 4 } }).ok);
    const offline = resolveTarget({ control, profile: blank, slots: { pedals: 4 } });
    const action = { context: 'spaceship_movement', action: 'v_roll' };
    const { edits } = previewEdit({ profile: blank, action, target: offline });
    assert.deepEqual(draftDevices(blank, edits), [{ slot: 4, device: 'pedals', product: logitechPedalName }]);
    assert.deepEqual(saveEdits(edits), [{ ...action, slot: 4, device: 'pedals', input: control.key }]);
    assert.equal(forRig(solR, applyDraft(blank, edits)).find(c => c.id === control.id).rows[0].action, 'v_roll');
  }
  const duplicate = { ...profile, devices: [...devices, { ...devices.at(-1), slot: 6 }] };
  const ambiguous = pedals(forRig(solR, duplicate));
  assert.ok(ambiguous.every(c => !c.rows.length && !resolveTarget({ control: c, profile: duplicate }).ok));
});
