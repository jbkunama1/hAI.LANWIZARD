"""
hAI.LANPortal – Drop-in Flask/SQLite Plugin für hAI.LANSCAN.

Integriert ein vollwertiges, mobile-freundliches LAN-Kartenportal direkt in
hAI.LANSCAN, ohne core.py oder discovery.py zu verändern.
Nutzt dieselbe SQLite-Datenbank (/data), Session-Authentifizierung, CSRF-Prüfung
und das 8-Theme-System (Ocean/Forest/Sunset/Violet × Hell/Dunkel).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from urllib.parse import urlparse
from flask import jsonify, render_template, request, session


DEFAULT_GROUPS = [
    ("Netzwerk & Core", "router", 10),
    ("Server & Container", "server", 20),
    ("Smart Home", "home", 30),
    ("Medien & Speicher", "hard-drive", 40),
    ("KI & Tools", "cpu", 50),
]

ALLOWED_ICONS = {
    "globe", "server", "router", "home", "shield", "hard-drive",
    "cpu", "tv", "database", "terminal", "radio", "wrench",
    "folder", "lock", "activity", "layers",
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _safe_http_url(raw: str) -> str:
    url = (raw or "").strip()
    if not url or len(url) > 2048:
        raise ValueError("URL ist erforderlich (max. 2048 Zeichen).")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Nur gültige http:// oder https:// URLs sind erlaubt.")
    return url


def _guess_group_name(title: str, service: str, port: int) -> str:
    hay = f"{title} {service}".lower()
    if any(k in hay for k in ("fritz", "router", "pihole", "pi-hole", "adguard", "opnsense", "unifi", "dhcp")):
        return "Netzwerk & Core"
    if any(k in hay for k in ("home assistant", "fhem", "zigbee", "mqtt", "tasmota", "shelly", "esphome")) or port in (8123, 8083):
        return "Smart Home"
    if any(k in hay for k in ("plex", "jellyfin", "nas", "synology", "nextcloud", "filebrowser", "immich", "mp3")):
        return "Medien & Speicher"
    if any(k in hay for k in ("ollama", "open webui", "llama", "llm", "mcp", "vault", "chat", "ai")):
        return "KI & Tools"
    return "Server & Container"


def _guess_icon(title: str, service: str, port: int) -> str:
    hay = f"{title} {service}".lower()
    if any(k in hay for k in ("fritz", "router", "unifi", "opnsense")):
        return "router"
    if any(k in hay for k in ("pihole", "pi-hole", "adguard", "vault", "auth")):
        return "shield"
    if any(k in hay for k in ("home", "fhem", "shelly", "zigbee")) or port in (8123, 8083):
        return "home"
    if any(k in hay for k in ("nas", "synology", "file", "nextcloud", "drive")):
        return "hard-drive"
    if any(k in hay for k in ("plex", "jellyfin", "tv", "media", "mp3")):
        return "tv"
    if any(k in hay for k in ("ollama", "llama", "llm", "ai", "mcp")):
        return "cpu"
    if port == 22 or "ssh" in hay:
        return "terminal"
    return "server"


def install(app, core) -> None:
    """Registriert SQLite-Tabellen, Portal-Startseite und REST-API an der bestehenden LANSCAN-App."""

    # 1. Additive SQLite-Tabellen in derselben /data-Datenbank anlegen
    with core.db(True) as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS portal_groups(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                icon TEXT NOT NULL DEFAULT 'layers',
                sort_order INTEGER NOT NULL DEFAULT 100,
                collapsed INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS portal_cards(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                url TEXT NOT NULL,
                subtitle TEXT NOT NULL DEFAULT '',
                group_id INTEGER REFERENCES portal_groups(id) ON DELETE SET NULL,
                icon TEXT NOT NULL DEFAULT 'globe',
                source_ip TEXT NOT NULL DEFAULT '',
                source_port INTEGER,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 100,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS portal_dismissed(
                ip TEXT NOT NULL,
                port INTEGER NOT NULL,
                dismissed_at TEXT NOT NULL,
                PRIMARY KEY(ip, port)
            );
            """
        )
        existing_groups = c.execute("SELECT COUNT(*) FROM portal_groups").fetchone()[0]
        if existing_groups == 0:
            for name, icon, order in DEFAULT_GROUPS:
                c.execute(
                    "INSERT OR IGNORE INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)",
                    (name, icon, order),
                )

    # 2. Bestehende LANSCAN-Startseite auf /scanner verschieben, ohne core.py zu ändern
    original_index = app.view_functions.get("index")

    def portal_home():
        return render_template(
            "portal.html",
            config=core.settings(),
            csrf=session.get("csrf", ""),
        )

    app.view_functions["index"] = portal_home

    @app.get("/portal")
    def portal_alias():
        return portal_home()

    @app.get("/scanner")
    def scanner_view():
        if original_index is None:
            return render_template("v1.html", login=False, config=core.settings(), csrf=session.get("csrf", ""))
        return original_index()

    # 3. Portal-Status inkl. Live-Verknüpfung zu LANSCAN-Services und Vorschlägen
    @app.get("/api/portal/state")
    def portal_state():
        with core.db() as c:
            groups = [
                dict(r)
                for r in c.execute(
                    "SELECT id, name, icon, sort_order, collapsed FROM portal_groups ORDER BY sort_order, id"
                )
            ]
            cards = [
                dict(r)
                for r in c.execute(
                    """
                    SELECT
                        pc.id, pc.title, pc.url, pc.subtitle, pc.group_id, pc.icon,
                        pc.source_ip, pc.source_port, pc.is_pinned, pc.sort_order,
                        pc.notes, pc.created_at, pc.updated_at,
                        s.http_status AS live_http_status,
                        s.last_seen AS live_last_seen,
                        s.title AS live_title,
                        s.service AS live_service,
                        h.name AS host_name
                    FROM portal_cards pc
                    LEFT JOIN services s
                        ON pc.source_ip != '' AND pc.source_ip = s.ip AND pc.source_port = s.port
                    LEFT JOIN hosts h
                        ON pc.source_ip != '' AND pc.source_ip = h.ip
                    ORDER BY pc.is_pinned DESC, pc.sort_order ASC, pc.id ASC
                    """
                )
            ]

            linked_pairs = {
                (r["source_ip"], r["source_port"])
                for r in cards
                if r["source_ip"] and r["source_port"] is not None
            }
            dismissed_pairs = {
                (r["ip"], r["port"])
                for r in c.execute("SELECT ip, port FROM portal_dismissed")
            }

            raw_services = c.execute(
                """
                SELECT s.ip, s.port, s.service, s.url, s.title, s.http_status, s.server,
                       s.first_seen, s.last_seen, COALESCE(h.name, '') AS host_name
                FROM services s
                LEFT JOIN hosts h ON h.ip = s.ip
                ORDER BY
                    CASE WHEN s.url != '' THEN 0 ELSE 1 END,
                    s.last_seen DESC, s.ip ASC, s.port ASC
                """
            ).fetchall()

            suggestions = []
            for row in raw_services:
                key = (row["ip"], row["port"])
                if key in linked_pairs or key in dismissed_pairs:
                    continue
                item = dict(row)
                display_title = (
                    item["title"].strip()
                    or item["host_name"].strip()
                    or f"{item['service'].upper()} ({item['ip']})"
                )
                item["suggested_title"] = display_title[:80]
                item["suggested_url"] = item["url"] or (
                    f"{'https' if item['port'] in (443, 8443, 9443) else 'http'}://{item['ip']}:{item['port']}/"
                )
                item["suggested_group"] = _guess_group_name(display_title, item["service"], item["port"])
                item["suggested_icon"] = _guess_icon(display_title, item["service"], item["port"])
                suggestions.append(item)

        return jsonify(
            groups=groups,
            cards=cards,
            suggestions=suggestions,
            dismissed_count=len(dismissed_pairs),
        )

    # 4. Karten CRUD
    @app.post("/api/portal/cards")
    def create_portal_card():
        try:
            d = request.get_json(force=True) or {}
            title = str(d.get("title", "")).strip()[:120]
            if not title:
                raise ValueError("Titel ist erforderlich.")
            url = _safe_http_url(str(d.get("url", "")))
            subtitle = str(d.get("subtitle", "")).strip()[:200]
            notes = str(d.get("notes", "")).strip()[:2000]
            icon = str(d.get("icon", "globe")).strip()
            if icon not in ALLOWED_ICONS:
                icon = "globe"
            group_id = d.get("group_id")
            group_id = int(group_id) if group_id not in (None, "") else None
            is_pinned = 1 if d.get("is_pinned") else 0
            sort_order = int(d.get("sort_order", 100))
            source_ip = str(d.get("source_ip", "")).strip()[:64]
            source_port = d.get("source_port")
            source_port = int(source_port) if source_port not in (None, "") else None
            now = _utc_now()

            with core.db(True) as c:
                cur = c.execute(
                    """
                    INSERT INTO portal_cards(
                        title, url, subtitle, group_id, icon,
                        source_ip, source_port, is_pinned, sort_order,
                        notes, created_at, updated_at
                    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (
                        title, url, subtitle, group_id, icon,
                        source_ip, source_port, is_pinned, sort_order,
                        notes, now, now,
                    ),
                )
                card_id = cur.lastrowid
                if source_ip and source_port is not None:
                    c.execute(
                        "DELETE FROM portal_dismissed WHERE ip=? AND port=?",
                        (source_ip, source_port),
                    )
            return jsonify(ok=True, id=card_id), 201
        except (ValueError, TypeError) as exc:
            return jsonify(error=str(exc)), 400

    @app.put("/api/portal/cards/<int:card_id>")
    def update_portal_card(card_id: int):
        try:
            d = request.get_json(force=True) or {}
            title = str(d.get("title", "")).strip()[:120]
            if not title:
                raise ValueError("Titel ist erforderlich.")
            url = _safe_http_url(str(d.get("url", "")))
            subtitle = str(d.get("subtitle", "")).strip()[:200]
            notes = str(d.get("notes", "")).strip()[:2000]
            icon = str(d.get("icon", "globe")).strip()
            if icon not in ALLOWED_ICONS:
                icon = "globe"
            group_id = d.get("group_id")
            group_id = int(group_id) if group_id not in (None, "") else None
            is_pinned = 1 if d.get("is_pinned") else 0
            sort_order = int(d.get("sort_order", 100))

            with core.db(True) as c:
                res = c.execute(
                    """
                    UPDATE portal_cards
                    SET title=?, url=?, subtitle=?, group_id=?, icon=?,
                        is_pinned=?, sort_order=?, notes=?, updated_at=?
                    WHERE id=?
                    """,
                    (title, url, subtitle, group_id, icon, is_pinned, sort_order, notes, _utc_now(), card_id),
                )
                if res.rowcount == 0:
                    return jsonify(error="Karte nicht gefunden"), 404
            return jsonify(ok=True)
        except (ValueError, TypeError) as exc:
            return jsonify(error=str(exc)), 400

    @app.delete("/api/portal/cards/<int:card_id>")
    def delete_portal_card(card_id: int):
        with core.db(True) as c:
            res = c.execute("DELETE FROM portal_cards WHERE id=?", (card_id,))
            if res.rowcount == 0:
                return jsonify(error="Karte nicht gefunden"), 404
        return jsonify(ok=True)

    # 5. Ein-Klick-Übernahme aus LANSCAN-Funden + Vorschlag ignorieren
    @app.post("/api/portal/promote")
    def promote_service():
        try:
            d = request.get_json(force=True) or {}
            ip = str(d.get("ip", "")).strip()
            port = int(d.get("port"))
            if not ip or not (1 <= port <= 65535):
                raise ValueError("Ungültige IP oder Portnummer.")

            with core.db(True) as c:
                existing = c.execute(
                    "SELECT id FROM portal_cards WHERE source_ip=? AND source_port=?",
                    (ip, port),
                ).fetchone()
                if existing:
                    return jsonify(ok=True, id=existing["id"], already_exists=True)

                svc = c.execute(
                    """
                    SELECT s.ip, s.port, s.service, s.url, s.title, s.server,
                           COALESCE(h.name, '') AS host_name
                    FROM services s
                    LEFT JOIN hosts h ON h.ip = s.ip
                    WHERE s.ip=? AND s.port=?
                    """,
                    (ip, port),
                ).fetchone()
                if not svc:
                    return jsonify(error="Scan-Fund nicht gefunden"), 404

                raw_title = (
                    str(d.get("title") or "").strip()
                    or svc["title"].strip()
                    or svc["host_name"].strip()
                    or f"{svc['service'].upper()} · {ip}"
                )[:120]
                raw_url = str(d.get("url") or "").strip() or svc["url"] or (
                    f"{'https' if port in (443, 8443, 9443) else 'http'}://{ip}:{port}/"
                )
                url = _safe_http_url(raw_url)
                subtitle = str(d.get("subtitle") or "").strip() or (
                    svc["host_name"].strip() or svc["server"].strip() or f"{svc['service']} auf Port {port}"
                )[:200]
                icon = str(d.get("icon") or "").strip() or _guess_icon(raw_title, svc["service"], port)
                if icon not in ALLOWED_ICONS:
                    icon = "server"

                group_id = d.get("group_id")
                if group_id not in (None, ""):
                    group_id = int(group_id)
                else:
                    guess_name = _guess_group_name(raw_title, svc["service"], port)
                    grp = c.execute("SELECT id FROM portal_groups WHERE name=?", (guess_name,)).fetchone()
                    if not grp:
                        grp = c.execute("SELECT id FROM portal_groups ORDER BY sort_order, id LIMIT 1").fetchone()
                    group_id = grp["id"] if grp else None

                now = _utc_now()
                cur = c.execute(
                    """
                    INSERT INTO portal_cards(
                        title, url, subtitle, group_id, icon,
                        source_ip, source_port, is_pinned, sort_order,
                        notes, created_at, updated_at
                    ) VALUES(?,?,?,?,?,?,?,0,100,'',?,?)
                    """,
                    (raw_title, url, subtitle, group_id, icon, ip, port, now, now),
                )
                c.execute("DELETE FROM portal_dismissed WHERE ip=? AND port=?", (ip, port))
                return jsonify(ok=True, id=cur.lastrowid), 201
        except (ValueError, TypeError) as exc:
            return jsonify(error=str(exc)), 400

    @app.post("/api/portal/dismiss")
    def dismiss_suggestion():
        try:
            d = request.get_json(force=True) or {}
            ip = str(d.get("ip", "")).strip()
            port = int(d.get("port"))
            if not ip or not (1 <= port <= 65535):
                raise ValueError("Ungültige IP oder Portnummer.")
            with core.db(True) as c:
                c.execute(
                    "INSERT OR REPLACE INTO portal_dismissed(ip, port, dismissed_at) VALUES(?,?,?)",
                    (ip, port, _utc_now()),
                )
            return jsonify(ok=True)
        except (ValueError, TypeError) as exc:
            return jsonify(error=str(exc)), 400

    @app.post("/api/portal/dismiss/reset")
    def reset_dismissed():
        with core.db(True) as c:
            c.execute("DELETE FROM portal_dismissed")
        return jsonify(ok=True)

    # 6. Gruppen CRUD
    @app.post("/api/portal/groups")
    def create_group():
        try:
            d = request.get_json(force=True) or {}
            name = str(d.get("name", "")).strip()[:80]
            if not name:
                raise ValueError("Gruppenname ist erforderlich.")
            icon = str(d.get("icon", "layers")).strip()
            if icon not in ALLOWED_ICONS:
                icon = "layers"
            sort_order = int(d.get("sort_order", 100))
            with core.db(True) as c:
                cur = c.execute(
                    "INSERT INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)",
                    (name, icon, sort_order),
                )
                return jsonify(ok=True, id=cur.lastrowid), 201
        except Exception as exc:
            return jsonify(error=str(exc)), 400

    @app.delete("/api/portal/groups/<int:gid>")
    def delete_group(gid: int):
        with core.db(True) as c:
            c.execute("UPDATE portal_cards SET group_id=NULL WHERE group_id=?", (gid,))
            res = c.execute("DELETE FROM portal_groups WHERE id=?", (gid,))
            if res.rowcount == 0:
                return jsonify(error="Gruppe nicht gefunden"), 404
        return jsonify(ok=True)

    # 7. Backup & Restore (JSON)
    @app.get("/api/portal/backup")
    def portal_backup():
        with core.db() as c:
            groups = [dict(r) for r in c.execute("SELECT name, icon, sort_order FROM portal_groups ORDER BY sort_order, id")]
            cards = [
                dict(r)
                for r in c.execute(
                    """
                    SELECT pc.title, pc.url, pc.subtitle, COALESCE(pg.name, '') AS group_name,
                           pc.icon, pc.source_ip, pc.source_port, pc.is_pinned, pc.sort_order, pc.notes
                    FROM portal_cards pc
                    LEFT JOIN portal_groups pg ON pg.id = pc.group_id
                    ORDER BY pc.sort_order, pc.id
                    """
                )
            ]
        return jsonify(version=1, exported_at=_utc_now(), groups=groups, cards=cards)

    @app.post("/api/portal/restore")
    def portal_restore():
        try:
            d = request.get_json(force=True) or {}
            groups = d.get("groups", [])
            cards = d.get("cards", [])
            if not isinstance(groups, list) or not isinstance(cards, list):
                raise ValueError("Ungültiges Backup-Format.")
            now = _utc_now()
            with core.db(True) as c:
                name_to_id = {
                    r["name"]: r["id"]
                    for r in c.execute("SELECT id, name FROM portal_groups")
                }
                for g in groups:
                    gname = str(g.get("name", "")).strip()[:80]
                    if not gname or gname in name_to_id:
                        continue
                    gicon = str(g.get("icon", "layers")).strip()
                    if gicon not in ALLOWED_ICONS:
                        gicon = "layers"
                    cur = c.execute(
                        "INSERT INTO portal_groups(name, icon, sort_order) VALUES(?,?,?)",
                        (gname, gicon, int(g.get("sort_order", 100))),
                    )
                    name_to_id[gname] = cur.lastrowid

                imported = 0
                for item in cards:
                    title = str(item.get("title", "")).strip()[:120]
                    if not title:
                        continue
                    url = _safe_http_url(str(item.get("url", "")))
                    gname = str(item.get("group_name", "")).strip()
                    gid = name_to_id.get(gname)
                    icon = str(item.get("icon", "globe")).strip()
                    if icon not in ALLOWED_ICONS:
                        icon = "globe"
                    c.execute(
                        """
                        INSERT INTO portal_cards(
                            title, url, subtitle, group_id, icon,
                            source_ip, source_port, is_pinned, sort_order,
                            notes, created_at, updated_at
                        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        (
                            title,
                            url,
                            str(item.get("subtitle", "")).strip()[:200],
                            gid,
                            icon,
                            str(item.get("source_ip", "")).strip()[:64],
                            int(item["source_port"]) if item.get("source_port") not in (None, "") else None,
                            1 if item.get("is_pinned") else 0,
                            int(item.get("sort_order", 100)),
                            str(item.get("notes", "")).strip()[:2000],
                            now,
                            now,
                        ),
                    )
                    imported += 1
            return jsonify(ok=True, imported=imported)
        except (ValueError, TypeError, json.JSONDecodeError) as exc:
            return jsonify(error=str(exc)), 400
