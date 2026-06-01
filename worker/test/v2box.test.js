import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { applyV2box } from "../src/v2box.js";

const PANEL = JSON.parse(readFileSync(new URL("./fixtures/panel.json", import.meta.url)));
const IPSET = ["104.27.74.179", "172.64.34.19", "104.27.117.219", "104.16.187.131", "172.64.75.215"];
const clone = (o) => JSON.parse(JSON.stringify(o));
const vless = (cfg) => cfg.outbounds.find((o) => o.protocol === "vless");
const freedomFrag = (cfg) => cfg.outbounds.find((o) => o.tag === "direct_out");

describe("applyV2box robust", () => {
  const out = applyV2box(clone(PANEL), { xmux: "2-3/600-900", frag: "keep", alpn: ["h2", "http/1.1"], fp: "chrome", ips: "domain" }, IPSET);
  it("injects warm-pool xmux", () => {
    expect(vless(out).streamSettings.xhttpSettings.xmux).toEqual({ maxConnections: "2-3", hMaxReusableSecs: "600-900" });
  });
  it("sets alpn h2 + fp chrome", () => {
    expect(vless(out).streamSettings.tlsSettings.alpn).toEqual(["h2", "http/1.1"]);
    expect(vless(out).streamSettings.tlsSettings.fingerprint).toBe("chrome");
  });
  it("keeps fragment + domain address", () => {
    expect(freedomFrag(out).settings.fragment.packets).toBe("tlshello");
    expect(vless(out).settings.vnext[0].address).toBe("cdn.example.com");
  });
});

describe("applyV2box knobs", () => {
  it("xmux off removes xmux", () => {
    const out = applyV2box(clone(PANEL), { xmux: "off", frag: "keep", alpn: ["h2"], fp: "chrome", ips: "domain" }, IPSET);
    expect(vless(out).streamSettings.xhttpSettings.xmux).toBeUndefined();
  });
  it("frag off strips the fragment object", () => {
    const out = applyV2box(clone(PANEL), { xmux: "off", frag: "off", alpn: ["h2"], fp: "chrome", ips: "domain" }, IPSET);
    expect(freedomFrag(out).settings.fragment).toBeUndefined();
  });
  it("custom frag L/I overrides", () => {
    const out = applyV2box(clone(PANEL), { xmux: "off", frag: "100-200/10-20", alpn: ["h2"], fp: "chrome", ips: "domain" }, IPSET);
    expect(freedomFrag(out).settings.fragment).toEqual({ packets: "tlshello", length: "100-200", interval: "10-20" });
  });
  it("pin sets first IP + explicit derived SNI", () => {
    const out = applyV2box(clone(PANEL), { xmux: "2-3/600-900", frag: "keep", alpn: ["h2"], fp: "chrome", ips: "pin" }, IPSET);
    expect(vless(out).settings.vnext[0].address).toBe("104.27.74.179");
    expect(vless(out).streamSettings.tlsSettings.serverName).toBe("cdn.example.com");
  });
  it("custom 3-part frag packets/L/I overrides", () => {
    const out = applyV2box(clone(PANEL), { xmux: "off", frag: "tlshello/100-200/10-20", alpn: ["h2"], fp: "chrome", ips: "domain" }, IPSET);
    expect(freedomFrag(out).settings.fragment).toEqual({ packets: "tlshello", length: "100-200", interval: "10-20" });
  });
});

describe("applyV2box balancer", () => {
  const out = applyV2box(clone(PANEL), { xmux: "2-3/600-900", frag: "keep", alpn: ["h2", "http/1.1"], fp: "chrome", ips: "balancer" }, IPSET);
  it("expands to one vless outbound per IP, tagged proxy*", () => {
    const proxies = out.outbounds.filter((o) => o.protocol === "vless");
    expect(proxies.length).toBe(5);
    expect(proxies.every((p) => p.tag.startsWith("proxy"))).toBe(true);
    expect(new Set(proxies.map((p) => p.settings.vnext[0].address)).size).toBe(5);
  });
  it("adds leastPing balancer + observatory", () => {
    expect(out.routing.balancers[0].strategy.type).toBe("leastPing");
    expect(out.observatory.subjectSelector).toContain("proxy");
  });
  it("routes the default rule via balancerTag, not outboundTag", () => {
    const ruleToProxy = out.routing.rules.find((r) => r.balancerTag === "proxy-balancer");
    expect(ruleToProxy).toBeTruthy();
    expect(out.routing.rules.some((r) => r.outboundTag === "proxy")).toBe(false);
  });
  it("sets explicit derived serverName on every balancer clone", () => {
    const proxies = out.outbounds.filter((o) => o.protocol === "vless");
    expect(proxies.every((p) => p.streamSettings.tlsSettings.serverName === "cdn.example.com")).toBe(true);
  });
  it("keeps dialerProxy fragment wiring on every clone", () => {
    const proxies = out.outbounds.filter((o) => o.protocol === "vless");
    expect(proxies.every((p) => p.streamSettings.sockopt.dialerProxy === "direct_out")).toBe(true);
  });
});
