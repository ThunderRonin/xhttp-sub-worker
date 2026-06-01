// SNI is derived from the config's own domain (serverName / xhttp host / address),
// so this module is deployment-agnostic — no hardcoded domain.
function deriveSNI(vless) {
  const ss = vless.streamSettings || {};
  return (ss.tlsSettings && ss.tlsSettings.serverName) ||
    (ss.xhttpSettings && ss.xhttpSettings.host) ||
    vless.settings.vnext[0].address;
}

function parseXmux(spec) {
  if (spec === "off") return null;
  const [maxConnections, hMaxReusableSecs] = spec.split("/");
  return { maxConnections, hMaxReusableSecs };
}

function parseFrag(spec) {
  if (spec === "keep") return "keep";
  if (spec === "off") return null;
  const parts = spec.split("/");
  // "L/I"  -> packets default tlshello ; "packets/L/I"
  if (parts.length === 2) return { packets: "tlshello", length: parts[0], interval: parts[1] };
  return { packets: parts[0], length: parts[1], interval: parts[2] };
}

function tuneVless(o, p) {
  const ss = o.streamSettings;
  ss.tlsSettings = ss.tlsSettings || {};
  ss.tlsSettings.alpn = p.alpn;
  ss.tlsSettings.fingerprint = p.fp;
  ss.xhttpSettings = ss.xhttpSettings || {};
  const xmux = parseXmux(p.xmux);
  if (xmux) ss.xhttpSettings.xmux = xmux; else delete ss.xhttpSettings.xmux;
  return o;
}

export function applyV2box(cfg, p, ipset) {
  const vless = cfg.outbounds.find((o) => o.protocol === "vless");
  const sni = deriveSNI(vless);   // capture before any address mutation

  // fragment lives on the direct_out freedom outbound
  const frag = parseFrag(p.frag);
  const direct = cfg.outbounds.find((o) => o.tag === "direct_out");
  if (direct) {
    direct.settings = direct.settings || {};
    if (frag === "keep") { /* leave panel's fragment */ }
    else if (frag === null) { delete direct.settings.fragment; }
    else { direct.settings.fragment = frag; }
  }

  if (p.ips === "balancer") {
    const template = JSON.parse(JSON.stringify(vless));
    const proxies = ipset.map((ip, i) => {
      const c = JSON.parse(JSON.stringify(template));
      c.tag = `proxy-${i + 1}`;
      c.settings.vnext[0].address = ip;
      c.streamSettings.tlsSettings = c.streamSettings.tlsSettings || {};
      c.streamSettings.tlsSettings.serverName = sni;   // explicit SNI when address is a bare IP
      return tuneVless(c, p);
    });
    cfg.outbounds = cfg.outbounds.filter((o) => o.protocol !== "vless").concat(proxies);
    cfg.routing = cfg.routing || {};
    cfg.routing.balancers = [{ tag: "proxy-balancer", selector: ["proxy"], strategy: { type: "leastPing" } }];
    cfg.observatory = { subjectSelector: ["proxy"], probeURL: `https://${sni}/cdn-cgi/trace`, probeInterval: "5m", enableConcurrency: true };
    for (const r of cfg.routing.rules || []) {
      if (r.outboundTag === "proxy") { delete r.outboundTag; r.balancerTag = "proxy-balancer"; }
    }
    return cfg;
  }

  tuneVless(vless, p);
  if (p.ips === "pin") {
    vless.settings.vnext[0].address = ipset[0];
    vless.streamSettings.tlsSettings = vless.streamSettings.tlsSettings || {};
    vless.streamSettings.tlsSettings.serverName = sni;
  }
  // p.ips === "domain": leave the config's original address as-is
  return cfg;
}
