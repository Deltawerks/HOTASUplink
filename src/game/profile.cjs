'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const gameArchive = require('./archive.cjs');
const { readXml, serializeXml, profileIn } = require('./xml.cjs');
const { starters, isPedalStarter, definitionsForStarter, validatedPedalAxes, createStarterProfile } = require('./starter-layouts.cjs');
const { falconStarterId } = require('../rig/falcon-starter.mjs');
const { writeLayout, namedLayoutRevision, readPhysicalHint, readHostHint } = require('./export.cjs');
const { isApacheBox, isPedals, isT16000m, stickFamily, stickHand } = require('../rig/device-identity.mjs');
const { isJoystickBinding } = require('./joystick-bindings.cjs');
const { confirmedDuoDevices } = require('../rig/t16000m-routing.mjs');
const { compareJoysticks } = require('./verify.cjs');
const { mergeJoystickBindings, routesFor, assertActionNames } = require('./apply-bindings.cjs');
const { applyActiveFile } = require('./active-files.cjs');

const defaultsName = 'data/libs/config/defaultprofile.xml';
const localeName = 'data/localization/english/global.ini';
const presets = {
  'builtin:gnx': { name: 'VKB Gladiator NXT Premium Dual', manufacturer: 'VKB', entry: 'data/libs/config/mappings/layout_vkb_gnx_prem_dual.xml' },
  'builtin:scg': { name: 'VKB Space Gunfighter SCG Premium Dual', manufacturer: 'VKB', entry: 'data/libs/config/mappings/layout_vkb_scg_prem_dual.xml' },
  'builtin:t16000m-right': { name: 'Thrustmaster T.16000M Right Handed', manufacturer: 'Thrustmaster', entry: 'data/libs/config/mappings/layout_t16000m_right.xml' },
  'builtin:t16000m-dual': { name: 'Thrustmaster T.16000M Dual', manufacturer: 'Thrustmaster', entry: 'data/libs/config/mappings/layout_t16000m_dual.xml' }
};
const isGamePreset = id => Object.hasOwn(presets, id);
const activeRelative = path.join('user', 'client', '0', 'Profiles', 'default', 'actionmaps.xml');
let catalogCache = null;

function nodes(node, tag) {
  return node?.children.filter(child => child.tag === tag) || [];
}

async function optionalStat(filename) {
  try { return await fs.stat(filename); }
  catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null; throw error; }
}

async function readLimited(filename, maxBytes) {
  const file = await fs.open(filename, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Unexpected data file size: ' + path.basename(filename));
    return await file.readFile();
  } finally { await file.close(); }
}

function locMap(bytes) {
  const labels = new Map();
  if (bytes) {
    for (const line of bytes.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const split = line.indexOf('=');
      if (split > 0) labels.set(line.slice(0, split).toLowerCase(), line.slice(split + 1).trim());
    }
  }
  return labels;
}

function labelFor(value, fallback, labels) {
  if (!value) return fallback;
  if (!value.startsWith('@')) return value;
  return labels.get(value.slice(1).toLowerCase()) || fallback;
}

function humanName(name) {
  return name.replace(/^v_/, '').replace(/_/g, ' ').replace(/^./, first => first.toUpperCase());
}

function idFor(context, action) { return context + '/' + action; }

function collectDefinitions(root, labels) {
  const definitions = new Map();
  for (const group of nodes(root, 'actionmap')) {
    const context = group.attrs.name;
    for (const { attrs, children } of nodes(group, 'action')) {
      const action = attrs.name;
      const joy = children.find(child => child.tag === 'joystick');
      let defaults = [];
      if (joy) {
        if (joy.attrs.input) defaults.push(joy.attrs);
        defaults.push(...nodes(joy, 'inputdata').map(node => node.attrs));
      } else if (attrs.joystick) {
        defaults.push({ input: attrs.joystick });
      }
      definitions.set(idFor(context, action), {
        action, context, label: labelFor(attrs.UILabel, humanName(action), labels),
        contextLabel: labelFor(group.attrs.UILabel, humanName(context), labels),
        category: group.attrs.UICategory || '', categoryLabel: labelFor(group.attrs.UICategory, '', labels),
        description: labelFor(attrs.UIDescription, '', labels),
        supportsJoystick: !!joy || Object.hasOwn(attrs, 'joystick'),
        activationMode: joy?.attrs.activationMode || attrs.activationMode || '',
        multiTap: joy?.attrs.multiTap || attrs.multiTap || '', defaults
      });
    }
  }
  return definitions;
}

