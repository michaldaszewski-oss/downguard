import React from 'react';
import {
  Activity,
  BellOff,
  BellRing,
  Grid,
  LayoutGrid,
  LayoutList,
  Monitor,
  Move,
  Pause,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { LayoutProfile, ViewMode } from '@shared/types';

interface TopBarProps {
  profiles: LayoutProfile[];
  activeProfileId: string;
  viewMode: ViewMode;
  editMode: boolean;
  pollingEnabled: boolean;
  dndActive: boolean;
  isRefreshing: boolean;
  onSelectProfile: (id: string) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleEditMode: () => void;
  onPollAll: () => void;
  onTogglePolling: () => void;
  onToggleDnd: () => void;
  onOpenAddModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  profiles,
  activeProfileId,
  viewMode,
  editMode,
  pollingEnabled,
  dndActive,
  isRefreshing,
  onSelectProfile,
  onChangeViewMode,
  onToggleEditMode,
  onPollAll,
  onTogglePolling,
  onToggleDnd,
  onOpenAddModal,
}) => {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark">
          <div className="brand-logo" aria-hidden="true">
            <Activity size={17} />
          </div>
          <div>
            <h1 className="brand-title">DownGuard</h1>
            <span className="brand-sub">Monitor Usług &amp; Alertów</span>
          </div>
        </div>

        <select
          id="profile-selector"
          aria-label="Profil layoutu"
          className="profile-select"
          value={activeProfileId}
          onChange={(e) => onSelectProfile(e.target.value)}
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              Profil: {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="topbar-center">
        <div className="segmented" role="group" aria-label="Tryb widoku kart">
          <button
            type="button"
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => onChangeViewMode('grid')}
            title="Widok siatki"
          >
            <LayoutGrid size={14} /> Siatka
          </button>
          <button
            type="button"
            className={viewMode === 'list' ? 'active' : ''}
            onClick={() => onChangeViewMode('list')}
            title="Widok listy"
          >
            <LayoutList size={14} /> Lista
          </button>
          <button
            type="button"
            className={viewMode === 'compact' ? 'active' : ''}
            onClick={() => onChangeViewMode('compact')}
            title="Widok kompaktowy"
          >
            <Grid size={14} /> Kompakt
          </button>
          <button
            type="button"
            className={viewMode === 'noc' ? 'active' : ''}
            onClick={() => onChangeViewMode('noc')}
            title="Ściana NOC"
          >
            <Monitor size={14} /> NOC
          </button>
        </div>

        <button
          type="button"
          id="btn-edit-layout"
          className={`btn ${editMode ? 'btn-active' : ''}`}
          onClick={onToggleEditMode}
          title="Przesuwaj i zmieniaj rozmiar kart bezpośrednio na pulpicie"
        >
          <Move size={14} />
          {editMode ? 'Zakończ układ' : 'Edytuj układ'}
        </button>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="btn"
          onClick={onPollAll}
          disabled={isRefreshing}
          title="Sprawdź wszystkie usługi teraz"
        >
          <RefreshCw size={14} />
          Sprawdź
        </button>

        <button
          type="button"
          className={`btn btn-icon ${pollingEnabled ? '' : 'btn-warning'}`}
          onClick={onTogglePolling}
          title={pollingEnabled ? 'Wstrzymaj automatyczne odpytywanie' : 'Wznów odpytywanie'}
          aria-label={pollingEnabled ? 'Wstrzymaj monitorowanie' : 'Wznów monitorowanie'}
        >
          {pollingEnabled ? <Pause size={14} /> : <Play size={14} />}
        </button>

        <button
          type="button"
          className={`btn btn-icon ${dndActive ? 'btn-warning' : ''}`}
          onClick={onToggleDnd}
          title={dndActive ? 'Tryb Nie Przeszkadzać aktywny — kliknij aby wyłączyć' : 'Włącz Nie Przeszkadzać (DND)'}
          aria-label="Przełącz tryb Nie Przeszkadzać"
        >
          {dndActive ? <BellOff size={14} /> : <BellRing size={14} />}
        </button>

        <button
          type="button"
          id="btn-add-service"
          className="btn btn-primary"
          onClick={onOpenAddModal}
        >
          <Plus size={15} />
          Dodaj usługę
        </button>
      </div>
    </header>
  );
};
