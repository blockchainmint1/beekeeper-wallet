/**
 * Cash-out round-up: find every cashable stable on the EVM chains (first 20
 * derived addresses each), send them straight to VectorPay's per-chain
 * deposit address, and sign a proof that ties each send to the order.
 *
 * Attribution model (see docs/vectorpay-cashout-proof.md): VectorPay only
 * credits a deposit when the order carries its txid AND a signature from the
 * sending address over the proof message. Matching amounts never matter.
 */
import { createWalletClient, http, type Address } from "viem";
import type { BIP32Interface } from "bip32";
import { deriveEvmAccountAt, deriveEvmAddresses, evmClient, EVM_CHAINS, type StableEvmChainId } from "@/lib/chains/evm";
import { scanEvmAddresses } from "@/lib/chains/evm-scan";
import { encodeTransfer, USDC_BY_CHAIN, USDT_BY_CHAIN, type Erc20TokenMeta } from "@/lib/chains/erc20";
import { effectiveGasPrice } from "@/lib/chains/evm-sweep";
import { findLiveEvmTx, sendEvmTransaction } from "@/lib/chains/evm-send";
import { signMessageWithKey, verifyMessage } from "@/lib/txc/message-sign";
import { kindFromPath } from "@/lib/txc/omni-send";
import { DERIVATION_PATHS as TXC_PATHS } from "@/lib/txc/network";
import { deriveAddress } from "@/lib/txc/wallet";
import type { CashoutAsset } from "@/lib/vectorpay";
import { saleFloor } from "@/lib/nectar/sale-floors";

export const ROUNDUP_CHAINS: StableEvmChainId[] = ["eth", "base", "bsc"];
export const ROUNDUP_ADDRESS_COUNT = 20;

/**
 * How many EVM addresses to check: the usual count, or further when NectarPay
 * recorded a paid sale beyond it (src/lib/nectar/sale-floors.ts).
 */
export function evmAddressCount(root: BIP32Interface, base: number): number {
  return Math.max(base, saleFloor("EVM", () => deriveEvmAddresses(root, 1, 0)[0]!.address));
}
const TOKEN_GAS = 90_000n;
const NATIVE_GAS = 21_000n;

export interface EvmCashRow {
  key: string;
  chain: StableEvmChainId;
  index: number;
  address: Address;
  asset: CashoutAsset;
  token: Erc20TokenMeta;
  raw: bigint;
  amount: number;
  /** Native coin already at this address. */
  nativeWei: bigint;
  /** Estimated gas for the token transfer, in native wei. */
  gasWei: bigint;
  /** "ready": can pay its own fee. "fund": main address will top it up first. "nogas": nothing can pay. */
  gas: "ready" | "fund" | "nogas";
}

function tokensFor(chain: StableEvmChainId): { asset: CashoutAsset; meta: Erc20TokenMeta }[] {
  return [
    { asset: "USDC", meta: USDC_BY_CHAIN[chain] },
    { asset: "USDT", meta: USDT_BY_CHAIN[chain] },
  ];
}

/** Scan USDC/USDT on the first 20 addresses of every chain with a destination. */
export async function scanEvmCashable(
  root: BIP32Interface,
  chains: StableEvmChainId[],
): Promise<EvmCashRow[]> {
  const addrs = deriveEvmAddresses(root, evmAddressCount(root, ROUNDUP_ADDRESS_COUNT), 0);
  const perChain = await Promise.all(
    chains.map(async (chain) => {
      const tokens = tokensFor(chain);
      const [rows, perGas] = await Promise.all([
        scanEvmAddresses(chain, addrs, tokens.map((t) => t.meta)),
        effectiveGasPrice(chain).catch(() => 0n),
      ]);
      const gasWei = perGas * TOKEN_GAS;
      const out: EvmCashRow[] = [];
      for (const r of rows) {
        for (const t of tokens) {
          const raw = r.tokens[t.meta.symbol] ?? 0n;
          if (raw <= 0n) continue;
          out.push({
            key: `e:${chain}:${r.index}:${t.asset}`,
            chain,
            index: r.index,
            address: r.address,
            asset: t.asset,
            token: t.meta,
            raw,
            amount: Number(raw) / 10 ** t.meta.decimals,
            nativeWei: r.native,
            gasWei,
            gas: "ready",
          });
        }
      }
      // Decide who pays gas. Each address pays for its own sends when it can;
      // otherwise the main address (#0) tops it up, if it has enough left.
      const main = rows.find((r) => r.index === 0);
      let mainSpare = main?.native ?? 0n;
      const mainOwn = out.filter((x) => x.index === 0).length;
      mainSpare -= gasWei * BigInt(mainOwn);
      const byIndex = new Map<number, EvmCashRow[]>();
      for (const row of out) byIndex.set(row.index, [...(byIndex.get(row.index) ?? []), row]);
      for (const [index, list] of byIndex) {
        const need = gasWei * BigInt(list.length);
        if (index === 0) {
          const ok = (main?.native ?? 0n) >= need;
          list.forEach((x) => (x.gas = ok ? "ready" : "nogas"));
          continue;
        }
        if (list[0]!.nativeWei >= need) continue;
        // Top-up = 1.5× the shortfall plus the funding tx's own gas.
        const topUp = ((need - list[0]!.nativeWei) * 3n) / 2n + perGas * NATIVE_GAS;
        if (mainSpare >= topUp) {
          mainSpare -= topUp;
          list.forEach((x) => (x.gas = "fund"));
        } else list.forEach((x) => (x.gas = "nogas"));
      }
      return out;
    }),
  );
  return perChain.flat().sort((a, b) => b.amount - a.amount);
}

