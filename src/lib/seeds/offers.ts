// TSD for sale on the Seeds peer-to-peer marketplace. Display only: BeeKeeper
// never trades here; buying happens on Seeds. Everything Seeds sends is checked
// before it is shown, and anything unexpected is dropped rather than guessed.
import { z } from "zod";

export const SEEDS_ORIGIN = "https://seeds.honest.money";
export const SEEDS_MARKET_URL = `${SEEDS_ORIGIN}/p2p`;
export const SEEDS_OFFERS_URL = `${SEEDS_ORIGIN}/api/public/v1/p2p/offers?asset=TSD&side=sell`;
export const MAX_SHOWN_OFFERS = 25;

/** Seeds ad ids are UUIDs; Seeds drops any other shape from a buy link, so it is not shown here either. */
export const OFFER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[A-Za-z0-9_.-]{1,40}$/;
const text = z.string().trim().min(1).max(60);

const offerSchema = z.object({
  id: z.string().regex(OFFER_ID),
  asset: z.literal("TSD"),
  side: z.literal("sell"),
  // Prices are printed with a dollar sign, so an ad in any other currency is dropped, not shown as dollars.
  currency: z.literal("USD"),
  price: z.number().positive().max(100),
  feePct: z.number().min(0).max(50),
  minFiat: z.number().min(0).max(10_000_000),
  maxFiat: z.number().positive().max(10_000_000),
  methods: z.array(text).max(12),
  seller: z.object({
    handle: z.string().regex(HANDLE),
    online: z.boolean(),
    trades: z.number().int().min(0).max(10_000_000),
    score: z.number().min(0).max(100),
  }),
});

export type SeedsOffer = {
  id: string;
  price: number;
  feePct: number;
  minFiat: number;
  maxFiat: number;
  methods: string[];
  seller: { handle: string; online: boolean; trades: number; score: number };
  sellerUrl: string;
};

export type SeedsOffers = { status: "ok"; offers: SeedsOffer[] } | { status: "unavailable" };

/** Keeps only well-formed TSD sell offers a buyer can use, cheapest first. */
export function parseSeedsOffers(body: unknown): SeedsOffer[] {
  const list = z.object({ offers: z.array(z.unknown()).max(500) }).safeParse(body);
  if (!list.success) throw new Error("unexpected reply");
  const out: SeedsOffer[] = [];
  for (const raw of list.data.offers) {
    const o = offerSchema.safeParse(raw);
    if (!o.success || o.data.maxFiat < o.data.minFiat) continue;
    const { id, price, feePct, minFiat, maxFiat, methods, seller } = o.data;
    out.push({
      id, price, feePct, minFiat, maxFiat, methods, seller,
      sellerUrl: `${SEEDS_ORIGIN}/p2p/seller/${encodeURIComponent(seller.handle)}`,
    });
  }
  return out
    .sort((a, b) => a.price - b.price || Number(b.seller.online) - Number(a.seller.online) || b.seller.score - a.seller.score)
    .slice(0, MAX_SHOWN_OFFERS);
}
