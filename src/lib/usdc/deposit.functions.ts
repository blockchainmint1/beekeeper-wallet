/**
 * The wallet's own USDC landing address at TSD Bridge: no bank account, no
 * identity check, no login. Every call carries a fresh signature from the
 * wallet's TEXITcoin holder address (the same proof the Bridge top-up uses,
 * src/lib/bridge/topup-proof.ts) and works once. Verified receiving details are
 * saved for repeat visits and confirmed with TSD again at least once a day
 * before they are shown; nothing is ever read back from the browser.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { makeKeyedLimiter } from "@/lib/security/keyed-limit";
import { makeNonceGuard } from "@/lib/security/seen-nonce";
import { TOPUP_PROOF_MAX_AGE_MS, topupNonce, type TopupAction } from "@/lib/bridge/topup-proof";
import { COMPACT_SIGNATURE, RECEIVING_NONCE } from "./receiving";
import type { UsdcDeposit } from "./deposit";

const signed = {
  address: z.string().min(26).max(40),
  base: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  message: z.string().min(60).max(500),
  signature: z.string().min(40).max(200),
};
const nonceSchema = z.object(signed);
const registerSchema = z.object({
  ...signed,
  /** The receiving-only approval: nonce from TSD, our server's issue time, the holder key's signature over the canonical message. */
  nonce: z.string().regex(RECEIVING_NONCE),
  issuedAt: z.string().datetime(),
  approval: z.string().regex(COMPACT_SIGNATURE),
});
type Signed = z.infer<typeof nonceSchema>;

const nonceLimit = makeKeyedLimiter(12, 10 * 60_000);
const registerLimit = makeKeyedLimiter(8, 10 * 60_000);
/** Each signed request works once (round-4 audit B5). */
const replayed = makeNonceGuard(TOPUP_PROOF_MAX_AGE_MS * 2 + 60_000);

export type UsdcReply =
  /** BeeKeeper's TSD Bridge partner credential isn't saved on the server yet. */
  | { status: "off" }
  | { status: "ready"; deposit: UsdcDeposit }
  /** Withheld. `paused` means trying again right now cannot help. */
  | { status: "blocked"; reason: string; paused: boolean };
export type UsdcNonceReply = UsdcReply | { status: "nonce"; nonce: string; now: number };

const blocked = (reason: string, paused = false): UsdcReply => ({
  status: "blocked",
  reason,
  paused,
});

/** Signature, single use and rate limit; a short reason when the request is refused. */
async function unproven(
  action: TopupAction,
  data: Signed,
  limit: (key: string) => boolean,
): Promise<string | null> {
  const { checkTopupProof } = await import("@/lib/bridge/topup-proof");
  const problem = checkTopupProof({ action, ...data });
  if (problem) return `This wallet couldn't prove itself (${problem}).`;
  if (replayed(`${data.address}:${topupNonce(data.message)}`))
    return "This wallet couldn't prove itself (request already used — try again).";
  if (limit(`${action}:${data.address}`))
    return "Too many tries — wait a few minutes and try again.";
  return null;
}

/**
 * Step 1: the saved address when TSD confirmed it today; otherwise a one-time
 * nonce from TSD Bridge for the wallet to sign. New wallets first take one of
 * today's places, and every TSD call first takes one of this minute's attempts.
 */
export const usdcDepositNonce = createServerFn({ method: "POST" })
  .inputValidator((d) => nonceSchema.parse(d))
  .handler(async ({ data }): Promise<UsdcNonceReply> => {
    const problem = await unproven("usdc-nonce", data, nonceLimit);
    if (problem) return blocked(problem);
    const { receivingConfigured, getReceivingNonce } = await import("./receiving.server");
    if (!receivingConfigured()) return { status: "off" };
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    const { readUsdcState, newWalletRefusal, tsdAttemptRefusal } = await import("./record.server");
    const state = await readUsdcState(sb, data.address);
    if (state.kind === "fresh") return { status: "ready", deposit: state.deposit };
    if (state.kind === "blocked") return blocked(state.reason, state.paused);
    const full = await newWalletRefusal(sb, data.address, state);
    if (full) return blocked(full.reason, full.paused);
    const wait = await tsdAttemptRefusal(sb, data.address, "nonce");
    if (wait) return blocked(wait.reason, wait.paused);
    const n = await getReceivingNonce();
    return "nonce" in n ? { status: "nonce", nonce: n.nonce, now: Date.now() } : blocked(n.reason);
  });

/**
 * Step 2: register the wallet's own T… address with TSD Bridge and hand back the
 * landing address only from a fully validated "ready" reply for that same wallet.
 * The approval's destination is the proven signer, never a client-named address.
 */
export const usdcDepositRegister = createServerFn({ method: "POST" })
  .inputValidator((d) => registerSchema.parse(d))
  .handler(async ({ data }): Promise<UsdcReply> => {
    const proof = {
      address: data.address,
      base: data.base,
      message: data.message,
      signature: data.signature,
    };
    const problem = await unproven("usdc-register", proof, registerLimit);
    if (problem) return blocked(problem);
    const { receivingConfigured, registerReceiving } = await import("./receiving.server");
    if (!receivingConfigured()) return { status: "off" };
    const { supabaseAdmin: sb } = await import("@/integrations/supabase/client.server");
    const {
      readUsdcState,
      saveUsdcRecord,
      recheckUsdcRecord,
      newWalletRefusal,
      tsdAttemptRefusal,
    } = await import("./record.server");
    const state = await readUsdcState(sb, data.address);
    if (state.kind === "fresh") return { status: "ready", deposit: state.deposit };
    if (state.kind === "blocked") return blocked(state.reason, state.paused);
    const full = await newWalletRefusal(sb, data.address, state);
    if (full) return blocked(full.reason, full.paused);
    const { checkApproval } = await import("./approval.server");
    const a = checkApproval({
      destination: data.address,
      nonce: data.nonce,
      issuedAt: data.issuedAt,
      signature: data.approval,
    });
    if ("reason" in a) return blocked(a.reason);
    const wait = await tsdAttemptRefusal(sb, data.address, "register");
    if (wait) return blocked(wait.reason, wait.paused);
    const reg = await registerReceiving(a);
    if (state.kind === "stale") {
      // Daily re-check: TSD returns the existing binding for a repeat registration.
      const r = await recheckUsdcRecord(sb, data.address, state, reg);
      return r.ok ? { status: "ready", deposit: r.deposit } : blocked(r.reason, r.paused);
    }
    if (!reg.ok) return blocked(reg.reason);
    try {
      return {
        status: "ready",
        deposit: await saveUsdcRecord(sb, data.address, { destination: a.destination, ...reg }),
      };
    } catch (e) {
      // Our own fixed wording only; TSD may already have created the binding, so "nothing was set up" is never claimed.
      return blocked(
        e instanceof Error ? e.message : "Couldn't save your USDC address. Don't send funds.",
        true,
      );
    }
  });
