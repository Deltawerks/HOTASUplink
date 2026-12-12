import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rigProfiles } from '../rig/profiles.mjs';
import { buildSheet, physicalInput } from './bindings.mjs';
import { checkMovement, preflightReport } from './preflight.mjs';

function rig(family, products, setup = {}) {
  const controllerSetup = rigProfiles.find(r => r.family === family);
  const hardware = products.map((name, i) => ({ id: 'pad' + i, name, readable: true }));
  const profile = {
    devices: products.map((product, i) => ({ slot: i + 1, device: ['right', 'left', 'pedals'][i], product })),
    source: { kind: 'active' }, bindings: []
  };
  const add = (slot, input, action, label = action) =>
    profile.bindings.push({ slot, input, action, label, context: 'spaceship_movement' });
  const data = () => ({ hardware, profile, controllerSetup, setup,
    sheet: buildSheet(profile, controllerSetup.controlsByDevice, setup, family) });
  const report = overrides => preflightReport({ ...data(), ...overrides });
  return { profile, hardware, add, data, report };
}

test('VIRPIL reports flight axes on both hands and the enabled pedal slot without assuming an extra twist binding', () => {
  const { report, add, profile } = rig('virpil', ['VPC Alpha R', 'VPC Alpha L', 'VPC R1-FALCON Pedals'],
    { pedalsEnabled: true, pedalAxes: { 'left-toe': 'x', 'right-toe': 'y' } });
  add(1, 'x', 'v_yaw');
  add(1, 'y', 'v_pitch');
  add(3, 'z', 'v_roll');
  add(2, 'x', 'v_strafe_lateral');
  add(2, 'y', 'v_strafe_longitudinal');
  add(2, 'z', 'v_strafe_vertical');
  const before = structuredClone(profile);
  const { axes, devices, steps } = report();
  assert.deepEqual(axes.map(a => a.routes), [['Right X'], ['Right Y'], ['Pedals Z'], ['Left X'], ['Left Y'], ['Left Z']]);
  assert.deepEqual(devices.map(d => d.slotText), ['JS1', 'JS2', 'JS3']);
  assert.deepEqual(steps.filter(step => step.role === 'pedals').map(step => step.key), ['z', 'x', 'y']);
  assert.deepEqual(profile, before);
  add(1, 'z', 'v_roll');
  assert.deepEqual(report().axes[2].routes, ['Pedals Z', 'Right Z']);
  assert.ok(report().axes.every(a => !a.shared.length));
});

test('preflight separates conflicting flight axes, cross-context reuse, digital routes and unmatched slots', () => {
  const { report, add, profile } = rig('vkb', ['VKB Gladiator R', 'VKB Gladiator L']);
  add(1, 'x', 'v_yaw');
  add(1, 'x', 'v_pitch');
  add(1, 'button3', 'v_roll');
  add(7, 'x', 'v_strafe_lateral');
  profile.bindings.push({ slot: 1, input: 'x', action: 'v_strafe_vertical', context: 'vehicle_driver' });
  const { axes } = report();
  assert.deepEqual(axes[0].shared, ['Pitch']);
  assert.deepEqual(axes[1].shared, ['Yaw']);
  assert.equal(axes[2].alternate, 'Non-axis input');
  assert.equal(axes[3].alternate, 'Check JS7');
  assert.equal(axes[5].alternate, 'No axis found');
  profile.bindings[1].inputAttributes = { modifier: 'shift' };
  assert.deepEqual(report().axes[0].shared, []);
});

test('an unavailable pedal route cannot hide a valid stick binding or generate a phantom shared axis', () => {
  const { report, add } = rig('virpil', ['VPC Alpha R', 'VPC Alpha L', 'VPC R1-FALCON Pedals']);
  add(3, 'z', 'v_roll');
  add(3, 'z', 'v_pitch');
  add(1, 'z', 'v_roll');
  const { devices, axes, steps } = report();
  assert.deepEqual(axes[2].routes, ['Right Z']);
  assert.deepEqual(axes[2].shared, []);
  assert.equal(axes[1].alternate, 'Check JS3');
  assert.ok(![...steps, ...devices].some(d => d.role === 'pedals'));
});

