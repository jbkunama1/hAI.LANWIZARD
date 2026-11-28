"""
Aktualisierte server.py für den gemeinsamen Single-Container (hAI.LANPortal + hAI.LANSCAN).
Behält core.py, discovery.py, MCP-Bearer-Auth und Telegram-Integration zu 100 % unverändert bei.
"""

import os
import secrets
from flask import jsonify, request
import core

app = core.app
TOKEN = os.getenv("MCP_TOKEN", "")
if TOKEN and (len(TOKEN) < 24 or TOKEN.startswith("replace-with")):
    raise RuntimeError("MCP_TOKEN must be random, at least 24 characters, not a placeholder")

ALLOWED = {
    ("GET", "/api/status"),
    ("GET", "/api/services"),
    ("GET", "/api/scans"),
    ("GET", "/api/settings"),
    ("GET", "/api/portal/state"),
    ("POST", "/api/scan"),
    ("POST", "/api/stop"),
    ("POST", "/api/host"),
    ("POST", "/api/settings"),
}

PUBLIC_STATIC = {
    "/static/v1.css",
    "/static/discovery.css",
    "/static/portal.css",
    "/static/theme.js",
}

original = core.protect


def protect():
    if request.endpoint == "static" and request.path in PUBLIC_STATIC:
        return None
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer ") and (request.method, request.path) in ALLOWED:
        supplied = header[7:].encode("utf-8")
        if TOKEN and secrets.compare_digest(supplied, TOKEN.encode("utf-8")):
            return None
        return jsonify(error="Invalid bearer token"), 401
    return original()


app.before_request_funcs[None] = [
    protect if func is original else func
    for func in app.before_request_funcs.get(None, [])
]


@app.get("/api/settings")
def read_settings():
    return jsonify(core.settings())


# 1. Bestehendes Discovery-Modul (unverändert)
from discovery import install as install_discovery
install_discovery(app, core)

# 2. Neues Portal-Modul (Startseite / + Karten-API + 1-Klick-Übernahme)
from portal import install as install_portal
install_portal(app, core)
