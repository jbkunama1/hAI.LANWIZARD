import { useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';

interface Out {
  data?: unknown;
  error?: string;
}

interface TraceHop {
  hop: number;
  address: string;
  ms: number | null;
}

const field =
  'h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]';
const btn =
  'h-10 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50';

async function download(route: string, filename: string): Promise<string> {
  try {
    const headers = new Headers();
    const token = getAuthToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(route, { headers });
    if (!res.ok) throw new Error('Export fehlgeschlagen.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return `${filename} heruntergeladen.`;
  } catch (err) {
    return (err as Error).message;
  }
}

export function ToolsView() {
  const [out, setOut] = useState<Record<string, Out>>({});
  const [busy, setBusy] = useState('');
  const [exportMsg, setExportMsg] = useState('');
  const [dnsName, setDnsName] = useState('');
  const [cidr, setCidr] = useState('192.168.178.0/24');
  const [tcpHost, setTcpHost] = useState('');
  const [tcpPort, setTcpPort] = useState('443');
  const [icmpHost, setIcmpHost] = useState('');
  const [traceHost, setTraceHost] = useState('');

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      const data = await fn();
      setOut((o) => ({ ...o, [key]: { data } }));
    } catch (err) {
      setOut((o) => ({ ...o, [key]: { error: (err as Error).message } }));
    } finally {
      setBusy('');
    }
  }

  const result = (key: string) => {
    const o = out[key];
    if (!o) return null;
    if (o.error) {
      return (
        <p role="alert" className="mt-3 text-xs text-[var(--status-err)]">
          {o.error}
        </p>
      );
    }
    return (
      <pre className="font-mono-tabular mt-3 max-h-64 overflow-auto rounded-xl bg-[var(--bg)] p-3 text-xs text-[var(--text-muted)]">
        {JSON.stringify(o.data, null, 2)}
      </pre>
    );
  };

  const traceResult = () => {
    const o = out.trace;
    if (!o) return null;
    if (o.error) {
      return (
        <p role="alert" className="mt-3 text-xs text-[var(--status-err)]">
          {o.error}
        </p>
      );
    }
    const d = o.data as { ip: string; reached: boolean; hops: TraceHop[] };
    return (
      <div className="mt-3">
        <p className="text-xs text-[var(--text-muted)]">
          Ziel {d.ip}: {d.reached ? 'erreicht' : 'nicht erreicht'}
        </p>
        <ol className="font-mono-tabular mt-2 max-h-64 space-y-1 overflow-auto rounded-xl bg-[var(--bg)] p-3 text-xs text-[var(--text-muted)]">
          {d.hops.map((h) => (
            <li key={h.hop}>
              {String(h.hop).padStart(2, ' ')} {h.address || '*'} {h.ms !== null ? `${h.ms} ms` : ''}
            </li>
          ))}
        </ol>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="surface-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[var(--text)]">DNS-Lookup</h2>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('dns', () => apiRequest(`/api/tools/dns?name=${encodeURIComponent(dnsName)}`));
          }}
        >
          <input className={field} value={dnsName} onChange={(e) => setDnsName(e.target.value)} placeholder="Hostname oder IP" required />
          <button className={btn} disabled={busy === 'dns'}>Abfragen</button>
        </form>
        {result('dns')}
      </section>

      <section className="surface-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[var(--text)]">Subnetz-Rechner</h2>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('subnet', () => apiRequest(`/api/tools/subnet?cidr=${encodeURIComponent(cidr)}`));
          }}
        >
          <input className={field} value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="192.168.178.0/24" required />
          <button className={btn} disabled={busy === 'subnet'}>Berechnen</button>
        </form>
        {result('subnet')}
      </section>

      <section className="surface-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[var(--text)]">TCP-Ping</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">Misst die Verbindungszeit zu einem Port, nur innerhalb ALLOWED_NETWORKS.</p>
        <form
          className="mt-3 grid grid-cols-[1fr_90px_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('tcp', () =>
              apiRequest('/api/tools/tcpping', { method: 'POST', body: JSON.stringify({ host: tcpHost, port: Number(tcpPort), count: 4 }) })
            );
          }}
        >
          <input className={field} value={tcpHost} onChange={(e) => setTcpHost(e.target.value)} placeholder="IP oder Hostname" required />
          <input className={field} value={tcpPort} onChange={(e) => setTcpPort(e.target.value)} placeholder="Port" required />
          <button className={btn} disabled={busy === 'tcp'}>Messen</button>
        </form>
        {result('tcp')}
      </section>

      <section className="surface-card rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-[var(--text)]">ICMP-Ping</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">Benötigt das Programm ping im Container.</p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('icmp', () => apiRequest('/api/tools/ping', { method: 'POST', body: JSON.stringify({ host: icmpHost, count: 4 }) }));
          }}
        >
          <input className={field} value={icmpHost} onChange={(e) => setIcmpHost(e.target.value)} placeholder="IP oder Hostname" required />
          <button className={btn} disabled={busy === 'icmp'}>Ping</button>
        </form>
        {result('icmp')}
      </section>

      <section className="surface-card rounded-2xl p-5 lg:col-span-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">Traceroute</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Zeigt den Weg zu einem Ziel in ALLOWED_NETWORKS (bis 15 Hops, kann bis zu einer Minute dauern). Benötigt das Programm traceroute im Container.
        </p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('trace', () => apiRequest('/api/tools/traceroute', { method: 'POST', body: JSON.stringify({ host: traceHost, max_hops: 15 }) }));
          }}
        >
          <input className={field} value={traceHost} onChange={(e) => setTraceHost(e.target.value)} placeholder="IP oder Hostname" required />
          <button className={btn} disabled={busy === 'trace'}>{busy === 'trace' ? 'Läuft…' : 'Verfolgen'}</button>
        </form>
        {traceResult()}
      </section>

      <section className="surface-card rounded-2xl p-5 lg:col-span-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">Export und Metriken</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => setExportMsg(await download('/api/export.csv', 'lan-index.csv'))}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
            Index als CSV
          </button>
          <button
            type="button"
            onClick={async () => setExportMsg(await download('/api/export.json', 'lan-export.json'))}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
            Geräte und Index als JSON
          </button>
        </div>
        {exportMsg && <p role="status" className="mt-2 text-xs text-[var(--text-muted)]">{exportMsg}</p>}
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Prometheus liest <span className="font-mono-tabular">/metrics</span> mit dem Header Authorization: Bearer MCP_TOKEN.
        </p>
      </section>
    </div>
  );
}
