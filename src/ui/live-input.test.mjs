import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasAxisTravel, matchesCapture, semAxisConflict, startLiveInput } from './live-input.mjs';

function startup(devices = []) {
  const events = [];
  const initial = { devices, status: { message: 'Starting' } };
  let emit, finish;
  const welcome = new Promise(resolve => { finish = resolve; });
  const bridge = {
    onInput(callback) { emit = callback; return () => { emit = null; }; },
    async state() { return initial; },
  };
  const ready = startLiveInput(bridge, event => events.push(event), () => welcome);
  return { events, ready, finish, send: event => emit?.(event) };
}

test('live connections and status survive a delayed Welcome without replaying the older snapshot', async () => {
  const { events, ready, finish, send } = startup();
  await Promise.resolve();
  const live = [
    { type: 'devices', devices: [{ id: 'right' }] },
    { type: 'status', message: 'Connected' },
    { type: 'button', id: 'right', button: 3, pressed: true },
  ];
  live.forEach(send);
  finish();
  const { unsubscribe } = await ready;
  assert.deepEqual(events, live);
  send({ type: 'devices', devices: [] });
  unsubscribe();
  send(live[0]);
  assert.deepEqual(events.at(-1).devices, []);
});

test('startup keeps a disconnect even when only devices changed and seeds an unchanged status', async () => {
  const { events, ready, finish, send } = startup([{ id: 'left' }]);
  send({ type: 'devices', devices: [] });
  finish();
  await ready;
  assert.deepEqual(events, [{ type: 'devices', devices: [] }, { type: 'status', message: 'Starting' }]);
});

test('a stream status update does not lose previously connected devices', async () => {
  const devices = [{ id: 'left' }, { id: 'right' }];
  const { events, ready, finish, send } = startup(devices);
  send({ type: 'status', message: 'Connected' });
  finish();
  await ready;
  assert.deepEqual(events, [{ type: 'status', message: 'Connected' }, { type: 'devices', devices }]);
});

const hardware = [
  { id: 'left', name: 'VKB Gladiator EVO L' },
  { id: 'right', name: 'VKB Gladiator EVO R + SEM' },
  { id: 'pedals', name: 'VPC R1-FALCON Pedals' },
];
const lever = { device: 'sem', key: 'flaps-axis', kind: 'axis', needsCapture: true };

test('SEM lever ignores jitter, other hosts and unrelated axes while accepting a gradual move', () => {
  const origins = new Map();
  const move = (id, axis, value, delta) => matchesCapture(lever, { type: 'axis', id, axis, value, delta },
    { host: id, raw: axis }, hardware, origins);
  assert.equal(move('left', 'x', 0.9, 0.9), false);
  assert.equal(move('pedals', 'x', 0.8, 0.8), false);
  assert.equal(move('right', 'x', 0.03, 0.03), false);
  assert.equal(move('right', 'slider1', -0.95, 0.05), false);
  assert.equal(move('right', 'x', -0.02, -0.05), false);
  assert.equal(move('right', 'slider1', -0.88, 0.07), false);
  assert.equal(move('right', 'slider1', -0.82, 0.06), true);
  origins.clear();
  assert.equal(move('right', 'slider1', -0.21, 0.01), false);
  assert.equal(move('right', 'slider2', 0.3, -0.4), true);
});

test('SEM button capture still accepts the down event and toe capture still excludes the opposite pedal', () => {
  const button = { ...lever, kind: 'button' };
  const event = { type: 'button', id: 'right', button: 32, pressed: true };
  const sem = { host: 'right', raw: 'button32' };
  assert.equal(matchesCapture(button, event, sem, hardware, new Map()), true);
  assert.equal(matchesCapture(button, { ...event, pressed: false }, sem, hardware, new Map()), false);
  assert.equal(matchesCapture(lever, event, sem, hardware, new Map()), false);
  const toe = { device: 'pedals', kind: 'axis', needsCapture: true, otherToeInput: 'y' };
  const move = axis => matchesCapture(toe, { type: 'axis', id: 'pedals', axis, value: 0.8, delta: 0.5 },
    { host: 'pedals', raw: axis }, hardware, new Map());
  assert.equal(move('z'), false);
  assert.equal(move('y'), false);
  assert.equal(move('x'), true);
});

test('axis travel ignores invalid data and tracks devices independently', () => {
  const origins = new Map();
  const move = (id, value) => hasAxisTravel(origins, { id, axis: 'x', value }, 0.05);
  assert.equal(move('left', NaN), false);
  assert.equal(move('left', -0.9), false);
  assert.equal(move('right', 0.9), false);
  assert.equal(move('left', -0.8), true);
  assert.equal(move('left', -0.8), false);
});

test('SEM warning identifies stick axes and shared bindings without confusing the other slot or same lever', () => {
  const route = { ok: true, slot: 1, host: 'right', input: 'slider1' };
  const sheet = [{ device: 'right', key: 'x', label: 'Stick X' }];
  const row = { slot: 1, input: 'slider1', label: 'Speed limit' };
  assert.equal(semAxisConflict(lever, route, sheet, [row]), 'Speed limit');
  assert.equal(semAxisConflict(lever, route, sheet, [{ ...row, slot: 2 }]), '');
  assert.equal(semAxisConflict(lever, route, sheet, [{ ...row, physicalDevice: 'sem', physicalKey: lever.key }]), '');
  assert.equal(semAxisConflict(lever, { ...route, input: 'x' }, sheet), 'Stick X');
  assert.equal(semAxisConflict(lever, { ...route, input: 'x', host: 'left' }, sheet), '');
});
