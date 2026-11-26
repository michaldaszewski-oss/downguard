import { ProviderSample, ServiceIndicator, ServiceMonitor } from '../types';
import { fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

interface FeedEntry {
  title: string;
  publishedMs: number;
}

export class RssFeedProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const feedUrl = service.providerConfig.feedUrl?.trim();
    if (!feedUrl) {
      throw new Error('Brak adresu kanału RSS/Atom.');
    }

    const res = await fetchWithTimeout(feedUrl, {}, 10_000);
    if (!res.ok) {
      throw new Error(`Kanał RSS/Atom zwrócił HTTP ${res.status}`);
    }

    const xml = await res.text();
    const entries = parseRssOrAtom(xml);
    const windowHours = Math.max(1, service.providerConfig.windowHours ?? 6);
    const cutoffMs = Date.now() - windowHours * 3_600_000;
    const keyword = (service.providerConfig.keywordFilter ?? '').trim().toLowerCase();

    const recent = entries.filter((entry) => {
      if (entry.publishedMs < cutoffMs) return false;
      if (keyword && !entry.title.toLowerCase().includes(keyword)) return false;
      return true;
    });

    const indicators: ServiceIndicator[] = recent.slice(0, 4).map((e) => ({
      name: e.title,
      status: 'feed',
    }));

    const providerStatus: ProviderSample['providerStatus'] =
      recent.length >= 3 ? 'major' : recent.length >= 1 ? 'minor' : 'none';

    return {
      currentValue: recent.length,
      baselineValue: 0,
      providerStatus,
      message:
        recent.length === 0
          ? `Brak nowych wpisów z ostatnich ${windowHours}h`
          : `Znaleziono ${recent.length} wpis(ów) w ostatnich ${windowHours}h`,
      indicators,
      checkedAt: new Date().toISOString(),
    };
  }
}

export function parseRssOrAtom(xml: string): FeedEntry[] {
  const results: FeedEntry[] = [];
  const blockRegex = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[2];
    const titleRaw = extractTag(block, 'title');
    const dateRaw =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'published') ||
      extractTag(block, 'dc:date');

    const title = decodeXmlEntities(stripCdata(titleRaw)).trim();
    const parsedTime = dateRaw ? Date.parse(stripCdata(dateRaw).trim()) : Number.NaN;
    if (title) {
      results.push({
        title,
        publishedMs: Number.isNaN(parsedTime) ? Date.now() : parsedTime,
      });
    }
  }
  return results;
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(block);
  return m ? m[1] : '';
}

function stripCdata(input: string): string {
  return input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}
