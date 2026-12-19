import { describe, expect, it } from "vitest";
import { tsdLineKey, tsdLines } from "./tsd-lines";
import { planOneTap } from "./one-tap";
import { CASHOUT_FEE_BPS, ORDER_MAX_LINES, quoteCashout } from "@/lib/vectorpay";
import { BIP32Factory } from "bip32";
import * as ecc from "@bitcoinerlab/secp256k1";
import { signTsdProof } from "./roundup";
import { checkCashoutProof } from "./proof";
import { deriveAddress } from "@/lib/txc/wallet";

const root = BIP32Factory(ecc).fromSeed(new Uint8Array(32).fill(7));
const DEPOSIT = deriveAddress(BIP32Factory(ecc).fromSeed(new Uint8Array(32).fill(9)), "bip44", 0, 0).address;
const REF = "BK-TEST-" + "A".repeat(24);


const A = { address: "Tmain", path: "m/44'/696969'/0'/0/0" };
const B = { address: "Tsecond", path: "m/44'/696969'/0'/0/3" };

describe("TSD cash-out lines", () => {
  it("makes one line per address, each with that address's own balance", () => {
    const lines = tsdLines([A, B], { Tmain: "0", Tsecond: "500000000" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: tsdLineKey("Tsecond"), address: "Tsecond", path: B.path, coinAmount: 5 });
  });

  it("never adds two addresses into one line", () => {
    const lines = tsdLines([A, B], { Tmain: "200000000", Tsecond: "300000000" });
    expect(lines.map((l) => [l.address, l.coinAmount])).toEqual([["Tsecond", 3], ["Tmain", 2]]);
  });

  it("skips dust under one cent, unknown addresses and repeats", () => {
    const lines = tsdLines([A, A, B], { Tmain: "999999", Tsecond: "junk", Tother: "900000000" });
    expect(lines).toEqual([]);
  });
});

describe("cash-out fee", () => {
  it("charges no service fee: $5 cashed out is $5 to the bank", () => {
    expect(CASHOUT_FEE_BPS).toBe(0);
    const q = quoteCashout(5);
    expect(q.feeUsd).toBe(0);
    expect(q.settlementUsd).toBe(5);
  });
});

describe("one-tap line cap", () => {
  it("never plans more lines than one order may carry", () => {
    const rows = Array.from({ length: ORDER_MAX_LINES + 10 }, (_, i) => ({ key: `k${i}`, chain: "txc", usd: 2 }));
    const plan = planOneTap(rows, 1000);
    expect(plan.keys).toHaveLength(ORDER_MAX_LINES);
    expect(plan.total).toBe(ORDER_MAX_LINES * 2);
  });
});

describe("TSD proof signer", () => {
  const cases = [
    ["a later legacy address", deriveAddress(root, "bip44", 0, 3)],
    ["a native segwit address", deriveAddress(root, "bip84", 0, 1)],
    ["a wrapped segwit change address", deriveAddress(root, "bip49", 1, 2)],
  ] as const;

  for (const [name, derived] of cases) {
    it(`signs with ${name} and the server accepts it for that address`, async () => {
      const proof = signTsdProof(root, { reference: REF, to: DEPOSIT, txids: [], amount: "5", source: { address: derived.address, path: derived.path } });
      expect(proof.from).toBe(derived.address);
      expect(
        await checkCashoutProof({ reference: REF, chain: "txc", asset: "TSD", to: DEPOSIT, from: proof.from, txids: [], message: proof.message, signature: proof.signature }),
      ).toBeNull();
    });
  }

  it("refuses a path that is not this address's key", () => {
    const wrong = deriveAddress(root, "bip44", 0, 4);
    const real = deriveAddress(root, "bip44", 0, 3);
    expect(() => signTsdProof(root, { reference: REF, to: DEPOSIT, txids: [], amount: "5", source: { address: real.address, path: wrong.path } })).toThrow();
  });

  it("still signs with the main address when a line has no source (older in-progress cash-outs)", () => {
    const proof = signTsdProof(root, { reference: REF, to: DEPOSIT, txids: [], amount: "5" });
    expect(proof.from).toBe(deriveAddress(root, "bip44", 0, 0).address);
  });
});
