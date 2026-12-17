import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rootFromSeed } from "../txc/wallet";

const reads = vi.hoisted(() => ({ stats: vi.fn(), utxos: vi.fn(), hex: vi.fn(), outspend: vi.fn() }));
vi.mock("../txc/mempool", () => ({
  getAddressStats: reads.stats,
  getAddressUtxos: reads.utxos,
  getTxHexCached: reads.hex,
  getOutspend: reads.outspend,
}));
for (const coin of ["isk", "btc", "ltc", "doge"] as const) {
  vi.doMock(`../${coin}/mempool`, () => ({
    getAddressStats: reads.stats,
    getAddressUtxos: reads.utxos,
    getTxHex: reads.hex,
  }));
}

const { checkSales, parseSalesReply, walletSaleDerivers, buildSalesRequest } = await import("./sales");
const { MAX_SALE_ADDRESSES, SALE_FLOORS_BASE, clearSaleFloors, readSaleFloors, saleFloor, saveSaleFloors } = await import(
  "./sale-floors"
);
const { canonicalJson } = await import("./link");
const { verifyMessage } = await import("../txc/message-sign");
const { scanBtcAccount } = await import("../btc/scan");
const { scanDogeAccount } = await import("../doge/scan");
const { scanLtcAccount } = await import("../ltc/scan");
const { scanIskAccount } = await import("../isk/scan");
const { scanAccount } = await import("../txc/scan");
const { evmAddressCount, ROUNDUP_ADDRESS_COUNT } = await import("../cashout/roundup");
const { isLinkProxyShape } = await import("../security/proxy-guard");

const root = rootFromSeed(new Uint8Array(32).fill(41));
const other = rootFromSeed(new Uint8Array(32).fill(42));
const derive = walletSaleDerivers(root);
const unused = { chain_stats: { tx_count: 0 }, mempool_stats: { tx_count: 0 } };
const used = { chain_stats: { tx_count: 1 }, mempool_stats: { tx_count: 0 } };

let storage: Map<string, string>;
beforeEach(() => {
  vi.resetAllMocks();
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
  reads.stats.mockResolvedValue(unused);
  reads.utxos.mockResolvedValue([]);
  reads.hex.mockResolvedValue("00");
  reads.outspend.mockResolvedValue({ spent: false });
});
afterEach(() => vi.unstubAllGlobals());

const row = (chain: string, index: number | null, address: string | null, paid = 3) => ({
  chain,
  paid_count: index === null ? 0 : paid,
  highest_paid_index: index,
  highest_paid_address: address,
});

describe("NectarPay sales reply", () => {
  it("reads a well-formed reply", () => {
    const r = parseSalesReply({ linked: true, chains: [row("EVM", 57, derive.EVM(57), 143), row("BTC", null, null)] });
    expect(r.chains).toEqual([
      { chain: "EVM", paidCount: 143, highestIndex: 57, highestAddress: derive.EVM(57) },
      { chain: "BTC", paidCount: 0, highestIndex: null, highestAddress: null },
    ]);
  });

  it("treats an unlinked wallet as no chains", () => {
    expect(parseSalesReply({ linked: false })).toEqual({ linked: false, chains: [] });
  });

  it.each([
    ["not an object", []],
    ["missing linked", { chains: [] }],
    ["missing chains", { linked: true }],
    ["negative index", { linked: true, chains: [row("EVM", -1, derive.EVM(0))] }],
    ["fractional index", { linked: true, chains: [row("EVM", 1.5, derive.EVM(1))] }],
    ["index as text", { linked: true, chains: [{ ...row("EVM", 1, derive.EVM(1)), highest_paid_index: "1" }] }],
    ["index without address", { linked: true, chains: [row("EVM", 4, null)] }],
    ["paid sales without an index", { linked: true, chains: [{ ...row("EVM", null, null), paid_count: 2 }] }],
    ["an index with zero paid sales", { linked: true, chains: [row("EVM", 4, derive.EVM(4), 0)] }],
    ["duplicate chain", { linked: true, chains: [row("BTC", 1, derive.BTC(1)), row("BTC", 2, derive.BTC(2))] }],
    ["odd chain name", { linked: true, chains: [row("../x", 1, derive.BTC(1))] }],
  ])("refuses %s", (_name, body) => {
    expect(() => parseSalesReply(body)).toThrow();
  });
});

