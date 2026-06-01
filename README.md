# xhttp-sub-worker

A Cloudflare Worker that fronts a **3x-ui / Xray panel** subscription and upgrades it on the
fly — injecting **warm-pool xmux** and **TLS-hello fragmentation** that the panel's native
`/json` sub structurally cannot carry, serving the right format per client, and supporting
multi-edge failover. The panel stays the source of truth; the worker is a thin, stateless
edge layer that reads a KV snapshot of the panel's output.

Built for keeping VLESS-XHTTP-over-CDN tunnels resilient on hostile/throttling networks.

## Why

- A 3x-ui `/json` subscription **drops client-side `xmux`** (it's a client-only field), so the
  long XHTTP downlink runs as a single connection that stalls under load. The worker re-injects
  a warm-pool `xmux` and the TLS-hello `fragment`.
- **Shadowrocket** can't ingest Xray JSON cleanly (it drops the post-quantum `encryption`), so
  the worker emits a Shadowrocket-dialect link instead — see
  [`SHADOWROCKET-XHTTP.md`](./SHADOWROCKET-XHTTP.md) for the reverse-engineered schema.
- A secret URL path keeps the endpoint unguessable; nothing is enumerable.

## Architecture

```
panel (3x-ui / Xray, source of truth)
   │  sync.py  (reads panel API + sub output)
   ▼
Cloudflare KV   sub:<subId> -> { json, raw, enabled, email, expiry } ; _ipset -> [edge IPs]
   │  worker reads KV (panel-down resilient)
   ▼
Worker on  <cdn-domain>/<SECRET>/*    UA-format + variant injection
   ▼
client (v2box / Xray-core / Shadowrocket)
```

## Formats & knobs

`GET /<SECRET>/<subId>` — format auto-detected by User-Agent (override with `?fmt=`):

| `?fmt=` | output | for |
|---|---|---|
| `v2box` (default) | full Xray JSON (xmux + fragment + balancer) | any Xray-core client (v2box, Streisand, v2rayN, NekoRay) |
| `sr` | Shadowrocket-dialect vless link(s) | Shadowrocket |

Variants: `?v=robust` (default) `| frag-off | xmux-off | mci-tuned | balancer`.
Fine overrides: `?frag=100-200/10-20`, `?xmux=2-3/600-900`, `?alpn=h2`, `?ips=domain|pin|balancer`.
Per-ISP edge sets: `?isp=<name>` reads KV `_ipset_<name>`. `?b64=1` base64-encodes the `sr` output.

`?v=balancer` emits a leastPing balancer (v2box) or a one-link-per-IP failover group (Shadowrocket).

## Setup

1. **KV namespace:** `cd worker && npx wrangler kv namespace create SUBS`.
2. **Config:** `cp worker/wrangler.toml.example worker/wrangler.toml` and fill in `account_id`,
   `SECRET` (`openssl rand -hex 16`), KV id, and a **scoped** route (`<host>/<SECRET>/*` —
   never `<host>/*`).
3. **Deploy:** `cd worker && npx wrangler deploy`.
4. **Populate KV from your panel:** set the env vars in [`sync/sync.py`](./sync/sync.py) and run it
   (`--dry-run` first). Re-run after adding/editing a panel client.
5. **Subscribe** a client to `https://<cdn-domain>/<SECRET>/<subId>?fmt=v2box`.

## Tests

```
cd worker && npm install && npm test
```

Pure-function tests (format selection, v2box injection, Shadowrocket link building) run against
dummy fixtures — no real config.

## License

MIT — see [LICENSE](./LICENSE).
