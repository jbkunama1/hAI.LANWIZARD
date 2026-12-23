import React, { useEffect, useState } from 'react';
import { Download, Save, Upload } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { LanSettings } from '../types';
import { AdminMaintenance } from './AdminMaintenance';

interface AdminViewProps {
  settings: LanSettings;
  onSaveSettings: (next: LanSettings) => Promise<void>;
  onRestoreBackup: (json: unknown) => Promise<number>;
  onNotify: (msg: string) => void;
}

export function AdminView({ settings, onSaveSettings, onRestoreBackup, onNotify }: AdminViewProps) {
  const [form, setForm] = useState<LanSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  async function handleSettingsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(form);
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleExportBackup() {
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/portal/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hai-lanportal-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Portal-Backup als JSON heruntergeladen.');
    } catch (err) {
      onNotify((err as Error).message);
    }
  }

  async function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const count = await onRestoreBackup(parsed);
      onNotify(`${count} Portal-Karten erfolgreich importiert.`);
    } catch (err) {
      onNotify(`Import fehlgeschlagen: ${(err as Error).message}`);
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="surface-card rounded-2xl p-5 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-[var(--text)]">
            LANSCAN-Standardwerte
          </h2>
          <form onSubmit={handleSettingsSubmit} className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">Standard-Ziele</label>
              <input
                value={form.targets}
                onChange={(e) => setForm({ ...form, targets: e.target.value })}
                required
                className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">Standard-Ports</label>
              <input
                value={form.ports}
                onChange={(e) => setForm({ ...form, ports: e.target.value })}
                required
                className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">Timeout (s)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="10"
                  value={form.timeout}
                  onChange={(e) => setForm({ ...form, timeout: Number(e.target.value) })}
                  required
                  className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-muted)]">Parallelität</label>
                <input
                  type="number"
                  min="1"
                  max="256"
                  value={form.workers}
                  onChange={(e) => setForm({ ...form, workers: Number(e.target.value) })}
                  required
                  className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5">
              <input
                type="checkbox"
                checked={form.http}
                onChange={(e) => setForm({ ...form, http: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span className="text-sm text-[var(--text)]">HTTP-/HTTPS-Startseite &amp; Seitentitel abfragen</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Speichere…' : 'Einstellungen speichern'}
            </button>
          </form>
        </section>

        <section className="surface-card rounded-2xl p-5 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-[var(--text)]">
            Portal-Backup &amp; Restore
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Sichere deine kuratierten Gruppen und Karten als JSON-Datei oder spiele sie in einen neuen Container ein.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
            >
              <Download className="h-4 w-4 text-[var(--accent)]" />
              JSON exportieren
            </button>

            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]">
              <Upload className="h-4 w-4 text-[var(--accent)]" />
              JSON importieren
              <input type="file" accept="application/json" onChange={handleRestoreFile} className="sr-only" />
            </label>
          </div>
          <p className="mt-4 text-xs text-[var(--text-muted)]">
            Das Admin-Passwort wird ausschließlich über die Umgebungsvariable `ADMIN_PASSWORD` gesetzt.
          </p>
        </section>
      </div>

      <AdminMaintenance
        settings={settings}
        onSaveSettings={onSaveSettings}
        onReload={() => onRestoreBackup({ groups: [], cards: [] })}
        onNotify={onNotify}
      />
    </div>
  );
}
