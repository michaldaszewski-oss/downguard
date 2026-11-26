import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Filter, Plus, RotateCw, Search, X } from 'lucide-react';
import { createDefaultConfig, createDefaultLayout } from '@shared/catalog';
import {
  AlertEvent,
  AppConfig,
  DashboardSnapshot,
  LayoutProfile,
  ServiceHealthStatus,
  ServiceMonitor,
  ServicePreset,
  UpdateStatusSnapshot,
  ViewMode,
  WidgetLayoutItem,
} from '@shared/types';
import { AlertsPanel } from './components/AlertsPanel';
import { ApiSettings } from './components/ApiSettings';
import { GridCanvas } from './components/GridCanvas';
import { KpiRibbon } from './components/KpiRibbon';
import { LayoutThemeStudio } from './components/LayoutThemeStudio';
import { NotificationSettings } from './components/NotificationSettings';
import { ServiceModal } from './components/ServiceModal';
import { AppPage, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { UpdatesChangelogPanel } from './components/UpdatesChangelogPanel';
import { getBridge } from './utils/bridge';
import { ALERT_SEVERITY_LABELS, formatTimeShort } from './utils/formatters';
import { soundEngine } from './utils/soundEngine';
import { applyThemeToDocument } from './utils/themeApplier';

export const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [presets, setPresets] = useState<ServicePreset[]>([]);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusSnapshot | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [editMode, setEditMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ServiceHealthStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceMonitor | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toasts, setToasts] = useState<AlertEvent[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const configRef = useRef<AppConfig | null>(null);

  const showNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    const bridge = getBridge();
    let mounted = true;

    void Promise.all([
      bridge.getSnapshot(),
      bridge.getPresets(),
      bridge.getUpdateStatus(),
    ]).then(([snap, presetList, updStatus]) => {
      if (!mounted) return;
      configRef.current = snap.config;
      setSnapshot(snap);
      setPresets(presetList);
      setUpdateStatus(updStatus);
    });

    const offState = bridge.onStateUpdated((nextSnap) => {
      configRef.current = nextSnap.config;
      setSnapshot(nextSnap);
    });

    const offAlert = bridge.onAlertFired((alert) => {
      const cfg = configRef.current;
      if (cfg && !cfg.notifications.inAppBanner) return;
      setToasts((prev) => [alert, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== alert.id));
      }, 8500);
    });

    const offSound = bridge.onPlaySound(() => {
      const cfg = configRef.current;
      if (cfg?.notifications.sound.enabled) {
        void soundEngine.play(cfg.notifications.sound);
      }
    });

    const offUpdate = bridge.onUpdateStatus((nextUpd) => {
      setUpdateStatus(nextUpd);
      if (nextUpd.phase === 'downloaded') {
        setUpdateBannerDismissed(false);
      }
    });

    return () => {
      mounted = false;
      offState();
      offAlert();
      offSound();
      offUpdate();
    };
  }, []);

  const config = snapshot?.config ?? null;
  const activeProfile = useMemo<LayoutProfile | null>(() => {
    if (!config || config.profiles.length === 0) return null;
    return config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];
  }, [config]);

  useEffect(() => {
    if (activeProfile) {
      applyThemeToDocument(activeProfile.theme, activeProfile.layout.gridGap);
    }
  }, [activeProfile]);

  const persistConfig = useCallback(async (nextConfig: AppConfig) => {
    configRef.current = nextConfig;
    setSnapshot((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    await getBridge().saveConfig(nextConfig);
  }, []);

  const updateActiveProfile = useCallback(
    (updater: (profile: LayoutProfile) => LayoutProfile) => {
      if (!config || !activeProfile) return;
      const nextProfiles = config.profiles.map((p) =>
        p.id === activeProfile.id ? updater(p) : p,
      );
      void persistConfig({ ...config, profiles: nextProfiles });
    },
    [config, activeProfile, persistConfig],
  );

  const filteredServices = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.config.services.filter((svc) => {
      if (q) {
        const matchName = svc.name.toLowerCase().includes(q);
        const matchCat = svc.category.toLowerCase().includes(q);
        const matchSlug = (svc.downdetectorSlug ?? '').toLowerCase().includes(q);
        if (!matchName && !matchCat && !matchSlug) return false;
      }
      if (statusFilter !== 'all') {
        const st = snapshot.states[svc.id]?.status ?? 'unknown';
        if (st !== statusFilter) return false;
      }
      return true;
    });
  }, [snapshot, searchQuery, statusFilter]);

  if (!snapshot || !config || !activeProfile) {
    return (
      <div className="app-shell" style={{ display: 'grid', placeItems: 'center' }}>
        <span className="text-muted">Uruchamianie silnika monitoringu DownGuard...</span>
      </div>
    );
  }

  const unreadAlerts = snapshot.alerts.filter((a) => !a.acknowledged).length;
  const criticalCount = Object.values(snapshot.states).filter((s) => s.status === 'critical').length;
  const warningCount = Object.values(snapshot.states).filter(
    (s) => s.status === 'warning' || s.status === 'error',
  ).length;

  const handleSaveService = async (svc: ServiceMonitor) => {
    const exists = config.services.some((s) => s.id === svc.id);
    if (exists) {
      await getBridge().updateService(svc);
      showNotice(`Zapisano zmiany usługi „${svc.name}”.`);
    } else {
      await getBridge().addService(svc);
      showNotice(`Dodano usługę „${svc.name}” do monitoringu.`);
    }
  };

  const handleDeleteService = async (id: string) => {
    await getBridge().deleteService(id);
    showNotice('Usunięto usługę z listy monitorowania.');
  };

  const handleToggleMute = async (svc: ServiceMonitor) => {
    await getBridge().updateService({ ...svc, muted: !svc.muted });
  };

  const handlePollAll = async () => {
    setIsRefreshing(true);
    try {
      await getBridge().pollNow();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreateProfile = (name: string, duplicateFrom?: LayoutProfile) => {
    const base = duplicateFrom ? structuredClone(duplicateFrom) : structuredClone(activeProfile);
    const created: LayoutProfile = {
      ...base,
      id: `profile-${Date.now()}`,
      name,
      description: 'Profil użytkownika',
      createdAt: new Date().toISOString(),
    };
    void persistConfig({
      ...config,
      activeProfileId: created.id,
      profiles: [...config.profiles, created],
    });
    showNotice(`Utworzono i aktywowano profil „${name}”.`);
  };

  const handleDeleteProfile = (id: string) => {
    if (config.profiles.length <= 1) return;
    const remaining = config.profiles.filter((p) => p.id !== id);
    const nextActive = config.activeProfileId === id ? remaining[0].id : config.activeProfileId;
    void persistConfig({
      ...config,
      activeProfileId: nextActive,
      profiles: remaining,
    });
  };

  const handleExportProfile = async (profile: LayoutProfile) => {
    const payload = JSON.stringify({ kind: 'downguard-profile', version: 1, profile }, null, 2);
    const safeName = profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const res = await getBridge().exportConfigJson(payload, `downguard-profile-${safeName}.json`);
    if (res.saved) {
      showNotice(`Wyeksportowano profil do ${res.filePath}`);
    }
  };

  const handleImportProfile = async () => {
    const res = await getBridge().importConfigJson();
    if (!res.loaded || !res.content) return;
    try {
      const parsed = JSON.parse(res.content) as { kind?: string; profile?: LayoutProfile };
      const imported: LayoutProfile | null =
        parsed.kind === 'downguard-profile' && parsed.profile
          ? parsed.profile
          : (parsed as unknown as LayoutProfile).layout && (parsed as unknown as LayoutProfile).theme
            ? (parsed as unknown as LayoutProfile)
            : null;
      if (!imported) {
        showNotice('Nieprawidłowy plik profilu JSON.');
        return;
      }
      const nextProf: LayoutProfile = {
        ...imported,
        id: `profile-import-${Date.now()}`,
        name: imported.name || 'Zaimportowany profil',
      };
      await persistConfig({
        ...config,
        activeProfileId: nextProf.id,
        profiles: [...config.profiles, nextProf],
      });
      showNotice(`Zaimportowano profil „${nextProf.name}”.`);
    } catch {
      showNotice('Błąd parsowania pliku JSON.');
    }
  };

  const handleExportFullConfig = async () => {
    const payload = JSON.stringify(config, null, 2);
    const res = await getBridge().exportConfigJson(payload, 'downguard-config-backup.json');
    if (res.saved) {
      showNotice(`Zapisano pełną kopię konfiguracji: ${res.filePath}`);
    }
  };

  const handleImportFullConfig = async () => {
    const res = await getBridge().importConfigJson();
    if (!res.loaded || !res.content) return;
    try {
      const parsed = JSON.parse(res.content) as AppConfig;
      if (!Array.isArray(parsed.services)) {
        showNotice('Plik nie zawiera poprawnej konfiguracji DownGuard.');
        return;
      }
      await persistConfig(parsed);
      showNotice('Zaimportowano pełną konfigurację aplikacji.');
    } catch {
      showNotice('Nie udało się odczytać pliku konfiguracji JSON.');
    }
  };

  const handleResetAllConfig = async () => {
    await persistConfig(createDefaultConfig());
    showNotice('Przywrócono domyślne ustawienia fabryczne.');
  };

  const handleResetGridLayout = () => {
    const serviceIds = config.services.map((s) => s.id);
    const freshLayout = createDefaultLayout(serviceIds, activeProfile.layout.viewMode === 'noc' ? 4 : 6);
    updateActiveProfile((p) => ({
      ...p,
      layout: {
        ...p.layout,
        widgets: freshLayout.widgets,
      },
    }));
    showNotice('Zresetowano kolejność i szerokości kart na pulpicie.');
  };

  const handleSendTestAlert = async (severity: 'warning' | 'critical' = 'critical') => {
    await getBridge().sendTestNotification(severity);
    showNotice('Wysłano testowe powiadomienie systemowe.');
  };

  const handleExportAlerts = async () => {
    const payload = JSON.stringify(snapshot.alerts, null, 2);
    const res = await getBridge().exportConfigJson(payload, 'downguard-alerts.json');
    if (res.saved) {
      showNotice(`Wyeksportowano historię alertów: ${res.filePath}`);
    }
  };

  return (
    <div className="app-shell">
      {activeProfile.layout.panels.showTopBar && (
        <TopBar
          profiles={config.profiles}
          activeProfileId={activeProfile.id}
          viewMode={activeProfile.layout.viewMode}
          editMode={editMode}
          pollingEnabled={config.globalPollEnabled}
          dndActive={config.notifications.dndActive}
          isRefreshing={isRefreshing}
          onSelectProfile={(id) => void persistConfig({ ...config, activeProfileId: id })}
          onChangeViewMode={(viewMode: ViewMode) =>
            updateActiveProfile((p) => ({ ...p, layout: { ...p.layout, viewMode } }))
          }
          onToggleEditMode={() => {
            setActivePage('dashboard');
            setEditMode((v) => !v);
          }}
          onPollAll={() => void handlePollAll()}
          onTogglePolling={() => void getBridge().setPollingEnabled(!config.globalPollEnabled)}
          onToggleDnd={() =>
            void persistConfig({
              ...config,
              notifications: {
                ...config.notifications,
                dndActive: !config.notifications.dndActive,
              },
            })
          }
          onOpenAddModal={() => {
            setEditingService(null);
            setModalOpen(true);
          }}
        />
      )}

      <div
        className={`app-body ${activeProfile.layout.sidebarPosition === 'right' ? 'sidebar-right' : ''}`}
      >
        {activeProfile.layout.sidebarPosition !== 'hidden' && (
          <Sidebar
            activePage={activePage}
            collapsed={activeProfile.layout.sidebarCollapsed}
            unreadAlerts={unreadAlerts}
            criticalCount={criticalCount}
            hasAvailableUpdate={
              updateStatus?.phase === 'available' || updateStatus?.phase === 'downloaded'
            }
            alertsDrawerOpen={activeProfile.layout.panels.showAlertsDrawer}
            onNavigate={(page) => setActivePage(page)}
            onToggleCollapse={() =>
              updateActiveProfile((p) => ({
                ...p,
                layout: { ...p.layout, sidebarCollapsed: !p.layout.sidebarCollapsed },
              }))
            }
            onToggleAlertsDrawer={() =>
              updateActiveProfile((p) => ({
                ...p,
                layout: {
                  ...p.layout,
                  panels: {
                    ...p.layout.panels,
                    showAlertsDrawer: !p.layout.panels.showAlertsDrawer,
                  },
                },
              }))
            }
            onSendTestNotification={() => void handleSendTestAlert('warning')}
          />
        )}

        <main className="workspace">
          <div className="workspace-scroll">
            {activeProfile.layout.sidebarPosition === 'hidden' && (
              <div className="toolbar-row">
                {(
                  [
                    ['dashboard', 'Pulpit'],
                    ['alerts', `Alerty (${unreadAlerts})`],
                    ['studio', 'Wygląd i Layout'],
                    ['notifications', 'Powiadomienia'],
                    ['api', 'API & Kopia'],
                    ['updates', 'Changelog i wersja'],
                  ] as Array<[AppPage, string]>
                ).map(([page, label]) => (
                  <button
                    key={page}
                    type="button"
                    className={`btn btn-sm ${activePage === page ? 'btn-active' : ''}`}
                    onClick={() => setActivePage(page)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {updateStatus?.phase === 'downloaded' && !updateBannerDismissed && (
              <div
                className="edit-layout-banner"
                style={{ borderColor: 'var(--status-ok)', background: 'var(--status-ok-soft)' }}
                data-testid="update-ready-banner"
              >
                <span>
                  <strong style={{ color: 'var(--status-ok)' }}>
                    Aktualizacja DownGuard v{updateStatus.availableVersion} gotowa!
                  </strong>{' '}
                  Paczka została pobrana i zweryfikowana (SHA-256).
                </span>
                <div className="toolbar-row">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActivePage('updates')}
                  >
                    Zobacz zmiany
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={async () => {
                      const res = await getBridge().installUpdateNow();
                      if (!res.started) showNotice(res.message);
                    }}
                  >
                    <RotateCw size={13} /> Zainstaluj i uruchom ponownie
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setUpdateBannerDismissed(true)}
                  >
                    Później
                  </button>
                </div>
              </div>
            )}

            {statusNotice && (
              <div className="info-banner" role="status" style={{ borderColor: 'var(--accent)' }}>
                {statusNotice}
              </div>
            )}

            {activePage === 'dashboard' && (
              <>
                {activeProfile.layout.panels.showKpiRibbon && (
                  <KpiRibbon
                    services={config.services}
                    states={snapshot.states}
                    unreadAlerts={unreadAlerts}
                  />
                )}

                {editMode && (
                  <div className="edit-layout-banner" data-testid="edit-layout-banner">
                    <span>
                      <strong>Tryb edycji układu aktywny:</strong> przeciągaj karty myszą, aby zmienić ich
                      kolejność, klikaj przyciski szerokości (<code>1/4</code>–<code>100%</code>) lub chwyć
                      prawy dolny narożnik karty.
                    </span>
                    <div className="toolbar-row">
                      <button type="button" className="btn btn-sm" onClick={handleResetGridLayout}>
                        Resetuj siatkę
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setEditMode(false)}
                      >
                        <Check size={13} /> Gotowe
                      </button>
                    </div>
                  </div>
                )}

                <div className="page-header">
                  <div className="toolbar-row">
                    <div className="search-wrap">
                      <Search size={14} />
                      <input
                        type="text"
                        className="search-input"
                        placeholder="Filtruj usługi po nazwie lub kategorii..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>

                    <div className="segmented" role="group" aria-label="Filtr statusu">
                      {(
                        [
                          ['all', 'Wszystkie'],
                          ['ok', 'OK'],
                          ['warning', 'Ostrzeżenia'],
                          ['critical', 'Alarmy'],
                        ] as Array<['all' | ServiceHealthStatus, string]>
                      ).map(([st, label]) => (
                        <button
                          key={st}
                          type="button"
                          className={statusFilter === st ? 'active' : ''}
                          onClick={() => setStatusFilter(st)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="toolbar-row" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    <Filter size={13} /> Wyświetlono {filteredServices.length} z {config.services.length} usług
                  </div>
                </div>

                {filteredServices.length === 0 ? (
                  <div className="empty-state">
                    <strong>Brak usług do wyświetlenia</strong>
                    <span className="text-muted">
                      Zmień kryteria filtrowania lub dodaj nową usługę z katalogu Downdetector / Statuspage.
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setEditingService(null);
                        setModalOpen(true);
                      }}
                    >
                      <Plus size={14} /> Dodaj usługę
                    </button>
                  </div>
                ) : (
                  <GridCanvas
                    services={filteredServices}
                    states={snapshot.states}
                    layout={activeProfile.layout}
                    editMode={editMode}
                    onUpdateWidgets={(widgets: Record<string, WidgetLayoutItem>) =>
                      updateActiveProfile((p) => ({
                        ...p,
                        layout: { ...p.layout, widgets },
                      }))
                    }
                    onPoll={(id) => void getBridge().pollNow(id)}
                    onEdit={(svc) => {
                      setEditingService(svc);
                      setModalOpen(true);
                    }}
                    onDelete={(id) => void handleDeleteService(id)}
                    onToggleMute={(svc) => void handleToggleMute(svc)}
                    onOpenExternal={(url) => void getBridge().openExternalUrl(url)}
                    onInjectSpike={(id) => void getBridge().injectSimulatorSpike(id, 8)}
                    onClearSpike={(id) => void getBridge().clearSimulatorSpike(id)}
                  />
                )}
              </>
            )}

            {activePage === 'alerts' && (
              <AlertsPanel
                alerts={snapshot.alerts}
                onAcknowledge={(id) => void getBridge().acknowledgeAlert(id)}
                onClearAll={() => void getBridge().clearAlerts()}
                onExportAlerts={() => void handleExportAlerts()}
              />
            )}

            {activePage === 'studio' && (
              <LayoutThemeStudio
                profiles={config.profiles}
                activeProfile={activeProfile}
                serviceIds={config.services.map((s) => s.id)}
                onSelectProfile={(id) => void persistConfig({ ...config, activeProfileId: id })}
                onUpdateActiveProfile={updateActiveProfile}
                onCreateProfile={handleCreateProfile}
                onDeleteProfile={handleDeleteProfile}
                onExportProfile={handleExportProfile}
                onImportProfile={handleImportProfile}
                onResetGridLayout={handleResetGridLayout}
              />
            )}

            {activePage === 'notifications' && (
              <NotificationSettings
                config={config.notifications}
                onChange={(notifications) => void persistConfig({ ...config, notifications })}
                onSendTestNotification={handleSendTestAlert}
              />
            )}

            {activePage === 'api' && (
              <ApiSettings
                apiConfig={config.downdetectorApi}
                onChangeApiConfig={(downdetectorApi) =>
                  void persistConfig({ ...config, downdetectorApi })
                }
                onTestApi={(cfg) => getBridge().testDowndetectorApi(cfg)}
                onSearchCompanies={(q) => getBridge().searchDowndetectorCompanies(q)}
                onQuickAddCompany={handleSaveService}
                onExportFullConfig={handleExportFullConfig}
                onImportFullConfig={handleImportFullConfig}
                onResetAllConfig={handleResetAllConfig}
              />
            )}

            {activePage === 'updates' && (
              <UpdatesChangelogPanel
                updateConfig={config.updates}
                status={updateStatus}
                onChangeUpdateConfig={(updates) => void persistConfig({ ...config, updates })}
                onCheckNow={async () => {
                  const st = await getBridge().checkForUpdates();
                  setUpdateStatus(st);
                  if (st.phase === 'up-to-date') {
                    showNotice(`Masz najnowszą wersję DownGuard v${st.currentVersion}.`);
                  }
                }}
                onDownloadNow={async () => {
                  const st = await getBridge().downloadUpdate();
                  setUpdateStatus(st);
                }}
                onInstallNow={async () => {
                  const res = await getBridge().installUpdateNow();
                  showNotice(res.message);
                }}
                onOpenExternal={(url) => void getBridge().openExternalUrl(url)}
              />
            )}
          </div>
        </main>

        {activeProfile.layout.panels.showAlertsDrawer && (
          <aside className="alerts-drawer" aria-label="Ostatnie alerty">
            <div className="alerts-drawer-header">
              <strong style={{ fontSize: '0.88rem' }}>Ostatnie alerty ({snapshot.alerts.length})</strong>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                onClick={() =>
                  updateActiveProfile((p) => ({
                    ...p,
                    layout: {
                      ...p.layout,
                      panels: { ...p.layout.panels, showAlertsDrawer: false },
                    },
                  }))
                }
                aria-label="Zamknij panel alertów"
              >
                <X size={15} />
              </button>
            </div>
            <div className="alerts-drawer-list">
              {snapshot.alerts.length === 0 ? (
                <span className="text-muted" style={{ fontSize: '0.8rem', padding: 12 }}>
                  Brak zarejestrowanych zdarzeń.
                </span>
              ) : (
                snapshot.alerts.slice(0, 25).map((a) => (
                  <div key={a.id} className={`alert-row severity-${a.severity} ${a.acknowledged ? 'acked' : ''}`}>
                    <div className="alert-row-top">
                      <strong style={{ fontSize: '0.8rem' }}>{a.serviceName}</strong>
                      <span className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {formatTimeShort(a.timestamp)}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{a.message}</span>
                    {!a.acknowledged && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ alignSelf: 'flex-start', marginTop: 4 }}
                        onClick={() => void getBridge().acknowledgeAlert(a.id)}
                      >
                        <Check size={12} /> Potwierdź
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {activeProfile.layout.panels.showStatusFooter && (
        <footer className="status-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              className={`status-dot ${
                !snapshot.engineRunning
                  ? 'paused'
                  : criticalCount > 0
                    ? 'critical'
                    : warningCount > 0
                      ? 'warning'
                      : ''
              }`}
            />
            <span>
              {snapshot.engineRunning ? 'Monitoring aktywny' : 'Monitoring wstrzymany'} · Profil:{' '}
              <strong>{activeProfile.name}</strong>
              {config.notifications.dndActive ? ' · Tryb DND aktywny' : ''}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span data-testid="producer-credit" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              made by Misiek
            </span>
            <span>·</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm mono"
              style={{ padding: '2px 6px', fontSize: '0.75rem' }}
              onClick={() => setActivePage('updates')}
              title="Otwórz Changelog i informacje o wersji"
            >
              DownGuard v{updateStatus?.currentVersion ?? '1.1.1'} · Usługi: {config.services.length} ·
              Niepotwierdzone alerty: {unreadAlerts}
            </button>
          </div>
        </footer>
      )}

      {/* In-app alert banners */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="region" aria-label="Aktywne powiadomienia">
          {toasts.map((t) => (
            <div key={t.id} className={`toast-item severity-${t.severity}`}>
              <div className="toast-head">
                <span>{t.title}</span>
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                  aria-label="Zamknij powiadomienie"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="toast-body">{t.message}</div>
              <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {ALERT_SEVERITY_LABELS[t.severity]} · {formatTimeShort(t.timestamp)}
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <ServiceModal
          initialService={editingService}
          presets={presets}
          defaultDomain={config.downdetectorApi.defaultCountryDomain}
          hasDowndetectorApi={Boolean(
            config.downdetectorApi.clientId && config.downdetectorApi.clientSecret,
          )}
          onClose={() => setModalOpen(false)}
          onSave={handleSaveService}
          onTestConnection={(svc) => getBridge().testServiceConnection(svc)}
          onSearchOnlineCatalog={(q) => getBridge().searchOnlineCatalog(q)}
        />
      )}
    </div>
  );
};
