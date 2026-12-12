'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadProfile, verifyLayout, applyNextLaunch } = require('./profile.cjs');

const closed = async () => {};
async function fixture(t, family = 'vkb', product = 'VKBsim Gladiator EVO R') {
  const livePath = await fs.mkdtemp(path.join(os.tmpdir(), 'uplink-review-'));
  t.after(() => fs.rm(livePath, { recursive: true, force: true }));
  const active = path.join(livePath, 'user/client/0/Profiles/default/actionmaps.xml');
  const profilePath = path.join(livePath, 'user/client/0/Controls/Mappings/layout_Review_exported.xml');
  const catalog = path.join(livePath, 'Data/Libs/Config/defaultProfile.xml');
  for (const filename of [active, profilePath, catalog]) await fs.mkdir(path.dirname(filename), { recursive: true });
  const names = Array.from({ length: 10 }, (_, i) => 'test' + i);
  await fs.writeFile(catalog, '<profile><actionmap name="flight">' + [...names, 'add', 'remove', 'same']
    .map(name => '<action name="' + name + '" joystick=""/>').join('') + '</actionmap></profile>');
  function xml(slot) {
    const saved = slot === 2;
    return '<ActionMaps profileName="default"><options type="joystick" instance="' + slot + '" Product="' + product + '"/>' +
      '<options type="joystick" instance="3" Product="Unrelated"/><actionmap name="flight">' +
      names.map((name, i) => '<action name="' + name + '"><rebind input="js' + slot + '_button' + (i + slot) + '"/>' +
        (i !== 0 ? '' : saved ? '<addbind input="js2_x" multiTap="2"/>' :
          '<addbind input="js3_button5"/><rebind input="kb1_l"/><rebind input="mo1_mouse1"/>') + '</action>').join('') +
      '<action name="same"><rebind input="js' + slot + '_y"/></action>' +
      '<action name="' + (saved ? 'add' : 'remove') + '"><rebind input="js' + slot + '_z"/></action>' +
      '</actionmap></ActionMaps>';
  }
  await fs.writeFile(active, xml(1));
  await fs.writeFile(profilePath, xml(2));
  const expectedRevision = (await loadProfile({ livePath, profilePath })).source.revision;
  const options = { livePath, profilePath, expectedRevision, scope: { family, pedals: false } };
  const reviewed = await verifyLayout(options);
  assert.equal(reviewed.status, 'different', reviewed.message);
  assert.ok(reviewed.reviewId, reviewed.selectionIssue);
  function select(...actionIds) {
    return { ...options, expectedActiveRevision: reviewed.activeRevision, selection: { reviewId: reviewed.reviewId, actionIds } };
  }
  return { active, catalog, options, select, reviewed };
}

for (const [family, product] of [['vkb', 'VKBsim Gladiator EVO R'], ['virpil', 'VPC Alpha R'], ['thrustmaster', 'T.16000M R']]) {
  test(family + ' compares all changes and only restores selected actions across a device reorder', async t => {
    const { active, options, select, reviewed } = await fixture(t, family, product);
    assert.equal(reviewed.differences.length, 12);
    const first = reviewed.differences.find(change => change.id === 'flight/test0');
    assert.deepEqual(first.current.map(row => row.input), ['button1']);
    assert.deepEqual(first.saved.map(row => [row.slot, row.targetSlot, row.input]), [[2, 1, 'button2'], [2, 1, 'x']]);
    assert.equal(first.saved[1].gesture, 'Double tap');
    assert.deepEqual(reviewed.differences.find(change => change.id === 'flight/remove').saved, []);
    assert.deepEqual(reviewed.differences.find(change => change.id === 'flight/add').current, []);
    const before = await fs.readFile(active);
    const applied = await applyNextLaunch(select('flight/test0', 'flight/add', 'flight/remove'), closed);
    assert.deepEqual(await fs.readFile(applied.backup.path), before);
    const text = await fs.readFile(active, 'utf8');
    for (const input of ['js3_button5', 'kb1_l', 'mo1_mouse1', 'js1_x', 'js1_z']) assert.ok(text.includes(input));
    const remaining = await verifyLayout(options);
    assert.equal(remaining.differenceCount, 9);
    assert.deepEqual(remaining.differences.map(change => change.id),
      reviewed.differences.map(change => change.id).filter(id => /^flight\/test[1-9]$/.test(id)));
  });
}

