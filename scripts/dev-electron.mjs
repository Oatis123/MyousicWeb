import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devUrl = 'http://127.0.0.1:5173';
const isWin = process.platform === 'win32';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(attempt, 250);
        }
      });
      req.end();
    };
    attempt();
  });
}

// 1. Compile Electron main & preload first.
execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'build-electron.mjs')], {
  cwd: rootDir,
  stdio: 'inherit',
});

// 2. Start Vite dev server.
const viteBin = path.join(rootDir, 'node_modules', '.bin', isWin ? 'vite.cmd' : 'vite');
const viteProc = spawn(viteBin, ['--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: isWin,
});

const shutdown = () => {
  if (!viteProc.killed) {
    viteProc.kill();
  }
};

process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});

try {
  await waitForServer(devUrl);

  // 3. Launch Electron pointed at the live Vite server.
  const electronBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    isWin ? 'electron.cmd' : 'electron',
  );
  const electronProc = spawn(electronBin, ['.'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    },
  });

  electronProc.on('exit', (code) => {
    shutdown();
    process.exit(code ?? 0);
  });
} catch (err) {
  console.error(err);
  shutdown();
  process.exit(1);
}
