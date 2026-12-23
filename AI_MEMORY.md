# AI Memory: hAI.LANWIZARD

Gedächtnis für KI-Assistenten, die an diesem Repository arbeiten. Zuletzt aktualisiert: 23.12.2026. Bei größeren Änderungen mitpflegen.

## Zweck

Ein Container (Node 22, Express, SQLite, React/Vite) vereint LAN-Portal, Scanner aus hAI.LANSCAN, Discovery, Geräteüberwachung, Werkzeuge, MCP-Server und Telegram-Bot. Zielgruppe: Homelab des Besitzers (Standardnetz `192.168.178.0/24`, Docker über Portainer).

## Arbeitsweise mit dem Besitzer

- Sprache: Deutsch, knapp, ohne Umschweife.
- Der Besitzer will Änderungen direkt auf `main` gepusht haben. Jeder Push über den Connector braucht trotzdem eine Bestätigung im Chat.
- Zugangsdaten gehören nie in Chats, Commits oder Doku. Ein Klartext-Admin-Passwort wurde einmal im Chat veröffentlicht und muss geändert sein.
- Nichts als „getestet“ oder „läuft“ melden, solange es nicht bestätigt ist. CI-Ergebnisse und Container-Logs liefert der Besitzer.
- Laufende Einrichtung des Besitzers nicht ohne Rückfrage umbauen. Eine eigenmächtige Umstellung auf Host-Netzwerk lief nicht und wurde zurückgenommen.

## Architektur

| Datei | Rolle |
| :--- | :--- |
| `server.ts` | Express-App, SQLite-Schema, Portal-API, Scan, Discovery, Auth, Admin. Bindet `registerMcp` und `startIntegrations` ein. |
| `integrations.ts` | MCP (`/mcp`, JSON-RPC über POST) und Telegram-Bot (Long Polling). Hängt `EXTRA_TOOLS` und `botExtra` aus `extras.ts` an. |
| `extras.ts` | Geräteliste, Online-Monitor, Verlauf, Alarme, Scan-Profile, Umgebungsprüfung, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON-Export. Eigene SQLite-Verbindung auf dieselbe Datei. |
| `guards.ts` | `ALLOWED_NETWORKS` (`ipAllowed`) und `TRUSTED_HOSTS`. |
| `src/App.tsx` | Tabs: Portal, Scanner, Discovery, Geräte, Tools, Admin. Tastenkürzel `/`, `R`, `T`. |
| `src/components/` | `DevicesView`, `ToolsView`, `ScanExtras` (Umgebungs-Banner, Zeitschätzung, Scan-Profile), `ScannerView`, `PortalView` (sieben Ansichten, Auswahl im Browser unter `lanportal-view-mode`), `DiscoveryView`, `AdminView` und weitere. |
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
- Es gibt nur eine Compose-Datei: `docker-compose.yml`. Sie zieht das Image `ghcr.io/jbkunama1/hai.lanwizard` (Tag über `LANPORTAL_VERSION`, Standard `latest`) und baut nicht lokal. Sie nutzt das Bridge-Netz `highfishnetwork` mit Port-Mapping `LANPORTAL_PORT:3000`. Das ist der Netzwerkstand, der beim Besitzer läuft. `compose.portainer.yaml` wurde gelöscht (`35c5ced`). Der alte Image-Name `hai.lanportal` ist veraltet und wird nicht mehr aktualisiert.
- Host-Netzwerk mit `NET_RAW` wurde am 23.12.2026 (Commit `ffeb6fb`) versucht und danach zurückgenommen, weil nach dem Umstellen nichts mehr lief. Die Ursache wurde nicht geklärt.

## Stolpersteine

