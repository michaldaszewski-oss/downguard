import React from 'react';
import {
  BellOff,
  BellRing,
  ExternalLink,
  Flame,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { LayoutConfig, ServiceMonitor, ServiceState } from '@shared/types';
import {
  buildDowndetectorUrl,
  formatNumber,
  formatTimeShort,
  PROVIDER_LABELS,
  STATUS_LABELS,
} from '../utils/formatters';
import { ServiceChart } from './ServiceChart';

interface ServiceCardProps {
  service: ServiceMonitor;
  state: ServiceState;
  cardElements: LayoutConfig['cardElements'];
  viewMode: LayoutConfig['viewMode'];
  isPolling?: boolean;
  onPoll: (id: string) => void;
  onEdit: (service: ServiceMonitor) => void;
  onDelete: (id: string) => void;
  onToggleMute: (service: ServiceMonitor) => void;
  onOpenExternal: (url: string) => void;
  onInjectSpike: (id: string) => void;
  onClearSpike: (id: string) => void;
}

export const ServiceCard: React.FC<ServiceCardProps> = ({
  service,
  state,
  cardElements,
  viewMode,
  isPolling = false,
  onPoll,
  onEdit,
  onDelete,
  onToggleMute,
  onOpenExternal,
  onInjectSpike,
  onClearSpike,
}) => {
  const ddUrl = buildDowndetectorUrl(service.downdetectorSlug, service.downdetectorDomain);
  const limitTarget =
    service.threshold.criticalValue > 0
      ? service.threshold.criticalValue
      : Math.max(1, service.threshold.warningValue);
  const pct = Math.min(100, Math.round((state.currentValue / Math.max(1, limitTarget)) * 100));

  const barColor =
    state.status === 'critical'
      ? 'var(--status-critical)'
      : state.status === 'warning' || state.status === 'error'
        ? 'var(--status-warning)'
        : 'var(--status-ok)';

  const isCompact = viewMode === 'compact';

  return (
    <article
      className={`service-card status-${state.status}`}
      data-testid={`service-card-${service.id}`}
    >
      <div className="card-header">
        <div className="card-title-block">
          <div className="card-title-row">
            <h3 className="card-name">{service.name}</h3>
            <span className={`status-chip status-${state.status}`}>
              {STATUS_LABELS[state.status]}
            </span>
            {service.muted && (
              <span className="provider-tag" title="Powiadomienia dla tej usługi są wyciszone">
                Wyciszona
              </span>
            )}
          </div>
          <div className="card-meta-row">
            <span>{service.category}</span>
            {cardElements.showProviderBadge && (
              <span className="provider-tag">{PROVIDER_LABELS[service.providerType]}</span>
            )}
            <span>co {service.pollIntervalSec}s</span>
          </div>
        </div>

        <div className="metric-main">
          <span className="metric-number num">{formatNumber(state.currentValue)}</span>
          <span className="metric-unit">{service.unitLabel}</span>
        </div>
      </div>

      {!isCompact && (
        <div className="metric-strip">
          <div className="metric-substats num">
            <span>
              Limit ostrz.: <strong>{formatNumber(service.threshold.warningValue)}</strong>
            </span>
            <span>
              Krytyczny: <strong>{formatNumber(service.threshold.criticalValue)}</strong>
            </span>
            {state.baselineValue > 0 && (
              <span>
                Baza: <strong>{formatNumber(state.baselineValue)}</strong> ({state.ratio.toFixed(1)}×)
              </span>
            )}
          </div>
        </div>
      )}

      {cardElements.showLimitBar && (
        <div className="limit-bar-wrap">
          <div className="limit-bar-track">
            <div
              className="limit-bar-fill"
              style={{ width: `${pct}%`, backgroundColor: barColor }}
            />
          </div>
          {!isCompact && (
            <div className="limit-bar-labels mono">
              <span>0</span>
              <span>Ostrz. {formatNumber(service.threshold.warningValue)}</span>
              <span>Kryt. {formatNumber(service.threshold.criticalValue)}</span>
            </div>
          )}
        </div>
      )}

      {cardElements.showChart && !isCompact && (
        <ServiceChart
          history={state.history}
          warningValue={service.threshold.warningValue}
          criticalValue={service.threshold.criticalValue}
          status={state.status}
          height={cardElements.chartHeight}
          showBaseline={cardElements.showBaselineLine}
          showThresholds={cardElements.showThresholdLine}
          unitLabel={service.unitLabel}
        />
      )}

      {!isCompact && <p className="card-message">{state.message}</p>}

      {!isCompact &&
        (state.status === 'warning' || state.status === 'critical') &&
        state.triggeredReasons.length > 0 && (
          <p
            className="card-message"
            style={{
              color: state.status === 'critical' ? 'var(--status-critical)' : 'var(--status-warning)',
              fontWeight: 600,
              marginTop: -4,
            }}
          >
            Powód: {state.triggeredReasons.join(' · ')}
          </p>
        )}

      {cardElements.showIndicators && !isCompact && state.indicators.length > 0 && (
        <div className="indicators-list">
          {state.indicators.slice(0, 4).map((ind, idx) => (
            <span key={`${ind.name}-${idx}`} className="indicator-pill">
              <span>{ind.name}</span>
              {ind.percentage !== undefined && <strong className="num">{ind.percentage}%</strong>}
            </span>
          ))}
        </div>
      )}

      {(cardElements.showQuickActions || cardElements.showLastChecked) && (
        <div className="card-footer">
          {cardElements.showLastChecked && (
            <span className="card-timestamp mono">
              Sprawdzono: {formatTimeShort(state.lastCheckedAt)}
            </span>
          )}

          {cardElements.showQuickActions && (
            <div className="card-actions">
              {service.providerType === 'simulator' && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-warning"
                    title="Wywołaj symulowany skok awarii (test progu i powiadomienia)"
                    onClick={() => onInjectSpike(service.id)}
                    data-testid={`spike-btn-${service.id}`}
                  >
                    <Flame size={13} />
                    {!isCompact && 'Test skoku'}
                  </button>
                  {state.status !== 'ok' && state.status !== 'unknown' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Zakończ symulację awarii i przywróć normę"
                      onClick={() => onClearSpike(service.id)}
                      data-testid={`clear-spike-btn-${service.id}`}
                    >
                      <RotateCcw size={13} />
                      {!isCompact && 'Norma'}
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Sprawdź teraz"
                disabled={isPolling}
                onClick={() => onPoll(service.id)}
              >
                <RefreshCw size={13} />
              </button>

              {ddUrl && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  title={`Otwórz w przeglądarce: ${ddUrl}`}
                  onClick={() => onOpenExternal(ddUrl)}
                >
                  <ExternalLink size={13} />
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title={service.muted ? 'Odcisz powiadomienia' : 'Wycisz powiadomienia'}
                onClick={() => onToggleMute(service)}
              >
                {service.muted ? <BellOff size={13} /> : <BellRing size={13} />}
              </button>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Edytuj usługę i limity"
                onClick={() => onEdit(service)}
                data-testid={`edit-svc-${service.id}`}
              >
                <Pencil size={13} />
              </button>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Usuń usługę"
                onClick={() => onDelete(service.id)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
};
