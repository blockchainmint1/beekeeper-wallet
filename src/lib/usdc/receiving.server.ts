/**
 * Server-only client for TSD Bridge's receiving-only registration. Inert until
 * TSD_PARTNER_SECRET (BeeKeeper's own partner credential, handed to Bobby by
 * the bridge team and saved as a server secret) is set and the bridge answers
 * "ready" for the exact wallet we asked about. Every other reply fails closed:
 * nothing is saved and no address is shown.
 */
import { COMPACT_SIGNATURE, RECEIVING_NONCE, TSD_ORIGIN, TSD_PARTNER } from "./receiving";

const BASE = `${TSD_ORIGIN}/api/public/partner/v1`;
const EVM = /^0x[a-fA-F0-9]{40}$/;
/** Native USDC (Circle's published contract addresses), lower-case. */
const NATIVE_USDC: Record<Rail, string> = {
  base: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  ethereum: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
};

export type Rail = "base" | "ethereum";
export interface ReceivingReady {
  depositAddress: string;
  rail: Rail;
  rails: Rail[];
  minUsd: number;
  maxUsd: number;
  feeBps: number;
}
export type ReceivingResult =
  | ({ ok: true } & ReceivingReady)
  | { ok: false; reason: string; code?: string };

function secret(): string | null {
  const s = (process.env["TSD_PARTNER_SECRET"] ?? "").trim();
  return s.length > 0 ? s : null;
}
/** True once BeeKeeper's partner credential is saved on the server. */
export const receivingConfigured = (): boolean => secret() !== null;

async function hmacHex(key: string, body: string): Promise<string> {
  const e = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    e.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, e.encode(body))), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** X-Signature covers `${timestamp}.${rawBody}`; a GET signs an empty body. */
export async function receivingHeaders(
  key: string,
  rawBody: string,
  now = Date.now(),
): Promise<Record<string, string>> {
  const ts = String(Math.floor(now / 1000));
  return {
    Accept: "application/json",
    "X-Partner": TSD_PARTNER,
    "X-Timestamp": ts,
    "X-Signature": await hmacHex(key, `${ts}.${rawBody}`),
  };
}

/** Accept only a complete "ready" reply bound to the destination we asked for. */
export function parseReceivingReady(
  status: number,
  raw: unknown,
  destination: string,
): ReceivingReady {
  const r = raw as Record<string, unknown> | null;
  if (status !== 200 || !r || typeof r !== "object" || r["status"] !== "ready")
    throw new Error("not_ready");
  if (r["destination"] !== destination) throw new Error("destination_mismatch");
  const depositAddress = r["depositAddress"];
  if (typeof depositAddress !== "string" || !EVM.test(depositAddress))
    throw new Error("bad_deposit_address");
  if (!Array.isArray(r["networks"])) throw new Error("no_networks");
  const rails = new Set<Rail>();
  for (const n of r["networks"]) {
    const x = n as Record<string, unknown> | null;
    const chain = x?.["chain"];
    if (chain !== "base" && chain !== "ethereum") continue;
    if (!Array.isArray(x?.["tokens"])) throw new Error("bad_network");
    for (const t of x["tokens"] as unknown[]) {
      const y = t as Record<string, unknown> | null;
      if (typeof y?.["symbol"] !== "string" || y["symbol"].toUpperCase() !== "USDC") continue;
      if (typeof y["contract"] !== "string" || y["contract"].toLowerCase() !== NATIVE_USDC[chain])
        throw new Error("wrong_token");
      rails.add(chain);
    }
  }
  const rail: Rail | null = rails.has("base") ? "base" : rails.has("ethereum") ? "ethereum" : null;
  if (!rail) throw new Error("no_networks");
  const minUsd = r["minUsd"],
    maxUsd = r["maxUsd"],
    feeBps = r["feeBps"];
  if (typeof minUsd !== "number" || typeof maxUsd !== "number" || typeof feeBps !== "number")
    throw new Error("bad_limits");
  if (!Number.isFinite(minUsd) || !Number.isFinite(maxUsd) || minUsd <= 0 || maxUsd < minUsd)
    throw new Error("bad_limits");
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new Error("bad_limits");
  return { depositAddress, rail, rails: [...rails], minUsd, maxUsd, feeBps };
}

