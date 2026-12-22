/**
 * Server-side check of a wallet's receiving-only approval before TSD Bridge is
 * asked: the message must be the canonical text for this wallet, dated within
 * the last five minutes (TSD's own window), and signed by the destination
 * wallet's holder key.
 */
import { verifyMessage } from "@/lib/txc/message-sign";
import { COMPACT_SIGNATURE, RECEIVING_NONCE, receivingMessage } from "./receiving";

export interface Approval {
  destination: string;
  nonce: string;
  issuedAt: string;
  signature: string;
}
export type CheckedApproval = Approval & { message: string };

const TXC_LEGACY = /^T[1-9A-HJ-NP-Za-km-z]{25,34}$/;
const INCOMPLETE = "That approval wasn't complete. Try again.";

export function checkApproval(
  a: Partial<Approval> | null | undefined,
  now = Date.now(),
): CheckedApproval | { reason: string } {
  if (
    !a ||
    typeof a.destination !== "string" ||
    typeof a.nonce !== "string" ||
    typeof a.issuedAt !== "string" ||
    typeof a.signature !== "string"
  )
    return { reason: INCOMPLETE };
  if (
    !TXC_LEGACY.test(a.destination) ||
    !RECEIVING_NONCE.test(a.nonce) ||
    !COMPACT_SIGNATURE.test(a.signature)
  )
    return { reason: INCOMPLETE };
  const issued = Date.parse(a.issuedAt);
  if (!Number.isFinite(issued) || new Date(issued).toISOString() !== a.issuedAt)
    return { reason: INCOMPLETE };
  const age = now - issued;
  if (age < -60_000 || age > 5 * 60_000) return { reason: "That approval expired. Try again." };
  const message = receivingMessage(a.destination, a.nonce, a.issuedAt);
  let good = false;
  try {
    good = verifyMessage(a.destination, message, a.signature);
  } catch {
    good = false;
  }
  if (!good) return { reason: "Your wallet's approval didn't check out. Try again." };
  return {
    destination: a.destination,
    nonce: a.nonce,
    issuedAt: a.issuedAt,
    signature: a.signature,
    message,
  };
}
