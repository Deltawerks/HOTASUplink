import { isPedalToeAxis } from './bindings.mjs';

// A device change can arrive while the initial snapshot or Welcome is pending.
// Only seed the parts that the live stream hasn't already supplied.
export async function startLiveInput(bridge, receive, welcome) {
  let receivedDevices = false;
  let receivedStatus = false;
  const unsubscribe = bridge.onInput(event => {
    if (event.type === 'devices') receivedDevices = true;
    if (event.type === 'status') receivedStatus = true;
    receive(event);
  });
  const [initial] = await Promise.all([bridge.state(), welcome()]);
  if (!receivedDevices) receive({ type: 'devices', devices: initial.devices });
  if (!receivedStatus) receive({ ...initial.status, type: 'status' });
  return { initial, unsubscribe };
}

// Accumulate slow movement from the initial position, independently for each
// device and axis. A large first event can provide its own starting point.
export function hasAxisTravel(positions, event, threshold) {
  if (!Number.isFinite(event.value)) return false;
  const key = event.id + '/' + event.axis;
  const from = positions.get(key) ?? event.value - (Number.isFinite(event.delta) ? event.delta : 0);
  const moved = Math.abs(event.value - from) >= threshold;
  positions.set(key, moved ? event.value : from);
  return moved;
}

export function matchesCapture(control, event, mapped, hardware, origins) {
  const device = hardware.find(d => d.id === event.id);
  if (!device || !['left', 'right', 'pedals'].includes(mapped?.host)) return false;
  if ((control.device === 'pedals') !== (mapped.host === 'pedals')) return false;
  if (control.device === 'sem' && !/\bSEM\b/i.test(device.name || '')) return false;
  if (control.kind !== 'axis') return event.type === 'button' && Boolean(event.pressed);
  if (event.type !== 'axis') return false;
  if (control.device === 'pedals' && control.needsCapture &&
      (!isPedalToeAxis(mapped.raw) || mapped.raw === control.otherToeInput)) return false;
  return hasAxisTravel(origins, event, 0.15);
}

// The SEM can share a USB device with a stick. A deliberate movement of the
// wrong lever can therefore still be a valid Windows axis.
export function semAxisConflict(control, route, sheet = [], bindings = []) {
  if (control?.device !== 'sem' || control.kind !== 'axis' || !route?.ok) return '';
  const shared = bindings.find(row => row.slot === route.slot && row.input === route.input &&
    !(row.physicalDevice === 'sem' && row.physicalKey === control.key));
  if (shared) return (shared.label || shared.action || 'another action').replace(/\\n/g, ' ');
  const stick = sheet.find(item => item.device === route.host && item.key === route.input);
  return stick?.label || '';
}
