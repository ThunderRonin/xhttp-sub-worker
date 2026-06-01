import { selectFormat, selectVariant } from "./format.js";
import { resolvePreset } from "./presets.js";
import { applyV2box } from "./v2box.js";
import { toShadowrocket } from "./shadowrocket.js";

// Fallback clean-edge IPs used only if the `_ipset` KV key is absent.
// These are public Cloudflare anycast IPs — replace with edges you've scanned for your network.
const DEFAULT_IPSET = ["104.27.74.179", "172.64.34.19", "104.27.117.219", "104.16.187.131", "172.64.75.215"];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // route is <your-cdn-domain>/<SECRET>/<subId>. Validate prefix defensively.
    const parts = url.pathname.split("/").filter(Boolean); // [SECRET, subId]
    if (parts[0] !== env.SECRET || parts.length < 2) {
      return new Response("not found", { status: 404 });
    }
    const subId = parts[1];

    const rec = await env.SUBS.get(`sub:${subId}`, "json");
    if (!rec || rec.enabled === false) return new Response("not found", { status: 404 });
    if (rec.expiry && rec.expiry > 0 && Date.now() > rec.expiry) return new Response("expired", { status: 404 });

    const query = Object.fromEntries(url.searchParams);
    const fmt = selectFormat(request.headers.get("user-agent") || "", query);
    const { preset, overrides } = selectVariant(query);
    const p = resolvePreset(preset, overrides);
    if (p.alpn && typeof p.alpn === "string") p.alpn = p.alpn.split(","); // ?alpn=h2,http/1.1

    // ?isp=irancell|mci -> per-ISP KV key (_ipset_<isp>); falls back to _ipset, then DEFAULT_IPSET.
    const isp = typeof query.isp === "string" ? query.isp.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
    const ipset =
      (isp && (await env.SUBS.get(`_ipset_${isp}`, "json"))) ||
      (await env.SUBS.get("_ipset", "json")) ||
      DEFAULT_IPSET;

    if (fmt === "sr") {
      const srOpts = { xmux: p.xmux, frag: p.frag };
      if (p.ips === "balancer") srOpts.ips = ipset;   // one link per IP -> SR failover group (rotation)
      else if (p.ips === "pin") srOpts.ip = ipset[0]; // single pinned clean IP
      // p.ips === "domain" -> neither -> connects to the domain
      const body = toShadowrocket(rec.raw, srOpts);
      return new Response(query.b64 ? btoa(body) : body, { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    const cfg = applyV2box(JSON.parse(rec.json), p, ipset);
    return new Response(JSON.stringify(cfg, null, 2), { headers: { "content-type": "application/json; charset=utf-8" } });
  },
};
