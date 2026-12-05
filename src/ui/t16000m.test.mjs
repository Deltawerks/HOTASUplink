import assert from 'node:assert/strict';
import test from 'node:test';
import { t16000mControls } from '../rig/t16000m.mjs';
import { isT16000m, stickHand } from '../rig/device-identity.mjs';
import { buildSheet } from './bindings.mjs';
import { rigLabels } from './rig-labels.mjs';

test('T.16000M input matching respects hardware IDs and keeps its throttle axis across controller changes', () => {
  const product = 'T.16000M {B10A044F-0000-0000-0000-504944564944}';
  assert.equal(isT16000m(product), true);
  assert.equal(isT16000m({ name: 'USB controller', vid: '044F', pid: 'B10A' }), true);
  assert.equal(isT16000m({ name: 'T.16000M', vid: '044F', pid: 'B687' }), false);
  assert.equal(isT16000m('Thrustmaster TWCS Throttle'), false);
  assert.equal(stickHand(product), 'unknown');

  const binding = { slot: 2, input: 'slider1', action: 'speed' };
  const profile = { devices: [{ slot: 2, device: 'left', product }], bindings: [binding] };
  const sheet = buildSheet(profile, t16000mControls, { leftWheel: 'z' }, 'thrustmaster');
  assert.deepEqual(sheet.find(control => control.id === 'left:slider1').rows, [binding]);
  assert.equal(sheet.some(control => control.id === 'left:z'), false);
});

test('T.16000M grip controls stay fixed while the underside selector mirrors the base banks', () => {
  const baseRows = {
    right: [[5, 6, 7], [10, 9, 8], [13, 12, 11], [14, 15, 16]],
    left: [[11, 12, 13], [16, 15, 14], [7, 6, 5], [8, 9, 10]],
  };
  for (const [device, controls] of Object.entries(t16000mControls)) {
    assert.ok(controls.every(control => control.device === device));
    assert.equal(new Set(controls.map(control => control.key)).size, 28);
    const buttons = controls.filter(control => control.kind === 'button');
    assert.equal(buttons.length, 16);
    const numberAt = group => Number(buttons.find(control => control.group === group).key.slice(6));
    assert.deepEqual(['trigger', 'face-center', 'face-left', 'face-right'].map(numberAt), [1, 2, 3, 4]);
    const rows = [];
    for (const bank of ['left', 'right']) {
      const leftToRight = bank === 'left' ? ['outer', 'middle', 'inner'] : ['inner', 'middle', 'outer'];
      for (const row of ['far', 'near']) {
        rows.push(leftToRight.map(position => numberAt(`base-${bank}-${row}-${position}`)));
      }
    }
    assert.deepEqual(rows, baseRows[device]);
    assert.deepEqual(controls.filter(control => control.kind === 'axis').map(control => [control.group, control.key]),
      [['motion', 'x'], ['motion', 'y'], ['motion', 'rotz'], ['throttle', 'slider1']]);
  }
});

test('Quick view exposes all eight T.16000M POV directions even when the hat is unbound', () => {
  const sheet = Object.values(t16000mControls).flat().map(control => ({
    ...control, id: control.device + '/' + control.key, rows: [],
  }));
  const callouts = rigLabels(sheet, 'all', null, { compact: true, editing: true });
  for (const device of ['left', 'right']) {
    const hat = callouts.find(group => group.device === device && group.group === 'pov-hat');
    assert.equal(hat.groupTitle, 'POV hat');
    assert.equal(hat.editSlots, true);
    assert.deepEqual(hat.hatSlots.map(slot => [slot.key, slot.direction]), [
      ['hat1_up', 'up'], ['hat1_rightup', 'up-right'], ['hat1_right', 'right'], ['hat1_rightdown', 'down-right'],
      ['hat1_down', 'down'], ['hat1_leftdown', 'down-left'], ['hat1_left', 'left'], ['hat1_leftup', 'up-left'],
    ]);
  }
});
