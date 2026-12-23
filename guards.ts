import type { NextFunction, Request, Response } from 'express';

// ALLOWED_NETWORKS (wie in hAI.LANSCAN) und TRUSTED_HOSTS (Host-Header-Prüfung).
// Umgebungsvariablen werden lazy gelesen, weil dotenv erst nach den Imports lädt.

interface Net {
  base: number;
  mask: number;
}

let cached: Net[] | null = null;
let cachedRaw = '';

function toInt(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4 || !p.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255)) return null;
  return p.reduce((a, o) => a * 256 + Number(o), 0);
}

function parseNetworks(raw: string): Net[] {
  const out: Net[] = [];
  for (const token of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(token);
    const ip = m ? toInt(m[1]) : null;
    const bits = m && m[2] !== undefined ? Number(m[2]) : 32;
    if (ip === null || bits > 32) {
      throw new Error(`Ungültiger ALLOWED_NETWORKS-Eintrag: ${token}`);
    }
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    out.push({ base: (ip & mask) >>> 0, mask });
  }
  if (out.length === 0) throw new Error('ALLOWED_NETWORKS enthält kein gültiges Netz.');
  return out;
}

function networks(): Net[] {
  const raw = (process.env.ALLOWED_NETWORKS || '').trim() || '192.168.178.0/24';
  if (!cached || raw !== cachedRaw) {
    cached = parseNetworks(raw);
    cachedRaw = raw;
  }
  return cached;
}

export function validateGuardsConfig(): void {
  networks();
}

export function ipAllowed(ip: string): boolean {
  const n = toInt(ip);
  if (n === null) return false;
  return networks().some((net) => ((n & net.mask) >>> 0) === net.base);
}

function hostOnly(value: string): string {
  const h = value.trim().toLowerCase();
  if (h.startsWith('[')) {
    const i = h.indexOf(']');
    return i > 0 ? h.slice(1, i) : h;
  }
  return h.replace(/:\d+$/, '');
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

export function trustedHosts() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = (process.env.TRUSTED_HOSTS || '').trim();
    if (!raw) {
      next();
      return;
    }
    const allowed = raw.split(',').map(hostOnly).filter(Boolean);
    const host = hostOnly(String(req.headers.host || ''));
    if (LOOPBACK.has(host) || allowed.includes(host)) {
      next();
      return;
    }
    res.status(400).json({ error: 'Ungültiger Host' });
  };
}
