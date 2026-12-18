import { primaryLabel } from './bindings.mjs';

const devices = { sem: 'SEM', apache: 'Apache', pedals: 'Pedals' };

function bindingText(row, family) {
  const device = row.physicalDevice || row.device;
  const input = row.input.replace(/\bbutton(\d+)\b/gi, 'B$1').toUpperCase();
  const slot = 'JS' + row.slot + (row.targetSlot && row.targetSlot !== row.slot ? ' → JS' + row.targetSlot : '');
  const attributes = Object.entries(row.inputAttributes || {}).map(([key, value]) => key + '=' + value);
  return [primaryLabel(device, family) || devices[device], slot + ' / ' + input, row.gesture,
    row.multiTap > 1 && row.activationMode, ...attributes, row.origin === 'default' && 'Default'].filter(Boolean).join(' · ');
}

function cell(text, detail) {
  const span = document.createElement('span');
  span.textContent = text;
  if (detail) {
    const note = document.createElement('small');
    note.textContent = detail;
    span.append(note);
  }
  return span;
}

function assignments(labels) {
  const column = document.createElement('span');
  if (labels.length) column.append(...labels.map(label => cell(label)));
  else {
    column.className = 'changes-empty';
    column.textContent = 'Unassigned';
  }
  return column;
}

export function createChanges(onReview) {
  const dialog = document.createElement('dialog');
  dialog.id = 'changes-dialog';
  dialog.setAttribute('aria-labelledby', 'changes-title');
  dialog.innerHTML = [
    '<div class="dialog-head"><h2 id="changes-title">What changed?</h2><button type="button" class="text-button">Close</button></div>',
    '<div class="changes-summary"><strong></strong><p></p><p class="changes-hint"></p></div>',
    '<div class="changes-filters"><input type="search" aria-label="Filter changes" placeholder="Search actions, categories or buttons">',
    '<select aria-label="Change type"><option value="">All changes</option><option value="add">Adds a binding</option>',
    '<option value="change">Changes bindings</option><option value="remove">Clears bindings</option><option value="selected">Selected only</option></select></div>',
    '<div class="changes-grid changes-columns"><span></span><span>Game action</span><span>Current on disk</span><span>Selected layout</span></div>',
    '<div class="changes-list" tabindex="0"></div>',
    '<div class="changes-footer"><span role="status"></span><button type="button" class="text-button">Clear selection</button>',
    '<button type="button" class="next-launch-button" id="changes-apply">Review selected…</button></div>',
  ].join('');
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const search = find('input');
  const filter = find('select');
  const list = find('.changes-list');
  const count = find('[role=status]');
  const clear = find('.changes-footer .text-button');
  const review = find('#changes-apply');
  let result;
  let entries = [];

  function update() {
    const query = search.value.trim().toLowerCase();
    let shown = 0, selected = 0, hidden = 0;
    for (const { element, checkbox, type, keywords } of entries) {
      const matches = filter.value === 'selected' ? checkbox.checked : !filter.value || filter.value === type;
      element.hidden = !matches || !keywords.includes(query);
      if (!element.hidden) shown++;
      if (checkbox.checked) {
        selected++;
        if (element.hidden) hidden++;
      }
    }
    count.textContent = shown + ' of ' + entries.length + ' shown' +
      (selected ? ' · ' + selected + ' selected' + (hidden ? ' (' + hidden + ' hidden)' : '') : '');
    clear.hidden = !selected;
    review.disabled = !selected;
    list.classList.toggle('no-results', shown === 0);
  }
  function row(change, duplicate, family) {
    const { label, contextLabel, action, saved, current, id } = change;
    const element = document.createElement('label');
    element.className = 'changes-grid';
    element.dataset.changeId = id;
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.disabled = !result.reviewId;
    checkbox.setAttribute('aria-label', label + ' · ' + contextLabel + (duplicate ? ' · ' + action : ''));
    const detail = [contextLabel, duplicate && action, change.unlisted && 'Missing from game catalog'].filter(Boolean).join(' · ');
    const before = current.map(r => bindingText(r, family));
    const after = saved.map(r => bindingText(r, family));
    element.append(checkbox, cell(label, detail), assignments(before), assignments(after));
    const type = !saved.length ? 'remove' : !current.length ? 'add' : 'change';
    const inputs = [...current, ...saved].map(row => 'js' + row.slot + '_' + row.input);
    const keywords = [id, label, detail, ...inputs, ...before, ...after].join(' ').toLowerCase();
    return { element, checkbox, type, keywords, change };
  }
  find('.dialog-head button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    entries = [];
    result = null;
    list.replaceChildren();
  });
  list.addEventListener('change', update);
  for (const input of [search, filter]) input.addEventListener('input', () => {
    update();
    list.scrollTop = 0;
  });
  clear.addEventListener('click', () => {
    for (const { checkbox } of entries) checkbox.checked = false;
    if (filter.value === 'selected') filter.value = '';
    update();
  });
  review.addEventListener('click', () => {
    const selected = entries.filter(entry => entry.checkbox.checked).map(entry => entry.change);
    if (!result?.reviewId || !selected.length) return;
    dialog.close();
    onReview({ reviewId: result.reviewId, activeRevision: result.activeRevision,
      labels: selected.map(entry => entry.label), actionIds: selected.map(entry => entry.id),
      clears: selected.filter(entry => !entry.saved.length).length });
  });
  return {
    close() { dialog.close(); },
    show(saved, comparison) {
      result = comparison;
      search.value = filter.value = '';
      find('.changes-summary strong').textContent = 'Current on disk → ' + saved.name;
      find('.changes-summary p').textContent = result.message;
      find('.changes-hint').textContent = result.selectionIssue || (result.reviewId
        ? 'Select actions to use from the layout. Each selection replaces all its listed joystick inputs. Close Star Citizen before applying.' : '');
      const changes = result.differences || [];
      const counts = new Map();
      for (const { label } of changes) counts.set(label, (counts.get(label) || 0) + 1);
      entries = changes.map(change => row(change, counts.get(change.label) > 1, saved.scope?.family));
      list.replaceChildren(...entries.map(entry => entry.element));
      for (const section of [find('.changes-filters'), find('.changes-columns'), list, find('.changes-footer')]) {
        section.hidden = !entries.length;
      }
      review.hidden = find('option[value=selected]').hidden = !result.reviewId;
      update();
      dialog.showModal();
      list.scrollTop = 0;
      if (entries.length) search.focus();
    },
  };
}
