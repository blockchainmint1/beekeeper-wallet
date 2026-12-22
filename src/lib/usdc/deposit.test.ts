import { describe, expect, it } from "vitest";
import { BIP32Factory } from "bip32";
import * as ecc from "@bitcoinerlab/secp256k1";
import { deriveAddress } from "@/lib/txc/wallet";
import { signWithHolderKey, topupWalletAddresses } from "@/lib/bridge/sign";
import { receivingMessage } from "./receiving";
import { checkApproval } from "./approval.server";
import {
  DEPOSIT_KEEP_MS,
  acceptDeposit,
  feeLabel,
  forgetDeposit,
  keepDeposit,
  keptDeposit,
  networksLabel,
} from "./deposit";

const wallet = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const dep = `0x${"a".repeat(40)}`;
const ready = {
  destination: wallet,
  depositAddress: dep,
  rails: ["base", "ethereum"],
  minUsd: 10,
  maxUsd: 100_000,
  feeBps: 0,
};

describe("USDC address on the Top up screen", () => {
  it("shows an address only for the wallet it was issued to", () => {
    expect(acceptDeposit(ready, wallet)?.depositAddress).toBe(dep);
    expect(acceptDeposit(ready, "TsYrDA625Z5HF6d2xrDJzw6TTnoE3WQoXX")).toBeNull();
    expect(acceptDeposit(ready, null)).toBeNull();
  });
  it("shows nothing for an incomplete or malformed reply", () => {
    expect(acceptDeposit({ ...ready, depositAddress: "0x123" }, wallet)).toBeNull();
    expect(acceptDeposit({ ...ready, rails: [] }, wallet)).toBeNull();
    expect(acceptDeposit({ ...ready, rails: ["solana"] }, wallet)).toBeNull();
    expect(acceptDeposit({ ...ready, minUsd: 0 }, wallet)).toBeNull();
    expect(acceptDeposit({ ...ready, maxUsd: 5 }, wallet)).toBeNull();
    expect(acceptDeposit({ ...ready, feeBps: 1.5 }, wallet)).toBeNull();
    expect(acceptDeposit(null, wallet)).toBeNull();
    expect(acceptDeposit("string", wallet)).toBeNull();
  });
  it("names only the networks TSD offers", () => {
    expect(networksLabel(acceptDeposit(ready, wallet)!.rails)).toBe("Ethereum or Base");
    expect(networksLabel(["base"])).toBe("Base");
    expect(feeLabel(100)).toBe("1% fee");
    expect(feeLabel(25)).toBe("0.25% fee");
    expect(feeLabel(0)).toBe("No fee");
  });
  it("remembers an address briefly, in memory, for the same wallet only", () => {
    forgetDeposit();
    const d = acceptDeposit(ready, wallet)!;
    keepDeposit(d, 1_000);
    expect(keptDeposit(wallet, 2_000)).toEqual(d);
    expect(keptDeposit("TsYrDA625Z5HF6d2xrDJzw6TTnoE3WQoXX", 2_000)).toBeNull();
    expect(keptDeposit(wallet, 1_000 + DEPOSIT_KEEP_MS + 1)).toBeNull();
    forgetDeposit();
    expect(keptDeposit(wallet, 2_000)).toBeNull();
  });
});

describe("receiving-only approval check", () => {
  const bip32 = BIP32Factory(ecc);
  const root = bip32.fromSeed(new Uint8Array(32).fill(7));
  const other = bip32.fromSeed(new Uint8Array(32).fill(9));
  const destination = topupWalletAddresses(root).address;
  const now = Date.parse("2026-12-22T18:00:00.000Z");
  const issuedAt = new Date(now - 5_000).toISOString();
  const nonce = "2d4f0a2e-4a1b-4c3d-9e8f-0123456789ab";
  const signature = signWithHolderKey(
    root,
    receivingMessage(destination, nonce, issuedAt),
  ).signature;
  const approval = (o: object) => ({ destination, nonce, issuedAt, signature, ...o });

  it("signs with the holder key, the legacy T… address that receives TSD", () => {
    expect(destination).toBe(deriveAddress(root, "bip44", 0, 0).address);
    expect(destination.startsWith("T")).toBe(true);
    expect(signature).toMatch(/^[A-Za-z0-9+/]{87}=$/);
  });
  it("accepts a fresh approval signed by the destination wallet", () => {
    const a = checkApproval(approval({}), now);
    expect("reason" in a).toBe(false);
    if (!("reason" in a)) expect(a.message).toBe(receivingMessage(destination, nonce, issuedAt));
  });
  it("refuses an approval for a wallet that did not sign it", () => {
    expect(
      checkApproval(approval({ destination: topupWalletAddresses(other).address }), now),
    ).toEqual({ reason: "Your wallet's approval didn't check out. Try again." });
    expect(checkApproval(approval({ nonce: "zzz99999" }), now)).toEqual({
      reason: "Your wallet's approval didn't check out. Try again.",
    });
    expect(
      checkApproval(
        approval({
          signature: signWithHolderKey(other, receivingMessage(destination, nonce, issuedAt))
            .signature,
        }),
        now,
      ),
    ).toEqual({ reason: "Your wallet's approval didn't check out. Try again." });
  });
  it("refuses an old or future-dated approval", () => {
    expect(checkApproval(approval({}), now + 6 * 60_000)).toEqual({
      reason: "That approval expired. Try again.",
    });
    expect(checkApproval(approval({}), now - 2 * 60_000)).toEqual({
      reason: "That approval expired. Try again.",
    });
  });
  it("refuses an incomplete request", () => {
    expect(checkApproval({}, now)).toEqual({ reason: "That approval wasn't complete. Try again." });
    expect(checkApproval(null, now)).toEqual({
      reason: "That approval wasn't complete. Try again.",
    });
    expect(checkApproval(approval({ issuedAt: "yesterday" }), now)).toEqual({
      reason: "That approval wasn't complete. Try again.",
    });
    expect(checkApproval(approval({ signature: "abc" }), now)).toEqual({
      reason: "That approval wasn't complete. Try again.",
    });
  });
});
