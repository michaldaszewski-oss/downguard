import React from 'react';
import { ServiceMonitor, ServiceState } from '@shared/types';
import { formatNumber } from '../utils/formatters';

interface KpiRibbonProps {
  services: ServiceMonitor[];
  states: Record<string, ServiceState>;
  unreadAlerts: number;
}

export const KpiRibbon: React.FC<KpiRibbonProps> = ({ services, states, unreadAlerts }) => {
  const enabledCount = services.filter((s) => s.enabled).length;
  let okCount = 0;
  let warnCount = 0;
  let critCount = 0;
  let totalMetric = 0;

  for (const svc of services) {
    const st = states[svc.id];
    if (!st) continue;
    totalMetric += st.currentValue;
    if (st.status === 'critical') critCount += 1;
    else if (st.status === 'warning' || st.status === 'error') warnCount += 1;
    else if (st.status === 'ok') okCount += 1;
  }

  return (
    <section className="kpi-ribbon" aria-label="Podsumowanie stanu usług">
      <div className="kpi-tile">
        <span className="kpi-label">Monitorowane</span>
        <span className="kpi-value num">{services.length}</span>
        <span className="kpi-sub">Aktywne: {enabledCount}</span>
      </div>

      <div className="kpi-tile">
        <span className="kpi-label">W normie</span>
        <span className="kpi-value num text-ok">{okCount}</span>
        <span className="kpi-sub">Brak przekroczeń</span>
      </div>

      <div className="kpi-tile">
        <span className="kpi-label">Ostrzeżenia</span>
        <span className={`kpi-value num ${warnCount > 0 ? 'text-warning' : ''}`}>{warnCount}</span>
        <span className="kpi-sub">Podwyższony poziom</span>
      </div>

      <div className="kpi-tile">
        <span className="kpi-label">Alarmy krytyczne</span>
        <span className={`kpi-value num ${critCount > 0 ? 'text-critical' : ''}`}>{critCount}</span>
        <span className="kpi-sub">Przekroczony limit</span>
      </div>

      <div className="kpi-tile">
        <span className="kpi-label">Suma bieżących metryk</span>
        <span className="kpi-value num text-accent">{formatNumber(totalMetric)}</span>
        <span className="kpi-sub">Niepotwierdzone alerty: {unreadAlerts}</span>
      </div>
    </section>
  );
};
