/**
 * The funding step and the sends that follow it, with real keys and real
 * signing — only the network is faked. Proves each TSD send spends the coin
 * that was put on its own address, and nothing else.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Transaction, address as baddress, payments } from "bitcoinjs-lib";
import { deriveAddress, rootFromSeed, DUST_SATS } from "./wallet";
import { TXC_NETWORK } from "./network";
import type { AccountSnapshot, AccountUtxo } from "./scan";

const root = rootFromSeed(new Uint8Array(32).fill(7));
const KIND = "bip84" as const;
const spare = deriveAddress(root, "bip84", 1, 0);
const lineLegacy = deriveAddress(root, "bip44", 0, 3);
const lineSegwit = deriveAddress(root, "bip84", 0, 2);
const lineWrapped = deriveAddress(root, "bip49", 0, 1);
const deposit = deriveAddress(rootFromSeed(new Uint8Array(32).fill(9)), "bip44", 0, 0).address;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const spareScript = hex(payments.p2wpkh({ pubkey: spare.pubkey, network: TXC_NETWORK }).output!);

let utxos: AccountUtxo[] = [];
const sent: string[] = [];

vi.mock("./scan", () => ({
  scanAccount: async (): Promise<AccountSnapshot> => ({
    external: [lineLegacy, lineSegwit, lineWrapped],
    internal: [spare],
    nextReceiveAddress: deriveAddress(root, KIND, 0, 9).address,
    nextReceiveIndex: 9,
    nextChangeAddress: deriveAddress(root, KIND, 1, 1).address,
    nextChangeIndex: 1,
    balanceSats: utxos.reduce((s, u) => s + u.value, 0),
    utxos,
  }),
}));
vi.mock("./mempool", async (orig) => ({
  ...(await orig<typeof import("./mempool")>()),
  getFeeEstimates: async () => ({ fastestFee: 10, halfHourFee: 10, hourFee: 10, economyFee: 10, minimumFee: 10 }),
  getOutspend: async () => ({ spent: false }),
  broadcastTx: async (h: string) => {
    sent.push(h);
    return Transaction.fromHex(h).getId();
  },
}));

const { fundOmniGas, sendOmniToken, NO_GAS } = await import("./omni-send");

const balances = async (addresses: string[]) =>
  Object.fromEntries(addresses.map((a) => [a, { "39": "500000000" }]));

beforeEach(() => {
  sent.length = 0;
  utxos = [{ address: spare.address, txid: "11".repeat(32), vout: 0, value: 5_000_000, change: 1, index: 0, kind: KIND, witnessScriptHex: spareScript }];
});

describe("TSD network fees across several addresses", () => {
  it("one funding transaction, then each address sends from its own coin", async () => {
    const lines = [lineLegacy, lineSegwit, lineWrapped];
    const coins = await fundOmniGas({ root, kind: KIND, addresses: lines.map((l) => l.address) });
    expect(sent).toHaveLength(1);
    const funding = Transaction.fromHex(sent[0]!);
    expect(Object.keys(coins).sort()).toEqual(lines.map((l) => l.address).sort());

    for (const l of lines) {
      const coin = coins[l.address]!;
      const out = funding.outs[coin.vout]!;
      // The coin handed back really is the output paying this address.
      expect(baddress.fromOutputScript(out.script, TXC_NETWORK)).toBe(l.address);
      expect(Number(out.value)).toBe(coin.value);

      await sendOmniToken({ root, kind: KIND, propertyId: 39, amountUnits: 500_000_000n, to: deposit, from: l.address, fetchPerAddress: balances, gasInput: coin });
      const send = Transaction.fromHex(sent.at(-1)!);
      expect(send.ins).toHaveLength(1);
      expect(hex(Uint8Array.from(send.ins[0]!.hash).reverse())).toBe(funding.getId());
      expect(send.ins[0]!.index).toBe(coin.vout);
      // Payload first, then the deposit address; the fee coin is used up, nothing else moves.
      expect(send.outs).toHaveLength(2);
      expect(Number(send.outs[0]!.value)).toBe(0);
      expect(baddress.fromOutputScript(send.outs[1]!.script, TXC_NETWORK)).toBe(deposit);
      expect(Number(send.outs[1]!.value)).toBe(DUST_SATS);
    }
    expect(sent).toHaveLength(4);
    // Every funding output stays inside the wallet.
    const mine = new Set([...lines.map((l) => l.address), deriveAddress(root, KIND, 1, 1).address]);
    for (const out of funding.outs) expect(mine.has(baddress.fromOutputScript(out.script, TXC_NETWORK))).toBe(true);
  });

  it("sends nothing when the wallet holds no TXC, and the line says what is missing", async () => {
    utxos = [];
    expect(await fundOmniGas({ root, kind: KIND, addresses: [lineLegacy.address] })).toEqual({});
    expect(sent).toHaveLength(0);
    await expect(
      sendOmniToken({ root, kind: KIND, propertyId: 39, amountUnits: 500_000_000n, to: deposit, from: lineLegacy.address, fetchPerAddress: balances }),
    ).rejects.toThrow(NO_GAS);
    expect(sent).toHaveLength(0);
  });
});
