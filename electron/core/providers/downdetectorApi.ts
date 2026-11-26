import { DowndetectorApiConfig, MetricPoint, ProviderSample, ServiceIndicator, ServiceMonitor } from '../types';
import { fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

interface TokenCacheEntry {
  key: string;
  token: string;
  expiresAtMs: number;
}

export class DowndetectorApiProvider implements ServiceProvider {
  private tokenCache: TokenCacheEntry | null = null;

  private getBaseUrl(cfg: DowndetectorApiConfig): string {
    return (cfg.baseUrl || 'https://downdetectorapi.com/v2').replace(/\/+$/, '');
  }

  async getAccessToken(cfg: DowndetectorApiConfig): Promise<string> {
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new Error('Brak poświadczeń Downdetector Enterprise API (Client ID / Client Secret). Uzupełnij je w Ustawieniach API.');
    }

    const baseUrl = this.getBaseUrl(cfg);
    const cacheKey = `${baseUrl}|${cfg.clientId}|${cfg.clientSecret}`;
    if (this.tokenCache && this.tokenCache.key === cacheKey && Date.now() < this.tokenCache.expiresAtMs) {
      return this.tokenCache.token;
    }

    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`, 'utf8').toString('base64');
    const res = await fetchWithTimeout(`${baseUrl}/tokens?grant_type=client_credentials`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(`Autoryzacja Downdetector API nieudana (HTTP ${res.status})`);
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      throw new Error('Odpowiedź Downdetector /tokens nie zawiera access_token.');
    }

    const ttlSec = Math.max(60, (data.expires_in ?? 3600) - 60);
    this.tokenCache = {
      key: cacheKey,
      token: data.access_token,
      expiresAtMs: Date.now() + ttlSec * 1000,
    };
    return data.access_token;
  }

  private async apiGet<T>(cfg: DowndetectorApiConfig, endpoint: string): Promise<T> {
    const token = await this.getAccessToken(cfg);
    const baseUrl = this.getBaseUrl(cfg);
    const res = await fetchWithTimeout(`${baseUrl}${endpoint}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (res.status === 429) {
      throw new Error('Przekroczono limit zapytań Downdetector API (HTTP 429). Zwiększ interwał odpytywania.');
    }
    if (!res.ok) {
      throw new Error(`Downdetector API zwróciło błąd HTTP ${res.status} dla ${endpoint}`);
    }
    return (await res.json()) as T;
  }

  async testConnection(cfg: DowndetectorApiConfig): Promise<{ ok: boolean; message: string }> {
    try {
      await this.apiGet<unknown>(cfg, '/ping');
      return { ok: true, message: 'Połączenie z Downdetector Enterprise API v2 działa poprawnie.' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async searchCompanies(
    cfg: DowndetectorApiConfig,
    query: string,
  ): Promise<Array<{ id: string; name: string; slug: string; site?: string }>> {
    const encoded = encodeURIComponent(query.trim());
    if (!encoded) return [];
    const data = await this.apiGet<unknown>(cfg, `/companies/search?name=${encoded}&page_size=20`);
    const items = Array.isArray(data)
      ? data
      : (data as { results?: unknown[]; data?: unknown[] })?.results ??
        (data as { data?: unknown[] })?.data ??
        [];

    return items
      .map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          id: String(rec.id ?? rec.company_id ?? ''),
          name: String(rec.name ?? rec.slug ?? 'Nieznana usługa'),
          slug: String(rec.slug ?? ''),
          site: rec.site ? String(rec.site) : undefined,
        };
      })
      .filter((c) => c.id.length > 0);
  }

  async fetchSample(service: ServiceMonitor, ctx: ProviderContext): Promise<ProviderSample> {
    const companyId = service.providerConfig.companyId?.trim();
    if (!companyId) {
      throw new Error('Brak parametru Company ID dla Downdetector Enterprise API.');
    }

    const [details, last15Raw, baselineRaw, statusRaw, indicatorsRaw] = await Promise.all([
      this.apiGet<Record<string, unknown>>(ctx.downdetectorApi, `/companies/${encodeURIComponent(companyId)}`).catch(
        () => ({}) as Record<string, unknown>,
      ),
      this.apiGet<unknown>(ctx.downdetectorApi, `/companies/${encodeURIComponent(companyId)}/last_15`),
      this.apiGet<unknown>(ctx.downdetectorApi, `/companies/${encodeURIComponent(companyId)}/baseline`).catch(() => null),
      this.apiGet<unknown>(ctx.downdetectorApi, `/companies/${encodeURIComponent(companyId)}/status`).catch(() => null),
      this.apiGet<unknown>(ctx.downdetectorApi, `/companies/${encodeURIComponent(companyId)}/indicators`).catch(() => null),
    ]);

    const currentValue = extractNumericValue(last15Raw, ['amount', 'count', 'value', 'reports', 'total']);

    let baselineValue = 0;
    const history: MetricPoint[] = [];

    if (Array.isArray(baselineRaw)) {
      for (const entry of baselineRaw) {
        const rec = entry as Record<string, unknown>;
        const val = Number(rec.value ?? rec.baseline ?? rec.amount ?? 0);
        const ts = String(rec.date ?? rec.timestamp ?? new Date().toISOString());
        const rep = Number(rec.reports ?? rec.current ?? 0);
        history.push({ timestamp: ts, value: rep || val, baseline: val });
      }
      if (history.length > 0) {
        baselineValue = history[history.length - 1].baseline;
        history[history.length - 1].value = currentValue;
      }
    } else if (baselineRaw && typeof baselineRaw === 'object') {
      baselineValue = extractNumericValue(baselineRaw, ['value', 'baseline', 'current', 'amount']);
    }

    if (baselineValue <= 0 && typeof details.baseline === 'number') {
      baselineValue = details.baseline;
    }

    const rawStatusStr = String(
      (statusRaw as Record<string, unknown>)?.status ??
        details.status ??
        'success',
    ).toLowerCase();

    const providerStatus = mapDowndetectorStatus(rawStatusStr);

    const indicators: ServiceIndicator[] = [];
    if (Array.isArray(indicatorsRaw)) {
      for (const item of indicatorsRaw.slice(0, 5)) {
        const rec = item as Record<string, unknown>;
        indicators.push({
          name: String(rec.name ?? rec.slug ?? 'Problem'),
          percentage: typeof rec.percentage === 'number' ? Math.round(rec.percentage) : undefined,
        });
      }
    }

    const statusDescMap: Record<ProviderSample['providerStatus'], string> = {
      none: 'Brak wykrytych problemów (Downdetector API)',
      minor: 'Podwyższona liczba zgłoszeń (Downdetector: warning)',
      major: 'Poważne problemy z usługą (Downdetector: major)',
      critical: 'Wykryta awaria na Downdetector (status: danger)',
    };

    return {
      currentValue,
      baselineValue: Number(baselineValue.toFixed(1)),
      providerStatus,
      message: statusDescMap[providerStatus],
      indicators,
      history: history.length > 0 ? history : undefined,
      checkedAt: new Date().toISOString(),
    };
  }
}

function extractNumericValue(input: unknown, candidateKeys: string[]): number {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (typeof input === 'string') {
    const parsed = Number.parseFloat(input);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (Array.isArray(input) && input.length > 0) {
    return extractNumericValue(input[input.length - 1], candidateKeys);
  }
  if (input && typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    for (const key of candidateKeys) {
      if (rec[key] !== undefined) {
        const val = Number(rec[key]);
        if (Number.isFinite(val)) return val;
      }
    }
  }
  return 0;
}

function mapDowndetectorStatus(status: string): ProviderSample['providerStatus'] {
  if (status === 'danger' || status === 'critical') return 'critical';
  if (status === 'major') return 'major';
  if (status === 'warning' || status === 'minor') return 'minor';
  return 'none';
}
