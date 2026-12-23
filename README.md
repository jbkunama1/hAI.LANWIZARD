# hAI.LANWIZARD

Ein Container, eine Oberfläche: LAN-Kartenportal, Port-Scanner (aus hAI.LANSCAN), Host-Discovery, Geräteüberwachung mit Verlauf, Netzwerk-Werkzeuge, MCP-Server und Telegram-Bot. Technik: React (Vite) + Express + SQLite, Node 22.

Hinweis: Der Repository-Name und der Seitenkopf der Oberfläche heißen teilweise noch hAI.LANPortal.

---

## Funktionen

| Bereich | Inhalt |
| :--- | :--- |
| Portal | Gruppierte Dienst-Karten, Favoriten, Suche, Icons, Notizen, JSON-Backup und Restore. Neue Scan-Funde erscheinen als Vorschläge und lassen sich mit einem Klick übernehmen oder ignorieren. |
| Scanner | TCP- und HTTP(S)-Scan, Portbereiche werden nie gekürzt, Archiv nicht mehr erreichbarer Dienste, CSV-Export. Scan-Profile (Name, Ziel, Ports), Laufzeit und Restzeitschätzung während eines Scans. |
| Discovery | Host-Erkennung per TCP-Probe und ARP. |
| Geräte | Bestand mit Typ, Label, „bekannt“ und „Alarm“. Online-Monitor (Standard alle 120 s) mit Verlauf (Standard 168 h), MAC und Hersteller-Hinweis (kleine eingebaute Tabelle). Ansicht als Tabelle oder Karten. |
| Werkzeuge | DNS-Lookup, Subnetz-Rechner, TCP-Ping, ICMP-Ping, Traceroute, Export als CSV und JSON. |
| MCP | 16 Tools über `/mcp`, siehe [INTEGRATIONS.md](INTEGRATIONS.md). |
| Telegram | Menü, Tagesbericht, Alarme (neues Gerät, Gerät offline oder wieder online), Befehle für Scan, Geräte, Verlauf, Ping, Traceroute. |
| Metriken | Prometheus-Endpunkt `/metrics` (Gauges für Hosts, Dienste, letzten Monitor-Lauf). |
| Oberfläche | Vier Paletten (Ocean, Forest, Sunset, Violet) in Dunkel und Hell, mobile Navigation. Tastenkürzel: `/` Suche, `R` Neuladen, `T` Theme. |

Beim ersten Start werden bekannte Demo-Daten einmalig entfernt. Echte Scan-Ergebnisse bleiben erhalten.

---

## Schnellstart (Standalone-Container)

```bash
cp .env.example .env
docker compose up -d --build
```

Aufruf: `http://<host>:3088/` (Port über `LANPORTAL_PORT`, ersatzweise `LANSCAN_PORT`). Die Compose-Dateien nutzen das Host-Netzwerk, siehe unten.

Für Portainer liegt [`compose.portainer.yaml`](compose.portainer.yaml) bereit (Image aus GHCR). Der Workflow unter `.github/workflows` baut bei jedem Push, prüft Lint, Build und einen Container-Smoke-Test und veröffentlicht ein Multi-Arch-Image (`amd64`, `arm64`).

---

## Konfiguration

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `LANPORTAL_PORT` | `3088` | Port der App auf dem Host (im Host-Netzwerk lauscht die App direkt darauf). Fällt auf `LANSCAN_PORT` zurück. |
| `ADMIN_PASSWORD` | leer | Passwort für die Oberfläche. Leer bedeutet: kein Login, die App warnt im Log. Nur über Umgebungsvariable, nicht in der Oberfläche änderbar. |
| `ALLOWED_NETWORKS` | `192.168.178.0/24` | Erlaubte Zielnetze (CIDR, kommagetrennt). Gilt für Scans, Monitor und alle Werkzeuge. |
| `TRUSTED_HOSTS` | leer | Optionale Host-Header-Allowlist. |
| `MCP_TOKEN` | leer | Bearer-Token für MCP, Telegram und `/metrics`, mindestens 24 Zeichen. |
| `TELEGRAM_BOT_TOKEN` | leer | Bot-Token von BotFather. |
| `TELEGRAM_ADMIN_IDS` | leer | Numerische User-IDs, kommagetrennt. |
| `TELEGRAM_REPORT_TIME` | `08:00` | Uhrzeit des Tagesberichts. Bei verspätetem Start kommt der Bericht sofort. |
| `TELEGRAM_TIMEZONE` | `Europe/Berlin` | Zeitzone des Berichts. |
| `LANPORTAL_DB` | `/data/lanportal.db` | Pfad der SQLite-Datenbank im Container. |

Monitor-Intervall, Verlaufsdauer und Prüf-Ports stellst du im Tab Geräte ein. Sie liegen in der Datenbank.

---

## Netzwerkmodus und Rechte

