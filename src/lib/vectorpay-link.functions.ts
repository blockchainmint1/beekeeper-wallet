/**
 * VectorPay wallet-link server calls. The wallet redeems the one-time code
 * shown on the customer's VectorPay dashboard, binding this wallet's private
 * customer ID (account_ref) to their VectorPay account. Signing matches
 * VectorPay's authenticateSignedPartner: HMAC-SHA256 over the raw body with
 * BEEKEEPER_WEBHOOK_SECRET, sent as `x-beekeeper-signature: sha256=<hex>`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { makeNonceGuard } from "@/lib/security/seen-nonce";
import { LOOKUP_MAX_AGE_MS } from "@/lib/cashout/proof";
import { makeKeyedLimiter } from "@/lib/security/keyed-limit";
import { checkSetupUrl } from "@/lib/vectorpay-embed";
import { readCapped } from "@/lib/security/read-capped";
import {
  CONFIRM_LINK_DETAIL,
  OTHER_WALLET_DETAIL,
  mayClaimAfterRedeem,
  mayClaimAfterSetup,
  ownerDecision,
  setupStartDecision,
  type OwnerAction,
  type OwnerDecision,
} from "@/lib/cashout/account-owner";

const DEFAULT_LINK_URL = "https://vector-pay.com/api/public/beekeeper/link";
const ALLOWED_HOSTS = new Set(["vector-pay.com", "www.vector-pay.com"]);

export interface VectorPayLinkReply {
  ok: boolean;
  linked: boolean;
  firstName: string | null;
  bank: { institution: string | null; mask: string; subtype: string | null } | null;
  detail: string;
  /** Wallet whose in-wallet setup session made this link, as VectorPay recorded it. */
  setupWallet?: string | null;
}

async function callLinkEndpoint(input: { code?: string; accountRef: string }): Promise<VectorPayLinkReply> {
  const secret = (process.env["VECTORPAY_KEY"] ?? process.env["BEEKEEPER_WEBHOOK_SECRET"])?.trim();
  if (!secret) {
    return { ok: false, linked: false, firstName: null, bank: null, detail: "VectorPay linking is not configured yet." };
  }
  const endpoint = process.env["VECTORPAY_LINK_URL"]?.trim() || DEFAULT_LINK_URL;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, linked: false, firstName: null, bank: null, detail: "The VectorPay link endpoint is invalid." };
  }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    return { ok: false, linked: false, firstName: null, bank: null, detail: "The VectorPay link endpoint is not approved." };
  }

  const body = JSON.stringify({
    account_ref: input.accountRef,
    ...(input.code ? { code: input.code } : {}),
  });
  const { createHmac } = await import("node:crypto");
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-beekeeper-signature": signature,
        "x-partner-name": "BeeKeeper",
      },
      body,
    });
    const json = (await response.json().catch(() => null)) as {
      linked?: boolean;
      error?: string;
      customer?: { first_name?: string | null } | null;
      payout_bank?: { institution: string | null; mask: string; subtype: string | null } | null;
      setup_wallet?: unknown;
    } | null;
    if (!response.ok) {
      const err = json?.error ?? `http_${response.status}`;
      const detail =
        err === "invalid_or_expired_code"
          ? "That code is invalid or has expired — codes last 10 minutes. Get a fresh one from VectorPay."
          : err === "wallet_linked_to_another_account"
            ? "This wallet is already linked to a different VectorPay account."
            : err === "too_many_attempts"
              ? "Too many tries with that code. Get a fresh one from VectorPay."
              : "VectorPay could not link this wallet right now.";
      return { ok: false, linked: false, firstName: null, bank: null, detail };
    }
    return {
      ok: true,
      linked: !!json?.linked,
      firstName: json?.customer?.first_name ?? null,
      bank: json?.payout_bank ?? null,
      detail: json?.linked ? "Linked." : "Not linked yet.",
      setupWallet: typeof json?.setup_wallet === "string" ? json.setup_wallet : null,
    };
  } catch {
    return { ok: false, linked: false, firstName: null, bank: null, detail: "Could not reach VectorPay." };
  }
}

/**
 * Signed proof shared by redeem and status: the wallet's holder key signs the
 * exact customer ID with a fresh nonce (round-2 audit 2.4), and each nonce
 * works once (round-4 B5). Ownership (round-4 N2, round-5 §3): only a redeem
 * that VectorPay accepts can claim an unowned ID; a status check never claims.
 */
const signedRef = {
  accountRef: z.string().regex(/^bk_[0-9a-f]{40}$/),
  address: z.string().min(20).max(64),
  message: z.string().min(40).max(400),
  signature: z.string().min(40).max(200),
};
const redeemSchema = z.object({ ...signedRef, code: z.string().min(1).max(16) });
const statusSchema = z.object(signedRef);

const lookupReplayed = makeNonceGuard(LOOKUP_MAX_AGE_MS * 2 + 60_000);

type Refusal = { problem: string };
type Proven = { problem: null; decision: OwnerDecision };

