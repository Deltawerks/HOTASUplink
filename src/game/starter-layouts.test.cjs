'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { listSources, loadProfile, listActions, saveLayout, applyNextLaunch, verifyLayout } = require('./profile.cjs');
const { stickFamily, logitechPedalName } = require('../rig/device-identity.mjs');
const { starterDefinitions, definitionsForStarter } = require('./starter-layouts.cjs');
const { falconStarterId, solRPedalStarterId } = require('../rig/falcon-starter.mjs');

async function setup(t, installed = false) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'uplink-starter-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const livePath = path.join(directory, 'LIVE');
  if (installed) {
    const config = path.join(livePath, 'Data/Libs/Config');
    await fs.mkdir(config, { recursive: true });
    const byContext = Map.groupBy([...definitionsForStarter(falconStarterId).values()], d => d.context);
    const groups = [...byContext].map(([context, actions]) => '<actionmap name="' + context + '">' +
      actions.map(d => '<action name="' + d.action + '" joystick="" activationMode="' + d.activationMode + '"/>').join('') + '</actionmap>');
    groups.push('<actionmap name="extras"><action name="unrelated" joystick="js3_button10"/></actionmap>');
    await fs.writeFile(path.join(config, 'defaultProfile.xml'), '<profile>' + groups.join('') + '</profile>');
  }
  return livePath;
}

test('bundled flight layouts identify each hand and offer editable actions without a game installation', async t => {
  const livePath = await setup(t);
  const sources = await listSources(livePath);
  assert.deepEqual(sources.map(s => s.path), ['starter:vkb', 'starter:virpil', 'starter:t16000m-duo', 'starter:x56', 'starter:sol-r']);
  for (const source of sources) {
    const options = { livePath, profilePath: source.path };
    const preview = await loadProfile(options);
    assert.equal(preview.source.kind, 'starter');
    assert.equal(preview.source.canSave, false);
    assert.ok(preview.source.name.includes(source.manufacturer));
    const controls = new Set(preview.bindings.map(b => b.slot + ':' + b.input));
    assert.equal(controls.size, starterDefinitions.size);
    assert.equal(preview.bindings.length, controls.size);
    assert.deepEqual(preview.devices.map(d => d.device).sort(), ['left', 'right']);
    assert.ok(preview.devices.every(d => stickFamily(d) === (source.family || source.manufacturer.toLowerCase())));
    const boost = preview.bindings.find(row => row.action === 'v_afterburner');
    assert.equal(boost.device, 'left');
    const boostKey = { 'starter:virpil': 'button4', 'starter:sol-r': 'button24' };
    assert.equal(boost.input, boostKey[source.path] || 'button1');
    assert.equal(boost.label, 'Boost');
    assert.equal((await listActions(options)).length, starterDefinitions.size);
    await assert.rejects(saveLayout({ ...options, name: 'Flight', expectedRevision: preview.source.revision }), /Choose.*LIVE/);
    const exportPath = path.join(path.dirname(livePath), source.path.slice('starter:'.length) + '.xml');
    const replacement = source.path === 'starter:sol-r' ? 'button6' : 'button31';
    await saveLayout({ ...options, name: 'Flight', exportPath, expectedRevision: preview.source.revision,
      edits: [{ context: boost.context, action: boost.action, slot: boost.slot, previous: boost, input: replacement }] });
    const external = await loadProfile({ livePath, profilePath: exportPath });
    assert.equal(external.bindings.find(row => row.action === boost.action).input, replacement);
    await assert.rejects(applyNextLaunch(options, () => true), /Choose a saved layout/);
  }
  await assert.rejects(fs.stat(livePath), { code: 'ENOENT' });
});

test('an edited named starter copy reopens with the selected hands and no unrelated inherited joystick actions', async t => {
  const livePath = await setup(t, true);

  for (const family of ['vkb', 'virpil', 'x56', 'sol-r']) {
    const options = { livePath, profilePath: 'starter:' + family };
    const starter = await loadProfile(options);
    assert.equal(starter.source.canSave, true);
    assert.equal(starter.bindings.length, starterDefinitions.size);
    assert.ok(starter.bindings.every(row => row.origin === 'profile'));
    const boost = starter.bindings.find(row => row.action === 'v_afterburner');
    const replacement = family === 'sol-r' ? 'button6' : 'button31';
    const saved = await saveLayout({ ...options, expectedRevision: starter.source.revision, devices: starter.devices,
      name: 'My ' + family, edits: [{ context: boost.context, action: boost.action, device: 'left', slot: boost.slot,
        input: replacement, previous: boost }] });
    const reopened = await loadProfile({ livePath, profilePath: saved.path });
    assert.deepEqual(reopened.devices, starter.devices);
    assert.deepEqual(reopened.bindings, starter.bindings.map(row => row === boost ? { ...boost, input: replacement } : row));
    const untouched = await loadProfile(options);
    assert.deepEqual(untouched.bindings, starter.bindings);
    assert.equal(untouched.source.revision, starter.source.revision);
  }
});

