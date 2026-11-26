import { AlertSeverity, DowndetectorDomain, ProviderType, ServiceHealthStatus } from '@shared/types';

export function buildDowndetectorUrl(
  slug?: string,
  domain: DowndetectorDomain = 'downdetector.pl',
): string | null {
  if (!slug?.trim()) return null;
  const cleanSlug = slug.trim().replace(/^\/+|\/+$/g, '');
  return `https://${domain}/status/${encodeURIComponent(cleanSlug)}/`;
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(n);
}

export const PROVIDER_LABELS: Record<ProviderType, string> = {
  'downdetector-api': 'Downdetector API v2',
  statuspage: 'Statuspage API',
  rss: 'Kanał RSS/Atom',
  http: 'HTTPS / curl',
  ping: 'Ping (ICMP/TCP)',
  'custom-json': 'Własny JSON',
  simulator: 'Symulator DD',
};

export const STATUS_LABELS: Record<ServiceHealthStatus, string> = {
  unknown: 'Oczekuje',
  ok: 'W normie',
  warning: 'Ostrzeżenie',
  critical: 'Alarm krytyczny',
  error: 'Błąd połączenia',
};

export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string> = {
  critical: 'Krytyczny',
  warning: 'Ostrzeżenie',
  recovery: 'Powrót do normy',
  error: 'Błąd',
};
