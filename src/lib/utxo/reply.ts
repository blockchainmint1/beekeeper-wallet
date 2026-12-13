/** Runtime checks for explorer JSON: HTTP 200 alone is not a successful scan. */
export function replyObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label}: unexpected response body`);
  }
  return value as Record<string, unknown>;
}

export function replyArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label}: expected an array`);
  return value;
}

/** Blockbook omits transactions for unused addresses; only an explicit zero proves emptiness. */
export function replyBlockbookTransactions(body: Record<string, unknown>, label: string): unknown[] {
  if (body.transactions === undefined && body.txs === 0) return [];
  return replyArray(body.transactions, `${label}.transactions`);
}

export function replyNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label}: expected a finite number`);
  }
  return value;
}

export function replyAmount(value: unknown, label: string): number {
  if ((typeof value !== "string" && typeof value !== "number") || value === "") {
    throw new Error(`${label}: expected an amount`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label}: invalid amount`);
  return parsed;
}

export function assertEsploraStats(value: unknown, label: string): void {
  const body = replyObject(value, label);
  for (const section of ["chain_stats", "mempool_stats"] as const) {
    const stats = replyObject(body[section], `${label}.${section}`);
    for (const field of ["funded_txo_sum", "spent_txo_sum", "tx_count"] as const) {
      replyNumber(stats[field], `${label}.${section}.${field}`);
    }
  }
}
