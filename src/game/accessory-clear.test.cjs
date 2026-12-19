'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadProfile, saveLayout, applyNextLaunch, verifyLayout } = require('./profile.cjs');
const { readXml } = require('./xml.cjs');

const closed = async () => {};
const rigs = [
  { stick: 'T.16000M R', accessory: 'MFD', input: 'button7', scope: { family: 'thrustmaster', pedals: false, apache: true } },
  { stick: 'Sol-R [R] Flightstick', accessory: 'Saitek Pro Flight Rudder Pedals', input: 'rotz', scope: { family: 'sol-r', pedals: true } },
  { stick: 'VPC Alpha R', accessory: 'VPC R1-FALCON Pedals', input: 'z', scope: { family: 'virpil', pedals: true } }
];

async function fixture(t, { stick, accessory, input }) {
  const livePath = await fs.mkdtemp(path.join(os.tmpdir(), 'uplink-accessory-'));
  t.after(() => fs.rm(livePath, { recursive: true, force: true }));
  const active = path.join(livePath, 'user/client/0/Profiles/default/actionmaps.xml');
  const catalog = path.join(livePath, 'Data/Libs/Config/defaultProfile.xml');
  await fs.mkdir(path.dirname(active), { recursive: true });
  await fs.mkdir(path.dirname(catalog), { recursive: true });
  await fs.writeFile(catalog, '<profile><actionmap name="flight"><action name="landing" joystick=""/></actionmap></profile>');
  const setProfile = (slot, assigned = true) => fs.writeFile(active, '<ActionMaps profileName="default">' +
    '<options type="joystick" instance="1" Product="' + stick + '"/>' +
    '<options type="joystick" instance="' + slot + '" Product="' + accessory + '"/>' +
    '<actionmap name="flight"><action name="landing"><rebind input="js1_button1"/>' +
    (assigned ? '<addbind input="js' + slot + '_' + input + '"/>' : '') +
    '<rebind input="kb1_l"/></action></actionmap></ActionMaps>');
  await setProfile(3);
  return { livePath, active, catalog, setProfile };
}

for (const rig of rigs) {
  const { accessory, input, scope } = rig;
  for (const move of [false, true]) {
    test(accessory + ' follows a shared action ' + (move ? 'moved to a stick' : 'cleared from the accessory') + ' across saves', async t => {
      const { livePath, active, setProfile } = await fixture(t, rig);
      const edit = { context: 'flight', action: 'landing', previous: { slot: 3, input },
        slot: move ? 1 : 3, input: move ? 'button2' : null };
      const first = await saveLayout({ livePath, name: 'Edit', edits: [edit] });
      const copy = await saveLayout({ livePath, profilePath: first.path, expectedRevision: first.revision, name: 'Copy' });
      await setProfile(4);
      const options = { livePath, profilePath: copy.path, expectedRevision: copy.revision,
        expectedActiveRevision: (await loadProfile({ livePath })).source.revision, scope };
      const off = { ...options, scope: { family: scope.family, pedals: false, apache: false } };
      const stickOnly = await applyNextLaunch(off, closed);
      assert.ok((await fs.readFile(active, 'utf8')).includes('js4_' + input));
      assert.equal((await verifyLayout(off)).status, 'match');
      assert.equal((await verifyLayout(options)).status, 'different');
      const applied = await applyNextLaunch({ ...options, expectedActiveRevision: stickOnly.activeRevision }, closed);
      assert.equal(applied.changed, true);
      const text = await fs.readFile(active, 'utf8');
      assert.match(text, /kb1_l/);
      assert.match(text, /js1_button1/);
      assert.equal(text.includes('js1_button2'), move);
      assert.doesNotMatch(text, /js[34]_/);
      assert.equal((await verifyLayout(options)).status, 'match');
    });
  }

  test('a sticks-only preset that lists ' + accessory + ' preserves live accessory assignments', async t => {
    const { livePath, active, setProfile } = await fixture(t, rig);
    await setProfile(3, false);
    const saved = await saveLayout({ livePath, name: 'Sticks', edits: [
      { context: 'flight', action: 'landing', slot: 1, input: 'button2' }
    ] });
    await setProfile(3);
    const options = { livePath, profilePath: saved.path, expectedRevision: saved.revision,
      expectedActiveRevision: (await loadProfile({ livePath })).source.revision, scope };
    await applyNextLaunch(options, closed);
    const text = await fs.readFile(active, 'utf8');
    assert.match(text, /js1_button2/);
    assert.ok(text.includes('js3_' + input));
    assert.equal((await verifyLayout(options)).status, 'match');
  });
}

test('clearing an inherited JS1 accessory input retains the explicit stick alternative', async t => {
  const { livePath, active, catalog } = await fixture(t, rigs[0]);
  await fs.writeFile(catalog, '<profile><actionmap name="flight"><action name="landing" joystick="button7"/></actionmap></profile>');
  await fs.writeFile(active, '<ActionMaps profileName="default">' +
    '<options type="joystick" instance="1" Product="MFD"/><options type="joystick" instance="2" Product="T.16000M R"/>' +
    '<actionmap name="flight"><action name="landing"><addbind input="js2_button1"/></action></actionmap></ActionMaps>');
  const saved = await saveLayout({ livePath, name: 'Remove inherited', edits: [
    { context: 'flight', action: 'landing', previous: { slot: 1, input: 'button7' }, slot: 1, input: null }
  ] });
  const options = { livePath, profilePath: saved.path, expectedRevision: saved.revision,
    expectedActiveRevision: (await loadProfile({ livePath })).source.revision, scope: rigs[0].scope };
  assert.equal((await verifyLayout(options)).status, 'different');
  await applyNextLaunch(options, closed);
  assert.deepEqual((await loadProfile({ livePath })).bindings.map(b => [b.slot, b.input]), [[2, 'button1']]);
  assert.equal((await verifyLayout(options)).status, 'match');
});

test('external XML filenames allow ordinary punctuation and keep existing and active files protected', async t => {
  const { livePath } = await fixture(t, rigs[0]);
  for (const name of ['Setup (2)', 'Flight & mining']) {
    const exportPath = path.join(livePath, name + '.xml');
    await saveLayout({ livePath, name, exportPath });
    const bytes = await fs.readFile(exportPath);
    assert.equal(readXml(bytes).attrs.profileName, name);
    await assert.rejects(saveLayout({ livePath, name: 'Other', exportPath }), /already exists/);
    assert.deepEqual(await fs.readFile(exportPath), bytes);
    await assert.rejects(saveLayout({ livePath, name }), /layout name/);
  }
  for (const filename of ['actionmaps.xml', 'NUL.xml', 'copy.txt']) {
    await assert.rejects(saveLayout({ livePath, name: 'Test', exportPath: path.join(livePath, filename) }), /active profile|XML layout/);
  }
});
