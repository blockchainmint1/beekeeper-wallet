/**
 * Minimal client for mempool.iskandercoin.com — Esplora / mempool.space shape.
 * Kept API-compatible with src/lib/txc/mempool.ts so the ISK routes can reuse
 * the same query patterns.
 */
import { confirmSpend } from "@/lib/security/spend-guard";
import { cleanUpstreamBody } from "@/lib/broadcast-error";
import { assertEsploraStats, replyArray, replyNumber, replyObject } from "@/lib/utxo/reply";
import { ISK_MEMPOOL_API, ISK_MEMPOOL_BASE } from "./network";

export interface MempoolAddressStats {
  address: string;
  chain_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
}

export interface MempoolTx {
  txid: string;
  version: number;
  size: number;
  weight: number;
  fee: number;
  vin: {
    txid: string;
    vout: number;
    prevout: { scriptpubkey: string; scriptpubkey_address?: string; value: number } | null;
  }[];
  vout: { scriptpubkey: string; scriptpubkey_address?: string; value: number }[];
  status: { confirmed: boolean; block_height?: number; block_time?: number };
}

export interface MempoolUtxo {
  txid: string;
  vout: number;
  value: number;
  status: { confirmed: boolean; block_height?: number };
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${ISK_MEMPOOL_API}${path}`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`isk-mempool ${path}: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

async function getText(path: string): Promise<string> {
  const res = await fetch(`${ISK_MEMPOOL_API}${path}`);
  if (!res.ok) throw new Error(`isk-mempool ${path}: ${res.status} ${res.statusText}`);
  return res.text();
}

export async function getAddressStats(address: string): Promise<MempoolAddressStats> {
  const raw = await getJson<unknown>(`/address/${address}`);
  assertEsploraStats(raw, `isk /address/${address}`);
  return raw as MempoolAddressStats;
}

export async function getAddressTxs(address: string): Promise<MempoolTx[]> {
  const raw = await getJson<unknown>(`/address/${address}/txs`);
  return replyArray(raw, `isk /address/${address}/txs`) as MempoolTx[];
}

export async function getAddressUtxos(address: string): Promise<MempoolUtxo[]> {
  const raw = await getJson<unknown>(`/address/${address}/utxo`);
  return replyArray(raw, `isk /address/${address}/utxo`).map((entry) => {
    const label = `isk /address/${address}/utxo`;
    const row = replyObject(entry, label);
    if (typeof row.txid !== "string") throw new Error(`${label}: missing txid`);
    replyNumber(row.vout, `${label}.vout`);
    replyNumber(row.value, `${label}.value`);
    replyObject(row.status, `${label}.status`);
    return row as unknown as MempoolUtxo;
  });
}

export function getTxHex(txid: string): Promise<string> {
  return getText(`/tx/${txid}/hex`);
}

export interface FeeEstimates {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  minimumFee: number;
}

export async function getFeeEstimates(): Promise<FeeEstimates> {
  try {
    return await getJson<FeeEstimates>("/v1/fees/recommended");
  } catch {
    // Some Esplora instances don't expose v1/fees/recommended — use a
    // conservative default so the send flow still works.
    return { fastestFee: 5, halfHourFee: 3, hourFee: 2, minimumFee: 1 };
  }
}

export async function broadcastTx(hex: string): Promise<string> {
  await confirmSpend();
  let explorerErr: string | null = null;
  try {
    const res = await fetch(`${ISK_MEMPOOL_API}/tx`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: hex,
    });
    const body = await res.text();
    if (res.ok) return body.trim();
    explorerErr = `${res.status} ${cleanUpstreamBody(body)}`;
  } catch (e) {
    explorerErr = e instanceof Error ? e.message : String(e);
  }

  // Explorer unavailable / rejected — fall back to our own ISK node.
  try {
    const { iskNodeBroadcast } = await import("./node.functions");
    const { txid } = await iskNodeBroadcast({ data: { hex } });
    if (txid) return txid.trim();
  } catch (e) {
    const nodeErr = e instanceof Error ? e.message : String(e);
    throw new Error(`isk broadcast failed: ${explorerErr} (node: ${cleanUpstreamBody(nodeErr)})`);
  }
  throw new Error(`isk broadcast failed: ${explorerErr}`);
}


export function explorerTxUrl(txid: string): string {
  return `${ISK_MEMPOOL_BASE}/tx/${txid}`;
}

export function explorerAddressUrl(address: string): string {
  return `${ISK_MEMPOOL_BASE}/address/${address}`;
}
