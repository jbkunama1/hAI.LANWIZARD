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
:root{--hand:'Segoe Print','Bradley Hand','Chalkboard SE','Marker Felt','Comic Sans MS','Comic Neue',cursive;--mono:ui-monospace,'SF Mono',Menlo,Consolas,monospace;--ink:#26324a;--pen:#2b4fa8;--red:#d64545;--paper:#fffdf5;--rule:#cfe0f2;--m:80px}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;color:var(--ink);font:16px/1.4 var(--hand);padding:34px 14px 70px;background:radial-gradient(circle at 80% 85%,rgba(90,50,20,.22) 0 46px,transparent 48px),radial-gradient(circle at 80% 85%,transparent 0 40px,rgba(90,50,20,.18) 41px 44px,transparent 46px),repeating-linear-gradient(92deg,rgba(0,0,0,.04) 0 2px,transparent 2px 11px),linear-gradient(135deg,#b8946a,#a98258 55%,#b99468);background-attachment:fixed}
.hide{display:none!important}
.sheet{position:relative;max-width:1180px;margin:0 auto;border-radius:6px 6px 14px 14px;padding:0 0 36px;background-color:var(--paper);background-image:linear-gradient(90deg,transparent 0 calc(var(--m) - 2px),rgba(214,69,69,.55) calc(var(--m) - 2px) var(--m),transparent var(--m)),repeating-linear-gradient(transparent 0 31px,var(--rule) 31px 32px);background-position:0 0,0 62px;box-shadow:0 2px 0 #e9e2cf,0 9px 0 -3px #f3ecd9,0 16px 0 -6px #e8e0cb,0 24px 44px rgba(0,0,0,.45)}
.rings{display:flex;justify-content:space-evenly;height:30px;padding:0 24px;position:relative}
.ring{position:relative;width:14px;height:44px;top:-18px}
.ring::before{content:"";position:absolute;left:0;top:0;width:14px;height:36px;border-radius:8px;background:linear-gradient(90deg,#6b6f78,#eceef3 45%,#80858f);box-shadow:0 3px 4px rgba(0,0,0,.45)}
.ring::after{content:"";position:absolute;left:1px;top:28px;width:12px;height:12px;border-radius:50%;background:#3a2f22;box-shadow:inset 0 2px 3px #000}
.clip{position:absolute;top:30px;right:34px;transform:rotate(14deg);z-index:6;filter:drop-shadow(2px 3px 2px rgba(0,0,0,.3));pointer-events:none}
.wrap{padding:6px 30px 0 calc(var(--m) + 22px)}
.head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
h1{margin:0;font-size:42px;line-height:1.1;color:var(--pen);transform:rotate(-1.5deg);text-shadow:1px 1px 0 rgba(43,79,168,.15)}
.sub{margin:2px 0 0;opacity:.75;font-size:17px}
.squig{display:block;margin-top:2px}
.tools{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:18px 0 6px}
.search{flex:1;min-width:210px;display:flex;align-items:center;gap:10px;padding:6px 16px;background:rgba(255,255,255,.75);border:2.5px solid var(--pen);border-radius:255px 14px 225px 14px/14px 225px 14px 255px}
.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:19px var(--hand);color:var(--ink);padding:5px 0}
.btn,label.chip{display:inline-flex;align-items:center;gap:8px;font:17px var(--hand);color:var(--ink);cursor:pointer;padding:7px 16px;background:rgba(255,255,255,.8);border:2.5px solid var(--ink);border-radius:15px 255px 15px 225px/225px 15px 255px 15px;transition:transform .12s,box-shadow .12s}
.btn:hover,label.chip:hover{transform:rotate(-2deg) translateY(-2px);box-shadow:3px 4px 0 rgba(38,50,74,.25)}
.btn.y{background:#fff176}
label.chip input{accent-color:var(--pen);width:18px;height:18px}
#info{display:inline;font-size:19px;background:linear-gradient(transparent 58%,#ffe66d 58% 92%,transparent 92%);padding:0 6px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(245px,1fr));gap:38px 26px;padding:34px 0 10px}
.note{--bg:#fff2a8;--r:0deg;position:relative;display:block;color:var(--ink);text-decoration:none;padding:28px 18px 18px;min-height:158px;background:var(--bg);transform:rotate(var(--r));transition:transform .15s,box-shadow .15s;box-shadow:0 1px 1px rgba(0,0,0,.18),0 12px 18px -8px rgba(0,0,0,.4);animation:drop .45s cubic-bezier(.2,.9,.3,1.2) both}
.note::after{content:"";position:absolute;right:0;bottom:0;width:28px;height:28px;background:linear-gradient(315deg,var(--paper) 0 50%,rgba(0,0,0,.2) 50%);box-shadow:-2px -2px 3px rgba(0,0,0,.1)}
.note:hover{transform:rotate(0) translateY(-7px) scale(1.035);z-index:4;box-shadow:0 2px 2px rgba(0,0,0,.2),0 22px 28px -10px rgba(0,0,0,.5)}
.note .pin{position:absolute;top:-16px;left:50%;margin-left:-12px;z-index:3;filter:drop-shadow(1px 3px 2px rgba(0,0,0,.35))}
.note .tape{position:absolute;top:-13px;left:50%;width:92px;height:26px;margin-left:-46px;transform:rotate(-3deg);background:rgba(255,248,190,.7);box-shadow:0 1px 3px rgba(0,0,0,.25);border-left:3px dotted rgba(0,0,0,.08);border-right:3px dotted rgba(0,0,0,.08)}
.note .go{position:absolute;right:12px;top:14px;opacity:.3;transition:opacity .15s,transform .15s}
.note:hover .go{opacity:1;transform:translate(2px,-2px)}
.row{display:flex;gap:12px;align-items:center}
.av{flex:none;width:44px;height:44px;display:grid;place-items:center;font:700 23px var(--hand);color:var(--pen);border:2.5px solid var(--pen);background:rgba(255,255,255,.55);border-radius:52% 48% 55% 45%/48% 55% 45% 52%;transform:rotate(-6deg)}
.ttl{min-width:0;padding-right:20px}
.t{font-size:21px;font-weight:700;line-height:1.15;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.a{font:12.5px var(--mono);opacity:.72;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tags{display:flex;flex-wrap:wrap;gap:7px;margin-top:14px;align-items:center}
.tag{font:12px var(--mono);padding:1px 7px;border:1.5px dashed rgba(38,50,74,.5);border-radius:4px;background:rgba(255,255,255,.4)}
.stamp{font:700 13px var(--mono);padding:0 7px;border:3px double currentColor;border-radius:6px;transform:rotate(-4deg);color:#1f8f55}
.stamp.warn{color:#b87400}.stamp.bad{color:#c62f3d}
.note.off{--bg:#e4e1d8!important;opacity:.72}
.note.off::before{content:"OFFLINE";position:absolute;right:12px;top:50%;z-index:2;font:800 22px var(--mono);letter-spacing:2px;color:var(--red);border:3px solid var(--red);padding:0 8px;border-radius:4px;transform:rotate(-14deg);opacity:.8}
.empty{padding:30px 0;font-size:22px;opacity:.8;display:flex;align-items:center;gap:16px}
@keyframes drop{from{opacity:0;transform:translateY(-26px) rotate(calc(var(--r) * 3))}}
.foot{padding:0 30px 0 calc(var(--m) + 22px);opacity:.55;font-size:14px}
#login{max-width:370px;margin:14vh auto 0}
.lnote{position:relative;padding:34px 24px 24px;background:#fff2a8;transform:rotate(-1.5deg);box-shadow:0 1px 1px rgba(0,0,0,.2),0 20px 34px -10px rgba(0,0,0,.55)}
.lnote h2{margin:0 0 4px;font-size:28px;color:var(--pen)}
.lnote input{width:100%;margin:12px 0 6px;padding:9px 4px;border:0;border-bottom:2.5px solid var(--ink);outline:0;background:transparent;font:20px var(--hand);color:var(--ink)}
#err{min-height:22px;color:var(--red);font-size:15px;margin-bottom:8px}
@media(max-width:640px){:root{--m:34px}body{padding:26px 8px 50px}h1{font-size:31px}.wrap{padding-right:16px}.grid{gap:34px 18px;grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}.clip{right:8px}}
@media(prefers-reduced-motion:reduce){.note{animation:none}}
</style>
</head>
<body>
<div id="login" class="hide">
<div class="lnote">
<span class="tape" style="position:absolute;top:-13px;left:50%;width:92px;height:26px;margin-left:-46px;transform:rotate(3deg);background:rgba(255,255,255,.6);box-shadow:0 1px 3px rgba(0,0,0,.25)"></span>
<h2>Bitte Passwort</h2>
<div style="opacity:.7">hAI.WebPortal ist abgeschlossen.</div>
<input id="pw" type="password" placeholder="Passwort ..." autocomplete="current-password">
<div id="err"></div>
<button id="go" class="btn y">Anmelden</button>
</div>
</div>
<div id="app" class="sheet hide">
<div class="rings" id="rings"></div>
<svg class="clip" viewBox="0 0 40 90" width="34" height="76"><path d="M12 62 V20 a8 8 0 0 1 16 0 V70 a12 12 0 0 1 -24 0 V28" fill="none" stroke="#9aa3b2" stroke-width="3.5" stroke-linecap="round"/></svg>
<div class="wrap">
<div class="head">
<svg viewBox="0 0 56 56" width="62" height="62" fill="none" stroke="#2b4fa8" stroke-width="2.6" stroke-linecap="round"><circle cx="28" cy="30" r="18"/><ellipse cx="28" cy="30" rx="8" ry="18"/><path d="M10 30H46M13 21H43M13 39H43"/><path d="M46 8l2 5M52 12l-5 2M50 4l-1 3" stroke="#d64545"/></svg>
<div>
<h1>hAI.WebPortal</h1>
<svg class="squig" viewBox="0 0 300 14" width="280" height="14" preserveAspectRatio="none"><path d="M2 8 C20 0 30 14 50 7 S90 1 110 8 S150 14 175 6 S230 2 298 9" stroke="#d64545" stroke-width="3" fill="none" stroke-linecap="round"/></svg>
<p class="sub">Alle Webseiten im LAN auf einem Zettel</p>
</div>
</div>
<div class="tools">
<div class="search"><svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="#2b4fa8" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="7.5"/><path d="M18 18l7 7"/></svg><input id="q" type="search" placeholder="Suchen: Titel, IP, Port, Server (Taste /)"></div>
<label class="chip"><input id="off" type="checkbox"> Offline zeigen</label>
<button id="re" class="btn y">Neu prüfen</button>
<button id="out" class="btn">Abmelden</button>
</div>
<div><span id="info"></span></div>
<div id="empty" class="empty hide"><svg viewBox="0 0 70 50" width="70" height="50" fill="none" stroke="#d64545" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 40 C20 40 40 30 56 10 M42 8 L57 9 L53 24"/></svg><div>Noch keine Zettel. Starte im Hauptportal einen Scan oder drücke auf Neu prüfen.</div></div>
<div id="grid" class="grid"></div>
</div>
<div class="foot">hAI.LANWIZARD · Web-Portal · Zettel werden nach jedem Scan neu geprüft</div>
</div>
<script>
var TK='wp-token',tok=sessionStorage.getItem(TK)||'',items=[],busy=false,timer=null;
var BG=['#fff2a8','#ffd6e0','#cfeeff','#d8f5c2','#ffe0b8','#e4d7ff'];
var PINC={ok:'#2fa86a',warn:'#e0a020',bad:'#8a8f99'};
function $(i){return document.getElementById(i);}
function hash(s){var h=0;for(var i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))>>>0;}return h;}
function rings(){var r=$('rings');if(!r)return;var n=Math.max(6,Math.floor(r.clientWidth/40));r.textContent='';for(var i=0;i<n;i++){var s=document.createElement('span');s.className='ring';r.appendChild(s);}}
function pinSvg(c){return '<svg class="pin" viewBox="0 0 24 32" width="24" height="32"><ellipse cx="13" cy="29" rx="5" ry="1.6" fill="rgba(0,0,0,.25)"/><path d="M12 27 L12 16" stroke="#777" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="9" r="8" fill="'+c+'"/><circle cx="9" cy="6" r="2.6" fill="rgba(255,255,255,.6)"/></svg>';}
var GO='<svg class="go" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#26324a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19 C9 14 13 10 18 6 M11 6 L18 6 L18 13"/></svg>';
function showLogin(){$('app').classList.add('hide');$('login').classList.remove('hide');}
function showApp(){$('login').classList.add('hide');$('app').classList.remove('hide');rings();load();}
function api(p,o){o=o||{};o.headers=o.headers||{};if(tok)o.headers['Authorization']='Bearer '+tok;return fetch(p,o).then(function(r){if(r.status===401){showLogin();throw new Error('auth');}return r.json().then(function(j){if(!r.ok)throw new Error(j.error||r.status);return j;});});}
function mk(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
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
  var h=hash(title+x.ip+x.port);
  var cls=x.alive?(x.http_status<400?'ok':'warn'):'bad';
  var a=mk('a','note'+(x.alive?'':' off'));
  a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';
  a.style.setProperty('--bg',BG[h%6]);
  a.style.setProperty('--r',(((h>>3)%50)-25)/10+'deg');
  a.style.animationDelay=Math.min(shown*40,800)+'ms';
  var deco=mk('span');
  if(h%3===0){deco.className='tape';}else{deco.innerHTML=pinSvg(PINC[cls]);}
  a.appendChild(deco);
  var go=mk('span');go.innerHTML=GO;a.appendChild(go);
  var row=mk('div','row');
  row.appendChild(mk('div','av',title.charAt(0).toUpperCase()));
  var tt=mk('div','ttl');
  tt.appendChild(mk('div','t',title));
  tt.appendChild(mk('div','a',x.ip+':'+x.port+(x.host_name?' · '+x.host_name:'')));
  row.appendChild(tt);a.appendChild(row);
  var tg=mk('div','tags');
  tg.appendChild(mk('span','stamp '+(cls==='ok'?'':cls),x.alive?String(x.http_status):'---'));
  tg.appendChild(mk('span','tag',x.scheme));
  if(x.alive&&x.response_ms!=null)tg.appendChild(mk('span','tag',x.response_ms+' ms'));
  if(x.server)tg.appendChild(mk('span','tag',x.server));
  a.appendChild(tg);g.appendChild(a);shown++;
 });
 $('empty').classList.toggle('hide',shown>0);
 $('info').textContent=shown+' Zettel · '+on+' online von '+items.length+(busy?' · Prüfung läuft ...':'');
}
function load(){api('/api/web/services').then(function(j){items=j.items;busy=j.verifying;render();clearTimeout(timer);timer=setTimeout(load,busy?3000:30000);}).catch(function(){});}
$('q').addEventListener('input',render);
$('off').addEventListener('change',render);
$('re').addEventListener('click',function(){api('/api/web/verify',{method:'POST'}).then(function(){busy=true;render();setTimeout(load,1500);}).catch(function(){});});
$('out').addEventListener('click',function(){api('/api/auth/logout',{method:'POST'}).catch(function(){}).then(function(){tok='';sessionStorage.removeItem(TK);showLogin();});});
function login(){fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:$('pw').value})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Fehler');return j;});}).then(function(j){tok=j.token;sessionStorage.setItem(TK,tok);$('pw').value='';$('err').textContent='';showApp();}).catch(function(e){$('err').textContent=e.message;});}
$('go').addEventListener('click',login);
$('pw').addEventListener('keydown',function(e){if(e.key==='Enter')login();});
window.addEventListener('resize',rings);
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