describe("proving NectarPay's answer against the wallet's own keys", () => {
  it("accepts an address the wallet derives itself and stores a marker", () => {
    const check = checkSales(
      parseSalesReply({ linked: true, chains: [row("EVM", 57, derive.EVM(57).toLowerCase(), 143), row("BTC", 31, derive.BTC(31), 9)] }),
      derive,
    );
    expect(check.allCovered).toBe(true);
    expect(check.totalPaid).toBe(152);
    expect(check.floors.EVM).toEqual({ anchor: derive.EVM(0), through: 57, paid: 143 });
    expect(check.floors.BTC).toEqual({ anchor: derive.BTC(0), through: 31, paid: 9 });
  });

  it("ignores an address that isn't this wallet's", () => {
    const foreign = walletSaleDerivers(other);
    const check = checkSales(parseSalesReply({ linked: true, chains: [row("EVM", 57, foreign.EVM(57))] }), derive);
    expect(check.rows[0]?.status).toBe("mismatch");
    expect(check.floors).toEqual({});
    expect(check.allCovered).toBe(false);
  });

  it("ignores the right address reported at the wrong number", () => {
    const check = checkSales(parseSalesReply({ linked: true, chains: [row("DOGE", 150, derive.DOGE(5))] }), derive);
    expect(check.rows[0]?.status).toBe("mismatch");
    expect(check.floors).toEqual({});
  });

  it("proves a far-away number before capping what it stores", () => {
    const spy = vi.fn(derive.LTC);
    const check = checkSales(
      parseSalesReply({ linked: true, chains: [row("LTC", 90_000_000, derive.LTC(90_000_000))] }),
      { ...derive, LTC: spy },
    );
    expect(check.rows[0]?.status).toBe("capped");
    expect(check.allCovered).toBe(false);
    expect(check.floors.LTC?.through).toBe(MAX_SALE_ADDRESSES - 1);
    expect(spy.mock.calls.map((c) => c[0])).toEqual([90_000_000, 0]);
  });

  it("stores nothing for a far-away number with an address that isn't this wallet's", () => {
    for (const addr of ["ltc1qsomethingfarawayaddress000", derive.LTC(5), walletSaleDerivers(other).LTC(90_000_000)]) {
      const check = checkSales(parseSalesReply({ linked: true, chains: [row("LTC", 90_000_000, addr)] }), derive);
      expect(check.rows[0]?.status).toBe("mismatch");
      expect(check.floors).toEqual({});
    }
    const edge = checkSales(
      parseSalesReply({ linked: true, chains: [row("EVM", MAX_SALE_ADDRESSES, derive.EVM(MAX_SALE_ADDRESSES - 1))] }),
      derive,
    );
    expect(edge.rows[0]?.status).toBe("mismatch");
    expect(edge.floors).toEqual({});
  });

  it("flags sales on a single-address network past address #0", () => {
    const check = checkSales(
      parseSalesReply({ linked: true, chains: [row("TRX", 6, "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf"), row("SOL", 0, "So11111111111111111111111111111111111111112")] }),
      derive,
    );
    expect(check.rows.map((r) => r.status)).toEqual(["unsupported", "covered"]);
    expect(check.floors).toEqual({});
  });
});

describe("sale markers", () => {
  it("is zero with no marker and never evaluates the anchor", () => {
    const anchor = vi.fn(() => "x");
    expect(saleFloor("BTC", anchor)).toBe(0);
    expect(anchor).not.toHaveBeenCalled();
  });

  it("applies only to the wallet it was proved for", () => {
    saveSaleFloors({ BTC: { anchor: derive.BTC(0), through: 31, paid: 9 } });
    expect(saleFloor("BTC", () => derive.BTC(0))).toBe(32);
    expect(saleFloor("BTC", () => walletSaleDerivers(other).BTC(0))).toBe(0);
    expect(saleFloor("LTC", () => derive.LTC(0))).toBe(0);
  });

  it("never moves backwards for the same wallet, and keeps other chains", () => {
    saveSaleFloors({ EVM: { anchor: derive.EVM(0), through: 57, paid: 143 }, BTC: { anchor: derive.BTC(0), through: 3, paid: 1 } });
    saveSaleFloors({ EVM: { anchor: derive.EVM(0).toLowerCase(), through: 12, paid: 150 } });
    const s = readSaleFloors();
    expect(s?.chains.EVM?.through).toBe(57);
    expect(s?.chains.EVM?.paid).toBe(150);
    expect(s?.chains.BTC?.through).toBe(3);
  });

  it("forgets the markers on reset and takes verified ones back afterwards", () => {
    saveSaleFloors({ EVM: { anchor: derive.EVM(0), through: 199, paid: 9 }, BTC: { anchor: derive.BTC(0), through: 31, paid: 2 } });
    expect(evmAddressCount(root, ROUNDUP_ADDRESS_COUNT)).toBe(200);
    clearSaleFloors();
    expect(readSaleFloors()).toBeNull();
    expect(saleFloor("BTC", () => derive.BTC(0))).toBe(0);
    expect(evmAddressCount(root, ROUNDUP_ADDRESS_COUNT)).toBe(ROUNDUP_ADDRESS_COUNT);
    saveSaleFloors({ EVM: { anchor: derive.EVM(0), through: 40, paid: 9 } });
    expect(saleFloor("EVM", () => derive.EVM(0))).toBe(41);
  });

  it("is capped and ignores a corrupted store", () => {
    saveSaleFloors({ EVM: { anchor: derive.EVM(0), through: 5000, paid: 1 } });
    expect(saleFloor("EVM", () => derive.EVM(0))).toBe(MAX_SALE_ADDRESSES);
    storage.set(SALE_FLOORS_BASE, '{"v":1,"checkedAt":"x","chains":{"EVM":{"anchor":1,"through":-4}}}');
    expect(saleFloor("EVM", () => derive.EVM(0))).toBe(0);
    storage.set(SALE_FLOORS_BASE, "not json");
    expect(saleFloor("EVM", () => derive.EVM(0))).toBe(0);
  });

  it("makes the cash-out round-up look past its usual 20 addresses", () => {
    expect(evmAddressCount(root, ROUNDUP_ADDRESS_COUNT)).toBe(20);
    saveSaleFloors({ EVM: { anchor: derive.EVM(0), through: 57, paid: 143 } });
    expect(evmAddressCount(root, ROUNDUP_ADDRESS_COUNT)).toBe(58);
    expect(evmAddressCount(other, ROUNDUP_ADDRESS_COUNT)).toBe(20);
  });
});