test('selective apply requires an unchanged comparison and explicit valid action IDs', async t => {
  const { active, select, catalog } = await fixture(t);
  const before = await fs.readFile(active);
  const selected = select('flight/test0');
  for (const invalid of [[], ['flight/same'], ['bad'], ['flight/add', 'flight/add']]) {
    await assert.rejects(applyNextLaunch(select(...invalid), closed), /reviewed changes/);
  }
  await assert.rejects(applyNextLaunch(selected, async () => { throw new Error('game running'); }), /game running/);
  await assert.rejects(applyNextLaunch({ ...selected, selection: null }, closed), /comparison changed/);
  await fs.appendFile(catalog, ' ');
  await assert.rejects(applyNextLaunch(selected, closed), /comparison changed/);
  assert.deepEqual(await fs.readFile(active), before);
  await fs.appendFile(active, ' ');
  await assert.rejects(applyNextLaunch(selected, closed), /changed/i);
});

test('a changed preset or modifier table cannot silently apply a selection', async t => {
  const { active, options, select } = await fixture(t);
  const before = await fs.readFile(active);
  const text = await fs.readFile(options.profilePath, 'utf8');
  await fs.writeFile(options.profilePath, text.replace('</ActionMaps>',
    '<modifiers><modifier input="js2_button7"/></modifiers></ActionMaps>'));
  await assert.rejects(applyNextLaunch(select('flight/test0'), closed), /layout changed/);
  const revised = await verifyLayout({ ...options, expectedRevision: undefined });
  assert.match(revised.selectionIssue, /modifier/);
  assert.equal(revised.reviewId, undefined);
  assert.deepEqual(await fs.readFile(active), before);
});

test('a built-in game preset can restore one action and leave the others untouched', async t => {
  const { options } = await fixture(t, 'thrustmaster', 'T.16000M R');
  const data = await fs.readFile(options.profilePath);
  await fs.writeFile(path.join(options.livePath, 'Data.p4k'), '');
  t.mock.method(require('./archive.cjs'), 'readGameAssets', async () =>
    new Map([['data/libs/config/mappings/layout_t16000m_right.xml', data]]));
  const preset = { ...options, profilePath: 'builtin:t16000m-right' };
  const preview = await loadProfile(preset);
  preset.expectedRevision = preview.source.revision;
  const reviewed = await verifyLayout(preset);
  assert.equal(reviewed.differenceCount, 12, reviewed.message);
  await applyNextLaunch({ ...preset, expectedActiveRevision: reviewed.activeRevision,
    selection: { reviewId: reviewed.reviewId, actionIds: ['flight/add'] } }, closed);
  const remaining = await verifyLayout(preset);
  assert.equal(remaining.differenceCount, 11, remaining.message);
  assert.equal(remaining.differences.some(row => row.id === 'flight/add'), false);
});

test('ambiguous action IDs block review and writes, including unbound and cleared rows', async t => {
  const { active, options, reviewed } = await fixture(t);
  const live = await fs.readFile(active, 'utf8');
  const saved = await fs.readFile(options.profilePath, 'utf8');
  const row = (context, action, input) => '<actionmap name="' + context + '"><action name="' + action + '">' +
    (input ? '<rebind input="' + input + '"/>' : '') + '</action></actionmap>';
  for (const [current, preset] of [
    [row('foo', 'a/bar', 'js1_button5'), row('foo/a', 'bar', 'js2_button6')],
    [row('foo', 'a/bar'), ''],
    ['', row('foo/a', 'bar', 'js2_ ')],
  ]) {
    const before = live.replace('</ActionMaps>', current + '</ActionMaps>');
    await fs.writeFile(active, before);
    await fs.writeFile(options.profilePath, saved.replace('</ActionMaps>', preset + '</ActionMaps>'));
    const expectedRevision = (await loadProfile(options)).source.revision;
    const expectedActiveRevision = (await loadProfile({ livePath: options.livePath })).source.revision;
    const apply = { ...options, expectedRevision, expectedActiveRevision };
    const comparison = await verifyLayout(apply);
    assert.equal(comparison.status, 'inconclusive');
    assert.match(comparison.message, /cannot be compared/);
    assert.equal(comparison.reviewId, undefined);
    assert.deepEqual(comparison.differences, []);
    const selection = { reviewId: reviewed.reviewId, actionIds: ['foo/a/bar'] };
    await assert.rejects(applyNextLaunch({ ...apply, selection }, closed), /cannot be compared/);
    await assert.rejects(applyNextLaunch(apply, closed), /cannot be compared/);
    assert.equal(await fs.readFile(active, 'utf8'), before);
  }
});
