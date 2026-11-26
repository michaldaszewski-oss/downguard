import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultConfig, SERVICE_PRESETS } from '../../electron/core/catalog';
import { createInitialServiceState, evaluateSample } from '../../electron/core/evaluator';
import { SimulatorProvider } from '../../electron/core/providers/simulator';
import {
  AlertEvent,
  AppConfig,
  DashboardSnapshot,
  ElectronBridgeAPI,
  ServiceMonitor,
  ServiceState,
} from '../../electron/core/types';
import { App } from '../../src/App';

function installMockBridge() {
  let config: AppConfig = createDefaultConfig();
  const sim = new SimulatorProvider();
  const states: Record<string, ServiceState> = {};
  let alerts: AlertEvent[] = [];

  for (const s of config.services) {
    states[s.id] = {
      ...createInitialServiceState(s.id),
      status: 'ok',
      currentValue: 12,
      baselineValue: 12,
      ratio: 1,
      message: 'Wszystko sprawne',
      lastCheckedAt: new Date().toISOString(),
    };
  }

  const stateListeners = new Set<(snap: DashboardSnapshot) => void>();
  const alertListeners = new Set<(alert: AlertEvent) => void>();
  const soundListeners = new Set<(alert: AlertEvent) => void>();
  const updateListeners = new Set<(st: import('../../electron/core/types').UpdateStatusSnapshot) => void>();

  let updateStatus: import('../../electron/core/types').UpdateStatusSnapshot = {
    currentVersion: '1.1.0',
    platformKey: 'win32-x64',
    isPackaged: true,
    repo: 'michaldaszewski-oss/downguard',
    phase: 'up-to-date',
    availableVersion: null,
    releaseNotes: null,
    releaseUrl: 'https://github.com/michaldaszewski-oss/downguard/releases',
    publishedAt: '2026-11-26T12:00:00Z',
    downloadPercent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    downloadedFilePath: null,
    sha256Verified: false,
    lastCheckedAt: new Date().toISOString(),
    error: null,
    localChangelog: [
      {
        version: '1.1.0',
        tag: 'v1.1.0',
        date: '2026-11-26',
        title: 'DownGuard v1.1.0',
        body: '### Nowości\n- Automatyczne aktualizacje z GitHub Releases.',
        source: 'local',
      },
    ],
    remoteReleases: [],
  };

  const snapshot = (): DashboardSnapshot => ({
    config: structuredClone(config),
    states: structuredClone(states),
    alerts: structuredClone(alerts),
    engineRunning: config.globalPollEnabled,
  });

  const emitSnapshot = () => {
    const snap = snapshot();
    stateListeners.forEach((fn) => fn(snap));
  };

  const bridge: ElectronBridgeAPI = {
    getSnapshot: vi.fn(async () => snapshot()),
    saveConfig: vi.fn(async (next: AppConfig) => {
      config = structuredClone(next);
      emitSnapshot();
      return config;
    }),
    addService: vi.fn(async (service: ServiceMonitor) => {
      config = {
        ...config,
        services: [...config.services, service],
      };
      states[service.id] = {
        ...createInitialServiceState(service.id),
        status: 'ok',
        message: 'Dodano',
      };
      emitSnapshot();
      return config;
    }),
    updateService: vi.fn(async (service: ServiceMonitor) => {
      config = {
        ...config,
        services: config.services.map((s) => (s.id === service.id ? service : s)),
      };
      emitSnapshot();
      return config;
    }),
    deleteService: vi.fn(async (id: string) => {
      config = {
        ...config,
        services: config.services.filter((s) => s.id !== id),
      };
      delete states[id];
      emitSnapshot();
      return config;
    }),
    pollNow: vi.fn(async () => states),
    testServiceConnection: vi.fn(async () => ({
      ok: true,
      sample: {
        currentValue: 0,
        baselineValue: 0,
        providerStatus: 'none' as const,
        message: 'OK',
        indicators: [],
        checkedAt: new Date().toISOString(),
      },
    })),
    testDowndetectorApi: vi.fn(async () => ({ ok: true, message: 'Połączono' })),
    searchDowndetectorCompanies: vi.fn(async () => []),
    searchOnlineCatalog: vi.fn(async (q: string) => [
      {
        id: `online-sp-${q}`,
        name: `${q} (Online Live)`,
        category: 'Wykryto online',
        description: `Wykryto online dla ${q}`,
        sourceBadge: 'Statuspage API (Wykryto online)',
        providerType: 'statuspage' as const,
        unitLabel: 'incydentów',
        downdetectorSlug: q.toLowerCase(),
        downdetectorDomain: 'downdetector.pl' as const,
        providerConfig: { statuspageUrl: `https://status.${q.toLowerCase()}.com/api/v2/summary.json` },
        threshold: config.services[0].threshold,
        pollIntervalSec: 120,
      },
    ]),
    injectSimulatorSpike: vi.fn(async (id: string, mult: number) => {
      const svc = config.services.find((s) => s.id === id);
      if (!svc) return null;
      sim.injectSpike(id, mult);
      const sample = await sim.fetchSample(svc, { downdetectorApi: config.downdetectorApi });
      const evalRes = evaluateSample(svc, states[id], sample, config.notifications);
      states[id] = evalRes.nextState;
      if (evalRes.alert) {
        alerts = [evalRes.alert, ...alerts];
        if (evalRes.shouldNotify) {
          alertListeners.forEach((fn) => fn(evalRes.alert!));
          soundListeners.forEach((fn) => fn(evalRes.alert!));
        }
      }
      emitSnapshot();
      return states[id];
    }),
    clearSimulatorSpike: vi.fn(async (id: string) => {
      sim.clearSpike(id);
      if (states[id]) {
        states[id] = { ...states[id], status: 'ok', currentValue: 15, activeAlertSeverity: 'none' };
      }
      emitSnapshot();
      return states[id] ?? null;
    }),
    sendTestNotification: vi.fn(async (severity = 'critical') => {
      const alert: AlertEvent = {
        id: 'test-1',
        serviceId: 'test',
        serviceName: 'Test',
        severity,
        title: '🔴 Test Alert',
        message: 'Wiadomość testowa',
        value: 200,
        threshold: 150,
        baseline: 18,
        ratio: 11.1,
        unitLabel: 'zgłoszeń',
        timestamp: new Date().toISOString(),
        acknowledged: false,
        source: 'test',
      };
      alerts = [alert, ...alerts];
      alertListeners.forEach((fn) => fn(alert));
      emitSnapshot();
      return alert;
    }),
    acknowledgeAlert: vi.fn(async (id: string) => {
      alerts = alerts.map((a) => (a.id === id ? { ...a, acknowledged: true } : a));
      emitSnapshot();
      return alerts;
    }),
    clearAlerts: vi.fn(async () => {
      alerts = [];
      emitSnapshot();
      return alerts;
    }),
    getPresets: vi.fn(async () => SERVICE_PRESETS),
    openExternalUrl: vi.fn(async () => undefined),
    exportConfigJson: vi.fn(async () => ({ saved: true, filePath: '/tmp/export.json' })),
    importConfigJson: vi.fn(async () => ({ loaded: false })),
    setPollingEnabled: vi.fn(async (enabled: boolean) => {
      config = { ...config, globalPollEnabled: enabled };
      emitSnapshot();
      return enabled;
    }),
    getUpdateStatus: vi.fn(async () => structuredClone(updateStatus)),
    checkForUpdates: vi.fn(async () => {
      updateStatus = {
        ...updateStatus,
        phase: 'downloaded',
        availableVersion: '1.2.0',
        sha256Verified: true,
        downloadPercent: 100,
        remoteReleases: [
          {
            version: '1.2.0',
            tag: 'v1.2.0',
            date: '2026-12-01',
            title: 'DownGuard v1.2.0',
            body: '### Nowości\n- Testowa nowa wersja z GitHub.',
            url: 'https://github.com/michaldaszewski-oss/downguard/releases/tag/v1.2.0',
            source: 'github',
          },
        ],
      };
      updateListeners.forEach((fn) => fn(structuredClone(updateStatus)));
      return structuredClone(updateStatus);
    }),
    downloadUpdate: vi.fn(async () => structuredClone(updateStatus)),
    installUpdateNow: vi.fn(async () => ({ started: true, message: 'Instalacja uruchomiona' })),
    onStateUpdated: (cb) => {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    onAlertFired: (cb) => {
      alertListeners.add(cb);
      return () => alertListeners.delete(cb);
    },
    onPlaySound: (cb) => {
      soundListeners.add(cb);
      return () => soundListeners.delete(cb);
    },
    onUpdateStatus: (cb) => {
      updateListeners.add(cb);
      return () => updateListeners.delete(cb);
    },
  };

  window.downguard = bridge;
  return { bridge, getConfig: () => config };
}

afterEach(() => {
  cleanup();
  delete window.downguard;
});

describe('DownGuard UI — dashboard, alerty, personalizacja layoutu i motywów', () => {
  it('renderuje usługi i reaguje na testowy skok awarii alarmem krytycznym oraz banerem toast', async () => {
    installMockBridge();
    render(<App />);

    const card = await screen.findByTestId('service-card-svc-orange-sim');
    expect(card).toHaveTextContent('Orange Polska');

    const spikeBtn = screen.getByTestId('spike-btn-svc-orange-sim');
    fireEvent.click(spikeBtn);

    await waitFor(() => {
      expect(screen.getByTestId('service-card-svc-orange-sim')).toHaveClass('status-critical');
    });

    // In-app alert notification banner should appear
    expect(screen.getByRole('region', { name: 'Aktywne powiadomienia' })).toBeInTheDocument();
  });

  it('pozwala edytować układ siatki (zmiana szerokości kart) i zapisuje konfigurację', async () => {
    const { bridge, getConfig } = installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');

    fireEvent.click(screen.getByRole('button', { name: /Edytuj układ/i }));
    expect(screen.getByTestId('edit-layout-banner')).toBeInTheDocument();

    // Click the first "100%" width resize button
    const fullWidthButtons = screen.getAllByRole('button', { name: '100%' });
    fireEvent.click(fullWidthButtons[0]);

    await waitFor(() => {
      expect(bridge.saveConfig).toHaveBeenCalled();
      const activeProf = getConfig().profiles.find((p) => p.id === getConfig().activeProfileId)!;
      expect(activeProf.layout.widgets['svc-orange-sim'].colSpan).toBe(12);
    });
  });

  it('przełącza motyw w Studio Wyglądu na żywo i aktualizuje zmienne CSS na dokumencie', async () => {
    installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /Wygląd i Layout/i }));

    const daylightBtn = await screen.findByTestId('theme-preset-nordic-daylight');
    fireEvent.click(daylightBtn);

    await waitFor(() => {
      expect(document.documentElement.dataset.themeMode).toBe('light');
      expect(document.documentElement.style.getPropertyValue('--bg-canvas')).toBe('#f3f5f8');
    });
  });

  it('pozwala dodać nową usługę z modalu i natychmiast pokazuje ją na pulpicie', async () => {
    installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /Dodaj usługę/i }));

    const nameInput = await screen.findByLabelText(/Nazwa wyświetlana/i);
    fireEvent.change(nameInput, { target: { value: 'Steam Polska' } });

    const submitButtons = screen.getAllByRole('button', { name: /Dodaj usługę/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText('Steam Polska')).toBeInTheDocument();
    });
  });

  it('aktualizuje podgląd szablonu powiadomień na żywo w zakładce Powiadomienia', async () => {
    installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /^Powiadomienia$/i }));

    const titleInput = await screen.findByLabelText(/Szablon tytułu powiadomienia/i);
    fireEvent.change(titleInput, { target: { value: 'ALERT: {service} ({value})' } });

    await waitFor(() => {
      expect(screen.getByText('ALERT: Orange Polska (192)')).toBeInTheDocument();
    });
  });

  it('skutecznie wyszukuje KSeF, e-Doręczenia, ePUAP, BLIK oraz pobiera wyniki z wyszukiwarki online', async () => {
    const { bridge } = installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /Dodaj usługę/i }));

    const searchInput = await screen.findByPlaceholderText(/Szukaj online: KSeF/i);

    // KSeF official MF Latarnia API
    fireEvent.change(searchInput, { target: { value: 'ksef' } });
    const ksefPreset = await screen.findByTestId('preset-preset-ksef-latarnia');
    expect(ksefPreset).toBeInTheDocument();

    // e-Doręczenia without Polish diacritics
    fireEvent.change(searchInput, { target: { value: 'edoreczenia' } });
    expect(await screen.findByTestId('preset-preset-http-edoreczenia')).toBeInTheDocument();

    // ePUAP
    fireEvent.change(searchInput, { target: { value: 'epuap' } });
    expect(await screen.findByTestId('preset-preset-rss-epuap')).toBeInTheDocument();

    // BLIK + online results
    fireEvent.change(searchInput, { target: { value: 'blik' } });
    const blikRssPreset = await screen.findByTestId('preset-preset-rss-blik');
    fireEvent.click(blikRssPreset);
    expect(screen.getByLabelText(/Nazwa wyświetlana/i)).toHaveValue('BLIK (Darmowy monitor RSS)');

    // Debounced online search fires and displays live result
    fireEvent.change(searchInput, { target: { value: 'Spotify' } });
    const onlineItem = await screen.findByTestId('online-online-sp-Spotify', {}, { timeout: 2500 });
    expect(bridge.searchOnlineCatalog).toHaveBeenCalledWith('Spotify');
    fireEvent.click(onlineItem);
    expect(screen.getByLabelText(/Nazwa wyświetlana/i)).toHaveValue('Spotify (Online Live)');
  });

  it('wyświetla sekcję Changelog i wersja, sprawdza aktualizacje z GitHub i pokazuje baner gotowej instalacji', async () => {
    installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    expect(screen.getByTestId('producer-credit')).toHaveTextContent('made by Misiek');
    fireEvent.click(screen.getByRole('button', { name: /Changelog i wersja/i }));

    expect(await screen.findByTestId('updates-changelog-panel')).toBeInTheDocument();
    expect(screen.getByTestId('current-app-version')).toHaveTextContent('v1.1.0');
    expect(screen.getByText(/Automatyczne aktualizacje z GitHub Releases/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-check-updates'));

    expect(await screen.findByTestId('update-ready-banner')).toBeInTheDocument();
    expect(screen.getByTestId('btn-install-update')).toBeInTheDocument();
    expect(screen.getByText(/Testowa nowa wersja z GitHub/i)).toBeInTheDocument();
  });

  it('pozwala prosto dodać stronę HTTPS (curl) np. ezt.lpr.com z progiem 2000 ms oraz czujkę Ping bez błędnych limitów', async () => {
    const { bridge } = installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /Dodaj usługę/i }));

    // Switch to tab 2: Prosty Ping / HTTPS (curl)
    fireEvent.click(await screen.findByTestId('modal-tab-simple-net'));
    expect(screen.getByTestId('simple-net-panel')).toBeInTheDocument();

    // Enter bare domain ezt.lpr.com and 2000 ms warning threshold
    const targetInput = screen.getByTestId('simple-target-input');
    fireEvent.change(targetInput, { target: { value: 'ezt.lpr.com' } });
    expect(screen.getByLabelText(/Nazwa wyświetlana/i)).toHaveValue('ezt.lpr.com');

    const warnInput = screen.getByLabelText(/Próg ostrzeżenia/i);
    fireEvent.change(warnInput, { target: { value: '2000' } });

    const submitButtons = screen.getAllByRole('button', { name: /Dodaj usługę/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(bridge.addService).toHaveBeenCalled();
    });

    const addedSvc = vi.mocked(bridge.addService).mock.calls[0][0];
    expect(addedSvc.providerType).toBe('http');
    expect(addedSvc.providerConfig.targetUrl).toBe('https://ezt.lpr.com');
    expect(addedSvc.threshold.mode).toBe('absolute');
    expect(addedSvc.threshold.warningValue).toBe(2000);
    expect(addedSvc.threshold.criticalValue).toBeGreaterThanOrEqual(2000);

    // Also test adding a simple Ping monitor
    fireEvent.click(screen.getByRole('button', { name: /Dodaj usługę/i }));
    fireEvent.click(await screen.findByTestId('modal-tab-simple-net'));
    fireEvent.click(screen.getByTestId('net-mode-ping'));
    fireEvent.change(screen.getByTestId('simple-target-input'), { target: { value: '8.8.8.8' } });
    const submitButtons2 = screen.getAllByRole('button', { name: /Dodaj usługę/i });
    fireEvent.click(submitButtons2[submitButtons2.length - 1]);

    await waitFor(() => {
      expect(bridge.addService).toHaveBeenCalledTimes(2);
    });
    const pingSvc = vi.mocked(bridge.addService).mock.calls[1][0];
    expect(pingSvc.providerType).toBe('ping');
    expect(pingSvc.providerConfig.pingHost).toBe('8.8.8.8');
    expect(pingSvc.threshold.mode).toBe('absolute');
    expect(pingSvc.threshold.warningValue).toBe(200);
  });

  it('nie zawiera płatnego logowania Downdetector (Client ID / Client Secret) i korzysta wyłącznie z darmowych API', async () => {
    expect(SERVICE_PRESETS.some((p) => p.providerType === 'downdetector-api')).toBe(false);

    installMockBridge();
    render(<App />);

    await screen.findByTestId('grid-canvas');
    fireEvent.click(screen.getByRole('button', { name: /Źródła i Kopia/i }));

    expect(await screen.findByText(/Darmowe źródła API & Kopia konfiguracji/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Client ID/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Client Secret/i)).not.toBeInTheDocument();
  });
});
