# hAI.LANPortal × hAI.LANSCAN – Single-Container Integration

Dieses Paket integriert das **hAI.LANPortal** (Karten-Dashboard + 1-Klick-Übernahme + Vorschläge) direkt als Plugin-Modul in dein bestehendes **hAI.LANSCAN**-Repository.

## Grundprinzip: LANSCAN & deine DB bleiben unverändert
- `core.py` wird **nicht** angefasst.
- `discovery.py` wird **nicht** angefasst.
- `integrations.py` (MCP) und `telegram_ui.py` laufen wie bisher weiter.
- Deine bestehende SQLite-Datenbank im Volume `hai-lanscan-data` (`/data`) wird automatisch übernommen und lediglich additiv um drei Tabellen (`portal_groups`, `portal_cards`, `portal_dismissed`) erweitert.

## Einbau in 3 Schritten

1. **Optionales Volume-Backup (empfohlen)**:
   ```bash
   docker stop hai-lanscan
   mkdir -p backups
   docker run --rm -v hai-lanscan-data:/data:ro -v "$PWD/backups:/backup" \
     alpine:3.21 tar czf /backup/lanscan-data.tgz -C /data .
   ```

2. **Dateien in dein `hAI.LANSCAN`-Repo kopieren**:
   - `portal.py` → Projektroot
   - `server.py` → bestehende `server.py` ersetzen (hängt nur `portal.install(app, core)` an)
   - `templates/portal.html` → in `templates/`
   - `static/portal.css` und `static/portal.js` → in `static/`
   - `Dockerfile` und `docker-compose.yml` → Projektroot (`COPY ... portal.py .`)

3. **Container bauen & starten**:
   ```bash
   docker compose up -d --build
   ```
   *(Hinweis für Portainer: Beim Update des bestehenden Stacks wird `hai-lanscan-data` direkt weiterverwendet. Bei einem neu angelegten Stack in `docker-compose.yml` beim Volume `external: true` einkommentieren. Niemals `docker compose down -v` ausführen!)*

## Routen im gemeinsamen Container
- `/` → **hAI.LANPortal** (Karten-Übersicht + Vorschläge aus deinen bestehenden LANSCAN-Funden)
- `/scanner` → Unveränderter **hAI.LANSCAN** (Port-Index, Scan starten, Verlauf, Admin)
- `/discovery` → Unveränderte **Host-Discovery**
