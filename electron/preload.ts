import { contextBridge, ipcRenderer } from 'electron';
import {
  AlertEvent,
  AppConfig,
  DashboardSnapshot,
  DowndetectorApiConfig,
  ElectronBridgeAPI,
  ServiceMonitor,
  UpdateStatusSnapshot,
} from './core/types';

const api: ElectronBridgeAPI = {
  getSnapshot: () => ipcRenderer.invoke('downguard:get-snapshot'),
  saveConfig: (config: AppConfig) => ipcRenderer.invoke('downguard:save-config', config),
  addService: (service: ServiceMonitor) => ipcRenderer.invoke('downguard:add-service', service),
  updateService: (service: ServiceMonitor) => ipcRenderer.invoke('downguard:update-service', service),
  deleteService: (serviceId: string) => ipcRenderer.invoke('downguard:delete-service', serviceId),
  pollNow: (serviceId?: string) => ipcRenderer.invoke('downguard:poll-now', serviceId),
  testServiceConnection: (service: ServiceMonitor) =>
    ipcRenderer.invoke('downguard:test-service', service),
  testDowndetectorApi: (apiConfig: DowndetectorApiConfig) =>
    ipcRenderer.invoke('downguard:test-dd-api', apiConfig),
  searchDowndetectorCompanies: (query: string) =>
    ipcRenderer.invoke('downguard:search-dd-companies', query),
  searchOnlineCatalog: (query: string) =>
    ipcRenderer.invoke('downguard:search-online', query),
  injectSimulatorSpike: (serviceId: string, multiplier: number) =>
    ipcRenderer.invoke('downguard:sim-spike', serviceId, multiplier),
  clearSimulatorSpike: (serviceId: string) =>
    ipcRenderer.invoke('downguard:sim-clear', serviceId),
  sendTestNotification: (severity?: 'warning' | 'critical') =>
    ipcRenderer.invoke('downguard:test-notification', severity),
  acknowledgeAlert: (alertId: string) => ipcRenderer.invoke('downguard:ack-alert', alertId),
  clearAlerts: () => ipcRenderer.invoke('downguard:clear-alerts'),
  getPresets: () => ipcRenderer.invoke('downguard:get-presets'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('downguard:open-external', url),
  exportConfigJson: (payload: string, suggestedName: string) =>
    ipcRenderer.invoke('downguard:export-json', payload, suggestedName),
  importConfigJson: () => ipcRenderer.invoke('downguard:import-json'),
  setPollingEnabled: (enabled: boolean) => ipcRenderer.invoke('downguard:set-polling', enabled),

  getUpdateStatus: () => ipcRenderer.invoke('downguard:update-status'),
  checkForUpdates: () => ipcRenderer.invoke('downguard:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('downguard:update-download'),
  installUpdateNow: () => ipcRenderer.invoke('downguard:update-install'),

  onStateUpdated: (cb: (snapshot: DashboardSnapshot) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: DashboardSnapshot) => cb(snapshot);
    ipcRenderer.on('downguard:state-updated', handler);
    return () => ipcRenderer.removeListener('downguard:state-updated', handler);
  },

  onAlertFired: (cb: (alert: AlertEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, alert: AlertEvent) => cb(alert);
    ipcRenderer.on('downguard:alert-fired', handler);
    return () => ipcRenderer.removeListener('downguard:alert-fired', handler);
  },

  onPlaySound: (cb: (alert: AlertEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, alert: AlertEvent) => cb(alert);
    ipcRenderer.on('downguard:play-sound', handler);
    return () => ipcRenderer.removeListener('downguard:play-sound', handler);
  },

  onUpdateStatus: (cb: (status: UpdateStatusSnapshot) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatusSnapshot) => cb(status);
    ipcRenderer.on('downguard:update-status-changed', handler);
    return () => ipcRenderer.removeListener('downguard:update-status-changed', handler);
  },
};

contextBridge.exposeInMainWorld('downguard', api);
