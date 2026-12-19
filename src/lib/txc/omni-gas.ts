/**
 * Network-fee planning for TSD (Omni) sends from several addresses.
 *
 * Omni takes the sender from a transaction's first input, so every address
 * that holds TSD needs a little TXC of its own before its TSD can move. A
 * merchant's TSD usually sits on addresses that never held TXC. This plans
 * ONE funding transaction that gives each such address exactly what its send
 * needs, drawn from whatever TXC the wallet holds anywhere, so every send can
 * follow straight away without waiting for a block.
 *
 * Pure: no network, no keys. `fundOmniGas` in omni-send.ts carries it out.
 */
import { scriptKindOf, type DerivationKind } from "./network";
import { DUST_SATS } from "./wallet";

export const OMNI_VBYTES = {
  bip84: { input: 68, output: 31, overhead: 11 },
  bip49: { input: 91, output: 32, overhead: 11 },
  bip44: { input: 148, output: 34, overhead: 10 },
} as const;
export const OMNI_OP_RETURN_VBYTES = 31;

/** A send chained on the funding transaction; keeps the unconfirmed family under the node's limit of 25. */
export const MAX_FUNDED_PER_TX = 20;
/** Headroom so a fee change between planning and sending can't strand a line. */
const HEADROOM = 1.4;

export function vsizeFor(primary: DerivationKind, inputs: { kind?: DerivationKind }[], nOut: number, omni: boolean) {
  const base = OMNI_VBYTES[scriptKindOf(primary)];
  const ins = inputs.reduce((s, u) => s + OMNI_VBYTES[scriptKindOf(u.kind ?? primary)].input, 0);
  return base.overhead + ins + base.output * nOut + (omni ? OMNI_OP_RETURN_VBYTES : 0);
}

/** One input, one output, one Omni payload — a send that spends only its funding coin. */
export function omniVsize(kind: DerivationKind) {
  const v = OMNI_VBYTES[scriptKindOf(kind)];
  return v.overhead + v.input + v.output + OMNI_OP_RETURN_VBYTES;
}

/** TXC to put on an address so one TSD send can leave it (dust output + fee, with headroom). */
export function gasForLine(kind: DerivationKind, feeRate: number): number {
  return Math.ceil((DUST_SATS + Math.ceil(omniVsize(kind) * feeRate)) * HEADROOM);
}

export interface GasUtxo {
  txid: string;
  vout: number;
  value: number;
  address: string;
  kind?: DerivationKind;
}

export interface GasLine {
  address: string;
  kind: DerivationKind;
}

export interface OmniGasPlan<U extends GasUtxo> {
  /** Line addresses that can send (their own TXC, or funded by this plan), in the order given. */
  covered: string[];
  /** Line addresses left out — the wallet's TXC doesn't stretch that far, or the per-round cap. */
  uncovered: string[];
  /** Funding outputs, in transaction output order. Empty when nothing needs funding. */
  fund: { address: string; sats: number }[];
  inputs: U[];
  feeSats: number;
  /** TXC still missing to cover every line; 0 when only the per-round cap left lines out. */
  shortSats: number;
}

/** True when the address's own coins can pay for its send without touching any other coin. */
function paysItself<U extends GasUtxo>(line: GasLine, utxos: U[], feeRate: number, primary: DerivationKind): boolean {
  const own = utxos.filter((u) => u.address === line.address).sort((a, b) => b.value - a.value);
  const picked: U[] = [];
  let acc = 0;
  for (const u of own) {
    picked.push(u);
    acc += u.value;
    const fee = Math.ceil(vsizeFor(primary, picked, 2, true) * feeRate);
    if (acc >= Math.ceil((2 * DUST_SATS + fee) * HEADROOM)) return true;
  }
  return false;
}

type Attempt<U extends GasUtxo> =
  | { ok: true; fund: { address: string; sats: number }[]; inputs: U[]; feeSats: number }
  | { ok: false; shortSats: number };

function attempt<U extends GasUtxo>(
  lines: GasLine[],
  utxos: U[],
  feeRate: number,
  primary: DerivationKind,
  allowSelfPay: boolean,
  maxFunded: number,
): Attempt<U> {
  const selfPay = new Set(allowSelfPay ? lines.filter((l) => paysItself(l, utxos, feeRate, primary)).map((l) => l.address) : []);
  const needy = lines.filter((l) => !selfPay.has(l.address));
  if (needy.length === 0) return { ok: true, fund: [], inputs: [], feeSats: 0 };
  if (needy.length > maxFunded) return { ok: false, shortSats: 0 };
  const fund = needy.map((l) => ({ address: l.address, sats: gasForLine(l.kind, feeRate) }));
  const total = fund.reduce((s, f) => s + f.sats, 0);
  // Coins on an address that pays for itself stay there for its own send.
  const pool = utxos.filter((u) => !selfPay.has(u.address)).sort((a, b) => b.value - a.value);
  const inputs: U[] = [];
  let acc = 0;
  let feeSats = Math.ceil(vsizeFor(primary, [], fund.length + 1, false) * feeRate);
  for (const u of pool) {
    inputs.push(u);
    acc += u.value;
    feeSats = Math.ceil(vsizeFor(primary, inputs, fund.length + 1, false) * feeRate);
    if (acc >= total + feeSats) return { ok: true, fund, inputs, feeSats };
  }
  return { ok: false, shortSats: total + feeSats - acc };
}

/**
 * Plan fees for `lines` (most important first). Covers as many as the
 * wallet's TXC allows, dropping from the end; never plans a coin twice.
 */
export function planOmniGas<U extends GasUtxo>(args: {
  lines: GasLine[];
  utxos: U[];
  feeRate: number;
  primary: DerivationKind;
  maxFunded?: number;
}): OmniGasPlan<U> {
  const seen = new Set<string>();
  const lines = args.lines.filter((l) => (seen.has(l.address) ? false : (seen.add(l.address), true)));
  const maxFunded = args.maxFunded ?? MAX_FUNDED_PER_TX;
  let shortSats = 0;
  for (let n = lines.length; n >= 1; n--) {
    const head = lines.slice(0, n);
    let short = Infinity;
    // First leave self-paying addresses alone; if that can't work, fund every line from all coins.
    for (const allowSelfPay of [true, false]) {
      const r = attempt(head, args.utxos, args.feeRate, args.primary, allowSelfPay, maxFunded);
      if (r.ok) {
        return {
          covered: head.map((l) => l.address),
          uncovered: lines.slice(n).map((l) => l.address),
          fund: r.fund,
          inputs: r.inputs,
          feeSats: r.feeSats,
          shortSats,
        };
      }
      short = Math.min(short, r.shortSats);
    }
    if (n === lines.length) shortSats = Number.isFinite(short) ? short : 0;
  }
  return { covered: [], uncovered: lines.map((l) => l.address), fund: [], inputs: [], feeSats: 0, shortSats };
}
