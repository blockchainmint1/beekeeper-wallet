import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { makeKeyedLimiter, makeOrderMemory } from "@/lib/security/keyed-limit";
import { makeNonceGuard } from "@/lib/security/seen-nonce";
import { LOOKUP_MAX_AGE_MS } from "@/lib/cashout/proof";
import { CONFIRM_LINK_DETAIL, OTHER_WALLET_DETAIL, ownerDecision } from "@/lib/cashout/account-owner";
import { CASHOUT_DISCLOSURES, CASHOUT_FEE_BPS, ORDER_MAX_LINES, ORDER_MAX_USD, ORDER_MIN_USD, type CashoutAsset, type CashoutChain } from "./vectorpay";

const allowedDisclosureIds = new Set(CASHOUT_DISCLOSURES.map((item) => item.id));
const CASHOUT_CHAINS: CashoutChain[] = ["txc", "base", "eth", "bsc", "tron"];
const CASHOUT_ASSET_SYMBOLS: CashoutAsset[] = ["TSD", "USDC", "USDT"];
/** Sends one order may carry: keeps one request from needing ~1,000 chain lookups. */
const MAX_ORDER_TXIDS = 60;
/** One customer ID gets a handful of NEW cash-out orders every 10 minutes (round-2 audit 3.3). */
const cashoutLimiter = makeKeyedLimiter(6, 10 * 60_000);
/**
 * Re-checking an order this customer already started (waiting for Ethereum's
 * 12 confirmations) doesn't count as a new attempt (round-4 audit N1); it has
 * its own, looser per-order cap so the settlement path still can't be hammered.
 */
const recheckLimiter = makeKeyedLimiter(40, 10 * 60_000);
const startedOrders = makeOrderMemory(30 * 60_000);
/** Each signed order-owner proof works once (same bar as bank lookups, round-4 B5). */
const orderProofReplayed = makeNonceGuard(LOOKUP_MAX_AGE_MS * 2 + 60_000);

const startSchema = z
  .object({
    reference: z.string().regex(/^BK-[A-Z0-9]+-[A-F0-9]{20,32}$/).max(64),
    usd: z.number().finite().min(ORDER_MIN_USD).max(ORDER_MAX_USD),
    /** Wallet-derived customer ID (bk_ + 40 hex) — VectorPay keys saved banks to it. */
    customerId: z.string().regex(/^bk_[0-9a-f]{40}$/),
    /**
     * Owner proof (round-7 sign-off §2): the wallet's holder key signs this
     * customer ID + order reference; the signer must be the ID's recorded
     * owner. Optional only so an old open tab gets a friendly refusal.
     */
    owner: z
      .object({
        address: z.string().min(20).max(64),
        message: z.string().min(40).max(400),
        signature: z.string().min(40).max(200),
      })
      .optional(),
    acceptedDisclaimers: z.array(z.string().min(1).max(64)).length(CASHOUT_DISCLOSURES.length),
    /** NectarPay merchant id, when this wallet is linked — passed along for VectorPay's records only. */
    merchantId: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
    /** What the merchant actually sent, wallet by wallet. */
    transfers: z
      .array(
        z.object({
          chain: z.enum(["txc", "base", "eth", "bsc", "tron"]),
          asset: z.enum(["TSD", "USDC", "USDT"]),
          usd: z.number().finite().min(0).max(ORDER_MAX_USD),
          /** Ownership proof: sending address signed the order + txids. */
          from: z.string().trim().min(20).max(80).optional(),
          txids: z.array(z.string().trim().regex(/^(0x)?[0-9a-fA-F]{64}$/)).max(20).optional(),
          amount: z.string().regex(/^\d+(\.\d+)?$/).max(40).optional(),
          message: z.string().max(2000).optional(),
          signature: z.string().min(40).max(200).optional(),
        }),
      )
      .min(1)
      .max(ORDER_MAX_LINES),
  })
  .superRefine((value, context) => {
    const unique = new Set(value.acceptedDisclaimers);
    if (unique.size !== CASHOUT_DISCLOSURES.length || [...unique].some((id) => !allowedDisclosureIds.has(id as never))) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["acceptedDisclaimers"], message: "All disclosures must be accepted." });
    }
    const txids = value.transfers.reduce((n, t) => n + (t.txids?.length ?? 0), 0);
    if (txids > MAX_ORDER_TXIDS) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["transfers"], message: "Too many sends in one cash-out." });
    }
  });

