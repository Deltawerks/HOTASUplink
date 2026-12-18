import assert from 'node:assert/strict';
import test from 'node:test';
import { x56ControlsByDevice as controls } from '../rig/x56-controls.mjs';
import { x56Rhino } from '../rig/x56-rhino.mjs';
import { buildSheet, physicalInput, primaryLabel } from './bindings.mjs';
import { applyDraft, previewEdit, resolveTarget } from './edit-draft.mjs';
import { preflightReport, checkMovement } from './preflight.mjs';
import { rigLabels } from './rig-labels.mjs';

const family = 'x56';
test('X56 markers follow the physical panel when viewed from the pilot seat', () => {
  const { left, right } = x56Rhino.anchors;
  const button = n => left[controls.left.find(c => c.key === 'button' + n).group];
  // The three guarded pairs count from the left. The staggered toggles
  // count away from the pilot (+Z), with TGL 1 below the upper rotary.
  assert.ok(button(6)[0] < button(8)[0] && button(8)[0] < button(10)[0]);
  assert.ok(button(12)[2] > button(14)[2] && button(14)[2] > button(16)[2] && button(16)[2] > button(18)[2]);
  assert.ok(button(12)[1] < 0 && button(2)[1] > 0);
  assert.ok(button(20)[1] > button(24)[1]);
  assert.ok(button(33)[1] > button(1)[1] && button(1)[1] > button(32)[1]);
  assert.ok(button(5)[0] > button(4)[0]);
  assert.ok(left['left-lever'][0] < left['right-lever'][0]);
  assert.ok(right.h1[1] > right.h2[1] && right['pov-hat'][0] < right.h1[0]);
});

const hardware = [
  { id: 'stick', name: 'Saitek Pro Flight X-56 Rhino Stick' },
  { id: 'throttle', name: 'Saitek Pro Flight X-56 Rhino Throttle' },
];
const profile = {
  source: { kind: 'active' },
  devices: [
    { slot: 4, device: 'left', product: hardware[1].name },
    { slot: 2, device: 'right', product: hardware[0].name },
    { slot: 1, device: 'left', product: 'VKB Gladiator L' },
  ],
  bindings: [
    { slot: 4, input: 'y', context: 'spaceship_movement', action: 'v_strafe_longitudinal', label: 'Forward / back' },
    { slot: 2, input: 'y', context: 'spaceship_movement', action: 'v_pitch', label: 'Pitch' },
  ],
};
const sheet = buildSheet(profile, controls, { leftWheel: 'z', rightWheel: 'slider1' }, family);
const input = event => physicalInput(event, hardware, controls, family);

test('X56 edits use the throttle and stick slots independently of Windows order or a saved VKB wheel', () => {
  assert.equal(primaryLabel('left', family), 'Left throttle');
  assert.equal(primaryLabel('right', family), 'Right stick');
  assert.equal(primaryLabel('left', 'vkb'), 'Left stick');
  for (const [device, slot] of [['left', 4], ['right', 2]]) {
    for (const control of sheet.filter(c => c.device === device)) {
      const target = resolveTarget({ control, hardware, profile });
      assert.equal(target.slot, slot, control.id);
      assert.equal(target.input, control.key, control.id);
      assert.ok(target.ok, control.id);
    }
  }
  const control = sheet.find(c => c.id === 'left:y');
  const wrong = resolveTarget({ profile, control, slots: { left: 2 } });
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason, /right stick.+left throttle/);
  assert.equal(input({ id: 'stick', type: 'button', button: 1 }).device, 'right');
  assert.equal(input({ id: 'throttle', type: 'button', button: 1 }).device, 'left');
});

test('X56 Preflight recognizes both levers and ministicks and distinguishes axes with the same input name', () => {
  const report = preflightReport({ profile, hardware, controllerSetup: { family }, sheet });
  assert.deepEqual(report.devices.map(d => [d.title, d.slotText]), [['Right stick', 'JS2'], ['Left throttle', 'JS4']]);
  assert.deepEqual(report.axes.find(a => a.title === 'Pitch').routes, ['Stick Y']);
  assert.deepEqual(report.axes.find(a => a.title === 'Forward / back').routes, ['Throttle Y']);
  const steps = report.steps.filter(s => s.role === 'left');
  assert.deepEqual(steps.map(s => s.key), ['x', 'y', 'rotx', 'roty']);
  assert.match(steps[0].prompt, /left throttle lever/i);
  assert.match(steps[1].prompt, /right throttle lever/i);
  assert.ok(steps.slice(2).every(step => /ministick/i.test(step.prompt)));
  function move(id) {
    const event = { id, type: 'axis', axis: 'Y', value: 0.5, delta: 0.5 };
    const mapped = input(event);
    return checkMovement(steps[1], event, mapped, sheet.find(c => c.id === mapped.device + ':y'), new Map());
  }
  assert.equal(move('stick').match, false);
  assert.deepEqual(move('throttle'), { match: true, input: 'Throttle Y', detail: 'Forward / back' });
});

test('X56 blank layouts keep a portable throttle role when Windows only identifies it by USB ID', () => {
  const blank = { devices: [], bindings: [] };
  const control = sheet.find(c => c.id === 'left:button8');
  const target = resolveTarget({ profile: blank, control, slots: { left: 3 },
    hardware: [{ id: 'generic', name: 'USB Controller', vid: '0738', pid: 'A221' }] });
  assert.deepEqual(target.deviceRecord, { slot: 3, device: 'left', product: '', family });
  const action = { action: 'v_atc_request', context: 'spaceship_movement', label: 'Request landing' };
  const preview = previewEdit({ profile: blank, action, target });
  assert.ok(preview.ok, preview.reason);
  const updated = applyDraft(blank, preview.edits);
  const bound = buildSheet(updated, controls, {}, family).find(c => c.id === control.id);
  assert.equal(bound.rows[0].action, action.action);
});

test('X56 Quick view gives both hands separate multi-position controls, including unassigned directions', () => {
  const labels = rigLabels(sheet, 'all', null, { compact: true, editing: true });
  for (const [device, group, count] of [
    ['right', 'pov-hat', 8], ['right', 'h1', 4], ['right', 'h2', 4], ['right', 'ministick', 3],
    ['left', 'h3', 4], ['left', 'h4', 4], ['left', 'ministick', 3], ['left', 'mode', 3],
    ['left', 'rty1', 2], ['left', 'rty2', 2], ['left', 'sw34', 2], ['left', 'tgl4', 2],
  ]) {
    const label = labels.find(l => l.device === device && l.group === group);
    assert.equal(label?.hatSlots?.length, count, group);
    assert.ok(label.editSlots);
    assert.equal(label.deviceTitle, device === 'left' ? 'Throttle' : 'Stick');
  }
});
