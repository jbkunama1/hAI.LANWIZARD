import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Play,
  Search,
  Square,
} from 'lucide-react';
import { formatRelativeDe } from '../lib/api';
import type { DiscoveryHost, DiscoveryStatus } from '../types';

interface DiscoveryViewProps {
  hosts: DiscoveryHost[];
  status: DiscoveryStatus;
  onStartDiscovery: (rangeText: string) => Promise<void>;
  onStopDiscovery: () => Promise<void>;
  onJumpToPortscan: (ip: string) => void;
}

export function DiscoveryView({
  hosts,
  status,
  onStartDiscovery,
  onStopDiscovery,
  onJumpToPortscan,
}: DiscoveryViewProps) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'responded' | 'silent'>('all');
  const [selectedOctet, setSelectedOctet] = useState<number | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const [rangeText, setRangeText] = useState(status.range_text || '192.168.178.0-255');
  const [error, setError] = useState('');

  const octetMap = useMemo(() => {
    const m = new Map<number, DiscoveryHost>();
    for (const h of hosts) {
      const last = Number(h.ip.split('.').pop());
      if (Number.isInteger(last)) m.set(last, h);
    }
    return m;
  }, [hosts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hosts.filter((h) => {
      if (selectedOctet !== null && Number(h.ip.split('.').pop()) !== selectedOctet) return false;
      if (stateFilter === 'responded' && !h.responded) return false;
      if (stateFilter === 'silent' && h.responded) return false;
      if (!q) return true;
      return `${h.ip} ${h.host_name} ${h.evidence}`.toLowerCase().includes(q);
    });
  }, [hosts, search, stateFilter, selectedOctet]);

  const respondedCount = hosts.filter((h) => h.responded).length;
  const pct = status.total > 0 ? Math.min(100, Math.round((status.done / status.total) * 100)) : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await onStartDiscovery(rangeText);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      {/* Aktiver Discovery-Fortschritt */}
      {status.running && (
        <div className="rounded-2xl border border-[var(--accent)]/50 bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[var(--text)]">
                Host-Discovery aktiv · {status.range_text}
              </p>
              <p className="font-mono-tabular mt-0.5 text-xs text-[var(--text-muted)]">
                {status.done} / {status.total} Hosts geprüft ({pct} %) · {status.responded} mit TCP-Antwort
              </p>
            </div>
            <button
              type="button"
              onClick={onStopDiscovery}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--status-err)]/50 px-3.5 text-xs font-semibold text-[var(--status-err)] hover:bg-[var(--status-err)]/10"
            >
              <Square className="h-3.5 w-3.5" />
              Stoppen
            </button>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg)]">
            <div className="h-full rounded-full bg-[var(--accent)] transition-all duration-150" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {/* Einklappbare Scan-Optionen (wie in hAI.LANSCAN THEMES.md) */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <button
          type="button"
          onClick={() => setOptionsOpen((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
        >
          <div className="flex items-center gap-2">
            {optionsOpen ? <ChevronDown className="h-4 w-4 text-[var(--accent)]" /> : <ChevronRight className="h-4 w-4 text-[var(--accent)]" />}
            <span className="font-display text-sm font-semibold text-[var(--text)]">Discovery-Scanoptionen</span>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">{rangeText}</span>
        </button>

        {optionsOpen && (
          <form onSubmit={handleSubmit} className="space-y-3 border-t border-[var(--border)] p-4">
            {error && (
              <p role="alert" className="rounded-xl border border-[var(--status-err)]/40 bg-[var(--status-err)]/10 px-3 py-2 text-xs text-[var(--status-err)]">
                {error}
              </p>
            )}
            <p className="text-xs text-[var(--text-muted)]">
              Prüft ohne Root-Rechte per TCP-Verbindung auf Ports 80, 443, 22, 445, 8080, 3389. Offener Port oder ECONNREFUSED gilt als Antwortbeleg.
            </p>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
                required
                aria-label="Netzwerkbereich"
                className="font-mono-tabular h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={status.running}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4 w-4" />
                Discovery starten
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Suche & Filter */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Host-IP, Name oder Beleg filtern…"
            aria-label="Hosts durchsuchen"
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
          {(
            [
              { id: 'all', label: `Alle (${hosts.length})` },
              { id: 'responded', label: `Antwort (${respondedCount})` },
              { id: 'silent', label: `Keine Antwort (${hosts.length - respondedCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStateFilter(f.id)}
              className={`h-9 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                stateFilter === f.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {selectedOctet !== null && (
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs">
          <span className="font-mono-tabular text-[var(--text)]">
            Raster-Filter aktiv: 192.168.178.{selectedOctet}
          </span>
          <button
            type="button"
            onClick={() => setSelectedOctet(null)}
            className="font-semibold text-[var(--accent)] hover:underline"
          >
            Filter aufheben
          </button>
        </div>
      )}

      {/* Host-Kartenliste */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((h) => (
          <article
            key={h.ip}
            className="surface-card surface-card-interactive flex flex-col justify-between rounded-2xl p-5"
          >
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-display truncate text-base font-semibold tracking-tight text-[var(--text)]">
                  {h.host_name || h.ip}
                </h3>
                <span
                  className={`shrink-0 text-xs font-medium ${
                    h.responded ? 'text-[var(--status-ok)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {h.responded ? 'Antwort' : 'Keine Antwort'}
                </span>
              </div>
              <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
                {h.ip} · {h.evidence}
                {h.probe_port ? ` (:${h.probe_port})` : ''}
              </p>
              <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
                Zuletzt gesehen {formatRelativeDe(h.last_seen)} · {h.open_ports} bekannte Ports
              </p>
            </div>

            <div className="mt-3.5 border-t border-[var(--border)] pt-3">
              <button
                type="button"
                onClick={() => onJumpToPortscan(h.ip)}
                className="inline-flex h-9 items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Portscan übernehmen
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Einklappbares /24 IP-Raster unterhalb der Liste (wie in DISCOVERY.md) */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <button
          type="button"
          onClick={() => setGridOpen((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
        >
          <div className="flex items-center gap-2">
            {gridOpen ? <ChevronDown className="h-4 w-4 text-[var(--accent)]" /> : <ChevronRight className="h-4 w-4 text-[var(--accent)]" />}
            <span className="font-display text-sm font-semibold text-[var(--text)]">/24 Netz-Raster (192.168.178.1 – .254)</span>
          </div>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            Klick filtert Hostliste
          </span>
        </button>

        {gridOpen && (
          <div className="border-t border-[var(--border)] p-4">
            <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-16">
              {Array.from({ length: 254 }, (_, i) => i + 1).map((oct) => {
                const entry = octetMap.get(oct);
                const isSelected = selectedOctet === oct;
                const active = Boolean(entry?.responded);
                const knownSilent = Boolean(entry && !entry.responded);
                return (
                  <button
                    key={oct}
                    type="button"
                    onClick={() => setSelectedOctet(isSelected ? null : oct)}
                    title={
                      entry
                        ? `192.168.178.${oct} · ${entry.host_name || entry.evidence}`
                        : `192.168.178.${oct} · kein Fund`
                    }
                    className={`font-mono-tabular flex h-8 items-center justify-center rounded-md border text-[11px] transition-colors ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] font-bold text-[var(--accent-fg)]'
                        : active
                          ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : knownSilent
                            ? 'border-[var(--status-warn)]/40 bg-[var(--bg)] text-[var(--status-warn)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]/60 hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {oct}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
