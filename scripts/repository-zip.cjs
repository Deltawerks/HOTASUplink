const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { readerCompiler } = require('../src/input');
const app = require('../package.json');

const run = promisify(execFile);
const root = path.resolve(__dirname, '..');
const bundle = path.join(root, 'windows');
const launcher = app.productName + '.exe';
const partName = index => 'app.' + String(index).padStart(3, '0');
const partSize = 48 * 1024 * 1024;

async function writeRepositoryApp(archive, folder) {
  const stage = await fs.mkdtemp(path.join(root, 'dist', '.repository-zip-'));
  try {
    const hash = createHash('sha256');
    const { size } = await fs.stat(archive);
    const count = Math.ceil(size / partSize);
    for (let i = 0; i < count; i++) {
      const stream = createReadStream(archive, { start: i * partSize, end: Math.min(size, (i + 1) * partSize) - 1 });
      const part = await fs.open(path.join(stage, partName(i + 1)), 'wx');
      try {
        for await (const bytes of stream) {
          hash.update(bytes);
          await part.writeFile(bytes);
        }
      } finally { await part.close(); }
    }
    const digest = hash.digest('hex');
    const manifestFile = path.join(stage, 'manifest.txt');
    await fs.writeFile(manifestFile, [app.version, digest, folder, count].join('\n'));
    const output = path.join(stage, launcher);
    const { file } = readerCompiler(output);
    await run(file, ['/nologo', '/optimize+', '/target:winexe', '/platform:x64',
      '/reference:System.IO.Compression.FileSystem.dll', '/reference:System.Windows.Forms.dll',
      '/win32icon:' + path.join(root, 'assets/brand/app.ico'), '/resource:' + manifestFile + ',bundle',
      '/out:' + output, path.join(root, 'scripts/archive-launcher.cs')], { windowsHide: true });
    await fs.mkdir(bundle, { recursive: true });
    for (let i = 1; i <= count; i++) await fs.rename(path.join(stage, partName(i)), path.join(bundle, partName(i)));
    const launcherSha256 = createHash('sha256').update(await fs.readFile(output)).digest('hex');
    await fs.rename(output, path.join(root, launcher));
    await fs.writeFile(path.join(bundle, 'build.json'), JSON.stringify({ version: app.version, parts: count,
      archiveSha256: digest, launcherSha256 }, null, 2) + '\n');
    for (const name of await fs.readdir(bundle)) {
      if (/^app\.\d{3}$/.test(name) && Number(name.slice(4)) > count) await fs.unlink(path.join(bundle, name));
    }
    await verifyRepositoryApp();
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

async function verifyRepositoryApp() {
  const build = JSON.parse(await fs.readFile(path.join(bundle, 'build.json'), 'utf8'));
  const exe = await fs.readFile(path.join(root, launcher));
  if (build.version !== app.version || exe.toString('ascii', 0, 2) !== 'MZ' ||
      createHash('sha256').update(exe).digest('hex') !== build.launcherSha256) {
    throw new Error('Refresh the repository Windows app with npm run build -- --public.');
  }
  const hash = createHash('sha256');
  for (let i = 1; i <= build.parts; i++) {
    for await (const chunk of createReadStream(path.join(bundle, partName(i)))) hash.update(chunk);
  }
  if (hash.digest('hex') !== build.archiveSha256) throw new Error('Repository Windows app is incomplete.');
  console.log('Verified repository Windows app ' + app.version);
}

module.exports = { writeRepositoryApp };
if (require.main === module) verifyRepositoryApp().catch(error => { console.error(error.message); process.exitCode = 1; });
