// The portable package runs the same online launcher as the Git checkout.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { buildMeta, currentRevision } from './desktop-online.mjs';
import { ROOT } from './prepare.mjs';

const out = path.join(ROOT, 'dist-portable');
const pkg = path.join(out, 'ClassroomEmpires');
const app = path.join(pkg, 'app');
const cloudflared = ['C:/Program Files (x86)/cloudflared/cloudflared.exe', 'C:/Program Files/cloudflared/cloudflared.exe'].find((file) => fs.existsSync(file));
const writeText = (file, text) => fs.writeFileSync(file, text.replace(/\r?\n/g, '\r\n'));
if (process.platform !== 'win32') throw new Error('Build the Windows package on Windows.');
const revision = currentRevision();

const vite = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd: ROOT, stdio: 'inherit' });
if (vite.status !== 0) process.exit(vite.status ?? 1);
fs.mkdirSync(out, { recursive: true });
if (fs.existsSync(pkg)) {
  const resolvedPackage = fs.realpathSync(pkg);
  if (path.dirname(resolvedPackage) !== fs.realpathSync(out) || path.basename(resolvedPackage) !== 'ClassroomEmpires') {
    throw new Error('The portable package output points outside its generated directory.');
  }
  fs.rmSync(pkg, { recursive: true, force: true });
}
fs.mkdirSync(app, { recursive: true });

await build({
  entryPoints: [path.join(ROOT, 'scripts/desktop-online.mjs')],
  outfile: path.join(app, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['vite', 'bufferutil', 'utf-8-validate'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'none',
});

fs.copyFileSync(process.execPath, path.join(app, 'node.exe'));
const builtClient = path.join(ROOT, 'client/dist');
const experimental = path.join(builtClient, 'art', 'experimental');
const web = path.join(app, 'web');
fs.cpSync(builtClient, web, { recursive: true, filter: (src) => src !== experimental });
const index = path.join(web, 'index.html');
const page = fs.readFileSync(index, 'utf8');
if (!page.includes('</head>')) throw new Error('The portable client has no document head.');
fs.writeFileSync(index, page.replace('</head>', buildMeta(revision) + '</head>'));
fs.copyFileSync(path.join(ROOT, 'tools/icon/classroom-empires.ico'), path.join(app, 'classroom-empires.ico'));
if (cloudflared) fs.copyFileSync(cloudflared, path.join(app, 'cloudflared.exe'));

fs.mkdirSync(path.join(app, 'licenses'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(app, 'licenses', 'Classroom-Empires-LICENSE.txt'));
writeText(path.join(app, 'licenses', 'THIRD-PARTY.txt'), [
  'Included third-party software',
  '- Node.js (MIT): https://github.com/nodejs/node/blob/main/LICENSE',
  '- cloudflared, when bundled (Apache 2.0): https://github.com/cloudflare/cloudflared',
  '- ws (MIT): https://github.com/websockets/ws',
  '',
  'Art credits and licences are available in web/art/credits.json and in the game.',
].join('\n'));

fs.writeFileSync(path.join(app, 'start.mjs'), [
  "import fs from 'node:fs';",
  "import { fileURLToPath } from 'node:url';",
  "import { runOnline } from './server.mjs';",
  "const connector = fileURLToPath(new URL('./cloudflared.exe', import.meta.url));",
  "if (fs.existsSync(connector)) process.env.CLOUDFLARED = connector;",
  "try {",
  "  await runOnline({ directory: fileURLToPath(new URL('./web', import.meta.url)), revision: " + JSON.stringify(revision) + " });",
  "} catch (error) {",
  "  console.error('Could not start Classroom Empires. ' + error.message);",
  "  process.exitCode = 1;",
  "}",
].join('\n'));

writeText(path.join(pkg, 'Classroom Empires.bat'), [
  '@echo off',
  'chcp 65001 >nul',
  'title Classroom Empires',
  'cd /d "%~dp0"',
  '"%~dp0app\\node.exe" "%~dp0app\\start.mjs" %*',
  'if errorlevel 1 pause',
].join('\n'));
const installer = fs.readFileSync(path.join(ROOT, 'Crear icono en el escritorio.bat'), 'utf8');
writeText(path.join(pkg, 'Crear icono en el escritorio.bat'), installer.replace('tools\\icon\\classroom-empires.ico', 'app\\classroom-empires.ico'));
writeText(path.join(pkg, 'LEEME.txt'), [
  'CLASSROOM EMPIRES - Windows portable package',
  '',
  'Extract the entire folder and open Classroom Empires.bat.',
  'Crear icono en el escritorio.bat creates one desktop shortcut.',
  'Share the HTTPS invitation after the Online panel says the link is ready.',
  cloudflared ? 'Cloudflared is included.' : 'Install cloudflared on the teacher computer before starting Online.',
  'Rebuild the package from the official Git revision to update it.',
].join('\n'));

const zip = path.join(out, 'ClassroomEmpires-portable.zip');
fs.rmSync(zip, { force: true });
const result = spawnSync(path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe'),
  ['-a', '-c', '-f', zip, '-C', out, 'ClassroomEmpires'], { stdio: 'inherit' });
if (result.status !== 0) throw new Error('The portable folder is available, but creating the ZIP failed.');
console.log('Ready: ' + path.relative(ROOT, zip));
