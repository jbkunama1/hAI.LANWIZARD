# AI Memory: hAI.LANWIZARD

Gedächtnis für KI-Assistenten, die an diesem Repository arbeiten. Zuletzt aktualisiert: 25.12.2026. Bei größeren Änderungen mitpflegen.

## Zweck

Ein Container (Node 22, Express, SQLite, React/Vite) vereint LAN-Portal, Scanner aus hAI.LANSCAN, Discovery, Geräteüberwachung, Werkzeuge, MCP-Server, Telegram-Bot und ein eigenes Web-Portal (nur Webdienste). Zielgruppe: Homelab des Besitzers (Standardnetz `192.168.178.0/24`, Docker über Portainer).

## Arbeitsweise mit dem Besitzer

- Sprache: Deutsch, knapp, ohne Umschweife.
- Der Besitzer will Änderungen direkt auf `main` gepusht haben. Jeder Push über den Connector braucht trotzdem eine Bestätigung im Chat.
- Bei neuen Funktionen fasst der Besitzer die Anforderung vorher kurz zusammen lassen und gibt dann Stichworte zu offenen Punkten (so lief das Web-Portal ab).
- Zugangsdaten gehören nie in Chats, Commits oder Doku. Ein Klartext-Admin-Passwort wurde einmal im Chat veröffentlicht und muss geändert sein.
- Nichts als „getestet“ oder „läuft“ melden, solange es nicht bestätigt ist. CI-Ergebnisse und Container-Logs liefert der Besitzer.
- Laufende Einrichtung des Besitzers nicht ohne Rückfrage umbauen. Eine eigenmächtige Umstellung auf Host-Netzwerk lief nicht und wurde zurückgenommen.

## Architektur

| Datei | Rolle |
| :--- | :--- |
| `start.ts` | Einstieg des Server-Bundles (esbuild). Lädt `server.ts` und ruft danach `startWebPortal()` auf. |
| `server.ts` | Express-App, SQLite-Schema, Portal-API, Scan, Discovery, Auth, Admin. Bindet `registerMcp` und `startIntegrations` ein. Unverändert vom Web-Portal. |
| `webportal.ts` | Web-Portal: zweiter Express-Listener (intern 3089, extern 8089), eigene SQLite-Verbindung, Tabelle `web_services`, HTTP(S)-Prüfung, eigene Anmeldung mit Sperre, komplette Glas-Seite als String `PAGE`. |
| `integrations.ts` | MCP (`/mcp`, JSON-RPC über POST) und Telegram-Bot (Long Polling). Hängt `EXTRA_TOOLS` und `botExtra` aus `extras.ts` an. |
| `extras.ts` | Geräteliste, Online-Monitor, Verlauf, Alarme, Scan-Profile, Umgebungsprüfung, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON-Export. Eigene SQLite-Verbindung auf dieselbe Datei. |
| `guards.ts` | `ALLOWED_NETWORKS` (`ipAllowed`) und `TRUSTED_HOSTS` (`trustedHosts`). Auch vom Web-Portal genutzt. |
| `src/App.tsx` | Tabs: Portal, Scanner, Discovery, Geräte, Tools, Admin. Tastenkürzel `/`, `R`, `T`. |
| `src/components/` | `DevicesView`, `ToolsView`, `ScanExtras` (Umgebungs-Banner, Zeitschätzung, Scan-Profile), `ScannerView`, `PortalView` (sieben Ansichten, Auswahl im Browser unter `lanportal-view-mode`), `DiscoveryView`, `AdminView` und weitere. |
| `src/lib/api.ts` | `apiRequest`, Token nur im Speicher, Zeitformatierung. |
| `docker-integration/` | Getrennter Flask-Weg für das alte hAI.LANSCAN. Nicht Teil der Express-App. |

Datenbank: `/data/lanportal.db`. Tabellen aus `extras.ts`: `devices`, `host_events`, `scan_profiles`. Tabelle aus `webportal.ts`: `web_services` (PK `ip, port`, Spalten `tag` Standard `web`, `scheme`, `url`, `title`, `http_status`, `server`, `content_type`, `response_ms`, `alive`, `first_seen`, `last_checked`, `last_ok`). Monitor-Einstellungen in `settings` mit `id = 3`, Marker der Demo-Bereinigung `id = 2`.

## Web-Portal (neu seit 24.12.2026)

Anforderung des Besitzers: eigene Übersichtsseite auf eigenem Port, nur Dinge, die im Browser laufen (keine Hosts, kein SSH). Alle Scan-Funde werden zusätzlich geprüft, bekommen einen Tag in der Datenbank und erscheinen als Karten. Entschieden: im selben Container, `ADMIN_PASSWORD` verlangen, einfache HTTP(S)-Prüfung (Titel und Status), Klick öffnet in neuem Fenster, durchsuchbar. Port: erst 3089, dann extern auf 8089 geändert (nur das Mapping in `docker-compose.yml`, intern bleibt 3089).

