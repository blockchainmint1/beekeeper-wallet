import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAddressStats as txcStats, getAddressUtxos as txcUtxos } from "../txc/mempool";
import { getAddressStats as iskStats, getAddressUtxos as iskUtxos } from "../isk/mempool";
import { getAddressStats as btcStats, getAddressUtxos as btcUtxos } from "../btc/mempool";
import { getAddressStats as ltcStats, getAddressUtxos as ltcUtxos } from "../ltc/mempool";
import { getAddressStats as dogeStats, getAddressUtxos as dogeUtxos } from "../doge/mempool";

const clients = [
  ["txc", txcStats, txcUtxos],
  ["isk", iskStats, iskUtxos],
  ["btc", btcStats, btcUtxos],
  ["ltc", ltcStats, ltcUtxos],
  ["doge", dogeStats, dogeUtxos],
] as const;

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllGlobals());

function json(body: unknown) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })));
}

describe.each(clients)("%s explorer reply validation", (_coin, stats, utxos) => {
  it("rejects a successful HTTP reply with a malformed address body", async () => {
    json({});
    await expect(stats("test-address")).rejects.toThrow();
  });

  it("rejects a successful HTTP reply with a malformed UTXO body", async () => {
    json({});
    await expect(utxos("test-address")).rejects.toThrow("expected an array");
  });

  it("accepts a complete, genuinely empty UTXO array", async () => {
    json([]);
    await expect(utxos("test-address")).resolves.toEqual([]);
  });
});
