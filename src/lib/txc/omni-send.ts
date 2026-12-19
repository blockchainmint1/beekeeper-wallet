/**
 * Headless Omni token send (e.g. TSD) — the same coin selection, holder
 * funding and broadcast logic as the Send screen, callable from anywhere
 * (the cash-out screen sends TSD inline with it).
 */
import type { BIP32Interface } from "bip32";
import { payments } from "bitcoinjs-lib";
import { scanAccount } from "@/lib/txc/scan";
import { buildAndSignTx, DUST_SATS, type UtxoInput } from "@/lib/txc/wallet";
import { filterReserved, reserveOutpoints } from "@/lib/txc/spent-outpoints";
import { scriptKindOf, DERIVATION_PATHS, TXC_NETWORK, type DerivationKind } from "@/lib/txc/network";
import { broadcastTx, getFeeEstimates, getOutspend } from "@/lib/txc/mempool";
import { MEMPOOL_API } from "@/lib/txc/network";
import { buildSimpleSendPayload, isOmniCompatibleAddress } from "@/lib/txc/tokens";
import { omniVsize, planOmniGas, vsizeFor, type GasLine } from "@/lib/txc/omni-gas";

const DUST = DUST_SATS;
/** Shown on a line the wallet can't pay the fee for. */
export const NO_GAS = "This wallet needs a little more TXC for the network fee. Add TXC, then tap Try again.";

export function kindFromPath(path: string): DerivationKind | null {
  for (const [kind, prefix] of Object.entries(DERIVATION_PATHS)) {
    if (path.startsWith(prefix + "/")) return kind as DerivationKind;
  }
  return null;
}