describe("a paid sale past the 20-address look-ahead", () => {
  const cases = [
    ["BTC", "bip84", scanBtcAccount, derive.BTC],
    ["LTC", "bip84", scanLtcAccount, derive.LTC],
    ["DOGE", "bip44", scanDogeAccount, derive.DOGE],
    ["ISK", "bip44", scanIskAccount, derive.ISK],
    ["TXC", "bip44", scanAccount, derive.TXC],
  ] as const;

  for (const [chain, kind, scan, addr] of cases) {
    const paid = addr(31);
    const setup = () => {
      reads.stats.mockImplementation(async (a: string) => (a === paid ? used : unused));
      reads.utxos.mockImplementation(async (a: string) =>
        a === paid ? [{ txid: "ab".repeat(32), vout: 0, value: 250_000, status: { confirmed: true } }] : [],
      );
    };

    it(`${chain}: is missed without a marker (the bug)`, async () => {
      setup();
      const snap = await (scan as (r: typeof root, k: string, o?: { deep?: boolean }) => Promise<{ balanceSats: number }>)(root, kind, { deep: true });
      expect(snap.balanceSats).toBe(0);
    });

    it.each([true, false])(`${chain}: is found with a marker (deep=%s)`, async (deep) => {
      setup();
      saveSaleFloors({ [chain]: { anchor: addr(0), through: 31, paid: 1 } });
      const run = scan as (r: typeof root, k: string, o?: { deep?: boolean }) => Promise<{ balanceSats: number }>;
      if (!deep) {
        // A refresh after an earlier scan that saw nothing.
        reads.stats.mockResolvedValue(unused);
        reads.utxos.mockResolvedValue([]);
        storage.delete(SALE_FLOORS_BASE);
        await run(root, kind);
        saveSaleFloors({ [chain]: { anchor: addr(0), through: 31, paid: 1 } });
        setup();
      }
      const snap = await run(root, kind, { deep });
      expect(snap.balanceSats).toBe(250_000);
    });
  }
});

describe("the signed question", () => {
  it("is signed by the wallet's TXC identity key over the canonical payload", async () => {
    const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const req = await buildSalesRequest({ mnemonic, now: new Date("2026-12-17T15:00:00.000Z") });
    expect(req.payload.type).toBe("hm-link-sales");
    expect(req.payload.issued_at).toBe("2026-12-17T15:00:00.000Z");
    expect(req.payload.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(verifyMessage(req.address, canonicalJson(req.payload), req.signature)).toBe(true);
    const again = await buildSalesRequest({ mnemonic });
    expect(again.payload.nonce).not.toBe(req.payload.nonce);
  });

  it("is forwarded only to the documented NectarPay path", () => {
    expect(isLinkProxyShape(new URL("https://app.nectar-pay.com/api/public/v1/wallet-link/sales"))).toBe(true);
    expect(isLinkProxyShape(new URL("https://app.nectar-pay.com/api/public/v1/wallet-link/sales/x"))).toBe(false);
    expect(isLinkProxyShape(new URL("https://app.nectar-pay.com/api/public/v1/sales"))).toBe(false);
  });
});
