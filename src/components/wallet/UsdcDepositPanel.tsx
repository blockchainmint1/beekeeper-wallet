/**
 * The wallet's own USDC landing address at TSD Bridge. One tap asks our server;
 * the wallet approves its own receiving address on this device (signed with the
 * holder key, the T… address that receives TSD); TSD Bridge creates the
 * address; nothing can be spent or authorised with that approval. Only a reply
 * our server validated, and that names this exact wallet, is ever shown.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/wallet/QrCode";
import { useWallet } from "@/lib/txc/wallet-context";
import { copyToClipboard } from "@/lib/clipboard";
import { signTopup, signWithHolderKey, topupWalletAddresses } from "@/lib/bridge/sign";
import { verifyMessage } from "@/lib/txc/message-sign";
import { receivingIssuedAt, receivingMessage } from "@/lib/usdc/receiving";
import {
  acceptDeposit,
  feeLabel,
  keepDeposit,
  keptDeposit,
  networksLabel,
  type UsdcDeposit,
} from "@/lib/usdc/deposit";
import { usdcDepositNonce, usdcDepositRegister } from "@/lib/usdc/deposit.functions";

/** `address` is the unlocked wallet's own TSD (legacy T…) address, or null while locked. */
export function UsdcDepositPanel({ address }: { address: string | null }) {
  const [requested, setRequested] = useState(false);
  if (!address) {
    return (
      <p className="rounded-md border border-primary/40 bg-primary/5 p-2 text-xs">
        Unlock your wallet to see your USDC address.
      </p>
    );
  }
  if (!requested) {
    return (
      <section
        aria-label="Send USDC, receive TSD"
        className="space-y-2 rounded-md border border-border p-3 text-sm"
      >
        <p className="font-medium">Send USDC, receive TSD</p>
        <p className="text-xs text-muted-foreground">
          Get a permanent USDC address for this wallet. USDC sent there on Base or Ethereum arrives
          here as TSD.
        </p>
        <Button variant="outline" size="lg" className="w-full" onClick={() => setRequested(true)}>
          <Wallet /> Get USDC address
        </Button>
      </section>
    );
  }
  return <UsdcDepositDetails address={address} />;
}

function UsdcDepositDetails({ address }: { address: string }) {
  const { root } = useWallet();
  const nonceFn = useServerFn(usdcDepositNonce);
  const registerFn = useServerFn(usdcDepositRegister);
  const [deposit, setDeposit] = useState<UsdcDeposit | null>(() => keptDeposit(address));
  const [note, setNote] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const running = useRef(false);

  const load = useCallback(async () => {
    // The signer must be the very wallet this panel is showing.
    if (!root || running.current || topupWalletAddresses(root).address !== address) return;
    running.current = true;
    setBusy(true);
    setNote(null);
    setOff(false);
    setPaused(false);
    try {
      const n = await nonceFn({ data: signTopup(root, "usdc-nonce") });
      if (n.status === "off") {
        setOff(true);
        return;
      }
      if (n.status === "blocked") {
        setPaused(n.paused);
        setNote(n.reason);
        return;
      }
      if (n.status === "ready") {
        const checked = acceptDeposit(n.deposit, address);
        if (!checked) {
          setNote("Couldn't verify your saved USDC details. Don't send funds.");
          return;
        }
        keepDeposit(checked);
        setDeposit(checked);
        return;
      }
      // Approve this wallet's own receiving address, dated from the server's clock.
      const issuedAt = receivingIssuedAt(n.now);
      const message = receivingMessage(address, n.nonce, issuedAt);
      const approval = signWithHolderKey(root, message);
      if (approval.address !== address || !verifyMessage(address, message, approval.signature)) {
        setNote("This wallet couldn't approve its own receiving address.");
        return;
      }
      const r = await registerFn({
        data: {
          ...signTopup(root, "usdc-register"),
          nonce: n.nonce,
          issuedAt,
          approval: approval.signature,
        },
      });
      if (r.status === "off") {
        setOff(true);
        return;
      }
      if (r.status === "blocked") {
        setPaused(r.paused);
        setNote(r.reason);
        return;
      }
      const checked = acceptDeposit(r.deposit, address);
      if (!checked) {
        setNote(
          "TSD Bridge sent details we couldn't verify. Don't send funds until it's confirmed.",
        );
        return;
      }
      keepDeposit(checked);
      setDeposit(checked);
    } catch (e) {
      console.warn("[usdc deposit] request failed", e instanceof Error ? e.name : "");
      setNote("Couldn't get your address right now. Try again.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [root, address, nonceFn, registerFn]);

  useEffect(() => {
    const saved = keptDeposit(address);
    setDeposit(saved);
    if (!saved) void load();
  }, [address, load]);

  const shown = deposit && deposit.destination === address ? deposit : null;

  if (!shown && off) {
    return (
      <p
        role="status"
        data-testid="usdc-deposit-off"
        className="rounded-md border border-border p-3 text-sm text-muted-foreground"
      >
        USDC address top-ups are being switched on. Nothing to send yet. Buy TSD from a person
        below, or check back soon.
      </p>
    );
  }

  if (!shown && paused) {
    return (
      <div
        role="alert"
        data-testid="usdc-deposit-paused"
        className="space-y-1 rounded-md border-2 border-destructive/60 p-3 text-sm"
      >
        <p className="font-semibold text-destructive">
          {note ?? "USDC top-ups are paused for this wallet. Don't send funds."}
        </p>
        <p className="text-muted-foreground">
          No address is shown while this is paused. Buy TSD from a person below, or check back
          later.
        </p>
      </div>
    );
  }

  if (!shown) {
    return (
      <div
        className="space-y-3 rounded-md border border-border p-3 text-sm"
        data-testid="usdc-deposit-pending"
      >
        {busy && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Getting your USDC address…
          </p>
        )}
        {note && (
          <p role="alert" className="break-words text-destructive">
            {note}
          </p>
        )}
        {!busy && (
          <>
            <p className="text-muted-foreground">
              No address is shown, so don't send anything yet.
            </p>
            <Button variant="outline" className="w-full" onClick={() => void load()}>
              Try again
            </Button>
          </>
        )}
      </div>
    );
  }

  const networks = networksLabel(shown.rails);
  return (
    <section
      aria-labelledby="usdc-deposit-title"
      className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"
    >
      <p id="usdc-deposit-title" className="font-medium">
        Send your USDC on {networks} to this address
      </p>
      <p
        data-testid="usdc-deposit-address"
        className="break-all rounded-md bg-background/60 p-2 font-mono text-sm text-foreground"
      >
        {shown.depositAddress}
      </p>
      <Button
        size="lg"
        className="w-full"
        onClick={async () => {
          if (await copyToClipboard(shown.depositAddress, { autoClearMs: 120_000 })) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }
        }}
      >
        {copied ? <Check /> : <Copy />} Copy address
      </Button>
      <div className="flex justify-center">
        <QrCode value={shown.depositAddress} size={168} />
      </div>
      <p>
        It arrives in this wallet as TSD. This is your permanent USDC receiving address for this
        wallet.
      </p>
      <p className="text-xs text-muted-foreground">
        Checked with TSD in the last day: minimum ${shown.minUsd} · maximum $
        {shown.maxUsd.toLocaleString("en-US")} · {feeLabel(shown.feeBps)}
      </p>
      <p className="text-xs text-destructive">
        <strong>USDC only, on {networks} only.</strong> Other coins or networks may not be
        recoverable.
      </p>
      <p className="break-all text-xs text-muted-foreground">TSD goes to: {shown.destination}</p>
    </section>
  );
}
