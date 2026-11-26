import { ProviderSample, ServiceIndicator, ServiceMonitor } from '../types';
import { fetchWithTimeout, ProviderContext, ServiceProvider } from './base';

interface StatuspageComponent {
  id?: string;
  name?: string;
  status?: string;
  group?: boolean;
  group_id?: string | null;
}

interface StatuspageSummary {
  page?: { name?: string; url?: string };
  status?: { indicator?: string; description?: string };
  components?: StatuspageComponent[];
  incidents?: Array<{
    name?: string;
    status?: string;
    impact?: string;
  }>;
}

const REGIONAL_GROUP_NAMES = new Set([
  'africa',
  'asia',
  'europe',
  'latin america & the caribbean',
  'latin america',
  'middle east',
  'north america',
  'oceania',
  'south america',
]);

// Matches Cloudflare / CDN airport-code POPs like "Ahmedabad, India - (AMD)" or "Warsaw - (WAW)"
const POP_IATA_REGEX = /\([A-Z]{3}\)\s*$/;

function isRegionalPopComponent(comp: StatuspageComponent, groupNameById: Map<string, string>): boolean {
  const name = comp.name ?? '';
  if (POP_IATA_REGEX.test(name)) return true;
  if (comp.group_id) {
    const groupName = (groupNameById.get(comp.group_id) ?? '').toLowerCase().trim();
    if (REGIONAL_GROUP_NAMES.has(groupName)) return true;
  }
  return false;
}

export class StatuspageProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const url = service.providerConfig.statuspageUrl?.trim();
    if (!url) {
      throw new Error('Brak adresu URL dla Statuspage v2 API.');
    }

    const res = await fetchWithTimeout(url, {}, 10_000);
    if (!res.ok) {
      throw new Error(`Statuspage API zwróciło HTTP ${res.status}`);
    }

    const data = (await res.json()) as StatuspageSummary;
    const rawIndicator = (data.status?.indicator ?? 'none').toLowerCase();
    const rawProviderStatus: ProviderSample['providerStatus'] =
      rawIndicator === 'critical'
        ? 'critical'
        : rawIndicator === 'major'
          ? 'major'
          : rawIndicator === 'minor'
            ? 'minor'
            : 'none';

    const components = data.components ?? [];
    const groupNameById = new Map<string, string>();
    for (const c of components) {
      if (c.group && c.id && c.name) {
        groupNameById.set(c.id, c.name);
      }
    }

    const activeIncidents = (data.incidents ?? []).filter(
      (inc) => inc.status !== 'resolved' && inc.status !== 'postmortem',
    );

    const nonOpLeafComponents = components.filter(
      (comp) => !comp.group && comp.status && comp.status !== 'operational',
    );

    const maintenanceCount = nonOpLeafComponents.filter((c) => c.status === 'under_maintenance').length;
    const degradedNonMaint = nonOpLeafComponents.filter((c) => c.status !== 'under_maintenance');

    const coreAffected = degradedNonMaint.filter((c) => !isRegionalPopComponent(c, groupNameById));
    const regionalPopAffected = degradedNonMaint.filter((c) => isRegionalPopComponent(c, groupNameById));

    const indicators: ServiceIndicator[] = [];
    for (const inc of activeIncidents.slice(0, 3)) {
      indicators.push({
        name: inc.name || 'Aktywny incydent',
        status: inc.impact || inc.status || 'incident',
      });
    }
    for (const comp of coreAffected.slice(0, Math.max(0, 4 - indicators.length))) {
      indicators.push({
        name: comp.name || 'Komponent',
        status: comp.status,
      });
    }
    if (regionalPopAffected.length > 0 && indicators.length < 5) {
      indicators.push({
        name: `Węzły POP re-routed globalnie (${regionalPopAffected.length})`,
        status: 'info',
      });
    }
    if (indicators.length === 0 && maintenanceCount > 0) {
      indicators.push({
        name: `Planowe prace techniczne (${maintenanceCount})`,
        status: 'under_maintenance',
      });
    }

    // Primary metric: exact number of active unresolved incidents.
    // Fallback to core (non-POP) affected components only when there are 0 open incidents.
    const currentValue =
      activeIncidents.length > 0
        ? activeIncidents.length
        : coreAffected.length;

    // If there are no active incidents and no core component outages (only scheduled maintenance or remote POP reroutes),
    // treat providerStatus as 'none' to prevent false alarms.
    const effectiveProviderStatus: ProviderSample['providerStatus'] =
      activeIncidents.length === 0 && coreAffected.length === 0
        ? 'none'
        : rawProviderStatus;

    const description =
      activeIncidents.length > 0
        ? `${data.status?.description || 'Aktywny incydent'}: ${activeIncidents[0].name || `${activeIncidents.length} incydent(ów)`}`
        : coreAffected.length > 0
          ? `${data.status?.description || 'Degradacja usług'} (${coreAffected.length} komp.)`
          : 'Wszystkie kluczowe systemy sprawne';

    return {
      currentValue,
      baselineValue: 0,
      providerStatus: effectiveProviderStatus,
      message: description,
      indicators,
      checkedAt: new Date().toISOString(),
    };
  }
}
