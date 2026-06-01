import { describe, it, expect } from "vitest";
import { selectFormat, selectVariant } from "../src/format.js";

describe("selectFormat", () => {
  it("Shadowrocket UA -> sr", () => {
    expect(selectFormat("Shadowrocket/2.2.40", {})).toBe("sr");
  });
  it("v2box UA -> v2box", () => {
    expect(selectFormat("v2box/1.0", {})).toBe("v2box");
  });
  it("unknown/blank UA -> v2box (default)", () => {
    expect(selectFormat("", {})).toBe("v2box");
    expect(selectFormat("curl/8.1", {})).toBe("v2box");
  });
  it("?fmt overrides UA", () => {
    expect(selectFormat("Shadowrocket/2", { fmt: "v2box" })).toBe("v2box");
    expect(selectFormat("v2box", { fmt: "sr" })).toBe("sr");
  });
});

describe("selectVariant", () => {
  it("defaults to robust, no overrides", () => {
    expect(selectVariant({})).toEqual({ preset: "robust", overrides: {} });
  });
  it("?v selects preset", () => {
    expect(selectVariant({ v: "frag-off" }).preset).toBe("frag-off");
  });
  it("fine overrides parsed", () => {
    const r = selectVariant({ frag: "100-200/10-20", xmux: "3/300-600", alpn: "h2", ips: "balancer" });
    expect(r.overrides).toEqual({ frag: "100-200/10-20", xmux: "3/300-600", alpn: "h2", ips: "balancer" });
  });
});
