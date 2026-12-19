import { afterEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NORMAL_AWAY_MS } from "./lock-hold";
import {
  SpendLockedError,
  clearSpendGuard,
  confirmSpend,
  noteAbsence,
  setSpendPrompter,
  spendAllowed,
  spendNeedsPassword,
} from "./spend-guard";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

let remove: (() => void) | null = null;
afterEach(() => {
  remove?.();
  remove = null;
  clearSpendGuard();
});

describe("password before money moves after time away (review 2026-12-19 R2a)", () => {
  it("asks nothing when the wallet was not away", async () => {
    expect(await spendAllowed()).toBe(true);
    noteAbsence(NORMAL_AWAY_MS - 1);
    expect(spendNeedsPassword()).toBe(false);
    await expect(confirmSpend()).resolves.toBeUndefined();
  });

  it("owes a password after more than 15 seconds away", () => {
    noteAbsence(NORMAL_AWAY_MS);
    expect(spendNeedsPassword()).toBe(true);
  });

  it("refuses to send when there is nothing on screen to ask", async () => {
    noteAbsence(60_000);
    expect(await spendAllowed()).toBe(false);
    await expect(confirmSpend()).rejects.toBeInstanceOf(SpendLockedError);
    expect(spendNeedsPassword()).toBe(true);
  });

  it("a wrong or cancelled password sends nothing and stays owed", async () => {
    noteAbsence(60_000);
    remove = setSpendPrompter(async () => false);
    await expect(confirmSpend()).rejects.toBeInstanceOf(SpendLockedError);
    expect(spendNeedsPassword()).toBe(true);
  });

  it("a password box that breaks counts as no", async () => {
    noteAbsence(60_000);
    remove = setSpendPrompter(async () => {
      throw new Error("boom");
    });
    expect(await spendAllowed()).toBe(false);
  });

  it("the right password is asked once, then sends go through", async () => {
    noteAbsence(60_000);
    let asked = 0;
    remove = setSpendPrompter(async () => {
      asked += 1;
      return true;
    });
    const all = await Promise.all([spendAllowed(), spendAllowed(), spendAllowed()]);
    expect(all).toEqual([true, true, true]);
    expect(await spendAllowed()).toBe(true);
    expect(asked).toBe(1);
  });

  it("locking the wallet ends the requirement", () => {
    noteAbsence(60_000);
    clearSpendGuard();
    expect(spendNeedsPassword()).toBe(false);
  });

  it("every place that puts a transaction on a network checks first", () => {
    const guarded: Record<string, RegExp> = {
      "src/lib/txc/mempool.ts": /export async function broadcastTx\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/btc/mempool.ts": /export async function broadcastTx\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/ltc/mempool.ts": /export async function broadcastTx\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/doge/mempool.ts": /export async function broadcastTx\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/isk/mempool.ts": /export async function broadcastTx\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/tron/api.ts": /async function broadcast\([^)]*\): Promise<string> \{\s*await confirmSpend\(\);/,
      "src/lib/chains/evm-send.ts": /\): Promise<`0x\$\{string\}`> \{\s*await confirmSpend\(\);/,
      "src/lib/solana/api.ts": /await confirmSpend\(\);\s*const \{ Keypair/,
    };
    for (const [path, shape] of Object.entries(guarded)) {
      expect(readFileSync(path, "utf8"), path).toMatch(shape);
    }
    expect(readFileSync("src/routes/pay.$invoiceId.tsx", "utf8")).toMatch(/await confirmSpend\(\);\s*let hash/);
    expect(readFileSync("src/lib/chains/evm-send.ts", "utf8")).toMatch(/await confirmSpend\(\);[^\n]*\n\s*try \{\s*await pub\.sendRawTransaction/);
    // nothing else in the app sends through a wallet client directly
    const direct = sources("src").filter((path) => /\.sendTransaction\(|writeContract\(/.test(readFileSync(path, "utf8")));
    expect(direct).toEqual(["src/routes/pay.$invoiceId.tsx"]);
    const cashout = readFileSync("src/components/wallet/CashoutActions.tsx", "utf8");
    expect(cashout.match(/await spendAllowed\(\)/g)?.length).toBe(3);
  });

  it("the wallet notes the time away on return and forgets it on lock", () => {
    const code = readFileSync("src/lib/txc/wallet-context.tsx", "utf8");
    expect(code).toContain("else if (awayMs !== null) noteAbsence(awayMs);");
    expect(code.match(/clearSpendGuard\(\)/g)?.length).toBe(2);
  });
});
