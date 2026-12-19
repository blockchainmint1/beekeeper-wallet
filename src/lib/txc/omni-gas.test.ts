import { describe, expect, it } from "vitest";
import { gasForLine, planOmniGas, type GasUtxo } from "./omni-gas";

const KIND = "bip44" as const;
const RATE = 10;
const line = (address: string) => ({ address, kind: KIND });
const coin = (address: string, value: number, n = 0): GasUtxo => ({ txid: `${address}-${n}`, vout: 0, value, address, kind: KIND });
const need = gasForLine(KIND, RATE);

describe("planOmniGas", () => {
  it("funds a TSD address that holds no TXC from TXC held elsewhere", () => {
    const plan = planOmniGas({ lines: [line("A")], utxos: [coin("spare", 1_000_000)], feeRate: RATE, primary: KIND });
    expect(plan.covered).toEqual(["A"]);
    expect(plan.fund).toEqual([{ address: "A", sats: need }]);
    expect(plan.inputs.map((u) => u.address)).toEqual(["spare"]);
    expect(plan.shortSats).toBe(0);
  });

  it("funds every address in one transaction", () => {
    const plan = planOmniGas({ lines: [line("A"), line("B"), line("C")], utxos: [coin("spare", 1_000_000)], feeRate: RATE, primary: KIND });
    expect(plan.fund.map((f) => f.address)).toEqual(["A", "B", "C"]);
    expect(plan.inputs).toHaveLength(1);
    expect(plan.uncovered).toEqual([]);
  });

  it("leaves an address alone when its own TXC covers its send, and never spends that coin for others", () => {
    const plan = planOmniGas({
      lines: [line("A"), line("B")],
      utxos: [coin("A", 500_000), coin("spare", 500_000)],
      feeRate: RATE,
      primary: KIND,
    });
    expect(plan.covered).toEqual(["A", "B"]);
    expect(plan.fund.map((f) => f.address)).toEqual(["B"]);
    expect(plan.inputs.map((u) => u.address)).toEqual(["spare"]);
  });

  it("when all the TXC sits on one TSD address, funds every line from it", () => {
    const plan = planOmniGas({ lines: [line("A"), line("B")], utxos: [coin("A", 500_000)], feeRate: RATE, primary: KIND });
    expect(plan.covered).toEqual(["A", "B"]);
    expect(plan.fund.map((f) => f.address)).toEqual(["A", "B"]);
    expect(plan.inputs.map((u) => u.address)).toEqual(["A"]);
  });

  it("covers the biggest lines first when the wallet's TXC runs out, and says how much is missing", () => {
    const plan = planOmniGas({
      lines: [line("A"), line("B"), line("C")],
      utxos: [coin("spare", need + 5_000)],
      feeRate: RATE,
      primary: KIND,
    });
    expect(plan.covered).toEqual(["A"]);
    expect(plan.uncovered).toEqual(["B", "C"]);
    expect(plan.shortSats).toBeGreaterThan(need);
  });

  it("covers nothing and reports the shortfall when the wallet holds no TXC", () => {
    const plan = planOmniGas({ lines: [line("A")], utxos: [], feeRate: RATE, primary: KIND });
    expect(plan.covered).toEqual([]);
    expect(plan.fund).toEqual([]);
    expect(plan.shortSats).toBeGreaterThanOrEqual(need);
  });

  it("never plans to spend more than the coins it picked", () => {
    const utxos = [coin("s1", 30_000, 1), coin("s2", 30_000, 2), coin("s3", 30_000, 3)];
    const plan = planOmniGas({ lines: [line("A"), line("B")], utxos, feeRate: RATE, primary: KIND });
    const spent = plan.fund.reduce((s, f) => s + f.sats, 0) + plan.feeSats;
    const have = plan.inputs.reduce((s, u) => s + u.value, 0);
    expect(spent).toBeLessThanOrEqual(have);
    expect(new Set(plan.inputs.map((u) => u.txid)).size).toBe(plan.inputs.length);
  });

  it("holds lines past the per-round cap for the next cash-out without calling it a shortfall", () => {
    const plan = planOmniGas({
      lines: [line("A"), line("B"), line("C")],
      utxos: [coin("spare", 10_000_000)],
      feeRate: RATE,
      primary: KIND,
      maxFunded: 2,
    });
    expect(plan.covered).toEqual(["A", "B"]);
    expect(plan.uncovered).toEqual(["C"]);
    expect(plan.shortSats).toBe(0);
  });

  it("counts an address once even if listed twice", () => {
    const plan = planOmniGas({ lines: [line("A"), line("A")], utxos: [coin("spare", 1_000_000)], feeRate: RATE, primary: KIND });
    expect(plan.fund).toHaveLength(1);
  });
});
