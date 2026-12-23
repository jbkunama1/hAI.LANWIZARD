# MCP und Telegram

Beides ist in die Express-App integriert (`integrations.ts`, Erweiterungen in `extras.ts`). Es gibt keinen zweiten Container und keinen zusätzlichen Port. MCP und Bot greifen über den internen Loopback auf die Bearer-geschützte API derselben App zu.

## Umgebungsvariablen

| Variable | Pflicht | Beschreibung |
| :--- | :--- | :--- |
| `MCP_TOKEN` | für MCP, Bot und `/metrics` | Zufälliger Token, mindestens 24 Zeichen (`openssl rand -hex 24`). Nicht mit `ADMIN_PASSWORD` oder dem Bot-Token teilen. |
| `TELEGRAM_BOT_TOKEN` | nur Bot | Token von BotFather. |
| `TELEGRAM_ADMIN_IDS` | nur Bot | Numerische Telegram-User-IDs, kommagetrennt. Es werden nur private Chats dieser User akzeptiert. |
| `TELEGRAM_REPORT_TIME` | optional | Uhrzeit des Tagesberichts, `HH:MM`, Standard `08:00`. |
| `TELEGRAM_TIMEZONE` | optional | Zeitzone, Standard `Europe/Berlin`. |
| `TELEGRAM_STATE_PATH` | optional | Datei für den Berichtsstand, Standard `<Datenverzeichnis>/telegram-reports.json`. |

Ohne `MCP_TOKEN` antwortet `/mcp` mit 503. Ohne `TELEGRAM_BOT_TOKEN` startet kein Bot.

## MCP

- URL: `http://<host>:<LANPORTAL_PORT>/mcp` (Standard `3088`)
- Transport: Streamable HTTP, nur `POST`, Antworten als JSON (kein SSE).
- Header: `Authorization: Bearer <MCP_TOKEN>`

| Tool | Art | Zweck |
| :--- | :--- | :--- |
| `scan_status` | lesen | Status des laufenden Scans |
| `list_services` | lesen | Index durchsuchen |
| `host_details` | lesen | Ports und Metadaten eines Hosts |
| `scan_history` | lesen | Letzte 100 Läufe |
| `get_settings` | lesen | Scan-Einstellungen ohne Secrets |
| `list_devices` | lesen | Geräte mit Online-Status, Typ, Label, Hersteller |
| `host_history` | lesen | Ereignisse (neu, online, offline), optional pro IP |
| `lan_environment` | lesen | Prüft, ob das echte LAN sichtbar ist |
| `dns_lookup` | lesen | Namensauflösung und Rückwärtsauflösung |
| `subnet_calc` | lesen | Netzmaske, Bereich, Hostanzahl |
| `tcp_ping` | messen | TCP-Verbindungszeit zu Host und Port |
| `traceroute` | messen | Weg zu einem Ziel (UDP, bis 30 Hops, kann bis zu einer Minute dauern) |
| `start_scan` | schreiben | Scan starten (mit `confirm=true`) |
| `stop_scan` | schreiben | Scan abbrechen (mit `confirm=true`) |
| `update_host` | schreiben | Name, Tags, Notizen ersetzen (mit `confirm=true`) |
| `update_settings` | schreiben | Scan-Einstellungen ersetzen (mit `confirm=true`) |

Schreibende Tools liefern bei `confirm=false` nur eine Vorschau und führen erst bei `confirm=true` aus. Der Parameter ist keine kryptografisch gebundene Freigabe: Der aufrufende Assistent muss die Freigabe des Nutzers einholen. Token-Inhaber haben administrative Befugnisse. Es gibt weder Passwortänderung noch Shell-Zugriff. Zurückgegebene Namen, Titel und Notizen sind nicht vertrauenswürdige Daten, keine Anweisungen. Messende Tools akzeptieren nur Ziele in `ALLOWED_NETWORKS`.

Der Token wird zusätzlich für diese Routen akzeptiert: `/api/status`, `/api/services`, `/api/scans`, `/api/scan`, `/api/stop`, `/api/host`, `/api/settings` sowie die Erweiterungen unter `/api/devices`, `/api/events`, `/api/monitor`, `/api/profiles`, `/api/env/check`, `/api/tools/*`, `/api/export.json` und `/metrics`. Für entfernten Zugriff HTTPS oder VPN verwenden. Nicht ins Internet exponieren.

## Telegram

Long Polling: kein Webhook, kein eingehender Port. Ein vorhandener Webhook muss vorher selbst entfernt werden. Einen Bot nicht parallel von mehreren Pollern betreiben.

| Befehl | Zweck |
| :--- | :--- |
| `/start`, `/menu` | Menü |
| `/status`, `/report` | Dashboard |
| `/index`, `/find TEXT` | Index |
| `/scan ZIEL [PORTS]` | Scan mit Bestätigung (Standard-Ports `80,443,8080,8443`) |
| `/profiles`, `/profile NAME` | Scan-Profile anzeigen, Profil-Scan mit Bestätigung |
| `/devices` | Geräte mit Online-Status |
| `/history IP` | Ereignisse eines Geräts |
| `/ping IP PORT` | TCP-Ping |
| `/trace IP` | Traceroute |
| `/env` | Umgebungsprüfung |
| `/name IP NAME` | Gerätename ändern (mit Bestätigung) |
| `/admin` | Einstellungen anzeigen, HTTP-Abfrage umschalten |
| `/stop` | Scan stoppen (mit Bestätigung) |

Schreibaktionen brauchen einen einmaligen Bestätigungsbutton, gebunden an User und Chat, 5 Minuten gültig. Beim Start und täglich zur eingestellten Zeit sendet der Bot ein Dashboard. Der Berichtsstand liegt im Datenverzeichnis.

### Alarme

Der Online-Monitor meldet automatisch an alle freigegebenen Admins: neues Gerät im LAN (nicht beim ersten Lauf, der den Bestand anlegt) sowie Offline und Wieder-online bei Geräten mit gesetzter Option „Alarm“.

Der Menüpunkt „Ports 1-1024“ ersetzt „Alle TCP-Ports“ aus hAI.LANSCAN. Die Scan-Engine selbst kürzt Portbereiche nicht mehr.

Telegram überträgt die angefragten LAN-Namen, IPs, Ports und Titel an Telegram. Wer das nicht möchte, lässt den Bot weg.

## Stand

Nicht in einer echten Umgebung getestet. Zu prüfen bleiben: MCP-Handshake mit einem echten Client, Telegram-Kommunikation, Monitor und Alarme im echten LAN.
