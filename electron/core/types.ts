export type ProviderType =
  | 'downdetector-api'
  | 'statuspage'
  | 'rss'
  | 'http'
  | 'ping'
  | 'custom-json'
  | 'simulator';

export type DowndetectorDomain =
  | 'downdetector.pl'
  | 'downdetector.com'
  | 'downdetector.de'
  | 'downdetector.co.uk'
  | 'downdetector.fr';

export type ServiceHealthStatus = 'unknown' | 'ok' | 'warning' | 'critical' | 'error';

export type ThresholdMode = 'absolute' | 'ratio' | 'both';

export interface ThresholdRule {
  mode: ThresholdMode;
  warningValue: number;
  criticalValue: number;
  warningRatio: number;
  criticalRatio: number;
  minReportsForRatio: number;
  hysteresisPolls: number;
  cooldownSec: number;
  alertOnProviderStatus: boolean;
}

export interface ProviderConfig {
  // Downdetector Enterprise API v2
  companyId?: string;
  // Statuspage v2
  statuspageUrl?: string;
  // RSS / Atom feed
  feedUrl?: string;
  windowHours?: number;
  keywordFilter?: string;
  // HTTP / HTTPS (curl-like) latency & uptime
  targetUrl?: string;
  httpMethod?: 'GET' | 'HEAD';
  expectedStatus?: number;
  timeoutMs?: number;
  // Network Ping (ICMP / TCP)
  pingHost?: string;
  pingMethod?: 'icmp' | 'tcp';
  pingPort?: number;
  // Custom JSON endpoint
  jsonUrl?: string;
  valuePath?: string;
  baselinePath?: string;
  customHeaders?: Record<string, string>;
  // Simulator
  simBaseLine?: number;
  simVolatility?: number;
  simScenario?: 'calm' | 'noisy' | 'wave' | 'outage';
}

export interface ServiceMonitor {
  id: string;
  name: string;
  category: string;
  providerType: ProviderType;
  enabled: boolean;
  muted: boolean;
  pollIntervalSec: number;
  unitLabel: string;
  downdetectorSlug?: string;
  downdetectorDomain?: DowndetectorDomain;
  providerConfig: ProviderConfig;
  threshold: ThresholdRule;
}

export interface MetricPoint {
  timestamp: string;
  value: number;
  baseline: number;
}

export interface ServiceIndicator {
  name: string;
  percentage?: number;
  status?: string;
}

export interface ProviderSample {
  currentValue: number;
  baselineValue: number;
  providerStatus: 'none' | 'minor' | 'major' | 'critical';
  message: string;
  indicators: ServiceIndicator[];
  history?: MetricPoint[];
  checkedAt: string;
}

export interface ServiceState {
  serviceId: string;
  status: ServiceHealthStatus;
  currentValue: number;
  baselineValue: number;
  ratio: number;
  providerStatus: 'none' | 'minor' | 'major' | 'critical';
  message: string;
  lastCheckedAt: string | null;
  lastChangedAt: string | null;
  lastError: string | null;
  indicators: ServiceIndicator[];
  history: MetricPoint[];
  consecutiveNormalPolls: number;
  activeAlertSeverity: 'none' | 'warning' | 'critical';
  lastAlertSentAt: number | null;
  triggeredReasons: string[];
}

export type AlertSeverity = 'warning' | 'critical' | 'recovery' | 'error';

export interface AlertEvent {
  id: string;
  serviceId: string;
  serviceName: string;
  severity: AlertSeverity;
  title: string;
  message: string;
  value: number;
  threshold: number;
  baseline: number;
  ratio: number;
  unitLabel: string;
  timestamp: string;
  acknowledged: boolean;
  source: 'auto' | 'test';
}

export type SoundPreset = 'sonar' | 'chime' | 'pulse' | 'siren' | 'subtle' | 'custom';

