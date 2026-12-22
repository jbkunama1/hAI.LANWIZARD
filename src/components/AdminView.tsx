import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Lock,
  Save,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthState, DockerBundleFile, LanSettings } from '../types';
import { AdminMaintenance } from './AdminMaintenance';

interface AdminViewProps {
  settings: LanSettings;
  authState: AuthState;
  onSaveSettings: (next: LanSettings) => Promise<void>;
  onClaimPassword: (password: string) => Promise<void>;
  onChangePassword: (current: string, next: string) => Promise<void>;
  onRestoreBackup: (json: unknown) => Promise<number>;
  onNotify: (msg: string) => void;
}

export function AdminView({
  settings,
  authState,
  onSaveSettings,
  onClaimPassword,
  onChangePassword,
  onRestoreBackup,
  onNotify,
}: AdminViewProps) {
  const [form, setForm] = useState<LanSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [bundleFiles, setBundleFiles] = useState<DockerBundleFile[]>([]);
  const [selectedRelPath, setSelectedRelPath] = useState<string>('INTEGRATION_README.md');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    apiRequest<{ files: DockerBundleFile[] }>('/api/export/docker-bundle')
      .then((res) => {
        setBundleFiles(res.files);
        if (res.files.length > 0) setSelectedRelPath(res.files[0].relPath);
      })
      .catch(() => {});
  }, []);

  const activeFile = bundleFiles.find((f) => f.relPath === selectedRelPath) || bundleFiles[0];

  async function handleSettingsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(form);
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

  function handleDownloadFile(file: DockerBundleFile) {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.label.split('/').pop() || file.label;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadInstallerScript() {
    const lines = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '# Installiert hAI.LANPortal als Drop-in-Modul in ein bestehendes hAI.LANSCAN-Repository.',
      '# core.py und discovery.py bleiben zu 100 % unveraendert.',
      'mkdir -p templates static',
      '',
    ];
    for (const file of bundleFiles) {
      lines.push(`echo "Schreibe ${file.relPath} ..."`);
      lines.push(`cat <<'HAI_EOF_${file.relPath.replace(/[^a-zA-Z0-9]/g, '_')}' > "${file.relPath}"`);
      lines.push(file.content);
      lines.push(`HAI_EOF_${file.relPath.replace(/[^a-zA-Z0-9]/g, '_')}`);
      lines.push('');
    }
    lines.push('echo "Fertig! Starte nun den gemeinsamen Container mit: docker compose up -d --build"');
    const blob = new Blob([lines.join('\n')], { type: 'text/x-shellscript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'install-hai-lanportal-into-lanscan.sh';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Installations-Skript für hAI.LANSCAN heruntergeladen.');
  }

  return (
    <div className="space-y-6">
      {/* 1. Single-Container Docker & Flask Integrationspaket */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-[var(--text)]">
              Single-Container Integrationspaket für hAI.LANSCAN
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Drop-in Flask/SQLite-Modul (`portal.py`) + Docker Compose. Dein bestehendes `core.py` und `discovery.py` bleiben unverändert.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadInstallerScript}
            disabled={bundleFiles.length === 0}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Installations-Skript (.sh)
          </button>
        </div>

        {bundleFiles.length > 0 && activeFile && (
          <div className="mt-4 space-y-3">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {bundleFiles.map((f) => {
                const active = f.relPath === activeFile.relPath;
                return (
                  <button
                    key={f.relPath}
                    type="button"
                    onClick={() => {
                      setSelectedRelPath(f.relPath);
                      setCopied(false);
                    }}
                    className={`font-mono-tabular inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                        : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
                <span className="text-xs text-[var(--text-muted)]">{activeFile.description}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(activeFile.content);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Kopiert' : 'Kopieren'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(activeFile)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Datei
                  </button>
                </div>
              </div>
              <pre className="font-mono-tabular max-h-80 overflow-auto p-3.5 text-xs leading-relaxed text-[var(--text)]">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 2. LANSCAN Einstellungen */}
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

        {/* 3. Portal-Backup & Passwortschutz */}
        <div className="space-y-6">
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
          </section>

          <section className="surface-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="font-display text-lg font-semibold tracking-tight text-[var(--text)]">
                Passwortschutz
              </h2>
            </div>

            {authState.source === 'env' ? (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                Das Administrator-Passwort ist aktiv über die Umgebungsvariable `ADMIN_PASSWORD` konfiguriert.
              </p>
            ) : !authState.required ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwBusy(true);
                  try {
                    await onClaimPassword(newPassword);
                    setNewPassword('');
                  } finally {
                    setPwBusy(false);
                  }
                }}
                className="mt-3 space-y-3"
              >
                <p className="text-xs text-[var(--text-muted)]">
                  Aktuell ist kein Passwort gesetzt (direkter Vorschau-Modus). Optional kannst du hier ein Admin-Passwort mit scrypt-Hash festlegen.
                </p>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={4}
                  required
                  placeholder="Neues Admin-Passwort (mind. 4 Zeichen)"
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="h-11 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)]"
                >
                  Passwortschutz aktivieren
                </button>
              </form>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwBusy(true);
                  try {
                    await onChangePassword(currentPassword, newPassword);
                    setCurrentPassword('');
                    setNewPassword('');
                  } finally {
                    setPwBusy(false);
                  }
                }}
                className="mt-3 space-y-3"
              >
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  placeholder="Bisheriges Passwort"
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={4}
                  required
                  placeholder="Neues Passwort"
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="h-11 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  Passwort aktualisieren
                </button>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* 4. Netzwerk-Erkennung & Daten bereinigen (Reload nach Löschen über leeren Restore) */}
      <AdminMaintenance
        settings={settings}
        onSaveSettings={onSaveSettings}
        onReload={() => onRestoreBackup({ groups: [], cards: [] })}
        onNotify={onNotify}
      />
    </div>
  );
}
