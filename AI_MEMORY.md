# AI Memory: hAI.LANWIZARD

Gedächtnis für KI-Assistenten, die an diesem Repository arbeiten. Zuletzt aktualisiert: 23.12.2026. Bei größeren Änderungen mitpflegen.

## Zweck

Ein Container (Node 22, Express, SQLite, React/Vite) vereint LAN-Portal, Scanner aus hAI.LANSCAN, Discovery, Geräteüberwachung, Werkzeuge, MCP-Server und Telegram-Bot. Zielgruppe: Homelab des Besitzers (Standardnetz `192.168.178.0/24`, Docker über Portainer).

## Arbeitsweise mit dem Besitzer

- Sprache: Deutsch, knapp, ohne Umschweife.
- Der Besitzer will Änderungen direkt auf `main` gepusht haben. Jeder Push über den Connector braucht trotzdem eine Bestätigung im Chat.
- Zugangsdaten gehören nie in Chats, Commits oder Doku. Ein Klartext-Admin-Passwort wurde einmal im Chat veröffentlicht und muss geändert sein.
- Nichts als „getestet“ oder „läuft“ melden, solange es nicht bestätigt ist. CI-Ergebnisse und Container-Logs liefert der Besitzer.

## Architektur

| Datei | Rolle |
| :--- | :--- |
| `server.ts` | Express-App, SQLite-Schema, Portal-API, Scan, Discovery, Auth, Admin. Bindet `registerMcp` und `startIntegrations` ein. |
| `integrations.ts` | MCP (`/mcp`, JSON-RPC über POST) und Telegram-Bot (Long Polling). Hängt `EXTRA_TOOLS` und `botExtra` aus `extras.ts` an. |
| `extras.ts` | Geräteliste, Online-Monitor, Verlauf, Alarme, Scan-Profile, Umgebungsprüfung, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON-Export. Eigene SQLite-Verbindung auf dieselbe Datei. |
| `guards.ts` | `ALLOWED_NETWORKS` (`ipAllowed`) und `TRUSTED_HOSTS`. |
| `src/App.tsx` | Tabs: Portal, Scanner, Discovery, Geräte, Tools, Admin. Tastenkürzel `/`, `R`, `T`. |
| `src/components/` | `DevicesView`, `ToolsView`, `ScanExtras` (Umgebungs-Banner, Zeitschätzung, Scan-Profile), `ScannerView`, `PortalView`, `DiscoveryView`, `AdminView` und weitere. |
| `src/lib/api.ts` | `apiRequest`, Token nur im Speicher, Zeitformatierung. |
| `docker-integration/` | Getrennter Flask-Weg für das alte hAI.LANSCAN. Nicht Teil der Express-App. |

Datenbank: `/data/lanportal.db`. Tabellen aus `extras.ts`: `devices`, `host_events`, `scan_profiles`. Monitor-Einstellungen in `settings` mit `id = 3`, Marker der Demo-Bereinigung `id = 2`.

## Entscheidungen

- SQLite bleibt. Kein PostgreSQL.
- Kein Code aus NETworkManager (GPL-3.0). Nur Ideen.
- Monitor und Werkzeuge nutzen TCP und ARP statt ICMP, damit sie ohne Zusatzrechte laufen. Traceroute nutzt UDP.
- Erweiterungen liegen in `extras.ts`, damit `server.ts` klein bleibt.
- Alle Ziele laufen durch `ipAllowed`.
- Der Monitor pausiert, solange ein Scan läuft, und legt den Bestand beim ersten Lauf ohne Alarme an.
- Die kleine Hersteller-Tabelle ist nur ein Hinweis, keine vollständige OUI-Datenbank.
- Beide Compose-Dateien nutzen `network_mode: host` und `cap_add: [NET_RAW]`, damit ARP, MAC und Hersteller funktionieren. Der Port kommt aus `PORT` (= `LANPORTAL_PORT`, Standard 3088). Ein Rollback auf Bridge ist im README beschrieben.

## Stolpersteine

- Jede neue Datei im Projektroot muss im Dockerfile (Builder-Stufe, `COPY`-Zeile) stehen. `extras.ts` fehlte dort einmal, der Build scheiterte.
- `npm run build` ist nur `vite build` ohne Typprüfung. CI führt `npm run lint` (`tsc --noEmit`) aus. Typfehler zeigen sich dort, nicht im Container-Build. Beispiel: `await` in einem synchronen Callback in `ToolsView.tsx`.
- Der Connector überträgt Dateien nur komplett. Große Dateien gezielt vermeiden oder neue Dateien anlegen, statt bestehende umzuschreiben.
- Im Host-Netzwerk hängt der Container nicht mehr an `highfishnetwork`. Andere Container erreichen ihn über Host-IP und Port. Der Port ist auf allen Host-Schnittstellen offen.
- Der Healthcheck im Dockerfile nutzt `process.env.PORT`. Wer `PORT` ändert, muss nichts weiter anpassen. Der CI-Smoke-Test startet das Image allein mit Port 3000 und ist von der Compose-Datei unabhängig.
- ICMP-Ping ist trotz `NET_RAW` unsicher (Nicht-Root, `no-new-privileges`). Nicht als funktionierend melden, bis es getestet ist.
- Portainer baut den Stand, den es aus Git zieht. Nach Pushes neu aus Git ziehen. Ein Wechsel des Netzwerkmodus braucht ein neu erstelltes Container-Objekt.

## Stand 23.12.2026

Umgesetzt: MCP und Telegram, Scanner-Ansichten mit Archiv, ungekürzte Portbereiche, einmalige Demo-Bereinigung, Portal-Ansichten, Geräteliste, Online-Monitor mit Verlauf und Telegram-Alarmen, Scan-Profile, Zeitschätzung, Umgebungs-Banner, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON- und CSV-Export, Tastenkürzel, Host-Netzwerk in den Compose-Dateien.

Letzte bekannte Commits: `8396c91` (Backend-Erweiterungen), `0f343df` (Oberfläche), `6a3b00c` (Traceroute, Dockerfile-Fix), `640da05` (Fix `await` in `ToolsView.tsx`), `af019e1` (Doku), `ffeb6fb` (Host-Netzwerk, NET_RAW, Healthcheck).

Nicht bestätigt: Ergebnis der CI nach `640da05`, Container-Start, MCP-Handshake mit echtem Client, Telegram, Monitor im echten LAN, ICMP-Ping.

Nicht umgesetzt: Login-Sperre nach Fehlversuchen (Vorschlag war 5 Fehlversuche, 15 Minuten), Notizen pro Gerät, globale Zeitleiste, Tailscale-Peers, InfluxDB-Export, Befehlspalette, mehrere Netze als eigene Ansicht, vollständige OUI-Datenbank.

## Konfigurationshinweise

- `ALLOWED_NETWORKS` wird erzwungen, Standard `192.168.178.0/24`.
- `LANPORTAL_PORT` fällt auf `LANSCAN_PORT` zurück, Standard `3088`.
- Telegram-Tagesbericht: Standard in der Compose-Datei 08:00 `Europe/Berlin`, bei verspätetem Start sofort. `.env.example` nennt 21:00.
- `MCP_TOKEN` schützt MCP, Bot-Zugriffe und `/metrics`.
