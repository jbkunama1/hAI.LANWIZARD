import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { isSafeHttpUrl } from '../lib/api';
import type { PortalCard, PortalGroup } from '../types';
import { ICON_OPTIONS, ServiceIcon } from './ServiceIcon';

interface CardModalProps {
  open: boolean;
  card: PortalCard | null;
  groups: PortalGroup[];
  onClose: () => void;
  onSave: (payload: {
    id?: number;
    title: string;
    url: string;
    subtitle: string;
    group_id: number | null;
    icon: string;
    is_pinned: boolean;
    sort_order: number;
    notes: string;
  }) => Promise<void>;
  onDelete?: (id: number) => Promise<void>;
}

export function CardModal({ open, card, groups, onClose, onSave, onDelete }: CardModalProps) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [icon, setIcon] = useState('server');
  const [isPinned, setIsPinned] = useState(false);
  const [sortOrder, setSortOrder] = useState('100');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (card) {
      setTitle(card.title);
      setUrl(card.url);
      setSubtitle(card.subtitle);
      setGroupId(card.group_id ? String(card.group_id) : '');
      setIcon(card.icon || 'server');
      setIsPinned(Boolean(card.is_pinned));
      setSortOrder(String(card.sort_order ?? 100));
      setNotes(card.notes || '');
    } else {
      setTitle('');
      setUrl('http://192.168.178.');
      setSubtitle('');
      setGroupId(groups[0] ? String(groups[0].id) : '');
      setIcon('server');
      setIsPinned(false);
      setSortOrder('100');
      setNotes('');
    }
  }, [open, card, groups]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Bitte einen Titel angeben.');
      return;
    }
    if (!isSafeHttpUrl(url)) {
      setError('Bitte eine gültige URL mit http:// oder https:// angeben.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        id: card?.id,
        title: title.trim(),
        url: url.trim(),
        subtitle: subtitle.trim(),
        group_id: groupId ? Number(groupId) : null,
        icon,
        is_pinned: isPinned,
        sort_order: Number(sortOrder) || 100,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!card || !onDelete) return;
    setSaving(true);
    try {
      await onDelete(card.id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full flex-col rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] sm:max-w-lg sm:rounded-2xl">
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />

        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 id="card-modal-title" className="text-base font-semibold text-[var(--text)]">
            {card ? 'Portal-Karte bearbeiten' : 'Neue Portal-Karte'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-[var(--status-err)]/40 bg-[var(--status-err)]/10 px-3.5 py-2.5 text-sm text-[var(--status-err)]">
              {error}
            </p>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-title">
              Titel
            </label>
            <input
              id="card-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
              placeholder="z. B. Proxmox VE"
              className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-url">
              Ziel-URL (http:// oder https://)
            </label>
            <input
              id="card-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={2048}
              required
              placeholder="https://192.168.178.10:8006/"
              className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-subtitle">
              Beschreibung
            </label>
            <input
              id="card-subtitle"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              maxLength={200}
              placeholder="Kurzer Zweck des Dienstes"
              className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-group">
                Gruppe
              </label>
              <select
                id="card-group"
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">Ohne Gruppe</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-order">
                Sortiernummer
              </label>
              <input
                id="card-order"
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Symbol</span>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {ICON_OPTIONS.map((opt) => {
                const selected = icon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIcon(opt.id)}
                    title={opt.label}
                    aria-label={opt.label}
                    aria-pressed={selected}
                    className={`flex h-11 items-center justify-center rounded-xl border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                    }`}
                  >
                    <ServiceIcon name={opt.id} className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            <span className="text-sm text-[var(--text)]">Als Favorit ganz oben anpinnen</span>
          </label>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]" htmlFor="card-notes">
              Notizen (optional)
            </label>
            <textarea
              id="card-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              placeholder="z. B. VLAN, Backup-Zeitplan oder Login-Hinweis"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          {card?.source_ip && (
            <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
              Verknüpft mit LANSCAN-Fund: {card.source_ip}
              {card.source_port ? `:${card.source_port}` : ''}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
            {card && onDelete ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="flex h-11 items-center gap-2 rounded-xl border border-[var(--status-err)]/40 px-4 text-sm font-medium text-[var(--status-err)] transition-colors hover:bg-[var(--status-err)]/10 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                Löschen
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {saving ? 'Speichere…' : 'Speichern'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
