import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { apiRequest, formatRelativeDe, formatTimestampDe } from '../lib/api';
import type { DeviceRow, HostEvent, MonitorState } from '../types';

const KIND_LABELS: Record<string, string> = {
  '': 'Unbekannt',
  server: 'Server',
  desktop: 'Desktop',
  laptop: 'Laptop',
  mobile: 'Mobil',
  iot: 'IoT',
  network: 'Netzwerk',
  printer: 'Drucker',
  media: 'Medien',
  other: 'Sonstiges',
};

type Mode = 'table' | 'cards';
type Filter = 'all' | 'online' | 'offline' | 'unknown';
const MODE_KEY = 'lanwizard-devices-view';

function loadMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'cards' ? 'cards' : 'table';
  } catch {
    return 'table';
  }
}

const EVENT_LABEL: Record<string, string> = { new: 'Neu entdeckt', online: 'Online', offline: 'Offline' };

export function DevicesView() {
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [monitor, setMonitor] = useState<MonitorState | null>(null);
  const [mode, setMode] = useState<Mode>(loadMode);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [events, setEvents] = useState<HostEvent[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState({ enabled: true, interval: 120, retention: 168, ports: '' });

  const load = useCallback(async () => {
    try {
      const [d, m] = await Promise.all([apiRequest<DeviceRow[]>('/api/devices'), apiRequest<MonitorState>('/api/monitor')]);
      setDevices(d);
      setMonitor(m);
    } catch (err) {
      setMsg((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 15000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (monitor) {
      setCfg({
        enabled: monitor.settings.monitor_enabled,
        interval: monitor.settings.monitor_interval,
        retention: monitor.settings.retention_hours,
        ports: monitor.settings.monitor_ports,
      });
    }
    // nur beim ersten Laden synchronisieren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monitor?.settings.monitor_ports]);

  useEffect(() => {
    if (!selected) {
      setEvents([]);
      return;
    }
    apiRequest<HostEvent[]>(`/api/events?ip=${encodeURIComponent(selected)}&limit=100`)
      .then(setEvents)
      .catch(() => setEvents([]));
  }, [selected, devices.length]);

  function changeMode(next: Mode) {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* ignore */
    }
  }

  async function save(d: DeviceRow, patch: Partial<Pick<DeviceRow, 'kind' | 'label' | 'known' | 'watch'>>) {
    const next = { ...d, ...patch };
    setDevices((list) => list.map((x) => (x.ip === d.ip ? next : x)));
    try {
      await apiRequest('/api/devices', {
        method: 'POST',
        body: JSON.stringify({ ip: d.ip, kind: next.kind, label: next.label, known: !!next.known, watch: !!next.watch }),
      });
    } catch (err) {
      setMsg((err as Error).message);
      await load();
    }
  }

  async function runNow() {
    setBusy(true);
    setMsg('');
    try {
      const r = await apiRequest<Record<string, unknown>>('/api/monitor/run', { method: 'POST', body: '{}' });
      setMsg(r.skipped ? `Übersprungen: ${String(r.skipped)}` : `Geprüft: ${String(r.checked)} Hosts, ${String(r.online)} online.`);
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveCfg(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/monitor/settings', {
        method: 'POST',
        body: JSON.stringify({
          monitor_enabled: cfg.enabled,
          monitor_interval: cfg.interval,
          retention_hours: cfg.retention,
          monitor_ports: cfg.ports,
        }),
      });
      setMsg('Monitor-Einstellungen gespeichert.');
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === 'online' && !d.online) return false;
      if (filter === 'offline' && d.online) return false;
      if (filter === 'unknown' && d.known) return false;
      return !q || `${d.ip} ${d.label} ${d.host_name} ${d.vendor} ${d.mac} ${d.kind}`.toLowerCase().includes(q);
    });
  }, [devices, filter, search]);

  const onlineCount = devices.filter((d) => d.online).length;
  const unknownCount = devices.filter((d) => !d.known).length;
  const field =
    'h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]';

  function controls(d: DeviceRow) {
    return (
      <>
        <select aria-label="Gerätetyp" className={field} value={d.kind} onChange={(e) => save(d, { kind: e.target.value })}>
          {Object.entries(KIND_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          aria-label="Label"
          className={`${field} w-36`}
          defaultValue={d.label}
          maxLength={80}
          placeholder="Label"
          onBlur={(e) => {
            if (e.target.value !== d.label) void save(d, { label: e.target.value });
          }}
        />
        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <input type="checkbox" checked={!!d.known} onChange={(e) => save(d, { known: e.target.checked ? 1 : 0 })} />
          Bekannt
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <input type="checkbox" checked={!!d.watch} onChange={(e) => save(d, { watch: e.target.checked ? 1 : 0 })} />
          Alarm
        </label>
        <button
          type="button"
          onClick={() => setSelected(selected === d.ip ? '' : d.ip)}
          className="h-9 rounded-xl border border-[var(--border)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
        >
          Verlauf
        </button>
      </>
    );
  }

  const dot = (d: DeviceRow) => (
    <span
      aria-label={d.online ? 'online' : 'offline'}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${d.online ? 'bg-[var(--status-ok)]' : 'bg-[var(--status-err)]'}`}
    />
  );

  return (
    <div className="space-y-5">
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--text)]">Online-Monitor</p>
            <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
              {monitor?.last_run
                ? `Letzter Lauf ${formatRelativeDe(monitor.last_run)} · ${monitor.checked} geprüft · ${monitor.online} online · ${monitor.duration_ms} ms`
                : 'Noch kein Lauf seit dem Start'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={runNow}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Jetzt prüfen
          </button>
        </div>
        <form onSubmit={saveCfg} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_1fr_2fr_auto] sm:items-center">
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text)]">
            <input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
            Aktiv
          </label>
          <label className="text-xs text-[var(--text-muted)]">
            Intervall (s)
            <input type="number" min={30} max={3600} className={`${field} mt-1 w-full`} value={cfg.interval} onChange={(e) => setCfg({ ...cfg, interval: Number(e.target.value) })} />
          </label>
          <label className="text-xs text-[var(--text-muted)]">
            Verlauf (Stunden)
            <input type="number" min={1} max={8760} className={`${field} mt-1 w-full`} value={cfg.retention} onChange={(e) => setCfg({ ...cfg, retention: Number(e.target.value) })} />
          </label>
          <label className="text-xs text-[var(--text-muted)]">
            Prüf-Ports
            <input className={`${field} font-mono-tabular mt-1 w-full`} value={cfg.ports} onChange={(e) => setCfg({ ...cfg, ports: e.target.value })} />
          </label>
          <button type="submit" className="h-9 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] sm:mt-4">
            Speichern
          </button>
        </form>
        {msg && <p role="status" className="mt-3 text-xs text-[var(--text-muted)]">{msg}</p>}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="IP, Label, Hersteller oder MAC suchen…"
            aria-label="Geräte durchsuchen"
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-4 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <select aria-label="Filter" className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">Alle ({devices.length})</option>
          <option value="online">Online ({onlineCount})</option>
          <option value="offline">Offline ({devices.length - onlineCount})</option>
          <option value="unknown">Nicht bestätigt ({unknownCount})</option>
        </select>
        <div className="surface-card inline-flex rounded-2xl p-1" role="group" aria-label="Ansicht">
          {(['table', 'cards'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => changeMode(m)}
              className={`h-9 rounded-xl px-3 text-xs font-semibold ${mode === m ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-muted)]'}`}
            >
              {m === 'table' ? 'Tabelle' : 'Karten'}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="surface-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
          Keine Geräte. Der Monitor legt sie nach dem ersten Lauf aus Index und Discovery an.
        </div>
      ) : mode === 'table' ? (
        <section className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                <th className="px-4 py-3 font-medium">Gerät</th>
                <th className="px-4 py-3 font-medium">Hersteller / MAC</th>
                <th className="px-4 py-3 font-medium">Letzte Änderung</th>
                <th className="px-4 py-3 font-medium">Einstellungen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visible.map((d) => (
                <tr key={d.ip} className="align-middle hover:bg-[var(--surface-hover)]">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      {dot(d)}
                      <div>
                        <p className="font-mono-tabular text-sm font-semibold text-[var(--text)]">{d.ip}</p>
                        <p className="text-xs text-[var(--text-muted)]">{d.label || d.host_name || 'ohne Namen'} · {d.open_ports} Dienste</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[var(--text-muted)]">
                    {d.vendor || '–'}
                    <br />
                    <span className="font-mono-tabular">{d.mac || ''}</span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[var(--text-muted)]">{d.last_change ? formatRelativeDe(d.last_change) : '–'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">{controls(d)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visible.map((d) => (
            <article key={d.ip} className="surface-card rounded-2xl p-4">
              <div className="flex items-center gap-2">
                {dot(d)}
                <p className="font-mono-tabular text-sm font-semibold text-[var(--text)]">{d.ip}</p>
                <p className="truncate text-xs text-[var(--text-muted)]">{d.label || d.host_name}</p>
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {d.vendor || 'Hersteller unbekannt'} {d.mac ? `· ${d.mac}` : ''} · {d.open_ports} Dienste
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">{controls(d)}</div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <section className="surface-card rounded-2xl p-5">
          <p className="text-sm font-semibold text-[var(--text)]">Verlauf {selected}</p>
          {events.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--text-muted)]">Keine Ereignisse im gespeicherten Zeitraum.</p>
          ) : (
            <ul className="font-mono-tabular mt-2 space-y-1 text-xs text-[var(--text-muted)]">
              {events.map((ev, i) => (
                <li key={`${ev.ts}-${i}`}>
                  {formatTimestampDe(ev.ts)} · {EVENT_LABEL[ev.kind] || ev.kind}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
