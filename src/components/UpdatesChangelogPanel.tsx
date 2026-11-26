import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  ReleaseChangelogEntry,
  UpdateConfig,
  UpdateStatusSnapshot,
} from '@shared/types';
import { formatDateTime } from '../utils/formatters';

interface UpdatesChangelogPanelProps {
  updateConfig: UpdateConfig;
  status: UpdateStatusSnapshot | null;
  onChangeUpdateConfig: (next: UpdateConfig) => void;
  onCheckNow: () => Promise<void>;
  onDownloadNow: () => Promise<void>;
  onInstallNow: () => Promise<void>;
  onOpenExternal: (url: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const PHASE_LABELS: Record<UpdateStatusSnapshot['phase'], string> = {
  idle: 'Gotowy do sprawdzenia',
  checking: 'Sprawdzanie nowej wersji na GitHub...',
  'up-to-date': 'Masz najnowszą wersję',
  available: 'Dostępna nowa wersja',
  downloading: 'Pobieranie aktualizacji...',
  downloaded: 'Gotowa do instalacji',
  installing: 'Instalowanie i restartowanie...',
  error: 'Błąd sprawdzania / pobierania',
};

const ChangelogMarkdownBody: React.FC<{ body: string }> = ({ body }) => {
  const lines = body.split(/\r?\n/);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return null;
        if (line.startsWith('### ')) {
          return (
            <strong
              key={idx}
              style={{
                color: 'var(--text-primary)',
                fontSize: '0.84rem',
                marginTop: idx > 0 ? 6 : 0,
              }}
            >
              {line.slice(4)}
            </strong>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          const itemText = line.slice(2);
          const boldMatch = itemText.match(/^\*\*(.+?)\*\*:\s*(.*)$/);
          return (
            <div key={idx} style={{ paddingLeft: 12, position: 'relative', lineHeight: 1.45 }}>
              <span style={{ position: 'absolute', left: 0, color: 'var(--accent)' }}>•</span>
              {boldMatch ? (
                <>
                  <strong style={{ color: 'var(--text-primary)' }}>{boldMatch[1]}:</strong> {boldMatch[2]}
                </>
              ) : (
                itemText.replace(/\*\*/g, '')
              )}
            </div>
          );
        }
        return (
          <p key={idx} style={{ margin: 0, lineHeight: 1.45 }}>
            {line.replace(/\*\*/g, '')}
          </p>
        );
      })}
    </div>
  );
};

