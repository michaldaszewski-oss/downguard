import React, { useMemo, useState } from 'react';
import { MetricPoint, ServiceHealthStatus } from '@shared/types';
import { formatNumber, formatTimeShort } from '../utils/formatters';

interface ServiceChartProps {
  history: MetricPoint[];
  warningValue: number;
  criticalValue: number;
  status: ServiceHealthStatus;
  height: number;
  showBaseline: boolean;
  showThresholds: boolean;
  unitLabel: string;
}

export const ServiceChart: React.FC<ServiceChartProps> = ({
  history,
  warningValue,
  criticalValue,
  status,
  height,
  showBaseline,
  showThresholds,
  unitLabel,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 420;
  const padX = 6;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = Math.max(36, height - padY * 2);

  const points = useMemo(() => {
    if (history.length >= 2) return history;
    if (history.length === 1) {
      return [history[0], history[0]];
    }
    return [
      { timestamp: new Date(Date.now() - 900_000).toISOString(), value: 0, baseline: 0 },
      { timestamp: new Date().toISOString(), value: 0, baseline: 0 },
    ];
  }, [history]);

  const maxY = useMemo(() => {
    let m = 1;
    for (const p of points) {
      m = Math.max(m, p.value, showBaseline ? p.baseline : 0);
    }
    if (showThresholds) {
      if (warningValue > 0 && warningValue <= m * 4) m = Math.max(m, warningValue * 1.12);
      if (criticalValue > 0 && criticalValue <= m * 2.5) m = Math.max(m, criticalValue * 1.12);
    }
    return m * 1.08;
  }, [points, showBaseline, showThresholds, warningValue, criticalValue]);

  const toX = (i: number) => padX + (i / Math.max(1, points.length - 1)) * innerW;
  const toY = (v: number) => padY + innerH - Math.min(1, Math.max(0, v / maxY)) * innerH;

  const valuePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.value).toFixed(1)}`)
    .join(' ');

  const areaPath = `${valuePath} L ${toX(points.length - 1).toFixed(1)} ${(padY + innerH).toFixed(1)} L ${toX(0).toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  const baselinePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.baseline).toFixed(1)}`)
    .join(' ');

  const strokeColor =
    status === 'critical'
      ? 'var(--status-critical)'
      : status === 'warning' || status === 'error'
        ? 'var(--status-warning)'
        : 'var(--accent)';

  const fillColor =
    status === 'critical'
      ? 'var(--status-critical-soft)'
      : status === 'warning' || status === 'error'
        ? 'var(--status-warning-soft)'
        : 'var(--accent-soft)';

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(relX * (points.length - 1));
    setHoverIdx(idx);
  };

  return (
    <div className="chart-box" style={{ height: `${height + 10}px` }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        width="100%"
        height={height}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        aria-label="Wykres historii zgłoszeń"
      >
        {/* Threshold dashed lines */}
        {showThresholds && warningValue > 0 && warningValue <= maxY && (
          <line
            x1={padX}
            y1={toY(warningValue)}
            x2={width - padX}
            y2={toY(warningValue)}
            stroke="var(--status-warning)"
            strokeOpacity="0.6"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />
        )}
        {showThresholds && criticalValue > 0 && criticalValue <= maxY && (
          <line
            x1={padX}
            y1={toY(criticalValue)}
            x2={width - padX}
            y2={toY(criticalValue)}
            stroke="var(--status-critical)"
            strokeOpacity="0.7"
            strokeDasharray="4 3"
            strokeWidth="1.3"
          />
        )}

        {/* Baseline curve */}
        {showBaseline && (
          <path
            d={baselinePath}
            fill="none"
            stroke="var(--text-muted)"
            strokeOpacity="0.65"
            strokeWidth="1.4"
            strokeDasharray="3 3"
          />
        )}

        {/* Value area & line */}
        <path d={areaPath} fill={fillColor} />
        <path d={valuePath} fill="none" stroke={strokeColor} strokeWidth="2.1" strokeLinejoin="round" />

        {/* Hover crosshair */}
        {hoverIdx !== null && hovered && (
          <>
            <line
              x1={toX(hoverIdx)}
              y1={padY}
              x2={toX(hoverIdx)}
              y2={padY + innerH}
              stroke="var(--text-secondary)"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <circle
              cx={toX(hoverIdx)}
              cy={toY(hovered.value)}
              r="3.8"
              fill={strokeColor}
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
            />
          </>
        )}
      </svg>

      {hovered && (
        <div className="chart-tooltip mono">
          {formatTimeShort(hovered.timestamp)} · <strong>{formatNumber(hovered.value)}</strong> {unitLabel}
          {showBaseline && hovered.baseline > 0 ? ` (baza ${formatNumber(hovered.baseline)})` : ''}
        </div>
      )}
    </div>
  );
};
