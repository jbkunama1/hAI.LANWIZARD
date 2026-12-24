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
<html lang="de" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b1020">
<title>hAI.WebPortal</title>
<style>
:root{--bg1:#0a0f1f;--bg2:#1a1140;--glass:rgba(255,255,255,.08);--gb:rgba(255,255,255,.16);--hi:rgba(255,255,255,.28);--txt:#eef2ff;--mut:rgba(238,242,255,.62);--ok:#34d399;--warn:#fbbf24;--bad:#fb7185;--acc:#7c9cff;--blob:.55;--font:system-ui,-apple-system,'Segoe UI',Roboto,Inter,sans-serif;--mono:ui-monospace,'SF Mono',Menlo,Consolas,monospace}
[data-theme=light]{--bg1:#e9effd;--bg2:#f7e9ff;--glass:rgba(255,255,255,.55);--gb:rgba(255,255,255,.85);--hi:rgba(255,255,255,.95);--txt:#161d36;--mut:rgba(22,29,54,.6);--ok:#0f9d6a;--warn:#b7791f;--bad:#d6334f;--blob:.38}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{background:var(--bg1)}
body{margin:0;min-height:100vh;color:var(--txt);font:15px/1.4 var(--font);-webkit-font-smoothing:antialiased}
.hide{display:none!important}
.bg{position:fixed;inset:0;z-index:-1;overflow:hidden;background:linear-gradient(160deg,var(--bg1),var(--bg2))}
.bg i{position:absolute;border-radius:50%;filter:blur(70px);opacity:var(--blob);animation:float 24s ease-in-out infinite alternate}
.bg i:nth-child(1){width:60vmax;height:60vmax;left:-20vmax;top:-22vmax;background:#6d5cff}
.bg i:nth-child(2){width:52vmax;height:52vmax;right:-22vmax;top:12vmax;background:#18c6d8;animation-delay:-8s}
.bg i:nth-child(3){width:54vmax;height:54vmax;left:8vmax;bottom:-28vmax;background:#ff5fa2;animation-delay:-15s}
@keyframes float{to{transform:translate(6vmax,-4vmax) scale(1.12)}}
.glass{background:var(--glass);border:1px solid var(--gb);backdrop-filter:blur(18px) saturate(170%);-webkit-backdrop-filter:blur(18px) saturate(170%);box-shadow:0 10px 34px rgba(0,0,0,.22),inset 0 1px 0 var(--hi)}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.glass{background:rgba(32,36,66,.92)}[data-theme=light] .glass{background:rgba(255,255,255,.93)}}
.app{max-width:1240px;margin:0 auto;padding:calc(14px + env(safe-area-inset-top)) 14px calc(110px + env(safe-area-inset-bottom))}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
.brand{display:flex;align-items:center;gap:12px;min-width:0}
.logo{flex:none;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#7c5cff,#18c6d8);box-shadow:0 6px 18px rgba(124,92,255,.45)}
h1{margin:0;font-size:22px;letter-spacing:-.3px;line-height:1.1}
.brand small{color:var(--mut);font-size:12.5px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.acts{display:flex;gap:8px}
.ibtn{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:var(--txt);cursor:pointer;padding:0;font:inherit;transition:transform .15s}
.ibtn:active{transform:scale(.92)}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.bar{position:sticky;top:calc(8px + env(safe-area-inset-top));z-index:10;display:flex;align-items:center;gap:10px;height:50px;padding:0 16px;border-radius:25px;color:var(--mut)}
.bar input{flex:1;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--txt);font:16px var(--font)}
.bar input::placeholder{color:var(--mut)}
.seg{display:flex;gap:8px;margin:14px 0 16px;overflow-x:auto;scrollbar-width:none}
.seg::-webkit-scrollbar{display:none}
.seg button{flex:none;display:flex;align-items:center;gap:8px;padding:9px 16px;border-radius:999px;border:1px solid var(--gb);background:var(--glass);color:var(--txt);font:600 14px var(--font);cursor:pointer;transition:background .15s,transform .15s}
.seg button b{font-weight:600;font-size:12px;padding:1px 8px;border-radius:999px;background:rgba(127,127,160,.25)}
.seg button.on{background:linear-gradient(135deg,#7c5cff,#18a9d8);border-color:transparent;color:#fff;box-shadow:0 6px 18px rgba(80,110,255,.4)}
.seg button.on b{background:rgba(255,255,255,.25)}
.grid{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:620px){.grid{grid-template-columns:repeat(2,1fr);gap:14px}.app{padding-left:22px;padding-right:22px}h1{font-size:26px}}
@media(min-width:960px){.grid{grid-template-columns:repeat(3,1fr)}}
@media(min-width:1240px){.grid{grid-template-columns:repeat(4,1fr)}}
.card{position:relative;display:flex;gap:14px;align-items:center;padding:14px;border-radius:22px;color:var(--txt);text-decoration:none;transition:transform .18s,border-color .18s,box-shadow .18s;animation:rise .45s cubic-bezier(.2,.8,.2,1) both}
.card:active{transform:scale(.98)}
@media(hover:hover){.card:hover{transform:translateY(-4px);border-color:var(--acc);box-shadow:0 18px 44px rgba(0,0,0,.3),0 0 0 1px var(--acc),inset 0 1px 0 var(--hi)}}
@keyframes rise{from{opacity:0;transform:translateY(14px) scale(.98)}}
.ico{flex:none;width:52px;height:52px;border-radius:16px;display:grid;place-items:center;font:700 22px var(--font);color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.3);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 6px 16px rgba(0,0,0,.25)}
.body{min-width:0;flex:1}
.t{font-weight:650;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.a{font:12px var(--mono);color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
.pill{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:2px 9px;border-radius:999px;font:600 11.5px var(--font);background:rgba(127,127,160,.18);color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill.ok{color:var(--ok);background:rgba(52,211,153,.14)}.pill.warn{color:var(--warn);background:rgba(251,191,36,.14)}.pill.bad{color:var(--bad);background:rgba(251,113,133,.14)}
.dot{width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}
.pill.ok .dot{animation:pulse 2s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(52,211,153,.6)}70%,100%{box-shadow:0 0 0 7px rgba(52,211,153,0)}}
.ext{flex:none;color:var(--mut);opacity:.6;transition:transform .18s,opacity .18s}
@media(hover:hover){.card:hover .ext{opacity:1;transform:translate(2px,-2px)}}
.card.off{opacity:.55}
.card.sk{height:108px;animation:none;background:linear-gradient(100deg,var(--glass) 30%,var(--gb) 50%,var(--glass) 70%);background-size:220% 100%;animation:shine 1.4s linear infinite}
@keyframes shine{to{background-position:-220% 0}}
.empty{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:38px 22px;border-radius:24px;color:var(--mut)}
.empty svg{width:44px;height:44px;stroke:var(--acc)}
.fab{position:fixed;right:max(18px,env(safe-area-inset-right));bottom:calc(18px + env(safe-area-inset-bottom));z-index:20;width:58px;height:58px;border:0;border-radius:50%;display:grid;place-items:center;color:#fff;cursor:pointer;background:linear-gradient(135deg,#7c5cff,#18c6d8);box-shadow:0 10px 28px rgba(80,100,255,.55),inset 0 1px 0 rgba(255,255,255,.4);transition:transform .15s}
.fab:active{transform:scale(.9)}
.fab svg{width:24px;height:24px}
.fab.spin svg{animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
#login{min-height:100vh;display:grid;place-items:center;padding:20px}
.lg{width:100%;max-width:380px;padding:30px 24px;border-radius:28px;text-align:center}
.lg .logo{margin:0 auto 14px;width:58px;height:58px;border-radius:18px}
.lg h2{margin:0;font-size:24px}
.lg p{margin:4px 0 18px;color:var(--mut)}
.lg input{width:100%;height:50px;padding:0 18px;border-radius:25px;border:1px solid var(--gb);background:var(--glass);color:var(--txt);font:16px var(--font);outline:0}
.lg input:focus{border-color:var(--acc)}
.primary{width:100%;height:50px;margin-top:12px;border:0;border-radius:25px;color:#fff;font:700 16px var(--font);cursor:pointer;background:linear-gradient(135deg,#7c5cff,#18a9d8);box-shadow:0 10px 26px rgba(80,110,255,.45)}
#err{min-height:20px;margin-top:8px;color:var(--bad);font-size:13.5px}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="bg"><i></i><i></i><i></i></div>
<main id="login" class="hide">
<div class="lg glass">
<div class="logo"><svg class="i" viewBox="0 0 24 24" style="width:28px;height:28px"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg></div>
<h2>hAI.WebPortal</h2>
<p>Bitte anmelden</p>
<input id="pw" type="password" placeholder="Passwort" autocomplete="current-password">
<div id="err"></div>
<button id="go" class="primary">Anmelden</button>
</div>
</main>
<div id="app" class="app hide">
<header class="top">
<div class="brand"><div class="logo"><svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg></div><div><h1>WebPortal</h1><small id="sub">lade ...</small></div></div>
<div class="acts">
<button id="th" class="ibtn glass" aria-label="Design wechseln"><svg class="i" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg></button>
<button id="out" class="ibtn glass" aria-label="Abmelden"><svg class="i" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg></button>
</div>
</header>
<div class="bar glass"><svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" type="search" placeholder="Dienst, IP oder Port suchen" autocomplete="off"></div>
<nav class="seg" id="seg">
<button data-f="all" class="on">Alle <b id="c-all">0</b></button>
<button data-f="on">Online <b id="c-on">0</b></button>
<button data-f="off">Offline <b id="c-off">0</b></button>
</nav>
<div id="empty" class="empty glass hide"><svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg><b>Keine Webdienste gefunden</b><span>Starte im Hauptportal einen Scan oder tippe auf Neu prüfen.</span></div>
<div id="grid" class="grid"></div>
<button id="re" class="fab" aria-label="Neu prüfen"><svg class="i" viewBox="0 0 24 24"><path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/></svg></button>
</div>
<script>
var TK='wp-token',tok=sessionStorage.getItem(TK)||'',items=[],busy=false,timer=null,loaded=false,flt='all';
var EXT='<svg class="i" viewBox="0 0 24 24"><path d="M7 17L17 7M8 7h9v9"/></svg>';
var MOON='<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>';
var SUN='<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
function $(i){return document.getElementById(i);}
function mk(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function hash(s){var h=0;for(var i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))>>>0;}return h;}
function theme(t){document.documentElement.setAttribute('data-theme',t);localStorage.setItem('wp-theme',t);$('th').firstChild.innerHTML=(t==='dark'?MOON:SUN);var m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',t==='dark'?'#0a0f1f':'#e9effd');}
var st=localStorage.getItem('wp-theme');if(!st){st=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches)?'light':'dark';}
theme(st);
$('th').addEventListener('click',function(){theme(document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark');});
function showLogin(){$('app').classList.add('hide');$('login').classList.remove('hide');}
function showApp(){$('login').classList.add('hide');$('app').classList.remove('hide');skeleton();load();}
function api(p,o){o=o||{};o.headers=o.headers||{};if(tok)o.headers['Authorization']='Bearer '+tok;return fetch(p,o).then(function(r){if(r.status===401){showLogin();throw new Error('auth');}return r.json().then(function(j){if(!r.ok)throw new Error(j.error||r.status);return j;});});}
function skeleton(){var g=$('grid');g.textContent='';for(var i=0;i<6;i++){g.appendChild(mk('div','card glass sk'));}}
function render(){
 var q=$('q').value.toLowerCase().trim(),g=$('grid');g.textContent='';
 var on=0,off=0,last='';
 items.forEach(function(x){if(x.alive)on++;else off++;if(x.last_checked>last)last=x.last_checked;});
 $('c-all').textContent=items.length;$('c-on').textContent=on;$('c-off').textContent=off;
 var shown=0;
 items.forEach(function(x){
  if(flt==='on'&&!x.alive)return;
  if(flt==='off'&&x.alive)return;
  var title=x.title||x.host_name||(x.ip+':'+x.port);
  var hay=(title+' '+x.ip+':'+x.port+' '+x.host_name+' '+x.server+' '+x.url).toLowerCase();
  if(q&&hay.indexOf(q)<0)return;
  if(x.url.indexOf('http://')!==0&&x.url.indexOf('https://')!==0)return;
  var cls=x.alive?(x.http_status<400?'ok':'warn'):'bad';
  var a=mk('a','card glass'+(x.alive?'':' off'));
  a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';
  a.style.animationDelay=Math.min(shown*35,500)+'ms';
  var hu=hash(title+x.ip)%360;
  var ico=mk('div','ico',title.charAt(0).toUpperCase());
  ico.style.background='linear-gradient(135deg,hsl('+hu+',85%,62%),hsl('+((hu+50)%360)+',80%,46%))';
  a.appendChild(ico);
  var body=mk('div','body');
  body.appendChild(mk('div','t',title));
  body.appendChild(mk('div','a',x.ip+':'+x.port+(x.host_name?' · '+x.host_name:'')));
  var pl=mk('div','pills');
  var sp=mk('span','pill '+cls);sp.appendChild(mk('i','dot'));sp.appendChild(document.createTextNode(x.alive?String(x.http_status):'offline'));pl.appendChild(sp);
  pl.appendChild(mk('span','pill',x.scheme));
  if(x.alive&&x.response_ms!=null)pl.appendChild(mk('span','pill',x.response_ms+' ms'));
  if(x.server)pl.appendChild(mk('span','pill',x.server));
  body.appendChild(pl);a.appendChild(body);
  var ex=mk('span','ext');ex.innerHTML=EXT;a.appendChild(ex);
  g.appendChild(a);shown++;
 });
 $('empty').classList.toggle('hide',shown>0);
 var t='';if(last){try{t=' · geprüft '+new Date(last).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});}catch(e){}}
 $('sub').textContent=items.length+' Dienste · '+on+' online'+t+(busy?' · prüfe ...':'');
 $('re').classList.toggle('spin',busy);
}
function load(){api('/api/web/services').then(function(j){items=j.items;busy=j.verifying;loaded=true;render();clearTimeout(timer);timer=setTimeout(load,busy?3000:30000);}).catch(function(){});}
$('q').addEventListener('input',function(){if(loaded)render();});
[].forEach.call(document.querySelectorAll('#seg button'),function(b){b.addEventListener('click',function(){flt=b.getAttribute('data-f');[].forEach.call(document.querySelectorAll('#seg button'),function(x){x.classList.toggle('on',x===b);});if(loaded)render();});});
$('re').addEventListener('click',function(){api('/api/web/verify',{method:'POST'}).then(function(){busy=true;render();setTimeout(load,1500);}).catch(function(){});});
$('out').addEventListener('click',function(){api('/api/auth/logout',{method:'POST'}).catch(function(){}).then(function(){tok='';sessionStorage.removeItem(TK);loaded=false;showLogin();});});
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