async function proveWallet(data: z.infer<typeof statusSchema>, action: OwnerAction): Promise<Refusal | Proven> {
  const { checkBankLookup } = await import("./cashout/proof");
  const problem = checkBankLookup(data);
  if (problem) return { problem: `This wallet couldn't prove itself (${problem}).` };
  if (lookupReplayed(`${data.address}:${data.message.split("\n")[3] ?? ""}`)) {
    return { problem: "This wallet couldn't prove itself (request already used — try again)." };
  }
  const { readAccountOwner } = await import("./cashout/account-owner.server");
  let existing: string | null;
  try {
    existing = await readAccountOwner(data.accountRef);
  } catch {
    return { problem: "Couldn't check this wallet's VectorPay link right now — try again." };
  }
  const decision = ownerDecision(existing, data.address, action);
  if (decision === "other-wallet") return { problem: OTHER_WALLET_DETAIL };
  return { problem: null, decision };
}

const refused = (detail: string): VectorPayLinkReply & { needsConfirm: boolean } => ({
  ok: false,
  linked: false,
  firstName: null,
  bank: null,
  detail,
  needsConfirm: false,
});

/** Redeem the one-time code from the customer's VectorPay dashboard. */
export const redeemVectorPayLink = createServerFn({ method: "POST" })
  .inputValidator((data) => redeemSchema.parse(data))
  .handler(async ({ data }) => {
    const proof = await proveWallet(data, "redeem");
    if (proof.problem !== null) return refused(proof.problem);
    const reply = await callLinkEndpoint({ code: data.code, accountRef: data.accountRef });
    if (mayClaimAfterRedeem(proof.decision, reply)) {
      const { claimAccountOwner } = await import("./cashout/account-owner.server");
      if (!(await claimAccountOwner(data.accountRef, data.address))) return refused(OTHER_WALLET_DETAIL);
    }
    return { ...reply, needsConfirm: false };
  });

/**
 * Report whether this wallet's customer ID is linked (no code needed). Bank
 * name and last-4 go only to the owning wallet; an unclaimed ID gets
 * "linked, please confirm once" with no bank details, and is not claimed.
 */
export const vectorPayLinkStatus = createServerFn({ method: "POST" })
  .inputValidator((data) => statusSchema.parse(data))
  .handler(async ({ data }) => {
    const proof = await proveWallet(data, "lookup");
    if (proof.problem !== null) return refused(proof.problem);
    if (statusLimiter(data.accountRef)) return refused(TOO_MANY_DETAIL);
    const reply = await callLinkEndpoint({ accountRef: data.accountRef });
    if (proof.decision === "unclaimed") {
      return {
        ok: reply.ok,
        linked: reply.linked,
        firstName: null,
        bank: null,
        detail: reply.linked ? CONFIRM_LINK_DETAIL : reply.detail,
        needsConfirm: reply.ok && reply.linked,
      };
    }
    const { setupWallet: _setupWallet, ...shown } = reply;
    return { ...shown, needsConfirm: false };
  });

/* ------------------------------------------------------------------ */
/* In-wallet bank setup: VectorPay's own form, framed inside Cash out. */
/* ------------------------------------------------------------------ */

export interface VectorPaySetupStart {
  ok: boolean;
  /** False when VectorPay doesn't offer the in-wallet form (yet): fall back to the code. */
  offered: boolean;
  url: string | null;
  detail: string;
  /** VectorPay already knows this ID and this wallet isn't its owner here: use the link code. */
  needsCode?: boolean;
  /** This wallet's own earlier form made the link: ask "finished?" instead of opening a new form. */
  resume?: boolean;
}

/** A wallet may open a handful of setup forms every 10 minutes. */
const setupLimiter = makeKeyedLimiter(8, 10 * 60_000);
/** The open form asks "finished?" every 6 s (100 per 10 minutes); leave room for nudges. */
const finishLimiter = makeKeyedLimiter(150, 10 * 60_000);
/** A plain status check runs when Cash out opens. */
const statusLimiter = makeKeyedLimiter(30, 10 * 60_000);
const SETUP_REPLY_MAX_BYTES = 4_000;
const TOO_MANY_DETAIL = "Too many tries right now — wait a few minutes and try again.";

