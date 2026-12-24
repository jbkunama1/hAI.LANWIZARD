import crypto from 'crypto';
import Database from 'better-sqlite3';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';
import { ipAllowed, trustedHosts } from './guards';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const NON_WEB = ['ssh', 'dns', 'netbios', 'smb', 'mqtt', 'mysql', 'postgres', 'redis'];
const TLS_PORTS = new Set([443, 5001, 8006, 8443, 9443, 7443]);
const SESSION_TTL_MS = 8 * 3600 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const RECHECK_MS = 15 * 60 * 1000;

interface WebHit {
  status: number;
  title: string;
  server: string;
  contentType: string;
  ms: number;
}

interface Candidate {
  ip: string;
  port: number;
  service: string;
  url: string;
  title: string;
  host_name: string;
}

function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function webProbe(ip: string, port: number, tls: boolean, timeoutMs: number): Promise<WebHit | null> {
  return new Promise((resolve) => {
    let done = false;
    const t0 = Date.now();
    const lib: typeof http = (tls ? https : http) as unknown as typeof http;
    const opts: any = {
      host: ip,
      port,
      path: '/',
      method: 'GET',
      timeout: timeoutMs,
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'hAI.LANWIZARD-WebPortal', Accept: 'text/html,*/*' },
    };
    const req = lib.request(opts, (res) => {
      let body = '';
      res.setEncoding('utf8');
      const finish = () => {
        if (done) return;
        done = true;
        const t = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        resolve({
          status: res.statusCode ?? 0,
          title: t ? t[1].replace(/\s+/g, ' ').trim().slice(0, 200) : '',
          server: String(res.headers['server'] || '').slice(0, 120),
          contentType: String(res.headers['content-type'] || '').slice(0, 120),
          ms: Date.now() - t0,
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
    const fail = () => {
      if (!done) {
        done = true;
        resolve(null);
      }
      req.destroy();
    };
    req.on('timeout', fail);
    req.on('error', fail);
    req.end();
  });
}

async function checkOne(c: Candidate): Promise<{ scheme: string; hit: WebHit } | null> {
  const prefTls = c.service === 'https' || (c.service !== 'http' && TLS_PORTS.has(c.port)) || c.url.startsWith('https');
  for (const tls of [prefTls, !prefTls]) {
    const hit = await webProbe(c.ip, c.port, tls, 3000);
    if (hit && hit.status >= 100) return { scheme: tls ? 'https' : 'http', hit };
  }
  return null;
}

function verifySecret(plain: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(plain, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

const PAGE = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>hAI.WebPortal</title>
<style>
:root{--bg:#0b1220;--panel:#121b2e;--line:#1f2d4a;--txt:#e6edf7;--mut:#8da0bf;--acc:#6ea8ff;--ok:#3ecf8e;--bad:#f0616d;--warn:#f5b84b}
*{box-sizing:border-box}
body{margin:0;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:radial-gradient(1200px 600px at 10% -10%,#16264a 0,var(--bg) 60%);color:var(--txt);min-height:100vh}
header{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 16px;background:rgba(11,18,32,.85);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
h1{font-size:18px;margin:0 8px 0 0}
#q{flex:1;min-width:180px;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--txt);font-size:15px}
button,label.chip{padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--txt);font-size:14px;cursor:pointer}
button:hover{border-color:var(--acc)}
#info{color:var(--mut);font-size:13px;padding:10px 16px}
#grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;padding:6px 16px 40px}
a.card{display:block;text-decoration:none;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px;transition:transform .12s,border-color .12s,box-shadow .12s}
a.card:hover{transform:translateY(-2px);border-color:var(--acc);box-shadow:0 8px 24px rgba(0,0,0,.35)}
a.card.off{opacity:.45}
.top{display:flex;gap:12px;align-items:center}
.av{width:44px;height:44px;flex:none;border-radius:12px;display:grid;place-items:center;font-weight:700;font-size:20px;color:#fff}
.t{font-weight:600;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.u{color:var(--mut);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.b{font-size:12px;padding:3px 8px;border-radius:999px;border:1px solid var(--line);color:var(--mut)}
.b.ok{color:var(--ok);border-color:#235a45}.b.bad{color:var(--bad);border-color:#6a2a31}.b.warn{color:var(--warn);border-color:#6a5224}
#login{max-width:340px;margin:18vh auto;padding:22px;background:var(--panel);border:1px solid var(--line);border-radius:16px}
#login input{width:100%;padding:10px 12px;margin:10px 0;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--txt)}
#err{color:var(--bad);min-height:20px;font-size:13px}
.hide{display:none!important}
</style>
</head>
<body>
<div id="login" class="hide">
<h1>hAI.WebPortal</h1>
<input id="pw" type="password" placeholder="Passwort" autocomplete="current-password">
<div id="err"></div>
<button id="go" style="width:100%">Anmelden</button>
</div>
<div id="app" class="hide">
<header>
<h1>hAI.WebPortal</h1>
<input id="q" type="search" placeholder="Suchen (Titel, IP, Port, Server) – Taste /">
<label class="chip"><input id="off" type="checkbox"> Offline zeigen</label>
<button id="re">Neu prüfen</button>
<button id="out">Abmelden</button>
</header>
<div id="info"></div>
<div id="grid"></div>
</div>
<script>
var TK='wp-token',tok=sessionStorage.getItem(TK)||'',items=[],busy=false,timer=null;
function $(i){return document.getElementById(i);}
function showLogin(){$('app').classList.add('hide');$('login').classList.remove('hide');}
function showApp(){$('login').classList.add('hide');$('app').classList.remove('hide');load();}
function api(p,o){o=o||{};o.headers=o.headers||{};if(tok)o.headers['Authorization']='Bearer '+tok;return fetch(p,o).then(function(r){if(r.status===401){showLogin();throw new Error('auth');}return r.json().then(function(j){if(!r.ok)throw new Error(j.error||r.status);return j;});});}
function hue(s){var h=0;for(var i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))%360;}return h;}
function render(){
 var q=$('q').value.toLowerCase(),off=$('off').checked,g=$('grid');g.textContent='';
 var shown=0,on=0;
 items.forEach(function(x){if(x.alive)on++;});
 items.forEach(function(x){
  if(!x.alive&&!off)return;
  var title=x.title||x.host_name||(x.ip+':'+x.port);
  var hay=(title+' '+x.ip+':'+x.port+' '+x.host_name+' '+x.server+' '+x.url).toLowerCase();
  if(q&&hay.indexOf(q)<0)return;
  if(x.url.indexOf('http://')!==0&&x.url.indexOf('https://')!==0)return;
  shown++;
  var a=document.createElement('a');a.className='card'+(x.alive?'':' off');a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';
  var top=document.createElement('div');top.className='top';
  var av=document.createElement('div');av.className='av';av.textContent=title.charAt(0).toUpperCase();av.style.background='hsl('+hue(title)+',55%,42%)';
  var w=document.createElement('div');w.style.minWidth='0';
  var t=document.createElement('div');t.className='t';t.textContent=title;
  var u=document.createElement('div');u.className='u';u.textContent=x.ip+':'+x.port+(x.host_name?' \u00b7 '+x.host_name:'');
  w.appendChild(t);w.appendChild(u);top.appendChild(av);top.appendChild(w);a.appendChild(top);
  var bs=document.createElement('div');bs.className='badges';
  function badge(txt,cls){var s=document.createElement('span');s.className='b'+(cls?' '+cls:'');s.textContent=txt;bs.appendChild(s);}
  badge(x.scheme.toUpperCase());
  badge(x.alive?('HTTP '+x.http_status):'offline',x.alive?(x.http_status<400?'ok':'warn'):'bad');
  if(x.alive&&x.response_ms!=null)badge(x.response_ms+' ms');
  if(x.server)badge(x.server);
  a.appendChild(bs);g.appendChild(a);
 });
 $('info').textContent=shown+' angezeigt \u00b7 '+on+' online von '+items.length+' Webdiensten'+(busy?' \u00b7 Prüfung läuft ...':'');
}
function load(){api('/api/web/services').then(function(j){items=j.items;busy=j.verifying;render();clearTimeout(timer);timer=setTimeout(load,busy?3000:30000);}).catch(function(){});}
$('q').addEventListener('input',render);
$('off').addEventListener('change',render);
$('re').addEventListener('click',function(){api('/api/web/verify',{method:'POST'}).then(function(){busy=true;render();setTimeout(load,1500);}).catch(function(){});});
$('out').addEventListener('click',function(){api('/api/auth/logout',{method:'POST'}).catch(function(){}).then(function(){tok='';sessionStorage.removeItem(TK);showLogin();});});
function login(){fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:$('pw').value})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Fehler');return j;});}).then(function(j){tok=j.token;sessionStorage.setItem(TK,tok);$('pw').value='';$('err').textContent='';showApp();}).catch(function(e){$('err').textContent=e.message;});}
$('go').addEventListener('click',login);
$('pw').addEventListener('keydown',function(e){if(e.key==='Enter')login();});
document.addEventListener('keydown',function(e){if(e.key==='/'&&document.activeElement!==$('q')&&document.activeElement!==$('pw')){e.preventDefault();$('q').focus();}});
fetch('/api/auth/state',{headers:tok?{'Authorization':'Bearer '+tok}:{}}).then(function(r){return r.json();}).then(function(s){if(s.authenticated)showApp();else showLogin();}).catch(showLogin);
</script>
</body>
</html>`;

export function startWebPortal(): void {
  const port = Number(process.env.WEBPORTAL_PORT ?? 3089);
  if (!port) {
    console.log('hAI.WebPortal deaktiviert (WEBPORTAL_PORT=0).');
    return;
  }
  if (port === Number(process.env.PORT || 3000)) {
    console.error('hAI.WebPortal: WEBPORTAL_PORT darf nicht gleich PORT sein.');
    return;
  }

  const dbPath = path.resolve(__dirname, process.env.LANPORTAL_DB || './data/lanportal.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS web_services(
      ip TEXT NOT NULL,
      port INTEGER NOT NULL,
      tag TEXT NOT NULL DEFAULT 'web',
      scheme TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      http_status INTEGER,
      server TEXT NOT NULL DEFAULT '',
      content_type TEXT NOT NULL DEFAULT '',
      response_ms INTEGER,
      alive INTEGER NOT NULL DEFAULT 1,
      first_seen TEXT NOT NULL,
      last_checked TEXT NOT NULL,
      last_ok TEXT,
      PRIMARY KEY(ip, port)
    );
  `);

  let verifying = false;
  let lastScan = -1;
  let lastRun = 0;

  async function verifyAll(): Promise<number> {
    if (verifying) return -1;
    verifying = true;
    try {
      const marks = NON_WEB.map(() => '?').join(',');
      const cands = db.prepare(`
        SELECT s.ip, s.port, s.service, s.url, s.title, COALESCE(h.name, '') AS host_name
        FROM services s LEFT JOIN hosts h ON h.ip = s.ip
        WHERE s.status_delta != 'stale' AND s.service NOT IN (${marks})
      `).all(...NON_WEB) as Candidate[];
      const up = db.prepare(`
        INSERT INTO web_services(ip, port, tag, scheme, url, title, http_status, server, content_type, response_ms, alive, first_seen, last_checked, last_ok)
        VALUES(?,?, 'web', ?,?,?,?,?,?,?, 1, ?,?,?)
        ON CONFLICT(ip, port) DO UPDATE SET
          scheme = excluded.scheme, url = excluded.url, title = excluded.title,
          http_status = excluded.http_status, server = excluded.server,
          content_type = excluded.content_type, response_ms = excluded.response_ms,
          alive = 1, last_checked = excluded.last_checked, last_ok = excluded.last_ok
      `);
      const down = db.prepare('UPDATE web_services SET alive = 0, last_checked = ? WHERE ip = ? AND port = ?');
      let idx = 0;
      let found = 0;
      await Promise.all(
        Array.from({ length: Math.max(1, Math.min(16, cands.length)) }, async () => {
          while (true) {
            const i = idx++;
            if (i >= cands.length) break;
            const c = cands[i];
            if (!ipAllowed(c.ip)) continue;
            try {
              const r = await checkOne(c);
              const now = utcNow();
              if (r) {
                const url = `${r.scheme}://${c.ip}${c.port === (r.scheme === 'https' ? 443 : 80) ? '' : ':' + c.port}/`;
                up.run(c.ip, c.port, r.scheme, url, r.hit.title || c.title, r.hit.status, r.hit.server, r.hit.contentType, r.hit.ms, now, now, now);
                found += 1;
              } else {
                down.run(now, c.ip, c.port);
              }
            } catch (err) {
              console.error('WebPortal Prüfung:', (err as Error).message);
            }
          }
        })
      );
      db.prepare(`
        UPDATE web_services SET alive = 0 WHERE NOT EXISTS (
          SELECT 1 FROM services s WHERE s.ip = web_services.ip AND s.port = web_services.port AND s.status_delta != 'stale'
        )
      `).run();
      return found;
    } finally {
      verifying = false;
    }
  }

  async function tick(): Promise<void> {
    try {
      const running = (db.prepare("SELECT COUNT(*) AS c FROM scans WHERE state = 'running'").get() as { c: number }).c;
      if (running > 0) return;
      const last = (db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM scans WHERE state = 'done'").get() as { id: number }).id;
      if (last !== lastScan || Date.now() - lastRun > RECHECK_MS) {
        lastScan = last;
        lastRun = Date.now();
        await verifyAll();
      }
    } catch (err) {
      console.error('WebPortal tick:', (err as Error).message);
    }
  }

  const tokens = new Map<string, number>();
  const fails = new Map<string, { n: number; until: number }>();
  const adminPw = (): string => (process.env.ADMIN_PASSWORD || '').trim();

  function validToken(req: Request): boolean {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return false;
    const t = h.slice(7).trim();
    const exp = tokens.get(t);
    if (!exp) return false;
    if (Date.now() > exp) {
      tokens.delete(t);
      return false;
    }
    return true;
  }

  function auth(req: Request, res: Response, next: NextFunction): void {
    if (!adminPw() || validToken(req)) {
      next();
      return;
    }
    res.status(401).json({ error: 'Anmeldung erforderlich' });
  }

  const app = express();
  app.use(express.json({ limit: '16kb' }));
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:");
    next();
  });
  app.use(trustedHosts());

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, service: 'hAI.WebPortal' });
  });

  app.get('/api/auth/state', (req, res) => {
    const required = adminPw().length > 0;
    res.json({ required, authenticated: !required || validToken(req) });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.socket.remoteAddress || '';
    const f = fails.get(ip);
    if (f && f.until > Date.now() && f.n >= MAX_FAILS) {
      res.status(429).json({ error: 'Zu viele Fehlversuche. Bitte 15 Minuten warten.' });
      return;
    }
    const pw = adminPw();
    const given = String(req.body?.password || '');
    if (!pw || !verifySecret(given, pw)) {
      const n = (f && f.until > Date.now() ? f.n : 0) + 1;
      fails.set(ip, { n, until: Date.now() + LOCK_MS });
      res.status(401).json({ error: 'Passwort falsch.' });
      return;
    }
    fails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    tokens.set(token, Date.now() + SESSION_TTL_MS);
    res.json({ ok: true, token });
  });

  app.post('/api/auth/logout', (req, res) => {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) tokens.delete(h.slice(7).trim());
    res.json({ ok: true });
  });

  app.get('/api/web/services', auth, (_req, res) => {
    const items = db.prepare(`
      SELECT w.ip, w.port, w.tag, w.scheme, w.url, w.title, w.http_status, w.server, w.content_type,
             w.response_ms, w.alive, w.first_seen, w.last_checked, w.last_ok, COALESCE(h.name, '') AS host_name
      FROM web_services w LEFT JOIN hosts h ON h.ip = w.ip
      WHERE w.tag = 'web'
      ORDER BY w.alive DESC, w.ip ASC, w.port ASC
    `).all();
    res.json({ verifying, items });
  });

  app.post('/api/web/verify', auth, (_req, res) => {
    if (verifying) {
      res.status(409).json({ error: 'Prüfung läuft bereits.' });
      return;
    }
    void verifyAll();
    res.json({ ok: true });
  });

  app.get('/', (_req, res) => {
    res.type('html').send(PAGE);
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`hAI.WebPortal läuft auf http://0.0.0.0:${port}`);
    setTimeout(() => void tick(), 5000);
    setInterval(() => void tick(), 60000);
  });
}