async function assembleCatalog(archive, loose, looseProfile) {
  const diagnostics = [];
  let retryOnRequest = false;
  function reportReadError(message, error) {
    diagnostics.push(message + error.message);
    // A file can be temporarily inaccessible without changing its size or mtime.
    // Format errors, by contrast, persist until the file itself changes.
    if (error.syscall || /^E[A-Z]+$/.test(error.code)) retryOnRequest = true;
  }
  const names = [defaultsName, ...Object.values(presets).map(preset => preset.entry)];
  if (!loose) names.push(localeName);
  let assets = new Map();
  if (archive) {
    try { assets = await gameArchive.readGameAssets(archive, names); }
    catch (error) { reportReadError('Installed game archive could not be read: ', error); }
  } else diagnostics.push('Installed game archive could not be read: Data.p4k is unavailable.');
  let locale = assets.get(localeName);
  if (loose) {
    try { locale = await readLimited(loose, 32 * 1024 * 1024); }
    catch (error) { reportReadError('Could not read English labels: ', error); }
  }
  const labels = locMap(locale);
  if (!labels.size) diagnostics.push('English action labels unavailable. Showing names derived from action IDs.');
  let definitions = new Map();
  try {
    const bytes = looseProfile ? await readLimited(looseProfile, 16 * 1024 * 1024) : assets.get(defaultsName);
    if (!bytes) throw new Error('defaultProfile.xml is unavailable.');
    const root = readXml(bytes);
    if (root.tag !== 'profile') throw new Error('Unknown default profile format.');
    definitions = collectDefinitions(root, labels);
  } catch (error) { reportReadError('Inherited joystick defaults unavailable: ', error); }
  const builtins = new Map();
  for (const [key, preset] of Object.entries(presets)) {
    if (!assets.has(preset.entry)) continue;
    try {
      const bytes = assets.get(preset.entry);
      if (readXml(bytes).tag !== 'ActionMaps') throw new Error('Unknown preset format.');
      builtins.set(key, { bytes, revision: crypto.createHash('sha256').update(bytes).digest('hex') });
    }
    catch (error) { diagnostics.push('Could not read ' + preset.name + ': ' + error.message); }
  }
  return { definitions, builtins, diagnostics, retryOnRequest };
}

async function catalogFor(livePath) {
  const archive = path.join(livePath, 'Data.p4k');
  const loose = path.join(livePath, 'Data', 'Localization', 'english', 'global.ini');
  const looseProfile = path.join(livePath, 'Data', 'Libs', 'Config', 'defaultProfile.xml');
  const stats = await Promise.all([archive, loose, looseProfile].map(optionalStat));
  const token = JSON.stringify([livePath, ...stats.map(s => s && [s.size, s.mtimeMs])]);
  if (catalogCache?.token !== token) {
    catalogCache = { token, promise: assembleCatalog(stats[0] && archive, stats[1] && loose, stats[2] && looseProfile)
      .then(catalog => ({ ...catalog, token, gameDataFound: Boolean(stats[0]?.isFile() || stats[2]?.isFile()) })) };
  }
  const entry = catalogCache;
  let catalog;
  try {
    catalog = await entry.promise;
    return catalog;
  } finally {
    if (catalogCache === entry && (!catalog || catalog.retryOnRequest)) catalogCache = null;
  }
}