async function callSetupEndpoint(input: { accountRef: string; walletAddress: string }): Promise<VectorPaySetupStart> {
  const notOffered: VectorPaySetupStart = { ok: false, offered: false, url: null, detail: "VectorPay's in-wallet setup isn't available yet." };
  const failed = (detail: string): VectorPaySetupStart => ({ ok: false, offered: true, url: null, detail });
  const secret = (process.env["VECTORPAY_KEY"] ?? process.env["BEEKEEPER_WEBHOOK_SECRET"])?.trim();
  if (!secret) return notOffered;
  const linkEndpoint = process.env["VECTORPAY_LINK_URL"]?.trim() || DEFAULT_LINK_URL;
  const endpoint = process.env["VECTORPAY_SETUP_URL"]?.trim() || linkEndpoint.replace(/\/link\/?$/, "/setup");
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return notOffered;
  }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname.toLowerCase()) || !url.pathname.endsWith("/setup")) {
    return notOffered;
  }
  const body = JSON.stringify({
    account_ref: input.accountRef,
    wallet_address: input.walletAddress,
    parent_origin: "https://beekeeper.money",
  });
  const { createHmac } = await import("node:crypto");
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  try {
    const response = await fetch(url, {
      method: "POST",
      // "manual", not "error": the published runtime refuses "error" before the
      // request is sent (review 2026-12-18 R1). Any redirect means "not offered".
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-beekeeper-signature": signature,
        "x-partner-name": "BeeKeeper",
      },
      body,
    });
    // A missing route answers 404, 405 or (when asked for JSON) 406.
    if (response.status === 404 || response.status === 405 || response.status === 406) return notOffered;
    if ((response.status >= 300 && response.status < 400) || response.type === "opaqueredirect") return notOffered;
    const text = await readCapped(response, SETUP_REPLY_MAX_BYTES);
    if (text === null) return notOffered;
    let json: { setup_url?: unknown; error?: unknown } | null = null;
    try {
      json = JSON.parse(text) as { setup_url?: unknown; error?: unknown };
    } catch {
      return notOffered;
    }
    if (!response.ok) {
      return failed(
        json?.error === "wallet_linked_to_another_account"
          ? "This wallet is already linked to a different VectorPay account."
          : "VectorPay couldn't start the setup right now. Try again in a minute.",
      );
    }
    const safe = checkSetupUrl(json?.setup_url);
    if (!safe) return failed("VectorPay's reply didn't check out, so nothing was opened.");
    return { ok: true, offered: true, url: safe, detail: "Ready." };
  } catch {
    return failed("Could not reach VectorPay.");
  }
}

/**
 * Open VectorPay's setup form for this wallet. The wallet proves itself the
 * same way as for a bank lookup; a wallet that isn't the ID's recorded owner
 * is refused. Starting never claims the ID and never returns bank details.
 * For an ID nobody owns here, VectorPay is asked first and no form is opened
 * when it already knows the ID (review 2026-12-18 R2b).
 */
export const startVectorPaySetup = createServerFn({ method: "POST" })
  .inputValidator((data) => statusSchema.parse(data))
  .handler(async ({ data }): Promise<VectorPaySetupStart> => {
    const proof = await proveWallet(data, "lookup");
    if (proof.problem !== null) return { ok: false, offered: true, url: null, detail: proof.problem };
    if (setupLimiter(data.accountRef)) {
      return { ok: false, offered: true, url: null, detail: TOO_MANY_DETAIL };
    }
    // No partner secret here: nothing can be asked, so fall back to the plain steps.
    if (!(process.env["VECTORPAY_KEY"] ?? process.env["BEEKEEPER_WEBHOOK_SECRET"])?.trim()) {
      return callSetupEndpoint({ accountRef: data.accountRef, walletAddress: data.address });
    }
    const status = proof.decision === "ok" ? null : await callLinkEndpoint({ accountRef: data.accountRef });
    const next = setupStartDecision(proof.decision, status, data.address);
    if (next === "retry") {
      return { ok: false, offered: true, url: null, detail: "Couldn't check this wallet with VectorPay right now. Try again in a minute." };
    }
    if (next === "needs-code") return { ok: false, offered: true, url: null, detail: CONFIRM_LINK_DETAIL, needsCode: true };
    if (next === "resume") return { ok: false, offered: true, url: null, detail: "Picking up where you left off.", resume: true };
    return callSetupEndpoint({ accountRef: data.accountRef, walletAddress: data.address });
  });

/**
 * Ask VectorPay whether the setup this wallet started is finished. The ID is
 * claimed only when VectorPay says the link was made by a setup session this
 * very wallet signed for; a link made any other way gets "confirm with a
 * code" and no bank details.
 */
export const finishVectorPaySetup = createServerFn({ method: "POST" })
  .inputValidator((data) => statusSchema.parse(data))
  .handler(async ({ data }) => {
    const proof = await proveWallet(data, "setup");
    if (proof.problem !== null) return refused(proof.problem);
    if (finishLimiter(data.accountRef)) return refused(TOO_MANY_DETAIL);
    const reply = await callLinkEndpoint({ accountRef: data.accountRef });
    const { setupWallet: _setupWallet, ...shown } = reply;
    if (proof.decision === "ok") return { ...shown, needsConfirm: false };
    if (mayClaimAfterSetup(proof.decision, reply, data.address)) {
      const { claimAccountOwner } = await import("./cashout/account-owner.server");
      if (!(await claimAccountOwner(data.accountRef, data.address))) return refused(OTHER_WALLET_DETAIL);
      return { ...shown, needsConfirm: false };
    }
    return {
      ok: reply.ok,
      linked: reply.linked,
      firstName: null,
      bank: null,
      detail: reply.linked ? CONFIRM_LINK_DETAIL : reply.detail,
      needsConfirm: reply.ok && reply.linked,
    };
  });
