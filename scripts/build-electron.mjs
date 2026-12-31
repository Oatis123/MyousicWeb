import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'dist-electron');
const tscBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsc.cmd' : 'tsc',
);

fs.rmSync(outDir, { recursive: true, force: true });

execFileSync(tscBin, ['-p', path.join(rootDir, 'tsconfig.electron.json')], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

// Copy desktop icon assets into dist-electron/assets for dev & ASAR runtime access.
const assetsOut = path.join(outDir, 'assets');
fs.mkdirSync(assetsOut, { recursive: true });
for (const filename of ['icon.png', 'tray.png']) {
  const srcPath = path.join(rootDir, 'build', filename);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(assetsOut, filename));
  }
}

console.log('Built Electron main & preload into dist-electron/');
