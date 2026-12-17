// Link from the wallet to a TSD purchase on Seeds. It carries the wallet's own
// TSD receiving address so Seeds can deliver the coins here. The address is
// public (never a key), is added only when it is a legacy T… address (the only
// kind TSD can be delivered to), and leaves the device only when the link is tapped.
import { OFFER_ID, SEEDS_MARKET_URL } from "./offers";

/** Short app key Seeds saves as an unverified note (2 to 20 lowercase letters, digits or hyphens). */
export const SEEDS_APP_KEY = "beekeeper";
const TSD_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{25,34}$/;

export function seedsBuyUrl(opts: { offerId?: string | undefined; receiveAddress?: string | null | undefined } = {}): string {
  const url = new URL(SEEDS_MARKET_URL);
  url.searchParams.set("asset", "TSD");
  if (opts.offerId && OFFER_ID.test(opts.offerId)) url.searchParams.set("offer", opts.offerId);
  if (opts.receiveAddress && TSD_ADDRESS.test(opts.receiveAddress)) {
    url.searchParams.set("to", opts.receiveAddress);
    url.searchParams.set("app", SEEDS_APP_KEY);
  }
  return url.toString();
}
