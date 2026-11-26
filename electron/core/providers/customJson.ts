import { ProviderSample, ServiceIndicator, ServiceMonitor } from '../types';
import { extractJsonPath, fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

export class CustomJsonProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const url = service.providerConfig.jsonUrl?.trim();
    const valuePath = service.providerConfig.valuePath?.trim();
    if (!url || !valuePath) {
      throw new Error('Wymagany jest adres JSON URL oraz ścieżka pola wartości (np. data.reports).');
    }

    const res = await fetchWithTimeout(
      url,
      {
        headers: service.providerConfig.customHeaders ?? {},
      },
      10_000,
    );

    if (!res.ok) {
      throw new Error(`Endpoint JSON zwrócił HTTP ${res.status}`);
    }

    const payload = (await res.json()) as unknown;
    const rawVal = extractJsonPath(payload, valuePath);

    // Support string status enums (e.g. KSeF Latarnia API: {"status":"AVAILABLE"|"MAINTENANCE"|"FAILURE"|"TOTAL_FAILURE"})
    if (typeof rawVal === 'string') {
      const normalized = rawVal.trim().toUpperCase();
      let currentValue = 0;
      let providerStatus: ProviderSample['providerStatus'] = 'none';
      let statusMsg = `Status JSON (${valuePath}): ${rawVal}`;

      if (['AVAILABLE', 'OK', 'UP', 'OPERATIONAL', 'HEALTHY', 'ONLINE', 'NONE'].includes(normalized)) {
        currentValue = 0;
        providerStatus = 'none';
        statusMsg = `System dostępny (${rawVal})`;
      } else if (['MAINTENANCE', 'DEGRADED', 'WARNING', 'MINOR', 'PARTIAL'].includes(normalized)) {
        currentValue = 1;
        providerStatus = 'minor';
        statusMsg = `Prace serwisowe / ograniczenia (${rawVal})`;
      } else {
        currentValue = 3;
        providerStatus = 'critical';
        statusMsg = `Wykryta awaria systemu (${rawVal})`;
      }

      const indicators: ServiceIndicator[] = [{ name: `${valuePath}: ${rawVal}`, status: providerStatus }];

      // If this is the official Polish MF KSeF Latarnia endpoint, also fetch /messages when available
      if (url.includes('api-latarnia.ksef.mf.gov.pl/status')) {
        try {
          const msgUrl = url.replace(/\/status\/?$/, '/messages');
          const msgRes = await fetchWithTimeout(msgUrl, {}, 5000);
          if (msgRes.ok) {
            const messages = (await msgRes.json()) as Array<{ title?: string; text?: string; category?: string }>;
            if (Array.isArray(messages) && messages.length > 0) {
              for (const m of messages.slice(0, 3)) {
                indicators.push({
                  name: m.title || m.text || 'Komunikat MF KSeF',
                  status: m.category || 'info',
                });
              }
            }
          }
        } catch {
          // optional enrichment
        }
      }

      return {
        currentValue,
        baselineValue: 0,
        providerStatus,
        message: statusMsg,
        indicators,
        checkedAt: new Date().toISOString(),
      };
    }

    const currentValue = Number(rawVal);
    if (!Number.isFinite(currentValue)) {
      throw new Error(`Ścieżka "${valuePath}" nie zawiera poprawnej liczby ani statusu (otrzymano: ${String(rawVal)}).`);
    }

    let baselineValue = 0;
    if (service.providerConfig.baselinePath?.trim()) {
      const rawBase = extractJsonPath(payload, service.providerConfig.baselinePath.trim());
      const parsedBase = Number(rawBase);
      if (Number.isFinite(parsedBase)) {
        baselineValue = parsedBase;
      }
    }

    return {
      currentValue,
      baselineValue,
      providerStatus: 'none',
      message: `Odczytano ${currentValue} ${service.unitLabel} ze ścieżki ${valuePath}`,
      indicators: [{ name: `${valuePath}: ${currentValue}`, status: 'json' }],
      checkedAt: new Date().toISOString(),
    };
  }
}