export const UpdatesChangelogPanel: React.FC<UpdatesChangelogPanelProps> = ({
  updateConfig,
  status,
  onChangeUpdateConfig,
  onCheckNow,
  onDownloadNow,
  onInstallNow,
  onOpenExternal,
}) => {
  const [changelogTab, setChangelogTab] = useState<'combined' | 'github' | 'local'>('combined');
  const [checking, setChecking] = useState(false);

  const repoClean = (updateConfig.repo || '').trim();
  const repoUrl = repoClean.includes('/') ? `https://github.com/${repoClean}` : null;
  const releasesUrl = repoUrl ? `${repoUrl}/releases` : null;

  const entries = useMemo<ReleaseChangelogEntry[]>(() => {
    if (!status) return [];
    if (changelogTab === 'local') return status.localChangelog;
    if (changelogTab === 'github') return status.remoteReleases;

    // Combined: prefer GitHub releases when available, merge local entries for versions not in remote list
    const byVersion = new Map<string, ReleaseChangelogEntry>();
    for (const loc of status.localChangelog) {
      byVersion.set(loc.version, loc);
    }
    for (const rem of status.remoteReleases) {
      byVersion.set(rem.version, rem);
    }
    return Array.from(byVersion.values());
  }, [status, changelogTab]);

  const handleCheckClick = async () => {
    setChecking(true);
    try {
      await onCheckNow();
    } finally {
      setChecking(false);
    }
  };

  const phase = status?.phase ?? 'idle';
  const statusChipClass =
    phase === 'up-to-date' || phase === 'downloaded'
      ? 'status-ok'
      : phase === 'available' || phase === 'downloading' || phase === 'checking'
        ? 'status-warning'
        : phase === 'error'
          ? 'status-critical'
          : 'status-unknown';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="updates-changelog-panel">
      <div className="page-header">
        <div className="page-title-group">
          <h2>Changelog i informacja o wersji</h2>
          <p>
            Zarządzanie automatycznymi aktualizacjami z GitHub Releases, weryfikacja SHA-256 oraz pełna historia zmian.
          </p>
        </div>

        <div className="toolbar-row">
          {repoUrl && (
            <button type="button" className="btn" onClick={() => onOpenExternal(repoUrl)}>
              <ExternalLink size={14} /> Repozytorium GitHub
            </button>
          )}
          {releasesUrl && (
            <button type="button" className="btn" onClick={() => onOpenExternal(releasesUrl)}>
              <History size={14} /> GitHub Releases
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={checking || phase === 'checking' || phase === 'downloading'}
            onClick={() => void handleCheckClick()}
            data-testid="btn-check-updates"
          >
            {checking || phase === 'checking' ? (
              <Loader2 size={14} />
            ) : (
              <RefreshCw size={14} />
            )}
            Sprawdź aktualizacje
          </button>
        </div>
      </div>

      <div className="panel-grid">
        {/* Version & Live Update Status Card */}
        <section className="panel-card">
          <h3>
            <Info size={17} /> Informacja o wersji i status aktualizacji
          </h3>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span className="metric-number mono" data-testid="current-app-version">
                v{status?.currentVersion ?? '1.1.6'}
              </span>
              <span className={`status-chip ${statusChipClass}`}>
                {PHASE_LABELS[phase]}
              </span>
            </div>

            {status?.sha256Verified && (
              <span className="status-chip status-ok" title="Suma kontrolna pobranej paczki zgadza się z manifestem latest.json">
                <ShieldCheck size={13} /> SHA-256 zweryfikowane
              </span>
            )}
          </div>

          <div className="info-banner" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            <div>
              <div className="field-hint">Producent</div>
              <strong>made by Misiek</strong>
            </div>
            <div>
              <div className="field-hint">Platforma</div>
              <strong className="mono">{status?.platformKey ?? 'win32-x64'}</strong>
            </div>
            <div>
              <div className="field-hint">Tryb uruchomienia</div>
              <strong>{status?.isPackaged ? 'Zainstalowana (.exe)' : 'Deweloperski'}</strong>
            </div>
            <div>
              <div className="field-hint">Ostatnie sprawdzenie</div>
              <strong className="mono">{formatDateTime(status?.lastCheckedAt)}</strong>
            </div>
            <div>
              <div className="field-hint">Repozytorium</div>
              <strong className="mono">{updateConfig.repo || '—'}</strong>
            </div>
          </div>

          {phase === 'downloading' && status && (
            <div className="limit-bar-wrap">
              <div className="limit-bar-labels mono">
                <span>Pobieranie v{status.availableVersion}...</span>
                <span>
                  {status.downloadPercent}% ({formatBytes(status.downloadedBytes)} /{' '}
                  {formatBytes(status.totalBytes)})
                </span>
              </div>
              <div className="limit-bar-track">
                <div
                  className="limit-bar-fill"
                  style={{ width: `${status.downloadPercent}%`, backgroundColor: 'var(--accent)' }}
                />
              </div>
            </div>
          )}

          {phase === 'available' && status?.availableVersion && (
            <div className="info-banner" style={{ borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={15} className="text-accent" />
                  Dostępna nowa wersja: v{status.availableVersion}
                </strong>
                <div className="toolbar-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void onDownloadNow()}
                    data-testid="btn-download-update"
                  >
                    <Download size={13} /> Pobierz teraz
                  </button>
                  {status.releaseUrl && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOpenExternal(status.releaseUrl!)}
                    >
                      <ExternalLink size={13} /> Szczegóły na GitHub
                    </button>
                  )}
                </div>
              </div>
              {status.releaseNotes && <ChangelogMarkdownBody body={status.releaseNotes} />}
            </div>
          )}

          {phase === 'downloaded' && status?.availableVersion && (
            <div className="info-banner" style={{ borderColor: 'var(--status-ok)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={15} className="text-ok" />
                  Wersja v{status.availableVersion} pobrana i gotowa do instalacji!
                </strong>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void onInstallNow()}
                  data-testid="btn-install-update"
                >
                  <RotateCw size={13} /> Zainstaluj i uruchom ponownie
                </button>
              </div>
              <span className="field-hint">
                Twoja konfiguracja usług, motywy i historia alertów są przechowywane osobno i zostaną w pełni zachowane.
              </span>
            </div>
          )}

          {status?.error && (
            <div className="info-banner" style={{ borderColor: 'var(--status-critical)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <XCircle size={16} className="text-critical" />
              <span>{status.error}</span>
            </div>
          )}
        </section>

        {/* Auto-Update Settings Card */}
        <section className="panel-card">
          <h3>
            <RotateCw size={17} /> Ustawienia automatycznej aktualizacji
          </h3>
          <p className="panel-desc">
            Aplikacja pobiera manifest <code>latest.json</code> z GitHub Releases, weryfikuje SHA-256 paczki ZIP i bezpiecznie aktualizuje pliki wykonywalne.
          </p>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Automatyczne sprawdzanie aktualizacji</span>
              <span className="toggle-sub">Sprawdza nowe wydania po uruchomieniu oraz cyklicznie w tle.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={updateConfig.autoCheck}
                onChange={(e) => onChangeUpdateConfig({ ...updateConfig, autoCheck: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Automatyczne pobieranie w tle</span>
              <span className="toggle-sub">Gdy pojawi się nowsza wersja, pobiera ją i sprawdza SHA-256 bez pytania.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={updateConfig.autoDownload}
                onChange={(e) => onChangeUpdateConfig({ ...updateConfig, autoDownload: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Automatyczna instalacja po pobraniu / przy zamknięciu</span>
              <span className="toggle-sub">
                Po pobraniu proponuje automatyczny restart lub instaluje paczkę automatycznie przy wyjściu z aplikacji.
              </span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={updateConfig.autoInstall}
                onChange={(e) => onChangeUpdateConfig({ ...updateConfig, autoInstall: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="upd-repo">Repozytorium GitHub (owner/repo)</label>
              <input
                id="upd-repo"
                type="text"
                value={updateConfig.repo}
                placeholder="michaldaszewski-oss/downguard"
                onChange={(e) => onChangeUpdateConfig({ ...updateConfig, repo: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="upd-interval">Częstotliwość sprawdzania</label>
              <select
                id="upd-interval"
                value={updateConfig.checkIntervalHours}
                onChange={(e) =>
                  onChangeUpdateConfig({
                    ...updateConfig,
                    checkIntervalHours: Math.max(1, Number(e.target.value) || 4),
                  })
                }
              >
                <option value={1}>Co 1 godzinę</option>
                <option value={4}>Co 4 godziny (zalecane)</option>
                <option value={12}>Co 12 godzin</option>
                <option value={24}>Raz na dobę</option>
              </select>
            </div>
          </div>
        </section>
      </div>

      {/* Changelog Timeline */}
      <section className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3>
            <History size={17} /> Historia zmian (Changelog)
          </h3>

          <div className="segmented" role="group" aria-label="Źródło changelogu">
            <button
              type="button"
              className={changelogTab === 'combined' ? 'active' : ''}
              onClick={() => setChangelogTab('combined')}
            >
              Wszystkie ({entries.length})
            </button>
            <button
              type="button"
              className={changelogTab === 'local' ? 'active' : ''}
              onClick={() => setChangelogTab('local')}
            >
              Wbudowany CHANGELOG.md ({status?.localChangelog.length ?? 0})
            </button>
            <button
              type="button"
              className={changelogTab === 'github' ? 'active' : ''}
              onClick={() => setChangelogTab('github')}
            >
              GitHub Releases ({status?.remoteReleases.length ?? 0})
            </button>
          </div>
        </div>

        {entries.length === 0 ? (
          <div className="info-banner">
            Brak wpisów w tej zakładce. Kliknij <strong>„Sprawdź aktualizacje”</strong>, aby pobrać listę wydań z GitHub.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {entries.map((entry) => {
              const isCurrent = status?.currentVersion === entry.version;
              return (
                <article
                  key={`${entry.source}-${entry.version}`}
                  className="info-banner"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    borderColor: isCurrent ? 'var(--accent)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem', color: 'var(--text-primary)' }}>
                        {entry.title}
                      </strong>
                      <span className="provider-tag mono">{entry.tag}</span>
                      {isCurrent && (
                        <span className="status-chip status-ok">Zainstalowana</span>
                      )}
                      <span className="provider-tag">
                        {entry.source === 'github' ? 'GitHub Release' : 'CHANGELOG.md'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {entry.date && (
                        <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {entry.date}
                        </span>
                      )}
                      {entry.url && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => onOpenExternal(entry.url!)}
                        >
                          <ExternalLink size={13} /> GitHub
                        </button>
                      )}
                    </div>
                  </div>

                  {entry.body ? (
                    <ChangelogMarkdownBody body={entry.body} />
                  ) : (
                    <span className="text-muted">Brak dodatkowego opisu dla tego wydania.</span>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
