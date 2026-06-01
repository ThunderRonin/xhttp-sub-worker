# Shadowrocket VLESS-XHTTP link schema (reverse-engineered)

Shadowrocket has no public docs for its VLESS-XHTTP link format. This is the schema,
reverse-engineered by manually building a config in Shadowrocket (every field toggled on)
and decoding its export. Documented here so others don't have to.

## Link shape

```
vless://BASE64("<encryption>:<uuid>@<host>:<port>")?obfs=xhttp&obfsParam=<json>&mode=auto&tls=1&peer=<sni>&sni=<sni>&alpn=h2&udp=1&path=<path>&reserved=<fragment>
```

- The **whole `encryption:uuid@host:port` string is one base64 blob** after `vless://`.
  Do **not** base64 only `encryption:uuid` and leave `@host` outside — Shadowrocket then
  fails to parse it and dumps the blob into its `password` field with an empty method,
  losing the encryption.
- For VLESS: **`encryption` = the "method" slot, `uuid` = the "password" slot.** With
  post-quantum VLESS encryption this is the full `mlkem768x25519plus.native.0rtt.<pubkey>`
  string in the method slot.
- Transport is keyed by **`obfs=xhttp`** (not `type=xhttp`, which is the standard Xray
  share-link form).
- `peer` / `sni` carry the TLS SNI (keep your real domain even when the address is a bare IP).

## obfsParam

```json
{ "": { <flat xhttp "extra" fields> }, "Host": "<domain>" }
```

The empty-string key holds the xhttp **`extra`** object. **xmux fields live FLAT here** —
**not** nested under an `"xmux"` object:

```json
{ "": {
    "xPaddingBytes": "100-1000",
    "scMaxEachPostBytes": "1000000",
    "maxConnections": "2-3",
    "hMaxReusableSecs": "600-900"
  },
  "Host": "cdn.example.com" }
```

Full set of `extra` keys Shadowrocket recognizes (from its own export):
`hKeepAlivePeriod, cMaxReuseTimes, downloadTargetPort, uplinkDataKey, downloadServerName,
uplinkChunkSize, maxConcurrency, scMaxEachPostBytes, hMaxReusableSecs, downloadHTTPHost,
noGRPCHeader, xPaddingHeader, xPaddingObfsMode, xPaddingKey, xPaddingBytes, sessionKey,
maxConnections, seqKey, downloadTargetHost`.

## Fragment

TLS-hello fragmentation is a **top-level `reserved`** field/param, formatted
`"<flag>,<length>,<interval>"` — e.g. `1,100-200,10-20`.

## Gotchas

- **Importing an Xray JSON config into Shadowrocket drops the VLESS `encryption`** (it parses
  the transport/xmux but not the post-quantum encryption field). Use the **link** form above,
  which carries the encryption in the base64 userinfo, for a server that requires it.
- **Multi-IP failover:** emit **one link per edge IP** in the subscription. Shadowrocket
  imports them as a group; set the group to URL-Test / Fallback to rotate. (A single link is
  one proxy — no rotation.)
- Whether Shadowrocket's engine *applies* xmux/fragment at runtime (vs just storing them) is
  not documented; verify empirically on-device.
