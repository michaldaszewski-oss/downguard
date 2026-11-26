import {
  DEFAULT_THRESHOLD_HTTP,
  DEFAULT_THRESHOLD_NEWS_RSS,
  DEFAULT_THRESHOLD_REPORTS,
  DEFAULT_THRESHOLD_STATUSPAGE,
} from './catalog';
import { DowndetectorApiProvider } from './providers/downdetectorApi';
import { fetchWithTimeout } from './providers/base';
import { DowndetectorApiConfig, OnlineCatalogItem } from './types';

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function probeStatuspageV2(domain: string): Promise<string | null> {
  const clean = domain.replace(/^www\./i, '').trim().toLowerCase();
  if (!clean || !clean.includes('.')) return null;

  const candidates = [`https://status.${clean}/api/v2/summary.json`];
  const rootLabel = clean.split('.')[0];
  if (rootLabel && rootLabel.length >= 3) {
    candidates.push(`https://www.${rootLabel}status.com/api/v2/summary.json`);
  }

  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 2600);
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('json')) continue;
      const data = (await res.json()) as { status?: { indicator?: string }; page?: { name?: string } };
      if (data && data.status && typeof data.status.indicator === 'string') {
        return url;
      }
    } catch {
      // ignore unreachable candidates
    }
  }
  return null;
}

interface ClearbitCompany {
  name?: string;
  domain?: string;
}

async function searchClearbitCompanies(query: string): Promise<Array<{ name: string; domain: string }>> {
  try {
    const url = `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 4000);
    if (!res.ok) return [];
    const data = (await res.json()) as ClearbitCompany[];
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: Array<{ name: string; domain: string }> = [];
    for (const item of data) {
      const name = (item.name || '').trim();
      const domain = (item.domain || '').trim().toLowerCase();
      if (!name || !domain || seen.has(domain)) continue;
      seen.add(domain);
      out.push({ name, domain });
      if (out.length >= 5) break;
    }
    return out;
  } catch {
    return [];
  }
}

interface WikidataSearchResponse {
  search?: Array<{
    id?: string;
    label?: string;
    description?: string;
  }>;
}

async function searchWikidataPolish(query: string): Promise<Array<{ id: string; label: string; description: string }>> {
  try {
    const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=pl&format=json&limit=4`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 4000);
    if (!res.ok) return [];
    const data = (await res.json()) as WikidataSearchResponse;
    if (!Array.isArray(data.search)) return [];
    return data.search
      .filter((e) => e.label)
      .map((e) => ({
        id: e.id || e.label || '',
        label: e.label || '',
        description: e.description || 'Usługa / instytucja (Wikidata PL)',
      }));
  } catch {
    return [];
  }
}

