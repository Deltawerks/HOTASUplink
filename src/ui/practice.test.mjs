import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { rigProfiles } from '../rig/profiles.mjs';
import { loadProfile } from '../game/profile.cjs';
import { buildSheet } from './bindings.mjs';
import { parseDrill, practiceCatalog, practiceRound, practiceChoices, practiceInput } from './practice.mjs';

const atc = 'spaceship_movement/v_atc_request';
const labels = { action: 'v_atc_request', context: 'spaceship_movement', label: 'Request landing', gesture: 'Tap' };
const button = { device: 'left', key: 'button5', id: 'left:button5', kind: 'button', group: 'd1', rows: [{ ...labels, input: 'button5' }] };
const axis = { device: 'right', key: 'x', id: 'right:x', kind: 'axis', group: 'motion',
  rows: [{ context: 'spaceship_movement', action: 'v_yaw', input: 'x' }] };

test('both practice drills use all eight actual starter assignments on each rig', async () => {
  for (const rig of rigProfiles) {
    const profile = await loadProfile({ livePath: path.resolve('test/fixtures/no-game-here'), profilePath: rig.starterLayout });
    const before = JSON.stringify(profile);
    const catalog = practiceCatalog(buildSheet(profile, rig.controlsByDevice, { placement: 'off' }, rig.family));
    const buttonNo = { vkb: 5, virpil: 13, thrustmaster: 4, x56: 8, 'sol-r': 39 }[rig.family];
    assert.ok(catalog.get(atc).answers.has('left:button' + buttonNo));
    for (const deck of ['landing', 'contact']) {
      const { cards, unavailable } = practiceRound(catalog, deck);
      assert.deepEqual(unavailable, []);
      assert.equal(cards.length, 4);
      for (const card of cards) {
        const choices = practiceChoices(card, cards, catalog);
        assert.equal(new Set(choices.map(item => item.id)).size, 4);
        assert.equal(choices.filter(item => card.answers.has(item.id)).length, 1);
      }
    }
    const mix = practiceRound(catalog, 'mix');
    assert.equal(new Set(mix.cards).size, 10);
    assert.equal(JSON.stringify(profile), before);
  }
});

test('practice accepts alternate controls and preserves context, including button-box assignments', () => {
  const box = { ...button, device: 'apache', id: 'apache:button2', key: 'button2', reportedInput: 'button13',
    rows: [{ ...labels, input: 'button13', gesture: 'Hold' }, { ...labels, context: 'other', input: 'button13' }] };
  const catalog = practiceCatalog([button, box, axis]);
  const card = catalog.get(atc);
  assert.equal(card.answers.size, 2);
  assert.equal(card.answers.get(box.id).gesture, 'Hold');
  assert.equal(catalog.get('other/v_atc_request').answers.size, 1);
  const choices = practiceChoices(card, [card], catalog);
  assert.equal(choices.length, 2);
  assert.equal(choices.filter(item => card.answers.has(item.id)).length, 1);
});

test('practice skips unmapped or inactive controls and never invents missing answers', () => {
  const catalog = practiceCatalog([{ ...button, device: 'unknown' }, { ...button, group: 'unmapped' },
    { ...button, group: 'inactive' }, { ...button, rows: [] }, axis]);
  assert.equal(catalog.size, 1);
  const landing = practiceRound(catalog, 'landing');
  assert.equal(landing.cards.length, 0);
  assert.equal(landing.unavailable.length, 4);
  const shared = practiceRound(catalog, 'custom', [atc, 'spaceship_movement/v_yaw']);
  assert.deepEqual(shared.unavailable, [atc]);
  assert.equal(shared.cards[0].title, 'v_yaw');
});

test('shared drill text accepts only a short ordered list of context/action IDs', () => {
  assert.deepEqual(parseDrill('  ' + atc + '\r\nother/landing\n' + atc), [atc, 'other/landing']);
  for (const invalid of ['', '<xml>', 'js2_button4', '../live/actionmaps.xml', 'x/y/z', 'a/'.repeat(9000),
    Array.from({ length: 25 }, (_, i) => 'x/act' + i).join('\n')]) assert.throws(() => parseDrill(invalid));
});

test('practice ignores releases, unrelated axis motion, ambiguous hands and jitter', () => {
  const origins = new Map();
  const catalog = practiceCatalog([button, axis]);
  const cue = catalog.get(atc);
  const host = { host: 'left' };
  const press = { type: 'button', pressed: true };
  assert.equal(practiceInput(press, host, button, cue, origins), true);
  assert.equal(practiceInput({ ...press, pressed: false }, host, button, cue, origins), false);
  assert.equal(practiceInput(press, { host: 'unknown' }, button, cue, origins), false);
  assert.equal(practiceInput({ type: 'hat', direction: 'up' }, host, button, cue, origins), true);
  assert.equal(practiceInput({ type: 'hat' }, host, button, cue, origins), false);
  const move = (card, value, delta) => practiceInput({ type: 'axis', id: 'dev', axis: 'X', value, delta },
    { host: 'right' }, axis, card, origins);
  assert.equal(move(cue, .5, .5), false);
  const yaw = catalog.get('spaceship_movement/v_yaw');
  assert.equal(move(yaw, .02, .02), false);
  assert.equal(move(yaw, .25, .23), false);
  assert.equal(move(yaw, .35, .1), true);
});