export const OFF = "USDC address top-ups are being switched on. Nothing to send yet.";
const TOO_MANY = "Too many tries. Wait a minute and try again.";
const REASONS: Record<string, string> = {
  partner_auth: "TSD Bridge didn't recognise BeeKeeper. Don't send funds yet.",
  partner_disabled: OFF,
  bad_signature: "Your wallet's approval didn't check out. Try again.",
  replay: "That approval was already used. Try again.",
  binding_conflict:
    "This wallet is already set up with TSD another way, so a USDC address can't be added to it. Nothing was changed.",
  unavailable: "TSD Bridge isn't ready to receive right now. Don't send funds yet.",
  rate_limited: TOO_MANY,
};
/** Our own fixed wording for a bridge error; never the bridge's text. */
export function reasonFor(status: number, raw: unknown): string {
  const code = (raw as { error?: unknown } | null)?.error;
  if (typeof code === "string" && REASONS[code]) return REASONS[code];
  if (status === 404) return OFF;
  if (status === 429) return TOO_MANY;
  return "TSD Bridge couldn't set up your address right now. Try again in a minute.";
}

async function call(
  path: string,
  init: { method: "GET" | "POST"; body?: string },
  key: string,
): Promise<{ status: number; raw: unknown } | null> {
  const headers = {
    ...(await receivingHeaders(key, init.body ?? "")),
    ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
  };
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: init.method,
      headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
      // "manual", not "error": the published runtime refuses "error" before sending. A redirect is then a non-OK reply.
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let raw: unknown = null;
    if (text.length < 64_000) {
      try {
        raw = JSON.parse(text);
      } catch {
        raw = null;
      }
    }
    return { status: res.status, raw };
  } catch {
    return null;
  }
}

/** One-time nonce for the wallet's receiving-only approval. */
export async function getReceivingNonce(): Promise<{ nonce: string } | { reason: string }> {
  const key = secret();
  if (!key) return { reason: OFF };
  const res = await call("/nonce", { method: "GET" }, key);
  if (!res) return { reason: "TSD Bridge didn't answer. Try again in a minute." };
  if (res.status !== 200) return { reason: reasonFor(res.status, res.raw) };
  const nonce = (res.raw as { nonce?: unknown } | null)?.nonce;
  if (typeof nonce !== "string" || !RECEIVING_NONCE.test(nonce))
    return { reason: "TSD Bridge sent something unexpected. Try again." };
  return { nonce };
}

/** Register the wallet's own address. Exactly these five fields, and the exact string that was signed is the one sent. */
export async function registerReceiving(input: {
  destination: string;
  nonce: string;
  issuedAt: string;
  message: string;
  signature: string;
}): Promise<ReceivingResult> {
  const key = secret();
  if (!key) return { ok: false, reason: OFF, code: "partner_disabled" };
  if (!COMPACT_SIGNATURE.test(input.signature) || !RECEIVING_NONCE.test(input.nonce))
    return { ok: false, reason: REASONS["bad_signature"]! };
  const body = JSON.stringify({
    destination: input.destination,
    nonce: input.nonce,
    issuedAt: input.issuedAt,
    message: input.message,
    signature: input.signature,
  });
  const res = await call("/deposit-address", { method: "POST", body }, key);
  if (!res) return { ok: false, reason: "TSD Bridge didn't answer. Try again in a minute." };
  if (res.status !== 200) {
    console.warn("[usdc receiving] not ready", res.status);
    const code = (res.raw as { error?: unknown } | null)?.error;
    return {
      ok: false,
      reason: reasonFor(res.status, res.raw),
      code: typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? code : `http_${res.status}`,
    };
  }
  try {
    return { ok: true, ...parseReceivingReady(res.status, res.raw, input.destination) };
  } catch (e) {
    console.warn("[usdc receiving] rejected reply", e instanceof Error ? e.message : "");
    return {
      ok: false,
      reason: "TSD Bridge sent details we couldn't verify. Don't send funds until it's confirmed.",
      code: "unverified",
    };
  }
}
