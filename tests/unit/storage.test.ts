import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigStorage } from '../../electron/core/storage';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downguard-storage-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ConfigStorage — trwałość atomowa i normalizacja profili', () => {
  it('tworzy konfigurację domyślną przy pierwszym uruchomieniu i odtwarza ją po restarcie', () => {
    const dir = createTempDir();
    const s1 = new ConfigStorage(dir);
    const cfg = s1.loadConfig();

    expect(cfg.services.length).toBeGreaterThanOrEqual(4);
    expect(cfg.profiles.length).toBe(3);

    cfg.notifications.dndActive = true;
    cfg.profiles[0].theme.colors.accent = '#ff9900';
    s1.saveConfig(cfg);

    const s2 = new ConfigStorage(dir);
    const reloaded = s2.loadConfig();
    expect(reloaded.notifications.dndActive).toBe(true);
    expect(reloaded.profiles[0].theme.colors.accent).toBe('#ff9900');
  });

  it('odzyskuje bezpieczne ustawienia domyślne przy uszkodzonym pliku JSON', () => {
    const dir = createTempDir();
    fs.writeFileSync(path.join(dir, 'config.json'), '{not-valid-json', 'utf8');

    const storage = new ConfigStorage(dir);
    const cfg = storage.loadConfig();
    expect(cfg.version).toBe(1);
    expect(cfg.profiles.length).toBeGreaterThan(0);
  });

  it('automatycznie dopisuje wpis layoutu widżetu dla nowo dodanej usługi we wszystkich profilach', () => {
    const dir = createTempDir();
    const storage = new ConfigStorage(dir);
    const cfg = storage.loadConfig();

    const newService = {
      ...cfg.services[0],
      id: 'svc-brand-new',
      name: 'Nowa Usługa',
    };
    const saved = storage.saveConfig({
      ...cfg,
      services: [...cfg.services, newService],
    });

    for (const profile of saved.profiles) {
      expect(profile.layout.widgets['svc-brand-new']).toBeDefined();
      expect(profile.layout.widgets['svc-brand-new'].visible).toBe(true);
    }
  });

  it('automatycznie naprawia zapisaną wcześniej czujkę HTTP z odziedziczonym progiem 1 ms przy limicie 2000 ms', () => {
    const dir = createTempDir();
    const storage = new ConfigStorage(dir);
    const cfg = storage.loadConfig();

    const brokenHttp = {
      ...cfg.services[0],
      id: 'svc-http-legacy',
      name: 'example.com',
      providerType: 'http' as const,
      unitLabel: 'ms',
      providerConfig: { targetUrl: 'https://example.com', expectedStatus: 200, timeoutMs: 8000 },
      threshold: {
        mode: 'both' as const,
        warningValue: 1,
        criticalValue: 2000,
        warningRatio: 2.5,
        criticalRatio: 4.5,
        minReportsForRatio: 10,
        hysteresisPolls: 2,
        cooldownSec: 300,
        alertOnProviderStatus: true,
      },
    };

    const saved = storage.saveConfig({ ...cfg, services: [...cfg.services, brokenHttp] });
    const repaired = saved.services.find((s) => s.id === 'svc-http-legacy')!;
    expect(repaired.threshold.mode).toBe('absolute');
    expect(repaired.threshold.warningValue).toBe(1500);
    expect(repaired.threshold.criticalValue).toBe(2000);
  });
});
