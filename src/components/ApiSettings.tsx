import React from 'react';
import { CheckCircle2, Download, Globe, RotateCcw, Upload } from 'lucide-react';
import { DowndetectorApiConfig, DowndetectorDomain } from '@shared/types';

interface ApiSettingsProps {
  apiConfig: DowndetectorApiConfig;
  onChangeApiConfig: (next: DowndetectorApiConfig) => void;
  onExportFullConfig: () => Promise<void>;
  onImportFullConfig: () => Promise<void>;
  onResetAllConfig: () => Promise<void>;
}

export const ApiSettings: React.FC<ApiSettingsProps> = ({
  apiConfig,
  onChangeApiConfig,
  onExportFullConfig,
  onImportFullConfig,
  onResetAllConfig,
}) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div className="page-title-group">
          <h2>Darmowe źródła API &amp; Kopia konfiguracji</h2>
          <p>
            DownGuard działa w 100% na darmowych, otwartych źródłach — bez zakładania konta, loginu, hasła ani płatnych kluczy API.
          </p>
        </div>
      </div>

      <div className="panel-grid">
        <section className="panel-card">
          <h3>
            <Globe size={17} /> Aktywne darmowe źródła danych
          </h3>
          <p className="panel-desc">
            Wszystkie poniższe źródła działają od razu po zainstalowaniu aplikacji bez żadnej autoryzacji:
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[
              {
                title: 'Oficjalne Statuspage API v2',
                desc: 'Cloudflare, GitHub, Discord, OpenAI, Anthropic, Atlassian, Shopify, Dropbox, Reddit i automatyczne wykrywanie online.',
              },
              {
                title: 'Oficjalne API Latarnia KSeF (Ministerstwo Finansów)',
                desc: 'Bezpośredni publiczny status systemu KSeF (api-latarnia.ksef.mf.gov.pl/status) + komunikaty MF.',
              },
              {
                title: 'Prosty Ping (ICMP / TCP) oraz próba HTTPS / curl',
                desc: 'Bezpośrednie pomiary czasu odpowiedzi w ms i kodów HTTP dla dowolnej strony (np. ezt.lpr.com) lub adresu IP.',
              },
              {
                title: 'Darmowe kanały RSS / Atom i doniesienia o awariach',
                desc: 'Monitorowanie polskich usług (BLIK, ePUAP, e-Doręczenia, banki, telekomy, InPost, Allegro) + własne endpointy JSON.',
              },
            ].map((item) => (
              <div key={item.title} className="info-banner" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <CheckCircle2 size={16} className="text-ok" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong style={{ color: 'var(--text-primary)' }}>{item.title}</strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>{item.desc}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="field" style={{ marginTop: 6 }}>
            <label htmlFor="dd-default-domain">Domyślna domena szybkich linków Downdetector w przeglądarce</label>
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
            <span className="field-hint">
              Używana przez przycisk podglądu na kartach usług do otwarcia strony statusu w Twojej przeglądarce.
            </span>
          </div>
        </section>

        <section className="panel-card">
          <h3>Kopia zapasowa i przenoszenie konfiguracji</h3>
          <p className="panel-desc">
            Zapisz całą listę czujek, progów, ustawień powiadomień oraz profili layoutu do jednego pliku JSON, aby łatwo przenieść konfigurację na inny komputer.
          </p>

          <div className="toolbar-row">
            <button type="button" className="btn btn-primary" onClick={() => void onExportFullConfig()}>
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
