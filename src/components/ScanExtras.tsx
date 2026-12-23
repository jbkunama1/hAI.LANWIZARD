import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EnvCheck, ScanProfile, ScanRow, ScanStatus } from '../types';

export function EnvBanner() {
  const [env, setEnv] = useState<EnvCheck | null>(null);

  useEffect(() => {
    apiRequest<EnvCheck>('/api/env/check')
      .then(setEnv)
      .catch(() => undefined);
  }, []);

  if (!env || env.ok) return null;
  return (
    <div
      role="alert"
      className="mb-5 rounded-2xl border border-[var(--status-warn)]/50 bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text)]"
    >
      <p className="font-semibold text-[var(--status-warn)]">Umgebung prüfen: Scan-Ergebnisse könnten unvollständig oder falsch sein</p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[var(--text-muted)]">
        {env.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <p className="font-mono-tabular mt-2 text-[11px] text-[var(--text-muted)]">
        Interfaces: {env.interfaces.length ? env.interfaces.map((i) => `${i.name} ${i.address}${i.allowed ? '' : ' (außerhalb)'}`).join(' · ') : 'keine'}
      </p>
    </div>
  );
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '–';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

export function ScanEta({ status, scans }: { status: ScanStatus; scans: ScanRow[] }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!status.running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [status.running]);

  if (!status.running) return null;
  const cur = scans.find((s) => s.id === status.scan_id);
  const startedMs = cur ? Date.parse(cur.started) : NaN;
  const elapsed = Number.isFinite(startedMs) ? Math.max(0, (now - startedMs) / 1000) : NaN;
  const remaining =
    status.done > 0 && Number.isFinite(elapsed) ? (elapsed * (status.total - status.done)) / status.done : NaN;
  const prev = scans.find(
    (s) => s.id !== status.scan_id && s.state === 'done' && s.finished && s.targets === status.targets && s.ports === status.ports
  );
  const prevSec = prev && prev.finished ? (Date.parse(prev.finished) - Date.parse(prev.started)) / 1000 : NaN;

  return (
    <p className="font-mono-tabular -mt-2 mb-4 text-xs text-[var(--text-muted)]">
      Laufzeit {fmt(elapsed)} · geschätzt noch {fmt(remaining)}
      {Number.isFinite(prevSec) ? ` · letzter gleicher Lauf: ${fmt(prevSec)}` : ' · erster Lauf mit diesen Einstellungen, keine Vergleichszeit'}
    </p>
  );
}

export function ProfilesPanel({
  running,
  onStart,
}: {
  running: boolean;
  onStart: (targets: string, ports: string) => Promise<void>;
}) {
  const [profiles, setProfiles] = useState<ScanProfile[]>([]);
  const [name, setName] = useState('');
  const [targets, setTargets] = useState('');
  const [ports, setPorts] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      setProfiles(await apiRequest<ScanProfile[]>('/api/profiles'));
    } catch {
      /* Profile optional */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await apiRequest('/api/profiles', { method: 'POST', body: JSON.stringify({ name, targets, ports }) });
      setName('');
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  async function remove(id: number) {
    await apiRequest(`/api/profiles/${id}`, { method: 'DELETE' }).catch(() => undefined);
    await load();
  }

  async function start(p: ScanProfile) {
    setMsg('');
    try {
      await onStart(p.targets, p.ports);
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  const field =
    'h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]';

  return (
    <details className="surface-card mb-4 rounded-2xl p-4">
      <summary className="cursor-pointer text-sm font-semibold text-[var(--text)]">Scan-Profile ({profiles.length})</summary>
      <div className="mt-3 space-y-3">
        {profiles.length === 0 && <p className="text-xs text-[var(--text-muted)]">Noch keine Profile gespeichert.</p>}
        {profiles.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text)]">{p.name}</p>
              <p className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">
                {p.targets} · {p.ports}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={running}
                onClick={() => start(p)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                Starten
              </button>
              <button
                type="button"
                onClick={() => remove(p.id)}
                aria-label={`${p.name} löschen`}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
        <form onSubmit={save} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" required />
          <input className={field} value={targets} onChange={(e) => setTargets(e.target.value)} placeholder="192.168.178.0/24" required />
          <input className={field} value={ports} onChange={(e) => setPorts(e.target.value)} placeholder="22,80,443 oder 1-65535" required />
          <button type="submit" className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)]">
            <Plus className="h-3.5 w-3.5" />
            Speichern
          </button>
        </form>
        {msg && <p role="alert" className="text-xs text-[var(--status-err)]">{msg}</p>}
      </div>
    </details>
  );
}