function scriptHexFor(pubkey: Uint8Array, kind: DerivationKind): string | undefined {
  const script = scriptKindOf(kind);
  if (script === "bip44") return undefined;
  const inner = payments.p2wpkh({ pubkey, network: TXC_NETWORK });
  const out = script === "bip84" ? inner.output : payments.p2sh({ redeem: inner, network: TXC_NETWORK }).output;
  if (!out) return undefined;
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type PerAddressTokenBalances = Record<string, Record<string, string>>;

export async function sendOmniToken(opts: {
  root: BIP32Interface;
  kind: DerivationKind;
  propertyId: number;
  amountUnits: bigint;
  to: string;
  /** Send from exactly this address (a cash-out line is tied to one address). */
  from?: string;
  fetchPerAddress: (addresses: string[], propertyIds: number[]) => Promise<PerAddressTokenBalances>;
  onProgress?: (msg: string) => void;
  /** Cash-out reference + line: a retry re-uses a send that already went out. */
  tag?: string;
  /**
   * A coin already put on the sending address for this send (`fundOmniGas`).
   * The send spends exactly this coin, so it never reaches for a coin that
   * was set aside for another line.
   */
  gasInput?: UtxoInput;
}): Promise<string> {
  const { root, kind, propertyId, amountUnits, onProgress } = opts;
  const to = opts.to.trim();
  if (!isOmniCompatibleAddress(to)) throw new Error("The cash-out address can't receive tokens.");
  if (amountUnits <= 0n) throw new Error("Nothing to send.");
  if (opts.tag) {
    onProgress?.("Checking for an earlier attempt…");
    const prior = await findLiveTagged(opts.tag);
    if (prior) return prior;
  }

  onProgress?.("Checking coins…");
  const [account, fees] = await Promise.all([scanAccount(root, kind), getFeeEstimates().catch(() => null)]);
  const feeRate = Math.max(fees?.halfHourFee ?? 10, fees?.minimumFee ?? 10, 10);
  const infos = [...account.external, ...account.internal]
    .map((d) => ({ ...d, kind: kindFromPath(d.path) }))
    .filter((d): d is typeof d & { kind: DerivationKind } => d.kind !== null);
  const own = infos.map((a) => a.address);
  const perAddr = await opts.fetchPerAddress(own, [propertyId]);
  const holders = own
    .map((a) => ({ addr: a, bal: BigInt(perAddr[a]?.[String(propertyId)] ?? "0") }))
    .filter((h) => h.bal >= amountUnits && (!opts.from || h.addr === opts.from))
    .sort((a, b) => (b.bal > a.bal ? 1 : b.bal < a.bal ? -1 : 0));
  if (holders.length === 0) {
    throw new Error(
      opts.from
        ? "That address no longer holds that much TSD — close Cash out and open it again."
        : "No single address holds that much — try a smaller amount.",
    );
  }
  const sender = holders[0].addr;
  const sorted = [...filterReserved(account.utxos)].sort((a, b) => b.value - a.value);
  const senderUtxos = sorted.filter((u) => u.address === sender);
  const otherUtxos = sorted.filter((u) => u.address !== sender);

  async function assertUnspent(list: { txid: string; vout: number }[]) {
    const spent = await Promise.all(
      list.map((u) => getOutspend(u.txid, u.vout).then((r) => r.spent).catch(() => false)),
    );
    if (spent.some(Boolean)) {
      reserveOutpoints(list.filter((_, i) => spent[i]));
      throw new Error("Some coins were just used elsewhere — tap Try again.");
    }
  }

  let inputs: UtxoInput[];
  let feeSats: number;

  if (opts.gasInput) {
    if (opts.gasInput.value <= DUST) throw new Error(NO_GAS);
    inputs = [opts.gasInput];
    feeSats = opts.gasInput.value - DUST;
  } else if (senderUtxos.length === 0) {
    // Holder has no TXC for the fee: fund it first, then chain the transfer.
    const info = infos.find((a) => a.address === sender);
    if (!info) throw new Error("Couldn't locate the sending address key.");
    feeSats = Math.ceil(omniVsize(info.kind) * feeRate);
    const fundSats = Math.ceil((DUST + feeSats) * 1.4);
    const picked: typeof sorted = [];
    let acc = 0;
    let fundFee = 0;
    for (const u of otherUtxos) {
      picked.push(u);
      acc += u.value;
      fundFee = Math.ceil(vsizeFor(kind, picked, 2, false) * feeRate);
      if (acc >= fundSats + fundFee) break;
    }
    if (acc < fundSats + fundFee) throw new Error(NO_GAS);
    await assertUnspent(picked);
    if (acc - fundSats - fundFee < DUST) fundFee = acc - fundSats;
    onProgress?.("Funding address…");
    const fundTx = buildAndSignTx({
      root,
      kind,
      inputs: picked,
      outputs: [{ address: sender, valueSats: fundSats }],
      changeAddress: account.nextChangeAddress,
      changeIndex: account.nextChangeIndex,
      feeSats: fundFee,
    });
    const fundTxid = await broadcastTx(fundTx.hex);
    reserveOutpoints(picked.map((u) => ({ txid: u.txid, vout: u.vout })));
    inputs = [
      {
        txid: fundTxid,
        vout: 0,
        value: fundSats,
        change: info.change,
        index: info.index,
        kind: info.kind,
        witnessScriptHex: scriptHexFor(info.pubkey, info.kind),
        nonWitnessUtxoHex: scriptKindOf(info.kind) === "bip44" ? fundTx.hex : undefined,
      },
    ];
    feeSats = fundSats - DUST;
  } else {
    const ordered = [...senderUtxos, ...otherUtxos];
    const picked: typeof sorted = [];
    let acc = 0;
    feeSats = 0;
    for (const u of ordered) {
      picked.push(u);
      acc += u.value;
      feeSats = Math.ceil(vsizeFor(kind, picked, 2, true) * feeRate);
      if (acc >= DUST + feeSats + DUST) break;
    }
    if (acc < DUST + feeSats) throw new Error(NO_GAS);
    await assertUnspent(picked);
    inputs = picked;
  }

  onProgress?.("Sending…");
  const built = buildAndSignTx({
    root,
    kind,
    inputs,
    outputs: [{ address: to, valueSats: DUST }],
    changeAddress: sender,
    changeIndex: account.nextChangeIndex,
    feeSats,
    opReturnData: buildSimpleSendPayload(propertyId, amountUnits),
  });
  if (opts.tag) rememberTagged(opts.tag, built.txid, built.hex);
  const txid = await broadcastTx(built.hex);
  reserveOutpoints(inputs.map((u) => ({ txid: u.txid, vout: u.vout })));
  return txid;
}

/**
 * Put the network fee on every TSD address that needs one — a single
 * transaction, from whatever TXC the wallet holds — and hand back the coin
 * each address's send should spend. Nothing leaves the wallet: every output
 * is one of its own addresses. Addresses the wallet can't afford are simply
 * left out (their send reports the shortfall).
 */
export async function fundOmniGas(opts: {
  root: BIP32Interface;
  kind: DerivationKind;
  /** TSD-holding addresses about to send, most important first. */
  addresses: string[];
  onProgress?: (msg: string) => void;
}): Promise<Record<string, UtxoInput>> {
  const { root, kind } = opts;
  opts.onProgress?.("Preparing network fees…");
  const [account, fees] = await Promise.all([scanAccount(root, kind), getFeeEstimates().catch(() => null)]);
  const feeRate = Math.max(fees?.halfHourFee ?? 10, fees?.minimumFee ?? 10, 10);
  const infos = new Map(
    [...account.external, ...account.internal].map((d) => [d.address, { ...d, kind: kindFromPath(d.path) }] as const),
  );
  const lines: GasLine[] = [];
  for (const address of opts.addresses) {
    const k = infos.get(address)?.kind;
    if (k) lines.push({ address, kind: k });
  }
  const plan = planOmniGas({ lines, utxos: filterReserved(account.utxos), feeRate, primary: kind });
  if (plan.fund.length === 0) return {};
  const spent = await Promise.all(plan.inputs.map((u) => getOutspend(u.txid, u.vout).then((r) => r.spent).catch(() => false)));
  if (spent.some(Boolean)) {
    reserveOutpoints(plan.inputs.filter((_, i) => spent[i]));
    throw new Error("Some coins were just used elsewhere — tap Try again.");
  }
  const tx = buildAndSignTx({
    root,
    kind,
    inputs: plan.inputs,
    outputs: plan.fund.map((f) => ({ address: f.address, valueSats: f.sats })),
    changeAddress: account.nextChangeAddress,
    changeIndex: account.nextChangeIndex,
    feeSats: plan.feeSats,
  });
  const txid = await broadcastTx(tx.hex);
  reserveOutpoints(plan.inputs.map((u) => ({ txid: u.txid, vout: u.vout })));
  const out: Record<string, UtxoInput> = {};
  plan.fund.forEach((f, vout) => {
    const info = infos.get(f.address);
    if (!info?.kind) return;
    const witnessScriptHex = scriptHexFor(info.pubkey, info.kind);
    out[f.address] = {
      txid,
      vout,
      value: f.sats,
      change: info.change,
      index: info.index,
      kind: info.kind,
      ...(witnessScriptHex ? { witnessScriptHex } : {}),
      ...(scriptKindOf(info.kind) === "bip44" ? { nonWitnessUtxoHex: tx.hex } : {}),
    };
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Retry safety (round-2 audit 2.2)                                    */
/* ------------------------------------------------------------------ */

const TAGGED_KEY = "beekeeper.omni-tagged.v1";
type Tagged = Record<string, { txid: string; hex: string; at: number }>;

function readTagged(): Tagged {
  try {
    const s = JSON.parse(localStorage.getItem(TAGGED_KEY) ?? "{}") as Tagged;
    const now = Date.now();
    for (const k of Object.keys(s)) if (now - s[k]!.at > 7 * 24 * 60 * 60_000) delete s[k];
    return s;
  } catch {
    return {};
  }
}

function rememberTagged(tag: string, txid: string, hex: string) {
  try {
    const s = readTagged();
    s[tag] = { txid, hex, at: Date.now() };
    localStorage.setItem(TAGGED_KEY, JSON.stringify(s));
  } catch {
    /* noop */
  }
}

/**
 * The TSD send saved under this tag, if the network has it or still takes it
 * — so "Try again" after a broadcast that only looked failed re-uses it
 * instead of sending the TSD twice. Null means a fresh send is safe.
 */
async function findLiveTagged(tag: string): Promise<string | null> {
  const entry = readTagged()[tag];
  if (!entry) return null;
  const res = await fetch(`${MEMPOOL_API}/tx/${entry.txid}`, { headers: { accept: "application/json" } }).catch(() => null);
  if (res?.ok) return entry.txid;
  if (!res || (res.status !== 404 && res.status !== 400)) {
    throw new Error("Couldn't check the network for the earlier TSD send — try again in a moment.");
  }
  try {
    await broadcastTx(entry.hex);
    return entry.txid;
  } catch (cause) {
    const msg = String((cause as Error)?.message ?? cause).toLowerCase();
    if (msg.includes("already") || msg.includes("txn-already")) return entry.txid;
    return null; // inputs spent elsewhere / rejected — it can never confirm
  }
}
