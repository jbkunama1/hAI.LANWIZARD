import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Pencil,
  Play,
  Plus,
  Search,
  Square,
  X,
} from 'lucide-react';
import { formatRelativeDe, formatTimestampDe, safeHref } from '../lib/api';
import type { LanSettings, ScanRow, ScanStatus, ServiceRow } from '../types';

interface ScannerViewProps {
  services: ServiceRow[];
  scans: ScanRow[];
  scanStatus: ScanStatus;
  settings: LanSettings;
  prefillHost: string | null;
  onConsumePrefill: () => void;
  onStartScan: (targets: string, ports: string) => Promise<void>;
  onStopScan: () => Promise<void>;
  onPromoteService: (ip: string, port: number) => Promise<void>;
  onSaveHostMeta: (ip: string, name: string, tags: string, notes: string) => Promise<void>;
  onExportCsv: () => void;
}

type SubView = 'index' | 'archive' | 'scan' | 'history';
type ViewMode = 'cards' | 'grid' | 'list' | 'compact' | 'detail';

const VIEW_KEY = 'lanwizard-index-view';

const VIEW_OPTIONS: Array<{ id: ViewMode; label: string; hint: string }> = [
  { id: 'cards', label: 'Karten', hint: 'Hosts als Karten, 2 Spalten' },
  { id: 'grid', label: 'Grid', hint: 'Hosts als Karten, 3 Spalten' },
  { id: 'list', label: 'Liste', hint: 'Tabelle, eine Zeile je Dienst' },
  { id: 'compact', label: 'Kompakt', hint: 'Dichte Einzeiler im Raster' },
  { id: 'detail', label: '3 Zeilen', hint: 'Je Dienst drei Zeilen mit allen Details' },
];

function loadViewMode(): ViewMode {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw && VIEW_OPTIONS.some((o) => o.id === raw)) return raw as ViewMode;
  } catch {
    // ignore storage errors
  }
  return 'cards';
}

function deltaLabel(delta: string): string {
  if (delta === 'new') return 'Neu';
  if (delta === 'changed') return 'Geändert';
  return '';
}

