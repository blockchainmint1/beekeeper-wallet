/**
 * Where a live Bridge (bridge.xyz) bank deposit account delivers: only this
 * wallet's own TSD Bridge USDC landing address, and only while that record is
 * in good standing. Pure, so it can be tested without a database.
 */
import type { UsdcState } from "./record.server";

export interface BridgeDestination {
  payment_rail: "base" | "ethereum";
  currency: "usdc";
  address: string;
}

/**
 * Opening a new deposit account needs an address TSD confirmed within the last
 * day (`fresh`). Reading an existing account's bank details also accepts a
 * saved address whose daily check is simply due (`stale`, not paused). A paused,
 * failed or missing record gives nothing, so no bank details are shown.
 */
export function liveDestinationFrom(
  state: UsdcState,
  opts: { forCreate: boolean },
): BridgeDestination | null {
  if (state.kind === "none" || state.kind === "blocked") return null;
  if (state.kind === "stale" && (opts.forCreate || state.paused)) return null;
  const rail = state.deposit.rails.includes("base") ? "base" : "ethereum";
  return { payment_rail: rail, currency: "usdc", address: state.deposit.depositAddress };
}

/** Saved bank details may be handed out only while they still point at this wallet's landing address. */
export function sameLanding(
  destination: BridgeDestination | null,
  savedAddress: string | null | undefined,
): boolean {
  return Boolean(
    destination && savedAddress && destination.address.toLowerCase() === savedAddress.toLowerCase(),
  );
}
