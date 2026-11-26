import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
} from 'lucide-react';
import { LayoutConfig, ServiceMonitor, ServiceState, WidgetLayoutItem } from '@shared/types';
import { ServiceCard } from './ServiceCard';

interface GridCanvasProps {
  services: ServiceMonitor[];
  states: Record<string, ServiceState>;
  layout: LayoutConfig;
  editMode: boolean;
  onUpdateWidgets: (nextWidgets: Record<string, WidgetLayoutItem>) => void;
  onPoll: (id: string) => void;
  onEdit: (service: ServiceMonitor) => void;
  onDelete: (id: string) => void;
  onToggleMute: (service: ServiceMonitor) => void;
  onOpenExternal: (url: string) => void;
  onInjectSpike: (id: string) => void;
  onClearSpike: (id: string) => void;
}

const COL_OPTIONS = [
  { span: 3, label: '1/4' },
  { span: 4, label: '1/3' },
  { span: 6, label: '1/2' },
  { span: 8, label: '2/3' },
  { span: 12, label: '100%' },
];

export const GridCanvas: React.FC<GridCanvasProps> = ({
  services,
  states,
  layout,
  editMode,
  onUpdateWidgets,
  onPoll,
  onEdit,
  onDelete,
  onToggleMute,
  onOpenExternal,
  onInjectSpike,
  onClearSpike,
}) => {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const orderedServices = useMemo(() => {
    return [...services]
      .sort((a, b) => {
        const wa = layout.widgets[a.id]?.order ?? 999;
        const wb = layout.widgets[b.id]?.order ?? 999;
        return wa - wb;
      })
      .filter((svc) => editMode || layout.widgets[svc.id]?.visible !== false);
  }, [services, layout.widgets, editMode]);

  const getWidget = (id: string, fallbackIndex: number): WidgetLayoutItem => {
    return (
      layout.widgets[id] ?? {
        order: fallbackIndex,
        colSpan: layout.viewMode === 'noc' ? 4 : 6,
        rowSpan: 1,
        visible: true,
      }
    );
  };

  const commitOrder = (orderedIds: string[]) => {
    const next: Record<string, WidgetLayoutItem> = { ...layout.widgets };
    orderedIds.forEach((id, idx) => {
      next[id] = {
        ...getWidget(id, idx),
        order: idx,
      };
    });
    onUpdateWidgets(next);
  };

  const handleDropOn = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }
    const ids = orderedServices.map((s) => s.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, draggedId);
    commitOrder(ids);
    setDraggedId(null);
    setDragOverId(null);
  };

  const moveByDelta = (serviceId: string, delta: -1 | 1) => {
    const ids = orderedServices.map((s) => s.id);
    const idx = ids.indexOf(serviceId);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= ids.length) return;
    [ids[idx], ids[nextIdx]] = [ids[nextIdx], ids[idx]];
    commitOrder(ids);
  };

  const updateSingleWidget = (serviceId: string, patch: Partial<WidgetLayoutItem>) => {
    const current = getWidget(serviceId, 0);
    onUpdateWidgets({
      ...layout.widgets,
      [serviceId]: {
        ...current,
        ...patch,
      },
    });
  };

  // Interactive corner drag resize for colSpan & rowSpan
  const startPointerResize = (
    e: React.MouseEvent,
    serviceId: string,
    currentWidget: WidgetLayoutItem,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const canvasWidth = canvasRef.current?.getBoundingClientRect().width || 1000;
    const colPx = canvasWidth / 12;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const rawSpan = Math.round(currentWidget.colSpan + dx / Math.max(40, colPx));
      // Snap to nearest supported column span
      const snappedSpan = COL_OPTIONS.reduce((best, opt) =>
        Math.abs(opt.span - rawSpan) < Math.abs(best - rawSpan) ? opt.span : best,
        currentWidget.colSpan,
      );
      const nextRowSpan = dy > 110 ? 2 : dy < -80 ? 1 : currentWidget.rowSpan;
      if (snappedSpan !== currentWidget.colSpan || nextRowSpan !== currentWidget.rowSpan) {
        updateSingleWidget(serviceId, { colSpan: snappedSpan, rowSpan: nextRowSpan });
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const canvasClass =
    layout.viewMode === 'list'
      ? 'canvas-list'
      : layout.viewMode === 'compact'
        ? 'canvas-compact'
        : layout.viewMode === 'noc'
          ? 'canvas-noc'
          : 'canvas-grid';

  return (
    <div ref={canvasRef} className={canvasClass} data-testid="grid-canvas">
      {orderedServices.map((svc, index) => {
        const widget = getWidget(svc.id, index);
        const state = states[svc.id] ?? {
          serviceId: svc.id,
          status: 'unknown',
          currentValue: 0,
          baselineValue: 0,
          ratio: 0,
          providerStatus: 'none',
          message: 'Oczekuje na dane...',
          lastCheckedAt: null,
          lastChangedAt: null,
          lastError: null,
          indicators: [],
          history: [],
          consecutiveNormalPolls: 0,
          activeAlertSeverity: 'none',
          lastAlertSentAt: null,
          triggeredReasons: [],
        };

        const usesGridSpan = layout.viewMode === 'grid' || layout.viewMode === 'noc';
        const style: React.CSSProperties = usesGridSpan
          ? {
              gridColumn: `span ${Math.min(12, Math.max(3, widget.colSpan))}`,
              gridRow: widget.rowSpan > 1 ? `span ${widget.rowSpan}` : undefined,
            }
          : {};

        return (
          <div
            key={svc.id}
            style={style}
            className={[
              'grid-item-wrap',
              editMode ? 'edit-mode' : '',
              draggedId === svc.id ? 'dragging' : '',
              dragOverId === svc.id ? 'drag-over' : '',
              !widget.visible ? 'hidden-in-edit' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            draggable={editMode}
            onDragStart={(e) => {
              if (!editMode) return;
              setDraggedId(svc.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', svc.id);
            }}
            onDragOver={(e) => {
              if (!editMode) return;
              e.preventDefault();
              if (dragOverId !== svc.id) setDragOverId(svc.id);
            }}
            onDragLeave={() => {
              if (dragOverId === svc.id) setDragOverId(null);
            }}
            onDrop={(e) => {
              if (!editMode) return;
              e.preventDefault();
              handleDropOn(svc.id);
            }}
            onDragEnd={() => {
              setDraggedId(null);
              setDragOverId(null);
            }}
          >
            {editMode && (
              <div className="card-edit-bar">
                <span className="drag-handle" title="Przeciągnij kartę aby zmienić kolejność">
                  <GripVertical size={14} />
                  Przeciągnij
                </span>

                <div className="resize-pills">
                  {usesGridSpan &&
                    COL_OPTIONS.map((opt) => (
                      <button
                        key={opt.span}
                        type="button"
                        className={`resize-pill ${widget.colSpan === opt.span ? 'active' : ''}`}
                        onClick={() => updateSingleWidget(svc.id, { colSpan: opt.span })}
                        title={`Szerokość ${opt.label}`}
                      >
                        {opt.label}
                      </button>
                    ))}

                  {usesGridSpan && (
                    <button
                      type="button"
                      className={`resize-pill ${widget.rowSpan > 1 ? 'active' : ''}`}
                      onClick={() =>
                        updateSingleWidget(svc.id, { rowSpan: widget.rowSpan > 1 ? 1 : 2 })
                      }
                      title="Przełącz wysokość 1× / 2×"
                    >
                      {widget.rowSpan}×W
                    </button>
                  )}

                  <button
                    type="button"
                    className="resize-pill"
                    onClick={() => moveByDelta(svc.id, -1)}
                    title="Przesuń w górę / w lewo"
                    aria-label={`Przesuń ${svc.name} wcześniej`}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    className="resize-pill"
                    onClick={() => moveByDelta(svc.id, 1)}
                    title="Przesuń w dół / w prawo"
                    aria-label={`Przesuń ${svc.name} później`}
                  >
                    <ArrowDown size={11} />
                  </button>
                  <button
                    type="button"
                    className="resize-pill"
                    onClick={() => updateSingleWidget(svc.id, { visible: !widget.visible })}
                    title={widget.visible ? 'Ukryj kartę na pulpicie' : 'Pokaż kartę na pulpicie'}
                  >
                    {widget.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                  </button>
                </div>
              </div>
            )}

            <ServiceCard
              service={svc}
              state={state}
              cardElements={layout.cardElements}
              viewMode={layout.viewMode}
              onPoll={onPoll}
              onEdit={onEdit}
              onDelete={onDelete}
              onToggleMute={onToggleMute}
              onOpenExternal={onOpenExternal}
              onInjectSpike={onInjectSpike}
              onClearSpike={onClearSpike}
            />

            {editMode && usesGridSpan && (
              <div
                className="resize-corner-handle"
                title="Przeciągnij narożnik, aby zmienić rozmiar karty"
                onMouseDown={(e) => startPointerResize(e, svc.id, widget)}
              >
                <Maximize2 size={12} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
