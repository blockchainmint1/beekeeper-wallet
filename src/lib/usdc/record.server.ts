/**
 * Durable, server-verified USDC receiving details. Never populated from client
 * input. A saved address is shown only while TSD Bridge confirmed it within the
 * last day; a different or "not receiving" answer pauses it, and it is never
 * re-pointed (the database trigger is the backstop).
 */
import { getAddress } from "viem";
import type { supabaseAdmin } from "@/integrations/supabase/client.server";
import { acceptDeposit, type UsdcDeposit } from "./deposit";
import type { ReceivingResult } from "./receiving.server";

type Db = Pick<typeof supabaseAdmin, "from" | "rpc">;
const TABLE = "usdc_receiving_addresses";
const COLUMNS =
  "owner_address,deposit_address,rails,min_usd,max_usd,fee_bps,enabled,checked_at,check_failed_at";

/** A saved address is re-confirmed with TSD at least this often. */
export const RECHECK_MS = 24 * 60 * 60_000;
/** After a failed check, TSD is asked again no sooner than this. */
export const RETRY_AFTER_FAILED_MS = 60 * 60_000;
/** TSD answers that mean "not receiving for this wallet": saved as a pause. */
const PAUSING = new Set([
  "partner_disabled",
  "unavailable",
  "binding_conflict",
  "unverified",
  "http_404",
]);

export const PAUSED = "USDC top-ups are paused for this wallet. Don't send funds.";
const CHANGED = "Your USDC receiving details changed at TSD. Don't send funds.";
const UNCONFIRMED =
  "Couldn't confirm your address with TSD right now. Don't send funds until it's confirmed.";

/** EIP-55 capitals, so sending apps don't warn about an unchecked address. */
export function checksumAddress(address: string): string {
  return getAddress(address.toLowerCase());
}

export type UsdcState =
  | { kind: "none" }
  /** Confirmed by TSD within the last day: shown without contacting TSD. */
  | { kind: "fresh"; deposit: UsdcDeposit }
  /** Saved, but TSD must confirm it again before it is shown. */
  | { kind: "stale"; deposit: UsdcDeposit; paused: boolean }
  /** Withheld with no TSD call. `paused` means a retry cannot help right now. */
  | { kind: "blocked"; reason: string; paused: boolean };

const within = (at: string | null, now: number, ms: number) => {
  const age = at ? now - Date.parse(at) : NaN;
  return age >= 0 && age < ms;
};

export async function readUsdcState(sb: Db, owner: string, now = Date.now()): Promise<UsdcState> {
  const { data, error } = await sb
    .from(TABLE)
    .select(COLUMNS)
    .eq("owner_address", owner)
    .maybeSingle();
  if (error)
    return {
      kind: "blocked",
      reason: "Couldn't read your saved USDC address. Don't send funds until it shows again.",
      paused: false,
    };
  if (!data) return { kind: "none" };
  // A pause set by hand has no failed-check time and is never lifted by a re-check.
  const recheckPaused = !data.enabled && Boolean(data.check_failed_at);
  if (!data.enabled && (!recheckPaused || within(data.check_failed_at, now, RETRY_AFTER_FAILED_MS)))
    return { kind: "blocked", reason: PAUSED, paused: true };
  const checked = acceptDeposit(
    {
      destination: data.owner_address,
      depositAddress: data.deposit_address,
      rails: data.rails,
      minUsd: data.min_usd,
      maxUsd: data.max_usd,
      feeBps: data.fee_bps,
    },
    owner,
  );
  if (!checked)
    return {
      kind: "blocked",
      reason: "Couldn't verify your saved USDC details. Don't send funds.",
      paused: true,
    };
  const deposit = { ...checked, depositAddress: checksumAddress(checked.depositAddress) };
  if (data.enabled && within(data.checked_at, now, RECHECK_MS)) return { kind: "fresh", deposit };
  return { kind: "stale", deposit, paused: recheckPaused };
}

export async function saveUsdcRecord(
  sb: Db,
  owner: string,
  reply: unknown,
  now = Date.now(),
): Promise<UsdcDeposit> {
  const checked = acceptDeposit(reply, owner);
  if (!checked) throw new Error("Couldn't verify your USDC details. Nothing was saved.");
  // Ignore concurrent duplicate creation; never update or re-point an address.
  const { error } = await sb
    .from(TABLE)
    .upsert(
      {
        owner_address: owner,
        deposit_address: checked.depositAddress.toLowerCase(),
        rails: checked.rails,
        min_usd: checked.minUsd,
        max_usd: checked.maxUsd,
        fee_bps: checked.feeBps,
        checked_at: new Date(now).toISOString(),
      },
      { onConflict: "owner_address", ignoreDuplicates: true },
    );
  if (error) throw new Error("Couldn't save your USDC address. Try again.");
  const stored = await readUsdcState(sb, owner, now);
  if (stored.kind === "blocked") throw new Error(stored.reason);
  if (
    stored.kind === "none" ||
    stored.deposit.depositAddress.toLowerCase() !== checked.depositAddress.toLowerCase()
  )
    throw new Error("USDC receiving details changed. Don't send funds.");
  return stored.deposit;
}

