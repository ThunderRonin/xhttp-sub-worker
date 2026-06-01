function b64unpadded(s) {
  return btoa(s).replace(/=+$/, "");
}

// xmux fields live FLAT in the xhttp "extra" object (verified from Shadowrocket's own export:
// maxConnections / hMaxReusableSecs / maxConcurrency / cMaxReuseTimes / hKeepAlivePeriod are
// top-level keys in obfsParam[""], NOT nested under an "xmux" object).
function xmuxFields(spec) {
  if (!spec || spec === "off") return null;
  const [maxConnections, hMaxReusableSecs] = spec.split("/");
  return { maxConnections, hMaxReusableSecs };
}

// Shadowrocket encodes XHTTP fragment in its top-level `reserved` field as "<flag>,<length>,<interval>"
// (observed: SR emits "1,100-200,10-20" from our tlshello 100-200/10-20).
function fragReserved(spec) {
  if (!spec || spec === "off") return null;
  if (spec === "keep") return "1,100-200,10-20";
  const p = spec.split("/");
  if (p.length === 2) return `1,${p[0]},${p[1]}`;   // "L/I"
  return `1,${p[1]},${p[2]}`;                         // "packets/L/I" -> use L,I
}

function parseRaw(line) {
  const u = new URL(line.trim());                    // vless://<uuid>@<host>:<port>?...
  return {
    uuid: u.username,
    host: u.hostname,                                // domain — stays SNI/Host/peer
    enc: u.searchParams.get("encryption") || "none",
    path: u.searchParams.get("path") || "/",
  };
}

// Shadowrocket VLESS link schema (reverse-engineered from SR's own export):
//   vless://BASE64("<encryption>:<uuid>@<host>:<port>")?obfs=xhttp&obfsParam=...&...
// encryption = the "method" slot, uuid = the "password" slot; host:port is INSIDE the base64.
function buildLink({ uuid, enc, host, path }, addr, opts) {
  const extra = { xPaddingBytes: "100-1000", scMaxEachPostBytes: "1000000" };
  const xm = xmuxFields(opts.xmux);
  if (xm) Object.assign(extra, xm);                  // FLAT: maxConnections + hMaxReusableSecs
  const obfsParam = JSON.stringify({ "": extra, Host: host });
  const userinfo = b64unpadded(`${enc}:${uuid}@${addr}:443`);  // whole cred@host:port b64'd
  const q = {
    obfs: "xhttp", obfsParam, path, mode: "auto", tls: "1",
    peer: host, sni: host, alpn: "h2", udp: "1",
    remarks: addr === host ? host : `${host}@${addr}`,
  };
  const reserved = fragReserved(opts.frag);
  if (reserved) q.reserved = reserved;
  return `vless://${userinfo}?${new URLSearchParams(q).toString()}`;  // NO @host — it's in the b64
}

// opts: { xmux?: "2-3/600-900"|"off", frag?: "keep"|"off"|"L/I"|"packets/L/I",
//         ip?: "<clean ip>", ips?: ["<ip>", ...] }
// ips (array) -> one link PER ip => Shadowrocket imports them as a failover GROUP (rotation).
export function toShadowrocket(raw, opts = {}) {
  const lines = raw.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("vless://"));
  const out = [];
  for (const line of lines) {
    const parsed = parseRaw(line);
    const targets = (opts.ips && opts.ips.length) ? opts.ips : [opts.ip || parsed.host];
    for (const addr of targets) out.push(buildLink(parsed, addr, opts));
  }
  return out.join("\n");
}
