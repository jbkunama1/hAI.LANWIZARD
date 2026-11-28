# hAI.LANPortal × hAI.LANSCAN – Single-Container Integration

Dieses Paket integriert das **hAI.LANPortal** (Karten-Dashboard + 1-Klick-Übernahme + Vorschläge) direkt als Plugin-Modul in dein bestehendes **hAI.LANSCAN**-Repository.

## Grundprinzip: LANSCAN bleibt zu 100 % unverändert
- `core.py` wird **nicht** angefasst.
- `discovery.py` wird **nicht** angefasst.
- `integrations.py` (MCP) und `telegram_ui.py` laufen wie bisher weiter.
- Die bestehende SQLite-Datenbank im Volume `hai-lanscan-data` (`/data`) wird automatisch um drei additive Tabellen (`portal_groups`, `portal_cards`, `portal_dismissed`) erweitert.

## Einbau in 3 Schritten

1. **Dateien in dein `hAI.LANSCAN`-Repo kopieren**:
   - `portal.py` → Projektroot
   - `server.py` → bestehende `server.py` ersetzen (hängt nur `portal.install(app, core)` an)
   - `templates/portal.html` → in `templates/`
   - `static/portal.css` und `static/portal.js` → in `static/`
   - `Dockerfile` und `compose.yaml` → aktualisieren (`COPY ... portal.py .`)

2. **Container bauen & starten**:
   ```bash
   docker compose up -d --build
   ```

3. **Aufrufen**:
   - `/` → **hAI.LANPortal** (Karten-Übersicht + Vorschläge aus LANSCAN)
   - `/scanner` → Unveränderter **hAI.LANSCAN** (Port-Index, Scan starten, Verlauf, Admin)
   - `/discovery` → Unveränderte **Host-Discovery**
