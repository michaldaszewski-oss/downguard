import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig, createDefaultLayout, createDefaultNotifications, THEME_PRESETS } from './catalog';
import { AlertEvent, AppConfig, LayoutProfile, ServiceMonitor } from './types';

function sanitizeService(svc: ServiceMonitor): ServiceMonitor {
  if (svc.providerType !== 'http' && svc.providerType !== 'ping') {
    return svc;
  }
  const t = { ...svc.threshold };
  let changed = false;

  // Repair leftover Statuspage defaults (warningValue=1 or criticalValue=3) paired with ms thresholds
  if (t.warningValue > 0 && t.warningValue <= 5 && t.criticalValue >= 500) {
    t.warningValue = Math.round(t.criticalValue * 0.75);
    changed = true;
  } else if (t.warningValue >= 500 && t.criticalValue > 0 && t.criticalValue <= 10) {
    t.criticalValue = Math.round(t.warningValue * 2);
    changed = true;
  }

  // Latency monitors should evaluate absolute ms thresholds unless user explicitly configured ratio-only
  if (t.mode === 'both' && t.minReportsForRatio <= 15) {
    t.mode = 'absolute';
    changed = true;
  }

  return changed ? { ...svc, threshold: t } : svc;
}

export class ConfigStorage {
  private readonly configPath: string;
  private readonly alertsPath: string;

  constructor(baseDir: string) {
    fs.mkdirSync(baseDir, { recursive: true });
    this.configPath = path.join(baseDir, 'config.json');
    this.alertsPath = path.join(baseDir, 'alerts.json');
  }

  loadConfig(): AppConfig {
    if (!fs.existsSync(this.configPath)) {
      const defaults = createDefaultConfig();
      this.saveConfig(defaults);
      return defaults;
    }

    try {
      const raw = fs.readFileSync(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppConfig>;
      return normalizeConfig(parsed);
    } catch {
      const defaults = createDefaultConfig();
      this.saveConfig(defaults);
      return defaults;
    }
  }

  saveConfig(config: AppConfig): AppConfig {
    const normalized = normalizeConfig(config);
    atomicWriteJson(this.configPath, normalized);
    return normalized;
  }

  loadAlerts(): AlertEvent[] {
    if (!fs.existsSync(this.alertsPath)) return [];
    try {
      const raw = fs.readFileSync(this.alertsPath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AlertEvent[]).slice(0, 500) : [];
    } catch {
      return [];
    }
  }

  saveAlerts(alerts: AlertEvent[]): void {
    atomicWriteJson(this.alertsPath, alerts.slice(0, 500));
  }
}

export function normalizeConfig(input: Partial<AppConfig>): AppConfig {
  const defaults = createDefaultConfig();
  const rawServices = Array.isArray(input.services) ? input.services : defaults.services;
  const services = rawServices.map(sanitizeService);
  const serviceIds = services.map((s) => s.id);

  const notifications = {
    ...createDefaultNotifications(),
    ...(input.notifications ?? {}),
    sound: {
      ...createDefaultNotifications().sound,
      ...(input.notifications?.sound ?? {}),
    },
    quietHours: {
      ...createDefaultNotifications().quietHours,
      ...(input.notifications?.quietHours ?? {}),
    },
    tray: {
      ...createDefaultNotifications().tray,
      ...(input.notifications?.tray ?? {}),
    },
  };

  const downdetectorApi = {
    ...defaults.downdetectorApi,
    ...(input.downdetectorApi ?? {}),
  };

  const updates = {
    ...defaults.updates,
    ...(input.updates ?? {}),
  };

  let profiles: LayoutProfile[] =
    Array.isArray(input.profiles) && input.profiles.length > 0
      ? input.profiles.map((p) => normalizeProfile(p, serviceIds))
      : defaults.profiles.map((p) => normalizeProfile(p, serviceIds));

  if (profiles.length === 0) {
    profiles = defaults.profiles;
  }

  const activeProfileId = profiles.some((p) => p.id === input.activeProfileId)
    ? (input.activeProfileId as string)
    : profiles[0].id;

  return {
    version: 1,
    services,
    notifications,
    downdetectorApi,
    updates,
    activeProfileId,
    profiles,
    globalPollEnabled: input.globalPollEnabled ?? true,
  };
}

export function normalizeProfile(profile: Partial<LayoutProfile>, serviceIds: string[]): LayoutProfile {
  const baseLayout = createDefaultLayout(serviceIds);
  const baseTheme = structuredClone(THEME_PRESETS['obsidian-slate'].theme);

  const mergedWidgets: LayoutProfile['layout']['widgets'] = {
    ...(profile.layout?.widgets ?? {}),
  };

  // Ensure every service has a widget placement entry
  let maxOrder = Object.values(mergedWidgets).reduce((acc, w) => Math.max(acc, w.order ?? 0), -1);
  for (const id of serviceIds) {
    if (!mergedWidgets[id]) {
      maxOrder += 1;
      mergedWidgets[id] = {
        order: maxOrder,
        colSpan: 6,
        rowSpan: 1,
        visible: true,
      };
    }
  }

  return {
    id: profile.id || `profile-${Date.now()}`,
    name: profile.name || 'Własny Profil',
    description: profile.description ?? '',
    createdAt: profile.createdAt || new Date().toISOString(),
    layout: {
      ...baseLayout,
      ...(profile.layout ?? {}),
      panels: {
        ...baseLayout.panels,
        ...(profile.layout?.panels ?? {}),
      },
      cardElements: {
        ...baseLayout.cardElements,
        ...(profile.layout?.cardElements ?? {}),
      },
      widgets: mergedWidgets,
    },
    theme: {
      ...baseTheme,
      ...(profile.theme ?? {}),
      colors: {
        ...baseTheme.colors,
        ...(profile.theme?.colors ?? {}),
      },
      typography: {
        ...baseTheme.typography,
        ...(profile.theme?.typography ?? {}),
      },
      shape: {
        ...baseTheme.shape,
        ...(profile.theme?.shape ?? {}),
      },
    },
  };
}

function atomicWriteJson(targetPath: string, data: unknown): void {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, targetPath);
}
