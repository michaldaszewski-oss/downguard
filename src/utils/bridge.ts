import { ElectronBridgeAPI } from '@shared/types';

declare global {
  interface Window {
    downguard?: ElectronBridgeAPI;
  }
}

export function getBridge(): ElectronBridgeAPI {
  if (!window.downguard) {
    throw new Error('Brak mostu IPC Electron (window.downguard). Uruchom aplikację w Electron lub dostarcz mock w testach.');
  }
  return window.downguard;
}
