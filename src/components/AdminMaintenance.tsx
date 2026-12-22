import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AdminInfo, LanSettings } from '../types';

const DEFAULT_DISCOVERY_PORTS = '22,53,80,139,443,445,1883,3000,5000,8006,8080,8123,8443,62078,7547';

const INPUT_CLASS =
  'font-mono-tabular h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]';
const ROW_CLASS =
  'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2';

interface AdminMaintenanceProps {
  settings: LanSettings;
  onSaveSettings: (next: LanSettings) => Promise<void>;
  onReload: () => Promise<unknown>;
  onNotify: (msg: string) => void;
}

export function AdminMaintenance({ settings, onSaveSettings, onReload, onNotify }: AdminMaintenanceProps) {
  const [arp, setArp] = useState(settings.arp ?? true);
  const [reverseDns, setReverseDns] = useState(settings.reverse_dns ?? true);
  const [discoveryPorts, setDiscoveryPorts] = useState(settings.discovery_ports ?? DEFAULT_DISCOVERY_PORTS);
  const [saving, setSaving] = useState(false);

  const [info, setInfo] = useState<AdminInfo | null>(null);
  const [scopes, setScopes] = useState<Record<string, boolean>>({ demo: true });
  const [confirmed, setConfirmed] = useState(false);
  const [purging, setPurging] = useState(false);

  useEffect(() => {
    setArp(settings.arp ?? true);
    setReverseDns(settings.reverse_dns ?? true);
    setDiscoveryPorts(settings.discovery_ports ?? DEFAULT_DISCOVERY_PORTS);
  }, [settings]);

  const loadInfo = useCallback(async () => {
    try {
      setInfo(await apiRequest<AdminInfo>('/api/admin/info'));
    } catch (err) {
      onNotify((err as Error).message);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const subnet = (settings.targets.match(/(\d+\.\d+\.\d+)\./) || [])[1] || '';
  const lanDirect = Boolean(info && subnet && info.interfaces.some((i) => i.address.startsWith(`${subnet}.`)));

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        ...settings,
        arp,
        reverse_dns: reverseDns,
        discovery_ports: discoveryPorts.trim(),
      });
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const scopeDefs = info
    ? [
        {
          key: 'demo',
          label: 'Demo-Einträge',
          hint: 'Seed-Hosts, -Karten und -Dienste mit exakt den Demo-Werten. Eigene Einträge bleiben erhalten.',
          count: info.demo.hosts + info.demo.cards + info.demo.services,
        },
        {
          key: 'services',
          label: 'Alle Scan-Funde und Scan-Verlauf',
          hint: 'Dienste, Beobachtungen und Läufe.',
          count: info.counts.services + info.counts.scans,
        },
        {
          key: 'discovery',
          label: 'Alle Discovery-Daten',
          hint: 'Gefundene Hosts und Prüfverlauf.',
          count: info.counts.discovery_hosts,
        },
        {
          key: 'hosts',
          label: 'Host-Namen und Notizen',
          hint: 'Auch selbst vergebene Namen.',
          count: info.counts.hosts,
        },
        {
          key: 'cards',
          label: 'Alle Portal-Karten',
          hint: 'Auch selbst angelegte Karten und ignorierte Vorschläge.',
          count: info.counts.cards,
        },
      ]
    : [];

  const selected = Object.keys(scopes).filter((k) => scopes[k]);

  async function handlePurge() {
    if (selected.length === 0 || !confirmed) return;
    setPurging(true);
    try {
      const res = await apiRequest<{ ok: boolean; deleted: Record<string, number> }>('/api/admin/purge', {
        method: 'POST',
        body: JSON.stringify({ scopes: selected, confirm: true }),
      });
      const total = Object.values(res.deleted).reduce((a, b) => a + b, 0);
      onNotify(`${total} Einträge gelöscht.`);
      setConfirmed(false);
      setScopes({});
      await onReload();
      await loadInfo();
    } catch (err) {
      onNotify((err as Error).message);
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className='grid grid-cols-1 gap-6 lg:grid-cols-2'>
      <section className='surface-card rounded-2xl p-5 sm:p-6'>
        <h2 className='font-display text-lg font-semibold tracking-tight text-[var(--text)]'>
          Netzwerk-Erkennung
        </h2>
        <p className='mt-1 text-xs text-[var(--text-muted)]'>
          Gilt für Scan und Host-Discovery. Änderungen greifen beim nächsten Lauf.
        </p>

        <form onSubmit={handleSave} className='mt-4 space-y-3.5'>
          <label className={ROW_CLASS}>
            <input
              type='checkbox'
              checked={arp}
              onChange={(e) => setArp(e.target.checked)}
              className='h-4 w-4 accent-[var(--accent)]'
            />
            <span className='text-sm text-[var(--text)]'>
              ARP-Tabelle zur Discovery nutzen (findet Hosts ohne offene Ports)
            </span>
          </label>

          <label className={ROW_CLASS}>
            <input
              type='checkbox'
              checked={reverseDns}
              onChange={(e) => setReverseDns(e.target.checked)}
              className='h-4 w-4 accent-[var(--accent)]'
            />
            <span className='text-sm text-[var(--text)]'>Hostnamen per Reverse-DNS auflösen</span>
          </label>

          <div>
            <label className='mb-1 block text-xs font-medium text-[var(--text-muted)]'>
              Discovery-Ports (Host gilt als aktiv, wenn einer antwortet oder die Verbindung abweist)
            </label>
            <input
              value={discoveryPorts}
              onChange={(e) => setDiscoveryPorts(e.target.value)}
              required
              className={INPUT_CLASS}
            />
            <button
              type='button'
              onClick={() => setDiscoveryPorts(DEFAULT_DISCOVERY_PORTS)}
              className='mt-1.5 text-xs text-[var(--accent)] hover:underline'
            >
              Standardwerte einsetzen
            </button>
          </div>

          <button
            type='submit'
            disabled={saving}
            className='inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50'
          >
            <Save className='h-4 w-4' />
            {saving ? 'Speichere…' : 'Speichern'}
          </button>
        </form>

        <div className='mt-5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5'>
          <div className='flex items-center justify-between gap-2'>
            <h3 className='text-sm font-semibold text-[var(--text)]'>Diagnose</h3>
            <button
              type='button'
              onClick={() => void loadInfo()}
              className='inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface)]'
            >
              <RefreshCw className='h-3.5 w-3.5' />
              Aktualisieren
            </button>
          </div>
          {info ? (
            <ul className='font-mono-tabular mt-2 space-y-1 text-xs text-[var(--text-muted)]'>
              <li>
                Container-Adressen:{' '}
                {info.interfaces.length > 0
                  ? info.interfaces.map((i) => `${i.name} ${i.address}`).join(', ')
                  : 'keine'}
              </li>
              <li>
                ARP-Tabelle: {info.arp.readable ? `${info.arp.entries} Einträge` : 'nicht lesbar'}
              </li>
              <li>
                {lanDirect
                  ? 'Der Container hängt direkt im LAN. ARP-Erkennung funktioniert.'
                  : 'Der Container sitzt hinter einem Docker-Netz (Bridge). ARP sieht dort nur das Gateway. Für volle Sichtbarkeit network_mode: host oder macvlan nutzen.'}
              </li>
            </ul>
          ) : (
            <p className='mt-2 text-xs text-[var(--text-muted)]'>Lade…</p>
          )}
        </div>
      </section>

      <section className='surface-card rounded-2xl p-5 sm:p-6'>
        <h2 className='font-display text-lg font-semibold tracking-tight text-[var(--text)]'>
          Daten bereinigen
        </h2>
        <p className='mt-1 text-xs text-[var(--text-muted)]'>
          Löscht Einträge dauerhaft. Sichere Karten vorher über das Portal-Backup.
        </p>

        <div className='mt-4 space-y-2.5'>
          {scopeDefs.map((s) => (
            <label key={s.key} className={ROW_CLASS}>
              <input
                type='checkbox'
                checked={Boolean(scopes[s.key])}
                onChange={(e) => setScopes({ ...scopes, [s.key]: e.target.checked })}
                className='h-4 w-4 accent-[var(--accent)]'
              />
              <span className='min-w-0 flex-1'>
                <span className='block text-sm text-[var(--text)]'>{s.label}</span>
                <span className='block text-xs text-[var(--text-muted)]'>{s.hint}</span>
              </span>
              <span className='font-mono-tabular text-xs text-[var(--text-muted)]'>{s.count}</span>
            </label>
          ))}
        </div>

        <label className='mt-4 flex cursor-pointer items-center gap-3 text-xs text-[var(--text-muted)]'>
          <input
            type='checkbox'
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className='h-4 w-4 accent-[var(--accent)]'
          />
          Ich weiß, dass sich das nicht rückgängig machen lässt.
        </label>

        <button
          type='button'
          onClick={() => void handlePurge()}
          disabled={purging || !confirmed || selected.length === 0 || Boolean(info?.busy)}
          className='mt-3 inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--status-err)] px-5 text-sm font-semibold text-[var(--status-err)] hover:bg-[var(--status-err)] hover:text-[var(--accent-fg)] disabled:opacity-40'
        >
          <Trash2 className='h-4 w-4' />
          {purging ? 'Lösche…' : 'Ausgewählte löschen'}
        </button>
        {info?.busy && (
          <p className='mt-2 text-xs text-[var(--text-muted)]'>Während eines laufenden Scans nicht möglich.</p>
        )}
      </section>
    </div>
  );
}
