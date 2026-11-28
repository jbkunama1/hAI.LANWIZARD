import crypto from 'crypto';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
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

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function daysAgo(d: number): string {
  return new Date(Date.now() - d * 86400 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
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
// Seed initial Homelab dataset (idempotent – nur bei leerer DB)
// ============================================================================
function seedIfEmpty(): void {
  const settingsRow = db.prepare('SELECT id FROM settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare('INSERT INTO settings(id, data) VALUES(1, ?)').run(
      JSON.stringify({
        targets: '192.168.178.0/24',
        ports: '22,80,443,3000,5001,5055,8006,8080,8082,8083,8096,8123,8443,9443',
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

  const scanCount = (db.prepare('SELECT COUNT(*) AS cnt FROM scans').get() as { cnt: number }).cnt;
  if (scanCount === 0) {
    const s1 = db.prepare(
      'INSERT INTO scans(started, finished, targets, ports, state, error, found) VALUES(?,?,?,?,?,?,?)'
    ).run(daysAgo(2), daysAgo(2), '192.168.178.0/24', '22,80,443,8006,8080,8123,9443', 'done', '', 11);
    const s2 = db.prepare(
      'INSERT INTO scans(started, finished, targets, ports, state, error, found) VALUES(?,?,?,?,?,?,?)'
    ).run(hoursAgo(1.5), hoursAgo(1.4), '192.168.178.0/24', '22,80,443,3000,5001,5055,8006,8080,8082,8083,8096,8123,8443,9443', 'done', '', 14);

    const latestScanId = Number(s2.lastInsertRowid);
    const prevScanId = Number(s1.lastInsertRowid);

    const insHost = db.prepare('INSERT OR IGNORE INTO hosts(ip, name, tags, notes) VALUES(?,?,?,?)');
    const hostsSeed: [string, string, string, string][] = [
      ['192.168.178.1', 'FRITZ!Box 7590 AX', 'router,gateway,core', 'Hauptrouter & DHCP-Master im Erdgeschoss'],
      ['192.168.178.2', 'Pi-hole DNS', 'dns,adblock,core', 'DietPi Raspberry Pi 4 – DNS & PeeDHCP'],
      ['192.168.178.10', 'Proxmox Hauptserver', 'hypervisor,docker,highfish', 'Mini-PC mit Docker/Portainer & LXC-Containern'],
      ['192.168.178.20', 'Synology DS920+', 'nas,backup,media', '4x 8TB SHR – Medien, Backups & FileBrowser'],
      ['192.168.178.30', 'Home Assistant', 'smarthome,zigbee', 'Zigbee2MQTT & Energie-Dashboard'],
      ['192.168.178.31', 'FHEM Zentrale', 'smarthome,fhem', 'Heizung, Rollläden & Homematic-Bridge'],
      ['192.168.178.40', 'Vaultwarden & Auth', 'security,passwort', 'hAI.VaultPass & TOTP-Tresor'],
      ['192.168.178.50', 'Lokaler KI-Node', 'ki,llm,gpu', 'llama.cpp & Open-WebUI im Heimnetz'],
      ['192.168.178.75', 'Drucker Arbeitszimmer', 'iot,printer', 'Brother MFC Laser-Multifunktionsgerät'],
    ];
    for (const h of hostsSeed) insHost.run(...h);

    const insSvc = db.prepare(`
      INSERT OR IGNORE INTO services(ip, port, service, url, title, http_status, server, html, first_seen, last_seen, scan_id, status_delta)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    const insObs = db.prepare('INSERT OR IGNORE INTO observations(scan_id, ip, port, seen) VALUES(?,?,?,?)');

    const svcSeed: [string, number, string, string, string, number | null, string, string, string, number, string][] = [
      ['192.168.178.1', 443, 'https', 'https://192.168.178.1/', 'FRITZ!Box 7590 AX', 200, 'AVM-HTTP', daysAgo(30), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.2', 80, 'http', 'http://192.168.178.2/admin', 'Pi-hole Admin Console', 200, 'lighttpd', daysAgo(24), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.10', 8006, 'https', 'https://192.168.178.10:8006/', 'Proxmox Virtual Environment', 200, 'pve-api-daemon', daysAgo(24), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.10', 9443, 'https', 'https://192.168.178.10:9443/', 'Portainer Business / CE', 200, 'Portainer', daysAgo(20), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.10', 22, 'ssh', '', '', null, 'OpenSSH 9.6', daysAgo(24), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.10', 5055, 'http', 'http://192.168.178.10:5055/', 'hAI.Chrony Status Dashboard', 200, 'gunicorn', hoursAgo(1.4), hoursAgo(1.4), latestScanId, 'new'],
      ['192.168.178.20', 5001, 'https', 'https://192.168.178.20:5001/', 'Synology DSM 7.2', 200, 'nginx', daysAgo(30), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.20', 8096, 'http', 'http://192.168.178.20:8096/', 'Jellyfin Media Server', 200, 'Kestrel', daysAgo(12), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.20', 8082, 'http', 'http://192.168.178.20:8082/', 'hAI.FileBrowser', 200, 'Caddy', hoursAgo(1.4), hoursAgo(1.4), latestScanId, 'new'],
      ['192.168.178.30', 8123, 'http', 'http://192.168.178.30:8123/', 'Home Assistant', 200, 'aiohttp', daysAgo(28), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.31', 8083, 'http', 'http://192.168.178.31:8083/', 'FHEM ControlDesk', 200, 'FHEMWEB', daysAgo(14), hoursAgo(1.4), latestScanId, 'changed'],
      ['192.168.178.40', 8443, 'https', 'https://192.168.178.40:8443/', 'Vaultwarden Tresor', 200, 'Rocket', daysAgo(10), hoursAgo(1.4), latestScanId, 'stable'],
      ['192.168.178.50', 3000, 'http', 'http://192.168.178.50:3000/', 'hAI.MyLLMChat · Ollama WebUI', 200, 'uvicorn', hoursAgo(1.4), hoursAgo(1.4), latestScanId, 'new'],
      ['192.168.178.75', 80, 'http', 'http://192.168.178.75/', 'Brother MFC-L2750DW', 200, 'debut/1.20', daysAgo(15), daysAgo(9), prevScanId, 'stale'],
    ];

    for (const row of svcSeed) {
      insSvc.run(row[0], row[1], row[2], row[3], row[4], row[5], row[6], '', row[7], row[8], row[9], row[10]);
      insObs.run(row[9], row[0], row[1], row[8]);
    }

    // Discovery initial run
    const dRun = db.prepare(
      'INSERT INTO discovery_runs(started, finished, range_text, targets, state, error) VALUES(?,?,?,?,?,?)'
    ).run(hoursAgo(2), hoursAgo(1.9), '192.168.178.0-255', '192.168.178.1-254', 'done', '');
    const dRunId = Number(dRun.lastInsertRowid);
    const insDHost = db.prepare(
      'INSERT OR IGNORE INTO discovery_hosts(ip, first_seen, last_seen, last_checked, last_run, evidence, probe_port, responded) VALUES(?,?,?,?,?,?,?,?)'
    );
    const insDCheck = db.prepare(
      'INSERT OR IGNORE INTO discovery_checks(run_id, ip, responded, checked, evidence, probe_port) VALUES(?,?,?,?,?,?)'
    );
    const discSeed: [string, string, number, number][] = [
      ['192.168.178.1', 'TCP offen', 443, 1],
      ['192.168.178.2', 'TCP offen', 80, 1],
      ['192.168.178.10', 'TCP offen', 22, 1],
      ['192.168.178.20', 'TCP offen', 443, 1],
      ['192.168.178.30', 'TCP offen', 80, 1],
      ['192.168.178.31', 'ECONNREFUSED (Host aktiv)', 80, 1],
      ['192.168.178.40', 'TCP offen', 443, 1],
      ['192.168.178.50', 'ECONNREFUSED (Host aktiv)', 8080, 1],
      ['192.168.178.75', 'Keine Antwort', 80, 0],
    ];
    for (const [ip, ev, port, resp] of discSeed) {
      const lastSeen = resp ? hoursAgo(1.9) : daysAgo(9);
      insDHost.run(ip, daysAgo(14), lastSeen, hoursAgo(1.9), dRunId, ev, port, resp);
      insDCheck.run(dRunId, ip, resp, hoursAgo(1.9), ev, port);
    }

    // Curated Portal Cards (ein Teil bereits übernommen, mehrere Funde bleiben als Vorschläge!)
    const groupsByName = new Map<string, number>();
    for (const g of db.prepare('SELECT id, name FROM portal_groups').all() as { id: number; name: string }[]) {
      groupsByName.set(g.name, g.id);
    }
    const insCard = db.prepare(`
      INSERT INTO portal_cards(title, url, subtitle, group_id, icon, source_ip, source_port, is_pinned, sort_order, notes, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    const now = utcNow();
    const cardsSeed: [string, string, string, string, string, string, number | null, number, number, string][] = [
      ['FRITZ!Box 7590 AX', 'https://192.168.178.1/', 'Router, Mesh-WLAN & WireGuard VPN', 'Netzwerk & Core', 'router', '192.168.178.1', 443, 1, 10, 'Gateway 192.168.178.1'],
      ['Pi-hole DNS', 'http://192.168.178.2/admin', 'Netzwerkweiter Ad-Blocker & lokales DNS', 'Netzwerk & Core', 'shield', '192.168.178.2', 80, 1, 20, 'Upstream: Unbound lokal'],
      ['Proxmox VE', 'https://192.168.178.10:8006/', 'Hypervisor für VMs & LXC-Container', 'Server & Container', 'server', '192.168.178.10', 8006, 1, 30, 'Node: pve-main'],
      ['Portainer', 'https://192.168.178.10:9443/', 'Docker-Stacks & highfishNetwork Verwaltung', 'Server & Container', 'layers', '192.168.178.10', 9443, 1, 40, 'Zentrales Stack-Deployment'],
      ['Home Assistant', 'http://192.168.178.30:8123/', 'Hausautomation, Energie & Zigbee', 'Smart Home', 'home', '192.168.178.30', 8123, 0, 50, ''],
      ['Synology DSM', 'https://192.168.178.20:5001/', 'NAS-Speicher, Snapshots & Docker-Backups', 'Medien & Speicher', 'hard-drive', '192.168.178.20', 5001, 0, 60, 'Volume1 8TB SHR'],
      ['Vaultwarden', 'https://192.168.178.40:8443/', 'Self-hosted Passwort-Manager', 'KI & Tools', 'lock', '192.168.178.40', 8443, 0, 70, 'Backup jeden Sonntag 03:00'],
    ];
    for (const c of cardsSeed) {
      insCard.run(c[0], c[1], c[2], groupsByName.get(c[3]) ?? null, c[4], c[5], c[6], c[7], c[8], c[9], now, now);
    }
  }
}

seedIfEmpty();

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
// Live Scan & Discovery Runner (sicher gekapselte Heimnetz-Simulation im Sandbox-Preview)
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

// Simulierte LAN-Kandidaten (inkl. neu entdeckbarer Dienste beim Scan!)
const SIMULATED_LAN_CATALOG: Array<{
  ip: string;
  port: number;
  service: string;
  url: string;
  title: string;
  http_status: number | null;
  server: string;
  host_name: string;
}> = [
  { ip: '192.168.178.1', port: 443, service: 'https', url: 'https://192.168.178.1/', title: 'FRITZ!Box 7590 AX', http_status: 200, server: 'AVM-HTTP', host_name: 'FRITZ!Box 7590 AX' },
  { ip: '192.168.178.2', port: 80, service: 'http', url: 'http://192.168.178.2/admin', title: 'Pi-hole Admin Console', http_status: 200, server: 'lighttpd', host_name: 'Pi-hole DNS' },
  { ip: '192.168.178.10', port: 8006, service: 'https', url: 'https://192.168.178.10:8006/', title: 'Proxmox Virtual Environment', http_status: 200, server: 'pve-api-daemon', host_name: 'Proxmox Hauptserver' },
  { ip: '192.168.178.10', port: 9443, service: 'https', url: 'https://192.168.178.10:9443/', title: 'Portainer Business / CE', http_status: 200, server: 'Portainer', host_name: 'Proxmox Hauptserver' },
  { ip: '192.168.178.10', port: 5055, service: 'http', url: 'http://192.168.178.10:5055/', title: 'hAI.Chrony Status Dashboard', http_status: 200, server: 'gunicorn', host_name: 'Proxmox Hauptserver' },
  { ip: '192.168.178.10', port: 4455, service: 'http', url: 'http://192.168.178.10:4455/', title: 'hAI.CalBoard Wandkalender', http_status: 200, server: 'nginx', host_name: 'Proxmox Hauptserver' },
  { ip: '192.168.178.10', port: 22, service: 'ssh', url: '', title: '', http_status: null, server: 'OpenSSH 9.6', host_name: 'Proxmox Hauptserver' },
  { ip: '192.168.178.20', port: 5001, service: 'https', url: 'https://192.168.178.20:5001/', title: 'Synology DSM 7.2', http_status: 200, server: 'nginx', host_name: 'Synology DS920+' },
  { ip: '192.168.178.20', port: 8096, service: 'http', url: 'http://192.168.178.20:8096/', title: 'Jellyfin Media Server', http_status: 200, server: 'Kestrel', host_name: 'Synology DS920+' },
  { ip: '192.168.178.20', port: 8082, service: 'http', url: 'http://192.168.178.20:8082/', title: 'hAI.FileBrowser', http_status: 200, server: 'Caddy', host_name: 'Synology DS920+' },
  { ip: '192.168.178.30', port: 8123, service: 'http', url: 'http://192.168.178.30:8123/', title: 'Home Assistant', http_status: 200, server: 'aiohttp', host_name: 'Home Assistant' },
  { ip: '192.168.178.31', port: 8083, service: 'http', url: 'http://192.168.178.31:8083/', title: 'FHEM ControlDesk', http_status: 200, server: 'FHEMWEB', host_name: 'FHEM Zentrale' },
  { ip: '192.168.178.40', port: 8443, service: 'https', url: 'https://192.168.178.40:8443/', title: 'Vaultwarden Tresor', http_status: 200, server: 'Rocket', host_name: 'Vaultwarden & Auth' },
  { ip: '192.168.178.50', port: 3000, service: 'http', url: 'http://192.168.178.50:3000/', title: 'hAI.MyLLMChat · Ollama WebUI', http_status: 200, server: 'uvicorn', host_name: 'Lokaler KI-Node' },
  { ip: '192.168.178.60', port: 8080, service: 'http', url: 'http://192.168.178.60:8080/', title: 'hAI.FlexPowerInfo Stromtarif', http_status: 200, server: 'gunicorn', host_name: 'Energie-Monitor' },
  { ip: '192.168.178.62', port: 80, service: 'http', url: 'http://192.168.178.62/', title: 'Shelly Pro 3EM Zählerschrank', http_status: 200, server: 'Mongoose', host_name: 'Shelly Pro 3EM' },
];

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

function matchesTarget(ip: string, targetSpec: string): boolean {
  const spec = targetSpec.trim();
  if (spec.endsWith('/24') || spec.endsWith('.0-255') || spec.endsWith('.1-254')) {
    const prefix = spec.split('.').slice(0, 3).join('.') + '.';
    return ip.startsWith(prefix);
  }
  const tokens = spec.split(/[,\s]+/).filter(Boolean);
  return tokens.includes(ip);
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
    const targets = validatePrivateTarget(req.body?.targets);
    const ports = parsePorts(req.body?.ports);
    const started = utcNow();
    const info = db.prepare(
      'INSERT INTO scans(started, targets, ports, state, error, found) VALUES(?,?,?,?,?,0)'
    ).run(started, targets, String(req.body?.ports || ''), 'running', '');
    const scanId = Number(info.lastInsertRowid);

    const matchingCatalog = SIMULATED_LAN_CATALOG.filter(
      (item) => matchesTarget(item.ip, targets) && ports.includes(item.port)
    );

    // Falls eine spezifische neue private IP gescannt wird, füge einen realistischen neuen Fund hinzu
    const explicitSingleIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(targets) ? targets : null;
    if (explicitSingleIp && matchingCatalog.length === 0) {
      const p = ports.includes(8080) ? 8080 : ports.includes(443) ? 443 : ports.includes(80) ? 80 : ports[0];
      const scheme = p === 443 || p === 8443 || p === 9443 ? 'https' : 'http';
      matchingCatalog.push({
        ip: explicitSingleIp,
        port: p,
        service: scheme,
        url: `${scheme}://${explicitSingleIp}:${p}/`,
        title: `LAN-Dienst ${explicitSingleIp}`,
        http_status: 200,
        server: 'nginx',
        host_name: `Host ${explicitSingleIp.split('.').pop()}`,
      });
    }

    const totalSteps = Math.max(matchingCatalog.length, Math.min(ports.length * 2, 24));
    scanState.running = true;
    scanState.scan_id = scanId;
    scanState.done = 0;
    scanState.total = totalSteps;
    scanState.found = 0;
    scanState.error = '';
    scanState.targets = targets;
    scanState.ports = String(req.body?.ports || '');
    scanState.cancelRequested = false;

    const existingKeys = new Set(
      (db.prepare('SELECT ip, port FROM services').all() as Array<{ ip: string; port: number }>).map(
        (r) => `${r.ip}:${r.port}`
      )
    );

    let step = 0;
    const timer = setInterval(() => {
      if (scanState.cancelRequested || step >= totalSteps) {
        clearInterval(timer);
        const finalState = scanState.cancelRequested ? 'aborted' : 'done';
        db.prepare('UPDATE scans SET finished = ?, state = ?, found = ? WHERE id = ?').run(
          utcNow(),
          finalState,
          scanState.found,
          scanId
        );
        scanState.running = false;
        return;
      }

      if (step < matchingCatalog.length) {
        const item = matchingCatalog[step];
        const now = utcNow();
        const isNew = !existingKeys.has(`${item.ip}:${item.port}`);
        db.prepare('INSERT OR IGNORE INTO hosts(ip, name, tags, notes) VALUES(?,?,?,?)').run(
          item.ip,
          item.host_name,
          'gescannt',
          ''
        );
        db.prepare(`
          INSERT INTO services(ip, port, service, url, title, http_status, server, html, first_seen, last_seen, scan_id, status_delta)
          VALUES(?,?,?,?,?,?,?,'',?,?,?,?)
          ON CONFLICT(ip, port) DO UPDATE SET
            service = excluded.service,
            url = excluded.url,
            title = excluded.title,
            http_status = excluded.http_status,
            server = excluded.server,
            last_seen = excluded.last_seen,
            scan_id = excluded.scan_id,
            status_delta = CASE WHEN services.status_delta = 'stale' THEN 'changed' ELSE services.status_delta END
        `).run(
          item.ip,
          item.port,
          item.service,
          item.url,
          item.title,
          item.http_status,
          item.server,
          now,
          now,
          scanId,
          isNew ? 'new' : 'stable'
        );
        db.prepare('INSERT OR REPLACE INTO observations(scan_id, ip, port, seen) VALUES(?,?,?,?)').run(
          scanId,
          item.ip,
          item.port,
          now
        );
        scanState.found += 1;
      }
      step += 1;
      scanState.done = step;
    }, 140);

    res.json({ ok: true, scan_id: scanId });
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
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get() as { data: string };
  res.json(JSON.parse(row.data));
});

app.post('/api/settings', requireAuth, (req, res) => {
  try {
    const d = req.body || {};
    const targets = validatePrivateTarget(d.targets);
    parsePorts(d.ports);
    const timeout = Number(d.timeout);
    const workers = Number(d.workers);
    const theme = String(d.theme || 'ocean');
    if (!Number.isFinite(timeout) || timeout < 0.1 || timeout > 10) throw new Error('Timeout muss zwischen 0.1 und 10s liegen.');
    if (!Number.isInteger(workers) || workers < 1 || workers > 256) throw new Error('Parallelität muss zwischen 1 und 256 liegen.');
    if (!['ocean', 'dark', 'light'].includes(theme)) throw new Error('Ungültiges Standard-Theme.');

    const nextCfg = {
      targets,
      ports: String(d.ports).slice(0, 2048),
      timeout,
      workers,
      http: Boolean(d.http),
      theme,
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
    ORDER BY CAST(substr(dh.ip, instr(dh.ip, '178.') + 4) AS INTEGER) ASC, dh.ip ASC
  `).all();
  res.json(rows);
});

app.post('/api/discovery', requireAuth, (req, res) => {
  if (scanState.running || discoveryState.running) {
    res.status(409).json({ error: 'Ein Scan oder Discovery-Lauf ist bereits aktiv.' });
    return;
  }
  try {
    const rangeText = validatePrivateTarget(req.body?.range_text || '192.168.178.0-255');
    const info = db.prepare(
      'INSERT INTO discovery_runs(started, range_text, targets, state, error) VALUES(?,?,?,?,?)'
    ).run(utcNow(), rangeText, '192.168.178.1-254', 'running', '');
    const runId = Number(info.lastInsertRowid);

    const activeIps = [
      { ip: '192.168.178.1', port: 443, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.2', port: 80, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.10', port: 22, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.20', port: 443, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.30', port: 80, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.31', port: 80, evidence: 'ECONNREFUSED (Host aktiv)', responded: 1 },
      { ip: '192.168.178.40', port: 443, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.50', port: 8080, evidence: 'ECONNREFUSED (Host aktiv)', responded: 1 },
      { ip: '192.168.178.60', port: 8080, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.62', port: 80, evidence: 'TCP offen', responded: 1 },
      { ip: '192.168.178.75', port: 80, evidence: 'Keine Antwort', responded: 0 },
    ];

    discoveryState.running = true;
    discoveryState.run_id = runId;
    discoveryState.done = 0;
    discoveryState.total = 254;
    discoveryState.responded = 0;
    discoveryState.range_text = rangeText;
    discoveryState.cancelRequested = false;

    let step = 0;
    const timer = setInterval(() => {
      if (discoveryState.cancelRequested || step >= 16) {
        clearInterval(timer);
        db.prepare('UPDATE discovery_runs SET finished = ?, state = ? WHERE id = ?').run(
          utcNow(),
          discoveryState.cancelRequested ? 'aborted' : 'done',
          runId
        );
        discoveryState.running = false;
        discoveryState.done = discoveryState.cancelRequested ? discoveryState.done : 254;
        return;
      }
      if (step < activeIps.length) {
        const h = activeIps[step];
        const now = utcNow();
        db.prepare(`
          INSERT INTO discovery_hosts(ip, first_seen, last_seen, last_checked, last_run, evidence, probe_port, responded)
          VALUES(?,?,?,?,?,?,?,?)
          ON CONFLICT(ip) DO UPDATE SET
            last_seen = CASE WHEN excluded.responded = 1 THEN excluded.last_seen ELSE discovery_hosts.last_seen END,
            last_checked = excluded.last_checked,
            last_run = excluded.last_run,
            evidence = excluded.evidence,
            probe_port = excluded.probe_port,
            responded = excluded.responded
        `).run(h.ip, now, h.responded ? now : daysAgo(9), now, runId, h.evidence, h.port, h.responded);
        db.prepare('INSERT OR REPLACE INTO discovery_checks(run_id, ip, responded, checked, evidence, probe_port) VALUES(?,?,?,?,?,?)').run(
          runId, h.ip, h.responded, now, h.evidence, h.port
        );
        if (h.responded) discoveryState.responded += 1;
      }
      step += 1;
      discoveryState.done = Math.min(254, step * 16);
    }, 120);

    res.json({ ok: true, run_id: runId });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

app.post('/api/discovery/stop', requireAuth, (_req, res) => {
  discoveryState.cancelRequested = true;
  res.json({ ok: true });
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
