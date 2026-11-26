import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { SERVICE_PRESETS } from './core/catalog';
import { MonitorEngine } from './core/monitorEngine';
import { ConfigStorage } from './core/storage';
import {
  AlertEvent,
  AppConfig,
  DowndetectorApiConfig,
  ServiceMonitor,
  UpdateStatusSnapshot,
} from './core/types';
import { UpdateManager } from './core/updater';
import { createStatusPngBuffer } from './iconGenerator';

// Required on Windows 10/11 for reliable native toast notifications
app.setAppUserModelId('com.downguard.desktop');

const customDataDir = process.env.DOWNGUARD_DATA_DIR;
const isHeadlessTest = process.env.DOWNGUARD_HEADLESS_TEST === '1';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let engine: MonitorEngine | null = null;
let updater: UpdateManager | null = null;
let isQuitting = false;
let updateInstallTriggered = false;
let currentTrayStatus: 'ok' | 'warning' | 'critical' | 'brand' = 'brand';

if (!isHeadlessTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      showMainWindow();
    });
  }
}

function getAppIcon(status: 'ok' | 'warning' | 'critical' | 'brand', size = 64) {
  return nativeImage.createFromBuffer(createStatusPngBuffer(status, size));
}

function showMainWindow(): void {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 920,
    minHeight: 620,
    title: 'DownGuard — Monitor Usług & Alertów',
    backgroundColor: '#0c1116',
    icon: getAppIcon('brand', 64),
    show: !isHeadlessTest,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    const indexHtml = path.join(__dirname, '..', 'dist', 'index.html');
    void win.loadFile(indexHtml);
  }

  win.on('minimize', () => {
    const cfg = engine?.getConfig();
    if (cfg?.notifications.tray.minimizeToTray && tray && !isHeadlessTest) {
      win.hide();
    }
  });

  win.on('close', (event) => {
    const cfg = engine?.getConfig();
    if (!isQuitting && cfg?.notifications.tray.closeToTray && tray && !isHeadlessTest) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  mainWindow = win;
  return win;
}

function createTray(): void {
  if (isHeadlessTest) return;
  try {
    tray = new Tray(getAppIcon('ok', 24));
    tray.setToolTip('DownGuard — Monitor Usług');
    tray.on('double-click', () => showMainWindow());
    tray.on('click', () => showMainWindow());
    refreshTrayMenu();
  } catch {
    tray = null;
  }
}

function refreshTrayMenu(): void {
  if (!tray || !engine) return;
  const cfg = engine.getConfig();
  const health = engine.getOverallHealth();
  const desiredIcon = cfg.notifications.tray.dynamicColorIcon ? health : 'brand';

  if (desiredIcon !== currentTrayStatus) {
    currentTrayStatus = desiredIcon;
    tray.setImage(getAppIcon(desiredIcon, 24));
  }

  const states = Object.values(engine.getSnapshot().states);
  const critCount = states.filter((s) => s.status === 'critical').length;
  const warnCount = states.filter((s) => s.status === 'warning' || s.status === 'error').length;

  const statusLine =
    critCount > 0
      ? `ALARM KRYTYCZNY (${critCount})`
      : warnCount > 0
        ? `Ostrzeżenia (${warnCount})`
        : 'Wszystkie usługi sprawne';

  tray.setToolTip(`DownGuard — ${statusLine}`);

  const menu = Menu.buildFromTemplate([
    { label: `DownGuard: ${statusLine}`, enabled: false },
    { type: 'separator' },
    { label: 'Otwórz okno aplikacji', click: () => showMainWindow() },
    { label: 'Sprawdź wszystkie usługi teraz', click: () => void engine?.pollAll() },
    {
      label: cfg.globalPollEnabled ? 'Wstrzymaj monitorowanie' : 'Wznów monitorowanie',
      click: () => engine?.setPollingEnabled(!cfg.globalPollEnabled),
    },
    {
      label: cfg.notifications.dndActive ? 'Wyłącz Nie Przeszkadzać' : 'Włącz Nie Przeszkadzać (DND)',
      click: () => {
        if (!engine) return;
        const current = engine.getConfig();
        engine.updateConfig({
          ...current,
          notifications: {
            ...current.notifications,
            dndActive: !current.notifications.dndActive,
          },
        });
      },
    },
    { label: 'Wyślij testowe powiadomienie', click: () => engine?.emitTestAlert('warning') },
    { label: 'Sprawdź aktualizacje (GitHub)', click: () => void updater?.checkForUpdates() },
    { type: 'separator' },
    {
      label: 'Zakończ DownGuard',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function dispatchDesktopNotification(alert: AlertEvent): void {
  if (!engine) return;
  const cfg = engine.getConfig().notifications;

  if (cfg.desktopToast && Notification.isSupported() && !isHeadlessTest) {
    const toast = new Notification({
      title: alert.title,
      body: alert.message,
      silent: cfg.sound.enabled, // let our custom sound engine handle audio when enabled
      icon: getAppIcon(
        alert.severity === 'critical' ? 'critical' : alert.severity === 'warning' ? 'warning' : 'ok',
        64,
      ),
      urgency: alert.severity === 'critical' ? 'critical' : 'normal',
    });
    toast.on('click', () => showMainWindow());
    toast.show();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('downguard:alert-fired', alert);
    if (cfg.sound.enabled) {
      mainWindow.webContents.send('downguard:play-sound', alert);
    }
  }
}

function registerIpcHandlers(eng: MonitorEngine, upd: UpdateManager): void {
  ipcMain.handle('downguard:get-snapshot', () => eng.getSnapshot());
  ipcMain.handle('downguard:save-config', (_e, cfg: AppConfig) => {
    const saved = eng.updateConfig(cfg);
    upd.updateConfig(saved.updates);
    return saved;
  });
  ipcMain.handle('downguard:add-service', (_e, service: ServiceMonitor) => eng.addService(service));
  ipcMain.handle('downguard:update-service', (_e, service: ServiceMonitor) => eng.updateService(service));
  ipcMain.handle('downguard:delete-service', (_e, id: string) => eng.deleteService(id));
  ipcMain.handle('downguard:poll-now', (_e, serviceId?: string) =>
    serviceId ? eng.pollService(serviceId).then(() => eng.getSnapshot().states) : eng.pollAll(),
  );
  ipcMain.handle('downguard:test-service', (_e, service: ServiceMonitor) =>
    eng.testServiceConnection(service),
  );
  ipcMain.handle('downguard:test-dd-api', (_e, apiCfg: DowndetectorApiConfig) =>
    eng.testDowndetectorApi(apiCfg),
  );
  ipcMain.handle('downguard:search-dd-companies', (_e, query: string) =>
    eng.searchDowndetectorCompanies(query),
  );
  ipcMain.handle('downguard:search-online', (_e, query: string) =>
    eng.searchOnlineCatalog(query),
  );
  ipcMain.handle('downguard:sim-spike', (_e, serviceId: string, multiplier: number) =>
    eng.injectSimulatorSpike(serviceId, multiplier),
  );
  ipcMain.handle('downguard:sim-clear', (_e, serviceId: string) =>
    eng.clearSimulatorSpike(serviceId),
  );
  ipcMain.handle('downguard:test-notification', (_e, severity?: 'warning' | 'critical') =>
    eng.emitTestAlert(severity ?? 'critical'),
  );
  ipcMain.handle('downguard:ack-alert', (_e, alertId: string) => eng.acknowledgeAlert(alertId));
  ipcMain.handle('downguard:clear-alerts', () => eng.clearAlerts());
  ipcMain.handle('downguard:get-presets', () => SERVICE_PRESETS);
  ipcMain.handle('downguard:set-polling', (_e, enabled: boolean) => eng.setPollingEnabled(enabled));

  // Auto-updater & Changelog IPC
  ipcMain.handle('downguard:update-status', () => upd.getStatus());
  ipcMain.handle('downguard:update-check', () => upd.checkForUpdates());
  ipcMain.handle('downguard:update-download', () => upd.downloadUpdate());
  ipcMain.handle('downguard:update-install', async () => {
    const res = await upd.installDownloadedUpdate();
    if (res.started) {
      updateInstallTriggered = true;
    }
    return res;
  });

  ipcMain.handle('downguard:open-external', async (_e, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
  });

  ipcMain.handle('downguard:export-json', async (_e, payload: string, suggestedName: string) => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const result = await dialog.showSaveDialog(win ?? undefined!, {
      title: 'Eksportuj konfigurację / profil DownGuard',
      defaultPath: suggestedName || 'downguard-export.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) {
      return { saved: false };
    }
    fs.writeFileSync(result.filePath, payload, 'utf8');
    return { saved: true, filePath: result.filePath };
  });

  ipcMain.handle('downguard:import-json', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Importuj konfigurację / profil DownGuard',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { loaded: false };
    }
    const filePath = result.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    return { loaded: true, content, filePath };
  });
}

app.whenReady().then(() => {
  const dataDir = customDataDir || path.join(app.getPath('userData'), 'downguard-data');
  const storage = new ConfigStorage(dataDir);
  engine = new MonitorEngine(storage);

  const pkgPath = path.join(__dirname, '..', 'package.json');
  let appVersion = app.getVersion();
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    if (pkg.version) appVersion = pkg.version;
  } catch {
    // fallback to app.getVersion()
  }

  const changelogPath = path.join(__dirname, '..', 'CHANGELOG.md');
  updater = new UpdateManager(engine.getConfig().updates, {
    currentVersion: appVersion,
    changelogPath,
    isPackaged: app.isPackaged,
    installDir: path.dirname(process.execPath),
    executablePath: process.execPath,
    onRequestQuit: () => {
      isQuitting = true;
      updateInstallTriggered = true;
      engine?.stop();
      updater?.stop();
      if (tray) {
        tray.destroy();
        tray = null;
      }
      app.quit();
      setTimeout(() => app.exit(0), 1500).unref();
    },
  });

  registerIpcHandlers(engine, updater);

  engine.on('snapshot', (snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('downguard:state-updated', snapshot);
    }
    refreshTrayMenu();
  });

  engine.on('notify', (alert) => {
    dispatchDesktopNotification(alert);
  });

  updater.on('status', (status: UpdateStatusSnapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('downguard:update-status-changed', status);
    }
  });

  updater.on('update-downloaded', ({ status }: { status: UpdateStatusSnapshot }) => {
    if (Notification.isSupported() && !isHeadlessTest) {
      const toast = new Notification({
        title: `DownGuard v${status.availableVersion} gotowa do instalacji`,
        body: 'Nowa wersja została pobrana i zweryfikowana (SHA-256). Kliknij, aby otworzyć okno i zaktualizować.',
        icon: getAppIcon('brand', 64),
      });
      toast.on('click', () => showMainWindow());
      toast.show();
    }
  });

  createTray();
  createMainWindow();
  engine.start();
  if (!isHeadlessTest) {
    updater.start();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    } else {
      showMainWindow();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  engine?.stop();
  updater?.stop();

  // If an update was already downloaded and autoInstall is enabled, apply it cleanly on app exit
  if (updater && engine && !updateInstallTriggered && engine.getConfig().updates.autoInstall) {
    const st = updater.getStatus();
    if (st.phase === 'downloaded' && st.downloadedFilePath) {
      updateInstallTriggered = true;
      void updater.installDownloadedUpdate({ skipQuitCallback: true });
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!tray || isHeadlessTest)) {
    app.quit();
  }
});
