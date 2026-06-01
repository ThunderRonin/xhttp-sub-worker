#!/usr/bin/env python3
"""Sync a 3x-ui / Xray panel's per-client subscription output into Cloudflare KV.

The worker reads from KV (panel-down resilient) and injects xmux/fragment/format.
This script is the only thing that talks to the panel. Run it after adding/editing
a client, or on a timer.

Config via environment:
  PANEL_BASE        e.g. https://panel.example.com/<webBasePath>   (no trailing slash)
  PANEL_USER        panel admin username
  PANEL_PASS        panel admin password
  PANEL_INBOUND_ID  inbound id holding the clients (default: 2)
  SUB_JSON_TMPL     URL template for the /json sub, with {subId}
                    e.g. https://panel.example.com/<jsonPath>/{subId}
  SUB_RAW_TMPL      URL template for the raw (base64 vless list) sub, with {subId}
  SUB_CA_CERT       optional path to a CA/cert PEM to trust for the sub endpoint.
                    Use this for a self-signed panel sub cert (pin it) instead of
                    disabling verification. TLS verification is always ON.
  CF_ACCOUNT_ID     Cloudflare account id
  CF_KV_NAMESPACE   KV namespace id (binding SUBS)
  CF_API_TOKEN      Cloudflare API token (Workers KV Storage:Edit)
  IPSET             optional comma-separated clean edge IPs -> stored at KV "_ipset"

Usage: python3 sync.py [--dry-run]
"""
import base64
import http.cookiejar
import json
import os
import re
import ssl
import sys
import urllib.parse
import urllib.request

DRY = "--dry-run" in sys.argv

BASE = os.environ["PANEL_BASE"].rstrip("/")
USER = os.environ["PANEL_USER"]
PASS = os.environ["PANEL_PASS"]
INBOUND_ID = int(os.environ.get("PANEL_INBOUND_ID", "2"))
SUB_JSON_TMPL = os.environ["SUB_JSON_TMPL"]
SUB_RAW_TMPL = os.environ["SUB_RAW_TMPL"]
SUB_CA_CERT = os.environ.get("SUB_CA_CERT", "")
ACCT = os.environ["CF_ACCOUNT_ID"]
KVID = os.environ["CF_KV_NAMESPACE"]
TOK = os.environ["CF_API_TOKEN"]
IPSET = [ip.strip() for ip in os.environ.get("IPSET", "").split(",") if ip.strip()]

_ctx = ssl.create_default_context()
if SUB_CA_CERT:
    _ctx.load_verify_locations(SUB_CA_CERT)   # trust a pinned self-signed panel cert (verification stays on)

cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(cj),
    urllib.request.HTTPSHandler(context=_ctx),
)
op.addheaders = [("User-Agent", "xhttp-sub-worker-sync")]


def pget(path, csrf=None):
    req = urllib.request.Request(BASE + path)
    if csrf:
        req.add_header("X-CSRF-Token", csrf)
    with op.open(req, timeout=20) as r:
        return r.read().decode("utf-8", "ignore")


def ppost(path, data, csrf):
    req = urllib.request.Request(BASE + path, data=urllib.parse.urlencode(data).encode())
    req.add_header("X-CSRF-Token", csrf)
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    with op.open(req, timeout=30) as r:
        return r.read().decode("utf-8", "ignore")


def login():
    html = pget("/")
    m = re.search(r'name="csrf-token"\s+content="([^"]+)"', html)
    csrf = m.group(1) if m else None
    if '"success":true' not in ppost("/login", {"username": USER, "password": PASS}, csrf):
        sys.exit("panel login failed")
    html = pget("/panel/")
    m2 = re.search(r'name="csrf-token"\s+content="([^"]+)"', html)
    return m2.group(1) if m2 else csrf


def clients(csrf):
    data = json.loads(pget("/panel/api/inbounds/list", csrf))
    for ib in data.get("obj", []):
        if ib.get("id") != INBOUND_ID:
            continue
        settings = ib.get("settings")
        s = settings if isinstance(settings, dict) else json.loads(settings)
        return s.get("clients", [])
    return []


def fetch(url):
    with op.open(urllib.request.Request(url), timeout=20) as r:
        return r.read().decode("utf-8", "ignore")


def sub_bytes(subid):
    j = fetch(SUB_JSON_TMPL.format(subId=subid))
    raw_b64 = fetch(SUB_RAW_TMPL.format(subId=subid))
    try:
        raw = base64.b64decode(raw_b64).decode("utf-8", "ignore")
    except Exception:
        raw = raw_b64
    return j, raw


def kv_put(key, value):
    if DRY:
        print(f"[dry] PUT {key} ({len(value)} bytes)")
        return
    url = (f"https://api.cloudflare.com/client/v4/accounts/{ACCT}"
           f"/storage/kv/namespaces/{KVID}/values/{urllib.parse.quote(key, safe='')}")
    req = urllib.request.Request(url, data=value.encode(), method="PUT")
    req.add_header("Authorization", "Bearer " + TOK)
    with urllib.request.urlopen(req, timeout=30) as r:
        print(f"PUT {key} -> {r.status}")


def main():
    csrf = login()
    if IPSET:
        kv_put("_ipset", json.dumps(IPSET))
    n = 0
    for c in clients(csrf):
        subid = c.get("subId")
        if not subid:
            continue
        j, raw = sub_bytes(subid)
        rec = {"json": j, "raw": raw, "enabled": bool(c.get("enable", True)),
               "email": c.get("email", ""), "expiry": c.get("expiryTime", 0)}
        kv_put(f"sub:{subid}", json.dumps(rec))
        n += 1
    print(f"synced {n} client(s)")


if __name__ == "__main__":
    main()
