const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { resolveLivePath, installationFromFolder } = require('./game-install.cjs');

test('accepts a game root, its Controls folder, or its export folder', () => {
  const live = path.resolve('StarCitizen', 'LIVE');
  const controls = path.join(live, 'User', 'CLIENT', '0', 'controls');
  for (const folder of [live, controls, path.join(controls, 'Mappings')]) {
    assert.equal(installationFromFolder(folder), live);
  }
  const unrelated = path.join(live, 'Other', 'Controls', 'Mappings');
  assert.equal(installationFromFolder(unrelated), unrelated);
});

function launch(channel, folder) {
  return JSON.stringify({ t: 'timestamp', '[main][info] ': '[Launcher::launch] Launching Star Citizen ' + channel + ' from (' + folder + ')' }) + ',\r\n';
}

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'uplink-game-location-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, defaultLive: path.join(root, 'standard', 'LIVE'), rememberedFile: path.join(root, 'installation.json'), launcherLogs: root };
}

test('explicit game paths win over launcher discovery, including offline installations', async t => {
  const options = await setup(t);
  assert.equal(await resolveLivePath(options), options.defaultLive);
  const remembered = path.join(options.root, 'chosen', 'LIVE');
  await fs.writeFile(options.rememberedFile, JSON.stringify({ path: remembered }));
  assert.equal(await resolveLivePath(options), remembered);
  const override = path.join(options.root, 'environment', 'LIVE');
  assert.equal(await resolveLivePath({ ...options, override }), override);
});

test('discovers the most recent genuine LIVE launch and validates the recorded installation', { skip: process.platform !== 'win32' }, async t => {
  const options = await setup(t);
  const live = path.join(options.root, 'custom (games)', 'LIVE');
  await fs.mkdir(path.join(live, 'Bin64'), { recursive: true });
  await fs.writeFile(path.join(live, 'Data.p4k'), '');
  await fs.writeFile(path.join(live, 'Bin64', 'StarCitizen.exe'), '');
  const other = path.join(options.root, 'old', 'LIVE');
  const ptu = path.join(options.root, 'custom (games)', 'PTU');
  await fs.writeFile(path.join(options.root, 'log.old.log'), launch('LIVE', live));
  const file = path.join(options.root, 'log.log');
  await fs.writeFile(file, launch('PTU', ptu) + launch('LIVE', ptu) + 'unrelated line with ' + live);
  assert.equal(await resolveLivePath(options), live);
  await fs.writeFile(file, launch('LIVE', other) + launch('LIVE', live) + launch('PTU', ptu) + 'incomplete');
  assert.equal(await resolveLivePath(options), live);
  await fs.appendFile(file, '\n' + launch('LIVE', other));
  assert.equal(await resolveLivePath(options), options.defaultLive);
  await fs.writeFile(file, launch('LIVE', live));
  await fs.unlink(path.join(live, 'Bin64', 'StarCitizen.exe'));
  assert.equal(await resolveLivePath(options), options.defaultLive);
});
