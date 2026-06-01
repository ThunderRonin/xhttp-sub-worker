// xmux: "maxConn/reusableSecs" or "off". frag: "keep" | "off" | "L/I" | "packets/L/I".
// alpn: array. fp: uTLS fingerprint. ips: "domain" | "pin" | "balancer".
export const PRESETS = {
  "robust":    { xmux: "2-3/600-900", frag: "keep",         alpn: ["h2", "http/1.1"], fp: "chrome", ips: "domain" },
  "frag-off":  { xmux: "2-3/600-900", frag: "off",          alpn: ["h2", "http/1.1"], fp: "chrome", ips: "domain" },
  "xmux-off":  { xmux: "off",         frag: "keep",         alpn: ["h2", "http/1.1"], fp: "chrome", ips: "domain" },
  "mci-tuned": { xmux: "3/300-600",   frag: "100-200/10-20",alpn: ["h2"],             fp: "chrome", ips: "pin" },
  "balancer":  { xmux: "2-3/600-900", frag: "keep",         alpn: ["h2", "http/1.1"], fp: "chrome", ips: "balancer" },
};

export function resolvePreset(name, overrides = {}) {
  const base = PRESETS[name] || PRESETS["robust"];
  return { ...base, ...overrides };
}
