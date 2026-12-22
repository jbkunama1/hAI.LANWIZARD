import crypto from 'crypto';
import Database from 'better-sqlite3';
import dns from 'dns';
import dotenv from 'dotenv';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = path.resolve(__dirname, process.env.LANPORTAL_DB || './data/lanportal.db');
const DOCKER_BUNDLE_DIR = path.resolve(__dirname, 'docker-integration');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ============================================================================
// SQLite Schema – exakt kompatibel zu hAI.LANSCAN + portal.py
// ============================================================================
db.exec(`
  CREATE TABLE IF NOT EXISTS settings(
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS scans(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started TEXT NOT NULL,
    finished TEXT,
    targets TEXT NOT NULL,
    ports TEXT NOT NULL,
    state TEXT NOT NULL,
    error TEXT DEFAULT '',
    found INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS services(
    ip TEXT NOT NULL,
    port INTEGER NOT NULL,
    service TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    http_status INTEGER,
    server TEXT NOT NULL DEFAULT '',
    html TEXT NOT NULL DEFAULT '',
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    scan_id INTEGER,
    status_delta TEXT NOT NULL DEFAULT 'stable',
    PRIMARY KEY(ip, port)
  );
  CREATE TABLE IF NOT EXISTS observations(
    scan_id INTEGER NOT NULL,
    ip TEXT NOT NULL,
    port INTEGER NOT NULL,
    seen TEXT NOT NULL,
    PRIMARY KEY(scan_id, ip, port)
  );
  CREATE TABLE IF NOT EXISTS hosts(
    ip TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS discovery_runs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started TEXT NOT NULL,
    finished TEXT,
    range_text TEXT NOT NULL,
    targets TEXT NOT NULL,
    state TEXT NOT NULL,
    error TEXT DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS discovery_hosts(
    ip TEXT PRIMARY KEY,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    last_checked TEXT NOT NULL,
    last_run INTEGER,
    evidence TEXT NOT NULL,
    probe_port INTEGER,
    responded INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS discovery_checks(
    run_id INTEGER NOT NULL,
    ip TEXT NOT NULL,
    responded INTEGER NOT NULL,
    checked TEXT NOT NULL,
    evidence TEXT NOT NULL,
    probe_port INTEGER,
    PRIMARY KEY(run_id, ip)
  );
  CREATE TABLE IF NOT EXISTS credentials(
    id INTEGER PRIMARY KEY,
    hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS portal_groups(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    icon TEXT NOT NULL DEFAULT 'layers',
    sort_order INTEGER NOT NULL DEFAULT 100,
    collapsed INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS portal_cards(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    group_id INTEGER REFERENCES portal_groups(id) ON DELETE SET NULL,
    icon TEXT NOT NULL DEFAULT 'globe',
    source_ip TEXT NOT NULL DEFAULT '',
    source_port INTEGER,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 100,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS portal_dismissed(
    ip TEXT NOT NULL,
    port INTEGER NOT NULL,
    dismissed_at TEXT NOT NULL,
    PRIMARY KEY(ip, port)
  );
`);

function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const ALLOWED_ICONS = new Set([
  'globe', 'server', 'router', 'home', 'shield', 'hard-drive',
  'cpu', 'tv', 'database', 'terminal', 'radio', 'wrench',
  'folder', 'lock', 'activity', 'layers',
]);

function safeHttpUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('URL ist erforderlich (max. 2048 Zeichen).');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Ungültige URL. Bitte mit http:// oder https:// beginnen.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Nur http:// und https:// URLs sind erlaubt.');
  }
  return trimmed;
}

function guessGroupName(title: string, service: string, port: number): string {
  const hay = `${title} ${service}`.toLowerCase();
  if (/fritz|router|pihole|pi-hole|adguard|opnsense|unifi|dhcp|chrony/.test(hay)) return 'Netzwerk & Core';
  if (/home assistant|fhem|zigbee|mqtt|tasmota|shelly|esphome/.test(hay) || port === 8123 || port === 8083) return 'Smart Home';
  if (/plex|jellyfin|nas|synology|nextcloud|filebrowser|immich|mp3/.test(hay)) return 'Medien & Speicher';
  if (/ollama|open webui|llama|llm|mcp|vault|chat|ai/.test(hay)) return 'KI & Tools';
  return 'Server & Container';
}

function guessIcon(title: string, service: string, port: number): string {
  const hay = `${title} ${service}`.toLowerCase();
  if (/fritz|router|unifi|opnsense/.test(hay)) return 'router';
  if (/pihole|pi-hole|adguard|vault|auth/.test(hay)) return 'shield';
  if (/home|fhem|shelly|zigbee/.test(hay) || port === 8123 || port === 8083) return 'home';
  if (/nas|synology|file|nextcloud|drive/.test(hay)) return 'hard-drive';
  if (/plex|jellyfin|tv|media|mp3/.test(hay)) return 'tv';
  if (/ollama|llama|llm|ai|mcp/.test(hay)) return 'cpu';
  if (port === 22 || /ssh/.test(hay)) return 'terminal';
  return 'server';
}

// ============================================================================
// Initiale Einstellungen und Gruppen (nur bei leerer DB, keine Demo-Daten)
// ============================================================================
function seedIfEmpty(): void {
  const settingsRow = db.prepare('SELECT id FROM settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare('INSERT INTO settings(id, data) VALUES(1, ?)').run(
      JSON.stringify({
        targets: '192.168.178.0/24',
        ports: '22,53,80,139,443,445,1883,3000,5000,5001,5055,8000,8006,8080,8081,8082,8083,8096,8123,8443,8888,9443',
        timeout: 1.0,
        workers: 64,
        http: true,
        theme: 'ocean',
      })
    );
  }

  const groupCount = (db.prepare('SELECT COUNT(*) AS cnt FROM portal_groups').get() as { cnt: number }).cnt;
  if (groupCount === 0) {
    const insGroup = db.prepare('INSERT INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)');
    insGroup.run('Netzwerk & Core', 'router', 10);
    insGroup.run('Server & Container', 'server', 20);
    insGroup.run('Smart Home', 'home', 30);
    insGroup.run('Medien & Speicher', 'hard-drive', 40);
    insGroup.run('KI & Tools', 'cpu', 50);
  }
}

seedIfEmpty();

// Nach Neustart hängengebliebene Läufe abschließen
db.prepare("UPDATE scans SET state = 'aborted', finished = ? WHERE state = 'running'").run(utcNow());
db.prepare("UPDATE discovery_runs SET state = 'aborted', finished = ? WHERE state = 'running'").run(utcNow());

const DEFAULT_DISCOVERY_PORTS = '22,53,80,139,443,445,1883,3000,5000,8006,8080,8123,8443,62078,7547';

interface ScanCfg {
  targets: string;
  ports: string;
  timeout: number;
  workers: number;
  http: boolean;
  theme: string;
  arp: boolean;
  reverse_dns: boolean;
  discovery_ports: string;
}