test('ambiguous or unreadable Windows sticks never count as identified, even with saved hands', () => {
  const { hardware, report, profile } = rig('thrustmaster', ['T.16000M', 'T.16000M', 'MFD'], { apachePlacement: 'left' });
  profile.devices[2].device = 'apache';
  assert.deepEqual(report().devices.map(d => d.state), ['Identify hand', 'Identify hand', 'Connected']);
  assert.deepEqual(report().steps.map(step => step.role), ['apache']);
  hardware[0].confirmedHand = 'left';
  hardware[1].confirmedHand = 'right';
  assert.deepEqual(report().devices.map(d => d.id), ['pad1', 'pad0', 'pad2']);
  hardware[1].readable = false;
  assert.equal(report().devices[0].state, 'Unreadable');
  assert.ok(!report().steps.some(step => step.role === 'right'));
  hardware[1].confirmedHand = 'left';
  assert.equal(report().devices[1].state, 'Multiple matches');
  assert.equal(report({ compatibilityMode: true }).steps.length, 0);
});

test('shared SEM is tested on its reporting host and hidden accessories stay outside the check', () => {
  const { data, report, hardware } = rig('vkb', ['VKB Gladiator R + SEM', 'VKB Gladiator L'], { placement: 'left' });
  const step = report().steps.find(s => s.role === 'sem');
  assert.equal(step.id, 'pad0');
  const press = (button, pressed) => {
    const event = { id: 'pad0', type: 'button', pressed, button };
    const mapped = physicalInput(event, hardware, data().controllerSetup.controlsByDevice);
    return checkMovement(step, event, mapped, null, new Map());
  };
  assert.equal(press(41, false), null);
  assert.equal(press(1, true).match, false);
  assert.equal(press(41, true).match, true);
  const hidden = rig('vkb', ['VKB Gladiator R + SEM'], { placement: 'off' });
  assert.ok(!hidden.report().devices.some(d => d.role === 'sem'));
});

test('guided input ignores jitter, identifies wrong controls and reports the actual mapped assignment', () => {
  const { data, report, add } = rig('vkb', ['VKB Gladiator R', 'VKB Gladiator L']);
  add(1, 'x', 'v_yaw', 'Yaw');
  const step = report().steps[0];
  const { hardware, controllerSetup, sheet } = data();
  const origins = new Map();
  function move(id, axis, value, delta) {
    const event = { id, type: 'axis', axis, value, delta };
    const mapped = physicalInput(event, hardware, controllerSetup.controlsByDevice);
    return checkMovement(step, event, mapped, sheet.find(c => c.id === mapped.device + ':' + mapped.key), origins);
  }
  assert.equal(move('pad0', 'X', 0.01, 0.01), null);
  assert.equal(move('pad1', 'X', 0.6, 0.6).match, false);
  assert.equal(move('pad0', 'Y', 0.7, 0.7).match, false);
  assert.deepEqual(move('pad0', 'X', 0.24, 0.05), { match: true, input: 'Right X', detail: 'Yaw' });
});

test('previews and unavailable layouts never present themselves as active game bindings', () => {
  const { report, profile } = rig('vkb', []);
  assert.match(report().source, /Active/);
  profile.source.kind = 'starter';
  assert.equal(report().source, 'Starter preview');
  profile.source.kind = 'export';
  assert.equal(report().source, 'Layout preview');
  assert.equal(report({ editing: true }).source, 'Editor preview');
  profile.source.missing = 'game-data';
  assert.equal(report().axes.length, 0);
  assert.equal(report().source, 'Layout unavailable');
  assert.equal(report({ sourceName: 'Active game profile' }).name, '');
});
