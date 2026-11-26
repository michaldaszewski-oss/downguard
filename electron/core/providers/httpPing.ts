import { ProviderSample, ServiceMonitor } from '../types';
import { fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

export function normalizeHttpTargetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export class HttpPingProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const rawUrl = service.providerConfig.targetUrl?.trim() ?? '';
    const targetUrl = normalizeHttpTargetUrl(rawUrl);
    if (!targetUrl) {
      throw new Error('Brak docelowego adresu URL dla monitora HTTPS / curl.');
    }

    const method = service.providerConfig.httpMethod === 'HEAD' ? 'HEAD' : 'GET';
    const expectedStatus = service.providerConfig.expectedStatus ?? 0;
    const timeoutMs = Math.max(1000, service.providerConfig.timeoutMs ?? 8000);
    const start = performance.now();

    let res = await fetchWithTimeout(targetUrl, { method, redirect: 'follow' }, timeoutMs);
    // Some servers reject HEAD with 405 Method Not Allowed — gracefully retry with GET
    if (method === 'HEAD' && res.status === 405) {
      res = await fetchWithTimeout(targetUrl, { method: 'GET', redirect: 'follow' }, timeoutMs);
    }
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));

    const statusMatches =
      expectedStatus === 0 ? res.status >= 200 && res.status < 400 : res.status === expectedStatus;

    const proto = targetUrl.startsWith('https://') ? 'HTTPS' : 'HTTP';

    if (!statusMatches) {
      const expectedLabel = expectedStatus === 0 ? '2xx/3xx' : String(expectedStatus);
      return {
        currentValue: Math.max(elapsedMs, service.threshold.criticalValue || 5000),
        baselineValue: 0,
        providerStatus: 'critical',
        message: `Nieoczekiwany kod ${proto} ${res.status} (oczekiwano ${expectedLabel}), czas ${elapsedMs} ms`,
        indicators: [{ name: `${proto} ${res.status}`, status: 'major_outage' }],
        checkedAt: new Date().toISOString(),
      };
    }

    return {
      currentValue: elapsedMs,
      baselineValue: 0,
      providerStatus: 'none',
      message: `${proto} ${res.status} OK — odpowiedź w ${elapsedMs} ms (${method})`,
      indicators: [{ name: `${proto} ${res.status} (${elapsedMs} ms)`, status: 'operational' }],
      checkedAt: new Date().toISOString(),
    };
  }
}
