import { isApacheBox, matchesPedals, stickFamily, stickHand } from '../rig/device-identity.mjs';
import { hasAxisTravel } from './live-input.mjs';
import { primaryLabel, solRHandHint } from './bindings.mjs';

const names = { left: 'Left', right: 'Right', pedals: 'Pedals', apache: 'Apache MFD', sem: 'SEM' };
const movement = [
  ['v_yaw', 'Yaw'], ['v_pitch', 'Pitch'], ['v_roll', 'Roll'],
  ['v_strafe_lateral', 'Strafe left / right'], ['v_strafe_longitudinal', 'Forward / back'],
  ['v_strafe_vertical', 'Strafe up / down'],
];
const keyName = key => key.replace(/^button/, 'B').toUpperCase();
const isStick = role => role === 'left' || role === 'right';
const hasSem = device => /\bSEM\b/i.test(device.name || device.product || '');
const isKnown = item => item && names[item.device] && !['inactive', 'unmapped'].includes(item.group);

// Windows instance IDs and saved joystick slots are independent. A visible
// SEM is an extension of its actual host, regardless of its desk placement.
function deviceReport({ hardware, controllerSetup, profile, sheet, compatibilityMode }) {
  const family = controllerSetup.family;
  const stick = d => stickFamily(d) === family;
  const unidentified = hardware.some(d => stick(d) && stickHand(d) === 'unknown');
  const devices = profile.devices || [];
  const roles = ['right', 'left', ...['pedals', 'apache', 'sem'].filter(role =>
    sheet.some(item => item.device === role && isKnown(item)))];
  return roles.map(role => {
    const matches = role === 'pedals' ? d => matchesPedals(d, family) : role === 'apache' ? isApacheBox :
      role === 'sem' ? d => stick(d) && hasSem(d) : d => stick(d) && stickHand(d) === role;
    const live = hardware.filter(matches);
    const slots = devices.filter(d => isStick(role) ? stick(d) && d.device === role : matches(d));
    const unit = live.length === 1 ? live[0] : null;
    let state = 'Connected';
    if (compatibilityMode) state = 'Input off';
    else if (live.length > 1) state = 'Multiple matches';
    else if (!unit) state = role === 'sem' ? 'Host unconfirmed' :
      isStick(role) && unidentified ? 'Identify hand' : 'Not detected';
    else if (unit.readable === false) state = 'Unreadable';
    else if (role === 'sem' && (stickHand(unit) === 'unknown' ||
      hardware.filter(d => stick(d) && stickHand(d) === stickHand(unit)).length !== 1)) state = 'Identify host';
    const online = state === 'Connected';
    const slot = slots.length === 1 ? slots[0].slot : null;
    const title = primaryLabel(role, family) || names[role];
    const details = online && role === 'sem' ? 'Via ' + names[stickHand(unit)].toLowerCase() + ' stick' : unit?.name;
    return { role, title, online, state, id: online ? unit.id : null, details,
      slotText: slot ? 'JS' + slot : slots.length ? 'Multiple slots' : role === 'sem' ? 'Shared slot' : 'No matched slot' };
  });
}

// One action may intentionally have several controls. Only flag a shared
// physical axis within the same flight context, never a ground/flight pair.
function axisReport({ sheet, profile }) {
  const controls = new Map();
  for (const item of sheet) for (const row of item.rows) controls.set(row, item);
  const used = new Map();
  const axes = movement.map(([action, title]) => {
    const rows = profile.bindings.filter(row => row.context === 'spaceship_movement' && row.action === action);
    const routes = new Set(), shared = new Set();
    for (const row of rows) {
      const item = controls.get(row);
      if (!isKnown(item) || item.kind !== 'axis') continue;
      const route = (primaryLabel(item.device, item.family, true) || names[item.device]) + ' ' + keyName(item.reportedInput || item.key);
      routes.add(route);
      // A modifier or alternate activation can make sharing intentional.
      if (row.inputAttributes || row.multiTap > 1) continue;
      const key = [row.slot, route, row.activationMode || ''].join('/');
      if (!used.has(key)) used.set(key, new Map());
      used.get(key).set(title, shared);
    }
    const unresolved = rows.filter(row => !isKnown(controls.get(row)));
    const alternate = unresolved.length ? 'Check ' + [...new Set(unresolved.map(row => 'JS' + row.slot))].join(', ') :
      rows.length ? 'Non-axis input' : 'No axis found';
    return { title, routes: [...routes], alternate, shared };
  });
  for (const owners of used.values()) {
    for (const [title, shared] of owners) for (const other of owners.keys()) if (title !== other) shared.add(other);
  }
  return axes.map(({ shared, ...row }) => ({ ...row, shared: [...shared] }));
}

