import { describe, expect, it } from "vitest";
import { HOLD_AWAY_MS, HOLD_MAX_MS, NORMAL_AWAY_MS, awayLockDue, holdLock, lockHeld } from "./lock-hold";

describe("lock hold while the bank form is open", () => {
  it("locks after 15 seconds away when nothing holds it", () => {
    const t = 1_000_000;
    expect(lockHeld(t)).toBe(false);
    expect(awayLockDue(t, t + NORMAL_AWAY_MS - 1)).toBe(false);
    expect(awayLockDue(t, t + NORMAL_AWAY_MS)).toBe(true);
  });

  it("lets the merchant fetch a bank code: up to 10 minutes away, no longer", () => {
    const t = 2_000_000;
    const release = holdLock(t);
    expect(awayLockDue(t + 1_000, t + 1_000 + 5 * 60_000)).toBe(false);
    expect(awayLockDue(t + 1_000, t + 1_000 + HOLD_AWAY_MS)).toBe(true);
    release();
  });

  it("ends by itself 30 minutes after the form opened", () => {
    const t = 3_000_000;
    const release = holdLock(t);
    expect(lockHeld(t + HOLD_MAX_MS - 1)).toBe(true);
    expect(lockHeld(t + HOLD_MAX_MS)).toBe(false);
    // away since minute 29: the hold runs out, so the ordinary 15 seconds apply
    expect(awayLockDue(t + 29 * 60_000, t + HOLD_MAX_MS + 1)).toBe(true);
    release();
  });

  it("goes back to the ordinary lock the moment the form closes", () => {
    const t = 4_000_000;
    const release = holdLock(t);
    release();
    expect(lockHeld(t + 1)).toBe(false);
    expect(awayLockDue(t, t + NORMAL_AWAY_MS)).toBe(true);
  });

  it("an old form's release does not end a newer form's hold", () => {
    const t = 5_000_000;
    const first = holdLock(t);
    const second = holdLock(t + 10);
    first();
    expect(lockHeld(t + 20)).toBe(true);
    second();
    expect(lockHeld(t + 20)).toBe(false);
  });
});
