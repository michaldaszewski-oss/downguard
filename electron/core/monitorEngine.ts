import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createInitialServiceState, evaluateError, evaluateSample, formatAlertTemplate } from './evaluator';
import { searchOnlineServiceCatalog } from './onlineCatalog';
import { ProviderRegistry } from './providers';
import { ConfigStorage } from './storage';
import {
  AlertEvent,
  AppConfig,
  DashboardSnapshot,
  DowndetectorApiConfig,
  OnlineCatalogItem,
  ProviderSample,
  ServiceMonitor,
  ServiceState,
} from './types';

export interface MonitorEngineEvents {
  snapshot: (snapshot: DashboardSnapshot) => void;
  alert: (alert: AlertEvent) => void;
  notify: (alert: AlertEvent) => void;
}

export interface MonitorEngineOptions {
  /** Delay before the very first monitor check after app startup (ms). Default: 5000ms. */
  startupDelayMs?: number;
  /** Minimum gap between consecutive monitor checks (ms). Default: 1500ms (>= 1000ms). */
  staggerDelayMs?: number;
}

export class MonitorEngine extends EventEmitter {
  private config: AppConfig;
  private states: Record<string, ServiceState> = {};
  private alerts: AlertEvent[] = [];
  private startTimers = new Map<string, NodeJS.Timeout>();
  private timers = new Map<string, NodeJS.Timeout>();
  private inFlight = new Set<string>();
  private running = false;
  private readonly startupDelayMs: number;
  private readonly staggerDelayMs: number;
  private lastScheduleSignature = '';

  constructor(
    private readonly storage: ConfigStorage,
    readonly providers: ProviderRegistry = new ProviderRegistry(),
    options: MonitorEngineOptions = {},
  ) {
    super();
    this.startupDelayMs = Math.max(0, options.startupDelayMs ?? 5000);
    this.staggerDelayMs = Math.max(1000, options.staggerDelayMs ?? 1500);
    this.config = this.storage.loadConfig();
    this.alerts = this.storage.loadAlerts();
    for (const svc of this.config.services) {
      this.states[svc.id] = createInitialServiceState(svc.id);
    }
  }

  getConfig(): AppConfig {
    return this.config;
  }

  getSnapshot(): DashboardSnapshot {
    return {
      config: this.config,
      states: { ...this.states },
      alerts: this.alerts.slice(0, 200),
      engineRunning: this.running && this.config.globalPollEnabled,
    };
  }

  start(): void {
    this.running = true;
    this.lastScheduleSignature = '';
    this.scheduleAll(this.startupDelayMs);
    this.emitSnapshot();
  }

  stop(): void {
    this.running = false;
    this.clearAllTimers();
    this.emitSnapshot();
  }