function loadSettings(): ScanCfg {
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get() as { data: string } | undefined;
  const d = row ? JSON.parse(row.data) : {};
  return {
    targets: d.targets || '192.168.178.0/24',
    ports: d.ports || '22,80,443',
    timeout: Number(d.timeout) || 1,
    workers: Number(d.workers) || 64,
    http: d.http !== false,
    theme: d.theme || 'ocean',
    arp: d.arp !== false,
    reverse_dns: d.reverse_dns !== false,
    discovery_ports: d.discovery_ports || DEFAULT_DISCOVERY_PORTS,
  };
}

// ============================================================================
// Demo-Daten (alte Seeds und Simulation) – gezielt per Admin-Menü löschbar
// ============================================================================
type Row = Array<string | number>;

const DEMO_HOSTS: Row[] = [
  ['192.168.178.1', 'FRITZ!Box 7590 AX'],
  ['192.168.178.2', 'Pi-hole DNS'],
  ['192.168.178.10', 'Proxmox Hauptserver'],
  ['192.168.178.20', 'Synology DS920+'],
  ['192.168.178.30', 'Home Assistant'],
  ['192.168.178.31', 'FHEM Zentrale'],
  ['192.168.178.40', 'Vaultwarden & Auth'],
  ['192.168.178.50', 'Lokaler KI-Node'],
  ['192.168.178.60', 'Energie-Monitor'],
  ['192.168.178.62', 'Shelly Pro 3EM'],
  ['192.168.178.75', 'Drucker Arbeitszimmer'],
];

const DEMO_CARDS: Row[] = [
  ['FRITZ!Box 7590 AX', 'https://192.168.178.1/'],
  ['Pi-hole DNS', 'http://192.168.178.2/admin'],
  ['Proxmox VE', 'https://192.168.178.10:8006/'],
  ['Portainer', 'https://192.168.178.10:9443/'],
  ['Home Assistant', 'http://192.168.178.30:8123/'],
  ['Synology DSM', 'https://192.168.178.20:5001/'],
  ['Vaultwarden', 'https://192.168.178.40:8443/'],
];

const DEMO_SERVICES: Row[] = [
  ['192.168.178.1', 443, 'FRITZ!Box 7590 AX', 'AVM-HTTP'],
  ['192.168.178.2', 80, 'Pi-hole Admin Console', 'lighttpd'],
  ['192.168.178.10', 8006, 'Proxmox Virtual Environment', 'pve-api-daemon'],
  ['192.168.178.10', 9443, 'Portainer Business / CE', 'Portainer'],
  ['192.168.178.10', 5055, 'hAI.Chrony Status Dashboard', 'gunicorn'],
  ['192.168.178.10', 4455, 'hAI.CalBoard Wandkalender', 'nginx'],
  ['192.168.178.10', 22, '', 'OpenSSH 9.6'],
  ['192.168.178.20', 5001, 'Synology DSM 7.2', 'nginx'],
  ['192.168.178.20', 8096, 'Jellyfin Media Server', 'Kestrel'],
  ['192.168.178.20', 8082, 'hAI.FileBrowser', 'Caddy'],
  ['192.168.178.30', 8123, 'Home Assistant', 'aiohttp'],
  ['192.168.178.31', 8083, 'FHEM ControlDesk', 'FHEMWEB'],
  ['192.168.178.40', 8443, 'Vaultwarden Tresor', 'Rocket'],
  ['192.168.178.50', 3000, 'hAI.MyLLMChat · Ollama WebUI', 'uvicorn'],
  ['192.168.178.60', 8080, 'hAI.FlexPowerInfo Stromtarif', 'gunicorn'],
  ['192.168.178.62', 80, 'Shelly Pro 3EM Zählerschrank', 'Mongoose'],
  ['192.168.178.75', 80, 'Brother MFC-L2750DW', 'debut/1.20'],
];

const SQL_HOST = 'FROM hosts WHERE ip = ? AND name = ?';
const SQL_CARD = 'FROM portal_cards WHERE title = ? AND url = ?';
const SQL_SVC = 'FROM services WHERE ip = ? AND port = ? AND title = ? AND server = ?';

function countRows(sql: string, rows: Row[]): number {
  const st = db.prepare(sql);
  return rows.reduce((a, r) => a + (st.get(...r) as { c: number }).c, 0);
}

function runRows(sql: string, rows: Row[]): number {
  const st = db.prepare(sql);
  return rows.reduce((a, r) => a + st.run(...r).changes, 0);
}

function countDemo(): { hosts: number; cards: number; services: number } {
  return {
    hosts: countRows(`SELECT COUNT(*) AS c ${SQL_HOST}`, DEMO_HOSTS),
    cards: countRows(`SELECT COUNT(*) AS c ${SQL_CARD}`, DEMO_CARDS),
    services: countRows(`SELECT COUNT(*) AS c ${SQL_SVC}`, DEMO_SERVICES),
  };
}

function purgeDemo(): number {
  let n = runRows(`DELETE ${SQL_HOST}`, DEMO_HOSTS);
  n += runRows(`DELETE ${SQL_CARD}`, DEMO_CARDS);
  n += runRows(`DELETE ${SQL_SVC}`, DEMO_SERVICES);
  db.prepare(
    'DELETE FROM observations WHERE NOT EXISTS (SELECT 1 FROM services s WHERE s.ip = observations.ip AND s.port = observations.port)'
  ).run();
  return n;
}

// ============================================================================
// Authentication (scrypt + timingSafeEqual + in-memory Bearer tokens)
// ============================================================================
const activeTokens = new Map<string, number>(); // token -> expiresAt ms
const SESSION_TTL_MS = 8 * 3600 * 1000;

function hashPassword(plain: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, s, 64).toString('hex');
  return { hash: derived, salt: s };
}

function verifySecret(plain: string, expected: string): boolean {
  const a = Buffer.from(plain, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthRequired(): { required: boolean; source: 'env' | 'db' | 'none' } {
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPw.length > 0) return { required: true, source: 'env' };
  const row = db.prepare('SELECT id FROM credentials WHERE id = 1').get();
  if (row) return { required: true, source: 'db' };
  return { required: false, source: 'none' };
}

function checkPassword(plain: string): boolean {
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPw.length > 0) {
    return verifySecret(plain, envPw);
  }
  const row = db.prepare('SELECT hash, salt FROM credentials WHERE id = 1').get() as { hash: string; salt: string } | undefined;
  if (!row) return false;
  const computed = hashPassword(plain, row.salt).hash;
  return verifySecret(computed, row.hash);
}

function issueToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeTokens.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function hasValidToken(req: Request): boolean {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  const exp = activeTokens.get(token);
  if (!exp) return false;
  if (Date.now() > exp) {
    activeTokens.delete(token);
    return false;
  }
  return true;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const state = isAuthRequired();
  if (!state.required) {
    next();
    return;
  }
  if (hasValidToken(req)) {
    next();
    return;
  }
  res.status(401).json({ error: 'Anmeldung erforderlich' });
}

// ============================================================================
// Scan & Discovery (echte TCP-Probes)
// ============================================================================
interface ScanJobState {
  running: boolean;
  scan_id: number | null;
  done: number;
  total: number;
  found: number;
  error: string;
  targets: string;
  ports: string;
  cancelRequested: boolean;
}

