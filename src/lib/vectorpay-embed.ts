/**
 * VectorPay's bank setup, shown inside BeeKeeper's Cash out window.
 *
 * VectorPay hosts the form (details, email code, bank connection) on its own
 * site and BeeKeeper shows it in a frame. The frame is a different origin, so
 * nothing in it — including the bank-connection script VectorPay loads — can
 * reach this wallet's keys or storage, and BeeKeeper never sees a name, an
 * email or a bank login. Messages from the frame are only ever a nudge to
 * re-check with VectorPay's server; they never carry facts BeeKeeper acts on.
 */

/** The only origin BeeKeeper will ever put in a frame (also listed in the CSP `frame-src`). */
export const VECTORPAY_FRAME_ORIGIN = "https://vector-pay.com";
/** The only page shape accepted for the frame. */
export const VECTORPAY_SETUP_PATH = "/embed/setup";
/** Where a merchant signs in by hand when the in-wallet form isn't offered. */
export const VECTORPAY_ACCOUNT_URL = "https://vector-pay.com/account";

const MAX_URL = 600;
export const FRAME_MIN_HEIGHT = 420;
export const FRAME_MAX_HEIGHT = 900;

/**
 * Accept a setup address only when it is exactly VectorPay's setup page over
 * https — no other host, port, login or path, and no fragment tricks.
 * Returns the normalized address, or null.
 */
export function checkSetupUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.origin !== VECTORPAY_FRAME_ORIGIN) return null;
  if (url.username || url.password) return null;
  if (url.pathname !== VECTORPAY_SETUP_PATH) return null;
  if (url.hash) return null;
  return url.toString();
}

export type SetupNudge = { kind: "done" } | { kind: "height"; height: number } | null;

/**
 * Read a message from the frame. Anything not from VectorPay's origin, or not
 * in the documented shape, is ignored. "done" only means "ask VectorPay's
 * server now" — the bank shown to the merchant always comes from that answer.
 */
export function readSetupMessage(origin: string, data: unknown): SetupNudge {
  if (origin !== VECTORPAY_FRAME_ORIGIN) return null;
  if (!data || typeof data !== "object") return null;
  const msg = data as { type?: unknown; status?: unknown; height?: unknown };
  if (msg.type !== "vectorpay-setup") return null;
  if (msg.status === "done") return { kind: "done" };
  if (msg.status === "height" && typeof msg.height === "number" && Number.isFinite(msg.height)) {
    return { kind: "height", height: Math.min(FRAME_MAX_HEIGHT, Math.max(FRAME_MIN_HEIGHT, Math.round(msg.height))) };
  }
  return null;
}
