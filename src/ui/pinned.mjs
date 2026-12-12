import { canLocate } from './rig-labels.mjs';

const defaults = ['v_atc_request', 'v_toggle_landing_system', 'v_space_brake', 'v_lights',
  'v_afterburner', 'v_invoke_ping', 'v_target_under_reticle', 'v_target_unlock',
  'v_shield_reset_level', 'v_ifcs_speed_limiter_toggle', 'v_weapon_countermeasure_decoy_launch',
  'v_weapon_countermeasure_noise_launch'];
const clean = value => String(value || '').replace(/\\n/g, ' ').trim();
const key = ({ context, action }) => JSON.stringify([context, action]);
const valid = item => item && ['context', 'action', 'label'].every(k => typeof item[k] === 'string' && item[k]);
const pin = ({ context, action, label }) => ({ context, action, label });

// Keep the action, never the previous button. A different profile can move
// it to another device or omit it altogether.
export function referenceActions(sheet, devices) {
  const index = new Map();
  for (const item of sheet) {
    if (!devices[item.device] || !canLocate(item)) continue;
    for (const row of item.rows) {
      if (!row.context || !row.action) continue;
      const id = key(row);
      if (!index.has(id)) index.set(id, {
        context: row.context, action: row.action, label: clean(row.label) || row.action,
        category: clean(row.contextLabel) || row.context, routes: []
      });
      const code = (row.input || item.reportedInput || item.key).replace(/^button(\d+)$/, 'B$1')
        .replace(/^hat1_/, 'POV ').toUpperCase();
      const device = devices[item.device];
      const name = device.focus || device.name || item.device;
      const gesture = row.gesture && row.gesture !== 'All' ? clean(row.gesture) : '';
      const title = [name + ' ' + code, gesture].filter(Boolean).join(' · ');
      const routes = index.get(id).routes;
      if (!routes.some(r => r.item.id === item.id && r.title === title)) {
        routes.push({ item, title, detail: clean(item.label) });
      }
    }
  }
  return index;
}

export function selectedActions(index, saved) {
  if (Array.isArray(saved)) {
    const unique = new Map();
    for (const p of saved.filter(valid)) unique.set(key(p), index.get(key(p)) ||
      { ...pin(p), category: p.context, routes: [] });
    return [...unique.values()];
  }
  const all = [...index.values()];
  const top = defaults.map(action => all.find(row => row.action === action)).filter(Boolean);
  return [...new Set([...top, ...all])].slice(0, 12);
}