const scanState: ScanJobState = {
  running: false,
  scan_id: null,
  done: 0,
  total: 0,
  found: 0,
  error: '',
  targets: '',
  ports: '',
  cancelRequested: false,
};

interface DiscoveryJobState {
  running: boolean;
  run_id: number | null;
  done: number;
  total: number;
  responded: number;
  range_text: string;
  cancelRequested: boolean;
}

const discoveryState: DiscoveryJobState = {
  running: false,
  run_id: null,
  done: 0,
  total: 0,
  responded: 0,
  range_text: '192.168.178.0-255',
  cancelRequested: false,
};

function parsePorts(input: string): number[] {
  const ports = new Set<number>();
  const parts = String(input || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error('Bitte mindestens einen TCP-Port angeben.');
  for (const part of parts) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-');
      const a = Number(aStr);
      const b = Number(bStr);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 65535 || a > b) {
        throw new Error(`Ungültiger Portbereich: ${part}`);
      }
      const limit = Math.min(b, a + 1024);
      for (let p = a; p <= limit; p++) ports.add(p);
    } else {
      const p = Number(part);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        throw new Error(`Ungültiger Port: ${part}`);
      }
      ports.add(p);
    }
  }
  return Array.from(ports).sort((a, b) => a - b);
}

function validatePrivateTarget(raw: string): string {
  const t = String(raw || '').trim();
  if (!t || t.length > 256) throw new Error('Ungültiges Zielnetz oder IP.');
  if (!/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)[0-9.,/\-\s]+$/.test(t)) {
    throw new Error('Ziel liegt außerhalb der erlaubten privaten Netzwerke (ALLOWED_NETWORKS).');
  }
  return t;
}

function ipToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}

function intToIp(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

function validIp(ip: string): boolean {
  const p = ip.split('.');
  return p.length === 4 && p.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255);
}

function isPrivateIp(ip: string): boolean {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

const MAX_HOSTS = 4096;

function expandTargets(spec: string): string[] {
  const out = new Set<string>();
  for (const tok of spec.split(/[,\s]+/).filter(Boolean)) {
    let m: RegExpMatchArray | null;
    if ((m = tok.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/))) {
      const bits = Number(m[2]);
      if (!validIp(m[1]) || bits < 20 || bits > 32) throw new Error(`Ungültiges CIDR (erlaubt /20 bis /32): ${tok}`);
      const mask = (0xffffffff << (32 - bits)) >>> 0;
      const base = (ipToInt(m[1]) & mask) >>> 0;
      const size = 2 ** (32 - bits);
      for (let i = 0; i < size; i++) {
        if (bits < 31 && (i === 0 || i === size - 1)) continue;
        out.add(intToIp(base + i));
      }
    } else if ((m = tok.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/))) {
      const a = Math.max(1, Number(m[2]));
      const b = Math.min(254, Number(m[3]));
      if (!validIp(`${m[1]}.1`) || a > b) throw new Error(`Ungültiger Bereich: ${tok}`);
      for (let i = a; i <= b; i++) out.add(`${m[1]}.${i}`);
    } else if ((m = tok.match(/^(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)$/))) {
      if (!validIp(m[1]) || !validIp(m[2])) throw new Error(`Ungültiger Bereich: ${tok}`);
      const a = ipToInt(m[1]);
      const b = ipToInt(m[2]);
      if (a > b || b - a >= MAX_HOSTS) throw new Error(`Bereich zu groß (max. ${MAX_HOSTS}): ${tok}`);
      for (let n = a; n <= b; n++) out.add(intToIp(n));
    } else if (validIp(tok)) {
      out.add(tok);
    } else {
      throw new Error(`Ziel nicht erkannt: ${tok}`);
    }
    if (out.size > MAX_HOSTS) throw new Error(`Zu viele Ziele (max. ${MAX_HOSTS}).`);
  }
  const list = [...out];
  if (list.length === 0) throw new Error('Keine Ziel-IPs.');
  if (!list.every(isPrivateIp)) throw new Error('Ziel liegt außerhalb privater Netze.');
  return list;
}

type ProbeResult = 'open' | 'refused' | 'timeout' | 'unreach';

function probePort(ip: string, port: number, timeoutMs: number): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const s = new net.Socket();
    let done = false;
    const fin = (r: ProbeResult) => {
      if (done) return;
      done = true;
      s.destroy();
      resolve(r);
    };
    s.setTimeout(timeoutMs);
    s.once('connect', () => fin('open'));
    s.once('timeout', () => fin('timeout'));
    s.once('error', (e: NodeJS.ErrnoException) =>
      fin(
        e.code === 'ECONNREFUSED'
          ? 'refused'
          : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH'
            ? 'unreach'
            : 'timeout'
      )
    );
    s.connect(port, ip);
  });
}

async function runPool<T>(items: T[], workers: number, fn: (x: T) => Promise<void>, stop: () => boolean): Promise<void> {
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(workers, items.length)) }, async () => {
      while (!stop()) {
        const i = idx++;
        if (i >= items.length) break;
        try {
          await fn(items[i]);
        } catch {
          /* einzelner Fehler stoppt den Lauf nicht */
        }
      }
    })
  );
}

const TLS_PORTS = new Set([443, 5001, 8006, 8443, 9443, 7443]);
const PORT_NAMES: Record<number, string> = {
  22: 'ssh', 53: 'dns', 139: 'netbios', 445: 'smb', 1883: 'mqtt', 3306: 'mysql', 5432: 'postgres', 6379: 'redis',
};

interface HttpInfo {
  status: number | null;
  title: string;
  server: string;
}

function httpProbe(ip: string, port: number, tls: boolean, timeoutMs: number): Promise<HttpInfo | null> {
  return new Promise((resolve) => {
    let done = false;
    const lib: typeof http = (tls ? https : http) as unknown as typeof http;
    const opts: any = {
      host: ip,
      port,
      path: '/',
      method: 'GET',
      timeout: timeoutMs,
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'hAI.LANWIZARD', Accept: 'text/html,*/*' },
    };
    const req = lib.request(opts, (res) => {
      let body = '';
      res.setEncoding('utf8');
      const finish = () => {
        if (done) return;
        done = true;
        const t = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        resolve({
          status: res.statusCode ?? null,
          title: t ? t[1].replace(/\s+/g, ' ').trim().slice(0, 200) : '',
          server: String(res.headers['server'] || '').slice(0, 120),
        });
      };
      res.on('data', (c) => {
        body += c;
        if (body.length > 65536) {
          finish();
          req.destroy();
        }
      });
      res.on('end', finish);
      res.on('close', finish);
    });
    req.on('timeout', () => {
      if (!done) {
        done = true;
        resolve(null);
      }
      req.destroy();
    });
    req.on('error', () => {
      if (!done) {
        done = true;
        resolve(null);
      }
    });
    req.end();
  });
}