function deviceRole(product, sourceKey, slot) {
  if (isApacheBox(product)) return 'apache';
  if (isPedals(product)) return 'pedals';
  // Both T.16000M grips report the same product. These slot roles describe
  // only the game's stock layouts: JS1 is the firing stick and JS2 strafes.
  if ((sourceKey === 'builtin:t16000m-right' || sourceKey === 'builtin:t16000m-dual') && isT16000m(product)) {
    if (slot === 1) return 'right';
    if (slot === 2 && sourceKey === 'builtin:t16000m-dual') return 'left';
  }
  // The stock SCG pair's right-hand member is unqualified, but its product ID
  // is explicit. Apply that knowledge only to this stock preset.
  if (sourceKey === 'builtin:scg' && /\{0126231d-/i.test(product)) return 'right';
  return stickHand(product);
}

function readDevices(profile, sourceKey) {
  const devices = new Map();
  for (const opt of nodes(profile, 'options')) {
    if (opt.attrs.type !== 'joystick') continue;
    const slot = Number(opt.attrs.instance);
    if (Number.isInteger(slot) && slot > 0) {
      const product = opt.attrs.Product?.trim() || '';
      let hint = readHostHint(opt, slot);
      if (hint?.family && product && stickFamily(product) !== hint.family) hint = null;
      if (!product && !hint) continue;
      const role = deviceRole(product, sourceKey, slot);
      devices.set(slot, { slot, device: role !== 'unknown' ? role : hint?.device || 'unknown', product,
        ...(!product && hint?.family ? { family: hint.family } : {}) });
    }
  }
  return devices;
}

function makeBinding(def, devices, slot, input, attrs, origin) {
  const activationMode = attrs.activationMode || def.activationMode || '';
  const multiTap = Number(attrs.multiTap ?? def.multiTap) || 1;
  const gesture = multiTap > 1 ? (multiTap === 2 ? 'Double tap' : multiTap + ' taps') :
    activationMode.replace(/_/g, ' ').replace(/^./, char => char.toUpperCase());
  const binding = { device: devices.get(slot)?.device || 'unknown', slot, input, action: def.action,
    label: def.label, context: def.context, contextLabel: def.contextLabel, gesture, activationMode, multiTap, origin };
  const extra = Object.entries(attrs).filter(([key]) => !['input', 'activationMode', 'multiTap'].includes(key));
  if (extra.length) binding.inputAttributes = Object.fromEntries(extra);
  return binding;
}

function resolveBindings(profile, definitions, devices) {
  const rows = new Map();
  for (const [id, def] of definitions) {
    const binds = [];
    for (const attrs of def.defaults) {
      const value = (attrs.input || '').trim().toLowerCase();
      if (!value) continue;
      // A bare joystick default is Star Citizen's first joystick input.
      const match = /^js(\d+)_(.*)$/.exec(value);
      binds.push(makeBinding(def, devices, match ? Number(match[1]) : 1, match ? match[2] : value, attrs, 'default'));
    }
    if (binds.length) rows.set(id, binds);
  }
  for (const group of nodes(profile, 'actionmap')) {
    const context = group.attrs.name;
    for (const actionNode of nodes(group, 'action')) {
      const action = actionNode.attrs.name, id = idFor(context, action);
      const def = definitions.get(id) || { action, context, label: humanName(action), contextLabel: humanName(context) };
      const binds = [];
      let hasJoystickOverride = false;
      for (const bind of actionNode.children.filter(isJoystickBinding)) {
        const attrs = bind.attrs;
        const input = /^js(\d+)_(.*)$/i.exec(attrs.input || '');
        if (bind.tag === 'rebind') hasJoystickOverride = true;
        const control = input[2].trim().toLowerCase();
        if (control) {
          const binding = makeBinding(def, devices, Number(input[1]), control, attrs, 'profile');
          Object.assign(binding, readPhysicalHint(context, action, bind));
          binds.push(binding);
        }
      }
      // A blank jsN_ entry explicitly clears the joystick control. Other device
      // types leave the action's inherited joystick input intact.
      if (hasJoystickOverride) rows.set(id, binds);
      else if (binds.length) rows.set(id, [...(rows.get(id) || []), ...binds]);
    }
  }
  return [...rows.values()].flat();
}

async function buildVersion(livePath) {
  try { return JSON.parse(await readLimited(path.join(livePath, 'build_manifest.id'), 128 * 1024)).Data?.Version || null; }
  catch { return null; }
}

/** List personal layouts, installed game presets and the app's bundled starter layouts. */
async function listSources(livePath, personalOnly = false) {
  livePath = path.resolve(livePath);
  const sources = [];
  const active = path.join(livePath, activeRelative);
  const activeStat = await optionalStat(active);
  if (activeStat?.isFile()) sources.push({ kind: 'active', name: 'Active game profile', path: active, modifiedAt: activeStat.mtimeMs });
  const mappingDir = path.join(livePath, 'user', 'client', '0', 'Controls', 'Mappings');
  if ((await optionalStat(mappingDir))?.isDirectory()) {
    const files = await fs.readdir(mappingDir, { withFileTypes: true });
    const exports = [];
    for (const file of files) {
      if (!file.isFile() || !/\.xml$/i.test(file.name)) continue;
      const filename = path.join(mappingDir, file.name);
      const stat = await optionalStat(filename);
      if (stat?.isFile()) exports.push({ kind: 'export', name: file.name, path: filename, modifiedAt: stat.mtimeMs });
    }
    sources.push(...exports.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name)));
  }
  if (personalOnly) return sources;
  const catalog = await catalogFor(livePath);
  for (const key of catalog.builtins.keys()) {
    const { name, manufacturer } = presets[key];
    sources.push({ kind: 'builtin', name, manufacturer, path: key });
  }
  return sources.concat(Object.values(starters).filter(source => !isPedalStarter(source.path)));
}

