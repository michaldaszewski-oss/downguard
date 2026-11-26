import React, { useState } from 'react';
import {
  Copy,
  Download,
  Layout,
  Palette,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { THEME_PRESETS } from '@shared/catalog';
import {
  CardElevation,
  FontFamilyChoice,
  LayoutConfig,
  LayoutProfile,
  SidebarPosition,
  SpacingDensity,
  ThemeColors,
  ThemeConfig,
  ViewMode,
} from '@shared/types';

interface LayoutThemeStudioProps {
  profiles: LayoutProfile[];
  activeProfile: LayoutProfile;
  serviceIds: string[];
  onSelectProfile: (id: string) => void;
  onUpdateActiveProfile: (updater: (profile: LayoutProfile) => LayoutProfile) => void;
  onCreateProfile: (name: string, duplicateFrom?: LayoutProfile) => void;
  onDeleteProfile: (id: string) => void;
  onExportProfile: (profile: LayoutProfile) => Promise<void>;
  onImportProfile: () => Promise<void>;
  onResetGridLayout: () => void;
}

const COLOR_FIELDS: Array<{ key: keyof ThemeColors; label: string }> = [
  { key: 'bgCanvas', label: 'Tło główne' },
  { key: 'bgSurface', label: 'Powierzchnia kart' },
  { key: 'bgElevated', label: 'Panele i wykresy' },
  { key: 'bgHover', label: 'Stan hover' },
  { key: 'borderSubtle', label: 'Obramowania' },
  { key: 'textPrimary', label: 'Tekst główny' },
  { key: 'textSecondary', label: 'Tekst drugorzędny' },
  { key: 'textMuted', label: 'Tekst wyciszony' },
  { key: 'accent', label: 'Kolor akcentu' },
  { key: 'ok', label: 'Status OK' },
  { key: 'warning', label: 'Ostrzeżenie' },
  { key: 'critical', label: 'Alarm krytyczny' },
];

export const LayoutThemeStudio: React.FC<LayoutThemeStudioProps> = ({
  profiles,
  activeProfile,
  onSelectProfile,
  onUpdateActiveProfile,
  onCreateProfile,
  onDeleteProfile,
  onExportProfile,
  onImportProfile,
  onResetGridLayout,
}) => {
  const [newProfileName, setNewProfileName] = useState('');
  const { theme, layout } = activeProfile;

  const updateTheme = (patch: Partial<ThemeConfig>) => {
    onUpdateActiveProfile((p) => ({
      ...p,
      theme: { ...p.theme, ...patch },
    }));
  };

  const updateColor = (key: keyof ThemeColors, value: string) => {
    onUpdateActiveProfile((p) => ({
      ...p,
      theme: {
        ...p.theme,
        presetId: 'custom',
        colors: { ...p.theme.colors, [key]: value },
      },
    }));
  };

  const updateLayout = (patch: Partial<LayoutConfig>) => {
    onUpdateActiveProfile((p) => ({
      ...p,
      layout: { ...p.layout, ...patch },
    }));
  };

  const togglePanel = (key: keyof LayoutConfig['panels'], val: boolean) => {
    onUpdateActiveProfile((p) => ({
      ...p,
      layout: {
        ...p.layout,
        panels: { ...p.layout.panels, [key]: val },
      },
    }));
  };

  const toggleCardElement = (key: keyof LayoutConfig['cardElements'], val: boolean | number) => {
    onUpdateActiveProfile((p) => ({
      ...p,
      layout: {
        ...p.layout,
        cardElements: { ...p.layout.cardElements, [key]: val },
      },
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div className="page-title-group">
          <h2>Studio Wyglądu i Layoutu</h2>
          <p>
            Wszystkie zmiany działają na żywo. Twórz własne profile dla monitora biurowego, ściany NOC lub trybu nocnego.
          </p>
        </div>

        <div className="toolbar-row">
          <button type="button" className="btn" onClick={() => void onExportProfile(activeProfile)}>
            <Download size={14} /> Eksportuj profil JSON
          </button>
          <button type="button" className="btn" onClick={() => void onImportProfile()}>
            <Upload size={14} /> Importuj profil JSON
          </button>
        </div>
      </div>

      {/* Profiles Manager */}
      <section className="panel-card">
        <h3>
          <Layout size={17} /> Profile układu i wyglądu
        </h3>
        <p className="panel-desc">
          Każdy profil zapisuje pełną paletę kolorów, czcionki, widoczność paneli oraz układ i rozmiary wszystkich kart.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {profiles.map((prof) => (
            <div
              key={prof.id}
              className={`profile-item ${prof.id === activeProfile.id ? 'active' : ''}`}
            >
              <div>
                <strong>{prof.name}</strong>
                {prof.id === activeProfile.id && (
                  <span className="provider-tag" style={{ marginLeft: 8, color: 'var(--accent)' }}>
                    Aktywny
                  </span>
                )}
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Widok: {prof.layout.viewMode} · Motyw: {prof.theme.presetId}
                </div>
              </div>

              <div className="toolbar-row">
                {prof.id !== activeProfile.id && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onSelectProfile(prof.id)}
                  >
                    Aktywuj
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onCreateProfile(`${prof.name} (kopia)`, prof)}
                  title="Duplikuj profil"
                >
                  <Copy size={13} /> Duplikuj
                </button>
                {profiles.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteProfile(prof.id)}
                    title="Usuń profil"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="search-input"
            style={{ paddingLeft: 10, flex: 1, minWidth: 200 }}
            placeholder="Nazwa nowego profilu (np. Monitor Boczny)..."
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!newProfileName.trim()}
            onClick={() => {
              onCreateProfile(newProfileName.trim(), activeProfile);
              setNewProfileName('');
            }}
          >
            <Plus size={14} /> Utwórz nowy profil
          </button>
        </div>
      </section>

      <div className="panel-grid">
        {/* Theme Presets & Palette */}
        <section className="panel-card">
          <h3>
            <Palette size={17} /> Motywy i własna paleta kolorów
          </h3>
          <div className="preset-grid">
            {Object.entries(THEME_PRESETS).map(([id, preset]) => (
              <button
                key={id}
                type="button"
                className={`theme-preset-btn ${theme.presetId === id ? 'active' : ''}`}
                onClick={() => updateTheme(structuredClone(preset.theme))}
                data-testid={`theme-preset-${id}`}
              >
                <div className="swatch-row">
                  <span className="swatch-dot" style={{ background: preset.theme.colors.bgCanvas }} />
                  <span className="swatch-dot" style={{ background: preset.theme.colors.bgSurface }} />
                  <span className="swatch-dot" style={{ background: preset.theme.colors.accent }} />
                  <span className="swatch-dot" style={{ background: preset.theme.colors.warning }} />
                  <span className="swatch-dot" style={{ background: preset.theme.colors.critical }} />
                </div>
                <strong style={{ fontSize: '0.84rem' }}>{preset.label}</strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                  {preset.description}
                </span>
              </button>
            ))}
          </div>

          <div className="color-grid">
            {COLOR_FIELDS.map(({ key, label }) => (
              <label key={key} className="color-field">
                <input
                  type="color"
                  value={theme.colors[key]}
                  onChange={(e) => updateColor(key, e.target.value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Typography, Geometry & Density */}
        <section className="panel-card">
          <h3>
            <Sliders size={17} /> Typografia, geometria i gęstość
          </h3>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="studio-font">Rodzina czcionek</label>
              <select
                id="studio-font"
                value={theme.typography.fontFamily}
                onChange={(e) =>
                  updateTheme({
                    typography: {
                      ...theme.typography,
                      fontFamily: e.target.value as FontFamilyChoice,
                    },
                  })
                }
              >
                <option value="jakarta">Plus Jakarta Sans (nowoczesna)</option>
                <option value="segoe">Segoe UI (natywna Windows)</option>
                <option value="jetbrains">JetBrains Mono (terminalowa)</option>
                <option value="system">System UI</option>
                <option value="georgia">Georgia (szeryfowa)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="studio-density">Gęstość odstępów</label>
              <select
                id="studio-density"
                value={theme.density}
                onChange={(e) => updateTheme({ density: e.target.value as SpacingDensity })}
              >
                <option value="compact">Kompaktowa (więcej danych)</option>
                <option value="comfortable">Zrównoważona (domyślna)</option>
                <option value="spacious">Przestronna</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="studio-elevation">Styl cienia kart</label>
              <select
                id="studio-elevation"
                value={theme.shape.cardElevation}
                onChange={(e) =>
                  updateTheme({
                    shape: { ...theme.shape, cardElevation: e.target.value as CardElevation },
                  })
                }
              >
                <option value="flat">Płaski (bez cieni)</option>
                <option value="subtle">Subtelna głębia</option>
                <option value="elevated">Wyraźne uniesienie</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="studio-fontsize">Rozmiar bazowy tekstu: {theme.typography.baseFontSize} px</label>
              <input
                id="studio-fontsize"
                type="range"
                min={12}
                max={17}
                value={theme.typography.baseFontSize}
                onChange={(e) =>
                  updateTheme({
                    typography: { ...theme.typography, baseFontSize: Number(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="studio-radius">Zaokrąglenie rogów: {theme.shape.borderRadius} px</label>
              <input
                id="studio-radius"
                type="range"
                min={0}
                max={20}
                value={theme.shape.borderRadius}
                onChange={(e) =>
                  updateTheme({
                    shape: { ...theme.shape, borderRadius: Number(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="studio-gap">Odstęp między kartami: {layout.gridGap} px</label>
              <input
                id="studio-gap"
                type="range"
                min={8}
                max={28}
                value={layout.gridGap}
                onChange={(e) => updateLayout({ gridGap: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <label htmlFor="studio-border">Grubość obramowań: {theme.shape.borderWidth} px</label>
              <input
                id="studio-border"
                type="range"
                min={0}
                max={2}
                value={theme.shape.borderWidth}
                onChange={(e) =>
                  updateTheme({
                    shape: { ...theme.shape, borderWidth: Number(e.target.value) },
                  })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="studio-chart-h">Wysokość wykresu: {layout.cardElements.chartHeight} px</label>
              <input
                id="studio-chart-h"
                type="range"
                min={52}
                max={180}
                value={layout.cardElements.chartHeight}
                onChange={(e) => toggleCardElement('chartHeight', Number(e.target.value))}
              />
            </div>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Cyfry tabelaryczne (tabular-nums)</span>
              <span className="toggle-sub">Wyrównuje liczniki zgłoszeń, aby liczby nie skakały przy odświeżaniu.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={theme.typography.tabularNumbers}
                onChange={(e) =>
                  updateTheme({
                    typography: { ...theme.typography, tabularNumbers: e.target.checked },
                  })
                }
              />
              <span className="switch-slider" />
            </label>
          </div>
        </section>

        {/* Global Layout & Panel Visibility */}
        <section className="panel-card">
          <h3>Struktura okna i widoczność paneli</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="studio-viewmode">Domyślny tryb siatki</label>
              <select
                id="studio-viewmode"
                value={layout.viewMode}
                onChange={(e) => updateLayout({ viewMode: e.target.value as ViewMode })}
              >
                <option value="grid">Siatka 12-kolumnowa (drag &amp; resize)</option>
                <option value="list">Lista pozioma</option>
                <option value="compact">Kafelki kompaktowe</option>
                <option value="noc">Ściana NOC</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="studio-sidebar-pos">Pozycja paska bocznego</label>
              <select
                id="studio-sidebar-pos"
                value={layout.sidebarPosition}
                onChange={(e) => updateLayout({ sidebarPosition: e.target.value as SidebarPosition })}
              >
                <option value="left">Po lewej stronie</option>
                <option value="right">Po prawej stronie</option>
                <option value="hidden">Ukryty (tryb pełnoekranowy)</option>
              </select>
            </div>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Pasek podsumowania KPI</span>
              <span className="toggle-sub">Kafelki z liczbą usług, ostrzeżeń i alarmów nad pulpitem.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={layout.panels.showKpiRibbon}
                onChange={(e) => togglePanel('showKpiRibbon', e.target.checked)}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Boczny panel szybkiej historii alertów</span>
              <span className="toggle-sub">Przypięty podgląd ostatnich zdarzeń po prawej stronie.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={layout.panels.showAlertsDrawer}
                onChange={(e) => togglePanel('showAlertsDrawer', e.target.checked)}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-title">Dolny pasek statusu</span>
              <span className="toggle-sub">Stan silnika odpytywania i aktywnego profilu.</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={layout.panels.showStatusFooter}
                onChange={(e) => togglePanel('showStatusFooter', e.target.checked)}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div style={{ marginTop: 6 }}>
            <button type="button" className="btn" onClick={onResetGridLayout}>
              <RotateCcw size={14} /> Resetuj układ i rozmiary kart do domyślnej siatki
            </button>
          </div>
        </section>

        {/* Card Elements & Custom CSS */}
        <section className="panel-card">
          <h3>Elementy na kartach usług i własny CSS</h3>

          {(
            [
              ['showChart', 'Wykres historii zgłoszeń', 'Interaktywny wykres SVG na każdej karcie'],
              ['showBaselineLine', 'Linia bazy (baseline)', 'Przerywana linia typowego ruchu na wykresie'],
              ['showThresholdLine', 'Linie progów na wykresie', 'Poziome linie limitu ostrzegawczego i krytycznego'],
              ['showLimitBar', 'Pasek wykorzystania limitu', 'Wizualny wskaźnik zbliżania się do progu'],
              ['showIndicators', 'Najczęstsze problemy / komponenty', 'Etykiety zgłaszanych usterek lub komponentów'],
              ['showProviderBadge', 'Etykieta źródła danych', 'Pokazuje typ dostawcy (API / Statuspage / Symulator)'],
              ['showLastChecked', 'Znacznik czasu sprawdzenia', 'Dokładna godzina ostatniego pobrania danych'],
              ['showQuickActions', 'Przyciski szybkich akcji', 'Odśwież, test skoku, link Downdetector, wyciszenie, edycja'],
            ] as Array<[keyof LayoutConfig['cardElements'], string, string]>
          ).map(([key, title, sub]) => (
            <div key={key} className="toggle-row">
              <div className="toggle-info">
                <span className="toggle-title">{title}</span>
                <span className="toggle-sub">{sub}</span>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={Boolean(layout.cardElements[key])}
                  onChange={(e) => toggleCardElement(key, e.target.checked)}
                />
                <span className="switch-slider" />
              </label>
            </div>
          ))}

          <div className="field" style={{ marginTop: 8 }}>
            <label htmlFor="studio-custom-css">Własny CSS (dla zaawansowanej personalizacji)</label>
            <textarea
              id="studio-custom-css"
              className="mono"
              placeholder="/* np. .service-card { letter-spacing: 0.01em; } */"
              value={theme.customCss}
              onChange={(e) => updateTheme({ customCss: e.target.value })}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