async function identifyService(ip: string, port: number, useHttp: boolean, timeoutMs: number) {
  const base = { service: PORT_NAMES[port] || 'tcp', url: '', title: '', http_status: null as number | null, server: '' };
  if (!useHttp || PORT_NAMES[port]) return base;
  const order = TLS_PORTS.has(port) ? [true, false] : [false, true];
  for (const tls of order) {
    const info = await httpProbe(ip, port, tls, Math.max(timeoutMs, 2000));
    if (info) {
      const scheme = tls ? 'https' : 'http';
      return {
        service: scheme,
        url: `${scheme}://${ip}${port === (tls ? 443 : 80) ? '' : ':' + port}/`,
        title: info.title,
        http_status: info.status,
        server: info.server,
      };
    }
  }
  return base;
}

function reverseName(ip: string): Promise<string> {
  return Promise.race([
    dns.promises.reverse(ip).then((n) => n[0] || '').catch(() => ''),
    new Promise<string>((r) => setTimeout(() => r(''), 1500)),
  ]);
}

function readArp(): Map<string, string> {
  const m = new Map<string, string>();
  try {
    const lines = fs.readFileSync('/proc/net/arp', 'utf8').split('\n').slice(1);
    for (const l of lines) {
      const c = l.trim().split(/\s+/);
      if (c.length >= 4 && c[2] === '0x2' && c[3] !== '00:00:00:00:00:00') m.set(c[0], c[3]);
    }
  } catch {
    /* nicht Linux oder kein Zugriff */
  }
  return m;
}

async function runScan(scanId: number, hosts: string[], ports: number[], cfg: ScanCfg): Promise<void> {
  const timeoutMs = Math.round(cfg.timeout * 1000);
  const jobs = hosts.flatMap((ip) => ports.map((port) => ({ ip, port })));
  const hostSet = new Set(hosts);
  const portSet = new Set(ports);

  const existing = new Map<string, string>(
    (db.prepare('SELECT ip, port, title FROM services').all() as Array<{ ip: string; port: number; title: string }>)
      .map((r) => [`${r.ip}:${r.port}`, r.title] as [string, string])
  );
  const seen = new Set<string>();
  const insHost = db.prepare('INSERT OR IGNORE INTO hosts(ip, name, tags, notes) VALUES(?,?,?,?)');
  const upsert = db.prepare(`
    INSERT INTO services(ip, port, service, url, title, http_status, server, html, first_seen, last_seen, scan_id, status_delta)
    VALUES(?,?,?,?,?,?,?,'',?,?,?,?)
    ON CONFLICT(ip, port) DO UPDATE SET
      service = excluded.service, url = excluded.url, title = excluded.title,
      http_status = excluded.http_status, server = excluded.server,
      last_seen = excluded.last_seen, scan_id = excluded.scan_id, status_delta = excluded.status_delta
  `);
  const insObs = db.prepare('INSERT OR REPLACE INTO observations(scan_id, ip, port, seen) VALUES(?,?,?,?)');
  const named = new Set<string>();

  try {
    await runPool(
      jobs,
      cfg.workers,
      async ({ ip, port }) => {
        const r = await probePort(ip, port, timeoutMs);
        scanState.done += 1;
        if (r !== 'open') return;
        const info = await identifyService(ip, port, cfg.http, timeoutMs);
        const key = `${ip}:${port}`;
        const now = utcNow();
        const prevTitle = existing.get(key);
        const delta = prevTitle === undefined ? 'new' : prevTitle !== info.title ? 'changed' : 'stable';
        insHost.run(ip, '', 'gescannt', '');
        upsert.run(ip, port, info.service, info.url, info.title, info.http_status, info.server, now, now, scanId, delta);
        insObs.run(scanId, ip, port, now);
        seen.add(key);
        scanState.found += 1;
        if (cfg.reverse_dns && !named.has(ip)) {
          named.add(ip);
          const n = await reverseName(ip);
          if (n) db.prepare("UPDATE hosts SET name = ? WHERE ip = ? AND name = ''").run(n, ip);
        }
      },
      () => scanState.cancelRequested
    );

    if (!scanState.cancelRequested) {
      const stale = db.prepare("UPDATE services SET status_delta = 'stale' WHERE ip = ? AND port = ?");
      for (const key of existing.keys()) {
        const [ip, p] = key.split(':');
        if (hostSet.has(ip) && portSet.has(Number(p)) && !seen.has(key)) stale.run(ip, Number(p));
      }
    }
    db.prepare('UPDATE scans SET finished = ?, state = ?, found = ? WHERE id = ?').run(
      utcNow(),
      scanState.cancelRequested ? 'aborted' : 'done',
      scanState.found,
      scanId
    );
  } catch (err) {
    scanState.error = (err as Error).message;
    db.prepare('UPDATE scans SET finished = ?, state = ?, error = ?, found = ? WHERE id = ?').run(
      utcNow(),
      'error',
      scanState.error,
      scanState.found,
      scanId
    );
  } finally {
    scanState.running = false;
  }
}

async function runDiscovery(runId: number, hosts: string[], cfg: ScanCfg): Promise<void> {
  const timeoutMs = Math.round(cfg.timeout * 1000);
  let probePorts: number[];
  try {
    probePorts = parsePorts(cfg.discovery_ports);
  } catch {
    probePorts = parsePorts(DEFAULT_DISCOVERY_PORTS);
  }
  const results = new Map<string, { responded: boolean; evidence: string; port: number | null }>();
  try {
    await runPool(
      hosts,
      Math.min(cfg.workers, 32),
      async (ip) => {
        const probes = await Promise.all(
          probePorts.map(async (p) => ({ p, r: await probePort(ip, p, timeoutMs) }))
        );
        const open = probes.find((x) => x.r === 'open');
        const refused = probes.find((x) => x.r === 'refused');
        if (open) results.set(ip, { responded: true, evidence: 'TCP offen', port: open.p });
        else if (refused) results.set(ip, { responded: true, evidence: 'ECONNREFUSED (Host aktiv)', port: refused.p });
        else results.set(ip, { responded: false, evidence: 'Keine Antwort', port: null });
        discoveryState.done += 1;
      },
      () => discoveryState.cancelRequested
    );

    // ARP-Nachprüfung: nur aussagekräftig, wenn der Container im selben L2-Netz hängt (network_mode: host/macvlan)
    const arp = cfg.arp ? readArp() : new Map<string, string>();
    const now = utcNow();
    const upsert = db.prepare(`
      INSERT INTO discovery_hosts(ip, first_seen, last_seen, last_checked, last_run, evidence, probe_port, responded)
      VALUES(?,?,?,?,?,?,?,1)
      ON CONFLICT(ip) DO UPDATE SET last_seen = excluded.last_seen, last_checked = excluded.last_checked,
        last_run = excluded.last_run, evidence = excluded.evidence, probe_port = excluded.probe_port, responded = 1
    `);
    const markDown = db.prepare(
      'UPDATE discovery_hosts SET responded = 0, last_checked = ?, last_run = ?, evidence = ? WHERE ip = ?'
    );
    const insCheck = db.prepare(
      'INSERT OR REPLACE INTO discovery_checks(run_id, ip, responded, checked, evidence, probe_port) VALUES(?,?,?,?,?,?)'
    );
    for (const [ip, r] of results) {
      if (!r.responded && arp.has(ip)) {
        r.responded = true;
        r.evidence = `ARP (${arp.get(ip)})`;
      }
      if (r.responded) {
        upsert.run(ip, now, now, now, runId, r.evidence, r.port);
        discoveryState.responded += 1;
      } else {
        markDown.run(now, runId, r.evidence, ip);
      }
      insCheck.run(runId, ip, r.responded ? 1 : 0, now, r.evidence, r.port);
    }
    db.prepare('UPDATE discovery_runs SET finished = ?, state = ? WHERE id = ?').run(
      utcNow(),
      discoveryState.cancelRequested ? 'aborted' : 'done',
      runId
    );
  } catch (err) {
    db.prepare('UPDATE discovery_runs SET finished = ?, state = ?, error = ? WHERE id = ?').run(
      utcNow(),
      'error',
      (err as Error).message,
      runId
    );
  } finally {
    discoveryState.running = false;
  }
}