/** Resolve saved joystick bindings. All installation access is read-only. Paths are relative
 * to the selected LIVE directory unless absolute. Built-ins use tokens returned by listSources. */
async function readSource(livePath, profilePath, catalog, pedalAxes) {
  livePath = path.resolve(livePath);
  if (Object.hasOwn(starters, profilePath ?? '')) {
    const starter = starters[profilePath];
    const source = { ...starter, livePath, build: await buildVersion(livePath), modifiedAt: null,
      canSave: catalog.definitions.size > 0 };
    if (profilePath === falconStarterId) source.pedalAxes = validatedPedalAxes(pedalAxes);
    const profile = createStarterProfile(source, catalog.definitions);
    source.revision = crypto.createHash('sha256').update(serializeXml(profile)).digest('hex');
    return { source, profile, root: profile };
  }
  const active = path.join(livePath, activeRelative);
  const isBuiltin = isGamePreset(profilePath);
  const file = isBuiltin ? profilePath : path.resolve(livePath, profilePath || active);
  const kind = isBuiltin ? 'builtin' : path.relative(active, file) === '' ? 'active' : 'export';
  const source = { kind, path: file, livePath, build: await buildVersion(livePath), name: '', modifiedAt: null, revision: null };
  let bytes;
  if (kind !== 'builtin') {
    const stat = await optionalStat(file);
    if (!stat && kind === 'active') return { source: { ...source, kind: 'blank', name: 'No active game profile' }, profile: null };
    if (!stat) throw new Error('The selected game profile no longer exists.');
    source.modifiedAt = stat.mtime.toISOString();
    bytes = await readLimited(file, 16 * 1024 * 1024);
    source.revision = crypto.createHash('sha256').update(bytes).digest('hex');
  } else {
    const packed = catalog.builtins.get(profilePath);
    if (!packed) throw new Error('This game preset is unavailable in the installed game data.');
    bytes = packed.bytes;
    source.revision = packed.revision;
  }
  const root = readXml(bytes);
  const profile = profileIn(root);
  source.name = isBuiltin ? presets[profilePath].name : profile.attrs.profileName || path.basename(file);
  return { source, profile, root, bytes };
}