test('untouched named starter copies apply to reordered hands while preserving keyboard and other joystick bindings', async t => {
  const livePath = await setup(t, true);
  const file = path.join(livePath, 'USER/Client/0/Profiles/default/actionmaps.xml');
  await fs.mkdir(path.dirname(file), { recursive: true });
  for (const [family, left, right] of [
    ['vkb', 'VKB Gladiator EVO L', 'VKB Gladiator EVO R'],
    ['virpil', 'VPC MT-50CM3 L', 'VPC MT-50CM3 R'],
    ['x56', 'Saitek Pro Flight X-56 Rhino Throttle', 'Saitek Pro Flight X-56 Rhino Stick'],
    ['sol-r', 'Thrustmaster Sol-R [L] Flightstick', 'Thrustmaster Sol-R [R] Flightstick'],
  ]) {
    const original = `<ActionMaps><ActionProfiles profileName="Pilot">
      <options type="joystick" instance="1" Product="${left}"/>
      <options type="joystick" instance="2" Product="${right}"/>
      <options type="joystick" instance="3" Product="Independent throttle"/>
      <actionmap name="spaceship_movement"><action name="v_afterburner">
        <rebind input="kb1_lshift"/><rebind input="js3_button9"/>
      </action></actionmap></ActionProfiles></ActionMaps>`;
    await fs.writeFile(file, original);
    const options = { livePath, profilePath: 'starter:' + family };
    const preview = await loadProfile(options);
    const saved = await saveLayout({ ...options, expectedRevision: preview.source.revision, name: 'Base ' + family });
    const named = await loadProfile({ livePath, profilePath: saved.path });
    assert.deepEqual(named.bindings, preview.bindings);
    assert.equal(await fs.readFile(file, 'utf8'), original);
    const request = { livePath, profilePath: saved.path, expectedRevision: named.source.revision, scope: { family, pedals: false } };
    const active = await loadProfile({ livePath });
    const applied = await applyNextLaunch({ ...request, expectedActiveRevision: active.source.revision }, async () => {});
    assert.equal(await fs.readFile(applied.backup.path, 'utf8'), original);
    const result = await loadProfile({ livePath });
    for (const row of named.bindings) {
      assert.ok(result.bindings.some(actual => actual.action === row.action && actual.context === row.context &&
        actual.input === row.input && actual.slot === (row.slot === 1 ? 2 : 1) && actual.device === row.device));
    }
    assert.ok(result.bindings.some(row => row.slot === 3 && row.input === 'button9' && row.action === 'v_afterburner'));
    assert.ok(result.bindings.some(row => row.slot === 3 && row.input === 'button10' && row.action === 'unrelated'));
    assert.match(await fs.readFile(file, 'utf8'), /<rebind input="kb1_lshift"\/>/);
    assert.equal((await verifyLayout(request)).status, 'match');
  }
});

test('X56 distinguishes the physical POV, four button hats, split levers and two ministicks', () => {
  const { x56ControlsByDevice: { left, right } } = require('../rig/x56-controls.mjs');
  for (const [device, controls, count] of [['left', left, 36], ['right', right, 14]]) {
    assert.ok(controls.every(c => c.device === device));
    assert.equal(new Set(controls.map(c => c.key)).size, controls.length);
    assert.deepEqual(controls.filter(c => c.kind === 'button').map(c => c.key),
      Array.from({ length: count }, (_, i) => 'button' + (i + 1)));
    assert.deepEqual(controls.filter(c => c.kind === 'hat').length, device === 'left' ? 0 : 8);
    assert.deepEqual(controls.filter(c => c.group === 'ministick').map(c => c.key),
      [device === 'left' ? 'button32' : 'button4', 'rotx', 'roty']);
  }
  assert.deepEqual(Object.fromEntries(left.filter(c => c.kind === 'axis').map(c => [c.key, c.group])), {
    x: 'left-lever', y: 'right-lever', z: 'rty1', rotz: 'rty2', slider1: 'rty3', slider2: 'rty4',
    rotx: 'ministick', roty: 'ministick',
  });
  for (const [group, controls, start] of [['h1', right, 7], ['h2', right, 11], ['h3', left, 20], ['h4', left, 24]]) {
    assert.deepEqual(controls.filter(c => c.group === group).map(c => [c.key, c.direction]),
      ['up', 'right', 'down', 'left'].map((direction, i) => ['button' + (start + i), direction]));
  }
  assert.deepEqual(left.filter(c => c.group === 'mode').map(c => c.position), ['M1', 'M2', 'S1']);
});