const motions = { x: 'Move the SIDE stick left or right', y: 'Move the SIDE stick forward or back' };
function testSteps(devices, sheet) {
  const steps = [];
  for (const { online, role, id } of devices) {
    if (!online) continue;
    if (role === 'sem' || role === 'apache') {
      steps.push({ id, role, prompt: 'Press a button on the ' + names[role], button: true });
      continue;
    }
    for (const item of sheet) {
      if (item.device !== role || !isKnown(item) || item.kind !== 'axis' || item.needsCapture) continue;
      if (!item.prompt && role !== 'pedals' && item.group !== 'motion') continue;
      const prompt = item.prompt || (role === 'pedals' ? item.group === 'rudder' ? 'Slide the rudder pedals' : 'Press the ' + item.label.toLowerCase()
        : (motions[item.key] || 'Twist the SIDE stick').replace('SIDE', role));
      steps.push({ id, role, prompt, key: item.reportedInput || item.key });
    }
  }
  return steps;
}

export function preflightReport(context) {
  const { profile, sourceName, sourceError, editing, compatibilityMode, sheet, controllerSetup } = context;
  const devices = deviceReport(context);
  const unavailable = Boolean(sourceError || profile.source?.missing);
  const axes = unavailable ? [] : axisReport(context);
  const steps = testSteps(devices, sheet);
  const kind = profile.source?.kind;
  const source = unavailable ? 'Layout unavailable' : editing ? 'Editor preview' :
    kind === 'active' ? 'Active profile at last load' : kind === 'starter' ? 'Starter preview' : 'Layout preview';
  const notes = [];
  if (compatibilityMode) notes.push('Compatibility mode disables live input. Start HOTAS Uplink normally to test hardware.');
  else if (devices.some(d => d.state.startsWith('Identify') || (d.role !== 'pedals' && d.state === 'Multiple matches'))) {
    if (controllerSetup.family === 'thrustmaster') notes.push('Use Settings → Thrustmaster sticks to identify both hands.');
    else if (controllerSetup.family === 'sol-r') notes.push(solRHandHint);
    else notes.push('Check device names and input in Input monitor. Each hand needs a unique match.');
  }
  if (devices.some(d => d.role === 'pedals' && d.state === 'Multiple matches')) {
    notes.push('Connect one matching set of pedals to test the rudder and toe brakes.');
  }
  if (unavailable) notes.push(sourceError || 'Choose a layout or locate the LIVE folder.');
  else if (kind !== 'active' || editing) notes.push('Use Load game bindings → Active game profile to check your saved game controls.');
  if (axes.some(axis => !axis.routes.length)) {
    notes.push('This check looks for combined flight axes. Separate directions and other controller setups may still work in game.');
  }
  if (controllerSetup.family === 'thrustmaster' && profile.devices?.some(d => stickFamily(d) === 'thrustmaster' && d.device === 'unknown')) {
    notes.push('Match the saved T.16000M slots to your hands in Controls.');
  }
  if (sheet.some(item => item.device === 'pedals' && item.needsCapture)) {
    notes.push('Identify toe brake axes in Settings to include them in the test.');
  }
  const name = unavailable || (kind === 'active' && !editing) ? '' : sourceName || profile.source?.name;
  return { source, name, devices, axes, steps, notes };
}

