import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..', '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'downguard-electron-e2e-'));

// Write a small Electron-hosted E2E harness script that boots the real compiled dist-electron + dist/index.html
const harnessPath = path.join(dataDir, 'e2e-runner.cjs');
const mainEntry = path.join(projectRoot, 'dist-electron', 'main.js');
const rendererIndex = path.join(projectRoot, 'dist', 'index.html');

if (!fs.existsSync(mainEntry) || !fs.existsSync(rendererIndex)) {
  console.error('Brak zbudowanych plików dist-electron/main.js lub dist/index.html. Uruchom najpierw npm run build.');
  process.exit(1);
}

const harnessCode = `
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

process.env.DOWNGUARD_DATA_DIR = ${JSON.stringify(dataDir)};
process.env.DOWNGUARD_HEADLESS_TEST = '1';

// Load the real main process module
require(${JSON.stringify(mainEntry)});

app.whenReady().then(async () => {
  // Wait for BrowserWindow creation and renderer finish-load
  const waitForWindow = () => new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      const wins = BrowserWindow.getAllWindows();
      if (wins.length > 0) return resolve(wins[0]);
      if (Date.now() - start > 15000) return reject(new Error('Timeout waiting for BrowserWindow'));
      setTimeout(check, 100);
    };
    check();
  });

  try {
    const win = await waitForWindow();

    await new Promise((resolve) => {
      if (!win.webContents.isLoading()) return resolve();
      win.webContents.once('did-finish-load', resolve);
    });

    // Wait for React root to mount and fetch initial snapshot via real contextBridge IPC
    const result = await win.webContents.executeJavaScript(\`
      (async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        for (let i = 0; i < 40; i++) {
          if (window.downguard && document.querySelector('[data-testid="grid-canvas"]')) break;
          await wait(150);
        }
        if (!window.downguard) throw new Error('window.downguard bridge missing');
        const snap1 = await window.downguard.getSnapshot();
        if (!snap1.config || snap1.config.services.length < 4) {
          throw new Error('Expected default services in snapshot');
        }

        // Exercise real IPC: inject simulator spike -> verify critical status + alert persisted
        const spiked = await window.downguard.injectSimulatorSpike('svc-orange-sim', 12);
        if (!spiked || spiked.status !== 'critical') {
          throw new Error('Expected critical status after spike, got: ' + JSON.stringify(spiked && spiked.status));
        }

        // Exercise real IPC: update layout profile & theme and persist
        const nextCfg = structuredClone(snap1.config);
        nextCfg.profiles[0].theme.colors.accent = '#38bdf8';
        nextCfg.profiles[0].layout.widgets['svc-orange-sim'].colSpan = 12;
        await window.downguard.saveConfig(nextCfg);

        // Exercise test notification IPC
        const testAlert = await window.downguard.sendTestNotification('warning');
        if (!testAlert || !testAlert.id) throw new Error('Test notification failed');

        // Exercise real updater/changelog IPC + producer credit in bottom bar
        const upd = await window.downguard.getUpdateStatus();
        if (!upd || upd.currentVersion !== '1.1.6' || !Array.isArray(upd.localChangelog) || upd.localChangelog.length < 8) {
          throw new Error('Unexpected getUpdateStatus payload: ' + JSON.stringify(upd));
        }
        const credit = document.querySelector('[data-testid="producer-credit"]')?.textContent?.trim() || '';
        if (credit !== 'made by Misiek') {
          throw new Error('Expected producer credit "made by Misiek", got: ' + JSON.stringify(credit));
        }

        const snap2 = await window.downguard.getSnapshot();
        const title = document.querySelector('h1')?.textContent || '';
        return {
          title,
          credit,
          appVersion: upd.currentVersion,
          changelogEntries: upd.localChangelog.length,
          servicesCount: snap2.config.services.length,
          alertsCount: snap2.alerts.length,
          orangeStatus: snap2.states['svc-orange-sim']?.status,
          savedAccent: snap2.config.profiles[0].theme.colors.accent,
          savedColSpan: snap2.config.profiles[0].layout.widgets['svc-orange-sim'].colSpan,
        };
      })()
    \`);

    console.log('E2E_RESULT:' + JSON.stringify(result));

    // Verify atomic files exist on disk with saved customizations
    const cfgOnDisk = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(dataDir)}, 'config.json'), 'utf8'));
    const alertsOnDisk = JSON.parse(fs.readFileSync(path.join(${JSON.stringify(dataDir)}, 'alerts.json'), 'utf8'));

    if (cfgOnDisk.profiles[0].theme.colors.accent !== '#38bdf8') {
      throw new Error('Config accent not persisted to disk');
    }
    if (cfgOnDisk.profiles[0].layout.widgets['svc-orange-sim'].colSpan !== 12) {
      throw new Error('Widget colSpan not persisted to disk');
    }
    if (!Array.isArray(alertsOnDisk) || alertsOnDisk.length < 2) {
      throw new Error('Alerts not persisted to disk');
    }

    console.log('E2E_DISK_OK: config.json & alerts.json verified');
    app.exit(0);
  } catch (err) {
    console.error('E2E_ERROR:', err);
    app.exit(1);
  }
});
`;

fs.writeFileSync(harnessPath, harnessCode, 'utf8');

const electronBin = path.join(projectRoot, 'node_modules', 'electron', 'dist', 'electron');
const hasXvfb = fs.existsSync('/usr/bin/xvfb-run');

const cmd = hasXvfb ? 'xvfb-run' : electronBin;
const args = hasXvfb
  ? ['-a', electronBin, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', harnessPath]
  : ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', harnessPath];

console.log(`Uruchamiam test E2E Electron (${hasXvfb ? 'xvfb-run + Electron' : 'Electron'})...`);

const child = spawn(cmd, args, {
  cwd: projectRoot,
  env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (d) => {
  const s = d.toString();
  stdout += s;
  process.stdout.write(s);
});
child.stderr.on('data', (d) => {
  const s = d.toString();
  stderr += s;
});

const timeout = setTimeout(() => {
  console.error('E2E timeout po 30 sekundach!');
  child.kill('SIGKILL');
  process.exit(1);
}, 30_000);

child.on('exit', (code) => {
  clearTimeout(timeout);
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (code !== 0) {
    console.error('Electron E2E stderr:\n', stderr);
    process.exit(code ?? 1);
  }
  if (!stdout.includes('E2E_RESULT:') || !stdout.includes('E2E_DISK_OK')) {
    console.error('Brak oczekiwanych znaczników E2E w wyjściu.');
    process.exit(1);
  }
  console.log('✅ Test E2E Electron zakończony pomyślnie!');
});