async function loadProfile({ livePath, profilePath, pedalAxes, captureSnapshot }) {
  livePath = path.resolve(livePath);
  const catalog = await catalogFor(livePath);
  const { source, profile, bytes } = await readSource(livePath, profilePath, catalog, pedalAxes);
  if (!profile) {
    const missing = catalog.gameDataFound ? 'active-profile' : 'game-data';
    return { source: { ...source, missing }, devices: [], bindings: [],
      diagnostics: [catalog.gameDataFound ? 'No saved active profile was found in this installation.'
        : 'No installed game data or active profile was found in the selected folder.'] };
  }
  const { kind } = source;
  const diagnostics = kind === 'starter' ? ['Flight bindings designed by HOTAS Uplink for this controller pair.'] : [...catalog.diagnostics];
  if (kind === 'export') diagnostics.push('Named export. Inherited controls and labels use the currently installed game build.');
  const definitions = kind === 'starter' ? new Map([...definitionsForStarter(profilePath), ...catalog.definitions]) : catalog.definitions;
  const { devices, bindings } = readRig(profile, profilePath, definitions);
  const unknown = [...devices.values()].filter(d => d.device === 'unknown');
  if (unknown.length) diagnostics.push('Unidentified saved joystick slots: ' + unknown.map(d => d.slot).join(', ') + '.');
  // Keep the exact file used to build the preview. Saving mutates XML nodes, so
  // each copy or retry must start from the original bytes, even during a game save.
  if (bytes) captureSnapshot?.({ source, bytes, catalog });
  return { source, devices: [...devices.values()], bindings, diagnostics };
}

function readRig(profile, sourceKey, definitions, duoHands) {
  let devices = readDevices(profile, sourceKey);
  if (duoHands) devices = new Map(confirmedDuoDevices([...devices.values()], duoHands).map(d => [d.slot, d]));
  const bindings = resolveBindings(profile, definitions, devices);
  for (const { slot } of bindings) {
    if (!devices.has(slot)) devices.set(slot, { slot, device: 'unknown', product: '' });
  }
  return { devices, bindings };
}

/** All actions in this installed build, including actions with no saved assignment. */
async function listActions({ livePath, profilePath }) {
  const catalog = await catalogFor(path.resolve(livePath));
  const definitions = !catalog.definitions.size && Object.hasOwn(starters, profilePath ?? '')
    ? definitionsForStarter(profilePath) : catalog.definitions;
  if (!definitions.size) throw new Error('The installed action catalog is unavailable.');
  return [...definitions.values()].map(({ defaults, ...fields }) => ({
    ...fields, multiTap: Number(fields.multiTap) || 1
  })).sort((a, b) => a.label.localeCompare(b.label) || a.contextLabel.localeCompare(b.contextLabel));
}

/** Save an importable named export, optionally replacing a reviewed named layout. */
async function saveLayout(options) {
  const livePath = path.resolve(options.livePath);
  const snapshot = options.snapshot;
  let profile = null, source = { kind: 'blank' };
  let catalog;
  // The running game may rewrite its active file even while we are replacing
  // a different, reviewed export. The destination still has its own revision check.
  if (snapshot && !options.blank && (!options.overwrite || snapshot.source.kind === 'active')) {
    const file = isGamePreset(options.profilePath) ? options.profilePath : path.resolve(livePath, options.profilePath || activeRelative);
    if (snapshot.source.livePath !== livePath || snapshot.source.path !== file ||
        snapshot.source.revision !== options.expectedRevision) {
      throw new Error('The open layout does not match this draft.');
    }
    source = snapshot.source;
    catalog = snapshot.catalog;
    profile = profileIn(readXml(snapshot.bytes));
  } else {
    catalog = await catalogFor(livePath);
    if (!options.blank) ({ profile, source } = await readSource(livePath, options.profilePath, catalog, options.pedalAxes));
  }
  if (source.kind === 'starter' && !source.canSave && !options.exportPath) {
    throw new Error('Choose the Star Citizen LIVE folder with its installed action catalog before saving a starter layout.');
  }
  if (source.kind === 'starter' && options.exportPath && !source.canSave) {
    catalog = { definitions: definitionsForStarter(options.profilePath) };
  }
  if (!options.blank && options.expectedRevision !== undefined && options.expectedRevision !== source.revision) {
    throw new Error('The source profile changed on disk. Your edits are still here. Enter a new name to save a separate copy.');
  }
  const registry = profile ? readRig(profile, source.path, catalog.definitions).devices : new Map();
  return writeLayout({ ...options, livePath, profile, catalog, deviceRole, registry });
}