export interface SoundConfig {
  enabled: boolean;
  preset: SoundPreset;
  customAudioDataUrl: string | null;
  customAudioName: string | null;
  volume: number;
  repeatCount: number;
}

export interface QuietHoursConfig {
  enabled: boolean;
  start: string; // HH:mm
  end: string;   // HH:mm
  allowCriticalOverride: boolean;
}

export interface TrayConfig {
  minimizeToTray: boolean;
  closeToTray: boolean;
  dynamicColorIcon: boolean;
}

export interface NotificationConfig {
  enabled: boolean;
  desktopToast: boolean;
  inAppBanner: boolean;
  minSeverity: 'warning' | 'critical';
  notifyOnRecovery: boolean;
  notifyOnError: boolean;
  titleTemplate: string;
  bodyTemplate: string;
  sound: SoundConfig;
  quietHours: QuietHoursConfig;
  dndActive: boolean;
  tray: TrayConfig;
}

export interface ThemeColors {
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  bgHover: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  ok: string;
  warning: string;
  critical: string;
}

export type FontFamilyChoice = 'jakarta' | 'system' | 'jetbrains' | 'segoe' | 'georgia';
export type CardElevation = 'flat' | 'subtle' | 'elevated';
export type SpacingDensity = 'compact' | 'comfortable' | 'spacious';

export interface ThemeConfig {
  presetId: string;
  mode: 'dark' | 'light';
  colors: ThemeColors;
  typography: {
    fontFamily: FontFamilyChoice;
    baseFontSize: number;
    tabularNumbers: boolean;
  };
  shape: {
    borderRadius: number;
    cardElevation: CardElevation;
    borderWidth: number;
  };
  density: SpacingDensity;
  customCss: string;
}

export type ViewMode = 'grid' | 'list' | 'compact' | 'noc';
export type SidebarPosition = 'left' | 'right' | 'hidden';

export interface WidgetLayoutItem {
  order: number;
  colSpan: number; // out of 12 columns: 3, 4, 6, 8, 12
  rowSpan: number; // 1, 2, 3
  visible: boolean;
}

export interface LayoutConfig {
  viewMode: ViewMode;
  gridColumns: number;
  gridGap: number;
  sidebarPosition: SidebarPosition;
  sidebarCollapsed: boolean;
  panels: {
    showTopBar: boolean;
    showKpiRibbon: boolean;
    showAlertsDrawer: boolean;
    showStatusFooter: boolean;
  };
  cardElements: {
    showChart: boolean;
    showBaselineLine: boolean;
    showThresholdLine: boolean;
    showLimitBar: boolean;
    showIndicators: boolean;
    showProviderBadge: boolean;
    showLastChecked: boolean;
    showQuickActions: boolean;
    chartHeight: number;
  };
  widgets: Record<string, WidgetLayoutItem>;
}

export interface LayoutProfile {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  layout: LayoutConfig;
  theme: ThemeConfig;
}

export interface DowndetectorApiConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  defaultCountryDomain: DowndetectorDomain;
}

export interface UpdateConfig {
  repo: string; // e.g. "michaldaszewski-oss/downguard"
  autoCheck: boolean;
  autoDownload: boolean;
  autoInstall: boolean;
  checkIntervalHours: number;
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface UpdateAssetInfo {
  fileName: string;
  downloadUrl: string;
  sha256: string;
  size: number;
}

export interface UpdateManifest {
  version: string;
  tag: string;
  publishedAt: string;
  repo: string;
  releaseUrl: string;
  notes: string;
  assets: Record<string, UpdateAssetInfo>;
}

export interface ReleaseChangelogEntry {
  version: string;
  tag: string;
  date: string;
  title: string;
  body: string;
  url?: string;
  source: 'local' | 'github';
}

export interface UpdateStatusSnapshot {
  currentVersion: string;
  platformKey: string;
  isPackaged: boolean;
  repo: string;
  phase: UpdatePhase;
  availableVersion: string | null;
  releaseNotes: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  downloadPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadedFilePath: string | null;
  sha256Verified: boolean;
  lastCheckedAt: string | null;
  error: string | null;
  localChangelog: ReleaseChangelogEntry[];
  remoteReleases: ReleaseChangelogEntry[];
}

export interface AppConfig {
  version: number;
  services: ServiceMonitor[];
  notifications: NotificationConfig;
  downdetectorApi: DowndetectorApiConfig;
  updates: UpdateConfig;
  activeProfileId: string;
  profiles: LayoutProfile[];
  globalPollEnabled: boolean;
}

export interface ServicePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  providerType: ProviderType;
  unitLabel: string;
  downdetectorSlug?: string;
  downdetectorDomain?: DowndetectorDomain;
  providerConfig: ProviderConfig;
  threshold: ThresholdRule;
  pollIntervalSec: number;
}

