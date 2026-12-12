import { SECURITY_HEADERS } from "./headers";
import { describe, expect, it } from "vitest";
import { isAllowedCaller, isAllowedUtxoCaller } from "./utxo-caller";
import { isAllowedCaller as isPartnerCaller } from "./proxy-guard";
function request(headers: Record<string, string>) {
  return new Request("https://beekeeper.money/api/utxo/btc/address/test", {
    headers: { host: "beekeeper.money", ...headers },
  });
}
describe("UTXO caller evidence without referrers", () => {
  it("accepts browser same-origin fetches with neither Origin nor Referer", () => {
    expect(isAllowedUtxoCaller(request({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });
  it("uses the identical policy for every relay", () => {
    const browserRequest = request({ "sec-fetch-site": "same-origin" });
    expect(isAllowedCaller(browserRequest)).toBe(true);
    expect(isPartnerCaller(browserRequest)).toBe(true);
  });
  it.each(["same-site", "cross-site", "none", "", "Same-Origin"])(
    "does not trust fetch-site %s alone",
    (site) => {
      expect(isAllowedUtxoCaller(request({ "sec-fetch-site": site }))).toBe(false);
    },
  );
  it("refuses missing evidence and foreign origins or referrers", () => {
    const cases: Record<string, string>[] = [
      {},
      { origin: "https://foreign.invalid" },
      { referer: "https://foreign.invalid/wallet" },
      { origin: "null" },
    ];
    for (const headers of cases) {
      expect(isAllowedUtxoCaller(request(headers))).toBe(false);
    }
  });
  it.each([
    "https://beekeeper.money",
    "capacitor://localhost",
    "ionic://localhost",
    "https://localhost",
  ])("preserves existing shell origin %s", (origin) => {
    expect(isAllowedUtxoCaller(request({ origin }))).toBe(true);
  });
  it("preserves same-host referrers", () => {
    expect(isAllowedUtxoCaller(request({ referer: "https://beekeeper.money/wallet" }))).toBe(
      true,
    );
  });
});

 it("keeps the no-referrer policy", () => { expect(SECURITY_HEADERS["Referrer-Policy"]).toBe("no-referrer"); });
