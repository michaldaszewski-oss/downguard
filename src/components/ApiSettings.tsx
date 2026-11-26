import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Upload,
  XCircle,
} from 'lucide-react';
import { DEFAULT_THRESHOLD_REPORTS } from '@shared/catalog';
import { DowndetectorApiConfig, DowndetectorDomain, ServiceMonitor } from '@shared/types';

interface ApiSettingsProps {
  apiConfig: DowndetectorApiConfig;
  onChangeApiConfig: (next: DowndetectorApiConfig) => void;
  onTestApi: (cfg: DowndetectorApiConfig) => Promise<{ ok: boolean; message: string }>;
  onSearchCompanies: (
    query: string,
  ) => Promise<Array<{ id: string; name: string; slug: string; site?: string }>>;
  onQuickAddCompany: (service: ServiceMonitor) => Promise<void>;
  onExportFullConfig: () => Promise<void>;
  onImportFullConfig: () => Promise<void>;
  onResetAllConfig: () => Promise<void>;
}

export const ApiSettings: React.FC<ApiSettingsProps> = ({
  apiConfig,
  onChangeApiConfig,
  onTestApi,
  onSearchCompanies,
  onQuickAddCompany,
  onExportFullConfig,
  onImportFullConfig,
  onResetAllConfig,
}) => {
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [companies, setCompanies] = useState<
    Array<{ id: string; name: string; slug: string; site?: string }>
  >([]);

  const handleTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const res = await onTestApi(apiConfig);
      setTestMsg(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const found = await onSearchCompanies(searchTerm.trim());
      setCompanies(found);
      if (found.length === 0) {
        setSearchError('Brak wyników dla podanej frazy.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
      setCompanies([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div className="page-title-group">
          <h2>Downdetector API v2 &amp; Kopia Konfiguracji</h2>
          <p>
            Oficjalna integracja OAuth2 z Downdetector Enterprise API oraz eksport/import pełnej konfiguracji aplikacji.
          </p>
        </div>
      </div>

      <div className="info-banner">
        <strong>Informacja o źródłach danych:</strong> Publiczne strony <code>downdetector.pl</code> i{' '}
        <code>downdetector.com</code> są chronione przez Cloudflare (HTTP 403 challenge), dlatego DownGuard nie
        obchodzi zabezpieczeń anty-botowych. Aplikacja wspiera oficjalne <strong>Downdetector Enterprise API v2</strong>{' '}
        (po wpisaniu klucza poniżej), a bez klucza działa od razu z darmowymi oficjalnymi API <strong>Statuspage v2</strong>,
        kanałami <strong>RSS/Atom</strong>, monitorowaniem <strong>HTTP Ping</strong>, własnym <strong>JSON API</strong>,
        wbudowanym <strong>Symulatorem</strong> oraz szybkimi linkami otwierającymi stronę usługi na{' '}
        <code>downdetector.pl</code> w Twojej przeglądarce.
      </div>

      <div className="panel-grid">
        <section className="panel-card">
          <h3>
            <KeyRound size={17} /> Poświadczenia Downdetector Enterprise API v2
          </h3>
          <p className="panel-desc">
            Autoryzacja OAuth 2.0 (<code>client_credentials</code> → JWT Bearer token odświeżany automatycznie).
          </p>

          <div className="field">
            <label htmlFor="dd-base-url">Bazowy adres API</label>
            <input
              id="dd-base-url"
              type="url"
              value={apiConfig.baseUrl}
              onChange={(e) => onChangeApiConfig({ ...apiConfig, baseUrl: e.target.value })}
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="dd-client-id">Client ID</label>
              <input
                id="dd-client-id"
                type="text"
                placeholder="Wklej Client ID..."
                value={apiConfig.clientId}
                onChange={(e) => onChangeApiConfig({ ...apiConfig, clientId: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="dd-client-secret">Client Secret</label>
              <input
                id="dd-client-secret"
                type="password"
                placeholder="Wklej Client Secret..."
                value={apiConfig.clientSecret}
                onChange={(e) => onChangeApiConfig({ ...apiConfig, clientSecret: e.target.value })}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="dd-default-domain">Domyślna domena szybkich linków Downdetector</label>
            <select
              id="dd-default-domain"
              value={apiConfig.defaultCountryDomain}
              onChange={(e) =>
                onChangeApiConfig({
                  ...apiConfig,
                  defaultCountryDomain: e.target.value as DowndetectorDomain,
                })
              }
            >
              <option value="downdetector.pl">downdetector.pl (Polska)</option>
              <option value="downdetector.com">downdetector.com (USA / Global)</option>
              <option value="downdetector.de">downdetector.de (Niemcy)</option>
              <option value="downdetector.co.uk">downdetector.co.uk (UK)</option>
              <option value="downdetector.fr">downdetector.fr (Francja)</option>
            </select>
          </div>

          <div className="toolbar-row">
            <button type="button" className="btn btn-primary" onClick={handleTest} disabled={testing}>
              <FlaskConical size={14} /> {testing ? 'Sprawdzam...' : 'Testuj połączenie API'}
            </button>
          </div>

          {testMsg && (
            <div
              className="info-banner"
              style={{
                borderColor: testMsg.ok ? 'var(--status-ok)' : 'var(--status-critical)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {testMsg.ok ? (
                <CheckCircle2 size={16} className="text-ok" />
              ) : (
                <XCircle size={16} className="text-critical" />
              )}
              <span>{testMsg.message}</span>
            </div>
          )}
        </section>

        <section className="panel-card">
          <h3>
            <Search size={17} /> Wyszukiwarka firm w Downdetector API
          </h3>
          <p className="panel-desc">
            Po wpisaniu poświadczeń API możesz wyszukać oficjalne ID firmy i dodać ją jednym kliknięciem.
          </p>

          <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="search-input"
              style={{ paddingLeft: 10, flex: 1 }}
              placeholder="np. Orange, Play, Steam, AWS..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <button type="submit" className="btn" disabled={searching || !searchTerm.trim()}>
              <Search size={14} /> {searching ? 'Szukam...' : 'Szukaj'}
            </button>
          </form>

          {searchError && <div className="info-banner">{searchError}</div>}

          {companies.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
              {companies.map((c) => (
                <div key={c.id} className="profile-item">
                  <div>
                    <strong>{c.name}</strong>
                    <div className="mono" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      ID: {c.id} · slug: {c.slug || '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() =>
                      void onQuickAddCompany({
                        id: `svc-dd-${c.id}-${Date.now()}`,
                        name: c.name,
                        category: 'Downdetector',
                        providerType: 'downdetector-api',
                        enabled: true,
                        muted: false,
                        pollIntervalSec: 120,
                        unitLabel: 'zgłoszeń',
                        downdetectorSlug: c.slug,
                        downdetectorDomain: apiConfig.defaultCountryDomain,
                        providerConfig: { companyId: c.id },
                        threshold: { ...DEFAULT_THRESHOLD_REPORTS },
                      })
                    }
                  >
                    <Plus size={13} /> Monitoruj
                  </button>
                </div>
              ))}
            </div>
          )}

          <h3 style={{ marginTop: 12 }}>Kopia zapasowa i przenoszenie konfiguracji</h3>
          <p className="panel-desc">
            Zapisz całą listę usług, progów, ustawień powiadomień oraz profili layoutu do jednego pliku JSON.
          </p>

          <div className="toolbar-row">
            <button type="button" className="btn" onClick={() => void onExportFullConfig()}>
              <Download size={14} /> Eksportuj pełną konfigurację
            </button>
            <button type="button" className="btn" onClick={() => void onImportFullConfig()}>
              <Upload size={14} /> Importuj konfigurację
            </button>
            <button type="button" className="btn btn-danger" onClick={() => void onResetAllConfig()}>
              <RotateCcw size={14} /> Przywróć domyślne
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
