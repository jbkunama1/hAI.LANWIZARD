# 🧙 hAI.LANWIZARD

[![Buy me a coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/highfish)

[![GHCR Build](https://img.shields.io/github/actions/workflow/status/jbkunama1/hAI.LANWIZARD/docker-ghcr.yml?branch=main&label=GHCR%20Build&logo=github&style=flat-square)](https://github.com/jbkunama1/hAI.LANWIZARD/actions/workflows/docker-ghcr.yml)
[![GHCR](https://img.shields.io/badge/GHCR-ghcr.io%2Fjbkunama1%2Fhai.lanwizard-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/jbkunama1/hAI.LANWIZARD/pkgs/container/hai.lanwizard)
[![GitHub Stars](https://img.shields.io/github/stars/jbkunama1/hAI.LANWIZARD?style=flat-square&logo=github)](https://github.com/jbkunama1/hAI.LANWIZARD/stargazers)
[![GitHub Issues](https://img.shields.io/github/issues/jbkunama1/hAI.LANWIZARD?style=flat-square)](https://github.com/jbkunama1/hAI.LANWIZARD/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](#-lizenz)

![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-Vite-61DAFB?style=flat-square&logo=react&logoColor=black)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)
![Portainer](https://img.shields.io/badge/Portainer-Stack-13BEF9?style=flat-square&logo=portainer&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-16%20Tools-8A2BE2?style=flat-square)
![Telegram](https://img.shields.io/badge/Telegram-Bot-26A5E4?style=flat-square&logo=telegram&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-%2Fmetrics-E6522C?style=flat-square&logo=prometheus&logoColor=white)
![Themes](https://img.shields.io/badge/Themes-4%20Paletten%20%C3%97%20Hell%2FDunkel-8bb5ff?style=flat-square)
![Web-Portal](https://img.shields.io/badge/Web--Portal-Port%208089-7c5cff?style=flat-square)
![Platforms](https://img.shields.io/badge/Platforms-amd64%20%7C%20arm64-555555?style=flat-square)

> **Ein Container, eine Oberfläche:** LAN-Kartenportal, Port-Scanner (aus [hAI.LANSCAN](https://github.com/jbkunama1/hAI.LANSCAN)), Host-Discovery, Geräteüberwachung mit Verlauf, Netzwerk-Werkzeuge, MCP-Server, Telegram-Bot und ein eigenes Web-Portal für alle Webdienste im LAN.

Hinweis: Der Repository-Name und der Seitenkopf der Oberfläche heißen teilweise noch hAI.LANPortal.

---

## ✨ Funktionen

| | Bereich | Inhalt |
| :-: | :--- | :--- |
| 🗂️ | **Portal** | Gruppierte Dienst-Karten in sieben Ansichten (Karten, Grid, Kacheln, Liste, Kompakt, 3 Zeilen, Bento), Favoriten, Suche, Icons, Notizen, JSON-Backup und Restore. Neue Scan-Funde erscheinen als Vorschläge und lassen sich mit einem Klick übernehmen oder ignorieren. |
| 🪟 | **Web-Portal** | Eigene Seite auf Port 8089 (intern 3089) nur für Dienste, die im Browser laufen. Jeder Scan-Fund wird zusätzlich per HTTP(S) geprüft und mit dem Tag `web` gespeichert. Glas-Design, mobile first, Suche, Filter Alle / Online / Offline, Hell und Dunkel. Siehe [Web-Portal](#-web-portal). |
| 🔍 | **Scanner** | TCP- und HTTP(S)-Scan, Portbereiche werden nie gekürzt, Archiv nicht mehr erreichbarer Dienste, CSV-Export. Scan-Profile (Name, Ziel, Ports), Laufzeit und Restzeitschätzung während eines Scans. |
| 📡 | **Discovery** | Host-Erkennung per TCP-Probe und ARP. |
| 🖥️ | **Geräte** | Bestand mit Typ, Label, „bekannt“ und „Alarm“. Online-Monitor (Standard alle 120 s) mit Verlauf (Standard 168 h), MAC und Hersteller-Hinweis (kleine eingebaute Tabelle). Ansicht als Tabelle oder Karten. |
| 🧰 | **Werkzeuge** | DNS-Lookup, Subnetz-Rechner, TCP-Ping, ICMP-Ping, Traceroute, Export als CSV und JSON. |
| 🤖 | **MCP** | 16 Tools über `/mcp`, siehe [INTEGRATIONS.md](INTEGRATIONS.md). |
| 💬 | **Telegram** | Menü, Tagesbericht, Alarme (neues Gerät, Gerät offline oder wieder online), Befehle für Scan, Geräte, Verlauf, Ping, Traceroute. |
| 📊 | **Metriken** | Prometheus-Endpunkt `/metrics` (Gauges für Hosts, Dienste, letzten Monitor-Lauf). |
| 🎨 | **Oberfläche** | Vier Paletten (Ocean, Forest, Sunset, Violet) in Dunkel und Hell, mobile Navigation. Tastenkürzel: `/` Suche, `R` Neuladen, `T` Theme. |

Beim ersten Start werden bekannte Demo-Daten einmalig entfernt. Echte Scan-Ergebnisse bleiben erhalten.

---

## 🪟 Web-Portal

Eine zweite, eigenständige Übersichtsseite im selben Container. Sie zeigt nur Dienste, die du im Browser öffnen kannst, also keine reinen Hosts und keine Dienste wie SSH, DNS, SMB, MQTT oder Datenbanken.

- **Aufruf:** `http://<host>:8089/` (Host-Port über `WEBPORTAL_HOST_PORT`, im Container `3089`).
- **Prüfung:** Nach jedem fertigen Scan und danach alle 15 Minuten schickt das Portal an jeden aktiven Scan-Fund (außer den genannten Nicht-Web-Diensten) einen echten HTTP(S)-GET. Es speichert Titel, Statuscode, Server-Header, Content-Type und Antwortzeit. Während ein Scan läuft, pausiert die Prüfung. Mit dem Button „Neu prüfen“ startest du sie sofort.
- **Tag:** Bestätigte Funde stehen mit `tag = 'web'` in der Tabelle `web_services`. Antwortet ein Dienst nicht mehr, wird er mit `alive = 0` markiert und als Offline angezeigt.
- **Anzeige:** Karten mit Verlaufs-Kachel, Titel, IP:Port, Statuscode, Schema, Antwortzeit und Server. Ein Klick öffnet den Dienst in einem neuen Tab. Es gibt eine Suche (Titel, IP, Port, Server, Taste `/`), die Filter Alle / Online / Offline mit Zählern, einen Hell/Dunkel-Umschalter und einen schwebenden Neu-prüfen-Button.
- **Design:** Glas-Optik (Weichzeichner, Lichtkante, schwebende Farbverläufe), mobile first mit 1 bis 4 Spalten, ohne externe Schriften oder Bilder.
- **Zugriff:** Es gilt dasselbe `ADMIN_PASSWORD` wie im Hauptportal. Nach 5 Fehlversuchen pro IP sperrt die Anmeldung 15 Minuten. `ALLOWED_NETWORKS` und `TRUSTED_HOSTS` gelten auch hier. Ohne `ADMIN_PASSWORD` ist die Seite offen.
- **Abschalten:** `WEBPORTAL_PORT=0` deaktiviert das Web-Portal.

---

## 🧩 Architektur

```mermaid
flowchart LR
    Browser[🌐 Browser / Mobile] -->|HTTP :8088| App
    Browser -->|HTTP :8089| WP
    Client[🤖 MCP-Client] -->|/mcp + Bearer| App
    Prom[📊 Prometheus] -->|/metrics| App
    TG[💬 Telegram] <-->|Long Polling| App
    subgraph Container[🐳 hai-lanportal]
        App[Express + React/Vite :3000]
        WP[webportal.ts<br/>Web-Portal :3089]
        Ext[extras.ts<br/>Monitor, Werkzeuge]
        DB[(SQLite<br/>/data/lanportal.db)]
        App --- Ext
        App --- DB
        Ext --- DB
        WP --- DB
    end
    App -->|TCP, ARP, Ping, Traceroute| LAN[🏠 LAN<br/>ALLOWED_NETWORKS]
    WP -->|HTTP GET Prüfung| LAN
```

Der externe Standardport des Hauptportals ist `3088` (im Diagramm als `:8088` nur vereinfacht). Maßgeblich ist `LANPORTAL_PORT`.

---

## 🚀 Schnellstart (fertiges Image)

`docker-compose.yml` zieht das Image `ghcr.io/jbkunama1/hai.lanwizard` (Standard-Tag `latest`) und baut nichts lokal.

```bash
cp .env.example .env
docker network create highfishnetwork || true
docker compose pull
docker compose up -d
```

Aufruf Hauptportal: `http://<host>:3088/` (Port über `LANPORTAL_PORT`, ersatzweise `LANSCAN_PORT`).
Aufruf Web-Portal: `http://<host>:8089/` (Port über `WEBPORTAL_HOST_PORT`).

### Portainer

1. Stack mit dem Inhalt von `docker-compose.yml` anlegen (Web-Editor oder Git).
2. Umgebungsvariablen setzen (siehe unten).
3. Aktualisieren mit „Re-pull image and redeploy“.

Ist das GHCR-Paket privat, hinterlegst du unter Registries `ghcr.io` mit einem GitHub-Token (`read:packages`).

### Image und Tags

Das Image baut der Workflow unter `.github/workflows` bei jedem Push. Er prüft Lint, Build und einen Container-Smoke-Test und veröffentlicht danach ein Multi-Arch-Image (`amd64`, `arm64`).

| Tag | Bedeutung |
| :--- | :--- |
| `latest` | Stand von `main` |
| `main` | Branch-Stand |
| `sha-<kurz>` | Fester Stand, zum Beispiel für ein Rollback |

Über `LANPORTAL_VERSION` lässt sich ein Tag festlegen.

---

## 🔧 Konfiguration

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `LANPORTAL_PORT` | `3088` | Externer Port des Hauptportals (Container intern `3000`). Fällt auf `LANSCAN_PORT` zurück. |
| `WEBPORTAL_HOST_PORT` | `8089` | Externer Port des Web-Portals (Container intern `3089`). |
| `WEBPORTAL_PORT` | `3089` | Interner Port des Web-Portals im Container. `0` schaltet es ab. Darf nicht gleich `PORT` sein. |
| `LANPORTAL_VERSION` | `latest` | Image-Tag. |
| `ADMIN_PASSWORD` | leer | Passwort für beide Oberflächen. Leer bedeutet: kein Login, die App warnt im Log. Nur über Umgebungsvariable, nicht in der Oberfläche änderbar. |
| `ALLOWED_NETWORKS` | `192.168.178.0/24` | Erlaubte Zielnetze (CIDR, kommagetrennt). Gilt für Scans, Monitor, Werkzeuge und die Web-Portal-Prüfung. |
| `TRUSTED_HOSTS` | leer | Optionale Host-Header-Allowlist. |
| `MCP_TOKEN` | leer | Bearer-Token für MCP, Telegram und `/metrics`, mindestens 24 Zeichen. |
| `TELEGRAM_BOT_TOKEN` | leer | Bot-Token von BotFather. |
| `TELEGRAM_ADMIN_IDS` | leer | Numerische User-IDs, kommagetrennt. |
| `TELEGRAM_REPORT_TIME` | `08:00` | Uhrzeit des Tagesberichts. Bei verspätetem Start kommt der Bericht sofort. |
| `TELEGRAM_TIMEZONE` | `Europe/Berlin` | Zeitzone des Berichts. |
| `LANPORTAL_DB` | `/data/lanportal.db` | Pfad der SQLite-Datenbank im Container. |

Monitor-Intervall, Verlaufsdauer und Prüf-Ports stellst du im Tab Geräte ein. Sie liegen in der Datenbank.

---

## 🌐 Netzwerkmodus und Rechte

- **Bridge-Netz (Standard in `docker-compose.yml`)**: Der Container sieht nur Docker-Netze. Scans erreichen das LAN über Routing, aber ARP, MAC-Adressen und Hersteller fehlen. Die Oberfläche zeigt dann einen Umgebungs-Hinweis.
- **Echtes LAN sehen (optional, nicht getestet)**: `network_mode: host` verwenden (dann `ports` und `networks` entfernen, `PORT` auf den gewünschten Host-Port setzen, beim Web-Portal entspricht `WEBPORTAL_PORT` dann dem Host-Port) oder ein macvlan-Netz einrichten. Ein erster Versuch mit Host-Modus startete beim Besitzer nicht, die Ursache ist offen.
- **Traceroute** (UDP) braucht keine Zusatzrechte.
- **ICMP-Ping** braucht das Programm `ping` (im Image enthalten) und je nach Host das Recht `NET_RAW`. Die Compose-Datei setzt `cap_drop: [ALL]`. Wenn ICMP-Ping scheitert, `cap_add: [NET_RAW]` ergänzen. Der TCP-Ping funktioniert immer.
- Die HTTP(S)-Prüfung des Web-Portals braucht keine Zusatzrechte.

---

## 💾 Daten und Backup

Alles liegt im Volume `hai-lanportal-data` (`/data`). Sicherung:

```bash
docker stop hai-lanportal
mkdir -p backups
docker run --rm \
  -v hai-lanportal-data:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine:3.21 tar czf /backup/lanportal-data-$(date +%F).tgz -C /data .
```

> ⚠️ Niemals `docker compose down -v` ausführen: `-v` löscht das Volume.

Tabellen: `services`, `scans`, `observations`, `hosts`, `discovery_*`, `portal_*` sowie neu `devices`, `host_events`, `scan_profiles` und `web_services` (Web-Portal, mit Tag `web`). Alle werden additiv angelegt.

---

## 🛠️ Entwicklung

```bash
npm install
npm run dev      # Server mit Vite-Middleware auf http://localhost:3000
npm run lint     # tsc --noEmit
npm run build    # Frontend nach dist/
```

Das Server-Bundle entsteht im Dockerfile mit esbuild aus `start.ts`. `start.ts` lädt `server.ts` (das `integrations.ts`, `extras.ts` und `guards.ts` hineinzieht) und startet danach das Web-Portal aus `webportal.ts`. Neue Dateien im Projektroot müssen im Dockerfile in der `COPY`-Zeile des Builders stehen.

Im Entwicklungsmodus (`npm run dev`) läuft nur `server.ts`. Das Web-Portal startet dort nicht, weil es über `start.ts` eingebunden wird.

Lokaler Image-Build ohne GHCR: `docker build -t hai-lanportal:local .` und in `docker-compose.yml` vorübergehend `image` auf diesen Namen setzen.

### 📂 Dateistruktur

```
hAI.LANWIZARD/
├── docker-compose.yml        ← Stack, zieht das GHCR-Image
├── Dockerfile                ← Multi-Stage-Build (Node 22), Bundle aus start.ts
├── start.ts                  ← Einstieg: server.ts laden, Web-Portal starten
├── server.ts                 ← Express, SQLite, Portal-API, Scan, Auth
├── webportal.ts              ← Web-Portal (Port 3089): Prüfung, API, Glas-Seite
├── integrations.ts           ← MCP-Endpunkt und Telegram-Bot
├── extras.ts                 ← Geräte, Monitor, Werkzeuge, Metriken
├── guards.ts                 ← ALLOWED_NETWORKS, TRUSTED_HOSTS
├── src/                      ← React-Oberfläche (Vite)
├── docker-integration/       ← Option A: Flask-Weg für hAI.LANSCAN
├── .github/workflows/        ← Build, Test, GHCR-Push, Secret-Scan
├── INTEGRATIONS.md           ← MCP und Telegram
├── AI_MEMORY.md              ← Gedächtnis für KI-Assistenten
└── README.md
```

---

## 🔒 Sicherheit

- Alle SQL-Abfragen nutzen gebundene Parameter.
- Portal-Karten akzeptieren nur `http://` und `https://`. Gescannte Titel und Namen werden als Text gerendert. Das gilt auch für das Web-Portal, das Titel per `textContent` setzt und nur `http(s)`-Links anzeigt.
- Anmeldung: Vergleich des Passworts per SHA-256 mit konstanter Zeit, danach ein zufälliges Bearer-Token mit 8 Stunden Laufzeit, nur im Speicher des Servers. Das Hauptportal hat noch keine Sperre nach Fehlversuchen. Das Web-Portal sperrt nach 5 Fehlversuchen pro IP für 15 Minuten.
- Das Web-Portal setzt eine Content-Security-Policy ohne externe Quellen und lädt keine Fremdinhalte.
- Die HTTP(S)-Prüfung akzeptiert selbstsignierte Zertifikate (LAN-Dienste) und fragt nur Ziele aus `ALLOWED_NETWORKS` ab.
- Alle Ziele müssen in `ALLOWED_NETWORKS` liegen, auch bei Ping, TCP-Ping und Traceroute.
- Der Container läuft ohne Root (UID 10001), mit `no-new-privileges`.
- `MCP_TOKEN` gibt administrative Rechte über die Integrations-Routen. Nicht ins Internet exponieren, für Fernzugriff HTTPS oder VPN verwenden. Das gilt genauso für die Ports 3088 und 8089.
- Telegram überträgt abgefragte LAN-Namen, IPs, Ports und Titel an Telegram.

---

## 📋 Stand und Grenzen

Stand: 25.12.2026. Der Code wurde nicht in einer echten Umgebung getestet. Offen sind: Lauf von CI und Container-Start, MCP-Handshake mit einem echten Client, Telegram-Kommunikation, Monitor im echten LAN sowie das Web-Portal (Typprüfung, Start, HTTP-Prüfung, Darstellung auf echten Geräten).

Nicht umgesetzt: Sperre nach Fehlversuchen beim Login des Hauptportals, Notizen pro Gerät, globale Zeitleiste, Tailscale-Peers, InfluxDB-Export, Befehlspalette, vollständige Hersteller-Datenbank (OUI), im Admin-Tab einstellbare Standard-Ansichten, Web-Portal im Entwicklungsmodus.

---

## 🧩 Option A: Integration in ein bestehendes hAI.LANSCAN (Flask)

Der Ordner [`docker-integration/`](docker-integration/) enthält Drop-in-Dateien (`portal.py`, `server.py`, Templates, Dockerfile, Compose) für das bestehende Flask-Repository hAI.LANSCAN. Dieser Weg ist unabhängig von der Express-App oben und nutzt das Volume `hai-lanscan-data`. Er unterstützt die Funktionen Geräte, Monitor, Werkzeuge, Traceroute und Web-Portal nicht.

---

## 📄 Lizenz

MIT. Basiert auf und erweitert [jbkunama1/hAI.LANSCAN](https://github.com/jbkunama1/hAI.LANSCAN). Es wurde kein Code aus NETworkManager (GPL-3.0) übernommen.