- **Host-Netzwerk (Standard)**: Beide Compose-Dateien setzen `network_mode: host`. Der Container sieht dadurch das echte LAN des Docker-Hosts (ARP, MAC-Adressen, Hersteller). Die App lauscht direkt auf dem Host-Port `LANPORTAL_PORT`. Es gibt keine Port-Weiterleitung und kein Netz `highfishnetwork` mehr. Andere Container, etwa ein Reverse Proxy, erreichen die App über die Host-IP und den Port. Gilt für Linux-Hosts. Docker Desktop (Windows, macOS) liefert im Host-Modus nicht das echte LAN.
- **Folge**: Der Port ist auf allen Schnittstellen des Hosts offen. `ADMIN_PASSWORD` setzen und den Port per Firewall auf das LAN beschränken.
- **Zurück zum Bridge-Netz**: `network_mode: host` entfernen, `ports: ["3088:3000"]` und `PORT: 3000` eintragen und das gewünschte Netz unter `networks` angeben. Danach zeigt die Oberfläche wieder den Umgebungs-Hinweis, weil ARP, MAC und Hersteller fehlen.
- **Rechte**: Die Compose-Dateien setzen `cap_drop: [ALL]` und ergänzen `NET_RAW`. Traceroute (UDP) und TCP-Ping brauchen keine Zusatzrechte. ICMP-Ping ist nicht getestet: Der Container läuft ohne Root und mit `no-new-privileges`, deshalb kann `ping` trotz `NET_RAW` scheitern. Der TCP-Ping bleibt der verlässliche Weg.

---

## Daten und Backup

Alles liegt im Volume `hai-lanportal-data` (`/data`). Sicherung:

```bash
docker stop hai-lanportal
mkdir -p backups
docker run --rm \
  -v hai-lanportal-data:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine:3.21 tar czf /backup/lanportal-data-$(date +%F).tgz -C /data .
```

Niemals `docker compose down -v` ausführen: `-v` löscht das Volume.

Tabellen: `services`, `scans`, `observations`, `hosts`, `discovery_*`, `portal_*` sowie neu `devices`, `host_events`, `scan_profiles`. Alle werden additiv angelegt.

---

## Entwicklung

```bash
npm install
npm run dev      # Server mit Vite-Middleware auf http://localhost:3000
npm run lint     # tsc --noEmit
npm run build    # Frontend nach dist/
```

Das Server-Bundle entsteht im Dockerfile mit esbuild (`server.ts` zieht `integrations.ts`, `extras.ts` und `guards.ts` hinein). Neue Dateien im Projektroot müssen im Dockerfile in der `COPY`-Zeile des Builders stehen. Der Healthcheck im Image folgt der Variable `PORT`.

---

## Sicherheit

- Alle SQL-Abfragen nutzen gebundene Parameter.
- Portal-Karten akzeptieren nur `http://` und `https://`. Gescannte Titel und Namen werden als Text gerendert.
- Anmeldung: Vergleich des Passworts per SHA-256 mit konstanter Zeit, danach ein zufälliges Bearer-Token mit 8 Stunden Laufzeit, nur im Speicher des Servers. Es gibt noch keine Sperre nach Fehlversuchen.
- Alle Ziele müssen in `ALLOWED_NETWORKS` liegen, auch bei Ping, TCP-Ping und Traceroute.
- Der Container läuft ohne Root (UID 10001), mit `no-new-privileges`.
- `MCP_TOKEN` gibt administrative Rechte über die Integrations-Routen. Nicht ins Internet exponieren, für Fernzugriff HTTPS oder VPN verwenden.
- Telegram überträgt abgefragte LAN-Namen, IPs, Ports und Titel an Telegram.

---

## Stand und Grenzen

Stand: 23.12.2026. Der Code wurde nicht in einer echten Umgebung getestet. Offen sind: Lauf von CI und Container-Start, MCP-Handshake mit einem echten Client, Telegram-Kommunikation, Monitor im echten LAN, ICMP-Ping.

Nicht umgesetzt: Sperre nach Fehlversuchen beim Login, Notizen pro Gerät, globale Zeitleiste, Tailscale-Peers, InfluxDB-Export, Befehlspalette, vollständige Hersteller-Datenbank (OUI).

---

## Option A: Integration in ein bestehendes hAI.LANSCAN (Flask)

Der Ordner [`docker-integration/`](docker-integration/) enthält Drop-in-Dateien (`portal.py`, `server.py`, Templates, Dockerfile, Compose) für das bestehende Flask-Repository hAI.LANSCAN. Dieser Weg ist unabhängig von der Express-App oben und nutzt das Volume `hai-lanscan-data`. Er unterstützt die Funktionen Geräte, Monitor, Werkzeuge und Traceroute nicht.

---

## Lizenz

MIT. Basiert auf und erweitert [jbkunama1/hAI.LANSCAN](https://github.com/jbkunama1/hAI.LANSCAN). Es wurde kein Code aus NETworkManager übernommen (GPL-3.0).
