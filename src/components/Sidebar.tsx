import React from 'react';
import {
  Bell,
  BellRing,
  ChevronLeft,
  ChevronRight,
  History,
  KeyRound,
  LayoutDashboard,
  Palette,
  PanelRightOpen,
  ShieldAlert,
} from 'lucide-react';

export type AppPage = 'dashboard' | 'alerts' | 'studio' | 'notifications' | 'api' | 'updates';

interface SidebarProps {
  activePage: AppPage;
  collapsed: boolean;
  unreadAlerts: number;
  criticalCount: number;
  hasAvailableUpdate?: boolean;
  alertsDrawerOpen: boolean;
  onNavigate: (page: AppPage) => void;
  onToggleCollapse: () => void;
  onToggleAlertsDrawer: () => void;
  onSendTestNotification: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  collapsed,
  unreadAlerts,
  criticalCount,
  hasAvailableUpdate = false,
  alertsDrawerOpen,
  onNavigate,
  onToggleCollapse,
  onToggleAlertsDrawer,
  onSendTestNotification,
}) => {
  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Nawigacja główna">
      <div className="sidebar-section-label">Monitoring</div>
      <button
        type="button"
        id="nav-dashboard"
        className={`nav-item ${activePage === 'dashboard' ? 'active' : ''}`}
        onClick={() => onNavigate('dashboard')}
        title="Pulpit monitoringu"
      >
        <LayoutDashboard size={17} />
        <span className="nav-label">Pulpit usług</span>
        {criticalCount > 0 && <span className="nav-badge critical">{criticalCount}</span>}
      </button>

      <button
        type="button"
        id="nav-alerts"
        className={`nav-item ${activePage === 'alerts' ? 'active' : ''}`}
        onClick={() => onNavigate('alerts')}
        title="Historia alertów i incydentów"
      >
        <ShieldAlert size={17} />
        <span className="nav-label">Historia alertów</span>
        {unreadAlerts > 0 && (
          <span className={`nav-badge ${criticalCount > 0 ? 'critical' : ''}`}>{unreadAlerts}</span>
        )}
      </button>

      <div className="sidebar-section-label">Personalizacja</div>
      <button
        type="button"
        id="nav-studio"
        className={`nav-item ${activePage === 'studio' ? 'active' : ''}`}
        onClick={() => onNavigate('studio')}
        title="Edytor wyglądu, motywów i layoutu"
      >
        <Palette size={17} />
        <span className="nav-label">Wygląd i Layout</span>
      </button>

      <button
        type="button"
        id="nav-notifications"
        className={`nav-item ${activePage === 'notifications' ? 'active' : ''}`}
        onClick={() => onNavigate('notifications')}
        title="Ustawienia powiadomień, dźwięków i zasobnika"
      >
        <Bell size={17} />
        <span className="nav-label">Powiadomienia</span>
      </button>

      <button
        type="button"
        id="nav-api"
        className={`nav-item ${activePage === 'api' ? 'active' : ''}`}
        onClick={() => onNavigate('api')}
        title="Downdetector Enterprise API i eksport danych"
      >
        <KeyRound size={17} />
        <span className="nav-label">API &amp; Kopia</span>
      </button>

      <button
        type="button"
        id="nav-updates"
        className={`nav-item ${activePage === 'updates' ? 'active' : ''}`}
        onClick={() => onNavigate('updates')}
        title="Changelog, wersja i automatyczne aktualizacje z GitHub"
      >
        <History size={17} />
        <span className="nav-label">Changelog i wersja</span>
        {hasAvailableUpdate && (
          <span className="nav-badge" style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}>
            NOWA
          </span>
        )}
      </button>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`nav-item ${alertsDrawerOpen ? 'active' : ''}`}
          onClick={onToggleAlertsDrawer}
          title="Pokaż/ukryj boczny panel alertów"
        >
          <PanelRightOpen size={17} />
          <span className="nav-label">Panel alertów</span>
        </button>

        <button
          type="button"
          className="nav-item"
          onClick={onSendTestNotification}
          title="Wyślij testowe powiadomienie z dźwiękiem"
        >
          <BellRing size={17} />
          <span className="nav-label">Test powiadomienia</span>
        </button>

        <button
          type="button"
          className="nav-item"
          onClick={onToggleCollapse}
          title={collapsed ? 'Rozwiń pasek boczny' : 'Zwiń pasek boczny'}
        >
          {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          <span className="nav-label">Zwiń menu</span>
        </button>
      </div>
    </aside>
  );
};
