import test from 'node:test';
import assert from 'node:assert/strict';
import { duoSignature, pairDuoProfile, pairWindowsSticks } from '../rig/t16000m-routing.mjs';
import { t16000mDuo } from '../rig/t16000m-duo.mjs';
import { buildSheet, physicalInput } from './bindings.mjs';
import { resolveTarget, draftDevices } from './edit-draft.mjs';

const product = 'T.16000M {B10A044F-0000-0000-0000-504944564944}';
const raw = {
  devices: [4, 2].map(slot => ({ slot, device: 'unknown', product })),
  diagnostics: ['Unidentified saved joystick slots: 4, 2.'],
  bindings: [{ slot: 2, device: 'unknown', input: 'button1', label: 'Launch' },
    { slot: 4, device: 'unknown', input: 'button1', label: 'Brake' }],
};
const sides = { signature: duoSignature(raw.devices), left: 4, right: 2 };
const controls = t16000mDuo.controlsByDevice;

test('confirmed slots feed both model labels and editor destinations, regardless of file order', () => {
  const profile = pairDuoProfile({ ...raw, devices: [...raw.devices].reverse() }, sides);
  const sheet = buildSheet(profile, controls, {}, 'thrustmaster');
  for (const [side, label, slot] of [['left', 'Brake', 4], ['right', 'Launch', 2]]) {
    const control = sheet.find(c => c.id === side + ':button1');
    assert.equal(control.rows[0].label, label);
    assert.equal(resolveTarget({ control, profile }).slot, slot);
  }
  assert.deepEqual(profile.diagnostics, []);
  assert.deepEqual(draftDevices(profile, []).map(d => [d.slot, d.device]), [[2,'right'], [4,'left']]);
  assert.ok(raw.devices.every(d => d.device === 'unknown'));
});

test('partial hand assignments preserve other inputs and invalid or stale assignments are ignored', () => {
  assert.deepEqual(pairDuoProfile(raw, { ...sides, right: null }).bindings.map(r => r.device), ['unknown', 'left']);
  for (const invalid of [{ ...sides, left: 2 }, { ...sides, left: 7 }, { ...sides, signature: 'old' }])
    assert.equal(pairDuoProfile(raw, invalid), raw);
  const changed = { ...raw, devices: [raw.devices[0], { ...raw.devices[1], product: 'VKB Gladiator R' }] };
  assert.equal(pairDuoProfile(changed, sides), changed);
  const named = { ...raw, devices: [raw.devices[0], { ...raw.devices[1], device: 'left' }] };
  assert.equal(pairDuoProfile(named, { ...sides, signature: duoSignature(named.devices) }), named);
});

test('button presses route by the identified Windows instance, across reorder and reconnect', () => {
  const sticks = ['id-A', 'id-B'].map(id => ({ id, name: 'T.16000M', vid: '044F', pid: 'B10A' }));
  const map = { left: 'id-B', right: 'id-A' };
  const route = (id, devices) => physicalInput({ id, type: 'button', button: 1 }, devices, controls, 'thrustmaster').host;
  assert.equal(route('id-B', sticks), 'unknown');
  assert.equal(route('id-B', pairWindowsSticks(sticks, map)), 'left');
  assert.equal(route('id-A', pairWindowsSticks([...sticks].reverse(), map)), 'right');
  const replaced = [{ ...sticks[0], id: 'new-id' }, sticks[1]];
  assert.equal(route('new-id', pairWindowsSticks(replaced, map)), 'unknown');
  assert.equal(route('id-B', pairWindowsSticks(replaced, map)), 'left');
  assert.equal(route('id-B', pairWindowsSticks(sticks, { left: 'id-B', right: 'id-B' })), 'unknown');
});