  private clearAllTimers(): void {
    for (const timer of this.startTimers.values()) {
      clearTimeout(timer);
    }
    this.startTimers.clear();
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  setPollingEnabled(enabled: boolean): boolean {
    this.config = this.storage.saveConfig({
      ...this.config,
      globalPollEnabled: enabled,
    });
    this.lastScheduleSignature = '';
    this.scheduleAll(enabled ? Math.min(this.startupDelayMs, 1500) : 0);
    this.emitSnapshot();
    return enabled;
  }

  private computeScheduleSignature(): string {
    if (!this.config.globalPollEnabled) return 'disabled';
    return this.config.services
      .map((s) => `${s.id}:${s.enabled ? 1 : 0}:${s.pollIntervalSec}`)
      .join('|');
  }

  updateConfig(nextConfig: AppConfig): AppConfig {
    this.config = this.storage.saveConfig(nextConfig);
    const activeIds = new Set(this.config.services.map((s) => s.id));

    for (const id of Object.keys(this.states)) {
      if (!activeIds.has(id)) {
        delete this.states[id];
      }
    }
    for (const svc of this.config.services) {
      if (!this.states[svc.id]) {
        this.states[svc.id] = createInitialServiceState(svc.id);
      }
    }

    const nextSig = this.computeScheduleSignature();
    if (nextSig !== this.lastScheduleSignature) {
      this.scheduleAll(this.startupDelayMs);
    }
    this.emitSnapshot();
    return this.config;
  }

  addService(service: ServiceMonitor): AppConfig {
    const nextServices = [...this.config.services, service];
    const updated = this.updateConfig({
      ...this.config,
      services: nextServices,
    });
    if (service.enabled && this.config.globalPollEnabled) {
      const timer = setTimeout(() => {
        void this.pollService(service.id);
      }, 1000);
      timer.unref();
    }
    return updated;
  }

  updateService(service: ServiceMonitor): AppConfig {
    const nextServices = this.config.services.map((s) => (s.id === service.id ? service : s));
    const updated = this.updateConfig({
      ...this.config,
      services: nextServices,
    });
    if (service.enabled && this.config.globalPollEnabled) {
      const timer = setTimeout(() => {
        void this.pollService(service.id);
      }, 1000);
      timer.unref();
    }
    return updated;
  }

  deleteService(serviceId: string): AppConfig {
    const nextServices = this.config.services.filter((s) => s.id !== serviceId);
    const nextProfiles = this.config.profiles.map((p) => {
      const widgets = { ...p.layout.widgets };
      delete widgets[serviceId];
      return { ...p, layout: { ...p.layout, widgets } };
    });
    return this.updateConfig({
      ...this.config,
      services: nextServices,
      profiles: nextProfiles,
    });
  }

  private scheduleAll(initialDelayMs: number): void {
    this.clearAllTimers();
    this.lastScheduleSignature = this.computeScheduleSignature();

    if (!this.running || !this.config.globalPollEnabled) return;

    const enabledServices = this.config.services.filter((s) => s.enabled);
    enabledServices.forEach((svc, idx) => {
      const firstDelayMs = initialDelayMs + idx * this.staggerDelayMs;
      const intervalMs = Math.max(5, svc.pollIntervalSec) * 1000;

      const startTimer = setTimeout(() => {
        this.startTimers.delete(svc.id);
        if (!this.running || !this.config.globalPollEnabled) return;
        void this.pollService(svc.id);

        const repeatTimer = setInterval(() => {
          void this.pollService(svc.id);
        }, intervalMs);
        repeatTimer.unref();
        this.timers.set(svc.id, repeatTimer);
      }, firstDelayMs);

      startTimer.unref();
      this.startTimers.set(svc.id, startTimer);
    });
  }

  async pollAll(): Promise<Record<string, ServiceState>> {
    const enabledServices = this.config.services.filter((s) => s.enabled);
    for (let i = 0; i < enabledServices.length; i++) {
      const svc = enabledServices[i];
      await this.pollService(svc.id);
      if (i < enabledServices.length - 1) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, this.staggerDelayMs);
          t.unref();
        });
      }
    }
    return { ...this.states };
  }

  async pollService(serviceId: string): Promise<ServiceState | null> {
    const service = this.config.services.find((s) => s.id === serviceId);
    if (!service) return null;
    if (this.inFlight.has(serviceId)) {
      return this.states[serviceId] ?? null;
    }

    this.inFlight.add(serviceId);
    try {
      const provider = this.providers.get(service.providerType);
      const sample = await provider.fetchSample(service, {
        downdetectorApi: this.config.downdetectorApi,
      });

      const evaluation = evaluateSample(
        service,
        this.states[service.id],
        sample,
        this.config.notifications,
      );

      this.states[service.id] = evaluation.nextState;

      if (evaluation.alert) {
        this.recordAlert(evaluation.alert, evaluation.shouldNotify);
      }

      this.emitSnapshot();
      return evaluation.nextState;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const evaluation = evaluateError(
        service,
        this.states[service.id],
        message,
        this.config.notifications,
      );
      this.states[service.id] = evaluation.nextState;
      if (evaluation.alert) {
        this.recordAlert(evaluation.alert, evaluation.shouldNotify);
      }
      this.emitSnapshot();
      return evaluation.nextState;
    } finally {
      this.inFlight.delete(serviceId);
    }
  }

  async testServiceConnection(
    service: ServiceMonitor,
  ): Promise<{ ok: boolean; sample?: ProviderSample; error?: string }> {
    try {
      const provider = this.providers.get(service.providerType);
      const sample = await provider.fetchSample(service, {
        downdetectorApi: this.config.downdetectorApi,
      });
      return { ok: true, sample };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async testDowndetectorApi(cfg: DowndetectorApiConfig): Promise<{ ok: boolean; message: string }> {
    return this.providers.downdetectorApi.testConnection(cfg);
  }

  async searchDowndetectorCompanies(
    query: string,
  ): Promise<Array<{ id: string; name: string; slug: string; site?: string }>> {
    return this.providers.downdetectorApi.searchCompanies(this.config.downdetectorApi, query);
  }

  async searchOnlineCatalog(query: string): Promise<OnlineCatalogItem[]> {
    return searchOnlineServiceCatalog(query, this.config.downdetectorApi, this.providers.downdetectorApi);
  }

  async injectSimulatorSpike(serviceId: string, multiplier = 6): Promise<ServiceState | null> {
    this.providers.simulator.injectSpike(serviceId, multiplier);
    return this.pollService(serviceId);
  }

  async clearSimulatorSpike(serviceId: string): Promise<ServiceState | null> {
    this.providers.simulator.clearSpike(serviceId);
    // Run enough polls to reflect clean return if user clicks "Zakończ test"
    const svc = this.config.services.find((s) => s.id === serviceId);
    const needed = Math.max(1, svc?.threshold.hysteresisPolls ?? 1);
    let lastState: ServiceState | null = null;
    for (let i = 0; i < needed; i++) {
      lastState = await this.pollService(serviceId);
    }
    return lastState;
  }

  emitTestAlert(severity: 'warning' | 'critical' = 'critical'): AlertEvent {
    const now = new Date().toISOString();
    const vars = {
      service: 'Test Powiadomienia (DownGuard)',
      value: severity === 'critical' ? 245 : 78,
      threshold: severity === 'critical' ? 150 : 50,
      baseline: 18,
      ratio: severity === 'critical' ? 13.6 : 4.3,
      unit: 'zgłoszeń',
      status: severity,
      severity,
      reasons: ['Ręcznie wywołany test powiadomień i dźwięku'],
      timestamp: now,
    };

    const alert: AlertEvent = {
      id: crypto.randomUUID(),
      serviceId: 'test-alert',
      serviceName: vars.service,
      severity,
      title: formatAlertTemplate(this.config.notifications.titleTemplate, vars),
      message: formatAlertTemplate(this.config.notifications.bodyTemplate, vars),
      value: vars.value,
      threshold: vars.threshold,
      baseline: vars.baseline,
      ratio: vars.ratio,
      unitLabel: vars.unit,
      timestamp: now,
      acknowledged: false,
      source: 'test',
    };

    this.recordAlert(alert, true);
    this.emitSnapshot();
    return alert;
  }

  acknowledgeAlert(alertId: string): AlertEvent[] {
    this.alerts = this.alerts.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a));
    this.storage.saveAlerts(this.alerts);
    this.emitSnapshot();
    return this.alerts;
  }

  clearAlerts(): AlertEvent[] {
    this.alerts = [];
    this.storage.saveAlerts(this.alerts);
    this.emitSnapshot();
    return this.alerts;
  }

  getOverallHealth(): 'ok' | 'warning' | 'critical' {
    let level: 'ok' | 'warning' | 'critical' = 'ok';
    for (const state of Object.values(this.states)) {
      if (state.status === 'critical') return 'critical';
      if (state.status === 'warning' || state.status === 'error') {
        level = 'warning';
      }
    }
    return level;
  }

  private recordAlert(alert: AlertEvent, shouldNotify: boolean): void {
    this.alerts = [alert, ...this.alerts].slice(0, 500);
    this.storage.saveAlerts(this.alerts);
    this.emit('alert', alert);
    if (shouldNotify) {
      this.emit('notify', alert);
    }
  }

  private emitSnapshot(): void {
    this.emit('snapshot', this.getSnapshot());
  }
}
