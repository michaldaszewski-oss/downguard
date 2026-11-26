import { DowndetectorApiConfig, ProviderSample, ServiceMonitor } from '../types';

export interface ProviderContext {
  downdetectorApi: DowndetectorApiConfig;
}

export interface ServiceProvider {
  fetchSample(service: ServiceMonitor, ctx: ProviderContext): Promise<ProviderSample>;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 10_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(init.headers);
    if (!headers.has('User-Agent')) {
      headers.set('User-Agent', 'DownGuard-Desktop/1.0 (+https://github.com/downguard)');
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json, application/atom+xml, application/rss+xml, text/xml;q=0.9, */*;q=0.5');
    }
    return await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonPath(data: unknown, dotPath: string): unknown {
  if (!dotPath) return undefined;
  const segments = dotPath.split('.').map((s) => s.trim()).filter(Boolean);
  let cursor: unknown = data;
  for (const seg of segments) {
    if (cursor === null || cursor === undefined) return undefined;
    if (Array.isArray(cursor)) {
      const idx = Number.parseInt(seg, 10);
      if (Number.isNaN(idx)) return undefined;
      cursor = cursor[idx];
    } else if (typeof cursor === 'object') {
      cursor = (cursor as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return cursor;
}