// ============================================================================
// Express App Setup
// ============================================================================
const app = express();
app.use(express.json({ limit: '512kb' }));

app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, service: 'hAI.LANPortal' });
});

// ---- Auth endpoints ----
app.get('/api/auth/state', (req, res) => {
  const state = isAuthRequired();
  res.json({
    required: state.required,
    source: state.source,
    authenticated: !state.required || hasValidToken(req),
  });
});

app.post('/api/auth/login', (req, res) => {
  const password = String(req.body?.password || '');
  if (!checkPassword(password)) {
    res.status(401).json({ error: 'Passwort falsch.' });
    return;
  }
  res.json({ ok: true, token: issueToken() });
});

app.post('/api/auth/claim', (req, res) => {
  const state = isAuthRequired();
  if (state.required) {
    res.status(409).json({ error: 'Passwortschutz ist bereits aktiv.' });
    return;
  }
  const password = String(req.body?.password || '');
  if (password.length < 4 || password.length > 256) {
    res.status(400).json({ error: 'Passwort muss zwischen 4 und 256 Zeichen lang sein.' });
    return;
  }
  const { hash, salt } = hashPassword(password);
  db.prepare('INSERT OR REPLACE INTO credentials(id, hash, salt, revision) VALUES(1, ?, ?, 1)').run(hash, salt);
  res.json({ ok: true, token: issueToken() });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const current = String(req.body?.current || '');
  const nextPw = String(req.body?.next || '');
  const state = isAuthRequired();
  if (state.source === 'env') {
    res.status(400).json({ error: 'Passwort wird über ADMIN_PASSWORD (Umgebungsvariable) gesteuert.' });
    return;
  }
  if (state.required && !checkPassword(current)) {
    res.status(401).json({ error: 'Bisheriges Passwort stimmt nicht.' });
    return;
  }
  if (nextPw.length < 4 || nextPw.length > 256) {
    res.status(400).json({ error: 'Neues Passwort muss mindestens 4 Zeichen haben.' });
    return;
  }
  const { hash, salt } = hashPassword(nextPw);
  db.prepare('INSERT OR REPLACE INTO credentials(id, hash, salt, revision) VALUES(1, ?, ?, COALESCE((SELECT revision + 1 FROM credentials WHERE id = 1), 1))').run(hash, salt);
  activeTokens.clear();
  res.json({ ok: true, token: issueToken() });
});

app.post('/api/auth/logout', (req, res) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    activeTokens.delete(header.slice(7).trim());
  }
  res.json({ ok: true });
});

// ---- Portal API ----
app.get('/api/portal/state', requireAuth, (_req, res) => {
  const groups = db.prepare('SELECT id, name, icon, sort_order, collapsed FROM portal_groups ORDER BY sort_order ASC, id ASC').all();
  const cards = db.prepare(`
    SELECT
      pc.id, pc.title, pc.url, pc.subtitle, pc.group_id, pc.icon,
      pc.source_ip, pc.source_port, pc.is_pinned, pc.sort_order,
      pc.notes, pc.created_at, pc.updated_at,
      s.http_status AS live_http_status,
      s.last_seen AS live_last_seen,
      s.title AS live_title,
      s.service AS live_service,
      s.status_delta AS live_delta,
      h.name AS host_name
    FROM portal_cards pc
    LEFT JOIN services s
      ON pc.source_ip != '' AND pc.source_ip = s.ip AND pc.source_port = s.port
    LEFT JOIN hosts h
      ON pc.source_ip != '' AND pc.source_ip = h.ip
    ORDER BY pc.is_pinned DESC, pc.sort_order ASC, pc.id ASC
  `).all() as Array<Record<string, unknown>>;

  const linked = new Set(
    cards
      .filter((c) => c.source_ip && c.source_port !== null)
      .map((c) => `${c.source_ip}:${c.source_port}`)
  );
  const dismissedRows = db.prepare('SELECT ip, port FROM portal_dismissed').all() as Array<{ ip: string; port: number }>;
  const dismissed = new Set(dismissedRows.map((d) => `${d.ip}:${d.port}`));

  const rawServices = db.prepare(`
    SELECT s.ip, s.port, s.service, s.url, s.title, s.http_status, s.server,
           s.first_seen, s.last_seen, s.status_delta, COALESCE(h.name, '') AS host_name
    FROM services s
    LEFT JOIN hosts h ON h.ip = s.ip
    ORDER BY CASE WHEN s.url != '' THEN 0 ELSE 1 END, s.last_seen DESC, s.ip ASC, s.port ASC
  `).all() as Array<Record<string, unknown>>;

  const suggestions = rawServices
    .filter((s) => !linked.has(`${s.ip}:${s.port}`) && !dismissed.has(`${s.ip}:${s.port}`))
    .map((s) => {
      const port = Number(s.port);
      const service = String(s.service || '');
      const title = String(s.title || '').trim();
      const hostName = String(s.host_name || '').trim();
      const displayTitle = title || hostName || `${service.toUpperCase()} (${s.ip})`;
      return {
        ...s,
        suggested_title: displayTitle.slice(0, 80),
        suggested_url:
          String(s.url || '') ||
          `${port === 443 || port === 8443 || port === 9443 ? 'https' : 'http'}://${s.ip}:${port}/`,
        suggested_group: guessGroupName(displayTitle, service, port),
        suggested_icon: guessIcon(displayTitle, service, port),
      };
    });

  res.json({
    groups,
    cards,
    suggestions,
    dismissed_count: dismissed.size,
  });
});