export async function searchOnlineServiceCatalog(
  query: string,
  ddApiConfig: DowndetectorApiConfig,
  ddProvider: DowndetectorApiProvider,
): Promise<OnlineCatalogItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const defaultDomain = ddApiConfig.defaultCountryDomain || 'downdetector.pl';
  const hasDdCreds = Boolean(ddApiConfig.clientId && ddApiConfig.clientSecret);

  const [ddCompanies, clearbitCompanies, wikiEntities] = await Promise.all([
    hasDdCreds ? ddProvider.searchCompanies(ddApiConfig, trimmed).catch(() => []) : Promise.resolve([]),
    searchClearbitCompanies(trimmed),
    searchWikidataPolish(trimmed),
  ]);

  const results: OnlineCatalogItem[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (key: string, item: OnlineCatalogItem) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(item);
  };

  // 1. Official Downdetector Enterprise API live search matches
  for (const c of ddCompanies.slice(0, 8)) {
    pushUnique(`dd:${c.id}`, {
      id: `online-dd-${c.id}`,
      name: c.name,
      category: 'Downdetector API',
      description: `Oficjalna usługa z katalogu Downdetector (ID: ${c.id}, slug: ${c.slug || '—'}).`,
      sourceBadge: 'Downdetector API (Live)',
      providerType: 'downdetector-api',
      unitLabel: 'zgłoszeń',
      downdetectorSlug: c.slug,
      downdetectorDomain: defaultDomain,
      providerConfig: { companyId: c.id },
      threshold: { ...DEFAULT_THRESHOLD_REPORTS },
      pollIntervalSec: 120,
    });
  }

  // 2. Clearbit online companies + automatic live Statuspage v2 API detection
  const probed = await Promise.all(
    clearbitCompanies.slice(0, 4).map(async (comp) => ({
      ...comp,
      statuspageUrl: await probeStatuspageV2(comp.domain),
    })),
  );

  for (const comp of probed) {
    const slug = slugify(comp.name);
    if (comp.statuspageUrl) {
      pushUnique(`sp:${comp.statuspageUrl}`, {
        id: `online-sp-${slug}-${comp.domain}`,
        name: comp.name,
        category: 'Wykryto online',
        description: `Automatycznie wykryte darmowe Statuspage API v2 (${comp.statuspageUrl}).`,
        sourceBadge: 'Statuspage API (Wykryto online)',
        providerType: 'statuspage',
        unitLabel: 'incydentów',
        downdetectorSlug: slug,
        downdetectorDomain: defaultDomain,
        providerConfig: { statuspageUrl: comp.statuspageUrl },
        threshold: { ...DEFAULT_THRESHOLD_STATUSPAGE },
        pollIntervalSec: 120,
      });
    }

    pushUnique(`http:${comp.domain}`, {
      id: `online-http-${comp.domain}`,
      name: `${comp.name} (${comp.domain})`,
      category: 'Wykryto online',
      description: `Bezpośredni monitoring dostępności i czasu odpowiedzi https://${comp.domain} + szybki link Downdetector.`,
      sourceBadge: 'HTTP Ping (Online)',
      providerType: 'http',
      unitLabel: 'ms',
      downdetectorSlug: slug,
      downdetectorDomain: defaultDomain,
      providerConfig: {
        targetUrl: `https://${comp.domain}`,
        expectedStatus: 200,
        timeoutMs: 8000,
      },
      threshold: { ...DEFAULT_THRESHOLD_HTTP },
      pollIntervalSec: 60,
    });
  }

  // 3. Always offer live free Polish outage RSS monitor for the exact searched term
  const querySlug = slugify(trimmed);
  pushUnique(`rss:${querySlug}`, {
    id: `online-rss-${querySlug}`,
    name: `${trimmed} (Monitor awarii RSS)`,
    category: 'Wyszukano online',
    description: `Darmowy monitor świeżych doniesień o awarii „${trimmed}” (Google News RSS, 6h) + 1-klik link ${defaultDomain}/status/${querySlug}/.`,
    sourceBadge: 'RSS Awarie (Online)',
    providerType: 'rss',
    unitLabel: 'wzmianek',
    downdetectorSlug: querySlug,
    downdetectorDomain: defaultDomain,
    providerConfig: {
      feedUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(`awaria ${trimmed}`)}&hl=pl&gl=PL&ceid=PL:pl`,
      windowHours: 6,
      keywordFilter: '',
    },
    threshold: { ...DEFAULT_THRESHOLD_NEWS_RSS },
    pollIntervalSec: 300,
  });

  // 4. Wikidata PL entities (great for Polish e-gov / institutions not in Clearbit)
  for (const w of wikiEntities.slice(0, 3)) {
    const wSlug = slugify(w.label);
    if (!wSlug || wSlug === querySlug) continue;
    pushUnique(`rss:${wSlug}`, {
      id: `online-wiki-${w.id}`,
      name: `${w.label} (Monitor awarii RSS)`,
      category: 'Katalog online (PL)',
      description: `${w.description} — darmowy monitor RSS o awariach + link ${defaultDomain}/status/${wSlug}/.`,
      sourceBadge: 'Wikidata PL + RSS',
      providerType: 'rss',
      unitLabel: 'wzmianek',
      downdetectorSlug: wSlug,
      downdetectorDomain: defaultDomain,
      providerConfig: {
        feedUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(`awaria ${w.label}`)}&hl=pl&gl=PL&ceid=PL:pl`,
        windowHours: 6,
        keywordFilter: '',
      },
      threshold: { ...DEFAULT_THRESHOLD_NEWS_RSS },
      pollIntervalSec: 300,
    });
  }

  return results;
}
