import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  COMPACT_SIGNATURE,
  RECEIVING_NONCE,
  TSD_PARTNER,
  receivingIssuedAt,
  receivingMessage,
} from "./receiving";
import { OFF, parseReceivingReady, reasonFor, receivingHeaders } from "./receiving.server";

const dest = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const dep = `0x${"a".repeat(40)}`;
const base = {
  chain: "base",
  label: "Base",
  tokens: [{ symbol: "USDC", contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }],
};
const eth = {
  chain: "ethereum",
  label: "Ethereum",
  tokens: [{ symbol: "USDC", contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" }],
};
const ok = {
  status: "ready",
  destination: dest,
  depositAddress: dep,
  networks: [eth, base],
  minUsd: 10,
  maxUsd: 100_000,
  feeBps: 0,
};

describe("TSD Bridge receiving-only registration (tsd-partner-deposit-v1)", () => {
  it("registers under BeeKeeper's own partner name, never a sister wallet's", () => {
    expect(TSD_PARTNER).toBe("beekeeper");
    expect(["np-give", "cannabiscoins"]).not.toContain(TSD_PARTNER);
  });
  it("builds the exact canonical message", () => {
    expect(receivingMessage(dest, "abc12345", "2026-12-22T01:00:00.000Z")).toBe(
      "Texas Stable Dollar — permanent receiving-only registration\nProtocol: tsd-partner-deposit-v1\nBridge: https://tsd.honest.money\nPartner: beekeeper\n" +
        `Destination: ${dest}\nNonce: abc12345\nIssued: 2026-12-22T01:00:00.000Z`,
    );
  });
  it("signs timestamp.rawBody as beekeeper", async () => {
    const h = await receivingHeaders("s3cret", '{"a":1}', 1_700_000_000_000);
    expect(h["X-Partner"]).toBe("beekeeper");
    expect(h["X-Timestamp"]).toBe("1700000000");
    expect(h["X-Signature"]).toBe(
      createHmac("sha256", "s3cret").update('1700000000.{"a":1}').digest("hex"),
    );
    const g = await receivingHeaders("s3cret", "", 1_700_000_000_000);
    expect(g["X-Signature"]).toBe(
      createHmac("sha256", "s3cret").update("1700000000.").digest("hex"),
    );
  });
  it("dates the approval behind the server clock, never ahead", () => {
    const now = Date.parse("2026-12-22T16:00:00.000Z");
    expect(receivingIssuedAt(now)).toBe("2026-12-22T15:59:55.000Z");
    expect(Date.parse(receivingIssuedAt(now))).toBeLessThan(now);
  });
  it("accepts the shapes the bridge issues", () => {
    expect(RECEIVING_NONCE.test("2d4f0a2e-4a1b-4c3d-9e8f-0123456789ab")).toBe(true);
    expect(RECEIVING_NONCE.test("short")).toBe(false);
    expect(COMPACT_SIGNATURE.test(`${"A".repeat(87)}=`)).toBe(true);
    expect(COMPACT_SIGNATURE.test(`${"A".repeat(88)}`)).toBe(false);
  });
});

describe("only a complete ready reply for the same wallet is accepted", () => {
  it("prefers Base when returned, otherwise Ethereum", () => {
    expect(parseReceivingReady(200, ok, dest).rail).toBe("base");
    expect(parseReceivingReady(200, { ...ok, networks: [eth] }, dest).rail).toBe("ethereum");
    expect(parseReceivingReady(200, ok, dest).rails.sort()).toEqual(["base", "ethereum"]);
  });
  it("rejects pending, error and other-wallet replies", () => {
    expect(() => parseReceivingReady(202, ok, dest)).toThrow("not_ready");
    expect(() => parseReceivingReady(200, { ...ok, status: "pending" }, dest)).toThrow("not_ready");
    expect(() => parseReceivingReady(200, null, dest)).toThrow("not_ready");
    expect(() => parseReceivingReady(200, ok, "TotherWalletAddress1111111111111111")).toThrow(
      "destination_mismatch",
    );
    expect(() => parseReceivingReady(200, { ...ok, depositAddress: "0x123" }, dest)).toThrow(
      "bad_deposit_address",
    );
  });
  it("rejects a wrong token contract or chain", () => {
    expect(() =>
      parseReceivingReady(
        200,
        { ...ok, networks: [{ chain: "base", tokens: [{ symbol: "USDC", contract: dep }] }] },
        dest,
      ),
    ).toThrow("wrong_token");
    expect(() =>
      parseReceivingReady(
        200,
        { ...ok, networks: [{ chain: "polygon", tokens: eth.tokens }] },
        dest,
      ),
    ).toThrow("no_networks");
    expect(() => parseReceivingReady(200, { ...ok, networks: undefined }, dest)).toThrow(
      "no_networks",
    );
  });
  it("rejects missing or invalid limits and fee", () => {
    for (const bad of [
      { minUsd: "10" },
      { minUsd: 0 },
      { maxUsd: 5 },
      { feeBps: 1.5 },
      { feeBps: -1 },
      { feeBps: undefined },
      { maxUsd: Infinity },
    ]) {
      expect(() => parseReceivingReady(200, { ...ok, ...bad }, dest)).toThrow("bad_limits");
    }
  });
  it("explains bridge errors in our own words", () => {
    expect(reasonFor(409, { error: "binding_conflict" })).toMatch(/already set up with TSD/);
    expect(reasonFor(503, { error: "unavailable" })).toMatch(/Don't send funds/);
    expect(reasonFor(429, { error: "rate_limited" })).toMatch(/Too many tries/);
    expect(reasonFor(401, { error: "partner_auth" })).toMatch(/didn't recognise BeeKeeper/);
    expect(reasonFor(404, null)).toBe(OFF);
    expect(reasonFor(500, { error: "<script>" })).toMatch(/couldn't set up your address/);
  });
});