app.post('/api/portal/cards', requireAuth, (req, res) => {
  try {
    const d = req.body || {};
    const title = String(d.title || '').trim().slice(0, 120);
    if (!title) throw new Error('Titel ist erforderlich.');
    const url = safeHttpUrl(d.url);
    const subtitle = String(d.subtitle || '').trim().slice(0, 200);
    const notes = String(d.notes || '').trim().slice(0, 2000);
    const icon = ALLOWED_ICONS.has(String(d.icon || '')) ? String(d.icon) : 'globe';
    const groupId = d.group_id !== undefined && d.group_id !== null && d.group_id !== '' ? Number(d.group_id) : null;
    const isPinned = d.is_pinned ? 1 : 0;
    const sortOrder = Number.isFinite(Number(d.sort_order)) ? Number(d.sort_order) : 100;
    const sourceIp = String(d.source_ip || '').trim().slice(0, 64);
    const sourcePort = d.source_port !== undefined && d.source_port !== null && d.source_port !== '' ? Number(d.source_port) : null;
    const now = utcNow();

    const info = db.prepare(`
      INSERT INTO portal_cards(title, url, subtitle, group_id, icon, source_ip, source_port, is_pinned, sort_order, notes, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(title, url, subtitle, groupId, icon, sourceIp, sourcePort, isPinned, sortOrder, notes, now, now);

    if (sourceIp && sourcePort !== null) {
      db.prepare('DELETE FROM portal_dismissed WHERE ip = ? AND port = ?').run(sourceIp, sourcePort);
    }
    res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/api/portal/cards/:id', requireAuth, (req, res) => {
  try {
    const cardId = Number(req.params.id);
    if (!Number.isInteger(cardId)) throw new Error('Ungültige Karten-ID.');
    const d = req.body || {};
    const title = String(d.title || '').trim().slice(0, 120);
    if (!title) throw new Error('Titel ist erforderlich.');
    const url = safeHttpUrl(d.url);
    const subtitle = String(d.subtitle || '').trim().slice(0, 200);
    const notes = String(d.notes || '').trim().slice(0, 2000);
    const icon = ALLOWED_ICONS.has(String(d.icon || '')) ? String(d.icon) : 'globe';
    const groupId = d.group_id !== undefined && d.group_id !== null && d.group_id !== '' ? Number(d.group_id) : null;
    const isPinned = d.is_pinned ? 1 : 0;
    const sortOrder = Number.isFinite(Number(d.sort_order)) ? Number(d.sort_order) : 100;

    const info = db.prepare(`
      UPDATE portal_cards
      SET title = ?, url = ?, subtitle = ?, group_id = ?, icon = ?, is_pinned = ?, sort_order = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(title, url, subtitle, groupId, icon, isPinned, sortOrder, notes, utcNow(), cardId);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Karte nicht gefunden.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/portal/cards/:id', requireAuth, (req, res) => {
  const cardId = Number(req.params.id);
  const info = db.prepare('DELETE FROM portal_cards WHERE id = ?').run(cardId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Karte nicht gefunden.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/portal/promote', requireAuth, (req, res) => {
  try {
    const ip = String(req.body?.ip || '').trim();
    const port = Number(req.body?.port);
    if (!ip || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Ungültige IP oder Portnummer.');
    }

    const existing = db.prepare('SELECT id FROM portal_cards WHERE source_ip = ? AND source_port = ?').get(ip, port) as { id: number } | undefined;
    if (existing) {
      res.json({ ok: true, id: existing.id, already_exists: true });
      return;
    }

    const svc = db.prepare(`
      SELECT s.ip, s.port, s.service, s.url, s.title, s.server, COALESCE(h.name, '') AS host_name
      FROM services s
      LEFT JOIN hosts h ON h.ip = s.ip
      WHERE s.ip = ? AND s.port = ?
    `).get(ip, port) as {
      ip: string;
      port: number;
      service: string;
      url: string;
      title: string;
      server: string;
      host_name: string;
    } | undefined;

    if (!svc) {
      res.status(404).json({ error: 'Scan-Fund nicht gefunden.' });
      return;
    }

    const rawTitle = (
      String(req.body?.title || '').trim() ||
      svc.title.trim() ||
      svc.host_name.trim() ||
      `${svc.service.toUpperCase()} · ${ip}`
    ).slice(0, 120);

    const rawUrl =
      String(req.body?.url || '').trim() ||
      svc.url ||
      `${port === 443 || port === 8443 || port === 9443 ? 'https' : 'http'}://${ip}:${port}/`;
    const url = safeHttpUrl(rawUrl);

    const subtitle = (
      String(req.body?.subtitle || '').trim() ||
      svc.host_name.trim() ||
      svc.server.trim() ||
      `${svc.service} auf Port ${port}`
    ).slice(0, 200);

    const iconCandidate = String(req.body?.icon || '').trim() || guessIcon(rawTitle, svc.service, port);
    const icon = ALLOWED_ICONS.has(iconCandidate) ? iconCandidate : 'server';

    let groupId: number | null = null;
    if (req.body?.group_id !== undefined && req.body?.group_id !== null && req.body?.group_id !== '') {
      groupId = Number(req.body.group_id);
    } else {
      const gName = guessGroupName(rawTitle, svc.service, port);
      const grp = (db.prepare('SELECT id FROM portal_groups WHERE name = ?').get(gName) ||
        db.prepare('SELECT id FROM portal_groups ORDER BY sort_order ASC, id ASC LIMIT 1').get()) as { id: number } | undefined;
      groupId = grp ? grp.id : null;
    }

    const now = utcNow();
    const info = db.prepare(`
      INSERT INTO portal_cards(title, url, subtitle, group_id, icon, source_ip, source_port, is_pinned, sort_order, notes, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,0,100,'',?,?)
    `).run(rawTitle, url, subtitle, groupId, icon, ip, port, now, now);

    db.prepare('DELETE FROM portal_dismissed WHERE ip = ? AND port = ?').run(ip, port);
    res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/portal/dismiss', requireAuth, (req, res) => {
  const ip = String(req.body?.ip || '').trim();
  const port = Number(req.body?.port);
  if (!ip || !Number.isInteger(port) || port < 1 || port > 65535) {
    res.status(400).json({ error: 'Ungültige IP oder Portnummer.' });
    return;
  }
  db.prepare('INSERT OR REPLACE INTO portal_dismissed(ip, port, dismissed_at) VALUES(?,?,?)').run(ip, port, utcNow());
  res.json({ ok: true });
});

app.post('/api/portal/dismiss/reset', requireAuth, (_req, res) => {
  db.prepare('DELETE FROM portal_dismissed').run();
  res.json({ ok: true });
});

app.post('/api/portal/groups', requireAuth, (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) throw new Error('Gruppenname ist erforderlich.');
    const icon = ALLOWED_ICONS.has(String(req.body?.icon || '')) ? String(req.body.icon) : 'layers';
    const sortOrder = Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 100;
    const info = db.prepare('INSERT INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)').run(name, icon, sortOrder);
    res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.put('/api/portal/groups/:id', requireAuth, (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) throw new Error('Gruppenname ist erforderlich.');
    const icon = ALLOWED_ICONS.has(String(req.body?.icon || '')) ? String(req.body.icon) : 'layers';
    const sortOrder = Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 100;
    const info = db.prepare('UPDATE portal_groups SET name = ?, icon = ?, sort_order = ? WHERE id = ?').run(name, icon, sortOrder, id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Gruppe nicht gefunden.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.delete('/api/portal/groups/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE portal_cards SET group_id = NULL WHERE group_id = ?').run(id);
  const info = db.prepare('DELETE FROM portal_groups WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Gruppe nicht gefunden.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/portal/backup', requireAuth, (_req, res) => {
  const groups = db.prepare('SELECT name, icon, sort_order FROM portal_groups ORDER BY sort_order ASC, id ASC').all();
  const cards = db.prepare(`
    SELECT pc.title, pc.url, pc.subtitle, COALESCE(pg.name, '') AS group_name,
           pc.icon, pc.source_ip, pc.source_port, pc.is_pinned, pc.sort_order, pc.notes
    FROM portal_cards pc
    LEFT JOIN portal_groups pg ON pg.id = pc.group_id
    ORDER BY pc.sort_order ASC, pc.id ASC
  `).all();
  res.json({ version: 1, exported_at: utcNow(), groups, cards });
});

app.post('/api/portal/restore', requireAuth, (req, res) => {
  try {
    const groups = req.body?.groups;
    const cards = req.body?.cards;
    if (!Array.isArray(groups) || !Array.isArray(cards)) {
      throw new Error('Ungültiges Backup-JSON (groups und cards Arrays erwartet).');
    }
    const now = utcNow();
    const map = new Map<string, number>();
    for (const row of db.prepare('SELECT id, name FROM portal_groups').all() as Array<{ id: number; name: string }>) {
      map.set(row.name, row.id);
    }
    const insGroup = db.prepare('INSERT INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)');
    for (const g of groups) {
      const name = String(g?.name || '').trim().slice(0, 80);
      if (!name || map.has(name)) continue;
      const icon = ALLOWED_ICONS.has(String(g?.icon || '')) ? String(g.icon) : 'layers';
      const info = insGroup.run(name, icon, Number(g?.sort_order ?? 100));
      map.set(name, Number(info.lastInsertRowid));
    }

    const insCard = db.prepare(`
      INSERT INTO portal_cards(title, url, subtitle, group_id, icon, source_ip, source_port, is_pinned, sort_order, notes, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    let imported = 0;
    for (const item of cards) {
      const title = String(item?.title || '').trim().slice(0, 120);
      if (!title) continue;
      const url = safeHttpUrl(item?.url);
      const gid = map.get(String(item?.group_name || '').trim()) ?? null;
      const icon = ALLOWED_ICONS.has(String(item?.icon || '')) ? String(item.icon) : 'globe';
      insCard.run(
        title,
        url,
        String(item?.subtitle || '').trim().slice(0, 200),
        gid,
        icon,
        String(item?.source_ip || '').trim().slice(0, 64),
        item?.source_port !== undefined && item?.source_port !== null && item?.source_port !== '' ? Number(item.source_port) : null,
        item?.is_pinned ? 1 : 0,
        Number(item?.sort_order ?? 100),
        String(item?.notes || '').trim().slice(0, 2000),
        now,
        now
      );
      imported += 1;
    }
    res.json({ ok: true, imported });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ---- hAI.LANSCAN API (identische Endpunkte) ----
app.get('/api/status', requireAuth, (_req, res) => {
  res.json(scanState);
});

app.get('/api/services', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT s.ip, s.port, s.service, s.url, s.title, s.http_status, s.server,
           s.first_seen, s.last_seen, s.scan_id, s.status_delta,
           COALESCE(h.name, '') AS host_name,
           COALESCE(h.tags, '') AS host_tags,
           COALESCE(h.notes, '') AS host_notes,
           (SELECT id FROM portal_cards pc WHERE pc.source_ip = s.ip AND pc.source_port = s.port LIMIT 1) AS portal_card_id
    FROM services s
    LEFT JOIN hosts h ON h.ip = s.ip
    ORDER BY s.ip ASC, s.port ASC
  `).all();
  res.json(rows);
});

app.get('/api/scans', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM scans ORDER BY id DESC LIMIT 100').all();
  res.json(rows);
});

app.post('/api/scan', requireAuth, (req, res) => {
  if (scanState.running || discoveryState.running) {
    res.status(409).json({ error: 'Ein Scan oder Discovery-Lauf ist bereits aktiv.' });
    return;
  }
  try {
    const cfg = loadSettings();
    const targets = validatePrivateTarget(req.body?.targets || cfg.targets);
    const portsText = String(req.body?.ports || cfg.ports);
    const ports = parsePorts(portsText);
    const hosts = expandTargets(targets);
    const info = db.prepare('INSERT INTO scans(started, targets, ports, state, error, found) VALUES(?,?,?,?,?,0)')
      .run(utcNow(), targets, portsText, 'running', '');
    const scanId = Number(info.lastInsertRowid);
    Object.assign(scanState, {
      running: true,
      scan_id: scanId,
      done: 0,
      total: hosts.length * ports.length,
      found: 0,
      error: '',
      targets,
      ports: portsText,
      cancelRequested: false,
    });
    void runScan(scanId, hosts, ports, cfg);
    res.json({ ok: true, scan_id: scanId, hosts: hosts.length, ports: ports.length });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/stop', requireAuth, (_req, res) => {
  scanState.cancelRequested = true;
  res.json({ ok: true });
});

app.post('/api/host', requireAuth, (req, res) => {
  const ip = String(req.body?.ip || '').trim();
  if (!ip) {
    res.status(400).json({ error: 'IP ist erforderlich.' });
    return;
  }
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const tags = String(req.body?.tags || '').trim().slice(0, 500);
  const notes = String(req.body?.notes || '').trim().slice(0, 4000);
  db.prepare(`
    INSERT INTO hosts(ip, name, tags, notes) VALUES(?,?,?,?)
    ON CONFLICT(ip) DO UPDATE SET name = excluded.name, tags = excluded.tags, notes = excluded.notes
  `).run(ip, name, tags, notes);
  res.json({ ok: true });
});

app.get('/api/settings', requireAuth, (_req, res) => {
  res.json(loadSettings());
});

app.post('/api/settings', requireAuth, (req, res) => {
  try {
    const d = req.body || {};
    const prev = loadSettings();
    const targets = validatePrivateTarget(d.targets);
    parsePorts(d.ports);
    const timeout = Number(d.timeout);
    const workers = Number(d.workers);
    const theme = String(d.theme || 'ocean');
    if (!Number.isFinite(timeout) || timeout < 0.1 || timeout > 10) throw new Error('Timeout muss zwischen 0.1 und 10s liegen.');
    if (!Number.isInteger(workers) || workers < 1 || workers > 256) throw new Error('Parallelität muss zwischen 1 und 256 liegen.');
    if (!['ocean', 'dark', 'light'].includes(theme)) throw new Error('Ungültiges Standard-Theme.');

    const arp = d.arp === undefined ? prev.arp : Boolean(d.arp);
    const reverseDns = d.reverse_dns === undefined ? prev.reverse_dns : Boolean(d.reverse_dns);
    const discoveryPorts = String(d.discovery_ports === undefined ? prev.discovery_ports : d.discovery_ports).slice(0, 2048);
    parsePorts(discoveryPorts);

    const nextCfg = {
      targets,
      ports: String(d.ports).slice(0, 2048),
      timeout,
      workers,
      http: Boolean(d.http),
      theme,
      arp,
      reverse_dns: reverseDns,
      discovery_ports: discoveryPorts,
    };
    db.prepare('UPDATE settings SET data = ? WHERE id = 1').run(JSON.stringify(nextCfg));
    res.json({ ok: true, config: nextCfg });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.get('/api/export.csv', requireAuth, (_req, res) => {
  const rows = db.prepare(
    'SELECT ip, port, service, url, title, http_status, server, first_seen, last_seen FROM services ORDER BY ip, port'
  ).all() as Array<Record<string, unknown>>;
  const cols = ['ip', 'port', 'service', 'url', 'title', 'http_status', 'server', 'first_seen', 'last_seen'];
  const esc = (v: unknown): string => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="lan-index.csv"');
  res.send(csv);
});

// ---- Host-Discovery API ----
app.get('/api/discovery', requireAuth, (_req, res) => {
  res.json(discoveryState);
});

app.get('/api/discovery/hosts', requireAuth, (_req, res) => {
  const rows = db.prepare(`
    SELECT dh.ip, dh.first_seen, dh.last_seen, dh.last_checked, dh.last_run,
           dh.evidence, dh.probe_port, dh.responded, COALESCE(h.name, '') AS host_name,
           (SELECT COUNT(*) FROM services s WHERE s.ip = dh.ip) AS open_ports
    FROM discovery_hosts dh
    LEFT JOIN hosts h ON h.ip = dh.ip
  `).all() as Array<{ ip: string }>;
  rows.sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));
  res.json(rows);
});

app.post('/api/discovery', requireAuth, (req, res) => {
  if (scanState.running || discoveryState.running) {
    res.status(409).json({ error: 'Ein Scan oder Discovery-Lauf ist bereits aktiv.' });
    return;
  }
  try {
    const cfg = loadSettings();
    const rangeText = validatePrivateTarget(req.body?.range_text || cfg.targets);
    const hosts = expandTargets(rangeText);
    const info = db.prepare('INSERT INTO discovery_runs(started, range_text, targets, state, error) VALUES(?,?,?,?,?)')
      .run(utcNow(), rangeText, `${hosts.length} Hosts`, 'running', '');
    const runId = Number(info.lastInsertRowid);
    Object.assign(discoveryState, {
      running: true,
      run_id: runId,
      done: 0,
      total: hosts.length,
      responded: 0,
      range_text: rangeText,
      cancelRequested: false,
    });
    void runDiscovery(runId, hosts, cfg);
    res.json({ ok: true, run_id: runId, hosts: hosts.length });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/discovery/stop', requireAuth, (_req, res) => {
  discoveryState.cancelRequested = true;
  res.json({ ok: true });
});

// ---- Admin: Diagnose & Daten bereinigen ----
const PURGE_SCOPES = ['demo', 'services', 'discovery', 'hosts', 'cards'];

app.get('/api/admin/info', requireAuth, (_req, res) => {
  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
  const interfaces = Object.entries(os.networkInterfaces()).flatMap(([name, list]) =>
    (list || [])
      .filter((i) => (String(i.family) === 'IPv4' || String(i.family) === '4') && !i.internal)
      .map((i) => ({ name, address: i.address }))
  );
  res.json({
    counts: {
      services: count('services'),
      scans: count('scans'),
      discovery_hosts: count('discovery_hosts'),
      hosts: count('hosts'),
      cards: count('portal_cards'),
    },
    demo: countDemo(),
    arp: { readable: fs.existsSync('/proc/net/arp'), entries: readArp().size },
    interfaces,
    busy: scanState.running || discoveryState.running,
  });
});

app.post('/api/admin/purge', requireAuth, (req, res) => {
  if (scanState.running || discoveryState.running) {
    res.status(409).json({ error: 'Ein Scan oder Discovery-Lauf ist aktiv.' });
    return;
  }
  const scopes: string[] = Array.isArray(req.body?.scopes) ? req.body.scopes.map(String) : [];
  if (req.body?.confirm !== true) {
    res.status(400).json({ error: 'Bestätigung fehlt.' });
    return;
  }
  if (scopes.length === 0 || !scopes.every((s) => PURGE_SCOPES.includes(s))) {
    res.status(400).json({ error: 'Ungültige Auswahl.' });
    return;
  }
  const deleted: Record<string, number> = {};
  try {
    db.transaction(() => {
      if (scopes.includes('demo')) {
        deleted.demo = purgeDemo();
      }
      if (scopes.includes('services')) {
        db.prepare('DELETE FROM observations').run();
        deleted.services = db.prepare('DELETE FROM services').run().changes;
        deleted.scans = db.prepare('DELETE FROM scans').run().changes;
      }
      if (scopes.includes('discovery')) {
        db.prepare('DELETE FROM discovery_checks').run();
        deleted.discovery = db.prepare('DELETE FROM discovery_hosts').run().changes;
        db.prepare('DELETE FROM discovery_runs').run();
      }
      if (scopes.includes('hosts')) {
        deleted.hosts = db.prepare('DELETE FROM hosts').run().changes;
      }
      if (scopes.includes('cards')) {
        deleted.cards = db.prepare('DELETE FROM portal_cards').run().changes;
        db.prepare('DELETE FROM portal_dismissed').run();
      }
    })();
    res.json({ ok: true, deleted });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ---- Single-Container Flask + Docker Bundle Export (allowlisted read-only) ----
const BUNDLE_FILES: Array<{ relPath: string; label: string; description: string }> = [
  { relPath: 'INTEGRATION_README.md', label: 'INTEGRATION_README.md', description: 'Schritt-für-Schritt-Einbauanleitung in dein hAI.LANSCAN-Repo' },
  { relPath: 'portal.py', label: 'portal.py', description: 'Drop-in Flask & SQLite Plugin (install(app, core) – ohne core.py zu ändern)' },
  { relPath: 'server.py', label: 'server.py', description: 'Aktualisierter Entrypoint (bindet portal.py neben discovery.py ein)' },
  { relPath: 'templates/portal.html', label: 'templates/portal.html', description: 'Mobile-first Portal-Startseite (Strict CSP, 8 Themes)' },
  { relPath: 'static/portal.css', label: 'static/portal.css', description: 'Portal-Stylesheet kompatibel zu allen hAI.LANSCAN-Themes' },
  { relPath: 'static/portal.js', label: 'static/portal.js', description: 'XSS-sicherer Client (Suche, 1-Klick-Übernahme, Karten-Dialog)' },
  { relPath: 'Dockerfile', label: 'Dockerfile', description: 'Single-Container Image (Non-Root UID 10001, Gunicorn)' },
  { relPath: 'docker-compose.yml', label: 'docker-compose.yml', description: 'Docker Compose / Portainer Stack mit hai-lanscan-data & highfishnetwork' },
];

app.get('/api/export/docker-bundle', requireAuth, (_req, res) => {
  const files = BUNDLE_FILES.map((entry) => {
    const resolved = path.resolve(DOCKER_BUNDLE_DIR, entry.relPath);
    if (!resolved.startsWith(DOCKER_BUNDLE_DIR + path.sep)) {
      return { ...entry, content: '' };
    }
    const content = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    return { ...entry, content };
  });
  res.json({ files });
});

// ============================================================================
// Vite Dev Middleware / Production Static Assets
// ============================================================================
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`hAI.LANPortal server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