test('X56 starter routes every binding to a physical input and uses the throttle ministick for strafing', async t => {
  const { x56ControlsByDevice } = require('../rig/x56-controls.mjs');
  const { buildSheet } = require('../ui/bindings.mjs');
  const profile = await loadProfile({ livePath: await setup(t), profilePath: 'starter:x56' });
  const sheet = buildSheet(profile, x56ControlsByDevice, {}, 'x56');
  assert.equal(sheet.length, 71);
  assert.ok(sheet.every(item => item.group !== 'unmapped'));
  assert.equal(sheet.filter(item => item.rows.length).length, 34);
  const mapped = new Map(sheet.flatMap(item => item.rows.map(row => [row.action, item.id])));
  assert.equal(mapped.get('v_strafe_longitudinal'), 'left:y');
  assert.equal(mapped.get('v_strafe_lateral'), 'left:rotx');
  assert.equal(mapped.get('v_strafe_vertical'), 'left:roty');
  assert.equal(mapped.get('v_yaw'), 'right:x');
  assert.equal(mapped.get('v_pitch'), 'right:y');
  assert.equal(mapped.get('v_roll'), 'right:rotz');
  assert.equal(mapped.get('v_atc_request'), 'left:button8');
});

test('Sol-R keeps both numbered panels fixed and moves the optional POV to the outer hat', () => {
  const { solRControlsByDevice } = require('../rig/sol-r-controls.mjs');
  for (const [device, controls] of Object.entries(solRControlsByDevice)) {
    assert.ok(controls.every(c => c.device === device));
    assert.equal(new Set(controls.map(c => c.key)).size, controls.length);
    const byKey = new Map(controls.map(c => [c.key, c]));
    const buttons = Array.from({ length: 44 }, (_, i) => byKey.get('button' + (i + 1)));
    assert.ok(buttons.every(c => c?.kind === 'button'));
    assert.deepEqual(buttons.slice(23, 29).map(c => c.group), ['trigger', 'trigger', 'lever', 'lever', 'pinky', 'ministick']);
    assert.deepEqual(buttons.slice(19, 23).map(c => c.position), [1, 2, 3, 4]);
    for (const [side, first] of [['left', 30], ['right', 40]]) {
      const hat = buttons.slice(first - 1, first + 4);
      assert.deepEqual(hat.map(c => c.direction), ['press', 'left', 'up', 'right', 'down']);
      assert.ok(hat.every(c => c.group === side + '-hat'));
      assert.ok(hat.slice(1).every(c => c.hatMode === (side === device ? 'buttons' : undefined)));
    }
    const pov = controls.filter(c => c.kind === 'hat');
    assert.equal(pov.length, 8);
    assert.ok(pov.every(c => c.group === device + '-hat' && c.hatMode === 'pov'));
    assert.deepEqual(Object.fromEntries(controls.filter(c => c.kind === 'axis').map(c => [c.key, c.group])), {
      x: 'motion', y: 'motion', rotz: 'motion', rotx: 'ministick', roty: 'ministick',
      z: 'throttle', slider1: 'encoder', slider2: 'scroll',
    });
    assert.ok(['slider1', 'slider2'].every(key => byKey.get(key).virtualAxis));
  }
  const panel = controls => controls.filter(c => c.kind === 'button' && Number(c.key.slice(6)) <= 23)
    .map(({ key, group, label }) => [key, group, label]);
  assert.deepEqual(panel(solRControlsByDevice.left), panel(solRControlsByDevice.right));
});

