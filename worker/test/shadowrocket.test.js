import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { toShadowrocket } from "../src/shadowrocket.js";

const RAW = readFileSync(new URL("./fixtures/raw.txt", import.meta.url), "utf8").trim();
const UUID = "11111111-1111-1111-1111-111111111111";
const DOMAIN = "cdn.example.com";

// SR link: vless://BASE64("<enc>:<uuid>@<host>:<port>")?params  — parse manually (b64 may contain '/').
function parse(link) {
  const body = link.slice("vless://".length);
  const qi = body.indexOf("?");
  const head = body.slice(0, qi);
  const cred = atob(head + "=".repeat((4 - (head.length % 4)) % 4));
  return { cred, params: new URLSearchParams(body.slice(qi + 1)) };
}

describe("toShadowrocket (schema: enc:uuid@host:port b64 + flat xmux)", () => {
  const link = toShadowrocket(RAW).split("\n").filter(Boolean)[0];
  const { cred, params } = parse(link);
  it("one link per input line", () => {
    expect(toShadowrocket(RAW).split("\n").filter(Boolean).length).toBe(RAW.split("\n").filter(Boolean).length);
  });
  it("userinfo b64 = encryption:uuid@host:port", () => {
    expect(cred).toContain("mlkem768x25519plus");          // encryption (method slot)
    expect(cred).toContain(UUID);                          // uuid (password slot)
    expect(cred).toContain(`@${DOMAIN}:443`);              // host:port INSIDE the b64
  });
  it("obfs=xhttp transport + domain SNI via peer", () => {
    expect(params.get("obfs")).toBe("xhttp");
    expect(params.get("peer")).toBe(DOMAIN);
    expect(decodeURIComponent(params.get("path"))).toBe("/examplepath");
  });
  it("no opts -> no xmux fields in extra", () => {
    expect(JSON.parse(params.get("obfsParam"))[""].maxConnections).toBeUndefined();
  });
});

describe("toShadowrocket xmux (FLAT in extra) + pin", () => {
  const link = toShadowrocket(RAW, { xmux: "2-3/600-900", ip: "104.27.74.179" }).split("\n").filter(Boolean)[0];
  const { cred, params } = parse(link);
  const extra = JSON.parse(params.get("obfsParam"))[""];
  it("pins IP inside the b64 cred, keeps domain SNI", () => {
    expect(cred).toContain("@104.27.74.179:443");
    expect(params.get("peer")).toBe(DOMAIN);
    expect(JSON.parse(params.get("obfsParam")).Host).toBe(DOMAIN);
  });
  it("xmux fields FLAT in extra (not nested under 'xmux')", () => {
    expect(extra.maxConnections).toBe("2-3");
    expect(extra.hMaxReusableSecs).toBe("600-900");
    expect(extra.xmux).toBeUndefined();
  });
  it("xmux=off -> no maxConnections", () => {
    const l2 = toShadowrocket(RAW, { xmux: "off" }).split("\n").filter(Boolean)[0];
    expect(JSON.parse(parse(l2).params.get("obfsParam"))[""].maxConnections).toBeUndefined();
  });
});

describe("toShadowrocket multi-link group + fragment", () => {
  const IPS = ["104.27.74.179", "172.64.34.19", "104.16.187.131"];
  const links = toShadowrocket(RAW, { ips: IPS, xmux: "2-3/600-900", frag: "keep" }).split("\n").filter(Boolean);
  it("one link per IP (failover group)", () => {
    expect(links.length).toBe(IPS.length);
    expect(links.map((l) => parse(l).cred.match(/@([\d.]+):443$/)[1])).toEqual(IPS);
  });
  it("every link: enc + uuid + flat xmux + fragment reserved", () => {
    for (const l of links) {
      const { cred, params } = parse(l);
      expect(cred).toContain("mlkem768x25519plus");
      expect(cred).toContain(UUID);
      expect(params.get("reserved")).toBe("1,100-200,10-20");
      expect(JSON.parse(params.get("obfsParam"))[""].maxConnections).toBe("2-3");
    }
  });
  it("frag=off drops reserved", () => {
    const l = toShadowrocket(RAW, { ips: IPS, frag: "off" }).split("\n").filter(Boolean)[0];
    expect(parse(l).params.get("reserved")).toBeNull();
  });
});