function walletFor(chain: StableEvmChainId, index: number, root: BIP32Interface) {
  const account = deriveEvmAccountAt(root, index);
  return {
    account,
    client: createWalletClient({ account, chain: EVM_CHAINS[chain].viemChain, transport: http(`/api/evm/${chain}`) }),
  };
}

/** Make sure `index` can pay for `count` token sends; funds it from #0 if needed. */
export async function ensureGas(root: BIP32Interface, chain: StableEvmChainId, index: number, count: number, tag?: string) {
  if (index === 0) return;
  const pub = evmClient(chain);
  const { account } = walletFor(chain, index, root);
  const main = walletFor(chain, 0, root);
  // A retry after a top-up that already went out: wait for that one instead.
  if (tag) {
    const prior = await findLiveEvmTx(chain, main.account.address, `${tag}:gas`);
    if (prior) await pub.waitForTransactionReceipt({ hash: prior, timeout: 180_000 });
  }
  const perGas = await effectiveGasPrice(chain);
  const need = perGas * TOKEN_GAS * BigInt(count);
  const have = await pub.getBalance({ address: account.address });
  if (have >= need) return;
  const top = ((need - have) * 3n) / 2n;
  const hash = await sendEvmTransaction(chain, main.client, { to: account.address, value: top }, tag ? `${tag}:gas` : undefined);
  await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
}

/** Send one token balance straight to the cash-out deposit address. */
export async function sendCashRow(
  root: BIP32Interface,
  row: EvmCashRow,
  to: Address,
  /** Partial cash-out: send less than the full scanned balance. */
  rawOverride?: bigint,
  /**
   * Cash-out reference + line. A retry with the same tag re-uses a transfer
   * that already went out instead of signing a second one (round-2 audit
   * 2.2: a partial line must never move twice).
   */
  tag?: string,
): Promise<`0x${string}`> {
  const { client, account } = walletFor(row.chain, row.index, root);
  if (tag) {
    const prior = await findLiveEvmTx(row.chain, account.address, tag);
    if (prior) return prior;
  }
  const raw = rawOverride !== undefined && rawOverride > 0n && rawOverride < row.raw ? rawOverride : row.raw;
  return sendEvmTransaction(row.chain, client, { to: row.token.address, data: encodeTransfer(to, raw), value: 0n }, tag);
}

/* ------------------------------------------------------------------ */
/* Proofs                                                              */
/* ------------------------------------------------------------------ */

export interface TransferProof {
  chain: string;
  asset: CashoutAsset;
  from: string;
  to: string;
  txids: string[];
  /** Decimal token amount the wallet sent (VectorPay re-reads the chain). */
  amount: string;
  message: string;
  signature: string;
}

import { proofMessage } from "./proof";
export { proofMessage };

/** EIP-191 personal_sign from the derived sending address. */
export async function signEvmProof(
  root: BIP32Interface,
  args: { reference: string; chain: StableEvmChainId; asset: CashoutAsset; index: number; to: string; txids: string[]; amount: string },
): Promise<TransferProof> {
  const account = deriveEvmAccountAt(root, args.index);
  const message = proofMessage({ ...args, from: account.address });
  const signature = await account.signMessage({ message });
  return { chain: args.chain, asset: args.asset, from: account.address, to: args.to, txids: args.txids, amount: args.amount, message, signature };
}

/**
 * Sign a TSD line with the key of the address the TSD actually leaves from
 * (`source`). Without a source — a cash-out started before lines were per
 * address — it is the Omni holder address m/44'/696969'/0'/0/0, as before.
 */
export function signTsdProof(
  root: BIP32Interface,
  args: { reference: string; to: string; txids: string[]; amount: string; source?: { address: string; path: string } },
): TransferProof {
  const address = args.source?.address ?? deriveAddress(root, "bip44", 0, 0).address;
  const path = args.source?.path ?? `${TXC_PATHS.bip44}/0/0`;
  const kind = kindFromPath(path);
  if (!kind) throw new Error("Couldn't locate the key for the TSD address.");
  const node = root.derivePath(path);
  if (!node.privateKey) throw new Error("Wallet locked");
  const message = proofMessage({ reference: args.reference, chain: "txc", asset: "TSD", from: address, to: args.to, txids: args.txids });
  const signed = signMessageWithKey({ privateKey: node.privateKey, kind, address, message });
  // The key at that path must really be this address's key.
  if (!verifyMessage(address, message, signed.signature)) throw new Error("The TSD address and its key don't match.");
  return { chain: "txc", asset: "TSD", from: address, to: args.to, txids: args.txids, amount: args.amount, message, signature: signed.signature };
}

/**
 * Stable, unguessable VectorPay customer ID for this seed. Derived from a
 * PRIVATE key on a dedicated path (never shared as an xpub), so merchants
 * holding our xpubs can't compute it and nobody can type someone else's.
 */
export async function cashoutCustomerId(root: BIP32Interface): Promise<string> {
  const key = root.derivePath("m/44'/696969'/77'/0/0").privateKey;
  if (!key) throw new Error("Wallet key unavailable");
  const tag = new TextEncoder().encode("beekeeper-vectorpay-customer-v1:");
  const buf = new Uint8Array(tag.length + key.length);
  buf.set(tag); buf.set(key, tag.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return "bk_" + Array.from(hash.slice(0, 20), (b) => b.toString(16).padStart(2, "0")).join("");
}