export interface OnlineCatalogItem {
  id: string;
  name: string;
  category: string;
  description: string;
  sourceBadge: string;
  providerType: ProviderType;
  unitLabel: string;
  downdetectorSlug?: string;
  downdetectorDomain?: DowndetectorDomain;
  providerConfig: ProviderConfig;
  threshold: ThresholdRule;
  pollIntervalSec: number;
}

export interface DashboardSnapshot {
  config: AppConfig;
  states: Record<string, ServiceState>;
  alerts: AlertEvent[];
  engineRunning: boolean;
}

export interface ElectronBridgeAPI {
  getSnapshot: () => Promise<DashboardSnapshot>;
  saveConfig: (config: AppConfig) => Promise<AppConfig>;
  addService: (service: ServiceMonitor) => Promise<AppConfig>;
  updateService: (service: ServiceMonitor) => Promise<AppConfig>;
  deleteService: (serviceId: string) => Promise<AppConfig>;
  pollNow: (serviceId?: string) => Promise<Record<string, ServiceState>>;
  testServiceConnection: (service: ServiceMonitor) => Promise<{ ok: boolean; sample?: ProviderSample; error?: string }>;
  testDowndetectorApi: (apiConfig: DowndetectorApiConfig) => Promise<{ ok: boolean; message: string }>;
  searchDowndetectorCompanies: (query: string) => Promise<Array<{ id: string; name: string; slug: string; site?: string }>>;
  searchOnlineCatalog: (query: string) => Promise<OnlineCatalogItem[]>;
  injectSimulatorSpike: (serviceId: string, multiplier: number) => Promise<ServiceState | null>;
  clearSimulatorSpike: (serviceId: string) => Promise<ServiceState | null>;
  sendTestNotification: (severity?: 'warning' | 'critical') => Promise<AlertEvent>;
  acknowledgeAlert: (alertId: string) => Promise<AlertEvent[]>;
  clearAlerts: () => Promise<AlertEvent[]>;
  getPresets: () => Promise<ServicePreset[]>;
  openExternalUrl: (url: string) => Promise<void>;
  exportConfigJson: (payload: string, suggestedName: string) => Promise<{ saved: boolean; filePath?: string }>;
  importConfigJson: () => Promise<{ loaded: boolean; content?: string; filePath?: string }>;
  setPollingEnabled: (enabled: boolean) => Promise<boolean>;
  getUpdateStatus: () => Promise<UpdateStatusSnapshot>;
  checkForUpdates: () => Promise<UpdateStatusSnapshot>;
  downloadUpdate: () => Promise<UpdateStatusSnapshot>;
  installUpdateNow: () => Promise<{ started: boolean; message: string }>;
  onStateUpdated: (cb: (snapshot: DashboardSnapshot) => void) => () => void;
  onAlertFired: (cb: (alert: AlertEvent) => void) => () => void;
  onPlaySound: (cb: (alert: AlertEvent) => void) => () => void;
  onUpdateStatus: (cb: (status: UpdateStatusSnapshot) => void) => () => void;
}
