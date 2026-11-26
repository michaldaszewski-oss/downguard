import http from 'node:http';
import { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLD_HTTP,
  DEFAULT_THRESHOLD_PING,
  DEFAULT_THRESHOLD_REPORTS,
  DEFAULT_THRESHOLD_STATUSPAGE,
  createDefaultNotifications,
} from '../../electron/core/catalog';
import { evaluateSample } from '../../electron/core/evaluator';
import { CustomJsonProvider } from '../../electron/core/providers/customJson';
import { DowndetectorApiProvider } from '../../electron/core/providers/downdetectorApi';
import { HttpPingProvider, normalizeHttpTargetUrl } from '../../electron/core/providers/httpPing';
import { extractPingTarget, parsePingLatencyMs, PingProvider } from '../../electron/core/providers/ping';
import { RssFeedProvider } from '../../electron/core/providers/rssFeed';
import { SimulatorProvider } from '../../electron/core/providers/simulator';
import { StatuspageProvider } from '../../electron/core/providers/statuspage';
import { ServiceMonitor } from '../../electron/core/types';

let server: http.Server;
let baseUrl: string;
let tokenCalls = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    // Mock Downdetector Enterprise API v2
    if (url.pathname === '/dd/v2/tokens' && req.method === 'POST') {
      tokenCalls += 1;
      const auth = req.headers.authorization || '';
      const expected = `Basic ${Buffer.from('test-client:test-secret').toString('base64')}`;
      if (auth !== expected) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock-jwt-token', expires_in: 3600, token_type: 'Bearer' }));
      return;
    }

    if (url.pathname.startsWith('/dd/v2/')) {
      if (req.headers.authorization !== 'Bearer mock-jwt-token') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'forbidden' }));
        return;
      }
      if (url.pathname === '/dd/v2/ping') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (url.pathname === '/dd/v2/companies/search') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: 42, name: 'Orange Polska', slug: 'orange', site: 'downdetector.pl' }]));
        return;
      }
      if (url.pathname === '/dd/v2/companies/42') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 42, name: 'Orange Polska', status: 'danger', baseline: 22 }));
        return;
      }
      if (url.pathname === '/dd/v2/companies/42/last_15') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ amount: 312 }));
        return;
      }
      if (url.pathname === '/dd/v2/companies/42/baseline') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            { date: '2026-11-26T11:45:00Z', value: 20, reports: 24 },
            { date: '2026-11-26T12:00:00Z', value: 22, reports: 312 },
          ]),
        );
        return;
      }
      if (url.pathname === '/dd/v2/companies/42/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'danger' }));
        return;
      }
      if (url.pathname === '/dd/v2/companies/42/indicators') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ name: 'Brak sygnału', percentage: 64 }, { name: 'Internet', percentage: 36 }]));
        return;
      }
    }

    // Mock Statuspage v2
    if (url.pathname === '/statuspage/summary.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: { indicator: 'major', description: 'Partial System Outage' },
          components: [
            { id: 'grp-asia', name: 'Asia', group: true, status: 'partial_outage' },
            { name: 'API Gateway', status: 'major_outage' },
            { name: 'Dashboard', status: 'operational' },
            { name: 'Ahmedabad, India - (AMD)', status: 'partial_outage', group_id: 'grp-asia' },
            { name: 'Tahiti, French Polynesia - (PPT)', status: 'partial_outage' },
            { name: 'Edge POP WAW', status: 'under_maintenance' },
          ],
          incidents: [{ name: 'Elevated EU API errors', status: 'investigating', impact: 'major' }],
        }),
      );
      return;
    }

    if (url.pathname === '/statuspage/maintenance.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: { indicator: 'minor', description: 'Scheduled Maintenance' },
          components: [
            { name: 'Edge POP WAW', status: 'under_maintenance' },
            { name: 'Edge POP FRA', status: 'under_maintenance' },
          ],
          incidents: [],
        }),
      );
      return;
    }

    // Mock RSS / Atom
    if (url.pathname === '/feed.atom') {
      const nowIso = new Date().toISOString();
      const oldIso = new Date(Date.now() - 48 * 3_600_000).toISOString();
      res.writeHead(200, { 'Content-Type': 'application/atom+xml' });
      res.end(`<?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry><title>Major Outage in EU-Central</title><updated>${nowIso}</updated></entry>
          <entry><title>Scheduled maintenance</title><updated>${nowIso}</updated></entry>
          <entry><title>Old Outage</title><updated>${oldIso}</updated></entry>
        </feed>`);
      return;
    }

    // Mock HTTP Ping endpoints
    if (url.pathname === '/ping-ok') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    if (url.pathname === '/ping-503') {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('service unavailable');
      return;
    }

    // Mock Custom JSON
    if (url.pathname === '/custom.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ telemetry: { reports_15m: 94, normal: 15 } }));
      return;
    }

    if (url.pathname === '/ksef-ok') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'AVAILABLE' }));
      return;
    }

    if (url.pathname === '/ksef-fail') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'FAILURE' }));
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Providers — testy integracyjne przez lokalny serwer HTTP', () => {
  it('DowndetectorApiProvider autoryzuje OAuth2, cache’uje JWT, wyszukuje firmy i pobiera metryki', async () => {
    const provider = new DowndetectorApiProvider();
    const apiCfg = {
      baseUrl: `${baseUrl}/dd/v2`,
      clientId: 'test-client',
      clientSecret: 'test-secret',
      defaultCountryDomain: 'downdetector.pl' as const,
    };

    const ping = await provider.testConnection(apiCfg);
    expect(ping.ok).toBe(true);

    const companies = await provider.searchCompanies(apiCfg, 'Orange');
    expect(companies).toHaveLength(1);
    expect(companies[0].id).toBe('42');

    const svc: ServiceMonitor = {
      id: 'dd-42',
      name: 'Orange Polska',
      category: 'Telekomy',
      providerType: 'downdetector-api',
      enabled: true,
      muted: false,
      pollIntervalSec: 120,
      unitLabel: 'zgłoszeń',
      providerConfig: { companyId: '42' },
      threshold: { ...DEFAULT_THRESHOLD_REPORTS },
    };

    const sample = await provider.fetchSample(svc, { downdetectorApi: apiCfg });
    expect(sample.currentValue).toBe(312);
    expect(sample.baselineValue).toBe(22);
    expect(sample.providerStatus).toBe('critical');
    expect(sample.indicators[0].name).toBe('Brak sygnału');
    expect(sample.history?.length).toBe(2);
    // Token should have been requested only once and reused from cache
    expect(tokenCalls).toBe(1);
  });

  it('StatuspageProvider parsuje aktywne incydenty i zdegradowane komponenty', async () => {
    const provider = new StatuspageProvider();
    const svc: ServiceMonitor = {
      id: 'sp-1',
      name: 'Cloudflare',
      category: 'Infra',
      providerType: 'statuspage',
      enabled: true,
      muted: false,
      pollIntervalSec: 120,
      unitLabel: 'incydentów',
      providerConfig: { statuspageUrl: `${baseUrl}/statuspage/summary.json` },
      threshold: { ...DEFAULT_THRESHOLD_STATUSPAGE },
    };

    const sample = await provider.fetchSample(svc, {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' },
    });

    expect(sample.providerStatus).toBe('major');
    expect(sample.currentValue).toBe(1); // exact 1 active incident (global POPs & maintenance excluded)
    expect(sample.indicators.map((i) => i.name)).toContain('API Gateway');
    expect(sample.indicators.some((i) => i.name.includes('Węzły POP re-routed globalnie (2)'))).toBe(true);

    const maintSample = await provider.fetchSample(
      { ...svc, providerConfig: { statuspageUrl: `${baseUrl}/statuspage/maintenance.json` } },
      { downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' } },
    );
    expect(maintSample.currentValue).toBe(0);
    expect(maintSample.providerStatus).toBe('none');
    expect(maintSample.indicators[0].name).toContain('Planowe prace techniczne (2)');
  });

  it('RssFeedProvider filtruje wpisy po oknie czasu i słowie kluczowym', async () => {
    const provider = new RssFeedProvider();
    const svc: ServiceMonitor = {
      id: 'rss-1',
      name: 'Feed',
      category: 'Cloud',
      providerType: 'rss',
      enabled: true,
      muted: false,
      pollIntervalSec: 120,
      unitLabel: 'wpisów',
      providerConfig: { feedUrl: `${baseUrl}/feed.atom`, windowHours: 6, keywordFilter: 'outage' },
      threshold: { ...DEFAULT_THRESHOLD_STATUSPAGE },
    };

    const sample = await provider.fetchSample(svc, {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' },
    });

    expect(sample.currentValue).toBe(1);
    expect(sample.indicators[0].name).toContain('EU-Central');
  });

  it('HttpPingProvider mierzy opóźnienie dla 200 OK i zgłasza awarię przy HTTP 503', async () => {
    const provider = new HttpPingProvider();
    const baseCtx = {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' as const },
    };

    const okSvc: ServiceMonitor = {
      id: 'http-ok',
      name: 'OK Site',
      category: 'Web',
      providerType: 'http',
      enabled: true,
      muted: false,
      pollIntervalSec: 60,
      unitLabel: 'ms',
      providerConfig: { targetUrl: `${baseUrl}/ping-ok`, expectedStatus: 200, timeoutMs: 3000 },
      threshold: { ...DEFAULT_THRESHOLD_HTTP },
    };

    const okSample = await provider.fetchSample(okSvc, baseCtx);
    expect(okSample.providerStatus).toBe('none');
    expect(okSample.currentValue).toBeGreaterThanOrEqual(1);

    const badSample = await provider.fetchSample(
      { ...okSvc, providerConfig: { targetUrl: `${baseUrl}/ping-503`, expectedStatus: 200, timeoutMs: 3000 } },
      baseCtx,
    );
    expect(badSample.providerStatus).toBe('critical');
    expect(badSample.message).toContain('HTTP 503');
  });

  it('CustomJsonProvider odczytuje zagnieżdżone ścieżki dot-path', async () => {
    const provider = new CustomJsonProvider();
    const svc: ServiceMonitor = {
      id: 'json-1',
      name: 'Własne API',
      category: 'Własne',
      providerType: 'custom-json',
      enabled: true,
      muted: false,
      pollIntervalSec: 60,
      unitLabel: 'zgłoszeń',
      providerConfig: {
        jsonUrl: `${baseUrl}/custom.json`,
        valuePath: 'telemetry.reports_15m',
        baselinePath: 'telemetry.normal',
      },
      threshold: { ...DEFAULT_THRESHOLD_REPORTS },
    };

    const sample = await provider.fetchSample(svc, {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' },
    });
    expect(sample.currentValue).toBe(94);
    expect(sample.baselineValue).toBe(15);

    const ksefOk = await provider.fetchSample(
      { ...svc, providerConfig: { jsonUrl: `${baseUrl}/ksef-ok`, valuePath: 'status' } },
      { downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' } },
    );
    expect(ksefOk.currentValue).toBe(0);
    expect(ksefOk.providerStatus).toBe('none');

    const ksefFail = await provider.fetchSample(
      { ...svc, providerConfig: { jsonUrl: `${baseUrl}/ksef-fail`, valuePath: 'status' } },
      { downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' } },
    );
    expect(ksefFail.currentValue).toBe(3);
    expect(ksefFail.providerStatus).toBe('critical');
  });

  it('SimulatorProvider generuje historię 24h oraz poprawnie wstrzykuje i czyści skok awarii', async () => {
    const sim = new SimulatorProvider();
    const svc: ServiceMonitor = {
      id: 'sim-1',
      name: 'Orange Symulator',
      category: 'Telekomy PL',
      providerType: 'simulator',
      enabled: true,
      muted: false,
      pollIntervalSec: 15,
      unitLabel: 'zgłoszeń',
      providerConfig: { simBaseLine: 20, simVolatility: 0.1, simScenario: 'calm' },
      threshold: { ...DEFAULT_THRESHOLD_REPORTS, warningValue: 60, criticalValue: 130 },
    };
    const ctx = {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' as const },
    };

    const normal = await sim.fetchSample(svc, ctx);
    expect(normal.history && normal.history.length).toBeGreaterThanOrEqual(30);
    expect(normal.providerStatus).toBe('none');

    sim.injectSpike('sim-1', 10);
    const spiked = await sim.fetchSample(svc, ctx);
    expect(spiked.currentValue).toBeGreaterThan(100);
    expect(spiked.providerStatus).toBe('critical');

    sim.clearSpike('sim-1');
    const recovered = await sim.fetchSample(svc, ctx);
    expect(recovered.providerStatus).toBe('none');
  });

  it('HttpPingProvider normalizuje gołą domenę do https://, nie używa sztucznej bazy i przy 200 ms / progu 2000 ms zwraca OK', async () => {
    expect(normalizeHttpTargetUrl('example.com')).toBe('https://example.com');
    expect(normalizeHttpTargetUrl('http://localhost:8080/health')).toBe('http://localhost:8080/health');

    const provider = new HttpPingProvider();
    const svc: ServiceMonitor = {
      id: 'http-example',
      name: 'example.com',
      category: 'Strony / HTTPS',
      providerType: 'http',
      enabled: true,
      muted: false,
      pollIntervalSec: 60,
      unitLabel: 'ms',
      providerConfig: { targetUrl: `${baseUrl}/ping-ok`, httpMethod: 'HEAD', expectedStatus: 0, timeoutMs: 3000 },
      threshold: { ...DEFAULT_THRESHOLD_HTTP, warningValue: 2000, criticalValue: 4000 },
    };

    const sample = await provider.fetchSample(svc, {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' },
    });
    expect(sample.baselineValue).toBe(0);
    expect(sample.providerStatus).toBe('none');

    // Simulate 200ms response with 2000ms warning threshold -> must be 'ok' with zero alerts
    const evalRes = evaluateSample(
      svc,
      undefined,
      { ...sample, currentValue: 200 },
      createDefaultNotifications(),
    );
    expect(evalRes.nextState.status).toBe('ok');
    expect(evalRes.alert).toBeNull();
  });

  it('PingProvider parsuje host/port, wyniki ping PL/EN oraz wykonuje realny TCP ping', async () => {
    expect(extractPingTarget('https://example.com/login')).toEqual({ host: 'example.com', port: undefined });
    expect(extractPingTarget('example.com:443')).toEqual({ host: 'example.com', port: 443 });
    expect(parsePingLatencyMs('Odpowiedź z 8.8.8.8: bajtów=32 czas=23 ms TTL=118')).toBe(23);
    expect(parsePingLatencyMs('Reply from 1.1.1.1: bytes=32 time<1ms TTL=56')).toBe(1);
    expect(parsePingLatencyMs('64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=14.6 ms')).toBe(15);

    const addr = server.address() as AddressInfo;
    const provider = new PingProvider();
    const svc: ServiceMonitor = {
      id: 'ping-tcp',
      name: 'Local TCP Ping',
      category: 'Sieć / Ping',
      providerType: 'ping',
      enabled: true,
      muted: false,
      pollIntervalSec: 60,
      unitLabel: 'ms',
      providerConfig: { pingHost: '127.0.0.1', pingMethod: 'tcp', pingPort: addr.port, timeoutMs: 3000 },
      threshold: { ...DEFAULT_THRESHOLD_PING },
    };

    const sample = await provider.fetchSample(svc, {
      downdetectorApi: { baseUrl: '', clientId: '', clientSecret: '', defaultCountryDomain: 'downdetector.pl' },
    });
    expect(sample.providerStatus).toBe('none');
    expect(sample.baselineValue).toBe(0);
    expect(sample.currentValue).toBeGreaterThanOrEqual(1);
    expect(sample.message).toContain(`TCP :${addr.port}`);
  });
});
