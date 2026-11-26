import { FontFamilyChoice, ThemeConfig } from '@shared/types';

const FONT_MAP: Record<FontFamilyChoice, string> = {
  jakarta: "'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  jetbrains: "'JetBrains Mono', 'Cascadia Code', Consolas, ui-monospace, monospace",
  segoe: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(45, 212, 191, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(45, 212, 191, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function pickContrastText(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#071316';
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#071316';
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.52 ? '#071316' : '#ffffff';
}

export function applyThemeToDocument(theme: ThemeConfig, gridGap: number): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const { colors, typography, shape, density, mode } = theme;

  root.dataset.themeMode = mode;
  root.style.setProperty('--bg-canvas', colors.bgCanvas);
  root.style.setProperty('--bg-surface', colors.bgSurface);
  root.style.setProperty('--bg-elevated', colors.bgElevated);
  root.style.setProperty('--bg-hover', colors.bgHover);
  root.style.setProperty('--border-subtle', colors.borderSubtle);
  root.style.setProperty('--text-primary', colors.textPrimary);
  root.style.setProperty('--text-secondary', colors.textSecondary);
  root.style.setProperty('--text-muted', colors.textMuted);
  root.style.setProperty('--accent', colors.accent);
  root.style.setProperty('--accent-fg', pickContrastText(colors.accent));
  root.style.setProperty('--accent-soft', hexToRgba(colors.accent, mode === 'dark' ? 0.16 : 0.12));
  root.style.setProperty('--status-ok', colors.ok);
  root.style.setProperty('--status-ok-soft', hexToRgba(colors.ok, mode === 'dark' ? 0.16 : 0.12));
  root.style.setProperty('--status-warning', colors.warning);
  root.style.setProperty('--status-warning-soft', hexToRgba(colors.warning, mode === 'dark' ? 0.17 : 0.14));
  root.style.setProperty('--status-critical', colors.critical);
  root.style.setProperty('--status-critical-soft', hexToRgba(colors.critical, mode === 'dark' ? 0.18 : 0.13));

  root.style.setProperty('--font-sans', FONT_MAP[typography.fontFamily] ?? FONT_MAP.jakarta);
  root.style.setProperty('--font-size-base', `${Math.min(18, Math.max(11, typography.baseFontSize))}px`);
  root.style.setProperty('--num-variant', typography.tabularNumbers ? 'tabular-nums' : 'normal');

  root.style.setProperty('--radius', `${shape.borderRadius}px`);
  root.style.setProperty('--radius-sm', `${Math.max(2, Math.round(shape.borderRadius * 0.6))}px`);
  root.style.setProperty('--border-width', `${shape.borderWidth}px`);

  const shadowMap = {
    flat: 'none',
    subtle:
      mode === 'dark'
        ? '0 2px 10px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.04)'
        : '0 1px 4px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.04)',
    elevated:
      mode === 'dark'
        ? '0 10px 28px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.06)'
        : '0 8px 24px rgba(15, 23, 42, 0.10), 0 2px 6px rgba(15, 23, 42, 0.05)',
  };
  root.style.setProperty('--card-shadow', shadowMap[shape.cardElevation]);

  const densityPad = density === 'compact' ? '11px' : density === 'spacious' ? '22px' : '16px';
  const pagePad = density === 'compact' ? '12px' : density === 'spacious' ? '26px' : '20px';
  root.style.setProperty('--pad-card', densityPad);
  root.style.setProperty('--pad-page', pagePad);
  root.style.setProperty('--gap-grid', `${gridGap}px`);

  // Apply custom user CSS safely inside a dedicated style tag
  let customTag = document.getElementById('downguard-custom-css') as HTMLStyleElement | null;
  if (!customTag) {
    customTag = document.createElement('style');
    customTag.id = 'downguard-custom-css';
    document.head.appendChild(customTag);
  }
  customTag.textContent = theme.customCss || '';
}