export type RecheckResult =
  | { ok: true; deposit: UsdcDeposit }
  | { ok: false; reason: string; paused: boolean };

/**
 * Compare TSD's fresh answer with the saved record. A match refreshes the
 * limits, fee and networks (never the address). A different address or a
 * "not receiving" answer pauses the record; an unanswered check changes nothing
 * and still shows no address.
 */
export async function recheckUsdcRecord(
  sb: Db,
  owner: string,
  saved: { deposit: UsdcDeposit; paused: boolean },
  reg: ReceivingResult,
  now = Date.now(),
): Promise<RecheckResult> {
  const at = new Date(now).toISOString();
  const pause = async (reason: string): Promise<RecheckResult> => {
    const { error } = await sb
      .from(TABLE)
      .update({ enabled: false, check_failed_at: at })
      .eq("owner_address", owner)
      .select("owner_address");
    if (error) console.warn("[usdc recheck] pause not saved");
    return { ok: false, reason, paused: true };
  };
  if (!reg.ok)
    return PAUSING.has(reg.code ?? "")
      ? pause(PAUSED)
      : { ok: false, reason: UNCONFIRMED, paused: false };
  if (reg.depositAddress.toLowerCase() !== saved.deposit.depositAddress.toLowerCase())
    return pause(CHANGED);
  const fresh = acceptDeposit(
    {
      destination: owner,
      depositAddress: saved.deposit.depositAddress,
      rails: reg.rails,
      minUsd: reg.minUsd,
      maxUsd: reg.maxUsd,
      feeBps: reg.feeBps,
    },
    owner,
  );
  if (!fresh) return pause(PAUSED);
  const terms = {
    rails: fresh.rails,
    min_usd: fresh.minUsd,
    max_usd: fresh.maxUsd,
    fee_bps: fresh.feeBps,
    checked_at: at,
  };
  // Only a pause that a re-check set is lifted; a pause set by hand stays.
  const q = saved.paused
    ? sb
        .from(TABLE)
        .update({ ...terms, enabled: true, check_failed_at: null })
        .eq("owner_address", owner)
        .not("check_failed_at", "is", null)
    : sb.from(TABLE).update(terms).eq("owner_address", owner).eq("enabled", true);
  const { data, error } = await q.select("owner_address");
  if (error) return { ok: false, reason: UNCONFIRMED, paused: false };
  if (!data || data.length !== 1) return { ok: false, reason: PAUSED, paused: true };
  return { ok: true, deposit: fresh };
}

/** TSD's accepted ceiling on brand-new wallets per UTC day (the terms the sister wallets run under). */
export const NEW_WALLETS_PER_DAY = 100;
/** New wallets per minute; each uses two of TSD's shared requests, leaving room for daily checks. */
export const NEW_WALLETS_PER_MINUTE = 5;
export const DAY_FULL =
  "Today's new USDC addresses are all given out. Don't send funds. Try again tomorrow.";
const BUSY = "Lots of wallets are setting up right now. Try again in a minute.";
const NOT_STARTED = "Couldn't start your USDC address setup right now. Try again.";

/**
 * Only a wallet with no saved address uses a place; saved wallets and their
 * daily checks never do. Anything but a clear "ok" stops before TSD is called.
 */
export async function newWalletRefusal(
  sb: Pick<Db, "rpc">,
  owner: string,
  state: UsdcState,
): Promise<{ reason: string; paused: boolean } | null> {
  if (state.kind !== "none") return null;
  const { data, error } = await sb.rpc("claim_usdc_registration_slot", {
    p_owner: owner,
    p_daily: NEW_WALLETS_PER_DAY,
    p_minute: NEW_WALLETS_PER_MINUTE,
  });
  if (!error && data === "ok") return null;
  if (!error && data === "day_full") return { reason: DAY_FULL, paused: true };
  return { reason: !error && data === "busy" ? BUSY : NOT_STARTED, paused: false };
}

/**
 * Attempts (a nonce plus one registration) BeeKeeper lets through to TSD per
 * minute, for all wallets together. TSD's allowance per partner is 20 requests
 * a fixed minute; a late registration can fall into the next minute, so three
 * times this number must stay under 20.
 */
export const TSD_ATTEMPTS_PER_MINUTE = 6;
export const TOO_MANY = "Too many tries. Wait a minute and try again.";

/**
 * Asked before every TSD call: one attempt per wallet per minute, a shared
 * allowance for everyone, and one registration per started attempt. Anything
 * but a clear "ok" stops before TSD is contacted.
 */
export async function tsdAttemptRefusal(
  sb: Pick<Db, "rpc">,
  owner: string,
  step: "nonce" | "register",
): Promise<{ reason: string; paused: boolean } | null> {
  const { data, error } = await sb.rpc("claim_usdc_tsd_attempt", {
    p_owner: owner,
    p_step: step,
    p_global: TSD_ATTEMPTS_PER_MINUTE,
  });
  return !error && data === "ok" ? null : { reason: TOO_MANY, paused: false };
}
