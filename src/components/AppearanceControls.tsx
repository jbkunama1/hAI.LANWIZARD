import { Moon, Sun } from 'lucide-react';
import type { PaletteId, ThemeMode } from '../types';

interface AppearanceControlsProps {
  palette: PaletteId;
  mode: ThemeMode;
  onPaletteChange: (p: PaletteId) => void;
  onModeToggle: () => void;
}

const PALETTES: Array<{ id: PaletteId; label: string; swatch: string }> = [
  { id: 'ocean', label: 'Ocean', swatch: '#2dd4bf' },
  { id: 'forest', label: 'Forest', swatch: '#4ade80' },
  { id: 'sunset', label: 'Sunset', swatch: '#fb923c' },
  { id: 'violet', label: 'Violet', swatch: '#a78bfa' },
];

export function AppearanceControls({
  palette,
  mode,
  onPaletteChange,
  onModeToggle,
}: AppearanceControlsProps) {
  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--card-shadow)]"
      aria-label="Darstellung"
    >
      <div className="flex items-center gap-1 px-1" role="radiogroup" aria-label="Farbpalette">
        {PALETTES.map((p) => {
          const active = palette === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Farbpalette ${p.label}`}
              title={p.label}
              onClick={() => onPaletteChange(p.id)}
              className={`flex h-8 w-8 items-center justify-center rounded-xl transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active ? 'bg-[var(--surface-subtle)] scale-105' : 'hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span
                className="h-3.5 w-3.5 rounded-full transition-transform duration-150"
                style={{
                  backgroundColor: p.swatch,
                  boxShadow: active ? `0 0 0 2px var(--surface), 0 0 0 3.5px ${p.swatch}` : 'none',
                }}
              />
            </button>
          );
        })}
      </div>

      <span className="h-5 w-px bg-[var(--border)]" aria-hidden="true" />

      <button
        type="button"
        onClick={onModeToggle}
        role="switch"
        aria-checked={mode === 'dark'}
        aria-label={mode === 'dark' ? 'Zu Hellmodus wechseln' : 'Zu Dunkelmodus wechseln'}
        title={mode === 'dark' ? 'Zu Hell wechseln' : 'Zu Dunkel wechseln'}
        className="flex h-8 min-w-[36px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] whitespace-nowrap shrink-0"
      >
        {mode === 'dark' ? (
          <Moon className="h-3.5 w-3.5 text-[var(--accent)]" />
        ) : (
          <Sun className="h-3.5 w-3.5 text-[var(--accent)]" />
        )}
        <span className="hidden sm:inline">{mode === 'dark' ? 'Dunkel' : 'Hell'}</span>
      </button>
    </div>
  );
}