// Compare the same device scope and default bindings that Apply will use.
// Keep the review tied to both files, the installed catalog and hand routing.
function compareLayouts(saved, active, expectedRig, activeRig, scope, catalog) {
  assertActionNames(catalog.definitions, active.profile, saved.profile);
  const match = scope ? routesFor(expectedRig.devices, activeRig.devices, scope, saved.profile) : null;
  const selected = match ? { saved: new Set(match.routes.keys()), active: match.targetSlots, routes: match.routes } : null;
  const limit = (rig, slots) => slots ? { ...rig, bindings: rig.bindings.filter(row => slots.has(row.slot)) } : rig;
  const expected = limit(expectedRig, selected?.saved);
  const current = limit(activeRig, selected?.active);
  const result = compareJoysticks(expected, current, saved.profile, active.profile, selected);
  if (result.status === 'match' && expected.bindings.some(b => !catalog.definitions.has(idFor(b.context, b.action)))) {
    result.status = 'inconclusive';
    result.message = 'A bound action is absent from the installed action catalog.';
  }
  for (const row of result.differences) {
    row.id = idFor(row.context, row.action);
    row.unlisted = !catalog.definitions.has(row.id);
  }
  if (selected && result.status === 'different' && !result.selectionIssue) {
    result.reviewId = crypto.createHash('sha256').update(JSON.stringify([
      catalog.token, saved.source.revision, active.source.revision, [...selected.routes]
    ])).digest('hex');
  }
  return result;
}

/** Install this preview's joystick assignments into the existing active profile. */
async function applyNextLaunch({ livePath, profilePath, expectedRevision, expectedActiveRevision, scope, selection }, checkGameClosed) {
  livePath = path.resolve(livePath);
  const mappingDir = path.join(livePath, 'user/client/0/Controls/Mappings');
  if (!isGamePreset(profilePath) &&
      !(typeof profilePath === 'string' && /\.xml$/i.test(profilePath) &&
        path.relative(mappingDir, path.dirname(path.resolve(livePath, profilePath))) === '')) {
    throw new Error('Choose a saved layout or a game preset to apply.');
  }
  const catalog = await catalogFor(livePath);
  if (!catalog.definitions.size) throw new Error('The installed joystick defaults are unavailable. Check the game installation.');
  const preset = await readSource(livePath, profilePath, catalog);
  const ensureCurrent = revision => {
    if (revision !== expectedRevision) throw new Error('The selected layout changed. Reload its preview before applying.');
  };
  ensureCurrent(preset.source.revision);
  const definitions = catalog.definitions;
  const duo = scope?.family === 'thrustmaster' ? scope : null;
  const presetRig = readRig(preset.profile, profilePath, definitions, duo?.sourceHands);
  const { devices: presetDevices, bindings } = presetRig;
  let unlistedActions;
  const result = await applyActiveFile({
    livePath, expectedActiveRevision,
    transform(bytes) {
      const activeRoot = readXml(bytes);
      const activeProfile = profileIn(activeRoot);
      const activeRig = readRig(activeProfile, undefined, definitions, duo?.activeHands);
      const activeDevices = activeRig.devices;
      let actionIds;
      if (selection !== undefined) {
        const active = { profile: activeProfile, source: { revision: expectedActiveRevision } };
        const comparison = compareLayouts(preset, active, presetRig, activeRig, scope, catalog);
        if (!comparison.reviewId || comparison.reviewId !== selection?.reviewId) {
          throw new Error('The comparison changed. Open What changed? and review the actions again.');
        }
        const available = new Set(comparison.differences.map(row => row.id));
        const ids = selection.actionIds;
        actionIds = new Set(Array.isArray(ids) ? ids : []);
        if (!Array.isArray(ids) || !ids.length || ids.length > available.size ||
            [...actionIds].some(id => !available.has(id)) || actionIds.size !== ids.length) {
          throw new Error('Select one or more actions from the reviewed changes.');
        }
      }
      const selected = routesFor(presetDevices, activeDevices, scope, preset.profile).routes;
      unlistedActions = new Set(bindings.filter(row => selected.has(row.slot)).map(row => idFor(row.context, row.action))
        .filter(id => !definitions.has(id) && (!actionIds || actionIds.has(id))));
      return mergeJoystickBindings({ activeRoot, presetProfile: preset.root, definitions, activeDevices, presetDevices, scope, actionIds });
    },
    async validateSource() {
      const latest = await catalogFor(livePath);
      if (latest.token !== catalog.token || !latest.definitions.size) {
        throw new Error('The installed game data changed. Reload the layout before applying.');
      }
      if (preset.source.kind === 'export') {
        const bytes = await readLimited(preset.source.path, 16 * 1024 * 1024);
        ensureCurrent(crypto.createHash('sha256').update(bytes).digest('hex'));
      } else ensureCurrent(latest.builtins.get(profilePath)?.revision);
    }
  }, checkGameClosed);
  return { ...result, unlistedActionCount: unlistedActions.size };
}

