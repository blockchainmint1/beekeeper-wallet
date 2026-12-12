import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { rootFromSeed } from "../txc/wallet";

const reads = vi.hoisted(() => ({ stats: vi.fn(), utxos: vi.fn(), hex: vi.fn(), outspend: vi.fn() }));
vi.mock("../txc/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHexCached: reads.hex,
  getOutspend: reads.outspend,
}));
vi.mock("../isk/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHex: reads.hex,
}));
vi.mock("../btc/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHex: reads.hex,
}));
vi.mock("../ltc/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHex: reads.hex,
}));
vi.mock("../doge/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHex: reads.hex,
}));
import { scanAccount } from "../txc/scan";
import { scanIskAccount } from "../isk/scan";
import { scanBtcAccount } from "../btc/scan";
import { scanLtcAccount } from "../ltc/scan";
import { scanDogeAccount } from "../doge/scan";

const root = rootFromSeed(new Uint8Array(32).fill(73));
const unused = { chain_stats: { tx_count: 0 }, mempool_stats: { tx_count: 0 } };
let storage: Map<string, string>;
beforeEach(() => {
  vi.resetAllMocks();
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  reads.stats.mockResolvedValue(unused);
  reads.utxos.mockResolvedValue([]);
  reads.hex.mockResolvedValue("00");
  reads.outspend.mockResolvedValue({ spent: false });
});
afterEach(() => vi.unstubAllGlobals());

for (const [coin, scan] of [
  ["txc", scanAccount],
  ["isk", scanIskAccount],
  ["btc", scanBtcAccount],
  ["ltc", scanLtcAccount],
  ["doge", scanDogeAccount],
] as const) {
  describe(`${coin} scan refuses incomplete balances`, () => {
    const hintPrefix = coin === "txc" ? "hme" : `hme.${coin}`;
    const hintKey = `${hintPrefix}.scan-hint.bip44.${root.neutered().toBase58().slice(0, 32)}`;
    it.each([false, true])(
      "rejects failed discovery (deep=%s), never caching empty discovery",
      async (deep) => {
        reads.stats.mockRejectedValue(new Error(`${coin} explorer 403`));
        await expect(scan(root, "bip44", { deep })).rejects.toThrow(`${coin} explorer 403`);
        expect(storage.has(hintKey)).toBe(false);
        expect(reads.utxos).not.toHaveBeenCalled();
      },
    );
    it("rejects failed fast discovery without replacing the last hint", async () => {
      const hint = JSON.stringify({ v: coin === "isk" ? 2 : 1, extUsed: 3, intUsed: 1 });
      storage.set(hintKey, hint);
      reads.stats.mockRejectedValue(new Error("fast lookup unavailable"));
      await expect(scan(root, "bip44")).rejects.toThrow("fast lookup unavailable");
      expect(storage.get(hintKey)).toBe(hint);
    });
    it("rejects failed coin reads instead of reporting zero", async () => {
      reads.utxos.mockRejectedValue(new Error("coin lookup unavailable"));
      await expect(scan(root, "bip44")).rejects.toThrow("coin lookup unavailable");
      expect(storage.has(hintKey)).toBe(false);
    });
    it("rejects missing legacy transaction bytes instead of dropping funded coins", async () => {
      reads.utxos.mockResolvedValue([{ txid: "1".repeat(64), vout: 0, value: 5000 }]);
      reads.hex.mockRejectedValue(new Error("transaction lookup unavailable"));
      await expect(scan(root, "bip44")).rejects.toThrow("transaction lookup unavailable");
      expect(storage.has(hintKey)).toBe(false);
    });
    it("keeps the last known balance when a refresh fails", async () => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      const queryKey = [coin, "account"];
      reads.utxos.mockResolvedValue([{ txid: "1".repeat(64), vout: 0, value: 5000 }]);
      const previous = await client.fetchQuery({ queryKey, queryFn: () => scan(root, "bip44") });
      reads.stats.mockRejectedValue(new Error("refresh 403"));
      await expect(
        client.fetchQuery({ queryKey, queryFn: () => scan(root, "bip44") }),
      ).rejects.toThrow("refresh 403");
      expect(client.getQueryData(queryKey)).toBe(previous);
      // TXC deliberately de-duplicates the same outpoint seen on two branches.
      expect(previous.balanceSats).toBe(coin === "txc" ? 5000 : 10000);
      expect(client.getQueryState(queryKey)?.status).toBe("error");
      client.clear();
    });
    it("still accepts a complete genuinely empty scan", async () => {
      const result = await scan(root, "bip44");
      expect(result.balanceSats).toBe(0);
      expect(result.utxos).toEqual([]);
      expect(storage.has(hintKey)).toBe(true);
    });
    it("retains every funded coin after complete reads", async () => {
      reads.utxos.mockResolvedValue([{ txid: "1".repeat(64), vout: 0, value: 5000 }]);
      const result = await scan(root, "bip44");
      // Other chains return one receive and one change coin; TXC de-duplicates them.
      expect(result.balanceSats).toBe(coin === "txc" ? 5000 : 10000);
      expect(result.utxos).toHaveLength(coin === "txc" ? 1 : 2);
      expect(result.utxos.every((u) => u.nonWitnessUtxoHex === "00")).toBe(true);
    });
  });
}
