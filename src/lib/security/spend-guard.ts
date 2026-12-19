/**
 * Password before money moves, after the wallet sat off screen unattended.
 *
 * While the bank form is open the wallet may stay off screen for longer than
 * the ordinary 15 seconds, or sit idle on screen past the ordinary 5 minutes
 * (src/lib/security/lock-hold.ts). Someone else could pick the device up in
 * that time, so after such an absence or idle stretch the wallet asks
 * for the password once before it sends anything. The bank form itself keeps
 * working. Locking the wallet ends the requirement (unlocking is the password).
 *
 * The state lives in memory only, like the unlocked wallet: a reload locks.
 */
import { NORMAL_AWAY_MS } from "./lock-hold";

export class SpendLockedError extends Error {
  constructor() {
    super("Enter your password to send. Nothing was sent.");
    this.name = "SpendLockedError";
  }
}

/** Asks the person for the password; resolves true only when it was correct. */
export type SpendPrompter = () => Promise<boolean>;

let needed = false;
let prompter: SpendPrompter | null = null;
let asking: Promise<boolean> | null = null;

/** The wallet came back unlocked after `awayMs` off screen. */
export function noteAbsence(awayMs: number): void {
  if (awayMs >= NORMAL_AWAY_MS) needed = true;
}

/**
 * The wallet sat idle on screen past the ordinary auto-lock time and stayed
 * open only because the bank form holds the lock: the next send owes the password.
 */
export function requireSpendPassword(): void {
  needed = true;
}

export function spendNeedsPassword(): boolean {
  return needed;
}

/** The wallet locked: the next unlock is the password check. */
export function clearSpendGuard(): void {
  needed = false;
}

/** The on-screen password box registers itself here. Returns the function that removes it. */
export function setSpendPrompter(fn: SpendPrompter): () => void {
  prompter = fn;
  return () => {
    if (prompter === fn) prompter = null;
  };
}

/**
 * May money move now? Asks for the password when one is owed. With nothing on
 * screen to ask, the answer is no. Several sends asking at once share one box.
 */
export async function spendAllowed(): Promise<boolean> {
  if (!needed) return true;
  if (!prompter) return false;
  asking ??= prompter()
    .catch(() => false)
    .finally(() => {
      asking = null;
    });
  const ok = await asking;
  if (ok) needed = false;
  return ok;
}

/** For the code that puts a transaction on a network: throws unless money may move. */
export async function confirmSpend(): Promise<void> {
  if (!(await spendAllowed())) throw new SpendLockedError();
}
