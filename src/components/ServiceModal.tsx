import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  FlaskConical,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Rss,
  Search,
  Settings2,
  Sparkles,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_THRESHOLD_HTTP,
  DEFAULT_THRESHOLD_NEWS_RSS,
  DEFAULT_THRESHOLD_PING,
  DEFAULT_THRESHOLD_REPORTS,
  DEFAULT_THRESHOLD_STATUSPAGE,
} from '@shared/catalog';
import {
  DowndetectorDomain,
  OnlineCatalogItem,
  ProviderSample,
  ProviderType,
  ServiceMonitor,
  ServicePreset,
  ThresholdMode,
  ThresholdRule,
} from '@shared/types';
import { PROVIDER_LABELS } from '../utils/formatters';

interface ServiceModalProps {
  initialService: ServiceMonitor | null;
  presets: ServicePreset[];
  defaultDomain: DowndetectorDomain;
  hasDowndetectorApi: boolean;
  onClose: () => void;
  onSave: (service: ServiceMonitor) => Promise<void>;
  onTestConnection: (
    service: ServiceMonitor,
  ) => Promise<{ ok: boolean; sample?: ProviderSample; error?: string }>;
  onSearchOnlineCatalog: (query: string) => Promise<OnlineCatalogItem[]>;
}

type ModalTab = 'catalog' | 'simple-net' | 'advanced';
type CatalogFilter = 'all' | 'gov' | 'poland' | 'statuspage' | 'downdetector-api';

