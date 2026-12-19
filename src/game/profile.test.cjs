'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const gameArchive = require('./archive.cjs');
const { loadProfile, listSources, saveLayout, namedLayoutRevision, listActions, verifyLayout, applyNextLaunch } = require('./profile.cjs');
const { getActiveFileState, restoreActiveFile } = require('./active-files.cjs');
const { readXml } = require('./xml.cjs');
const { stickFamily, stickHand } = require('../rig/device-identity.mjs');
const { physicalInput } = require('../ui/bindings.mjs');
const { resolveTarget, previewEdit, draftDevices, saveEdits } = require('../ui/edit-draft.mjs');

async function fixture(t) {
  const livePath = await fs.mkdtemp(path.join(os.tmpdir(), 'hotas-uplink-test-'));
  t.after(() => fs.rm(livePath, { recursive: true, force: true }));
  async function put(rel, text) {
    const file = path.join(livePath, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
    return file;
  }
  const game = `<profile>
    <actionmap name="flight" UILabel="@flight">
      <action name="pitch" joystick="y" UILabel="@pitch"/>
      <action name="landing" joystick="button1" activationMode="tap" UILabel="@land"/>
      <action name="clear" joystick="button2"/>
      <action name="multiple" joystick="button3"/>
    </actionmap>
    <actionmap name="turret"><action name="landing" joystick="button1"/></actionmap>
  </profile>`;
  await put('Data/Libs/Config/defaultProfile.xml', game);
  await put('Data/Localization/english/global.ini', 'flight=Flight\npitch=Pitch\nland=Request landing');
  return { livePath, put };
}

test('preview, apply, reopen and restore a saved layout with swapped joystick slots', async t => {
  const { livePath, put } = await fixture(t);
  const closed = async () => {};
  const options = (left, right) =>
    '<options type="joystick" instance="' + left + '" Product="VKB Gladiator L"/>' +
    '<options type="joystick" instance="' + right + '" Product="VKB Gladiator R"/>';
  const before = '<?xml version="1.0"?>\r\n<ActionMaps><ActionProfiles version="1" profileName="default">' +
    options(2, 1) + '<actionmap name="flight"><action name="landing"><rebind input="kb1_l"/>' +
    '<rebind input="js1_button8"/></action></actionmap></ActionProfiles></ActionMaps>\r\n';
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', before);
  const saved = '<ActionMaps version="1" profileName="Test">' + options(1, 2) +
    '<actionmap name="flight"><action name="landing"><rebind input="js1_button9"/></action>' +
    '<action name="legacy"><rebind input="js1_button3"/><rebind input="js2_button7"/></action></actionmap></ActionMaps>';
  const profilePath = await put('user/client/0/Controls/Mappings/layout_test_exported.xml', saved);
  const preview = await loadProfile({ livePath, profilePath });
  const status = await getActiveFileState(livePath, closed);
  const request = { livePath, profilePath, expectedRevision: preview.source.revision, expectedActiveRevision: status.activeRevision };
  assert.ok(status.canApply, status.reason);
  assert.equal(await fs.readFile(active, 'utf8'), before);
  await fs.appendFile(profilePath, '\n');
  await assert.rejects(applyNextLaunch(request, closed), /changed/i);
  assert.equal(await fs.readFile(active, 'utf8'), before);
  await fs.writeFile(profilePath, saved);
  const applied = await applyNextLaunch(request, closed);
  assert.ok(applied.changed);
  assert.equal(applied.unlistedActionCount, 1);
  const reopened = await loadProfile({ livePath });
  assert.equal(reopened.source.name, 'default');
  assert.deepEqual(reopened.bindings.filter(b => b.context === 'flight' && b.action === 'landing')
    .map(b => [b.device, b.slot, b.input]), [['left', 2, 'button9']]);
  assert.match(await fs.readFile(active, 'utf8'), /input="kb1_l"/);
  assert.equal(await fs.readFile(applied.backup.path, 'utf8'), before);
  const again = await applyNextLaunch({ ...request, expectedActiveRevision: reopened.source.revision }, closed);
  assert.equal(again.changed, false);
  const undo = await getActiveFileState(livePath, closed);
  assert.equal(undo.backup.id, applied.backup.id);
  await restoreActiveFile({ livePath, expectedActiveRevision: undo.activeRevision, backupId: undo.backup.id }, closed);
  assert.equal(await fs.readFile(active, 'utf8'), before);
  assert.equal(await fs.readFile(profilePath, 'utf8'), saved);
});

test('profile inherits per action/device type, honors blank joystick overrides, gestures and context', async t => {
  const { livePath, put } = await fixture(t);
  const name = 'user/client/0/Profiles/default/actionmaps.xml';
  const explicit = `<ActionMaps><ActionProfiles profileName="current">
    <options type="joystick" instance="2" Product="VKBsim Gladiator EVO OT L SEM"/>
    <options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/>
    <actionmap name="flight">
      <action name="pitch"><rebind input="kb1_k"/></action>
      <action name="clear"><rebind input="js2_ "/></action>
      <action name="landing"><rebind input="js2_button57" multiTap="2"/></action>
      <action name="multiple"><rebind input="js1_button6"/><rebind input="js2_button6"/></action>
    </actionmap></ActionProfiles></ActionMaps>`;
  const file = await put(name, explicit);
  const { devices, bindings, source } = await loadProfile({ livePath });
  assert.equal(source.kind, 'active');
  assert.equal(devices.find(d => d.slot === 2).device, 'left');
  assert.equal(bindings.find(b => b.action === 'pitch').origin, 'default');
  assert.equal(bindings.find(b => b.action === 'pitch').device, 'right');
  assert.ok(!bindings.some(b => b.action === 'clear'));
  const landing = bindings.find(b => b.action === 'landing' && b.context === 'flight');
  assert.deepEqual([landing.label, landing.gesture, landing.input, landing.contextLabel],
    ['Request landing', 'Double tap', 'button57', 'Flight']);
  assert.equal(bindings.find(b => b.action === 'landing' && b.context === 'turret').input, 'button1');
  assert.equal(bindings.filter(b => b.action === 'multiple').length, 2);
  assert.equal(await fs.readFile(file, 'utf8'), explicit);
});

test('personal picker rescans the current installation and lists active then newest exports without a catalog', async t => {
  const { livePath, put } = await fixture(t);
  await fs.unlink(path.join(livePath, 'Data/Libs/Config/defaultProfile.xml'));
  const dir = 'user/client/0/Controls/Mappings/';
  const names = async () => (await listSources(livePath, true)).map(s => s.name);
  assert.deepEqual(await names(), []);
  await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps/>');
  const old = await put(dir + 'A.xml', '<ActionMaps/>');
  await fs.utimes(old, 1, 1);
  await put(dir + 'B.XML', '<ActionMaps/>');
  await put(dir + 'layout.xml.bak', '');
  assert.deepEqual(await names(), ['Active game profile', 'B.XML', 'A.xml']);
  await fs.unlink(old);
  assert.deepEqual(await names(), ['Active game profile', 'B.XML']);
});

test('no active layout starts blank and an export supplies its own device identities', async t => {
  const { livePath, put } = await fixture(t);
  const absent = path.join(livePath, 'missing-install');
  assert.equal((await loadProfile({ livePath: absent })).source.missing, 'game-data');
  await assert.rejects(fs.stat(absent), { code: 'ENOENT' });
  const blank = await loadProfile({ livePath });
  assert.equal(blank.source.kind, 'blank');
  assert.equal(blank.source.missing, 'active-profile');
  assert.equal(blank.bindings.length, 0);
  const exportXml = `<ActionMaps profileName="old">
    <options type="joystick" instance="1" Product="VKBsim Gladiator EVO OT L SEM"/>
    <actionmap name="flight"><action name="landing"><rebind input="js2_button4"/></action></actionmap>
  </ActionMaps>`;
  const filename = await put('user/client/0/Controls/Mappings/layout_old_exported.xml', exportXml);
  const entries = await listSources(livePath);
  assert.deepEqual(entries.map(e => e.path), [filename, 'starter:vkb', 'starter:virpil', 'starter:t16000m-duo', 'starter:x56', 'starter:sol-r']);
  const snapshot = await loadProfile({ livePath, profilePath: filename });
  assert.equal(snapshot.source.kind, 'export');
  assert.equal(snapshot.source.missing, undefined);
  assert.equal(snapshot.bindings.find(b => b.action === 'pitch').device, 'left');
  assert.equal(snapshot.bindings.find(b => b.input === 'button4').device, 'unknown');
  assert.ok(snapshot.diagnostics.some(line => line.includes('Named export')));
  assert.ok(snapshot.diagnostics.some(line => line.includes('Unidentified')));
});

test('installed T.16000M presets identify their factory stick roles without assuming personal slot order', async t => {
  const { livePath, put } = await fixture(t);
  const archivePath = await put('Data.p4k', '');
  const product = 'T.16000M {B10A044F-0000-0000-0000-504944564944}';
  const device = slot => '<options type="joystick" instance="' + slot + '" Product="' + product + '"/>';
  const right = '<ActionMaps>' + device(1) + '</ActionMaps>';
  const dual = '<ActionMaps>' + device(1) + device(2) +
    '<actionmap name="flight"><action name="strafe"><rebind input="js2_rotz"/></action></actionmap></ActionMaps>';
  const folder = 'data/libs/config/mappings/';
  const installed = new Map([
    [folder + 'layout_t16000m_right.xml', Buffer.from(right)],
    [folder + 'layout_t16000m_dual.xml', Buffer.from(dual)],
    [folder + 'layout_t16000m_twcs.xml', Buffer.from('<ActionMaps/>')]
  ]);
  t.mock.method(gameArchive, 'readGameAssets', async (archive, names) => {
    assert.equal(archive, archivePath);
    return new Map(names.filter(name => installed.has(name)).map(name => [name, installed.get(name)]));
  });
  const presets = (await listSources(livePath)).filter(source => source.kind === 'builtin' && source.manufacturer === 'Thrustmaster');
  assert.deepEqual(presets.map(source => source.path), ['builtin:t16000m-right', 'builtin:t16000m-dual']);
  const single = await loadProfile({ livePath, profilePath: 'builtin:t16000m-right' });
  assert.deepEqual(single.devices.map(d => [d.slot, d.device]), [[1, 'right']]);
  const pair = await loadProfile({ livePath, profilePath: 'builtin:t16000m-dual' });
  assert.deepEqual(pair.devices.map(d => [d.slot, d.device]), [[1, 'right'], [2, 'left']]);
  assert.equal(pair.bindings.find(b => b.input === 'rotz').device, 'left');
  await put('user/client/0/Profiles/default/actionmaps.xml', dual);
  const active = await loadProfile({ livePath });
  assert.deepEqual(active.devices.map(d => d.device), ['unknown', 'unknown']);
});

test('identical T.16000M sticks can be saved, applied and verified on separately confirmed slots', async t => {
  const { livePath, put } = await fixture(t);
  const { duoSignature, pairDuoProfile } = await import('../rig/t16000m-routing.mjs');
  const { draftDevices } = await import('../ui/edit-draft.mjs');
  const product = 'T.16000M {B10A044F-0000-0000-0000-504944564944}';
  const slot = n => '<options type="joystick" instance="' + n + '" Product="' + product + '"/>';
  const xml = (left, right, button) => '<ActionMaps version="1">' + slot(left) + slot(right) +
    '<actionmap name="flight"><action name="landing"><rebind input="js' + left + '_button' + button +
    '"/></action><action name="pitch"><rebind input="js' + right + '_y"/></action></actionmap></ActionMaps>';
  const before = xml(4, 1, 2);
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', before);
  const file = await put('user/client/0/Controls/Mappings/layout_duo_exported.xml', xml(1, 3, 6));
  const source = await loadProfile({ livePath, profilePath: file });
  const current = await loadProfile({ livePath });
  const sourceHands = { signature: duoSignature(source.devices), left: 1, right: 3 };
  const activeHands = { signature: duoSignature(current.devices), left: 4, right: 1 };
  const scope = { family: 'thrustmaster', pedals: false, sourceHands, activeHands };
  const request = { livePath, profilePath: file, expectedRevision: source.source.revision, expectedActiveRevision: current.source.revision, scope };
  const closed = async () => {};
  for (const invalid of [{ ...scope, sourceHands: null }, { ...scope, activeHands: { ...activeHands, left: 1 } }]) {
    assert.equal((await verifyLayout({ ...request, scope: invalid })).status, 'inconclusive');
    await assert.rejects(applyNextLaunch({ ...request, scope: invalid }, closed), /identify sticks/i);
    assert.equal(await fs.readFile(active, 'utf8'), before);
  }
  const confirmed = pairDuoProfile(source, sourceHands);
  const copy = await saveLayout({ livePath, profilePath: file, name: 'Duo with hands',
    devices: draftDevices(confirmed, []), edits: [{ context: 'flight', action: 'multiple', slot: 1, device: 'left', input: 'button7' }] });
  const reopened = await loadProfile({ livePath, profilePath: copy.path });
  assert.deepEqual(reopened.devices.map(d => [d.slot, d.device]), [[1,'left'], [3,'right']]);
  assert.equal((await verifyLayout(request)).status, 'different');
  await applyNextLaunch(request, closed);
  const after = await fs.readFile(active, 'utf8');
  assert.match(after, /js4_button6/);
  assert.match(after, /js1_y/);
  assert.equal((await verifyLayout(request)).status, 'match');
});

test('a transient archive read failure recovers on request and successful reads stay cached', async t => {
  const { livePath, put } = await fixture(t);
  const emptyZip = Buffer.alloc(22);
  emptyZip.writeUInt32LE(0x06054b50);
  const archive = await put('Data.p4k', emptyZip);
  await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps profileName="test"/>');

  const realOpen = fs.open;
  let opens = 0;
  t.mock.method(fs, 'open', async (file, ...args) => {
    if (file === archive && ++opens === 1) {
      throw Object.assign(new Error('Fixture archive is busy'), { code: 'EBUSY' });
    }
    return realOpen(file, ...args);
  });

  const first = await loadProfile({ livePath });
  assert.ok(first.diagnostics.some(detail => detail.includes('Fixture archive is busy')));
  assert.equal(opens, 1);

  const [next, simultaneous] = await Promise.all([loadProfile({ livePath }), loadProfile({ livePath })]);
  for (const profile of [next, simultaneous]) {
    assert.ok(!profile.diagnostics.some(detail => detail.includes('archive')));
  }
  await listActions({ livePath });
  assert.equal(opens, 2);
});

test('named exports preserve other controls, metadata, modifiers, comments, alternatives and sources', async t => {
  const { livePath, put } = await fixture(t);
  const content = `<?xml version="1.0"?>
<ActionMaps version="1" optionsVersion="2" rebindVersion="2" profileName="Before">
 <CustomisationUIHeader label="Before" description="Keep &amp; decode" image="image"><devices/><categories/></CustomisationUIHeader>
 <options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/>
 <options type="joystick" instance="2" Product="VKBsim Gladiator EVO OT L SEM"><axis invert="1"/></options>
 <modifiers><mod input="kb1_lshift"/></modifiers>
 <!-- preserved comment -->
 <extra ignored="yes"><![CDATA[4 < 8]]></extra>
 <actionmap name="flight"><action name="landing">
   <rebind input="js2_button5" multiTap="2" activationMode="hold" extension="keep"/>
   <rebind input="js1_lshift+button10" activationMode="tap"/>
   <rebind input="kb1_k"/>
 </action></actionmap>
</ActionMaps>`;
  const file = await put('user/client/0/Controls/Mappings/layout_before_exported.xml', content);
  const before = await loadProfile({ livePath, profilePath: file });
  const result = await saveLayout({ livePath, profilePath: file, expectedRevision: before.source.revision, name: 'After', edits: [
    { context: 'flight', action: 'landing', previous: { slot: 2, input: 'button5', multiTap: 2 }, slot: 1,
      device: 'right', input: 'slider1', physicalDevice: 'sem', physicalKey: 'flaps-axis' },
    { context: 'flight', action: 'pitch', slot: 2, device: 'left', input: 'roty', mode: 'add' }
  ] });
  assert.equal(await fs.readFile(file, 'utf8'), content);
  const xml = await fs.readFile(result.path, 'utf8');
  for (const piece of ['<modifiers><mod input="kb1_lshift"/></modifiers>', '<axis invert="1"/>',
    '<extra ignored="yes"><![CDATA[4 < 8]]></extra>', '<!-- preserved comment -->',
    '<rebind input="kb1_k"/>', '<addbind input="js1_lshift+button10" activationMode="tap"/>']) assert.ok(xml.includes(piece));
  assert.equal(readXml(Buffer.from(xml)).tag, 'ActionMaps');
  const after = await loadProfile({ livePath, profilePath: result.path });
  const moved = after.bindings.find(b => b.input === 'slider1');
  assert.deepEqual([moved.physicalDevice, moved.physicalKey, moved.device, moved.activationMode, moved.multiTap], ['sem', 'flaps-axis', 'right', 'hold', 2]);
  assert.ok(xml.includes('extension="keep"'));
  assert.deepEqual(after.bindings.filter(b => b.action === 'pitch').map(b => b.input), ['y', 'roty']);
  assert.equal(after.bindings.filter(b => b.input === 'lshift+button10').length, 1);
  assert.equal(after.bindings.find(b => b.context === 'turret').origin, 'default');
  const cloned = await saveLayout({ livePath, profilePath: result.path, name: 'Another', edits: [] });
  assert.equal((await loadProfile({ livePath, profilePath: cloned.path })).bindings.find(b => b.input === 'slider1').physicalKey, 'flaps-axis');

  await assert.rejects(saveLayout({ livePath, profilePath: file, name: 'After', edits: [] }), /already exists/);
  assert.equal(await fs.readFile(result.path, 'utf8'), xml);
  await assert.rejects(saveLayout({ livePath, profilePath: file, name: 'Bad', expectedRevision: 'outdated' }), /changed on disk/);
  await assert.rejects(saveLayout({ livePath, profilePath: file, name: '../bad' }), /layout name/);
  await assert.rejects(saveLayout({ livePath, profilePath: file, name: 'Ambiguous', edits: [
    { context:'flight', action:'landing', slot:1, input:'button17' }
  ] }), /which existing/);
});

test('a running game can rewrite the active file while a draft is exported, retried and saved', async t => {
  const { livePath, put } = await fixture(t);
  const original = '<ActionMaps><ActionProfiles profileName="default">' +
    '<options type="joystick" instance="2" Product="T.16000M"/>' +
    '<actionmap name="flight"><action name="landing"><rebind input="js2_button5"/>' +
    '<rebind input="kb1_k"/></action></actionmap></ActionProfiles></ActionMaps>';
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', original);
  let snapshot;
  const opened = await loadProfile({ livePath, captureSnapshot: value => { snapshot = value; } });
  const draft = { livePath, snapshot, expectedRevision: opened.source.revision, name: 'Flying',
    edits: [{ context: 'flight', action: 'landing', previous: { slot: 2, input: 'button5' }, slot: 2, input: 'button7' }] };
  const exportPath = path.join(livePath, 'Flying.xml');
  await fs.writeFile(active, '<ActionMaps>');
  await saveLayout({ ...draft, exportPath });
  const exported = await fs.readFile(exportPath, 'utf8');
  assert.match(exported, /js2_button7/);
  assert.match(exported, /kb1_k/);
  assert.equal(await fs.readFile(active, 'utf8'), '<ActionMaps>');
  await assert.rejects(saveLayout({ ...draft, exportPath }), /already exists/);
  await assert.rejects(saveLayout({ ...draft, exportPath: active }), /active profile/);
  await assert.rejects(saveLayout({ ...draft, expectedRevision: 'wrong' }), /does not match/);
  await assert.rejects(saveLayout({ ...draft, profilePath: exportPath }), /does not match/);
  const current = original.replace('button5', 'button10').replace('kb1_k', 'kb1_j');
  await fs.writeFile(active, current);
  const saved = await saveLayout(draft);
  assert.equal(await fs.readFile(saved.path, 'utf8'), exported);
  assert.equal(await fs.readFile(active, 'utf8'), current);
  assert.equal(await fs.readFile(exportPath, 'utf8'), exported);
  const overwrite = { filename: saved.filename, expectedRevision: saved.revision };
  await fs.writeFile(saved.path, '<ActionMaps profileName="other"/>');
  await assert.rejects(saveLayout({ ...draft, overwrite }), /saved layout changed/);
  assert.equal(await fs.readFile(saved.path, 'utf8'), '<ActionMaps profileName="other"/>');
});

test('a changed named layout can be rescued under a new name without overwriting the newer file', async t => {
  const { livePath, put } = await fixture(t);
  const file = await put('user/client/0/Controls/Mappings/Pair.xml',
    '<ActionMaps profileName="Pair"><actionmap name="flight"><action name="landing"><rebind input="js1_button8"/></action></actionmap></ActionMaps>');
  let snapshot;
  const opened = await loadProfile({ livePath, profilePath: file, captureSnapshot: value => { snapshot = value; } });
  const current = '<ActionMaps profileName="Changed"/>';
  await fs.writeFile(file, current);
  const draft = { livePath, profilePath: file, expectedRevision: opened.source.revision, snapshot, name: 'Pair',
    edits: [{ context: 'flight', action: 'landing', slot: 1, input: 'button9', previous: { slot: 1, input: 'button8' } }] };
  await assert.rejects(saveLayout({ ...draft, overwrite: { filename: 'Pair.xml', expectedRevision: draft.expectedRevision } }), /new name/);
  const saved = await saveLayout({ ...draft, name: 'Separate' });
  assert.match(await fs.readFile(saved.path, 'utf8'), /js1_button9/);
  assert.equal(await fs.readFile(file, 'utf8'), current);
});

test('a named layout can be saved in place, copied and explicitly saved over another export', async t => {
  const { livePath, put } = await fixture(t);
  const directory = 'user/client/0/Controls/Mappings/';
  const original = await put(directory + 'Squad.xml', '<ActionMaps profileName="Squad / B"><actionmap name="flight"><action name="landing"><rebind input="js1_button17"/><rebind input="kb1_k"/></action></actionmap></ActionMaps>');
  const untouchedActive = '<ActionMaps profileName="active"/>';
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', untouchedActive);
  const opened = await loadProfile({ livePath, profilePath: original });
  const current = { filename: 'Squad.xml', expectedRevision: opened.source.revision };
  const edit = { context: 'flight', action: 'landing', slot: 1, input: 'button23' };
  const saved = await saveLayout({ livePath, profilePath: original, expectedRevision: current.expectedRevision,
    name: opened.source.name, overwrite: current, edits: [edit] });
  assert.equal(saved.sourceId, 'export:Squad.xml');
  assert.equal(saved.path, original);
  assert.equal(saved.revision, await namedLayoutRevision(livePath, current.filename));
  assert.notEqual(saved.revision, current.expectedRevision);
  const updated = await loadProfile({ livePath, profilePath: saved.path });
  assert.equal(updated.source.name, 'Squad / B');
  assert.ok(updated.bindings.some(row => row.input === 'button23'));
  assert.match(await fs.readFile(original, 'utf8'), /kb1_k/);

  const copy = await saveLayout({ livePath, profilePath: original, expectedRevision: saved.revision, name: 'Test copy' });
  const replace = { filename: copy.filename, expectedRevision: copy.revision };
  const other = await saveLayout({ livePath, profilePath: original, expectedRevision: saved.revision, name: 'Test copy',
    overwrite: replace, edits: [{ ...edit, input: 'button31' }] });
  assert.equal(other.path, copy.path);
  assert.match(await fs.readFile(other.path, 'utf8'), /js1_button31/);
  assert.equal(await namedLayoutRevision(livePath, current.filename), saved.revision);
  assert.equal(await fs.readFile(active, 'utf8'), untouchedActive);
  assert.deepEqual((await fs.readdir(path.dirname(original))).sort(), [current.filename, copy.filename].sort());
});

test('overwriting checks the reviewed target independently of the source and publishes only complete files', async t => {
  const { livePath, put } = await fixture(t);
  const xml = '<ActionMaps profileName="test"/>';
  const source = await put('user/client/0/Controls/Mappings/layout_a_exported.xml', xml);
  const b = await put('user/client/0/Controls/Mappings/layout_b_exported.xml', xml);
  const expectedRevision = await namedLayoutRevision(livePath, path.basename(b));
  const write = (input, target = path.basename(b), revision = expectedRevision) => saveLayout({
    livePath, profilePath: source, expectedRevision, name: 'b', overwrite: { filename: target, expectedRevision: revision },
    edits: [{ context: 'flight', action: 'landing', slot: 1, input }]
  });
  for (const invalid of ['../Profiles/default/actionmaps.xml', '..\\else.xml', 'X:other.xml', 'test.ini', '/a.xml']) {
    await assert.rejects(write('button3', invalid), /game mappings folder/);
  }
  await assert.rejects(write('button3', 'layout_b_exported.xml', null), /Review the saved layout/);
  await assert.rejects(write('button3', 'absent.xml'), /no longer exists/);
  await fs.writeFile(source, '<ActionMaps profileName="new source"/>');
  await assert.rejects(write('button3'), /source profile changed/);
  assert.equal(await fs.readFile(b, 'utf8'), xml);
  await fs.writeFile(source, xml);
  await fs.writeFile(b, '<ActionMaps profileName="external changes"/>');
  await assert.rejects(write('button3'), /changed on disk/);
  assert.match(await fs.readFile(b, 'utf8'), /external changes/);
  await fs.writeFile(b, xml);
  const results = await Promise.allSettled([write('button3'), write('button4')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const latest = await loadProfile({ livePath, profilePath: b });
  assert.equal(latest.source.revision, results.find(result => result.status === 'fulfilled').value.revision);
  assert.equal(await fs.readFile(source, 'utf8'), xml);
  assert.deepEqual((await fs.readdir(path.dirname(b))).sort(), [path.basename(source), path.basename(b)].sort());
  await put('user/client/0/Controls/Mappings/notes.xml', '<Notes/>');
  await assert.rejects(namedLayoutRevision(livePath, 'notes.xml'), /Star Citizen saved layout/);
});

test('ambiguous control profiles cannot be opened, copied or replaced even with a matching revision', async t => {
  const { livePath, put } = await fixture(t);
  await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps profileName="active"/>');
  const filename = 'Pair.xml';
  const first = '<ActionProfiles profileName="First"/>';
  for (const xml of [
    '<ActionMaps>' + first + '<ActionProfiles profileName="Second"/></ActionMaps>',
    '<ActionMaps><actionmap name="flight"/>' + first + '</ActionMaps>',
    '<ActionMaps><ActionProfiles>' + first + '</ActionProfiles></ActionMaps>',
  ]) {
    const profilePath = await put('user/client/0/Controls/Mappings/' + filename, xml);
    const expectedRevision = createHash('sha256').update(xml).digest('hex');
    const overwrite = { filename, expectedRevision };
    const ambiguous = /Multiple control profiles/;
    await assert.rejects(loadProfile({ livePath, profilePath }), ambiguous);
    await assert.rejects(saveLayout({ livePath, profilePath, name: 'First', overwrite }), ambiguous);
    await assert.rejects(saveLayout({ livePath, profilePath, name: 'Copy', expectedRevision, snapshot: {
      source: { livePath, path: profilePath, revision: expectedRevision }, bytes: Buffer.from(xml),
    } }), ambiguous);
    await assert.rejects(namedLayoutRevision(livePath, filename), ambiguous);
    await assert.rejects(saveLayout({ livePath, name: 'Replacement', overwrite }), ambiguous);
    assert.equal(await fs.readFile(profilePath, 'utf8'), xml);
    assert.deepEqual(await fs.readdir(path.dirname(profilePath)), [filename]);
  }
});

test('overwriting refuses a mappings directory redirected to the active profile', async t => {
  const { livePath, put } = await fixture(t);
  const xml = '<ActionMaps profileName="active"/>';
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', xml);
  const controls = path.join(livePath, 'user/client/0/Controls');
  const mappings = path.join(controls, 'Mappings');
  await fs.mkdir(controls);
  try { await fs.symlink(path.dirname(active), mappings, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (error.code === 'EPERM') return t.skip('The environment prevents creating a test directory link.');
    throw error;
  }
  await assert.rejects(namedLayoutRevision(livePath, 'actionmaps.xml'), /outside the game mappings folder/);
  await assert.rejects(saveLayout({ livePath, name: 'Active', overwrite: {
    filename: 'actionmaps.xml', expectedRevision: (await loadProfile({ livePath })).source.revision } }), /outside the game mappings folder/);
  assert.deepEqual(await fs.readdir(path.dirname(active)), ['actionmaps.xml']);
  assert.equal(await fs.readFile(active, 'utf8'), xml);
});

test('active wrapper converts to portable mapping, clearing one alternative preserves its siblings', async t => {
  const { livePath, put } = await fixture(t);
  const file = await put('user/client/0/Profiles/default/actionmaps.xml', `<ActionMaps><ActionProfiles profileName="default" rebindVersion="2">
    <options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/>
    <actionmap name="flight"><action name="landing"><rebind input="js1_button3"/><rebind input="js1_button4"/><rebind input="mo1_mouse1"/></action></actionmap>
  </ActionProfiles></ActionMaps>`);
  const original = await fs.readFile(file, 'utf8');
  const result = await saveLayout({ livePath, name: 'Cleared', edits: [
    { context: 'flight', action: 'landing', slot:1, input:null, previous: { slot:1, input:'button3' } },
    { context: 'flight', action: 'pitch', slot:1, input:null, previous: { slot:1, input:'y' } }
  ] });
  const xml = await fs.readFile(result.path, 'utf8');
  assert.equal(xml.includes('ActionProfiles'), false);
  assert.ok(xml.includes('<CustomisationUIHeader') && xml.includes('<mouse instance="1"'));
  assert.ok(xml.includes('mo1_mouse1') && xml.includes('js1_ "'));
  const reopened = await loadProfile({ livePath, profilePath: result.path });
  assert.deepEqual(reopened.bindings.filter(b=>b.context === 'flight' && b.action === 'landing').map(b=>b.input), ['button4']);
  assert.ok(!reopened.bindings.some(b => b.action === 'pitch'));
  assert.equal(await fs.readFile(file,'utf8'), original);
});

test('an exact binding for a retired action can be removed, applied and restored', async t => {
  const { livePath, put } = await fixture(t);
  const original = `<ActionMaps profileName="default">
    <options type="joystick" instance="2" Product="VKB Gladiator L SEM"/>
    <actionmap name="flight">
      <action name="retired"><rebind input="js2_button57" multiTap="2"/><addbind input="js2_button60"/><rebind input="kb1_o"/></action>
      <action name="landing"><rebind input="js2_button42"/><addbind input="js2_button57"/></action>
    </actionmap></ActionMaps>`;
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', original);
  const target = { context: 'flight', action: 'retired', slot: 2, input: null };
  const previous = { slot: 2, input: 'button57', multiTap: 2, activationMode: '' };
  const save = edit => saveLayout({ livePath, name: 'Clean contact', edits: [edit] });
  await assert.rejects(save({ ...target, input: 'button20', mode: 'add' }), /absent from the installed game catalog/);
  await assert.rejects(save(target), /absent from the installed game catalog/);
  await assert.rejects(save({ ...target, previous: { ...previous, multiTap: 1 } }), /previous assignment/);
  const layout = await save({ ...target, previous });
  const expected = [['landing', 'button42'], ['landing', 'button57'], ['retired', 'button60']];
  const rows = async profilePath => (await loadProfile({ livePath, profilePath })).bindings
    .filter(row => row.slot === 2).map(row => [row.action, row.input]).sort();
  assert.deepEqual(await rows(layout.path), expected);
  const closed = async () => {};
  const status = await getActiveFileState(livePath, closed);
  const applied = await applyNextLaunch({ livePath, profilePath: layout.path,
    expectedRevision: layout.revision, expectedActiveRevision: status.activeRevision }, closed);
  assert.deepEqual(await rows(), expected);
  assert.match(await fs.readFile(active, 'utf8'), /<rebind input="kb1_o"\/>/);
  await restoreActiveFile({ livePath, expectedActiveRevision: applied.activeRevision, backupId: applied.backup.id }, closed);
  assert.equal(await fs.readFile(active, 'utf8'), original);
});

test('two buttons on the same SEM survive save and reload, and either assignment can be edited or cleared', async t => {
  const { livePath, put } = await fixture(t);
  const original = await put('user/client/0/Profiles/default/actionmaps.xml', `<ActionMaps>
    <options type="joystick" instance="2" Product="VKB Gladiator L SEM"/>
    <actionmap name="flight"><action name="landing">
      <rebind input="js2_button42" activationMode="onPress"/><addbind input="kb1_l"/>
    </action></actionmap></ActionMaps>`);
  const target = { context: 'flight', action: 'landing', slot: 2 };
  const saved = await saveLayout({ livePath, profilePath: original, name: 'Two buttons', edits: [
    { ...target, mode: 'add', input: 'button58', multiTap: 2, physicalDevice: 'sem' }
  ] });
  const getRows = async file => (await loadProfile({ livePath, profilePath: file })).bindings
    .filter(row => row.context === target.context && row.action === target.action);
  const xml = await fs.readFile(saved.path, 'utf8');
  assert.match(xml, /<rebind input="js2_button42" activationMode="onPress"\/>/);
  assert.match(xml, /<addbind input="js2_button58" multiTap="2">/);
  const loaded = await getRows(saved.path);
  assert.deepEqual(loaded.map(row => [row.input, row.multiTap]), [['button42', 1], ['button58', 2]]);
  assert.equal(loaded[1].physicalDevice, 'sem');
  await assert.rejects(saveLayout({ livePath, profilePath: saved.path, name: 'Equivalent press', edits: [
    { ...target, mode: 'add', input: 'button42', activationMode: 'press' }
  ] }), /already has that joystick assignment/);
  await assert.rejects(saveLayout({ livePath, profilePath: saved.path, name: 'Duplicate', edits: [
    { ...target, mode: 'add', input: 'button58', multiTap: 2 }
  ] }), /already has that joystick assignment/);
  const moved = await saveLayout({ livePath, profilePath: saved.path, name: 'Moved second', edits: [
    { ...target, previous: { slot: 2, input: 'button58' }, input: 'button59', physicalDevice: 'sem' }
  ] });
  assert.deepEqual((await getRows(moved.path)).map(row => row.input), ['button42', 'button59']);
  const promoted = await saveLayout({ livePath, profilePath: moved.path, name: 'Remaining button', edits: [
    { ...target, previous: { slot: 2, input: 'button42' }, input: null }
  ] });
  assert.match(await fs.readFile(promoted.path, 'utf8'), /<rebind input="js2_button59" multiTap="2">/);
  assert.equal((await getRows(promoted.path))[0].physicalDevice, 'sem');
  const cleared = await saveLayout({ livePath, profilePath: promoted.path, name: 'Cleared button', edits: [
    { ...target, previous: { slot: 2, input: 'button59' }, input: null }
  ] });
  assert.deepEqual(await getRows(cleared.path), []);
  assert.match(await fs.readFile(cleared.path, 'utf8'), /<addbind input="kb1_l"\/>/);
});

test('addbind alone supplements a default and a blank rebind suppresses it', async t => {
  const { livePath, put } = await fixture(t);
  const file = await put('user/client/0/Profiles/default/actionmaps.xml', `<ActionMaps>
    <actionmap name="flight">
      <action name="landing"><addbind input="js2_button6"/></action>
      <action name="pitch"><rebind input="js1_ "/><addbind input="js2_z"/></action>
    </actionmap></ActionMaps>`);
  const loaded = (await loadProfile({ livePath })).bindings.filter(row => row.context === 'flight');
  assert.deepEqual(loaded.filter(row => row.action === 'landing').map(row => [row.input, row.origin]), [
    ['button1', 'default'], ['button6', 'profile']
  ]);
  assert.deepEqual(loaded.filter(row => row.action === 'pitch').map(row => row.input), ['z']);
  const saved = await saveLayout({ livePath, profilePath: file, name: 'Add to inherited', edits: [
    { context: 'flight', action: 'landing', slot: 2, mode: 'add', input: 'button7' }
  ] });
  const xml = await fs.readFile(saved.path, 'utf8');
  assert.match(xml, /<rebind input="js1_button1"\/>/);
  assert.match(xml, /<addbind input="js2_button6"\/>/);
  assert.match(xml, /<addbind input="js2_button7"\/>/);
  const reopened = await loadProfile({ livePath, profilePath: saved.path });
  assert.deepEqual(reopened.bindings.filter(row => row.context === 'flight' && row.action === 'landing')
    .map(row => row.input), ['button1', 'button6', 'button7']);
});

test('action browsing uses localized category labels and preserves game category IDs for export', async t => {
  const { livePath, put } = await fixture(t);
  await put('Data/Libs/Config/defaultProfile.xml', '<profile>' +
    '<actionmap name="movement" UILabel="Movement" UICategory="@ui_flight"><action name="pitch" joystick="y"/></actionmap>' +
    '<actionmap name="misc" UILabel="Other" UICategory="@ui_missing"><action name="ping" joystick="button1"/></actionmap>' +
    '</profile>');
  await put('Data/Localization/english/global.ini', 'ui_flight=Flight');
  const catalog = await listActions({ livePath });
  const pitch = catalog.find(row => row.action === 'pitch');
  assert.deepEqual([pitch.contextLabel, pitch.categoryLabel, pitch.category], ['Movement', 'Flight', '@ui_flight']);
  assert.equal(catalog.find(row => row.action === 'ping').categoryLabel, '');
});

test('blank layout persists confirmed roles without inventing hardware and suppresses inherited joystick defaults', async t => {
  const { livePath } = await fixture(t);
  const catalog = await listActions({ livePath });
  assert.ok(catalog.some(a => a.context === 'flight' && a.action === 'landing' && a.label === 'Request landing'));
  const empty = await saveLayout({ livePath, blank: true, name:'Empty' });
  assert.deepEqual((await loadProfile({ livePath, profilePath: empty.path })).bindings, []);
  const added = await saveLayout({ livePath, blank: true, name:'First layout', edits:[
    { context:'flight', action:'landing', slot:2, device:'left', input:'button12' }
  ] });
  const view = await loadProfile({ livePath, profilePath: added.path });
  assert.equal(view.bindings.length, 1);
  assert.equal(view.bindings[0].device, 'left');
  assert.equal(view.devices.find(d => d.slot === 2).product, '');
});

test('offline VIRPIL edits retain their family on save, reopen, copy and next-launch apply', async t => {
  const { livePath, put } = await fixture(t);
  const device = { slot:1, device:'right', family:'virpil', product:'' };
  const draft = await saveLayout({ livePath, blank:true, name:'Offline', devices:[device],
    edits:[{ context:'flight', action:'landing', slot:1, device:'right', input:'button7' }] });
  const copy = await saveLayout({ livePath, profilePath:draft.path, name:'Copy' });
  const reopened = await loadProfile({ livePath, profilePath:copy.path });
  assert.deepEqual(reopened.devices, [device]);
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', `<ActionMaps>
    <options type="joystick" instance="1" Product="VKB Gladiator R"/>
    <options type="joystick" instance="2" Product="RIGHT VPC Stick MT-50CM3"/>
    <options type="joystick" instance="3" Product="VPC R1-FALCON Pedals"/>
    <actionmap name="flight"><action name="landing"><rebind input="js1_button4"/><addbind input="js3_button4"/></action></actionmap>
  </ActionMaps>`);
  const previous = await loadProfile({ livePath });
  await applyNextLaunch({ livePath, profilePath:copy.path, expectedRevision:reopened.source.revision,
    expectedActiveRevision:previous.source.revision }, async () => {});
  const text = await fs.readFile(active, 'utf8');
  for (const key of ['js1_button4', 'js2_button7', 'js3_button4']) assert.ok(text.includes(key));
});

const x56Stick = 'Saitek Pro Flight X-56 Rhino Stick {22210738-0000-0000-0000-504944564944}';
const x56Throttle = 'Saitek Pro Flight X-56 Rhino Throttle {A2210738-0000-0000-0000-504944564944}';

test('X56 product IDs and unambiguous names distinguish the throttle from the stick regardless of order', () => {
  const devices = [{ id: 't', name: 'Controller', vid: '0738', pid: 'A221' },
    { id: 's', name: 'Controller', vid: '0738', pid: '2221' }];
  for (const [side, products] of [
    ['left', [x56Throttle, devices[0], 'X-56 Rhino Throttle (HID)', 'Logitech G X56 H.O.T.A.S. Throttle']],
    ['right', [x56Stick, devices[1], 'X-56 Rhino Stick (HID)', 'Logitech X56 HOTAS Stick']]
  ]) {
    for (const product of products) {
      assert.equal(stickFamily(product), 'x56');
      assert.equal(stickHand(product), side);
    }
  }
  for (const product of ['Saitek X-55 Rhino Stick', 'X52 Throttle', 'X56', 'X56 Stick Throttle', 'vJoy X56 Stick',
    { name: 'X56 Stick', vid: '0738', pid: '2215' }, { name: 'X56 Throttle', vid: '046d', pid: 'a221' },
    x56Stick.replace('2221', 'A221')]) {
    assert.equal(stickFamily(product), null);
    assert.equal(stickHand(product), 'unknown');
  }
  const input = { id: 't', type: 'axis', axis: 'X' };
  assert.equal(physicalInput(input, devices, {}, 'x56').host, 'left');
  assert.equal(physicalInput({ ...input, id: 's' }, devices, {}, 'x56').host, 'right');
  assert.equal(physicalInput(input, devices, {}, 'virpil').host, 'unknown');
  assert.equal(physicalInput(input, [...devices, { ...devices[0], id: 'extra' }], {}, 'x56').host, 'unknown');
});

test('X56 edits and selective apply preserve unrelated controls across reordered slots and driver aliases', async t => {
  const { livePath, put } = await fixture(t);
  const pathToActive = 'user/client/0/Profiles/default/actionmaps.xml';
  const xml = '<ActionMaps><options type="joystick" instance="1" Product="' + x56Throttle + '"/>' +
    '<options type="joystick" instance="2" Product="' + x56Stick + '"/>' +
    '<actionmap name="flight"><action name="pitch"><rebind input="js2_y"/></action>' +
    '<action name="landing"><rebind input="js1_button4"/></action></actionmap></ActionMaps>';
  await put(pathToActive, xml);
  const profile = await loadProfile({ livePath });
  assert.deepEqual(profile.devices.map(d => d.device), ['left', 'right']);
  const control = { device: 'left', key: 'button12', family: 'x56', rows: [] };
  const target = resolveTarget({ profile, control });
  assert.equal(target.slot, 1);
  assert.equal(resolveTarget({ profile, control, slots: { left: 2 } }).ok, false);
  const { edits } = previewEdit({ profile, target, action: { context: 'flight', action: 'landing' } });
  const saved = await saveLayout({ livePath, name: 'Rhino', devices: draftDevices(profile, edits), edits: saveEdits(edits) });
  const before = '<ActionMaps><options type="joystick" instance="1" Product="Logitech X56 HOTAS Stick"/>' +
    '<options type="joystick" instance="3" Product="X56 H.O.T.A.S. Throttle"/>' +
    '<options type="joystick" instance="2" Product="T.16000M"/>' +
    '<actionmap name="flight"><action name="pitch"><rebind input="js1_x"/></action>' +
    '<action name="landing"><rebind input="js3_button9"/><addbind input="js2_button5"/>' +
    '<rebind input="kb1_l"/></action></actionmap></ActionMaps>';
  const file = await put(pathToActive, before);
  const options = { livePath, profilePath: saved.path, scope: { family: 'x56', pedals: false },
    expectedRevision: (await loadProfile({ livePath, profilePath: saved.path })).source.revision };
  const review = await verifyLayout(options);
  assert.ok(review.reviewId, review.selectionIssue || review.message);
  const landing = review.differences.find(d => d.id === 'flight/landing');
  assert.deepEqual(landing.saved.map(d => [d.slot, d.targetSlot, d.input]), [[1, 3, 'button12']]);
  const result = await applyNextLaunch({ ...options, expectedActiveRevision: review.activeRevision,
    selection: { reviewId: review.reviewId, actionIds: [landing.id] } }, async () => {});
  assert.equal(await fs.readFile(result.backup.path, 'utf8'), before);
  const applied = await fs.readFile(file, 'utf8');
  for (const input of ['js1_x', 'js2_button5', 'js3_button12', 'kb1_l']) assert.ok(applied.includes(input));
  assert.equal(applied.includes('js3_button9'), false);
  // Inherited JS1 defaults also differ across this reorder. Only Landing changed.
  assert.deepEqual((await verifyLayout(options)).differences.map(d => d.id),
    review.differences.map(d => d.id).filter(id => id !== landing.id));

  await put(pathToActive, before.replace('<ActionMaps>', '<ActionMaps><options type="joystick" instance="4" Product="' + x56Throttle + '"/>'));
  const duplicate = await loadProfile({ livePath });
  await assert.rejects(applyNextLaunch({ ...options, expectedActiveRevision: duplicate.source.revision },
    async () => {}), /uniquely match the X56 throttle/);
});

test('anonymous X56 exports retain their family through save, copy and reopen', async t => {
  const { livePath } = await fixture(t);
  const devices = [{ slot: 1, device: 'right', family: 'x56', product: '' },
    { slot: 2, device: 'left', family: 'x56', product: '' }];
  const file = await saveLayout({ livePath, blank: true, name: 'Travel', devices,
    edits: [{ context: 'flight', action: 'landing', slot: 2, device: 'left', input: 'button10' }] });
  const copy = await saveLayout({ livePath, profilePath: file.path, name: 'Copy' });
  assert.equal((await fs.readFile(copy.path, 'utf8')).match(/HOST v1/g).length, 2);
  assert.deepEqual((await loadProfile({ livePath, profilePath: copy.path })).devices, devices);
});

const solLeft = 'Sol-R [L] Flightstick {042A044F-0000-0000-0000-504944564944}';
const solRight = 'Sol-R [R] Flightstick {0422044F-0000-0000-0000-504944564944}';

test('Sol-R uses the handedness switch, never the R in Sol-R or joystick order', () => {
  const devices = [{ id: 'a', name: 'Controller', vid: '044F', pid: '042A' },
    { id: 'b', name: 'Controller', vid: '044F', pid: '0422' }];
  for (const [hand, products] of [
    ['left', [devices[0], solLeft, 'Sol-R [L] Flightstick', 'Thrustmaster Sol-R [L] Flightstick']],
    ['right', [devices[1], solRight, 'Sol-R [R] Flightstick', 'Thrustmaster Sol-R [R] Flightstick']]
  ]) {
    for (const product of products) {
      assert.equal(stickFamily(product), 'sol-r');
      assert.equal(stickHand(product), hand);
    }
  }
  for (const product of ['Sol-R', 'Sol-R Flightstick', 'Thrustmaster SOL-R 1 Flightstick']) {
    assert.equal(stickFamily(product), 'sol-r');
    assert.equal(stickHand(product), 'unknown');
  }
  for (const product of ['Sol-R [R] Viper', 'Sol-R 6 Throttle', 'Sol-R [L] [R] Flightstick',
    solLeft.replace('042A', '0422'), solRight.replace('0422', '0420'), { ...devices[0], vid: '046D' }]) {
    assert.equal(stickFamily(product), null);
    assert.equal(stickHand(product), 'unknown');
  }
  const event = { id: 'a', type: 'button', button: 44, pressed: true };
  assert.equal(physicalInput(event, devices, {}, 'sol-r').host, 'left');
  assert.equal(physicalInput(event, devices, {}, 'thrustmaster').host, 'unknown');
  assert.equal(physicalInput(event, [...devices, { ...devices[0], id: 'c' }], {}, 'sol-r').host, 'unknown');
});

test('Sol-R edits follow each hand after a reorder and leave other Thrustmaster hardware untouched', async t => {
  const { livePath, put } = await fixture(t);
  const pathToActive = 'user/client/0/Profiles/default/actionmaps.xml';
  const option = (slot, product) => '<options type="joystick" instance="' + slot + '" Product="' + product + '"/>';
  await put(pathToActive, '<ActionMaps>' + option(4, solLeft) + option(2, solRight) +
    '<actionmap name="flight"><action name="pitch"><rebind input="js2_y"/></action>' +
    '<action name="landing"><rebind input="js4_button10"/></action></actionmap></ActionMaps>');
  const profile = await loadProfile({ livePath });
  assert.deepEqual(profile.devices.slice(0, 2).map(d => [d.slot, d.device]), [[4, 'left'], [2, 'right']]);
  const control = { device: 'left', key: 'button39', family: 'sol-r', rows: [] };
  const target = resolveTarget({ profile, control });
  assert.equal(target.slot, 4);
  assert.equal(resolveTarget({ profile, control, slots: { left: 2 } }).ok, false);
  const { edits } = previewEdit({ profile, target, action: { context: 'flight', action: 'landing' } });
  const saved = await saveLayout({ livePath, name: 'Sol', devices: draftDevices(profile, edits), edits: saveEdits(edits) });
  const before = '<ActionMaps>' + option(3, 'Thrustmaster Sol-R [R] Flightstick') + option(5, 'Sol-R [L] Flightstick') +
    option(2, 'T.16000M') + '<actionmap name="flight"><action name="pitch"><rebind input="js3_y"/></action>' +
    '<action name="landing"><rebind input="js5_button9"/><addbind input="js2_button5"/>' +
    '<rebind input="kb1_l"/></action></actionmap></ActionMaps>';
  const active = await put(pathToActive, before);
  const options = { livePath, profilePath: saved.path, scope: { family: 'sol-r', pedals: false },
    expectedRevision: (await loadProfile({ livePath, profilePath: saved.path })).source.revision };
  const review = await verifyLayout(options);
  assert.ok(review.reviewId, review.selectionIssue || review.message);
  assert.deepEqual(review.differences.map(d => d.id), ['flight/landing']);
  assert.deepEqual(review.differences[0].saved.map(d => [d.slot, d.targetSlot, d.input]), [[4, 5, 'button39']]);
  await applyNextLaunch({ ...options, expectedActiveRevision: review.activeRevision,
    selection: { reviewId: review.reviewId, actionIds: ['flight/landing'] } }, async () => {});
  const applied = await fs.readFile(active, 'utf8');
  for (const input of ['js3_y', 'js2_button5', 'js5_button39', 'kb1_l']) assert.ok(applied.includes(input));
  assert.equal((await verifyLayout(options)).status, 'match');
  const duplicate = before.replace('<ActionMaps>', '<ActionMaps>' + option(6, solLeft));
  await put(pathToActive, duplicate);
  await assert.rejects(applyNextLaunch({ ...options, expectedActiveRevision: (await loadProfile({ livePath })).source.revision },
    async () => {}), /uniquely match the Sol-R left stick/);
  assert.equal(await fs.readFile(active, 'utf8'), duplicate);
});

test('Sol-R editor adds a Logitech pedal slot alongside Falcon and reopens its fixed toe axis', async t => {
  const { livePath, put } = await fixture(t);
  await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps>' +
    '<options type="joystick" instance="1" Product="' + solRight + '"/>' +
    '<options type="joystick" instance="2" Product="VPC R1-FALCON Pedals"/>' +
    '<actionmap name="flight"><action name="clear"><rebind input="js2_z"/></action></actionmap></ActionMaps>');
  const profile = await loadProfile({ livePath });
  const control = { device: 'pedals', key: 'x', family: 'sol-r', rows: [] };
  assert.equal(resolveTarget({ profile, control, slots: { pedals: 2 } }).ok, false);
  const target = resolveTarget({ profile, control, slots: { pedals: 4 } });
  assert.equal(target.ok, true, target.reason);
  const { edits } = previewEdit({ profile, target, action: { context: 'flight', action: 'pitch' } });
  const devices = draftDevices(profile, edits);
  const options = { livePath, name: 'SolToes', devices, edits: saveEdits(edits) };
  await assert.rejects(saveLayout({ ...options, devices: [{ ...devices[0], family: 'virpil' }] }), /same joystick family/);
  const saved = await saveLayout(options);
  const reopened = await loadProfile({ livePath, profilePath: saved.path });
  assert.equal(resolveTarget({ profile: reopened, control }).slot, 4);
  const pedals = reopened.bindings.filter(b => b.device === 'pedals');
  assert.deepEqual(pedals.map(b => [b.slot, b.input, b.physicalKey]).sort(), [[2, 'z', undefined], [4, 'x', undefined]]);
});

test('Sol-R manual hands survive named copies of generic and portable slots', async t => {
  const { livePath } = await fixture(t);
  const devices = [{ slot: 1, device: 'right', product: 'Sol-R Flightstick' },
    { slot: 2, device: 'left', family: 'sol-r', product: '' }];
  const file = await saveLayout({ livePath, blank: true, name: 'Sol', devices,
    edits: [{ context: 'flight', action: 'landing', slot: 2, device: 'left', input: 'button39' }] });
  const copy = await saveLayout({ livePath, profilePath: file.path, name: 'Sol copy' });
  assert.equal((await fs.readFile(copy.path, 'utf8')).match(/HOST v1/g).length, 2);
  assert.deepEqual((await loadProfile({ livePath, profilePath: copy.path })).devices, devices);
});

test('a saved T.16000M hand survives offline and a matching product, and ignores stale family tags', async t => {
  const { livePath, put } = await fixture(t);
  const device = { slot: 1, device: 'left', family: 'thrustmaster', product: '' };
  const saved = await saveLayout({ livePath, blank: true, name: 'Left stick', devices: [device],
    edits: [{ context: 'flight', action: 'landing', slot: 1, device: 'left', input: 'button7' }] });
  const copy = await saveLayout({ livePath, profilePath: saved.path, name: 'Left copy' });
  const loaded = await loadProfile({ livePath, profilePath: copy.path });
  assert.deepEqual(loaded.devices, [device]);
  assert.equal(loaded.bindings.find(b => b.input === 'button7').device, 'left');

  function option(slot, product, hint) {
    return '<options type="joystick" instance="' + slot + '" Product="' + product +
      '"><!-- HOTAS UPLINK HOST v1 ' + slot + ' ' + hint + ' --></options>';
  }
  await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps>' +
    option(1, 'T.16000M', 'left thrustmaster') +
    option(2, 'VPC WarBRD', 'left thrustmaster') +
    option(3, 'T.16000M', 'right virpil') +
    option(4, 'Generic joystick', 'right') + '</ActionMaps>');
  const active = await loadProfile({ livePath });
  assert.deepEqual(active.devices.map(d => d.device), ['left', 'unknown', 'unknown', 'right']);
  const corrected = await saveLayout({ livePath, name: 'Confirmed slot', devices: [
    { slot: 2, device: 'right', family: 'virpil', product: 'VPC WarBRD' }
  ] });
  const markers = (await fs.readFile(corrected.path, 'utf8')).match(/<!-- HOTAS UPLINK HOST v1 2 [^>]+-->/g);
  assert.deepEqual(markers, ['<!-- HOTAS UPLINK HOST v1 2 right virpil -->']);
  const reopened = await loadProfile({ livePath, profilePath: corrected.path });
  assert.equal(reopened.devices.find(d => d.slot === 2).device, 'right');
});

test('a full draft registry passes through unknown products and legacy slots while validating new declarations', async t => {
  const { livePath, put } = await fixture(t);
  const file = await put('user/client/0/Controls/Mappings/layout_extra_exported.xml', `<ActionMaps profileName="extra">
   <options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/>
   <options type="joystick" instance="9" Product="Legacy input panel"><axis invert="1"/></options>
   <actionmap name="flight">
    <action name="landing"><rebind input="js9_button15"/></action>
    <action name="multiple"><rebind input="js12_button18"/></action>
   </actionmap></ActionMaps>`);
  const { devices } = await loadProfile({ livePath, profilePath: file });
  assert.deepEqual(devices.filter(d => d.device === 'unknown').map(d => [d.slot, d.product]), [[9, 'Legacy input panel'], [12, '']]);
  const draft = { livePath, profilePath: file, devices, edits: [
    { context: 'flight', action: 'pitch', slot:1, device:'right', input:'z' }
  ] };
  const copy = await saveLayout({ ...draft, name:'Keep other hardware' });
  const loaded = await loadProfile({ livePath, profilePath: copy.path });
  assert.deepEqual(loaded.devices, devices);
  assert.deepEqual(loaded.bindings.filter(b => b.slot > 8).map(b => [b.slot, b.input]), [[9, 'button15'], [12, 'button18']]);
  const bad = name => ({ ...draft, name:'Reject change', devices:[...devices, name] });
  await assert.rejects(saveLayout(bad({ slot:12, device:'left', product:'' })), /slot/);
  await assert.rejects(saveLayout(bad({ slot:2, device:'unknown', product:'New panel' })), /slot/);
  await assert.rejects(saveLayout(bad({ slot:1, device:'right', product:'Unrelated joystick' })), /different joystick product/);
});

test('Falcon toe axis round-trips offline, applies only when enabled, and restores the complete prior profile', async t => {
  const { livePath, put } = await fixture(t);
  const option = (slot, product) => '<options type="joystick" instance="' + slot + '" Product="' + product + '"/>';
  const stick = 'RIGHT VPC Stick MT-50CM3';
  const falcon = 'VPC R1-FALCON Pedals';
  const draft = await saveLayout({ livePath, blank: true, name: 'With pedals',
    devices: [{ slot: 1, device: 'right', product: stick }, { slot: 3, device: 'pedals', product: falcon }],
    edits: [
      { context: 'flight', action: 'landing', slot: 1, device: 'right', input: 'button7' },
      { context: 'flight', action: 'pitch', slot: 3, device: 'pedals', input: 'x', physicalDevice: 'pedals', physicalKey: 'left-toe' },
    ] });
  const toe = p => p.bindings.find(b => b.physicalKey === 'left-toe');
  const source = await loadProfile({ livePath, profilePath: draft.path });
  assert.equal(toe(source).slot, 3);
  const original = '<ActionMaps>' + option(1, stick) + option(2, falcon + ' {01FA3344-0000-0000-0000-504944564944}') +
    option(4, 'Unrelated device') + '<modifiers><mod input="kb1_lalt"/></modifiers>' +
    '<actionmap name="flight"><action name="pitch"><rebind input="js2_y"/><addbind input="js4_z"/></action>' +
    '<action name="landing"><rebind input="js1_button3"/><addbind input="kb1_l"/></action></actionmap></ActionMaps>';
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', original);
  const closed = async () => {};
  const settings = { livePath, profilePath: draft.path, expectedRevision: source.source.revision };
  const off = { family: 'virpil', pedals: false }, on = { family: 'virpil', pedals: true };
  const sticks = await applyNextLaunch({ ...settings, scope: off, expectedActiveRevision: (await loadProfile({ livePath })).source.revision }, closed);
  assert.match(await fs.readFile(active, 'utf8'), /js2_y/);
  assert.equal((await verifyLayout({ ...settings, scope: off })).status, 'match');
  assert.equal((await verifyLayout({ ...settings, scope: on })).status, 'different');
  const both = await applyNextLaunch({ ...settings, scope: on, expectedActiveRevision: sticks.activeRevision }, closed);
  const text = await fs.readFile(active, 'utf8');
  for (const value of ['js1_button7', 'js2_x', 'js4_z', 'kb1_l']) assert.ok(text.includes(value), value);
  assert.ok(!text.includes('js2_y'));
  assert.equal((text.match(/HOTAS UPLINK PEDALS/g) || []).length, 1);
  assert.equal(toe(await loadProfile({ livePath })).slot, 2);
  assert.equal((await verifyLayout({ ...settings, scope: on })).status, 'match');
  await restoreActiveFile({ livePath, expectedActiveRevision: both.activeRevision, backupId: sticks.backup.id }, closed);
  assert.equal(await fs.readFile(active, 'utf8'), original);
});

test('Apache MFD bindings save, follow its game slot and survive applying a sticks-only setup', async t => {
  const { livePath, put } = await fixture(t);
  const devices = [{ slot: 1, device: 'right', product: 'T.16000M R' }, { slot: 3, device: 'apache', product: 'MFD' }];
  const copy = await saveLayout({ livePath, blank: true, name: 'Apache test', devices, edits: [
    { context: 'flight', action: 'landing', slot: 3, device: 'apache', input: 'button72' },
    { context: 'flight', action: 'pitch', slot: 1, device: 'right', input: 'y' },
  ] });
  const source = await loadProfile({ livePath, profilePath: copy.path });
  assert.ok(source.bindings.some(r => r.device === 'apache' && r.slot === 3 && r.input === 'button72'));
  const active = await put('user/client/0/Profiles/default/actionmaps.xml', '<ActionMaps>' +
    '<options type="joystick" instance="2" Product="T.16000M R"/>' +
    '<options type="joystick" instance="4" Product="MFD {12341234-0000-0000-0000-504944564944}"/>' +
    '<actionmap name="flight"><action name="landing"><rebind input="js4_button1"/></action></actionmap></ActionMaps>');
  const request = { livePath, profilePath: copy.path, expectedRevision: source.source.revision };
  const closed = async () => {};
  for (const enabled of [false, true]) {
    const scope = { family: 'thrustmaster', pedals: false, apache: enabled };
    const expectedActiveRevision = (await loadProfile({ livePath })).source.revision;
    await applyNextLaunch({ ...request, scope, expectedActiveRevision }, closed);
    const xml = await fs.readFile(active, 'utf8');
    assert.ok(xml.includes('js2_y'));
    assert.ok(xml.includes(enabled ? 'js4_button72' : 'js4_button1'));
    assert.equal((await verifyLayout({ ...request, scope })).status, 'match');
  }
});

test('an edited slot cannot claim another controller family when replacing a saved layout', async t => {
  const { livePath, put } = await fixture(t);
  const filename = 'layout_named_exported.xml';
  const original = '<ActionMaps><options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/></ActionMaps>';
  const profilePath = await put('user/client/0/Controls/Mappings/' + filename, original);
  const revision = await namedLayoutRevision(livePath, filename);
  const options = { livePath, profilePath, expectedRevision: revision, name: 'named', overwrite: { filename, expectedRevision: revision } };
  for (const product of ['', 'VKBsim Gladiator EVO R']) {
    await assert.rejects(saveLayout({ ...options, devices: [{ slot: 1, device: 'right', family: 'virpil', product }] }), /joystick family/);
  }
  assert.equal(await fs.readFile(profilePath, 'utf8'), original);

  const offline = await saveLayout({ livePath, blank: true, name: 'No sticks connected',
    devices: [{ slot: 1, device: 'right', family: 'virpil', product: '' }] });
  for (const route of [{ product: '', family: 'vkb' }, { product: 'VKBsim Gladiator EVO R' }]) {
    await assert.rejects(saveLayout({ livePath, profilePath: offline.path, name: 'Different stick',
      devices: [{ slot: 1, device: 'right', ...route }] }), /joystick family/);
  }
});

test('post-export check rereads the active file and distinguishes edits, gestures, and context', async t => {
  const { livePath, put } = await fixture(t);
  const activePath = 'user/client/0/Profiles/default/actionmaps.xml';
  const xml = button => `<ActionMaps><ActionProfiles profileName="default">
    <options type="joystick" instance="1" Product="VKBsim Gladiator EVO R"/>
    <actionmap name="flight"><action name="landing"><rebind input="js1_button${button}" multiTap="2"/></action></actionmap>
    </ActionProfiles></ActionMaps>`;
  const active = await put(activePath, xml(4));
  const saved = await saveLayout({ livePath, name:'Updated', edits:[
    { context:'flight', action:'landing', previous:{slot:1,input:'button4'}, slot:1, input:'button5' }
  ] });
  const verify = () => verifyLayout({ livePath, profilePath:saved.path, expectedRevision:saved.revision });
  const originalExport = await fs.readFile(saved.path, 'utf8');
  let result = await verify();
  assert.equal(result.status, 'different');
  assert.equal(result.differenceCount, 1);
  assert.equal(result.differences[0].context, 'flight');
  assert.equal(await fs.readFile(active, 'utf8'), xml(4));
  await put(activePath, xml(5));
  result = await verify();
  assert.equal(result.status, 'match');
  assert.equal(result.matchedCount, result.activeCount);
  assert.ok(result.activeModifiedAt && result.checkedAt);
  // Identical raw button codes are insufficient if the activation differs.
  await put(activePath, xml(5).replace('multiTap="2"', 'multiTap="1"'));
  assert.equal((await verify()).status, 'different');
  await put(activePath, xml(5).replace('name="flight"', 'name="turret"'));
  assert.equal((await verify()).status, 'different');
  await fs.writeFile(saved.path, originalExport + '\n');
  assert.equal((await verify()).status, 'inconclusive');
});

test('post-export verification reconciles known device reordering and declines ambiguous physical identity', async t => {
  const { livePath, put } = await fixture(t);
  const locations = ['user/client/0/Controls/Mappings/layout_dual_exported.xml', 'user/client/0/Profiles/default/actionmaps.xml'];
  const right = 'VKBsim Gladiator EVO R', left = 'VKBsim Gladiator EVO OT L SEM';
  const profile = (r, l, leftProduct = left, rightProduct = right) => `<ActionMaps profileName="example">
    <options type="joystick" instance="${r}" Product="${rightProduct}"/>
    <options type="joystick" instance="${l}" Product="${leftProduct}"/>
    <actionmap name="flight">
      <action name="pitch"><rebind input="js${r}_y"/></action>
      <action name="clear"><rebind input="js${l}_ "/></action>
      <action name="multiple"><rebind input="js${l}_button11"/><rebind input="js${r}_button11"/></action>
      <action name="landing"><rebind input="js${l}_button42"/></action>
    </actionmap><actionmap name="turret"><action name="landing"><rebind input="js${r}_button1"/></action></actionmap>
    <modifiers><modifier input="js${r}_button14"/></modifiers></ActionMaps>`;
  const named = await put(locations[0], profile(1,2));
  const verify = () => verifyLayout({ livePath, profilePath:named });
  await put(locations[1], profile(2,1));
  assert.equal((await verify()).status, 'match');
  await put(locations[1], profile(2,1).replace('js1_button42', 'js2_button42'));
  assert.equal((await verify()).status, 'different');
  await put(locations[1], profile(2,1).replace('js2_button14', 'js2_button15'));
  assert.equal((await verify()).status, 'inconclusive');
  await put(locations[1], profile(2,1,'VKBsim Gladiator EVO OT L','VKBsim Gladiator EVO R SEM'));
  assert.equal((await verify()).status, 'inconclusive');
  await put(locations[1], profile(2,1).replace('<actionmap name="flight">', '<options type="joystick" instance="1" Product="Other controller"/><actionmap name="flight">'));
  assert.equal((await verify()).status, 'inconclusive');
  for (const unavailable of ['', right, 'Generic joystick']) {
    await put(locations[0], profile(1,2,unavailable));
    await put(locations[1], profile(1,2,unavailable));
    assert.equal((await verify()).status, 'inconclusive');
  }
});

test('absence, unreadable XML, or unavailable defaults cannot confirm a blank export', async t => {
  const { livePath, put } = await fixture(t);
  const empty = await saveLayout({ livePath, blank:true, name:'Empty check' });
  const verify = () => verifyLayout({ livePath, profilePath:empty.path, expectedRevision:empty.revision });
  assert.equal((await verify()).status, 'inconclusive');
  const active = 'user/client/0/Profiles/default/actionmaps.xml';
  await put(active, '<ActionMaps><ActionProfiles>');
  assert.equal((await verify()).status, 'inconclusive');
  await put(active, await fs.readFile(empty.path, 'utf8'));
  assert.equal((await verify()).status, 'match');
  await fs.unlink(path.join(livePath, 'Data/Libs/Config/defaultProfile.xml'));
  assert.equal((await verify()).status, 'inconclusive');
});
