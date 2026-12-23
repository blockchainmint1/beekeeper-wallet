import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listSeedsTsdOffers } from "@/lib/seeds/offers.functions";
import type { SeedsOffer } from "@/lib/seeds/offers";
import { seedsBuyUrl } from "@/lib/seeds/buy-link";

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/**
 * TSD for sale by people on Seeds. Display and links only: the trade happens on
 * Seeds, and this wallet's receiving address is shared only when a Seeds button
 * is tapped. `address` is the unlocked wallet's own TSD (legacy T…) address.
 */
export function SeedsSellersPanel({ address }: { address: string | null }) {
  const [requested, setRequested] = useState(false);
  if (!requested) {
    return (
      <Button variant="outline" size="lg" className="w-full" onClick={() => setRequested(true)}>
        <Users /> Buy TSD from a person
      </Button>
    );
  }
  return <SeedsSellers address={address} />;
}

function SeedsSellers({ address }: { address: string | null }) {
  const fetchOffers = useServerFn(listSeedsTsdOffers);
  const offers = useQuery({
    queryKey: ["seeds-tsd-offers"],
    queryFn: () => fetchOffers(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  // When the list can't be read, say nothing about it: the button to Seeds becomes the main action.
  const rows = offers.data?.status === "ok" ? offers.data.offers : [];
  const listed = rows.length > 0;

  return (
    <section aria-label="Buy TSD from a person" className="space-y-3 rounded-md border border-border p-3 text-sm">
      <p className="font-medium">Buy TSD from a person</p>
      <p className="text-xs text-muted-foreground">
        Sellers on Seeds, part of the honest.money ecosystem, take payments such as Zelle, Venmo, Cash App or bank transfer.
        The trade happens on Seeds and needs a Seeds sign-in.
      </p>

      {address ? (
        <div className="rounded-md bg-muted/50 p-2">
          <p className="text-xs text-muted-foreground">TSD goes to</p>
          <p data-testid="seeds-receive-address" className="break-all font-mono text-xs text-foreground">{address}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Tapping a Seeds button shares this address with Seeds so the TSD comes straight to this wallet. Before you pay,
            check that Seeds shows &ldquo;Coins go to&rdquo; this same address.
          </p>
        </div>
      ) : (
        <p className="rounded-md border border-primary/40 bg-primary/5 p-2 text-xs">
          Unlock your wallet first, so Seeds knows where to send your TSD.
        </p>
      )}

      {offers.isPending && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading sellers…
        </p>
      )}
      {offers.data?.status === "ok" && !listed && (
        <p className="rounded-md bg-muted/50 p-2">Nobody is selling TSD on Seeds at the moment. Check back soon, or use your USDC address above.</p>
      )}
      {listed && (
        <ul className="space-y-2">
          {rows.map((o) => <SellerRow key={o.id} offer={o} receiveAddress={address} />)}
        </ul>
      )}

      {address && (
        <Button asChild variant={listed || offers.isPending ? "secondary" : "default"} className="w-full">
          <a href={seedsBuyUrl({ receiveAddress: address })} target="_blank" rel="noopener noreferrer">
            {listed ? "Open the Seeds marketplace" : "See TSD sellers on Seeds"} <ExternalLink />
          </a>
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        Only pay a seller inside the Seeds trade room. BeeKeeper never asks you to pay anyone.
      </p>
    </section>
  );
}

function SellerRow({ offer, receiveAddress }: { offer: SeedsOffer; receiveAddress: string | null }) {
  return (
    <li className="space-y-2 rounded-md border border-border p-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <a href={offer.sellerUrl} target="_blank" rel="noopener noreferrer" className="block truncate font-medium underline-offset-2 hover:underline">
            {offer.seller.handle}
          </a>
          <p className="text-xs text-muted-foreground">
            {/* Seeds asks apps to mark only recent desk activity: "online: false" means no recent activity, not "offline", so no label. */}
            {offer.seller.online && <span className="text-primary">✓ Online · </span>}
            {offer.seller.trades} trades · score {Math.round(offer.seller.score)}
          </p>
        </div>
        <p className="shrink-0 font-mono">
          {money(offer.price)} <span className="text-xs text-muted-foreground">/ TSD</span>
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        {money(offer.minFiat)} to {money(offer.maxFiat)}
        {offer.feePct > 0 ? ` · ${offer.feePct}% fee` : ""}
        {offer.methods.length ? ` · ${offer.methods.join(", ")}` : ""}
      </p>
      {receiveAddress && (
        <Button asChild className="w-full">
          <a href={seedsBuyUrl({ offerId: offer.id, receiveAddress })} target="_blank" rel="noopener noreferrer">
            Buy on Seeds <ExternalLink />
          </a>
        </Button>
      )}
    </li>
  );
}