- Jede neue Datei im Projektroot muss im Dockerfile (Builder-Stufe, `COPY`-Zeile) stehen. `extras.ts` fehlte dort einmal, der Build scheiterte.
- `npm run build` ist nur `vite build` ohne Typprüfung. CI führt `npm run lint` (`tsc --noEmit`) aus. Typfehler zeigen sich dort, nicht im Container-Build. Beispiel: `await` in einem synchronen Callback in `ToolsView.tsx`.
- Das GHCR-Image entsteht nur, wenn der CI-Job „Lint, Build & Container Smoke Test“ grün ist (Job `publish` hängt per `needs` daran). Ein roter Lauf bedeutet: kein neues Image, der Stack läuft mit altem Stand weiter. Bei „fehlenden“ Funktionen zuerst CI und Tag prüfen. Das Paket kann privat sein, dann braucht Portainer Zugangsdaten für `ghcr.io`.
- Wird die CI-Datei geändert, darf sie keine Dateien prüfen, die nicht mehr existieren (`compose.portainer.yaml` war so ein Fall).
- Der Connector überträgt Dateien nur komplett. Große Dateien gezielt vermeiden oder neue Dateien anlegen, statt bestehende umzuschreiben.
- Im Bridge-Netz fehlen im Container ARP, MAC und Hersteller. Die Oberfläche zeigt dann einen Umgebungs-Hinweis. Das ist bekannt und aktuell akzeptiert. Wer das ändern will, muss vorher klären, was beim Host-Modus scheiterte (Stack-Log des Besitzers anfordern) und ob andere Container über `highfishnetwork` auf die App zugreifen.
- ICMP-Ping ist unsicher (Nicht-Root, `cap_drop: ALL`, `no-new-privileges`). Nicht als funktionierend melden, bis es getestet ist.
- Nach Pushes: Erst grünen CI-Lauf abwarten, dann den Stack in Portainer mit „Re-pull image and redeploy“ aktualisieren.

## Stand 23.12.2026

Umgesetzt: MCP und Telegram, Scanner-Ansichten mit Archiv, ungekürzte Portbereiche, einmalige Demo-Bereinigung, Portal-Ansichten, Geräteliste, Online-Monitor mit Verlauf und Telegram-Alarmen, Scan-Profile, Zeitschätzung, Umgebungs-Banner, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON- und CSV-Export, Tastenkürzel.

Letzte bekannte Commits: `8396c91` (Backend-Erweiterungen), `0f343df` (Oberfläche), `6a3b00c` (Traceroute, Dockerfile-Fix), `640da05` (Fix `await` in `ToolsView.tsx`), `af019e1` (Doku), `ffeb6fb` und `b601040` (Host-Netzwerk, zurückgenommen), `e277f67` (Revert auf Bridge-Netz), `6acdd63` (Compose zieht GHCR-Image, Workflow angepasst), `35c5ced` (`compose.portainer.yaml` gelöscht).

Nicht bestätigt: Ergebnis der CI nach `640da05`, Container-Start, Verfügbarkeit des GHCR-Pakets, MCP-Handshake mit echtem Client, Telegram, Monitor im echten LAN, ICMP-Ping.

Geplant, noch nicht umgesetzt: Bereich „Darstellung“ im Admin-Tab (serverseitige Standard-Ansicht je Bereich, Dichte, Palette, sichtbare Tabs, Archiv standardmäßig ausblenden; lokale Abweichung bleibt möglich). Der Besitzer will damit die Oberfläche übersichtlicher machen und als Admin umstellen können. Rückfrage dazu offen: was genau unübersichtlich ist.

Nicht umgesetzt: Login-Sperre nach Fehlversuchen (Vorschlag war 5 Fehlversuche, 15 Minuten), Notizen pro Gerät, globale Zeitleiste, Tailscale-Peers, InfluxDB-Export, Befehlspalette, mehrere Netze als eigene Ansicht, vollständige OUI-Datenbank.

## Konfigurationshinweise

- `ALLOWED_NETWORKS` wird erzwungen, Standard `192.168.178.0/24`.
- `LANPORTAL_PORT` fällt auf `LANSCAN_PORT` zurück, Standard `3088`.
- Telegram-Tagesbericht: Standard in der Compose-Datei 08:00 `Europe/Berlin`, bei verspätetem Start sofort. `.env.example` nennt 21:00.
- `MCP_TOKEN` schützt MCP, Bot-Zugriffe und `/metrics`.
