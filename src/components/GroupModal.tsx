import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { PortalGroup } from '../types';
import { ServiceIcon } from './ServiceIcon';

interface GroupModalProps {
  open: boolean;
  groups: PortalGroup[];
  onClose: () => void;
  onCreate: (name: string, icon: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

export function GroupModal({ open, groups, onClose, onCreate, onDelete }: GroupModalProps) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('layers');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate(name.trim(), icon);
      setName('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] w-full flex-col rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] sm:max-w-md sm:rounded-2xl">
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />

        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 id="group-modal-title" className="text-base font-semibold text-[var(--text)]">
            Karten-Gruppen verwalten
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-[var(--status-err)]/40 bg-[var(--status-err)]/10 px-3 py-2 text-sm text-[var(--status-err)]">
              {error}
            </p>
          )}

          <form onSubmit={handleAdd} className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Neue Gruppe (z. B. Überwachung)"
              maxLength={80}
              required
              className="h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <select
              aria-label="Gruppensymbol"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 text-sm text-[var(--text)] outline-none"
            >
              <option value="layers">Standard</option>
              <option value="router">Netzwerk</option>
              <option value="server">Server</option>
              <option value="home">Smart Home</option>
              <option value="hard-drive">Speicher</option>
              <option value="cpu">KI / Apps</option>
              <option value="shield">Sicherheit</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              aria-label="Gruppe hinzufügen"
              className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-[var(--accent)] px-3 text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {groups.map((g) => (
              <li key={g.id} className="flex items-center justify-between py-2.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                    <ServiceIcon name={g.icon} className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-medium text-[var(--text)]">{g.name}</span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onDelete(g.id);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  aria-label={`${g.name} löschen`}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--status-err)]/10 hover:text-[var(--status-err)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