/** Compare a saved layout or preset with the active profile in this installation.
 * A match describes joystick assignments persisted on disk, independent of running-game state. */
async function verifyLayout({ livePath, profilePath, expectedRevision, scope }) {
  livePath = path.resolve(livePath);
  const result = { status: 'inconclusive', message: '', checkedAt: new Date().toISOString(), activeModifiedAt: null,
    exportedCount: null, activeCount: null, matchedCount: null, differenceCount: null, differences: [] };
  const unconfirmed = message => ({ ...result, message });
  try {
    const catalog = await catalogFor(livePath);
    if (!catalog.definitions.size) return unconfirmed('The installed game defaults are unavailable for comparison.');
    const saved = await readSource(livePath, profilePath, catalog);
    if (!['export', 'builtin'].includes(saved.source.kind)) return unconfirmed('Select a saved layout or game preset to check.');
    if (expectedRevision != null && expectedRevision !== saved.source.revision) {
      return unconfirmed('The selected layout has changed. Reload it before comparing.');
    }
    const active = await readSource(livePath, undefined, catalog);
    if (!active.profile) return unconfirmed('No active game profile is available on disk in this installation.');
    result.activeModifiedAt = active.source.modifiedAt;
    if (!active.profile.attrs.version && !active.profile.attrs.profileName && !nodes(active.profile, 'actionmap').length) {
      return unconfirmed('The active file does not contain a recognizable game profile.');
    }
    const duo = scope?.family === 'thrustmaster' ? scope : null;
    const expectedRig = readRig(saved.profile, profilePath, catalog.definitions, duo?.sourceHands);
    const activeRig = readRig(active.profile, undefined, catalog.definitions, duo?.activeHands);
    const comparison = compareLayouts(saved, active, expectedRig, activeRig, scope, catalog);
    // A game save or export replacement during the check invalidates this observation.
    for (const { source } of [active, saved]) {
      if (source.kind === 'builtin') continue;
      const bytes = await readLimited(source.path, 16 * 1024 * 1024);
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== source.revision) {
        return unconfirmed('A profile changed while it was being read. Check again.');
      }
    }
    if ((await catalogFor(livePath)).token !== catalog.token) return unconfirmed('The installed game data changed. Check again.');
    return { ...result, ...comparison, activeRevision: active.source.revision, checkedAt: new Date().toISOString() };
  } catch (error) {
    return unconfirmed('Could not compare the saved and active profiles. ' + error.message);
  }
}

module.exports = { isGamePreset, loadProfile, listSources, listActions, saveLayout, namedLayoutRevision, verifyLayout, applyNextLaunch };