test('Sol-R starter binds both hands in POV mode without relying on virtual wheel axes', async t => {
  const { solRControlsByDevice } = require('../rig/sol-r-controls.mjs');
  const { buildSheet } = require('../ui/bindings.mjs');
  const profile = await loadProfile({ livePath: await setup(t), profilePath: 'starter:sol-r' });
  const sheet = buildSheet(profile, solRControlsByDevice, {}, 'sol-r');
  assert.equal(sheet.length, 120);
  assert.ok(sheet.every(c => c.group !== 'unmapped'));
  assert.equal(sheet.filter(c => c.rows.length).length, 34);
  assert.ok(sheet.every(c => !c.rows.length || (!c.virtualAxis && c.hatMode !== 'buttons')));
  const mapped = new Map(sheet.flatMap(c => c.rows.map(row => [row.action, c.id])));
  assert.equal(mapped.get('v_strafe_vertical'), 'left:rotz');
  assert.equal(mapped.get('v_roll'), 'right:rotz');
  assert.equal(mapped.get('v_atc_request'), 'left:button39');
  assert.equal(mapped.get('v_weapon_preset_fire_guns0'), 'right:button24');
  assert.equal(mapped.get('v_weapon_preset_fire_guns1'), 'right:button25');
  assert.equal(mapped.get('v_shield_raise_level_forward'), 'left:hat1_up');
  assert.equal(mapped.get('v_target_under_reticle'), 'right:button32');
  assert.equal(mapped.get('v_target_cycle_pinned_back'), 'right:hat1_left');
});

test('Sol-R pedal starter moves roll off the twist and uses fixed toe axes independently of Falcon calibration', async t => {
  const livePath = await setup(t);
  const options = { livePath, profilePath: solRPedalStarterId, pedalAxes: { 'left-toe': 'slider2', 'right-toe': 'x' } };
  const preview = await loadProfile(options);
  assert.equal(preview.source.pedalAxes, undefined);
  assert.equal(preview.bindings.length, 36);
  assert.equal((await listActions(options)).length, 36);
  assert.equal(preview.devices.find(d => d.slot === 3).product, logitechPedalName);
  assert.deepEqual(preview.bindings.filter(b => b.action === 'v_roll').map(b => b.device), ['pedals']);
  const pedals = preview.bindings.filter(b => b.device === 'pedals');
  assert.deepEqual(Object.fromEntries(pedals.map(b => [b.input, b.action])), {
    rotz: 'v_roll', x: 'v_move_back', y: 'v_move_forward'
  });
  const exportPath = path.join(path.dirname(livePath), 'Sol-R.xml');
  await saveLayout({ ...options, name: 'Sol-R', exportPath, expectedRevision: preview.source.revision });
  const xml = await fs.readFile(exportPath, 'utf8');
  assert.doesNotMatch(xml, /HOTAS UPLINK PEDALS|js1_rotz/);
  assert.match(xml, /js3_rotz/);
});

test('Sol-R pedal layout follows Logitech USB identity after a reorder and preserves the other pedals', async t => {
  const livePath = await setup(t, true);
  const options = { livePath, profilePath: solRPedalStarterId };
  const preview = await loadProfile(options);
  const saved = await saveLayout({ ...options, name: 'Sol Pedals', expectedRevision: preview.source.revision, devices: preview.devices });
  const reopened = await loadProfile({ livePath, profilePath: saved.path });
  assert.deepEqual(reopened.bindings, preview.bindings);
  const file = path.join(livePath, 'USER/Client/0/Profiles/default/actionmaps.xml');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const active = '<ActionMaps profileName="Pilot"><options type="joystick" instance="1" Product="VPC R1-FALCON Pedals"/>' +
    '<options type="joystick" instance="2" Product="Sol-R [R] Flightstick"/><options type="joystick" instance="3" Product="Sol-R [L] Flightstick"/>' +
    '<options type="joystick" instance="4" Product="Rudder {076306A3-0000-0000-0000-504944564944}"/>' +
    '<actionmap name="vehicle_driver"><action name="v_move_back"><rebind input="kb1_s"/><rebind input="js1_y"/><addbind input="js4_y"/></action></actionmap></ActionMaps>';
  await fs.writeFile(file, active);
  const request = { livePath, profilePath: saved.path, expectedRevision: saved.revision, scope: { family: 'sol-r', pedals: true } };
  const review = await verifyLayout(request);
  assert.ok(review.reviewId, review.selectionIssue || review.message);
  assert.deepEqual(review.differences.find(b => b.action === 'v_roll').saved.map(b => b.targetSlot), [4]);
  await applyNextLaunch({ ...request, expectedActiveRevision: review.activeRevision }, async () => {});
  const applied = await fs.readFile(file, 'utf8');
  for (const input of ['kb1_s', 'js1_y', 'js4_rotz', 'js4_x', 'js4_y']) assert.ok(applied.includes(input), input);
  assert.equal((await verifyLayout(request)).status, 'match');
});

