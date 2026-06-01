export function selectFormat(ua = "", query = {}) {
  if (query.fmt === "sr" || query.fmt === "v2box") return query.fmt;
  if (/shadowrocket/i.test(ua)) return "sr";
  return "v2box"; // default: v2box/xray and unknown/blank UAs
}

export function selectVariant(query = {}) {
  const preset = query.v || "robust";
  const overrides = {};
  for (const k of ["frag", "xmux", "alpn", "ips"]) {
    if (query[k] != null) overrides[k] = query[k];
  }
  return { preset, overrides };
}