export const getVectorPayConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { cashoutDestinations, vectorPayConfigured } = await import("./vectorpay.server");
  return { configured: vectorPayConfigured(), destinations: cashoutDestinations() };
});


/**
 * Latest known status for one order reference, as reported by VectorPay's
 * webhook. References carry ~96 bits of entropy and the row holds no personal
 * or bank data, so a reference-scoped lookup is safe without a session.
 */
export const getCashoutOrderStatus = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) =>
    z.object({ reference: z.string().trim().min(6).max(64).regex(/^BK-[A-Z0-9-]+$/i) }).parse(raw),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("cashout_order_status")
      .select("status, detail, payout_usd, updated_at")
      .eq("reference", data.reference.toUpperCase())
      .maybeSingle();
    if (!row) return null;
    return {
      status: row.status,
      detail: row.detail,
      payoutUsd: row.payout_usd === null ? null : Number(row.payout_usd),
      updatedAt: row.updated_at,
    };
  });

export const startVectorPayCashout = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => startSchema.parse(raw))
  .handler(async ({ data }) => {
    const { cashoutDepositAddress, postVectorPayOrder, vectorPayConfigured } = await import("./vectorpay.server");
    const orderId = data.reference;
    const feeBps = CASHOUT_FEE_BPS;
    const feeUsd = Math.round(data.usd * (feeBps / 10_000) * 100) / 100;
    const refuse = (detail: string, extra: { needsConfirm?: boolean; retryable?: boolean } = {}) => ({
      orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail, transfers: data.transfers,
      chain: undefined as CashoutChain | undefined, asset: undefined as CashoutAsset | undefined, ...extra,
    });

    // Only the wallet that owns this customer ID may place orders for it
    // (round-7 sign-off §2). Checked before the rate limit, so someone holding
    // a leaked ID can't use up the real merchant's attempts either.
    const { checkOrderOwner, orderOwnerNonce } = await import("./cashout/proof");
    const ownerProblem = checkOrderOwner({ accountRef: data.customerId, reference: data.reference, ...data.owner });
    if (ownerProblem) {
      return refuse(
        ownerProblem === "missing wallet signature"
          ? "This page is out of date — reload it and try again. Nothing was sent."
          : `This wallet couldn't prove it owns this cash-out account (${ownerProblem}). Nothing was sent.`,
      );
    }
    if (orderProofReplayed(`${data.owner!.address}:${orderOwnerNonce(data.owner!.message)}`)) {
      return refuse("This wallet couldn't prove itself (request already used — try again).");
    }
    const { readAccountOwner } = await import("./cashout/account-owner.server");
    let existingOwner: string | null;
    try {
      existingOwner = await readAccountOwner(data.customerId);
    } catch {
      return refuse("Couldn't check this wallet's VectorPay link right now — try again.");
    }
    const decision = ownerDecision(existingOwner, data.owner!.address, "lookup");
    if (decision === "other-wallet") return refuse(OTHER_WALLET_DETAIL);
    if (decision === "unclaimed") return refuse(CONFIRM_LINK_DETAIL, { needsConfirm: true });

    const orderKey = `${data.customerId}:${data.reference}`;
    if (startedOrders.has(orderKey) ? recheckLimiter(orderKey) : cashoutLimiter(data.customerId)) {
      return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail: "Too many cash-out attempts right now — wait a few minutes and try again.", transfers: data.transfers };
    }
    startedOrders.add(orderKey);
    if (!vectorPayConfigured()) {
      return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail: "Cash out is not configured yet.", transfers: data.transfers };
    }

    // Every selected chain needs a treasury deposit address.
    for (const t of data.transfers) {
      if (!cashoutDepositAddress(t.chain)) {
        return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail: `The ${t.chain} cash-out address is not configured.`, transfers: data.transfers };
      }
    }

    // Proof of possession (audit M4): every transfer must carry a signature
    // from its sending address over the exact proof text for THIS order and
    // OUR deposit address. Without it the server would HMAC-sign anything.
    const { checkCashoutProof } = await import("./cashout/proof");
    for (const t of data.transfers) {
      const problem = await checkCashoutProof({
        reference: orderId,
        chain: t.chain,
        asset: t.asset,
        to: cashoutDepositAddress(t.chain)!,
        from: t.from,
        txids: t.txids,
        message: t.message,
        signature: t.signature,
      });
      if (problem) {
        return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail: `The ${t.asset} on ${t.chain} proof didn't check out (${problem}). Nothing was sent.`, transfers: data.transfers };
      }
    }

    // Settle every line from the chain (deep scan: "Anyone can set the
    // cash-out amount"). Before coins move, each line is capped at the
    // sending address's real balance; once a txid exists, the line becomes
    // exactly what that transaction moves to our deposit address. The
    // wallet's own numbers can only ever be lowered, never raised.
    const { settleLine, MAX_SETTLEMENT_LOOKUPS } = await import("./cashout/verify.server");
    const seenTxids = new Set<string>();
    const budget = { left: MAX_SETTLEMENT_LOOKUPS };
    const settled: typeof data.transfers = [];
    for (const t of data.transfers) {
      const claimed = t.amount ? Math.min(Number(t.amount), t.usd || Number(t.amount)) : t.usd;
      const result = await settleLine(
        { chain: t.chain, asset: t.asset, from: t.from, to: cashoutDepositAddress(t.chain)!, txids: t.txids, claimedUsd: claimed },
        seenTxids,
        budget,
      );
      if ("error" in result) {
        return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, retryable: !!result.retryable, detail: `Couldn't confirm the ${t.asset} on ${t.chain}: ${result.error}.`, transfers: data.transfers };
      }
      if (result.usd <= 0) continue;
      settled.push({ ...t, usd: result.usd, amount: result.usd.toFixed(2) });
    }
    const settledUsd = Math.min(ORDER_MAX_USD, Math.round(settled.reduce((sum, t) => sum + t.usd, 0) * 100) / 100);
    if (settled.length === 0 || settledUsd < ORDER_MIN_USD) {
      return { orderId, feeUsd, feeBps, registered: false, handoffUrl: null, detail: `The blockchain shows less than the $${ORDER_MIN_USD} minimum for this cash-out.`, transfers: data.transfers };
    }
    const usd = settledUsd;
    const settledFee = Math.round(usd * (feeBps / 10_000) * 100) / 100;

    // Use the largest transfer as the order's headline asset/chain.
    const primary = [...settled].sort((a, b) => b.usd - a.usd)[0];
    const chain = primary.chain;
    const asset = primary.asset;
    const destination = cashoutDepositAddress(chain)!;

    const returnOrigin = "https://beekeeper.money";
    const returnUrl = `${returnOrigin}/wallet/order/${encodeURIComponent(orderId)}`;
    const relay = await postVectorPayOrder({
      side: "sell",
      reference: orderId,
      account_ref: data.customerId,
      asset,
      chain,
      destination_address: destination,
      usd_amount: usd.toFixed(2),
      asset_amount: usd.toFixed(2),
      rate: "1",
      fee_bps: feeBps,
      fee_usd: settledFee.toFixed(2),
      return_url: returnUrl,
      cancel_url: returnUrl,
      accepted_disclaimers: data.acceptedDisclaimers,
      transfers: settled.map((row) => ({
        chain: row.chain,
        asset: row.asset,
        usd: row.usd.toFixed(2),
        destination_address: cashoutDepositAddress(row.chain)!,
        ...(row.from ? { from_address: row.from } : {}),
        ...(row.txids ? { txids: row.txids } : {}),
        ...(row.amount ? { asset_amount: row.amount } : {}),
        ...(row.message && row.signature ? { proof_message: row.message, proof_signature: row.signature } : {}),
      })),
      ...(data.merchantId ? { merchant_ref: data.merchantId } : {}),
    });
    return { orderId, usd, feeUsd: settledFee, feeBps, chain, asset, registered: relay.ok, handoffUrl: relay.checkoutUrl, detail: relay.detail, transfers: settled };

  });
