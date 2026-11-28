# hAI.LANPortal × hAI.LANSCAN

Einheitliches, mobile-freundliches **LAN-Kartenportal** kombiniert mit dem bestehenden **hAI.LANSCAN** Netzwerk-Scanner – ein Projekt, eine Oberfläche, ein Container.

---

## Überblick

**hAI.LANPortal** vereint ein klassisches, übersichtliches Homelab-Dashboard mit der bewährten Host-Discovery- und TCP/HTTP(S)-Portscan-Engine von [hAI.LANSCAN](https://github.com/jbkunama1/hAI.LANSCAN):

- **Karten-Dashboard als Startseite (`/`)**: Gruppierte Dienst-Karten, angepinnte Favoriten, Sofortsuche, Kategorie-Filter, eigene Icons & Notizen, JSON-Backup & Restore.
- **Ein-Klick-Übernahme & Vorschläge**: Neu entdeckte Dienste aus `hAI.LANSCAN` erscheinen automatisch in einer einklappbaren Vorschlagsleiste und lassen sich mit einem Klick als Portal-Karte übernehmen (oder dauerhaft ignorieren).
- **Unveränderter LANSCAN-Kern**: `core.py`, `discovery.py`, `integrations.py` (MCP) und `telegram_ui.py` aus `hAI.LANSCAN` bleiben vollständig unangetastet. Das Portal wird sauber als Plugin (`portal.py`) über `install(app, core)` eingehängt.
- **Mobile-first & Desktop**: Daumengerechte Bottom-Navigation am Smartphone, aufgeräumte 3-Zonen-Topbar am Desktop, Touch-Ziele ≥ 44 px.
- **8 Themes (100 % LANSCAN-kompatibel)**: `Ocean`, `Forest`, `Sunset` und `Violet` jeweils in **Dunkel** und **Hell** – gespeichert unter `lanscan-appearance` in `localStorage`.

---

## Zwei Wege zum Single-Container-Deployment

### Option A: Integration in dein bestehendes `hAI.LANSCAN` (Empfohlen für Produktivbetrieb)

Alle fertigen Drop-in-Dateien liegen im Ordner [`docker-integration/`](docker-integration/) (und lassen sich zusätzlich direkt in der Web-App unter **Admin → Single-Container Integrationspaket** als fertiges `.sh`-Installationsskript herunterladen).

1. Dateien aus `docker-integration/` in dein bestehendes `hAI.LANSCAN`-Repository kopieren:
   - `portal.py` → Projektroot
   - `server.py` → bestehende `server.py` ersetzen (registriert `portal.install(app, core)` direkt nach `discovery.install`)
   - `templates/portal.html` → `templates/`
   - `static/portal.css` & `static/portal.js` → `static/`
   - `Dockerfile` & `docker-compose.yml` → Projektroot
2. Container bauen und starten:
   ```bash
   docker compose up -d --build
   ```
3. Aufrufen unter `http://<dein-host>:8088/`:
   - `/` → **hAI.LANPortal** (Karten-Dashboard & Vorschläge)
   - `/scanner` → Unveränderter **hAI.LANSCAN** (Port-Index, Scan starten, Verlauf, Admin)
   - `/discovery` → Unveränderte **Host-Discovery** (`/24`-Raster & Hostliste)

> **Bestehende Datenbank wird 100 % übernommen:**
> Der Container nutzt exakt dein vorhandenes Docker-Volume `hai-lanscan-data` (`/data`) und dieselbe SQLite-Datenbank. Alle Tabellen (`services`, `hosts`, `scans`, `settings`, `credentials`, `discovery_*`) bleiben unverändert. `portal.py` legt beim Start lediglich drei neue Tabellen (`portal_groups`, `portal_cards`, `portal_dismissed`) additiv per `CREATE TABLE IF NOT EXISTS` an. Alle bereits gescannten Dienste erscheinen sofort als Kartenvorschläge.

---

### Option B: Eigenständiger Container direkt aus diesem Repository

Wenn du die moderne React/Express-Oberfläche inklusive eigener SQLite-Datenbank direkt aus diesem Repo als Container starten möchtest:

1. `.env` aus Vorlage erstellen:
   ```bash
   cp .env.example .env
   ```
   Optional `ADMIN_PASSWORD` setzen (ohne Passwort startet die Oberfläche direkt im freien Modus; Passwortschutz kann auch jederzeit im Tab **Admin** aktiviert werden).
2. Sicherstellen, dass das externe Netzwerk existiert (oder in `docker-compose.yml` anpassen):
   ```bash
   docker network create highfishnetwork || true
   ```
3. Container bauen und starten:
   ```bash
   docker compose up -d --build
   ```
4. Aufrufen unter `http://<dein-host>:3088/` (Port über `LANPORTAL_PORT` konfigurierbar).

### Automatischer GHCR-Build via GitHub Actions & Pull in Portainer

Im Repository ist der Workflow [`.github/workflows/docker-ghcr.yml`](.github/workflows/docker-ghcr.yml) enthalten:

- Läuft automatisch bei **jedem Push** (auf jedem Branch und Tag) sowie manuell über **Actions → Run workflow**.
- Führt TypeScript-Check, Produktions-Build, Compose-Validierung und einen Container-Smoke-Test (`/healthz` + Auth-Prüfung) aus.
- Baut anschließend ein Multi-Arch-Image (`linux/amd64` + `linux/arm64` für x86-Server, Mini-PCs und Raspberry Pi/DietPi) und pusht es automatisch nach **`ghcr.io/<dein-github-user>/<dein-repo>:latest`** (sowie mit Commit-SHA und Git-Tag).
- Zum direkten Deployen aus GHCR in Portainer liegt die fertige [`compose.portainer.yaml`](compose.portainer.yaml) bereit. *(Falls das GHCR-Paket auf privat steht, in GitHub unter Packages → Package Settings auf „Public“ stellen oder in Portainer mit einem GitHub-PAT mit `read:packages` anmelden.)*
- *(Hinweis für Option A: Das bestehende `hAI.LANSCAN`-Repository bringt bereits seinen eigenen GHCR-Workflow `.github/workflows/build.yml` mit – sobald du dort die Dateien aus `docker-integration/` eincheckst, baut GitHub Actions automatisch dein kombiniertes Image nach `ghcr.io/jbkunama1/hai.lanscan:latest`.)*

---

## Backup & Datenbank-Migration (Portainer / Docker)

Vor einem Container-Wechsel empfiehlt sich immer eine konsistente Sicherung des bestehenden `hai-lanscan-data`-Volumes:

```bash
docker stop hai-lanscan
mkdir -p backups
docker run --rm \
  -v hai-lanscan-data:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine:3.21 tar czf /backup/lanscan-data-$(date +%F).tgz -C /data .
```

- **Bestehenden Portainer-Stack aktualisieren**: `hai-lanscan-data` wird automatisch weiterverwendet.
- **Neuen Portainer-Stack anlegen**: In `docker-integration/docker-compose.yml` beim Volume `lanscan-data` die Zeile `external: true` aktivieren, damit das bereits bestehende Volume eingebunden wird.
- **Wichtig**: Niemals `docker compose down -v` ausführen – `-v` löscht das Daten-Volume unwiderruflich.

---

## Umgebungsvariablen

### Option A (`docker-integration/docker-compose.yml` – Flask + hAI.LANSCAN)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `ADMIN_PASSWORD` | *(erforderlich)* | Administrator-Passwort (mind. 12 Zeichen) |
| `SECRET_KEY` | *(erforderlich)* | Flask Session-Secret (mind. 32 Zeichen) |
| `MCP_TOKEN` | *(optional)* | Bearer-Token für MCP/Telegram-Sidecars (mind. 24 Zeichen) |
| `ALLOWED_NETWORKS` | `192.168.178.0/24` | Erlaubte CIDR-Zielnetze für Scans |
| `LANSCAN_PORT` | `8088` | Externer Host-Port (Container intern: `8080`) |
| `COOKIE_SECURE` | `false` | Auf `true` setzen hinter HTTPS-Reverse-Proxy |
| `TRUSTED_HOSTS` | *(leer)* | Optionale Host-Allowlist (`127.0.0.1` für Healthcheck einschließen) |

### Option B (`docker-compose.yml` im Root – Express/React App)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `LANPORTAL_PORT` | `3088` | Externer Host-Port (Container intern: `3000`) |
| `ADMIN_PASSWORD` | *(leer)* | Optionales Admin-Passwort; leer = Einrichtung im Tab Admin |
| `ALLOWED_NETWORKS` | `192.168.178.0/24` | Erlaubte private Zielnetze |
| `LANPORTAL_DB` | `/data/lanportal.db` | Pfad zur SQLite-Datenbank im Container |

---

## Lokale Entwicklung

```bash
npm install
npm run dev
```

Die App läuft anschließend unter `http://localhost:3000`.

Weitere Skripte:
- `npm run build` – Produktiv-Build (`dist/`)
- `npm run lint` – TypeScript-Prüfung (`tsc --noEmit`)

---

## Sicherheit

- **Parametrisierte SQLite-Abfragen**: Alle Datenbankzugriffe nutzen ausschließlich gebundene Parameter.
- **Strikte URL- & Inhalts-Prüfung**: Portal-Karten akzeptieren nur gültige `http://`- und `https://`-URLs; gescannte Seitentitel und Metadaten werden ausschließlich als sicherer Text gerendert.
- **Non-Root & minimale Rechte**: Beide Container-Varianten laufen ohne Root-Rechte, mit `cap_drop: [ALL]` und `no-new-privileges:true`.
- **Authentifizierung**: `hAI.LANSCAN` schützt alle Portal-Routen automatisch über die bestehende Session-Auth + CSRF-Prüfung; die Express-App unterstützt `scrypt`-Passworthashing und serverseitig geprüfte Bearer-Sessions.

---

## Lizenz

MIT – basiert auf und erweitert [jbkunama1/hAI.LANSCAN](https://github.com/jbkunama1/hAI.LANSCAN).
