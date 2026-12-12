import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { rigProfiles } from '../rig/profiles.mjs';
import { loadProfile } from '../game/profile.cjs';
import { buildSheet } from './bindings.mjs';
import { referenceActions, selectedActions } from './pinned.mjs';

test('suggestions follow starter bindings across controller setups without writing to the profile', async () => {
  for (const rig of rigProfiles) {
    const profile = await loadProfile({ livePath: path.resolve('test/fixtures/no-game-here'), profilePath: rig.starterLayout });
    const before = JSON.stringify(profile);
    const sheet = buildSheet(profile, rig.controlsByDevice, { placement: 'off' }, rig.family);
    const index = referenceActions(sheet, rig.devices);
    const suggestions = selectedActions(index, null);
    assert.equal(suggestions.length, Math.min(12, index.size));
    assert.equal(suggestions[0].action, 'v_atc_request');
    for (const pin of suggestions) {
      assert.ok(pin.routes.length);
      assert.ok(pin.routes.every(r => sheet.includes(r.item) && r.item.rows.some(row =>
        row.action === pin.action && row.context === pin.context)));
    }
    assert.equal(JSON.stringify(profile), before);
    assert.deepEqual(selectedActions(index, []), []);
  }
});

test('a saved pin resolves by category and action, never a stale or hidden control', () => {
  const devices = { left: { focus: 'Left' }, right: { focus: 'Right' } };
  const pin = { action: 'lights', label: 'Lights', context: 'flight' };
  const button = { id: 'left:button5', device: 'left', key: 'button5', label: 'Pinky', rows: [pin] };
  const shown = sheet => selectedActions(referenceActions(sheet, devices), [null, pin, {}, pin]);
  assert.equal(shown([button])[0].routes[0].title, 'Left B5');
  const newButton = { ...button, id: 'right:button4', device: 'right', key: 'button4',
    rows: [{ ...pin, gesture: 'Tap' }, { ...pin, gesture: 'Hold' }, { ...pin, gesture: 'Tap' }] };
  assert.deepEqual(shown([newButton])[0].routes.map(r => r.title), ['Right B4 · Tap', 'Right B4 · Hold']);
  const unavailable = shown([{ ...button, group: 'unmapped' }, { ...button, group: 'inactive' },
    { ...button, rows: [{ ...pin, context: 'on_foot' }] }]);
  assert.equal(unavailable.length, 1);
  assert.equal(unavailable[0].label, 'Lights');
  assert.deepEqual(unavailable[0].routes, []);
});
