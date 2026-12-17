/**
 * "Look at least this far" markers from NectarPay's sale records.
 *
 * NectarPay picks the receive address for every sale, so it knows the highest
 * address number that was ever paid. The wallet stores that number per chain
 * so its balance scans never stop short of a paid sale (a store that uses a
 * fresh address per sale, or a run of abandoned checkouts, can otherwise push
 * a paid address past the 20-address look-ahead).
 *
 * A marker is only a map of WHERE to look. Balances always come from the
 * chains, and a marker is stored only after the wallet re-derived the
 * reported address itself (src/lib/nectar/sales.ts), so a wrong or hostile
 * answer can't invent funds or point the wallet at someone else's address.
 *
 * Kept free of heavy imports so every chain scan can read it.
 */
import { scopedKey } from "@/lib/profiles";

export type SaleChain = "EVM" | "BTC" | "LTC" | "DOGE" | "TXC" | "ISK";
export const SALE_CHAINS: readonly SaleChain[] = ["EVM", "BTC", "LTC", "DOGE", "TXC", "ISK"];

/** Hard cap on how many addresses a marker can make a scan check. */
export const MAX_SALE_ADDRESSES = 200;

export const SALE_FLOORS_BASE = "beekeeper.nectar.sale-floors.v1";
export const SALE_FLOORS_EVENT = "beekeeper:sale-floors-changed";

export interface SaleFloor {
  /** This wallet's address #0 for the chain — ties the marker to one wallet. */
  anchor: string;
  /** Highest paid address number NectarPay reported (and the wallet verified). */
  through: number;
  /** Paid sales NectarPay has on record for the chain. */
  paid: number;
}

export interface SaleFloorStore {
  v: 1;
  checkedAt: string;
  chains: Partial<Record<SaleChain, SaleFloor>>;
}

function sameAddress(a: string, b: string): boolean {
  return a === b || (a.startsWith("0x") && a.toLowerCase() === b.toLowerCase());
}

function validFloor(x: unknown): x is SaleFloor {
  if (!x || typeof x !== "object") return false;
  const f = x as Record<string, unknown>;
  return (
    typeof f["anchor"] === "string" &&
    Number.isInteger(f["through"]) &&
    (f["through"] as number) >= 0 &&
    Number.isInteger(f["paid"]) &&
    (f["paid"] as number) >= 0
  );
}

export function readSaleFloors(): SaleFloorStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(scopedKey(SALE_FLOORS_BASE));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed?.["v"] !== 1 || typeof parsed["checkedAt"] !== "string") return null;
    const chains: Partial<Record<SaleChain, SaleFloor>> = {};
    const src = (parsed["chains"] ?? {}) as Record<string, unknown>;
    for (const c of SALE_CHAINS) if (validFloor(src[c])) chains[c] = src[c];
    return { v: 1, checkedAt: parsed["checkedAt"], chains };
  } catch {
    return null;
  }
}

/**
 * Merge freshly verified markers in. A marker for the same wallet never moves
 * backwards: money that was once past the look-ahead doesn't un-hide.
 */
export function saveSaleFloors(next: Partial<Record<SaleChain, SaleFloor>>, now = new Date()): void {
  try {
    if (typeof localStorage === "undefined") return;
    const prev = readSaleFloors()?.chains ?? {};
    const chains: Partial<Record<SaleChain, SaleFloor>> = { ...prev };
    for (const c of SALE_CHAINS) {
      const n = next[c];
      if (!n || !validFloor(n)) continue;
      const p = prev[c];
      const keep = p && sameAddress(p.anchor, n.anchor) ? Math.max(p.through, n.through) : n.through;
      chains[c] = { anchor: n.anchor, through: keep, paid: n.paid };
    }
    const store: SaleFloorStore = { v: 1, checkedAt: now.toISOString(), chains };
    localStorage.setItem(scopedKey(SALE_FLOORS_BASE), JSON.stringify(store));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SALE_FLOORS_EVENT));
  } catch {
    /* storage full / disabled — the marker is optional */
  }
}

/**
 * Forget every marker for the current wallet. Scans go back to the usual
 * look-ahead; nothing on any network changes, and running the sale check
 * again brings verified markers back.
 */
export function clearSaleFloors(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(scopedKey(SALE_FLOORS_BASE));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SALE_FLOORS_EVENT));
  } catch {
    /* storage disabled — nothing to forget */
  }
}

/**
 * How many addresses (from #0) a scan of `chain` must check at minimum, or 0
 * when there is no marker for this wallet. `anchor` is only evaluated when a
 * marker exists, so wallets that never linked NectarPay pay nothing.
 */
export function saleFloor(chain: SaleChain, anchor: () => string): number {
  const entry = readSaleFloors()?.chains[chain];
  if (!entry) return 0;
  try {
    if (!sameAddress(entry.anchor, anchor())) return 0;
  } catch {
    return 0;
  }
  return Math.min(entry.through + 1, MAX_SALE_ADDRESSES);
}
