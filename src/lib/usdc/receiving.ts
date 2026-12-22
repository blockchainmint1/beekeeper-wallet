/**
 * Receiving-only registration with TSD Bridge (protocol tsd-partner-deposit-v1).
 * Client-safe: the wallet signs this exact text on-device with its TEXITcoin
 * holder key (the T… address that receives TSD); the server rebuilds it.
 *
 * What it buys: one permanent USDC landing address (Base and/or Ethereum) that
 * TSD Bridge watches. USDC sent there is delivered to the wallet's own T… address
 * as TSD. Nothing can be spent, cashed out or authorised with this approval.
 */
export const TSD_ORIGIN = "https://tsd.honest.money";
/**
 * BeeKeeper's own receiving-partner name at TSD Bridge. It must match the
 * bridge's partner list character for character (X-Partner header and the
 * "Partner:" line below); docs/tsd-receiving-partner-request-2026-12-17.md.
 */
export const TSD_PARTNER = "beekeeper";
export const TSD_PROTOCOL = "tsd-partner-deposit-v1";

/** Canonical message, UTF-8, no trailing newline. */
export function receivingMessage(destination: string, nonce: string, issuedAt: string): string {
  return [
    "Texas Stable Dollar — permanent receiving-only registration",
    `Protocol: ${TSD_PROTOCOL}`,
    `Bridge: ${TSD_ORIGIN}`,
    `Partner: ${TSD_PARTNER}`,
    `Destination: ${destination}`,
    `Nonce: ${nonce}`,
    `Issued: ${issuedAt}`,
  ].join("\n");
}

/**
 * TSD Bridge refuses an approval dated even a moment ahead of its own clock, so
 * the approval is dated from our server's clock, a few seconds back, never the phone's.
 */
export function receivingIssuedAt(serverNowMs: number): string {
  return new Date(serverNowMs - 5_000).toISOString();
}

/** Nonces the bridge issues (UUIDs today; shape kept loose on purpose, length-bounded). */
export const RECEIVING_NONCE = /^[A-Za-z0-9_-]{8,128}$/;
/** A 65-byte compact TXC signed-message signature in base64. */
export const COMPACT_SIGNATURE = /^[A-Za-z0-9+/]{87}=$/;
