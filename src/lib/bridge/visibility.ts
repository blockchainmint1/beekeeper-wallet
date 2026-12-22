/**
 * Which Top up paths show where. Top up itself is open everywhere: the wallet's
 * USDC address (TSD Bridge, src/lib/usdc/*) and the Seeds seller list
 * (src/lib/seeds/*) need nothing beyond the server-side TSD partner credential,
 * and both fail closed without it. The Bridge (bridge.xyz) bank-transfer path
 * stays hidden on the live site and in the app shell until Bridge approves
 * BeeKeeper's business account and the live key is saved (docs/bridge-go-live.md);
 * preview builds keep it for sandbox testing.
 */
import { NATIVE_WEBVIEW_HOST, PROD_ALIASES, PROD_ORIGIN } from "@/lib/native/origins";

/** Flip to true to show the bank-transfer path on beekeeper.money. A release decision, reviewed on its own. */
export const BANK_TOPUP_VISIBLE = false;

const LIVE_HOSTS: ReadonlySet<string> = new Set([
  new URL(PROD_ORIGIN).host,
  ...PROD_ALIASES.map((o) => new URL(o).host),
  NATIVE_WEBVIEW_HOST,
]);

/** Whether the Bridge bank-transfer section is shown inside Top up on this host. */
export function bankTopupOnHost(host: string): boolean {
  return BANK_TOPUP_VISIBLE || !LIVE_HOSTS.has(host);
}
