import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAddressStats as txcStats, getAddressUtxos as txcUtxos } from "../txc/mempool";
import { getAddressStats as iskStats, getAddressUtxos as iskUtxos } from "../isk/mempool";
import { getAddressStats as btcStats, getAddressUtxos as btcUtxos, getAddressTxs as btcTxs } from "../btc/mempool";
import { getAddressStats as ltcStats, getAddressUtxos as ltcUtxos } from "../ltc/mempool";
import { getAddressStats as dogeStats, getAddressUtxos as dogeUtxos, getAddressTxs as dogeTxs } from "../doge/mempool";
import { replyBlockbookTransactions } from "./reply";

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

// Live Blockbook basic replies have these six fields and omit unconfirmedBalance.
const unusedBasic = {
  address: "test-address", balance: "0", totalReceived: "0", totalSent: "0",
  txs: 0, unconfirmedTxs: 0,
};
const fundedBasic = {
  ...unusedBasic, balance: "75000000", totalReceived: "100000000", totalSent: "25000000", txs: 2,
};
const unusedHistory = {
  ...unusedBasic, page: 1, totalPages: 1, itemsOnPage: 50, unconfirmedBalance: "0",
};

describe.each([
  ["btc", btcStats, btcTxs], ["doge", dogeStats, dogeTxs],
] as const)("%s real Blockbook reply shapes", (_coin, stats, txs) => {
  it.each([unusedBasic, fundedBasic])("accepts basic replies without unconfirmedBalance: %j", async (body) => {
    json(body);
    const result = await stats("test-address");
    expect(result.chain_stats).toEqual({
      funded_txo_sum: Number(body.totalReceived), spent_txo_sum: Number(body.totalSent), tx_count: body.txs,
    });
    expect(result.mempool_stats).toEqual({ funded_txo_sum: 0, spent_txo_sum: 0, tx_count: 0 });
  });

  it.each(["123", "-123"])("preserves present unconfirmedBalance %s", async (amount) => {
    json({ ...fundedBasic, unconfirmedBalance: amount, unconfirmedTxs: 1 });
    expect((await stats("test-address")).mempool_stats).toEqual({
      funded_txo_sum: Math.max(0, Number(amount)), spent_txo_sum: Math.max(0, -Number(amount)), tx_count: 1,
    });
  });

  it.each([null, "", "invalid"])("rejects malformed present unconfirmedBalance %j", async (amount) => {
    json({ ...unusedBasic, unconfirmedBalance: amount });
    await expect(stats("test-address")).rejects.toThrow();
  });

  it.each(["totalReceived", "totalSent", "txs", "unconfirmedTxs"] as const)("still requires %s", async (field) => {
    const body: Record<string, unknown> = { ...unusedBasic };
    delete body[field];
    json(body);
    await expect(stats("test-address")).rejects.toThrow();
  });

  it("accepts omitted transactions only for a confirmed unused address", async () => {
    json(unusedHistory);
    await expect(txs("test-address")).resolves.toEqual([]);
  });

  it.each([{ txs: 1 }, {}, { txs: "0" }, { txs: 0, transactions: null }])("rejects unproven or malformed empty history: %j", async (body) => {
    json(body);
    await expect(txs("test-address")).rejects.toThrow();
  });

  it("still maps a populated transaction array", async () => {
    json({ txs: 1, transactions: [{ txid: "1".repeat(64), vin: [], vout: [], blockHeight: 1 }] });
    expect(await txs("test-address")).toEqual([expect.objectContaining({ txid: "1".repeat(64), status: expect.objectContaining({ confirmed: true }) })]);
  });
});

describe("shared BSC txslight history parser", () => {
  it("accepts the unused-address shape without transactions", () => {
    expect(replyBlockbookTransactions(unusedHistory, "BSC address history")).toEqual([]);
  });
  it("preserves populated txslight identifiers", () => {
    expect(replyBlockbookTransactions({ txs: 2, transactions: ["abc", { txid: "def" }] }, "BSC address history"))
      .toEqual(["abc", { txid: "def" }]);
  });
  it.each([{ txs: 1 }, {}, { txs: "0" }, { txs: 0, transactions: null }])("rejects unproven empty history: %j", (body) => {
    expect(() => replyBlockbookTransactions(body, "BSC address history")).toThrow();
  });
});
