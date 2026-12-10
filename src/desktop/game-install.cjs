const fs = require('node:fs/promises');
const path = require('node:path');

const launchText = '[Launcher::launch] Launching Star Citizen LIVE from (';
const searchLimit = 6 * 1024 * 1024;

// The RSI Launcher writes one JSON record per line, followed by a comma.
// Only decode matching launch records. Never log or return other log content.
function latestLiveLaunch(bytes) {
  for (let index = bytes.lastIndexOf(launchText); index >= 0;
       index = index ? bytes.lastIndexOf(launchText, index - 1) : -1) {
    const start = bytes.lastIndexOf(10, index) + 1;
    const newline = bytes.indexOf(10, index);
    const end = newline < 0 ? bytes.length : newline;
    if (end - start > 64 * 1024) continue;
    let record;
    try { record = JSON.parse(bytes.toString('utf8', start, end).trimEnd().replace(/,$/, '')); }
    catch { continue; }
    const message = record?.['[main][info] '];
    if (typeof message !== 'string' || !message.startsWith(launchText) || !message.endsWith(')')) continue;
    const folder = message.slice(launchText.length, -1);
    if (/^[A-Za-z]:[\\/]/.test(folder) && path.win32.basename(folder).toLowerCase() === 'live') return folder;
  }
  return null;
}

async function lastLaunch(file) {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, searchLimit);
    const data = Buffer.alloc(length);
    const { bytesRead } = await handle.read(data, 0, length, size - length);
    return latestLiveLaunch(data.subarray(0, bytesRead));
  } finally { await handle.close(); }
}

async function resolveLivePath({ override, rememberedFile, launcherLogs, defaultLive }) {
  if (override) return path.resolve(override);
  try {
    const { path: saved } = JSON.parse(await fs.readFile(rememberedFile, 'utf8'));
    if (typeof saved === 'string' && saved) return saved;
  } catch { /* No folder was explicitly chosen yet. */ }
  for (const name of ['log.log', 'log.old.log']) {
    let folder;
    try { folder = await lastLaunch(path.join(launcherLogs, name)); }
    catch { continue; }
    if (!folder) continue;
    // A recorded launch identifies the channel even if several installs exist.
    // Discard stale paths rather than following an older launch to another copy.
    try {
      const [archive, client] = await Promise.all([
        fs.stat(path.join(folder, 'Data.p4k')), fs.stat(path.join(folder, 'Bin64', 'StarCitizen.exe')),
      ]);
      if (archive.isFile() && client.isFile()) return path.normalize(folder);
    } catch { /* Moved or removed since the most recent LIVE launch. */ }
    break;
  }
  return defaultLive;
}

// Accept the same Controls directory pilots use to exchange exported layouts.
function installationFromFolder(selected) {
  let folder = path.resolve(selected);
  if (path.basename(folder).toLowerCase() === 'mappings') folder = path.dirname(folder);
  for (const part of ['controls', '0', 'client', 'user']) {
    if (path.basename(folder).toLowerCase() !== part) return selected;
    folder = path.dirname(folder);
  }
  return folder;
}

module.exports = { resolveLivePath, installationFromFolder };
