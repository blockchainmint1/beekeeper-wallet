/**
 * "Where did my NectarPay sales land?" — the wallet asks NectarPay for the
 * highest paid address number on each chain, proves the answer against its
 * own keys, and stores it as a look-at-least-this-far marker
 * (src/lib/nectar/sale-floors.ts).
 *
 * Wire format (docs/nectarpay-sales-locator-request.md), same signing recipe
 * as the existing wallet-link status call:
 *
 *   POST https://app.nectar-pay.com/api/public/v1/wallet-link/sales
 *     { payload: { v: 1, type: "hm-link-sales", nonce, issued_at },
 *       signature: <base64 BIP-137>, address: <TXC identity address> }
 *     ← { linked: true,
 *         chains: [{ chain: "EVM", paid_count: 143,
 *                    highest_paid_index: 57, highest_paid_address: "0x…" }] }
 *
 * Trust: NectarPay's answer is a hint, never an authority. A chain's marker
 * is accepted only when the wallet derives `highest_paid_address` itself at
 * `highest_paid_index`. Amounts and balances are never taken from this reply.
 */
import type { BIP32Interface } from "bip32";
import { deriveEvmAddresses } from "@/lib/chains/evm";
import { deriveAddress as deriveBtc } from "@/lib/btc/wallet";
import { deriveAddress as deriveDoge } from "@/lib/doge/wallet";
import { deriveAddress as deriveIsk } from "@/lib/isk/wallet";
import { deriveAddress as deriveLtc } from "@/lib/ltc/wallet";
import { signMessageWithSeed } from "@/lib/txc/message-sign";
import { deriveAddress as deriveTxc } from "@/lib/txc/wallet";
import { NECTAR_TRUSTED_HOST, canonicalJson } from "./link";
import { MAX_SALE_ADDRESSES, SALE_CHAINS, type SaleChain, type SaleFloor } from "./sale-floors";

export const NECTAR_SALES_URL = `https://${NECTAR_TRUSTED_HOST}/api/public/v1/wallet-link/sales`;
const PROXY = "/api/nectar/link";
/** Most chain rows read from one reply; anything longer is refused. */
const MAX_CHAIN_ROWS = 32;

export interface ReportedChain {
  chain: string;
  paidCount: number;
  /** null when the chain has no paid sale. */
  highestIndex: number | null;
  highestAddress: string | null;
}

export interface SalesReply {
  linked: boolean;
  chains: ReportedChain[];
}

/** Thrown when NectarPay doesn't answer this question (yet). */
export class SalesNotOfferedError extends Error {
  constructor() {
    super("NectarPay doesn't offer the sale check yet.");
    this.name = "SalesNotOfferedError";
  }
}

function count(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100_000_000 ? v : null;
}

/** Validate NectarPay's reply. Any malformed row fails the whole reply. */
export function parseSalesReply(raw: unknown): SalesReply {
  const bad = (): never => {
    throw new Error("NectarPay's answer was not in the expected form.");
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) bad();
  const body = raw as Record<string, unknown>;
  if (typeof body["linked"] !== "boolean") bad();
  if (!body["linked"]) return { linked: false, chains: [] };
  const rows = body["chains"];
  if (!Array.isArray(rows) || rows.length > MAX_CHAIN_ROWS) bad();
  const seen = new Set<string>();
  const chains = (rows as unknown[]).map((r): ReportedChain => {
    if (!r || typeof r !== "object" || Array.isArray(r)) bad();
    const row = r as Record<string, unknown>;
    const chain = row["chain"];
    if (typeof chain !== "string" || !/^[A-Z0-9]{2,12}$/.test(chain) || seen.has(chain)) bad();
    seen.add(chain as string);
    const paidCount = count(row["paid_count"]);
    if (paidCount === null) bad();
    const idx = row["highest_paid_index"];
    const addr = row["highest_paid_address"];
    if (idx === null || idx === undefined) {
      if (paidCount !== 0 || (addr !== null && addr !== undefined)) bad();
      return { chain: chain as string, paidCount: 0, highestIndex: null, highestAddress: null };
    }
    const highestIndex = count(idx);
    if (highestIndex === null || paidCount === 0) bad();
    if (typeof addr !== "string" || addr.length < 20 || addr.length > 120) bad();
    return {
      chain: chain as string,
      paidCount: paidCount as number,
      highestIndex,
      highestAddress: addr as string,
    };
  });
  return { linked: true, chains };
}

/** Address #index on the account NectarPay was handed for each chain. */
export type SaleDerivers = Record<SaleChain, (index: number) => string>;

export function walletSaleDerivers(root: BIP32Interface): SaleDerivers {
  return {
    EVM: (i) => deriveEvmAddresses(root, 1, i)[0]!.address,
    BTC: (i) => deriveBtc(root, "bip84", 0, i).address,
    LTC: (i) => deriveLtc(root, "bip84", 0, i).address,
    DOGE: (i) => deriveDoge(root, "bip44", 0, i).address,
    TXC: (i) => deriveTxc(root, "bip44", 0, i).address,
    ISK: (i) => deriveIsk(root, "bip44", 0, i).address,
  };
}