function node(type, text, cls) {
  const n = document.createElement(type);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function button(label, click, id) {
  const b = node('button', label);
  b.type = 'button';
  if (id) b.id = id;
  b.onclick = click;
  return b;
}
function getPref(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function savePref(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function createPinnedReference({ root, context, locate }) {
  const toolbar = node('div', '', 'pins-bar');
  const summary = node('span');
  const smaller = button('A−', () => resize(-1), 'pins-smaller');
  const bigger = button('A+', () => resize(1), 'pins-bigger');
  smaller.setAttribute('aria-label', 'Smaller reference text');
  bigger.setAttribute('aria-label', 'Larger reference text');
  const choose = button('Choose actions…', openPicker, 'choose-pins');
  toolbar.append(summary, smaller, bigger, choose);
  const grid = node('div', '', 'pins-grid');
  root.append(toolbar, grid);
  const zooms = [1, 1.2, 1.45, 1.7, 2];
  let zoom = zooms.indexOf(getPref('reference-text'));
  if (zoom < 0) zoom = 2;
  function resize(delta) {
    zoom = Math.max(0, Math.min(zooms.length - 1, zoom + delta));
    root.style.setProperty('--pins-scale', zooms[zoom]);
    smaller.disabled = !zoom;
    bigger.disabled = zoom === zooms.length - 1;
    if (delta) savePref('reference-text', zooms[zoom]);
  }
  resize(0);

  let index, selected, storageKey;
  const session = new Map();
  function render() {
    const { controllerSetup, sheet, sourceName, editing, sourceError } = context();
    storageKey = 'reference-pins/' + controllerSetup.id;
    index = referenceActions(sheet, controllerSetup.devices);
    selected = selectedActions(index, session.get(storageKey) ?? getPref(storageKey));
    summary.textContent = [editing ? 'Editing' : '', sourceName, selected.length + ' pinned'].filter(Boolean).join(' · ');
    if (sourceError) summary.textContent = 'Last loaded layout · ' + summary.textContent;
    grid.replaceChildren();
    for (const action of selected) {
      const card = node('article', '', 'pin-action');
      card.append(node('small', action.category), node('h3', action.label));
      for (const route of action.routes) {
        const b = button('', () => locate(route.item));
        b.title = 'Show on controller';
        b.append(node('strong', route.title), node('span', route.detail));
        card.append(b);
      }
      if (!action.routes.length) card.append(node('p', 'No binding on the visible controls'));
      grid.append(card);
    }
    if (!selected.length) grid.append(node('p', index.size ? 'Choose the actions you want to see while flying.' :
      'Open a layout with bindings for these controllers to pin your actions.'));
  }

  function openPicker() {
    const dialog = node('dialog');
    dialog.id = 'pins-dialog';
    dialog.setAttribute('aria-labelledby', 'pins-title');
    const title = node('h2', 'Choose actions');
    title.id = 'pins-title';
    const head = node('div', '', 'dialog-head');
    head.append(title, button('Cancel', () => dialog.close()));
    const filters = node('div', '', 'pins-filters');
    const search = node('input');
    search.type = 'search';
    search.placeholder = 'Search actions or controls';
    search.setAttribute('aria-label', search.placeholder);
    const category = node('select');
    category.setAttribute('aria-label', 'Filter actions');
    category.add(new Option('All categories', ''));
    category.add(new Option('Pinned only', '*'));
    const options = new Map(index);
    for (const p of selected) if (!options.has(key(p))) options.set(key(p), p);
    for (const c of [...new Set([...options.values()].map(e => e.category))].sort()) category.add(new Option(c, c));
    filters.append(search, category);
    const list = node('div', '', 'pins-list');
    const foot = node('div', '', 'pins-bar');
    const pending = new Map(selected.map(p => [key(p), pin(p)]));
    const save = button('', () => {
      const rows = [...pending.values()];
      session.set(storageKey, rows);
      const stored = savePref(storageKey, rows);
      dialog.close();
      render();
      if (!stored) summary.textContent += ' · Session only';
    }, 'pins-save');
    function update() { save.textContent = 'Show pinned (' + pending.size + ')'; }
    function populate() {
      list.replaceChildren();
      const query = search.value.trim().toLowerCase();
      for (const [id, entry] of options) {
        if (category.value === '*' ? !pending.has(id) : category.value && category.value !== entry.category) continue;
        const route = entry.routes.map(r => r.title + ' · ' + r.detail).join(' / ');
        if (query && ![entry.label, entry.category, entry.action, route].join(' ').toLowerCase().includes(query)) continue;
        const row = node('label');
        const check = node('input');
        check.type = 'checkbox';
        check.checked = pending.has(id);
        check.onchange = () => {
          if (check.checked) pending.set(id, pin(entry));
          else pending.delete(id);
          update();
        };
        const desc = node('span', entry.label);
        desc.append(node('small', entry.category + ' · ' + (route || 'Unavailable')));
        row.append(check, desc);
        list.append(row);
      }
      if (!list.children.length) list.append(node('p', 'No matching actions.'));
      update();
    }
    function reset(entries) {
      search.value = category.value = '';
      pending.clear();
      for (const entry of entries) pending.set(key(entry), pin(entry));
      populate();
    }
    search.oninput = category.onchange = populate;
    foot.append(button('Suggested', () => reset(selectedActions(index))), button('Clear', () => reset([])), save);
    dialog.append(head, filters, list, foot);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    populate();
    dialog.showModal();
    search.focus();
  }
  return { render };
}
