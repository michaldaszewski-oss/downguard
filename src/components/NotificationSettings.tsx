import React, { useRef } from 'react';
import { AppWindow, Bell, BellRing, Moon, Upload, Volume2 } from 'lucide-react';
import { NotificationConfig, SoundPreset } from '@shared/types';
import { formatAlertTemplate } from '@shared/evaluator';
import { soundEngine } from '../utils/soundEngine';

interface NotificationSettingsProps {
  config: NotificationConfig;
  onChange: (next: NotificationConfig) => void;
  onSendTestNotification: (severity: 'warning' | 'critical') => Promise<void>;
}

const TEMPLATE_TOKENS = [
  '{severityEmoji}',
  '{service}',
  '{statusLabel}',
  '{value}',
  '{unit}',
  '{threshold}',
  '{baseline}',
  '{ratio}',
  '{time}',
  '{reasons}',
];

export const NotificationSettings: React.FC<NotificationSettingsProps> = ({
  config,
  onChange,
  onSendTestNotification,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const update = (patch: Partial<NotificationConfig>) => {
    onChange({ ...config, ...patch });
  };

  const previewVars = {
    service: 'Orange Polska',
    value: 192,
    threshold: 140,
    baseline: 18,
    ratio: 10.7,
    unit: 'zgłoszeń',
    status: 'critical' as const,
    severity: 'critical' as const,
    reasons: ['Przekroczono limit krytyczny (192 ≥ 140 zgłoszeń)'],
    timestamp: new Date().toISOString(),
  };

  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      alert('Plik dźwiękowy jest zbyt duży (maks. 4 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update({
          sound: {
            ...config.sound,
            preset: 'custom',
            customAudioDataUrl: reader.result,
            customAudioName: file.name,
          },
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const appendToken = (field: 'titleTemplate' | 'bodyTemplate', token: string) => {
    update({ [field]: `${config[field]} ${token}`.trim() });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div className="page-title-group">
          <h2>Powiadomienia, Dźwięki i Zasobnik</h2>
          <p>
            Skonfiguruj natywne powiadomienia Windows, szablony treści, alarmy dźwiękowe, ciszę nocną oraz ikonę w zasobniku.
          </p>
        </div>

        <div className="toolbar-row">
          <button
            type="button"
            className="btn btn-warning"
            onClick={() => void onSendTestNotification('warning')}
          >
            <BellRing size={14} /> Test: Ostrzeżenie
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void onSendTestNotification('critical')}
          >
            <BellRing size={14} /> Test: Alarm krytyczny
          </button>
        </div>
      </div>

      <div className="panel-grid">
        {/* Core Notification Behavior */}
        <section className="panel-card">
          <h3>
            <Bell size={17} /> Kanały i reguły powiadomień
          </h3>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Włącz system powiadomień</span>
              <span className="toggle-sub">Główny przełącznik dla wszystkich alertów w aplikacji.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Natywne powiadomienia systemowe (Windows Toast)</span>
              <span className="toggle-sub">Pojawiają się nawet gdy okno jest zminimalizowane do zasobnika.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.desktopToast}
                onChange={(e) => update({ desktopToast: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Baner alertu wewnątrz okna aplikacji</span>
              <span className="toggle-sub">Natychmiastowy podgląd zdarzenia w prawym dolnym rogu okna.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.inAppBanner}
                onChange={(e) => update({ inAppBanner: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Powiadamiaj o powrocie do normy (Recovery)</span>
              <span className="toggle-sub">Wysyła zielony alert, gdy liczba zgłoszeń spadnie poniżej progu.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.notifyOnRecovery}
                onChange={(e) => update({ notifyOnRecovery: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Powiadamiaj o błędach pobierania danych</span>
              <span className="toggle-sub">Informuje o utracie łączności z API lub przekroczeniu czasu odpowiedzi.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.notifyOnError}
                onChange={(e) => update({ notifyOnError: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="field">
            <label htmlFor="notif-min-sev">Minimalny poziom ważności alertu</label>
            <select
              id="notif-min-sev"
              value={config.minSeverity}
              onChange={(e) => update({ minSeverity: e.target.value as 'warning' | 'critical' })}
            >
              <option value="warning">Ostrzeżenia i Alarmy krytyczne</option>
              <option value="critical">Wyłącznie Alarmy krytyczne</option>
            </select>
          </div>
        </section>

        {/* Sound Customization */}
        <section className="panel-card">
          <h3>
            <Volume2 size={17} /> Dźwięk alarmu
          </h3>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Odtwarzaj dźwięk przy alercie</span>
              <span className="toggle-sub">Własny syntezator Web Audio lub Twój plik WAV/MP3/OGG.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.sound.enabled}
                onChange={(e) => update({ sound: { ...config.sound, enabled: e.target.checked } })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="sound-preset">Sygnał dźwiękowy</label>
              <select
                id="sound-preset"
                value={config.sound.preset}
                onChange={(e) =>
                  update({ sound: { ...config.sound, preset: e.target.value as SoundPreset } })
                }
              >
                <option value="sonar">Sonar (wyraźny, profesjonalny)</option>
                <option value="chime">Dzwonek Chime (łagodny akord)</option>
                <option value="pulse">Impuls NOC (krótki potrójny)</option>
                <option value="siren">Syrena alarmowa</option>
                <option value="subtle">Subtelny sygnał</option>
                <option value="custom">Własny plik audio</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="sound-repeat">Liczba powtórzeń: {config.sound.repeatCount}×</label>
              <input
                id="sound-repeat"
                type="range"
                min={1}
                max={3}
                value={config.sound.repeatCount}
                onChange={(e) =>
                  update({ sound: { ...config.sound, repeatCount: Number(e.target.value) } })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="sound-vol">Głośność: {Math.round(config.sound.volume * 100)}%</label>
              <input
                id="sound-vol"
                type="range"
                min={5}
                max={100}
                value={Math.round(config.sound.volume * 100)}
                onChange={(e) =>
                  update({ sound: { ...config.sound, volume: Number(e.target.value) / 100 } })
                }
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              onClick={() => void soundEngine.play(config.sound, config.sound.preset)}
            >
              <Volume2 size={14} /> Odtwórz podgląd dźwięku
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/wav,audio/mpeg,audio/ogg,audio/mp3"
              style={{ display: 'none' }}
              onChange={handleAudioUpload}
            />
            <button
              type="button"
              className="btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} /> Wgraj własny dźwięk (WAV/MP3)
            </button>
          </div>

          {config.sound.customAudioName && (
            <div className="field-hint">
              Wgrany plik: <strong>{config.sound.customAudioName}</strong>
            </div>
          )}
        </section>

        {/* Custom Message Templates */}
        <section className="panel-card">
          <h3>Personalizacja treści powiadomień</h3>
          <p className="panel-desc">
            Kliknij dowolny znacznik poniżej, aby wstawić go do treści komunikatu.
          </p>

          <div className="field">
            <label htmlFor="tpl-title">Szablon tytułu powiadomienia</label>
            <input
              id="tpl-title"
              type="text"
              value={config.titleTemplate}
              onChange={(e) => update({ titleTemplate: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="tpl-body">Szablon treści powiadomienia</label>
            <textarea
              id="tpl-body"
              value={config.bodyTemplate}
              onChange={(e) => update({ bodyTemplate: e.target.value })}
            />
          </div>

          <div className="token-chips">
            {TEMPLATE_TOKENS.map((tok) => (
              <button
                key={tok}
                type="button"
                className="token-chip"
                onClick={() => appendToken('bodyTemplate', tok)}
                title="Kliknij aby dodać do treści"
              >
                {tok}
              </button>
            ))}
          </div>

          <div className="info-banner">
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginBottom: 4 }}>
              Podgląd na żywo:
            </div>
            <strong>{formatAlertTemplate(config.titleTemplate, previewVars)}</strong>
            <div style={{ marginTop: 2 }}>{formatAlertTemplate(config.bodyTemplate, previewVars)}</div>
          </div>
        </section>

        {/* Quiet Hours & System Tray */}
        <section className="panel-card">
          <h3>
            <Moon size={17} /> Cisza nocna i zasobnik systemowy
          </h3>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Tryb Nie Przeszkadzać (DND)</span>
              <span className="toggle-sub">Tymczasowo wstrzymuje wszystkie powiadomienia i dźwięki.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.dndActive}
                onChange={(e) => update({ dndActive: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Harmonogram ciszy nocnej</span>
              <span className="toggle-sub">Wycisza powiadomienia w wybranych godzinach.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.quietHours.enabled}
                onChange={(e) =>
                  update({ quietHours: { ...config.quietHours, enabled: e.target.checked } })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="qh-start">Początek ciszy</label>
              <input
                id="qh-start"
                type="time"
                value={config.quietHours.start}
                onChange={(e) =>
                  update({ quietHours: { ...config.quietHours, start: e.target.value } })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="qh-end">Koniec ciszy</label>
              <input
                id="qh-end"
                type="time"
                value={config.quietHours.end}
                onChange={(e) =>
                  update({ quietHours: { ...config.quietHours, end: e.target.value } })
                }
              />
            </div>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Przepuszczaj alarmy krytyczne w ciszy nocnej</span>
              <span className="toggle-sub">Krytyczne awarie nadal wywołają alarm mimo ciszy nocnej.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.quietHours.allowCriticalOverride}
                onChange={(e) =>
                  update({
                    quietHours: { ...config.quietHours, allowCriticalOverride: e.target.checked },
                  })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>

          <h3 style={{ marginTop: 8 }}>
            <AppWindow size={16} /> Zachowanie w zasobniku Windows (Tray)
          </h3>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Minimalizuj do zasobnika</span>
              <span className="toggle-sub">Aplikacja działa cicho w tle po zminimalizowaniu.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.tray.minimizeToTray}
                onChange={(e) =>
                  update({ tray: { ...config.tray, minimizeToTray: e.target.checked } })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Przycisk „X” chowa do zasobnika</span>
              <span className="toggle-sub">Zamiast zamykać monitoring, chowa okno obok zegara.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.tray.closeToTray}
                onChange={(e) =>
                  update({ tray: { ...config.tray, closeToTray: e.target.checked } })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Dynamiczny kolor ikony w zasobniku</span>
              <span className="toggle-sub">Zielony = OK, Pomarańczowy = Ostrzeżenie, Czerwony = Alarm.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={config.tray.dynamicColorIcon}
                onChange={(e) =>
                  update({ tray: { ...config.tray, dynamicColorIcon: e.target.checked } })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