function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function slugify(name: string): string {
  return normalizeSearch(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractDisplayHost(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname || trimmed;
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').split('/')[0];
  }
}

function defaultThresholdForProvider(providerType: ProviderType): ThresholdRule {
  switch (providerType) {
    case 'http':
      return { ...DEFAULT_THRESHOLD_HTTP };
    case 'ping':
      return { ...DEFAULT_THRESHOLD_PING };
    case 'statuspage':
      return { ...DEFAULT_THRESHOLD_STATUSPAGE };
    case 'rss':
      return { ...DEFAULT_THRESHOLD_NEWS_RSS };
    default:
      return { ...DEFAULT_THRESHOLD_REPORTS };
  }
}

const UNIT_DEFAULTS: Record<ProviderType, string> = {
  'downdetector-api': 'zgłoszeń',
  statuspage: 'incydentów',
  rss: 'wzmianek',
  http: 'ms',
  ping: 'ms',
  'custom-json': 'zgłoszeń',
  simulator: 'zgłoszeń',
};

function createBlankService(defaultDomain: DowndetectorDomain): ServiceMonitor {
  return {
    id: `svc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    category: 'Usługi',
    providerType: 'statuspage',
    enabled: true,
    muted: false,
    pollIntervalSec: 120,
    unitLabel: 'incydentów',
    downdetectorSlug: '',
    downdetectorDomain: defaultDomain,
    providerConfig: {
      statuspageUrl: '',
      companyId: '',
      feedUrl: '',
      windowHours: 6,
      keywordFilter: '',
      targetUrl: '',
      httpMethod: 'GET',
      expectedStatus: 0,
      timeoutMs: 8000,
      pingHost: '',
      pingMethod: 'icmp',
      pingPort: 443,
      jsonUrl: '',
      valuePath: '',
      baselinePath: '',
      simBaseLine: 18,
      simVolatility: 0.25,
      simScenario: 'calm',
    },
    threshold: { ...DEFAULT_THRESHOLD_STATUSPAGE },
  };
}

function initialTabForService(initialService: ServiceMonitor | null): ModalTab {
  if (!initialService) return 'catalog';
  if (initialService.providerType === 'http' || initialService.providerType === 'ping') {
    return 'simple-net';
  }
  return 'advanced';
}

export const ServiceModal: React.FC<ServiceModalProps> = ({
  initialService,
  presets,
  defaultDomain,
  hasDowndetectorApi,
  onClose,
  onSave,
  onTestConnection,
  onSearchOnlineCatalog,
}) => {
  const [form, setForm] = useState<ServiceMonitor>(() =>
    initialService ? structuredClone(initialService) : createBlankService(defaultDomain),
  );
  const [activeTab, setActiveTab] = useState<ModalTab>(() => initialTabForService(initialService));
  const [autoNameHint, setAutoNameHint] = useState('');
  const [presetQuery, setPresetQuery] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>('all');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [onlineResults, setOnlineResults] = useState<OnlineCatalogItem[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const filteredPresets = useMemo(() => {
    const q = normalizeSearch(presetQuery.trim());
    return presets.filter((p) => {
      if (catalogFilter === 'gov' && p.category !== 'Administracja PL') return false;
      if (catalogFilter === 'poland' && !p.category.includes('PL')) return false;
      if (catalogFilter === 'statuspage' && p.providerType !== 'statuspage') return false;
      if (catalogFilter === 'downdetector-api' && p.providerType !== 'downdetector-api') return false;
      if (!q) return true;
      const haystack = normalizeSearch(
        `${p.name} ${p.category} ${p.description} ${p.downdetectorSlug ?? ''} ${PROVIDER_LABELS[p.providerType]}`,
      );
      return haystack.includes(q);
    });
  }, [presets, presetQuery, catalogFilter]);

  // Live debounced online search whenever user types >= 2 chars in catalog tab
  useEffect(() => {
    if (initialService || activeTab !== 'catalog') return;
    const q = presetQuery.trim();
    if (q.length < 2) {
      setOnlineResults([]);
      setOnlineError(null);
      setSearchingOnline(false);
      return;
    }

    let cancelled = false;
    setSearchingOnline(true);
    setOnlineError(null);

    const timer = setTimeout(() => {
      void onSearchOnlineCatalog(q)
        .then((items) => {
          if (cancelled) return;
          setOnlineResults(items);
        })
        .catch((err) => {
          if (cancelled) return;
          setOnlineError(err instanceof Error ? err.message : String(err));
          setOnlineResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingOnline(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [presetQuery, initialService, activeTab, onSearchOnlineCatalog]);

  const switchToSimpleNetMode = (mode: 'http' | 'ping') => {
    setActiveTab('simple-net');
    setSelectedPresetId(null);
    setTestResult(null);
    setForm((prev) => {
      const alreadySame = prev.providerType === mode;
      const existingHost =
        prev.providerConfig.pingHost || extractDisplayHost(prev.providerConfig.targetUrl || '');
      const existingUrl =
        prev.providerConfig.targetUrl || (existingHost ? `https://${existingHost}` : '');

      if (mode === 'http') {
        return {
          ...prev,
          category: prev.category === 'Usługi' || !prev.category ? 'Strony / HTTPS' : prev.category,
          providerType: 'http',
          unitLabel: 'ms',
          pollIntervalSec: alreadySame ? prev.pollIntervalSec : 60,
          providerConfig: {
            ...prev.providerConfig,
            targetUrl: existingUrl,
            httpMethod: prev.providerConfig.httpMethod ?? 'GET',
            expectedStatus: alreadySame ? (prev.providerConfig.expectedStatus ?? 0) : 0,
            timeoutMs: prev.providerConfig.timeoutMs ?? 8000,
          },
          threshold: alreadySame
            ? { ...prev.threshold, mode: 'absolute' }
            : { ...DEFAULT_THRESHOLD_HTTP },
        };
      }

      return {
        ...prev,
        category: prev.category === 'Usługi' || !prev.category ? 'Sieć / Ping' : prev.category,
        providerType: 'ping',
        unitLabel: 'ms',
        pollIntervalSec: alreadySame ? prev.pollIntervalSec : 60,
        providerConfig: {
          ...prev.providerConfig,
          pingHost: existingHost,
          pingMethod: prev.providerConfig.pingMethod ?? 'icmp',
          pingPort: prev.providerConfig.pingPort ?? 443,
          timeoutMs: prev.providerConfig.timeoutMs ?? 5000,
        },
        threshold: alreadySame
          ? { ...prev.threshold, mode: 'absolute' }
          : { ...DEFAULT_THRESHOLD_PING },
      };
    });
  };

  const applyPreset = (preset: ServicePreset | OnlineCatalogItem) => {
    setSelectedPresetId(preset.id);
    setForm((prev) => ({
      ...prev,
      name: preset.name,
      category: preset.category,
      providerType: preset.providerType,
      unitLabel: preset.unitLabel,
      downdetectorSlug: preset.downdetectorSlug ?? '',
      downdetectorDomain: preset.downdetectorDomain ?? defaultDomain,
      pollIntervalSec: preset.pollIntervalSec,
      providerConfig: { ...prev.providerConfig, ...preset.providerConfig },
      threshold: { ...preset.threshold },
    }));
    setTestResult(null);
  };

  const applyQuickCustom = (mode: 'rss' | 'downdetector-api' | 'http' | 'ping') => {
    const rawName = presetQuery.trim();
    if (!rawName) return;
    const slug = slugify(rawName);
    setSelectedPresetId(null);

    if (mode === 'http') {
      const host = extractDisplayHost(rawName);
      const url = /^https?:\/\//i.test(rawName)
        ? rawName
        : rawName.includes('.')
          ? `https://${rawName}`
          : `https://${slug}.pl`;
      setForm((prev) => ({
        ...prev,
        name: host || rawName,
        category: 'Strony / HTTPS',
        providerType: 'http',
        unitLabel: 'ms',
        pollIntervalSec: 60,
        providerConfig: {
          ...prev.providerConfig,
          targetUrl: url,
          httpMethod: 'GET',
          expectedStatus: 0,
          timeoutMs: 8000,
        },
        threshold: { ...DEFAULT_THRESHOLD_HTTP },
      }));
      setActiveTab('simple-net');
    } else if (mode === 'ping') {
      const host = extractDisplayHost(rawName) || rawName;
      setForm((prev) => ({
        ...prev,
        name: `Ping ${host}`,
        category: 'Sieć / Ping',
        providerType: 'ping',
        unitLabel: 'ms',
        pollIntervalSec: 60,
        providerConfig: {
          ...prev.providerConfig,
          pingHost: host,
          pingMethod: 'icmp',
          pingPort: 443,
          timeoutMs: 5000,
        },
        threshold: { ...DEFAULT_THRESHOLD_PING },
      }));
      setActiveTab('simple-net');
    } else if (mode === 'rss') {
      setForm((prev) => ({
        ...prev,
        name: `${rawName} (Darmowy monitor RSS)`,
        category: 'Własne PL',
        providerType: 'rss',
        unitLabel: 'wzmianek',
        downdetectorSlug: slug,
        downdetectorDomain: defaultDomain,
        pollIntervalSec: 300,
        providerConfig: {
          ...prev.providerConfig,
          feedUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(`awaria ${rawName}`)}&hl=pl&gl=PL&ceid=PL:pl`,
          windowHours: 6,
          keywordFilter: '',
        },
        threshold: { ...DEFAULT_THRESHOLD_NEWS_RSS },
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        name: `${rawName} (Downdetector API)`,
        category: 'Downdetector',
        providerType: 'downdetector-api',
        unitLabel: 'zgłoszeń',
        downdetectorSlug: slug,
        downdetectorDomain: defaultDomain,
        pollIntervalSec: 120,
        providerConfig: { ...prev.providerConfig, companyId: '' },
        threshold: { ...DEFAULT_THRESHOLD_REPORTS },
      }));
    }
    setTestResult(null);
  };

  const handleSimpleTargetChange = (rawValue: string) => {
    const host = extractDisplayHost(rawValue);
    setForm((prev) => {
      const shouldAutoFillName = !prev.name.trim() || prev.name === autoNameHint;
      const nextName = shouldAutoFillName ? host : prev.name;
      if (shouldAutoFillName) {
        setAutoNameHint(host);
      }

      if (prev.providerType === 'ping') {
        return {
          ...prev,
          name: nextName,
          providerConfig: { ...prev.providerConfig, pingHost: rawValue },
        };
      }
      return {
        ...prev,
        name: nextName,
        providerConfig: { ...prev.providerConfig, targetUrl: rawValue },
      };
    });
  };

  const prepareServiceForAction = (raw: ServiceMonitor): ServiceMonitor => {
    const next = structuredClone(raw);
    if (next.providerType === 'http') {
      const url = (next.providerConfig.targetUrl || '').trim();
      if (url && !/^https?:\/\//i.test(url)) {
        next.providerConfig.targetUrl = `https://${url}`;
      }
      if (!next.name.trim() && url) {
        next.name = extractDisplayHost(url);
      }
      next.unitLabel = next.unitLabel || 'ms';
      next.threshold.mode = 'absolute';
    } else if (next.providerType === 'ping') {
      const host = (next.providerConfig.pingHost || '').trim();
      next.providerConfig.pingHost = host;
      if (!next.name.trim() && host) {
        next.name = extractDisplayHost(host);
      }
      next.unitLabel = next.unitLabel || 'ms';
      next.threshold.mode = 'absolute';
    }

    next.name = next.name.trim();
    if (
      next.threshold.warningValue > 0 &&
      next.threshold.criticalValue > 0 &&
      next.threshold.criticalValue < next.threshold.warningValue
    ) {
      next.threshold.criticalValue = next.threshold.warningValue;
    }
    return next;
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const prepared = prepareServiceForAction(form);
      const res = await onTestConnection(prepared);
      if (res.ok && res.sample) {
        const wouldWarn =
          prepared.threshold.warningValue > 0 &&
          res.sample.currentValue >= prepared.threshold.warningValue;
        setTestResult({
          ok: true,
          message: `OK — ${res.sample.message} (zmierzono: ${res.sample.currentValue} ${prepared.unitLabel}${
            wouldWarn ? ` · UWAGA: przekracza próg ostrzeżenia ${prepared.threshold.warningValue} ${prepared.unitLabel}` : ''
          })`,
        });
      } else {
        setTestResult({
          ok: false,
          message: res.error || 'Nie udało się pobrać danych z wybranego źródła.',
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const canSubmit = useMemo(() => {
    if (form.providerType === 'http') {
      return Boolean((form.providerConfig.targetUrl || '').trim());
    }
    if (form.providerType === 'ping') {
      return Boolean((form.providerConfig.pingHost || '').trim());
    }
    return Boolean(form.name.trim());
  }, [form]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prepared = prepareServiceForAction(form);
    if (!prepared.name) return;
    setSaving(true);
    try {
      await onSave(prepared);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const invertedThresholds =
    form.threshold.warningValue > 0 &&
    form.threshold.criticalValue > 0 &&
    form.threshold.warningValue > form.threshold.criticalValue;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="service-modal-title">
      <div className="modal-window">
        <div className="modal-header">
          <h3 id="service-modal-title">
            {initialService ? `Edytuj czujkę: ${initialService.name}` : 'Dodaj nową czujkę monitoringu'}
          </h3>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose} aria-label="Zamknij">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div className="modal-body">
            {/* Simple 2-path selector + Advanced */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: 8,
              }}
              role="tablist"
              aria-label="Tryb dodawania czujki"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'catalog'}
                className="catalog-item"
                style={
                  activeTab === 'catalog'
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                    : undefined
                }
                onClick={() => setActiveTab('catalog')}
                data-testid="modal-tab-catalog"
              >
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                  <Layers size={15} className="text-accent" />
                  1. Gotowe z katalogu API
                </strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  KSeF, e-Doręczenia, ePUAP, BLIK, Cloudflare, GitHub, Downdetector API
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'simple-net'}
                className="catalog-item"
                style={
                  activeTab === 'simple-net'
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                    : undefined
                }
                onClick={() =>
                  switchToSimpleNetMode(form.providerType === 'ping' ? 'ping' : 'http')
                }
                data-testid="modal-tab-simple-net"
              >
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                  <Terminal size={15} className="text-accent" />
                  2. Prosty Ping / HTTPS (curl)
                </strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  Wpisz adres strony (np. ezt.lpr.com) lub IP i limit czasu w ms
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'advanced'}
                className="catalog-item"
                style={
                  activeTab === 'advanced'
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                    : undefined
                }
                onClick={() => setActiveTab('advanced')}
                data-testid="modal-tab-advanced"
              >
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                  <Settings2 size={15} className="text-accent" />
                  Zaawansowane (RSS / JSON)
                </strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  Własne kanały RSS/Atom, endpointy JSON, symulator i reguły mnożników
                </span>
              </button>
            </div>

            {/* TAB 1: GOTOWE Z KATALOGU API */}
            {activeTab === 'catalog' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {!initialService && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.86rem' }}>
                        Wybierz gotową usługę ({filteredPresets.length} w katalogu)
                      </strong>
                      <div className="search-wrap" style={{ flex: 1, maxWidth: 380 }}>
                        <Search size={14} />
                        <input
                          id="preset-search-input"
                          type="text"
                          className="search-input"
                          style={{ width: '100%' }}
                          placeholder="Szukaj online: KSeF, e-Doręczenia, ePUAP, BLIK, Spotify..."
                          value={presetQuery}
                          onChange={(e) => setPresetQuery(e.target.value)}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div className="segmented" role="group" aria-label="Filtr kategorii katalogu">
                        {(
                          [
                            ['all', 'Wszystkie'],
                            ['gov', 'e-Urząd / KSeF / ePUAP'],
                            ['poland', 'Polska / Banki / BLIK'],
                            ['statuspage', 'Darmowe Statuspage'],
                            ['downdetector-api', 'Downdetector API'],
                          ] as Array<[CatalogFilter, string]>
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            className={catalogFilter === key ? 'active' : ''}
                            onClick={() => setCatalogFilter(key)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {searchingOnline && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.76rem', color: 'var(--accent)' }}>
                          <Loader2 size={13} /> Wyszukuję online...
                        </span>
                      )}
                    </div>

                    {filteredPresets.length > 0 && (
                      <div className="catalog-list">
                        {filteredPresets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            className="catalog-item"
                            style={
                              selectedPresetId === preset.id
                                ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                                : undefined
                            }
                            onClick={() => applyPreset(preset)}
                            data-testid={`preset-${preset.id}`}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, width: '100%' }}>
                              <strong style={{ fontSize: '0.82rem' }}>{preset.name}</strong>
                              <span className="provider-tag">{PROVIDER_LABELS[preset.providerType]}</span>
                            </div>
                            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{preset.description}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {onlineError && <div className="info-banner">{onlineError}</div>}

                    {presetQuery.trim().length >= 2 && onlineResults.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="online-results-section">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <strong style={{ fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <Globe size={14} className="text-accent" />
                            Wyniki wyszukiwania online dla „{presetQuery.trim()}” ({onlineResults.length})
                          </strong>
                          <span className="field-hint">
                            {hasDowndetectorApi
                              ? 'Downdetector API + wykrywanie Statuspage + domeny'
                              : 'Wykrywanie Statuspage + katalog firm/domen + RSS'}
                          </span>
                        </div>
                        <div className="catalog-list">
                          {onlineResults.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className="catalog-item"
                              style={
                                selectedPresetId === item.id
                                  ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                                  : undefined
                              }
                              onClick={() => applyPreset(item)}
                              data-testid={`online-${item.id}`}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, width: '100%' }}>
                                <strong style={{ fontSize: '0.82rem' }}>{item.name}</strong>
                                <span className="provider-tag" style={{ color: 'var(--accent)' }}>
                                  {item.sourceBadge}
                                </span>
                              </div>
                              <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{item.description}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {presetQuery.trim().length >= 2 && (
                      <div
                        className="info-banner"
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Sparkles size={14} className="text-accent" />
                          Szybki monitor dla <strong>„{presetQuery.trim()}”</strong>:
                        </span>
                        <div className="toolbar-row">
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => applyQuickCustom('http')}
                          >
                            <Globe size={13} /> HTTPS / curl
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => applyQuickCustom('ping')}
                          >
                            <Activity size={13} /> Ping
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => applyQuickCustom('rss')}
                            data-testid="quick-create-rss"
                          >
                            <Rss size={13} /> RSS o awariach
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => applyQuickCustom('downdetector-api')}
                          >
                            <KeyRound size={13} /> Downdetector API
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Compact ready-to-save summary */}
                <div className="panel-card" style={{ padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.86rem' }}>Podsumowanie wybranej usługi</strong>
                    <span className="provider-tag">{PROVIDER_LABELS[form.providerType]}</span>
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="svc-name">Nazwa wyświetlana *</label>
                      <input
                        id="svc-name"
                        type="text"
                        required
                        value={form.name}
                        placeholder="Kliknij usługę z katalogu powyżej lub wpisz nazwę"
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="svc-interval">Co ile sekund sprawdzać</label>
                      <input
                        id="svc-interval"
                        type="number"
                        min={5}
                        max={3600}
                        value={form.pollIntervalSec}
                        onChange={(e) =>
                          setForm({ ...form, pollIntervalSec: Math.max(5, Number(e.target.value) || 60) })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-warn">Próg ostrzeżenia ({form.unitLabel})</label>
                      <input
                        id="thr-warn"
                        type="number"
                        min={0}
                        value={form.threshold.warningValue}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, warningValue: Math.max(0, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-crit">Próg krytyczny ({form.unitLabel})</label>
                      <input
                        id="thr-crit"
                        type="number"
                        min={0}
                        value={form.threshold.criticalValue}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, criticalValue: Math.max(0, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PROSTY PING / HTTPS (CURL) */}
            {activeTab === 'simple-net' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="simple-net-panel">
                <div className="segmented" role="group" aria-label="Rodzaj testu sieciowego">
                  <button
                    type="button"
                    className={form.providerType === 'http' ? 'active' : ''}
                    onClick={() => switchToSimpleNetMode('http')}
                    data-testid="net-mode-https"
                  >
                    <Globe size={14} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                    Próba HTTPS / curl (strona WWW / API)
                  </button>
                  <button
                    type="button"
                    className={form.providerType === 'ping' ? 'active' : ''}
                    onClick={() => switchToSimpleNetMode('ping')}
                    data-testid="net-mode-ping"
                  >
                    <Activity size={14} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                    Prosty Ping (ICMP / TCP)
                  </button>
                </div>

                <div className="panel-card" style={{ padding: 16 }}>
                  {form.providerType === 'http' ? (
                    <div className="form-grid">
                      <div className="field" style={{ gridColumn: '1 / -1' }}>
                        <label htmlFor="simple-http-url">Adres strony lub URL (HTTPS / curl) *</label>
                        <input
                          id="simple-http-url"
                          type="text"
                          required
                          placeholder="np. ezt.lpr.com lub https://ezt.lpr.com"
                          value={form.providerConfig.targetUrl ?? ''}
                          onChange={(e) => handleSimpleTargetChange(e.target.value)}
                          data-testid="simple-target-input"
                        />
                        <span className="field-hint">
                          Jeśli wpiszesz samą domenę (np. <code>ezt.lpr.com</code>), automatycznie użyjemy <code>https://ezt.lpr.com</code>.
                        </span>
                      </div>

                      <div className="field">
                        <label htmlFor="svc-name">Nazwa wyświetlana</label>
                        <input
                          id="svc-name"
                          type="text"
                          placeholder="np. EZT LPR"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="simple-http-method">Metoda zapytania (curl)</label>
                        <select
                          id="simple-http-method"
                          value={form.providerConfig.httpMethod ?? 'GET'}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                httpMethod: e.target.value as 'GET' | 'HEAD',
                              },
                            })
                          }
                        >
                          <option value="GET">GET (pełna odpowiedź HTTPS — zalecane)</option>
                          <option value="HEAD">HEAD (szybkie nagłówki jak curl -I)</option>
                        </select>
                      </div>

                      <div className="field">
                        <label htmlFor="thr-warn">Próg ostrzeżenia (ms)</label>
                        <input
                          id="thr-warn"
                          type="number"
                          min={50}
                          step={50}
                          value={form.threshold.warningValue}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            setForm({
                              ...form,
                              threshold: {
                                ...form.threshold,
                                mode: 'absolute',
                                warningValue: val,
                                criticalValue:
                                  form.threshold.criticalValue > 0 && form.threshold.criticalValue < val
                                    ? Math.round(val * 1.5)
                                    : form.threshold.criticalValue,
                              },
                            });
                          }}
                        />
                        <span className="field-hint">Ostrzeżenie dopiero gdy odpowiedź trwa dłużej niż ten czas.</span>
                      </div>

                      <div className="field">
                        <label htmlFor="thr-crit">Próg krytyczny (ms)</label>
                        <input
                          id="thr-crit"
                          type="number"
                          min={50}
                          step={50}
                          value={form.threshold.criticalValue}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              threshold: {
                                ...form.threshold,
                                mode: 'absolute',
                                criticalValue: Math.max(0, Number(e.target.value)),
                              },
                            })
                          }
                        />
                        <span className="field-hint">Alarm krytyczny przy przekroczeniu tego czasu lub błędzie HTTP.</span>
                      </div>

                      <div className="field">
                        <label htmlFor="svc-interval">Co ile sekund sprawdzać</label>
                        <input
                          id="svc-interval"
                          type="number"
                          min={5}
                          max={3600}
                          value={form.pollIntervalSec}
                          onChange={(e) =>
                            setForm({ ...form, pollIntervalSec: Math.max(5, Number(e.target.value) || 60) })
                          }
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="simple-http-status">Oczekiwany kod HTTP</label>
                        <select
                          id="simple-http-status"
                          value={form.providerConfig.expectedStatus ?? 0}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                expectedStatus: Number(e.target.value) || 0,
                              },
                            })
                          }
                        >
                          <option value={0}>Dowolny poprawny (2xx / 3xx) — zalecane</option>
                          <option value={200}>Dokładnie 200 OK</option>
                          <option value={204}>Dokładnie 204 No Content</option>
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="form-grid">
                      <div className="field" style={{ gridColumn: '1 / -1' }}>
                        <label htmlFor="simple-ping-host">Host lub adres IP *</label>
                        <input
                          id="simple-ping-host"
                          type="text"
                          required
                          placeholder="np. ezt.lpr.com, 8.8.8.8 lub 192.168.1.1"
                          value={form.providerConfig.pingHost ?? ''}
                          onChange={(e) => handleSimpleTargetChange(e.target.value)}
                          data-testid="simple-target-input"
                        />
                        <span className="field-hint">
                          Możesz wpisać domenę, adres IP lub <code>host:port</code> (np. <code>ezt.lpr.com:443</code> dla TCP ping).
                        </span>
                      </div>

                      <div className="field">
                        <label htmlFor="svc-name">Nazwa wyświetlana</label>
                        <input
                          id="svc-name"
                          type="text"
                          placeholder="np. Ping EZT / Brama DNS"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="simple-ping-method">Tryb Ping</label>
                        <select
                          id="simple-ping-method"
                          value={form.providerConfig.pingMethod ?? 'icmp'}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                pingMethod: e.target.value as 'icmp' | 'tcp',
                              },
                            })
                          }
                        >
                          <option value="icmp">ICMP (klasyczny ping systemowy)</option>
                          <option value="tcp">TCP Ping (połączenie na wybrany port)</option>
                        </select>
                      </div>

                      {(form.providerConfig.pingMethod ?? 'icmp') === 'tcp' && (
                        <div className="field">
                          <label htmlFor="simple-ping-port">Port TCP</label>
                          <input
                            id="simple-ping-port"
                            type="number"
                            min={1}
                            max={65535}
                            value={form.providerConfig.pingPort ?? 443}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                providerConfig: {
                                  ...form.providerConfig,
                                  pingPort: Math.max(1, Math.min(65535, Number(e.target.value) || 443)),
                                },
                              })
                            }
                          />
                        </div>
                      )}

                      <div className="field">
                        <label htmlFor="thr-warn">Próg ostrzeżenia (ms)</label>
                        <input
                          id="thr-warn"
                          type="number"
                          min={10}
                          step={10}
                          value={form.threshold.warningValue}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            setForm({
                              ...form,
                              threshold: {
                                ...form.threshold,
                                mode: 'absolute',
                                warningValue: val,
                                criticalValue:
                                  form.threshold.criticalValue > 0 && form.threshold.criticalValue < val
                                    ? Math.round(val * 2)
                                    : form.threshold.criticalValue,
                              },
                            });
                          }}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="thr-crit">Próg krytyczny (ms)</label>
                        <input
                          id="thr-crit"
                          type="number"
                          min={10}
                          step={10}
                          value={form.threshold.criticalValue}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              threshold: {
                                ...form.threshold,
                                mode: 'absolute',
                                criticalValue: Math.max(0, Number(e.target.value)),
                              },
                            })
                          }
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="svc-interval">Co ile sekund sprawdzać</label>
                        <input
                          id="svc-interval"
                          type="number"
                          min={5}
                          max={3600}
                          value={form.pollIntervalSec}
                          onChange={(e) =>
                            setForm({ ...form, pollIntervalSec: Math.max(5, Number(e.target.value) || 60) })
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>

                {invertedThresholds && (
                  <div className="info-banner" style={{ borderColor: 'var(--status-warning)' }}>
                    Próg krytyczny ({form.threshold.criticalValue} ms) jest niższy niż ostrzegawczy (
                    {form.threshold.warningValue} ms) — przy zapisie zostanie wyrównany automatycznie.
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: ZAAWANSOWANE */}
            {activeTab === 'advanced' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="svc-name">Nazwa wyświetlana *</label>
                    <input
                      id="svc-name"
                      type="text"
                      required
                      value={form.name}
                      placeholder="np. BLIK, Orange Polska lub GitHub"
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="svc-category">Kategoria</label>
                    <input
                      id="svc-category"
                      type="text"
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="svc-provider">Źródło danych (Provider)</label>
                    <select
                      id="svc-provider"
                      value={form.providerType}
                      onChange={(e) => {
                        const providerType = e.target.value as ProviderType;
                        setForm({
                          ...form,
                          providerType,
                          unitLabel: UNIT_DEFAULTS[providerType],
                          threshold: defaultThresholdForProvider(providerType),
                        });
                      }}
                    >
                      <option value="statuspage">Statuspage v2 API (darmowe, oficjalne)</option>
                      <option value="http">Próba HTTPS / curl (czas odpowiedzi ms)</option>
                      <option value="ping">Prosty Ping sieciowy (ICMP / TCP)</option>
                      <option value="rss">Kanał RSS / Atom (darmowe doniesienia i statusy)</option>
                      <option value="downdetector-api">Downdetector Enterprise API v2 (wymaga klucza)</option>
                      <option value="custom-json">Własny endpoint JSON</option>
                      <option value="simulator">Symulator Downdetector (testy lokalne)</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="svc-interval">Interwał sprawdzania (sekundy)</label>
                    <input
                      id="svc-interval"
                      type="number"
                      min={5}
                      max={3600}
                      value={form.pollIntervalSec}
                      onChange={(e) =>
                        setForm({ ...form, pollIntervalSec: Math.max(5, Number(e.target.value) || 60) })
                      }
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="svc-unit">Jednostka metryki</label>
                    <input
                      id="svc-unit"
                      type="text"
                      value={form.unitLabel}
                      onChange={(e) => setForm({ ...form, unitLabel: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="svc-dd-slug">Slug Downdetector (szybki link)</label>
                    <input
                      id="svc-dd-slug"
                      type="text"
                      placeholder="np. blik, orange, pkobp, discord"
                      value={form.downdetectorSlug ?? ''}
                      onChange={(e) => setForm({ ...form, downdetectorSlug: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="svc-dd-domain">Domena Downdetector</label>
                    <select
                      id="svc-dd-domain"
                      value={form.downdetectorDomain ?? defaultDomain}
                      onChange={(e) =>
                        setForm({ ...form, downdetectorDomain: e.target.value as DowndetectorDomain })
                      }
                    >
                      <option value="downdetector.pl">downdetector.pl (Polska)</option>
                      <option value="downdetector.com">downdetector.com (USA / Global)</option>
                      <option value="downdetector.de">downdetector.de (Niemcy)</option>
                      <option value="downdetector.co.uk">downdetector.co.uk (UK)</option>
                      <option value="downdetector.fr">downdetector.fr (Francja)</option>
                    </select>
                  </div>
                </div>

                {/* Provider-specific settings */}
                <div className="panel-card" style={{ padding: 14 }}>
                  <strong style={{ fontSize: '0.86rem' }}>
                    Konfiguracja źródła: {PROVIDER_LABELS[form.providerType]}
                  </strong>

                  {form.providerType === 'downdetector-api' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-company-id">Downdetector Company ID</label>
                        <input
                          id="cfg-company-id"
                          type="text"
                          placeholder="np. 1337"
                          value={form.providerConfig.companyId ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, companyId: e.target.value },
                            })
                          }
                        />
                        <span className="field-hint">
                          Korzysta z poświadczeń OAuth2 z zakładki „API &amp; Kopia”.
                        </span>
                      </div>
                    </div>
                  )}

                  {form.providerType === 'statuspage' && (
                    <div className="field">
                      <label htmlFor="cfg-statuspage-url">URL API v2 (…/api/v2/summary.json)</label>
                      <input
                        id="cfg-statuspage-url"
                        type="url"
                        placeholder="https://www.cloudflarestatus.com/api/v2/summary.json"
                        value={form.providerConfig.statuspageUrl ?? ''}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            providerConfig: { ...form.providerConfig, statuspageUrl: e.target.value },
                          })
                        }
                      />
                    </div>
                  )}

                  {form.providerType === 'rss' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-rss-url">URL kanału RSS / Atom</label>
                        <input
                          id="cfg-rss-url"
                          type="url"
                          placeholder="https://news.google.com/rss/search?q=awaria+BLIK&hl=pl&gl=PL&ceid=PL:pl"
                          value={form.providerConfig.feedUrl ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, feedUrl: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-rss-window">Okno czasu (godziny)</label>
                        <input
                          id="cfg-rss-window"
                          type="number"
                          min={1}
                          max={168}
                          value={form.providerConfig.windowHours ?? 6}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                windowHours: Math.max(1, Number(e.target.value) || 6),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-rss-kw">Filtr słowa kluczowego (opcjonalnie)</label>
                        <input
                          id="cfg-rss-kw"
                          type="text"
                          placeholder="np. awaria"
                          value={form.providerConfig.keywordFilter ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, keywordFilter: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {form.providerType === 'http' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-http-url">Docelowy adres HTTP/HTTPS</label>
                        <input
                          id="cfg-http-url"
                          type="text"
                          placeholder="https://ezt.lpr.com"
                          value={form.providerConfig.targetUrl ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, targetUrl: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-http-status">Oczekiwany kod HTTP (0 = dowolny 2xx/3xx)</label>
                        <input
                          id="cfg-http-status"
                          type="number"
                          min={0}
                          max={599}
                          value={form.providerConfig.expectedStatus ?? 0}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                expectedStatus: Number(e.target.value) || 0,
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-http-timeout">Limit czasu (ms)</label>
                        <input
                          id="cfg-http-timeout"
                          type="number"
                          min={1000}
                          max={30000}
                          value={form.providerConfig.timeoutMs ?? 8000}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                timeoutMs: Math.max(1000, Number(e.target.value) || 8000),
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {form.providerType === 'ping' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-ping-host">Host lub IP</label>
                        <input
                          id="cfg-ping-host"
                          type="text"
                          placeholder="ezt.lpr.com"
                          value={form.providerConfig.pingHost ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, pingHost: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-ping-method">Metoda Ping</label>
                        <select
                          id="cfg-ping-method"
                          value={form.providerConfig.pingMethod ?? 'icmp'}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                pingMethod: e.target.value as 'icmp' | 'tcp',
                              },
                            })
                          }
                        >
                          <option value="icmp">ICMP</option>
                          <option value="tcp">TCP</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-ping-port">Port TCP</label>
                        <input
                          id="cfg-ping-port"
                          type="number"
                          min={1}
                          max={65535}
                          value={form.providerConfig.pingPort ?? 443}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                pingPort: Math.max(1, Math.min(65535, Number(e.target.value) || 443)),
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {form.providerType === 'custom-json' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-json-url">Adres JSON API</label>
                        <input
                          id="cfg-json-url"
                          type="url"
                          placeholder="https://api.example.com/metrics"
                          value={form.providerConfig.jsonUrl ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, jsonUrl: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-json-val">Ścieżka wartości (dot-path)</label>
                        <input
                          id="cfg-json-val"
                          type="text"
                          placeholder="np. stats.reports_15m"
                          value={form.providerConfig.valuePath ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, valuePath: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-json-base">Ścieżka bazy (opcjonalnie)</label>
                        <input
                          id="cfg-json-base"
                          type="text"
                          placeholder="np. stats.baseline"
                          value={form.providerConfig.baselinePath ?? ''}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: { ...form.providerConfig, baselinePath: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {form.providerType === 'simulator' && (
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="cfg-sim-base">Bazowa liczba zgłoszeń</label>
                        <input
                          id="cfg-sim-base"
                          type="number"
                          min={2}
                          max={10000}
                          value={form.providerConfig.simBaseLine ?? 18}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                simBaseLine: Math.max(2, Number(e.target.value) || 18),
                              },
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="cfg-sim-scenario">Scenariusz ruchu</label>
                        <select
                          id="cfg-sim-scenario"
                          value={form.providerConfig.simScenario ?? 'calm'}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              providerConfig: {
                                ...form.providerConfig,
                                simScenario: e.target.value as 'calm' | 'noisy' | 'wave' | 'outage',
                              },
                            })
                          }
                        >
                          <option value="calm">Stabilny (wyzwolenie ręczne przyciskiem „Test skoku”)</option>
                          <option value="wave">Falujący ruch dobowy</option>
                          <option value="noisy">Zmienny / z szumem</option>
                          <option value="outage">Ciągła symulacja awarii</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* Threshold & Alert Rules */}
                <div className="panel-card" style={{ padding: 14 }}>
                  <strong style={{ fontSize: '0.86rem' }}>Reguły limitów i powiadomień</strong>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="thr-mode">Tryb wykrywania przekroczenia</label>
                      <select
                        id="thr-mode"
                        value={form.threshold.mode}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, mode: e.target.value as ThresholdMode },
                          })
                        }
                      >
                        <option value="absolute">Tylko limit bezwzględny (liczba)</option>
                        <option value="both">Limit bezwzględny LUB mnożnik względem bazy</option>
                        <option value="ratio">Tylko mnożnik względem bazy (×)</option>
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="thr-warn">Limit ostrzegawczy ({form.unitLabel})</label>
                      <input
                        id="thr-warn"
                        type="number"
                        min={0}
                        value={form.threshold.warningValue}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, warningValue: Math.max(0, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-crit">Limit krytyczny ({form.unitLabel})</label>
                      <input
                        id="thr-crit"
                        type="number"
                        min={0}
                        value={form.threshold.criticalValue}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, criticalValue: Math.max(0, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-warn-ratio">Mnożnik ostrzeżenia (× bazy)</label>
                      <input
                        id="thr-warn-ratio"
                        type="number"
                        step="0.1"
                        min={1}
                        value={form.threshold.warningRatio}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, warningRatio: Math.max(1, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-crit-ratio">Mnożnik krytyczny (× bazy)</label>
                      <input
                        id="thr-crit-ratio"
                        type="number"
                        step="0.1"
                        min={1}
                        value={form.threshold.criticalRatio}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, criticalRatio: Math.max(1, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-hyst">Histereza (ile norm przed wygaszeniem)</label>
                      <input
                        id="thr-hyst"
                        type="number"
                        min={1}
                        max={10}
                        value={form.threshold.hysteresisPolls}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, hysteresisPolls: Math.max(1, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="thr-cooldown">Cooldown powiadomień (sek.)</label>
                      <input
                        id="thr-cooldown"
                        type="number"
                        min={0}
                        max={86400}
                        value={form.threshold.cooldownSec}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, cooldownSec: Math.max(0, Number(e.target.value)) },
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="toggle-row">
                    <div className="toggle-info">
                      <span className="toggle-title">Alertuj również przy oficjalnym statusie awarii dostawcy</span>
                      <span className="toggle-sub">
                        Wyzwala ostrzeżenie/alarm, gdy Downdetector API lub Statuspage zgłosi status warning/danger.
                      </span>
                    </div>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={form.threshold.alertOnProviderStatus}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            threshold: { ...form.threshold, alertOnProviderStatus: e.target.checked },
                          })
                        }
                      />
                      <span className="switch-slider" />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {testResult && (
              <div
                className="info-banner"
                style={{
                  borderColor: testResult.ok ? 'var(--status-ok)' : 'var(--status-critical)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {testResult.ok ? (
                  <CheckCircle2 size={16} className="text-ok" />
                ) : (
                  <XCircle size={16} className="text-critical" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={handleTest} disabled={testing}>
              <FlaskConical size={14} />
              {testing ? 'Testuję połączenie...' : 'Testuj połączenie'}
            </button>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Anuluj
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving || !canSubmit}>
                {saving ? 'Zapisywanie...' : initialService ? 'Zapisz zmiany' : 'Dodaj usługę'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
