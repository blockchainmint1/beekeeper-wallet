import { describe, expect, it } from "vitest";
import { MAX_SHOWN_OFFERS, parseSeedsOffers } from "./offers";
import { seedsBuyUrl } from "./buy-link";

const offer = (over: Record<string, unknown> = {}) => ({
  id: "0b6f1c7e-1111-4222-8333-444455556666", asset: "TSD", side: "sell", currency: "USD", price: 1.01, feePct: 1, minFiat: 20, maxFiat: 500,
  methods: ["Zelle", "Cash in person"],
  seller: { handle: "green_thumb", online: true, trades: 12, score: 91 },
  ...over,
});
const address = "TtPq1FmqHKduk2qDtk67v62KT1itPfjvQo";

describe("Seeds TSD offers", () => {
  it("shows a well-formed TSD sell offer with a link to the seller on Seeds", () => {
    const [o] = parseSeedsOffers({ offers: [offer()] });
    expect(o?.price).toBe(1.01);
    expect(o?.sellerUrl).toBe("https://seeds.honest.money/p2p/seller/green_thumb");
  });

  it("drops other coins, buy ads, other currencies, bad handles, bad ids and impossible limits", () => {
    const shown = parseSeedsOffers({
      offers: [
        offer({ asset: "BTC" }),
        offer({ side: "buy" }),
        offer({ seller: { handle: "../evil?x=1", online: true, trades: 1, score: 50 } }),
        offer({ minFiat: 600 }),
        offer({ price: -1 }),
        offer({ currency: "EUR" }),
        offer({ currency: undefined }),
        offer({ id: "x&to=evil" }),
        "junk",
      ],
    });
    expect(shown).toEqual([]);
  });

  it("lists the cheapest first and caps the list", () => {
    const many = Array.from({ length: 60 }, (_, i) => offer({ id: `0b6f1c7e-1111-4222-8333-4444555566${String(i).padStart(2, "0")}`, price: 1 + (60 - i) / 100 }));
    const shown = parseSeedsOffers({ offers: many });
    expect(shown).toHaveLength(MAX_SHOWN_OFFERS);
    expect(shown[0]?.price).toBeCloseTo(1.01);
  });

  it("refuses a reply that is not an offers list", () => {
    expect(() => parseSeedsOffers({ error: "nope" })).toThrow();
    expect(() => parseSeedsOffers("<html>")).toThrow();
  });
});

describe("Seeds buy link", () => {
  it("opens the TSD list on Seeds with this wallet's receiving address and the chosen ad", () => {
    const url = new URL(seedsBuyUrl({ offerId: "0b6f1c7e-1111-4222-8333-444455556666", receiveAddress: address }));
    expect(url.origin + url.pathname).toBe("https://seeds.honest.money/p2p");
    expect(url.searchParams.get("asset")).toBe("TSD");
    expect(url.searchParams.get("offer")).toBe("0b6f1c7e-1111-4222-8333-444455556666");
    expect(url.searchParams.get("to")).toBe(address);
    expect(url.searchParams.get("app")).toBe("beekeeper");
  });

  it("sends no address when the wallet is locked or the address cannot receive TSD", () => {
    for (const bad of [null, undefined, "", "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "txc1qw508d6qejxtdg4y5r3zarvary0c5xw7k3l7qz", `${address}&to=evil`]) {
      const url = new URL(seedsBuyUrl({ receiveAddress: bad }));
      expect(url.searchParams.has("to")).toBe(false);
      expect(url.searchParams.has("app")).toBe(false);
      expect(url.searchParams.get("asset")).toBe("TSD");
    }
  });

  it("drops an ad id that could change the link", () => {
    const url = new URL(seedsBuyUrl({ offerId: "x&to=evil", receiveAddress: address }));
    expect(url.searchParams.has("offer")).toBe(false);
    expect(url.searchParams.getAll("to")).toEqual([address]);
  });
});