- Prüfung: `verifyAll()` holt alle Einträge aus `services` mit `status_delta != 'stale'`, außer den Diensten ssh, dns, netbios, smb, mqtt, mysql, postgres, redis. Je Fund ein GET auf `/` (bevorzugtes Schema nach Dienst und Port, sonst das andere), 16 parallel, 3 s Timeout, Zertifikatsfehler werden ignoriert. Antwort mit Statuscode ab 100 gilt als Webdienst. Ein HTTP-Fehlerstatus (z. B. 401, 500) zählt trotzdem als Web und wird gelb gezeigt.
- Auslöser: `tick()` jede Minute. Läuft nur, wenn kein Scan aktiv ist und entweder eine neue fertige Scan-ID da ist oder die letzte Prüfung über 15 Minuten her ist. Dazu Button „Neu prüfen“ (`POST /api/web/verify`).
- Einträge, die nicht mehr in `services` aktiv sind, werden `alive = 0`.
- API: `GET /healthz`, `GET /api/auth/state`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/web/services`, `POST /api/web/verify`, `GET /` (Seite). Token nur im Speicher (8 h), im Browser in `sessionStorage` (`wp-token`). Login-Sperre: 5 Fehlversuche pro IP, 15 Minuten.
- Oberfläche: eine einzige HTML-Seite als Template-String `PAGE` in `webportal.ts`, ohne Build und ohne externe Ressourcen. Glas-Design (backdrop-filter, Farbverlauf mit schwebenden Lichtflecken), mobile first (1, 2, 3, 4 Spalten bei 620, 960, 1240 px), Filter Alle / Online / Offline, Suche, Hell/Dunkel (`localStorage` `wp-theme`), schwebender Neu-prüfen-Button. Frühere Version war ein Notizblock-Design (Commit `72f51a4`), am 24.12.2026 durch das Glas-Design ersetzt.
- Regel für `PAGE`: kein Backtick, kein `${` und keine Backslashes im Template-String, sonst bricht TypeScript oder die Seite. Texte aus Scan-Daten immer per `textContent` setzen, nie per `innerHTML`.

## Entscheidungen

- SQLite bleibt. Kein PostgreSQL.
- Kein Code aus NETworkManager (GPL-3.0). Nur Ideen.
- Monitor und Werkzeuge nutzen TCP und ARP statt ICMP, damit sie ohne Zusatzrechte laufen. Traceroute nutzt UDP.
- Erweiterungen liegen in `extras.ts` und `webportal.ts`, damit `server.ts` klein bleibt. Das Web-Portal wird über `start.ts` eingehängt, ohne `server.ts` anzufassen.
- Alle Ziele laufen durch `ipAllowed`.
- Der Monitor pausiert, solange ein Scan läuft, und legt den Bestand beim ersten Lauf ohne Alarme an. Die Web-Prüfung pausiert ebenfalls.
- Die kleine Hersteller-Tabelle ist nur ein Hinweis, keine vollständige OUI-Datenbank.
- Es gibt nur eine Compose-Datei: `docker-compose.yml`. Sie zieht das Image `ghcr.io/jbkunama1/hai.lanwizard` (Tag über `LANPORTAL_VERSION`, Standard `latest`) und baut nicht lokal. Sie nutzt das Bridge-Netz `highfishnetwork` mit den Port-Mappings `LANPORTAL_PORT:3000` und `WEBPORTAL_HOST_PORT:3089` (Standard 8089). Das ist der Netzwerkstand, der beim Besitzer läuft. `compose.portainer.yaml` wurde gelöscht (`35c5ced`). Der alte Image-Name `hai.lanportal` ist veraltet und wird nicht mehr aktualisiert.
- Host-Netzwerk mit `NET_RAW` wurde am 23.12.2026 (Commit `ffeb6fb`) versucht und danach zurückgenommen, weil nach dem Umstellen nichts mehr lief. Die Ursache wurde nicht geklärt.

## Stolpersteine

- Jede neue Datei im Projektroot muss im Dockerfile (Builder-Stufe, `COPY`-Zeile) stehen. `extras.ts` fehlte dort einmal, der Build scheiterte. Aktuell stehen dort `index.html tsconfig.json vite.config.ts server.ts integrations.ts extras.ts guards.ts webportal.ts start.ts`.
- Das esbuild-Bundle entsteht aus `start.ts`, nicht mehr aus `server.ts`. Wer den Einstieg ändert, muss das Dockerfile mitziehen.
- `npm run dev` startet nur `server.ts`. Das Web-Portal läuft nur im gebauten Container.
- `npm run build` ist nur `vite build` ohne Typprüfung. CI führt `npm run lint` (`tsc --noEmit`) aus. Typfehler zeigen sich dort, nicht im Container-Build. Beispiel: `await` in einem synchronen Callback in `ToolsView.tsx`. `webportal.ts` wurde ohne Compiler geschrieben und ist durch `lint` noch nicht bestätigt.
- Das GHCR-Image entsteht nur, wenn der CI-Job „Lint, Build & Container Smoke Test“ grün ist (Job `publish` hängt per `needs` daran). Ein roter Lauf bedeutet: kein neues Image, der Stack läuft mit altem Stand weiter. Bei „fehlenden“ Funktionen zuerst CI und Tag prüfen. Das Paket kann privat sein, dann braucht Portainer Zugangsdaten für `ghcr.io`.
- Wird die CI-Datei geändert, darf sie keine Dateien prüfen, die nicht mehr existieren (`compose.portainer.yaml` war so ein Fall).
- Der Connector überträgt Dateien nur komplett. Große Dateien gezielt vermeiden oder neue Dateien anlegen, statt bestehende umzuschreiben. `server.ts` (57 KB) deshalb nicht anfassen, wenn es ein neues Modul auch tut.
- Im Bridge-Netz fehlen im Container ARP, MAC und Hersteller. Die Oberfläche zeigt dann einen Umgebungs-Hinweis. Das ist bekannt und aktuell akzeptiert. Wer das ändern will, muss vorher klären, was beim Host-Modus scheiterte (Stack-Log des Besitzers anfordern) und ob andere Container über `highfishnetwork` auf die App zugreifen.
- ICMP-Ping ist unsicher (Nicht-Root, `cap_drop: ALL`, `no-new-privileges`). Nicht als funktionierend melden, bis es getestet ist.
- Hat der Besitzer in Portainer `WEBPORTAL_HOST_PORT` selbst gesetzt, überschreibt das den Standard 8089.
- Nach Pushes: Erst grünen CI-Lauf abwarten, dann den Stack in Portainer mit „Re-pull image and redeploy“ aktualisieren. Reine Änderungen an `docker-compose.yml` brauchen nur einen Redeploy, kein neues Image.

## Stand 25.12.2026

Umgesetzt: MCP und Telegram, Scanner-Ansichten mit Archiv, ungekürzte Portbereiche, einmalige Demo-Bereinigung, Portal-Ansichten, Geräteliste, Online-Monitor mit Verlauf und Telegram-Alarmen, Scan-Profile, Zeitschätzung, Umgebungs-Banner, DNS, Subnetz, TCP-Ping, ICMP-Ping, Traceroute, `/metrics`, JSON- und CSV-Export, Tastenkürzel, Web-Portal (Prüfung, Tag `web`, Glas-Seite, Login mit Sperre).

Letzte bekannte Commits: `1a361e6` (Web-Portal Glas-Design), `085c8e7` (Web-Portal extern auf 8089), `72f51a4` (Notizblock-Design, abgelöst), `c335cd4` (Web-Portal angelegt: `webportal.ts`, `start.ts`, Dockerfile, Compose), `22a704c` (README im Badge-Stil), `8396c91` (Backend-Erweiterungen), `0f343df` (Oberfläche), `6a3b00c` (Traceroute, Dockerfile-Fix), `640da05` (Fix `await` in `ToolsView.tsx`), `ffeb6fb` und `b601040` (Host-Netzwerk, zurückgenommen), `e277f67` (Revert auf Bridge-Netz), `6acdd63` (Compose zieht GHCR-Image), `35c5ced` (`compose.portainer.yaml` gelöscht).

Nicht bestätigt: Ergebnis der CI seit `640da05` (inklusive `webportal.ts` und `start.ts`), Container-Start, Verfügbarkeit des GHCR-Pakets, MCP-Handshake mit echtem Client, Telegram, Monitor im echten LAN, ICMP-Ping, Web-Portal (Start, HTTP-Prüfung, Login, Darstellung auf echten Geräten).

Geplant, noch nicht umgesetzt: Bereich „Darstellung“ im Admin-Tab (serverseitige Standard-Ansicht je Bereich, Dichte, Palette, sichtbare Tabs, Archiv standardmäßig ausblenden; lokale Abweichung bleibt möglich). Der Besitzer will damit die Oberfläche übersichtlicher machen und als Admin umstellen können. Rückfrage dazu offen: was genau unübersichtlich ist.

Nicht umgesetzt: Login-Sperre im Hauptportal (Vorschlag war 5 Fehlversuche, 15 Minuten; das Web-Portal hat sie bereits und kann als Vorlage dienen), Notizen pro Gerät, globale Zeitleiste, Tailscale-Peers, InfluxDB-Export, Befehlspalette, mehrere Netze als eigene Ansicht, vollständige OUI-Datenbank, Web-Portal im Entwicklungsmodus, Favicons oder Screenshots im Web-Portal.

## Konfigurationshinweise

- `ALLOWED_NETWORKS` wird erzwungen, Standard `192.168.178.0/24`.
- `LANPORTAL_PORT` fällt auf `LANSCAN_PORT` zurück, Standard `3088`.
- `WEBPORTAL_HOST_PORT` Standard `8089` (extern), `WEBPORTAL_PORT` Standard `3089` (intern, `0` schaltet das Web-Portal ab, nicht gleich `PORT`).
- `ADMIN_PASSWORD` gilt für beide Oberflächen.
- Telegram-Tagesbericht: Standard in der Compose-Datei 08:00 `Europe/Berlin`, bei verspätetem Start sofort. `.env.example` nennt 21:00.
- `MCP_TOKEN` schützt MCP, Bot-Zugriffe und `/metrics`.
