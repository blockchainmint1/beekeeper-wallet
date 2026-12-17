/**
 * "Find my NectarPay sales": asks NectarPay how far its paid sales reach on
 * each network, proves the answer against this wallet's own keys, and makes
 * every balance check look at least that far. Shown under Linked apps once a
 * NectarPay store is linked, and for as long as saved markers exist (so they
 * can still be reset after unlinking).
 */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, SearchCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/lib/txc/wallet-context";
import {
  MAX_SALE_ADDRESSES,
  SALE_FLOORS_EVENT,
  clearSaleFloors,
  readSaleFloors,
  saveSaleFloors,
} from "@/lib/nectar/sale-floors";
import {
  SalesNotOfferedError,
  checkSales,
  fetchNectarSales,
  walletSaleDerivers,
  type SaleCheck,
  type SaleCheckRow,
} from "@/lib/nectar/sales";

const CHAIN_NAMES: Record<string, string> = {
  EVM: "Ethereum, Base and BNB",
  BTC: "Bitcoin",
  LTC: "Litecoin",
  DOGE: "Dogecoin",
  TXC: "TEXITcoin",
  ISK: "ISK",
  TRX: "Tron",
  SOL: "Solana",
  ZCU: "Zero Chill",
};

function rowText(r: SaleCheckRow): string {
  const name = CHAIN_NAMES[r.chain] ?? r.chain;
  const sales = `${r.paidCount.toLocaleString()} paid ${r.paidCount === 1 ? "sale" : "sales"}`;
  switch (r.status) {
    case "none":
      return `${name}: no paid sales yet.`;
    case "covered":
      return `${name}: ${sales}, furthest on address #${r.highestIndex}. BeeKeeper checks that far.`;
    case "capped":
      return `${name}: ${sales}, furthest on address #${r.highestIndex}. BeeKeeper checks the first ${MAX_SALE_ADDRESSES} addresses only — sales past that are not shown here yet.`;
    case "unsupported":
      return `${name}: ${sales}, some on addresses BeeKeeper doesn't check on this network yet.`;
    case "mismatch":
      return `${name}: NectarPay's record doesn't match this wallet, so it was ignored.`;
  }
}

export function NectarSalesCheck({ linked }: { linked: boolean }) {
  const { unlocked, root } = useWallet();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notOffered, setNotOffered] = useState(false);
  const [result, setResult] = useState<SaleCheck | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const [hasMarkers, setHasMarkers] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [wasReset, setWasReset] = useState(false);

  useEffect(() => {
    const sync = () => {
      const store = readSaleFloors();
      setLastChecked(store?.checkedAt ?? null);
      setHasMarkers(!!store && Object.keys(store.chains).length > 0);
    };
    sync();
    window.addEventListener(SALE_FLOORS_EVENT, sync);
    return () => window.removeEventListener(SALE_FLOORS_EVENT, sync);
  }, [unlocked]);

  if (!unlocked?.mnemonic || !root) return null;
  if (!linked && !hasMarkers && !wasReset) return null;

  function reset() {
    clearSaleFloors();
    setConfirmReset(false);
    setResult(null);
    setWasReset(true);
    // Balances were read with the wider search; read them again.
    void qc.invalidateQueries();
  }

  async function run() {
    if (!unlocked?.mnemonic || !root) return;
    setBusy(true);
    setError(null);
    setNotOffered(false);
    setUnlinked(false);
    setResult(null);
    setWasReset(false);
    setConfirmReset(false);
    try {
      const reply = await fetchNectarSales({
        mnemonic: unlocked.mnemonic,
        passphrase: unlocked.passphrase ?? "",
      });
      if (!reply.linked) {
        setUnlinked(true);
        return;
      }
      const check = checkSales(reply, walletSaleDerivers(root));
      saveSaleFloors(check.floors);
      setResult(check);
      setLastChecked(readSaleFloors()?.checkedAt ?? null);
      // Balances were read with the old look-ahead; read them again.
      void qc.invalidateQueries();
    } catch (e) {
      if (e instanceof SalesNotOfferedError) setNotOffered(true);
      else setError(e instanceof Error ? e.message : "The sale check failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-md border px-3 py-2 space-y-2" data-testid="nectar-sales-check">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <div className="text-sm font-medium">Find my NectarPay sales</div>
          <div className="text-xs text-muted-foreground">
            Asks NectarPay where your sales were paid, so no payment sits on an address this
            wallet isn't checking.
          </div>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" disabled={busy} onClick={() => void run()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />}
          <span className="ml-1.5">Check</span>
        </Button>
      </div>

      {result && (
        <div className="space-y-1.5">
          <p className="flex items-start gap-1.5 text-xs font-medium">
            {result.allCovered ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            ) : (
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
            )}
            <span>
              {result.totalPaid === 0
                ? "NectarPay has no paid sales on record for this wallet yet."
                : result.allCovered
                  ? `All ${result.totalPaid.toLocaleString()} NectarPay sales were paid to addresses this wallet checks.`
                  : `NectarPay has ${result.totalPaid.toLocaleString()} paid sales on record. Some need a closer look:`}
            </span>
          </p>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {result.rows
              .filter((r) => r.status !== "none")
              .map((r) => (
                <li key={r.chain}>{rowText(r)}</li>
              ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            Balances always come from the networks themselves. If you have already moved or cashed
            out a sale, it won't show as a balance.
          </p>
        </div>
      )}
      {unlinked && (
        <p className="text-xs text-muted-foreground">
          NectarPay doesn't have this wallet linked to a store.
        </p>
      )}
      {notOffered && (
        <p className="text-xs text-muted-foreground">
          NectarPay can't answer this yet. Nothing changed — BeeKeeper keeps checking the usual
          addresses.
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      {wasReset && (
        <p className="text-xs text-muted-foreground" data-testid="nectar-sales-reset-done">
          Saved sale markers were forgotten. BeeKeeper is back to checking the usual addresses — tap
          Check to find your NectarPay sales again.
        </p>
      )}
      {hasMarkers && !confirmReset && (
        <button
          type="button"
          className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() => setConfirmReset(true)}
        >
          Forget saved sale markers
        </button>
      )}
      {hasMarkers && confirmReset && (
        <div className="space-y-1.5 rounded-md border border-dashed px-2.5 py-2">
          <p className="text-xs text-muted-foreground">
            BeeKeeper will go back to checking only the usual addresses. A sale paid to a later
            address may stop showing until you tap Check again. No money moves.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" onClick={reset}>
              Forget markers
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
              Keep them
            </Button>
          </div>
        </div>
      )}
      {!result && lastChecked && (
        <p className="text-[11px] text-muted-foreground">
          Last checked {new Date(lastChecked).toLocaleString()}.
        </p>
      )}
    </div>
  );
}
