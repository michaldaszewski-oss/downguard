import { ProviderSample, ServiceMonitor } from '../types';
import { fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

export class HttpPingProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const targetUrl = service.providerConfig.targetUrl?.trim();
    if (!targetUrl) {
      throw new Error('Brak docelowego adresu URL dla monitora HTTP.');
    }

    const expectedStatus = service.providerConfig.expectedStatus ?? 200;
    const timeoutMs = Math.max(1000, service.providerConfig.timeoutMs ?? 8000);
    const start = performance.now();

    const res = await fetchWithTimeout(targetUrl, { method: 'GET', redirect: 'follow' }, timeoutMs);
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));

    const statusMatches =
      expectedStatus === 0 ? res.ok : res.status === expectedStatus;

    if (!statusMatches) {
      return {
        currentValue: Math.max(elapsedMs, service.threshold.criticalValue || 5000),
        baselineValue: 150,
        providerStatus: 'critical',
        message: `Nieoczekiwany kod HTTP ${res.status} (oczekiwano ${expectedStatus}), czas ${elapsedMs} ms`,
        indicators: [{ name: `HTTP ${res.status}`, status: 'major_outage' }],
        checkedAt: new Date().toISOString(),
      };
    }

    return {
      currentValue: elapsedMs,
      baselineValue: 150,
      providerStatus: 'none',
      message: `HTTP ${res.status} OK — odpowiedź w ${elapsedMs} ms`,
      indicators: [{ name: `HTTP ${res.status} (${elapsedMs} ms)`, status: 'operational' }],
      checkedAt: new Date().toISOString(),
    };
  }
}