export function ScannerView({
  services,
  scans,
  scanStatus,
  settings,
  prefillHost,
  onConsumePrefill,
  onStartScan,
  onStopScan,
  onPromoteService,
  onSaveHostMeta,
  onExportCsv,
}: ScannerViewProps) {
  const [subView, setSubView] = useState<SubView>('index');
  const [viewMode, setViewMode] = useState<ViewMode>(loadViewMode);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'web' | 'new' | 'changed'>('all');

  const [targets, setTargets] = useState(settings.targets);
  const [ports, setPorts] = useState(settings.ports);
  const [profile, setProfile] = useState('');
  const [scanError, setScanError] = useState('');
  const [promotingKey, setPromotingKey] = useState<string | null>(null);

  const [editingHost, setEditingHost] = useState<{
    ip: string;
    name: string;
    tags: string;
    notes: string;
  } | null>(null);

  useEffect(() => {
    setTargets(settings.targets);
    setPorts(settings.ports);
  }, [settings.targets, settings.ports]);

  useEffect(() => {
    if (prefillHost) {
      setTargets(prefillHost);
      setSubView('scan');
      onConsumePrefill();
    }
  }, [prefillHost, onConsumePrefill]);

  function changeViewMode(next: ViewMode) {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const matchesSearch = (s: ServiceRow, q: string): boolean =>
    !q ||
    `${s.ip} ${s.port} ${s.service} ${s.title} ${s.host_name} ${s.host_tags} ${s.server}`
      .toLowerCase()
      .includes(q);

  const activeServices = useMemo(() => services.filter((s) => s.status_delta !== 'stale'), [services]);
  const archivedServices = useMemo(() => services.filter((s) => s.status_delta === 'stale'), [services]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeServices.filter((s) => {
      if (filter === 'web' && !s.url) return false;
      if (filter === 'new' && s.status_delta !== 'new') return false;
      if (filter === 'changed' && s.status_delta !== 'changed' && s.status_delta !== 'new') return false;
      return matchesSearch(s, q);
    });
  }, [activeServices, search, filter]);

  const filteredArchive = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archivedServices.filter((s) => matchesSearch(s, q));
  }, [archivedServices, search]);

  const groupedByHost = useMemo(() => {
    const map = new Map<
      string,
      { ip: string; name: string; tags: string; notes: string; services: ServiceRow[] }
    >();
    for (const row of filteredServices) {
      if (!map.has(row.ip)) {
        map.set(row.ip, {
          ip: row.ip,
          name: row.host_name,
          tags: row.host_tags,
          notes: row.host_notes,
          services: [],
        });
      }
      map.get(row.ip)!.services.push(row);
    }
    return Array.from(map.values());
  }, [filteredServices]);

  async function handleRunScan(e: React.FormEvent) {
    e.preventDefault();
    setScanError('');
    try {
      await onStartScan(targets, ports);
    } catch (err) {
      setScanError((err as Error).message);
    }
  }

  const progressPct =
    scanStatus.total > 0 ? Math.min(100, Math.round((scanStatus.done / scanStatus.total) * 100)) : 0;

  function metaLine(svc: ServiceRow): string {
    return [
      svc.service,
      svc.http_status ? `HTTP ${svc.http_status}` : '',
      svc.server,
      `gesehen ${formatRelativeDe(svc.last_seen)}`,
      deltaLabel(svc.status_delta),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function renderPromote(svc: ServiceRow) {
    const key = `${svc.ip}:${svc.port}`;
    if (svc.portal_card_id) {
      return (
        <span className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-[var(--status-ok)]">
          <Check className="h-3.5 w-3.5" />
          Im Portal
        </span>
      );
    }
    return (
      <button
        type="button"
        disabled={promotingKey === key}
        onClick={async () => {
          setPromotingKey(key);
          try {
            await onPromoteService(svc.ip, svc.port);
          } finally {
            setPromotingKey(null);
          }
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-50 whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        Ins Portal
      </button>
    );
  }

  function renderLink(svc: ServiceRow) {
    if (!svc.url) return null;
    return (
      <a
        href={safeHref(svc.url)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${svc.url} öffnen`}
        className="text-[var(--accent)] hover:opacity-80"
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    );
  }

  function renderHostCard(host: (typeof groupedByHost)[number]) {
    return (
      <article key={host.ip} className="surface-card rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display truncate text-base font-semibold tracking-tight text-[var(--text)]">
              {host.name || host.ip}
            </h3>
            <p className="font-mono-tabular mt-0.5 text-xs text-[var(--text-muted)]">
              {host.ip}
              {host.tags ? ` · ${host.tags}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setEditingHost({ ip: host.ip, name: host.name, tags: host.tags, notes: host.notes })
            }
            aria-label={`Host ${host.ip} bearbeiten`}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5" />
            Host
          </button>
        </div>

        {host.notes && <p className="mt-2 text-xs text-[var(--text-muted)]">{host.notes}</p>}

        <div className="mt-3 divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {host.services.map((svc) => (
            <div
              key={`${svc.ip}:${svc.port}`}
              className="flex flex-col justify-between gap-2.5 py-3 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular text-sm font-semibold text-[var(--text)]">:{svc.port}</span>
                  <span className="truncate text-sm text-[var(--text)]">
                    {svc.title || svc.service.toUpperCase()}
                  </span>
                  {renderLink(svc)}
                </div>
                <p className="font-mono-tabular mt-0.5 text-xs text-[var(--text-muted)]">{metaLine(svc)}</p>
              </div>
              <div className="shrink-0">{renderPromote(svc)}</div>
            </div>
          ))}
        </div>
      </article>
    );
  }

  function renderIndex() {
    if (groupedByHost.length === 0) {
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text)]">Keine passenden Scan-Funde</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Filter anpassen oder einen neuen Portscan starten.
          </p>
        </div>
      );
    }

    if (viewMode === 'cards') {
      return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{groupedByHost.map(renderHostCard)}</div>;
    }
    if (viewMode === 'grid') {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {groupedByHost.map(renderHostCard)}
        </div>
      );
    }

    if (viewMode === 'list') {
      return (
        <section className="surface-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                  <th className="px-4 py-3 font-medium">Host</th>
                  <th className="px-4 py-3 font-medium">Port</th>
                  <th className="px-4 py-3 font-medium">Dienst</th>
                  <th className="px-4 py-3 font-medium">Details</th>
                  <th className="px-4 py-3 text-right font-medium">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredServices.map((svc) => (
                  <tr key={`${svc.ip}:${svc.port}`} className="hover:bg-[var(--surface-hover)]">
                    <td className="px-4 py-2.5">
                      <div className="text-sm text-[var(--text)]">{svc.host_name || svc.ip}</div>
                      <div className="font-mono-tabular text-xs text-[var(--text-muted)]">{svc.ip}</div>
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5 text-sm font-semibold text-[var(--text)]">
                      {svc.port}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 text-sm text-[var(--text)]">
                        {svc.title || svc.service.toUpperCase()}
                        {renderLink(svc)}
                      </span>
                    </td>
                    <td className="font-mono-tabular px-4 py-2.5 text-xs text-[var(--text-muted)]">
                      {metaLine(svc)}
                    </td>
                    <td className="px-4 py-2.5 text-right">{renderPromote(svc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      );
    }

    if (viewMode === 'compact') {
      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {filteredServices.map((svc) => (
            <div
              key={`${svc.ip}:${svc.port}`}
              className="surface-card flex items-center justify-between gap-2 rounded-xl px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-[var(--text)]">
                  <span className="font-mono-tabular font-semibold">{svc.ip}:{svc.port}</span>
                  <span className="text-[var(--text-muted)]">
                    {' · '}
                    {svc.title || svc.host_name || svc.service}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {renderLink(svc)}
                {renderPromote(svc)}
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {filteredServices.map((svc) => (
          <article
            key={`${svc.ip}:${svc.port}`}
            className="surface-card flex items-start justify-between gap-3 rounded-2xl p-4"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                <span className="font-mono-tabular">:{svc.port}</span>
                <span className="truncate">{svc.title || svc.service.toUpperCase()}</span>
                {renderLink(svc)}
              </p>
              <p className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">
                {svc.ip}
                {svc.host_name ? ` · ${svc.host_name}` : ''}
                {svc.host_tags ? ` · ${svc.host_tags}` : ''}
              </p>
              <p className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">{metaLine(svc)}</p>
            </div>
            <div className="shrink-0">{renderPromote(svc)}</div>
          </article>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="surface-card inline-flex flex-wrap rounded-2xl p-1" role="tablist">
          {(
            [
              { id: 'index', label: `Port-Index (${activeServices.length})` },
              { id: 'archive', label: `Archiv (${archivedServices.length})` },
              { id: 'scan', label: scanStatus.running ? 'Scan läuft…' : 'Scan starten' },
              { id: 'history', label: `Verlauf (${scans.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={subView === t.id}
              onClick={() => setSubView(t.id)}
              className={`h-9 rounded-xl px-4 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                subView === t.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          className="surface-card inline-flex h-10 items-center gap-2 rounded-2xl px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
          Index als CSV
        </button>
      </div>

      {scanStatus.running && (
        <div className="rounded-2xl border border-[var(--accent)]/50 bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[var(--text)]">
                LANSCAN aktiv · Ziel {scanStatus.targets}
              </p>
              <p className="font-mono-tabular mt-0.5 text-xs text-[var(--text-muted)]">
                Fortschritt: {scanStatus.done} / {scanStatus.total} ({progressPct} %) · {scanStatus.found} offene Ports erkannt
              </p>
            </div>
            <button
              type="button"
              onClick={onStopScan}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--status-err)]/50 px-3.5 text-xs font-semibold text-[var(--status-err)] hover:bg-[var(--status-err)]/10"
            >
              <Square className="h-3.5 w-3.5" />
              Scan stoppen
            </button>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {subView === 'index' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_240px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="IP, Gerätename, Tag, Port oder Seitentitel suchen…"
                aria-label="Port-Index durchsuchen"
                className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <select
              aria-label="Index-Filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="all">Alle Funde ({activeServices.length})</option>
              <option value="web">Weboberflächen</option>
              <option value="new">Neue Funde</option>
              <option value="changed">Geänderte Ports</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              {groupedByHost.length} Hosts · {filteredServices.length} erreichbare Dienste. Nicht mehr erreichbare Funde liegen im Archiv.
            </p>
            <div className="surface-card inline-flex flex-wrap rounded-2xl p-1" role="group" aria-label="Ansicht wählen">
              {VIEW_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  title={o.hint}
                  aria-pressed={viewMode === o.id}
                  onClick={() => changeViewMode(o.id)}
                  className={`h-8 rounded-xl px-3 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                    viewMode === o.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {renderIndex()}
        </div>
      )}

      {subView === 'archive' && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Archiv durchsuchen…"
              aria-label="Archiv durchsuchen"
              className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Funde, die beim letzten vollständigen Scan ihres Bereichs nicht mehr erreichbar waren. Wird ein Dienst erneut gefunden, kehrt er automatisch in den Port-Index zurück.
          </p>
          {filteredArchive.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <p className="text-sm font-semibold text-[var(--text)]">Archiv ist leer</p>
            </div>
          ) : (
            <section className="surface-card overflow-hidden rounded-2xl">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                      <th className="px-4 py-3 font-medium">Host</th>
                      <th className="px-4 py-3 font-medium">Port</th>
                      <th className="px-4 py-3 font-medium">Dienst</th>
                      <th className="px-4 py-3 font-medium">Zuletzt gesehen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredArchive.map((svc) => (
                      <tr key={`${svc.ip}:${svc.port}`} className="opacity-80 hover:bg-[var(--surface-hover)]">
                        <td className="px-4 py-2.5">
                          <div className="text-sm text-[var(--text)]">{svc.host_name || svc.ip}</div>
                          <div className="font-mono-tabular text-xs text-[var(--text-muted)]">{svc.ip}</div>
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-sm font-semibold text-[var(--text)]">
                          {svc.port}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-[var(--text)]">
                          {svc.title || svc.service.toUpperCase()}
                        </td>
                        <td className="font-mono-tabular px-4 py-2.5 text-xs text-[var(--text-muted)]">
                          {formatTimestampDe(svc.last_seen)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {subView === 'scan' && (
        <section className="surface-card max-w-2xl rounded-2xl p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-[var(--text)]">
            TCP- &amp; HTTP(S)-Portscan starten
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Portbereiche werden vollständig gescannt, ohne Kürzung. Neue erkannte Webdienste erscheinen automatisch als Vorschlag im Portal.
          </p>

          {scanError && (
            <p role="alert" className="mt-3 rounded-xl border border-[var(--status-err)]/40 bg-[var(--status-err)]/10 px-3.5 py-2.5 text-sm text-[var(--status-err)]">
              {scanError}
            </p>
          )}

          <form onSubmit={handleRunScan} className="mt-4 space-y-4">
            <div>
              <label htmlFor="scan-targets" className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                Host oder CIDR-Netz (innerhalb ALLOWED_NETWORKS)
              </label>
              <input
                id="scan-targets"
                value={targets}
                onChange={(e) => setTargets(e.target.value)}
                required
                placeholder="192.168.178.0/24 oder 192.168.178.10"
                className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label htmlFor="scan-profile" className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                Portprofil
              </label>
              <select
                id="scan-profile"
                value={profile}
                onChange={(e) => {
                  const val = e.target.value;
                  setProfile(val);
                  if (val) setPorts(val);
                }}
                className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">Eigene Auswahl</option>
                <option value="22,80,443,3000,4455,5001,5055,8006,8080,8082,8083,8096,8123,8443,9443">
                  Homelab-Dienste (Standard)
                </option>
                <option value="22,80,443,8080,8443">Web &amp; SSH</option>
                <option value="1-1024">Well-Known Ports (1–1024)</option>
                <option value="1-65535">Alle TCP-Ports (1–65535, dauert länger)</option>
              </select>
            </div>

            <div>
              <label htmlFor="scan-ports" className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                TCP-Ports
              </label>
              <input
                id="scan-ports"
                value={ports}
                onChange={(e) => {
                  setPorts(e.target.value);
                  setProfile('');
                }}
                required
                className="font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={scanStatus.running}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                {scanStatus.running ? 'Scan läuft…' : 'Scan starten'}
              </button>

              {scanStatus.running && (
                <button
                  type="button"
                  onClick={onStopScan}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--status-err)]/50 px-4 text-sm font-medium text-[var(--status-err)] hover:bg-[var(--status-err)]/10"
                >
                  <Square className="h-4 w-4" />
                  Stoppen
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {subView === 'history' && (
        <section className="surface-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Start</th>
                  <th className="px-4 py-3 font-medium">Ziel</th>
                  <th className="px-4 py-3 font-medium">Ports</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Funde</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {scans.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--surface-hover)]">
                    <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--text-muted)]">#{row.id}</td>
                    <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--text)]">
                      {formatTimestampDe(row.started)}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-xs text-[var(--text)]">{row.targets}</td>
                    <td className="font-mono-tabular max-w-[200px] truncate px-4 py-3 text-xs text-[var(--text-muted)]">
                      {row.ports}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          row.state === 'done'
                            ? 'text-[var(--status-ok)]'
                            : row.state === 'running'
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--status-warn)]'
                        }
                      >
                        {row.state === 'done'
                          ? 'Abgeschlossen'
                          : row.state === 'running'
                            ? 'Läuft'
                            : row.state === 'aborted'
                              ? 'Abgebrochen'
                              : row.state}
                      </span>
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right text-xs font-semibold text-[var(--text)]">
                      {row.found}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editingHost && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingHost(null);
          }}
        >
          <div className="w-full rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] sm:max-w-md sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <h2 className="font-mono-tabular text-base font-semibold text-[var(--text)]">
                Host {editingHost.ip}
              </h2>
              <button
                type="button"
                onClick={() => setEditingHost(null)}
                aria-label="Schließen"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onSaveHostMeta(editingHost.ip, editingHost.name, editingHost.tags, editingHost.notes);
                setEditingHost(null);
              }}
              className="space-y-4 p-5"
            >
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Gerätename</label>
                <input
                  value={editingHost.name}
                  onChange={(e) => setEditingHost({ ...editingHost, name: e.target.value })}
                  maxLength={120}
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                  Tags (kommagetrennt)
                </label>
                <input
                  value={editingHost.tags}
                  onChange={(e) => setEditingHost({ ...editingHost, tags: e.target.value })}
                  maxLength={500}
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Notizen</label>
                <textarea
                  rows={3}
                  value={editingHost.notes}
                  onChange={(e) => setEditingHost({ ...editingHost, notes: e.target.value })}
                  maxLength={4000}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingHost(null)}
                  className="h-11 rounded-xl border border-[var(--border)] px-4 text-sm text-[var(--text)] hover:bg-[var(--surface-hover)]"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  Speichern
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