test('pedal starter includes rudder and only identified toe axes, isolated from the two-stick starter', async t => {
  const livePath = await setup(t);
  const options = { livePath, profilePath: falconStarterId };
  const none = await loadProfile(options);
  assert.deepEqual(none.source.pedalAxes, {});
  assert.deepEqual(none.bindings.filter(b => b.device === 'pedals').map(b => [b.action, b.input]), [['v_roll', 'z']]);
  assert.deepEqual(none.bindings.filter(b => b.action === 'v_roll').map(b => b.device), ['right', 'pedals']);
  const pedalAxes = { 'right-toe': ' RY ' };
  const one = await loadProfile({ ...options, pedalAxes });
  assert.deepEqual(one.source.pedalAxes, { 'right-toe': 'roty' });
  const toe = one.bindings.find(b => b.physicalKey === 'right-toe');
  assert.deepEqual([toe.context, toe.action, toe.device, toe.input], ['vehicle_driver', 'v_move_forward', 'pedals', 'roty']);
  assert.ok(!one.bindings.some(b => b.physicalKey === 'left-toe'));
  assert.notEqual(none.source.revision, one.source.revision);
  for (const invalid of [{ 'left-toe': 'z' }, { 'left-toe': 'button1' }, { 'left-toe': 'rx', 'right-toe': 'rotx' }]) {
    await assert.rejects(loadProfile({ ...options, pedalAxes: invalid }), /distinct pedal axis/);
  }
  const standard = await loadProfile({ livePath, profilePath: 'starter:virpil', pedalAxes });
  assert.equal(standard.devices.length, 2);
  assert.equal(standard.bindings.length, 34);
});

test('calibrated starter pedals save, verify and apply by physical role with reordered game slots', async t => {
  const livePath = await setup(t, true);
  const options = { livePath, profilePath: falconStarterId, pedalAxes: { 'left-toe': 'slider2', 'right-toe': 'x' } };
  const preview = await loadProfile(options);
  const name = 'With pedals';
  await assert.rejects(saveLayout({ ...options, name, pedalAxes: {}, expectedRevision: preview.source.revision }), /changed/);
  const saved = await saveLayout({ ...options, name, expectedRevision: preview.source.revision });
  const reopened = await loadProfile({ livePath, profilePath: saved.path });
  assert.deepEqual(reopened.devices, preview.devices);
  assert.deepEqual(reopened.bindings, preview.bindings);
  const file = path.join(livePath, 'USER/Client/0/Profiles/default/actionmaps.xml');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const active = '<ActionMaps profileName="Pilot"><options type="joystick" instance="1" Product="VPC R1-FALCON Pedals"/>' +
    '<options type="joystick" instance="2" Product="LEFT VPC Stick MT-50CM3"/><options type="joystick" instance="3" Product="RIGHT VPC Stick MT-50CM3"/>' +
    '<actionmap name="vehicle_driver"><action name="v_move_back"><rebind input="kb1_s"/><rebind input="js1_y"/></action></actionmap></ActionMaps>';
  await fs.writeFile(file, active);
  const request = { livePath, profilePath: saved.path, expectedRevision: reopened.source.revision, scope: { family: 'virpil', pedals: false } };
  const before = await loadProfile({ livePath });
  await applyNextLaunch({ ...request, expectedActiveRevision: before.source.revision }, async () => {});
  const off = await loadProfile({ livePath });
  assert.deepEqual(off.bindings.filter(b => b.device === 'pedals').map(b => b.input), ['y']);
  request.scope.pedals = true;
  await applyNextLaunch({ ...request, expectedActiveRevision: off.source.revision }, async () => {});
  const on = await loadProfile({ livePath });
  const byInput = new Map(on.bindings.filter(b => b.device === 'pedals').map(b => [b.input, b]));
  assert.equal(byInput.size, 3);
  assert.equal(byInput.get('z').action, 'v_roll');
  assert.deepEqual([byInput.get('slider2').action, byInput.get('slider2').physicalKey], ['v_move_back', 'left-toe']);
  assert.deepEqual([byInput.get('x').action, byInput.get('x').physicalKey], ['v_move_forward', 'right-toe']);
  assert.ok(on.bindings.some(b => b.slot === 3 && b.input === 'z' && b.action === 'v_roll'));
  assert.match(await fs.readFile(file, 'utf8'), /kb1_s/);
  assert.equal((await verifyLayout(request)).status, 'match');
});
