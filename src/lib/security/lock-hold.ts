/**
 * Keeping the wallet open while a merchant connects their bank.
 *
 * The wallet normally locks 15 seconds after it leaves the screen and after
 * 5 idle minutes. Connecting a bank often means leaving for a text message or
 * a banking app, and typing inside VectorPay's form doesn't count as activity
 * here — so the lock used to close the form and the merchant started over.
 *
 * While the bank form is open the lock waits, within fixed limits:
 * a hold lasts at most HOLD_MAX_MS from the moment the form opened, and one
 * trip away from the screen may last at most HOLD_AWAY_MS. Past either limit
 * the wallet locks exactly as before. Only the bank form takes a hold.
 */

/** Longest a hold can last (the bank form closes itself at the same age). */
export const HOLD_MAX_MS = 30 * 60_000;
/** Longest the wallet may stay off screen during a hold. */
export const HOLD_AWAY_MS = 10 * 60_000;
/** Off-screen time allowed when nothing holds the lock. */
export const NORMAL_AWAY_MS = 15_000;

let holdId = 0;
let heldUntil = 0;

/** Start a hold. Returns the function that ends it; an older hold's release never ends a newer one. */
export function holdLock(now: number = Date.now()): () => void {
  const id = ++holdId;
  heldUntil = now + HOLD_MAX_MS;
  return () => {
    if (holdId === id) heldUntil = 0;
  };
}

export function lockHeld(now: number = Date.now()): boolean {
  return now < heldUntil;
}

/** How long the wallet may be off screen right now. */
export function awayLimitMs(now: number = Date.now()): number {
  return lockHeld(now) ? HOLD_AWAY_MS : NORMAL_AWAY_MS;
}

/** Should a wallet that left the screen at `hiddenAt` be locked now? */
export function awayLockDue(hiddenAt: number, now: number = Date.now()): boolean {
  return now - hiddenAt >= awayLimitMs(now);
}