// One movement per prompt. Keep the result visible until the pilot advances.
export function checkMovement(step, event, mapped, item, origins) {
  if (!mapped || !step) return null;
  if (event.type === 'button' ? !event.pressed :
      event.type !== 'axis' || !hasAxisTravel(origins, event, 0.2)) return null;
  const role = isKnown(item) ? item.device : mapped.device;
  const match = event.id === step.id && role === step.role &&
    (step.button ? event.type === 'button' : event.type === 'axis' && step.key === mapped.raw);
  const input = (primaryLabel(role, item?.family, true) || names[role] || 'Unidentified device') + ' ' + keyName(mapped.raw);
  const labels = [...new Set((item?.rows || []).map(row => (row.label || row.action).replace(/\\n/g, ' ')))];
  const detail = labels.length ? labels.join(' · ') : 'No assignment shown in this layout';
  return { match, input, detail };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createPreflight({ context }) {
  const dialog = element('dialog');
  dialog.id = 'preflight-dialog';
  dialog.setAttribute('aria-labelledby', 'preflight-title');
  dialog.innerHTML = `
    <div class="dialog-head">
      <h2 id="preflight-title">Preflight check</h2>
      <button type="button" class="text-button" id="preflight-close" autofocus>Close</button>
    </div>
    <div class="pf-body">
      <p id="preflight-source"></p>
      <div id="preflight-checks">
        <section><h3>Controllers</h3><ul id="preflight-devices"></ul></section>
        <section><h3>Flight axes</h3><ul id="preflight-axes"></ul></section>
      </div>
      <div id="preflight-notes"></div>
      <div id="preflight-guide" hidden>
        <div aria-live="polite">
          <p id="preflight-progress"></p>
          <h3 id="preflight-step"></h3>
          <p id="preflight-feedback"></p>
        </div>
        <ol id="preflight-results"></ol>
      </div>
    </div>
    <div class="pf-actions">
      <p id="preflight-status" role="status"></p>
      <button type="button" class="text-button" id="preflight-stop" hidden>Stop test</button>
      <button type="button" class="pf-action" id="preflight-next" hidden>Skip</button>
      <button type="button" class="pf-action" id="preflight-start">Start input test</button>
    </div>`;
  document.body.append(dialog);
  const get = name => dialog.querySelector('#preflight-' + name);
  const start = get('start'), next = get('next'), stop = get('stop');
  const origins = new Map();
  let report, step, result, index, count;

  function overview(message = '') {
    step = result = null;
    origins.clear();
    const data = context();
    report = preflightReport(data);
    const { devices, axes, name, source, notes, steps } = report;
    get('source').textContent = source + (name ? ' · ' + name : '');
    get('devices').replaceChildren(...devices.map(d => {
      const li = element('li');
      const title = element('strong', '', d.title);
      const state = element('span', d.online ? 'pf-pass' : 'pf-review', d.state);
      li.append(title, state, element('small', '', [d.slotText, d.details].filter(Boolean).join(' · ')));
      return li;
    }));
    get('axes').replaceChildren(...axes.map(a => {
      const li = element('li');
      li.append(element('strong', '', a.title), element('span', a.routes.length && !a.shared.length ? '' : 'pf-review',
        a.routes.join(' / ') || a.alternate));
      if (a.shared.length) li.append(element('small', 'pf-review', 'Shares an axis with ' + a.shared.join(', ')));
      return li;
    }));
    if (!axes.length) get('axes').append(element('li', 'pf-review', 'No layout to check'));
    if (!data.compatibilityMode && ['warning', 'error'].includes(data.streamStatus?.level)) notes.push(data.streamStatus.message);
    get('notes').replaceChildren(...notes.map(note => element('p', '', note)));
    get('guide').hidden = next.hidden = stop.hidden = true;
    get('checks').hidden = get('notes').hidden = start.hidden = false;
    start.disabled = !steps.length;
    get('status').textContent = message || (data.compatibilityMode ? 'Live input unavailable in compatibility mode.'
      : steps.length ? 'Test Windows input with the game closed. No settings will change.'
      : 'Connect an identified controller to test its inputs.');
  }

  function prompt() {
    step = report.steps[index];
    result = null;
    origins.clear();
    get('progress').textContent = 'Input ' + (index + 1) + ' of ' + report.steps.length;
    get('step').textContent = step.prompt;
    get('feedback').className = '';
    get('feedback').textContent = step.button ? 'Waiting for a button press…' :
      'Move through part of the range, then return to rest.';
    next.textContent = 'Skip';
    get('status').textContent = 'Checking Windows input against the displayed layout.';
    dialog.querySelector('.pf-body').scrollTop = 0;
  }

  function begin() {
    if (start.disabled || start.hidden) return;
    index = count = 0;
    get('results').replaceChildren();
    get('checks').hidden = get('notes').hidden = start.hidden = true;
    get('guide').hidden = next.hidden = stop.hidden = false;
    stop.textContent = 'Stop test';
    prompt();
    stop.focus();
  }

  function advance() {
    if (!step) return;
    const li = element('li');
    li.append(element('span', '', step.prompt), element('strong', result ? 'pf-pass' : 'pf-review',
      result ? result.input : 'Skipped'));
    get('results').append(li);
    if (result) count++;
    if (++index < report.steps.length) { prompt(); return; }
    step = result = null;
    origins.clear();
    get('progress').textContent = 'Input test complete';
    get('step').textContent = count + ' of ' + index + ' inputs confirmed';
    get('feedback').className = '';
    get('feedback').textContent = 'This confirms Windows input only. Check the assignments inside Star Citizen before flying.';
    get('status').textContent = '';
    next.hidden = true;
    stop.textContent = 'Back to checks';
    stop.focus();
  }

  function record(event, mapped, item) {
    if (!dialog.open || !step || result || document.hidden || !document.hasFocus()) return;
    const input = checkMovement(step, event, mapped, item, origins);
    if (!input) return;
    const feedback = get('feedback');
    feedback.className = input.match ? 'pf-pass' : 'pf-review';
    feedback.textContent = (input.match ? 'Detected ' : 'Try again. Received ') + input.input + ' · ' + input.detail;
    if (!input.match) return;
    result = input;
    next.textContent = index + 1 === report.steps.length ? 'See results' : 'Next';
  }

  function refresh() {
    if (!dialog.open) return;
    const interrupted = Boolean(step);
    overview(interrupted ? 'Controller status changed. Start the test again.' : '');
    if (interrupted) get('close').focus();
  }
  function interrupt() {
    if (!dialog.open || !step) return;
    overview('Input test stopped when Uplink lost focus. Start again when ready.');
    get('close').focus();
  }
  start.onclick = begin;
  next.onclick = advance;
  stop.onclick = () => { overview(); start.focus(); };
  get('close').onclick = () => dialog.close();
  window.addEventListener('blur', interrupt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
  dialog.addEventListener('close', () => {
    step = result = null;
    origins.clear();
  });
  return {
    open() {
      if (dialog.open) return;
      overview();
      dialog.showModal();
      dialog.querySelector('.pf-body').scrollTop = 0;
    },
    get active() { return dialog.open; },
    record, refresh, close() { dialog.close(); },
  };
}
