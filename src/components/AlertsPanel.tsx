import React, { useMemo, useState } from 'react';
import { Check, CheckCheck, Download, Trash2 } from 'lucide-react';
import { AlertEvent, AlertSeverity } from '@shared/types';
import { ALERT_SEVERITY_LABELS, formatDateTime, formatNumber } from '../utils/formatters';

interface AlertsPanelProps {
  alerts: AlertEvent[];
  onAcknowledge: (id: string) => void;
  onClearAll: () => void;
  onExportAlerts: () => void;
}

export const AlertsPanel: React.FC<AlertsPanelProps> = ({
  alerts,
  onAcknowledge,
  onClearAll,
  onExportAlerts,
}) => {
  const [filterSeverity, setFilterSeverity] = useState<'all' | AlertSeverity>('all');
  const [onlyUnacked, setOnlyUnacked] = useState(false);

  const visible = useMemo(() => {
    return alerts.filter((a) => {
      if (filterSeverity !== 'all' && a.severity !== filterSeverity) return false;
      if (onlyUnacked && a.acknowledged) return false;
      return true;
    });
  }, [alerts, filterSeverity, onlyUnacked]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="page-header">
        <div className="page-title-group">
          <h2>Historia Alertów i Zdarzeń</h2>
          <p>Pełny dziennik przekroczeń progów, powrotów do normy oraz testów powiadomień.</p>
        </div>

        <div className="toolbar-row">
          <select
            className="profile-select"
            value={filterSeverity}
            onChange={(e) => setFilterSeverity(e.target.value as 'all' | AlertSeverity)}
            aria-label="Filtruj według ważności"
          >
            <option value="all">Wszystkie poziomy ({alerts.length})</option>
            <option value="critical">Krytyczne</option>
            <option value="warning">Ostrzeżenia</option>
            <option value="recovery">Powrót do normy</option>
            <option value="error">Błędy połączenia</option>
          </select>

          <button
            type="button"
            className={`btn ${onlyUnacked ? 'btn-active' : ''}`}
            onClick={() => setOnlyUnacked(!onlyUnacked)}
          >
            <CheckCheck size={14} /> Tylko niepotwierdzone
          </button>

          <button type="button" className="btn" onClick={onExportAlerts} disabled={alerts.length === 0}>
            <Download size={14} /> Eksport JSON
          </button>

          <button type="button" className="btn btn-danger" onClick={onClearAll} disabled={alerts.length === 0}>
            <Trash2 size={14} /> Wyczyść historię
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">
          <strong>Brak alertów spełniających wybrane kryteria</strong>
          <span className="text-muted">
            Gdy którakolwiek usługa przekroczy ustawiony limit lub wyślesz test powiadomienia, zdarzenie pojawi się tutaj.
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {visible.map((alert) => (
            <div
              key={alert.id}
              className={`alert-row severity-${alert.severity} ${alert.acknowledged ? 'acked' : ''}`}
            >
              <div className="alert-row-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong>{alert.title}</strong>
                  <span className="provider-tag">{ALERT_SEVERITY_LABELS[alert.severity]}</span>
                  {alert.source === 'test' && <span className="provider-tag">TEST</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    {formatDateTime(alert.timestamp)}
                  </span>
                  {!alert.acknowledged && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onAcknowledge(alert.id)}
                    >
                      <Check size={13} /> Potwierdź
                    </button>
                  )}
                </div>
              </div>
              <div style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>{alert.message}</div>
              <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                Usługa: {alert.serviceName} · Wartość: {formatNumber(alert.value)} {alert.unitLabel} · Limit:{' '}
                {formatNumber(alert.threshold)} · Baza: {formatNumber(alert.baseline)} ({alert.ratio.toFixed(1)}×)
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
