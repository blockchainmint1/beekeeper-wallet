/**
 * TSD cash-out lines: one line per wallet address that holds TSD.
 *
 * The amount on screen, the address that signs the proof and the address the
 * send leaves from must be the same address — the server caps every line at
 * that address's own balance and VectorPay credits a deposit only when its
 * sender signed for it. Adding several addresses into one line breaks both.
 */
export interface TsdSource {
  address: string;
  /** Full derivation path of the address's key, e.g. m/44'/696969'/0'/0/3. */
  path: string;
}

export interface TsdLine extends TsdSource {
  key: string;
  units: bigint;
  /** TSD, 8 decimals. */
  coinAmount: number;
}

/** Below one cent a line settles to $0.00 on the server, so it isn't offered. */
export const MIN_TSD_LINE_UNITS = 1_000_000n;

export function tsdLineKey(address: string): string {
  return `t:tsd:${address}`;
}

/** Per-address TSD balances (1e8 units, as strings) → sendable lines, biggest first. */
export function tsdLines(
  sources: readonly TsdSource[],
  perAddress: Record<string, string | undefined>,
): TsdLine[] {
  const seen = new Set<string>();
  const out: TsdLine[] = [];
  for (const source of sources) {
    if (seen.has(source.address) || !source.path) continue;
    seen.add(source.address);
    let units: bigint;
    try {
      units = BigInt(perAddress[source.address] ?? "0");
    } catch {
      continue;
    }
    if (units < MIN_TSD_LINE_UNITS) continue;
    out.push({ ...source, key: tsdLineKey(source.address), units, coinAmount: Number(units) / 1e8 });
  }
  return out.sort((a, b) => (b.units > a.units ? 1 : b.units < a.units ? -1 : 0));
}