export type SaleCheckStatus =
  /** Every paid sale is inside what BeeKeeper checks. */
  | "covered"
  /** Covered up to the cap; sales beyond it are not checked. */
  | "capped"
  /** NectarPay's address isn't this wallet's — the answer was ignored. */
  | "mismatch"
  /** BeeKeeper has one address on this chain; sales on other addresses aren't checked. */
  | "unsupported"
  /** No paid sales. */
  | "none";

export interface SaleCheckRow {
  chain: string;
  paidCount: number;
  highestIndex: number | null;
  status: SaleCheckStatus;
}

export interface SaleCheck {
  rows: SaleCheckRow[];
  floors: Partial<Record<SaleChain, SaleFloor>>;
  totalPaid: number;
  /** True when every paid sale on every chain is inside what BeeKeeper checks. */
  allCovered: boolean;
}

function same(a: string, b: string): boolean {
  return a === b || (a.startsWith("0x") && a.toLowerCase() === b.toLowerCase());
}

function isSaleChain(c: string): c is SaleChain {
  return (SALE_CHAINS as readonly string[]).includes(c);
}

/** Prove NectarPay's answer against the wallet's own keys. Pure. */
export function checkSales(reply: SalesReply, derive: SaleDerivers): SaleCheck {
  const rows: SaleCheckRow[] = [];
  const floors: Partial<Record<SaleChain, SaleFloor>> = {};
  for (const c of reply.chains) {
    const base = { chain: c.chain, paidCount: c.paidCount, highestIndex: c.highestIndex };
    if (c.highestIndex === null || c.highestAddress === null) {
      rows.push({ ...base, status: "none" });
      continue;
    }
    if (!isSaleChain(c.chain)) {
      // Single-address chains (Tron, Solana…): fine at #0, unchecked beyond it.
      rows.push({ ...base, status: c.highestIndex === 0 ? "covered" : "unsupported" });
      continue;
    }
    // Always prove the address at the reported number, however far away it is:
    // deriving costs the same at any index, and the reply parser already
    // bounds it. Only what is STORED is capped (MAX_SALE_ADDRESSES).
    let mine = false;
    try {
      mine = same(derive[c.chain](c.highestIndex), c.highestAddress);
    } catch {
      mine = false;
    }
    if (!mine) {
      rows.push({ ...base, status: "mismatch" });
      continue;
    }
    const capped = c.highestIndex >= MAX_SALE_ADDRESSES;
    floors[c.chain] = {
      anchor: derive[c.chain](0),
      through: capped ? MAX_SALE_ADDRESSES - 1 : c.highestIndex,
      paid: c.paidCount,
    };
    rows.push({ ...base, status: capped ? "capped" : "covered" });
  }
  const totalPaid = rows.reduce((n, r) => n + r.paidCount, 0);
  const allCovered = rows.every((r) => r.status === "covered" || r.status === "none");
  return { rows, floors, totalPaid, allCovered };
}

function nonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** The signed question. Signed by the wallet's TXC identity key, like the link itself. */
export async function buildSalesRequest(args: {
  mnemonic: string;
  passphrase?: string;
  now?: Date;
}): Promise<{ payload: { v: 1; type: "hm-link-sales"; nonce: string; issued_at: string }; signature: string; address: string }> {
  const payload = {
    v: 1 as const,
    type: "hm-link-sales" as const,
    nonce: nonce(),
    issued_at: (args.now ?? new Date()).toISOString(),
  };
  const signed = await signMessageWithSeed({
    mnemonic: args.mnemonic,
    passphrase: args.passphrase ?? "",
    kind: "bip44",
    change: 0,
    index: 0,
    message: canonicalJson(payload),
  });
  return { payload, signature: signed.signature, address: signed.address };
}

/** Ask NectarPay. Throws SalesNotOfferedError while NectarPay hasn't shipped the answer. */
export async function fetchNectarSales(args: { mnemonic: string; passphrase?: string }): Promise<SalesReply> {
  const body = await buildSalesRequest(args);
  const res = await fetch(`${PROXY}?url=${encodeURIComponent(NECTAR_SALES_URL)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as unknown;
  // Until NectarPay ships the answer, the path doesn't exist there: its server
  // answers 406 ("only HTML here") to a JSON request, or a "not found" web
  // page that our relay refuses to pass on (JSON only).
  const relayError = json && typeof json === "object" ? (json as Record<string, unknown>)["error"] : null;
  if (
    res.status === 404 ||
    res.status === 405 ||
    res.status === 406 ||
    (res.status === 502 && relayError === "upstream_not_json")
  ) {
    throw new SalesNotOfferedError();
  }
  if (!res.ok) throw new Error(`NectarPay couldn't answer right now (${res.status}).`);
  return parseSalesReply(json);
}
