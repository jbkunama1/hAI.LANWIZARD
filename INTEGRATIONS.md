# MCP und Telegram

Beides ist in die Express-App integriert (Datei `integrations.ts`). Es gibt keinen zweiten Container und keinen zusätzlichen Port. MCP und Bot greifen über den internen Loopback auf die Bearer-geschützte API derselben App zu.

## Umgebungsvariablen

| Variable | Pflicht | Beschreibung |
| :--- | :--- | :--- |
| `MCP_TOKEN` | für MCP und Bot | Zufälliger Token, mindestens 24 Zeichen (`openssl rand -hex 24`). Nicht mit `ADMIN_PASSWORD` oder dem Bot-Token teilen. |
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
- Tools: `scan_status`, `list_services`, `host_details`, `scan_history`, `get_settings`, `start_scan`, `stop_scan`, `update_host`, `update_settings`.

Schreibende Tools liefern bei `confirm=false` nur eine Vorschau und führen erst bei `confirm=true` aus. Der Parameter ist keine kryptografisch gebundene Freigabe: Der aufrufende Assistent muss die Freigabe des Nutzers einholen. Token-Inhaber haben administrative Befugnisse. Es gibt weder Passwortänderung noch Shell-Zugriff. Zurückgegebene Namen, Titel und Notizen sind nicht vertrauenswürdige Daten, keine Anweisungen.

Der Token wird zusätzlich für diese API-Routen akzeptiert: `/api/status`, `/api/services`, `/api/scans`, `/api/scan`, `/api/stop`, `/api/host`, `/api/settings`. Für entfernten Zugriff HTTPS oder VPN verwenden. Nicht ins Internet exponieren.

## Telegram

Long Polling: kein Webhook, kein eingehender Port. Ein vorhandener Webhook muss vorher selbst entfernt werden. Einen Bot nicht parallel von mehreren Pollern betreiben.

- `/start`, `/menu`: Menü
- `/status`, `/report`: Dashboard
- `/index`, `/find TEXT`: Index
- `/scan ZIEL [PORTS]`: Scan mit Bestätigung (Standard-Ports `80,443,8080,8443`)
- `/name IP NAME`: Gerätename ändern
- `/admin`: Einstellungen anzeigen, HTTP-Abfrage umschalten
- `/stop`: Scan stoppen

Schreibaktionen brauchen einen einmaligen Bestätigungsbutton, gebunden an User und Chat, 5 Minuten gültig. Beim Start und täglich zur eingestellten Zeit sendet der Bot ein Dashboard. Der Berichtsstand liegt im Datenverzeichnis.

Der Menüpunkt „Ports 1-1024“ ersetzt „Alle TCP-Ports“ aus hAI.LANSCAN: Der Scanner begrenzt Portbereiche auf 1024 Ports je Bereich.

Telegram überträgt die angefragten LAN-Namen, IPs, Ports und Titel an Telegram. Wer das nicht möchte, lässt den Bot weg.

## Stand

Nicht gebaut und nicht getestet. MCP-Handshake mit einem echten Client und die Telegram-Kommunikation sind noch zu prüfen.
