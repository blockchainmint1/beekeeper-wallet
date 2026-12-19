/**
 * First-time Cash out: set up the bank payout without leaving BeeKeeper.
 *
 * One big button opens VectorPay's own form (details, email code, bank) in a
 * frame inside this window. When VectorPay says the setup is finished, the
 * Cash out button appears. If VectorPay doesn't offer the in-wallet form, the
 * merchant gets plain steps, a button that opens VectorPay, and the code box.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { BIP32Interface } from "bip32";
import { Banknote, CheckCircle2, ExternalLink, Landmark, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cashoutCustomerId } from "@/lib/cashout/roundup";
import { signBankLookup } from "@/lib/cashout/sign-lookup";
import { holdLock } from "@/lib/security/lock-hold";
import {
  FRAME_MIN_HEIGHT,
  VECTORPAY_ACCOUNT_URL,
  checkSetupUrl,
  readSetupMessage,
} from "@/lib/vectorpay-embed";
import { finishVectorPaySetup, startVectorPaySetup } from "@/lib/vectorpay-link.functions";

export interface SetupResult {
  firstName: string | null;
  bank: { institution: string | null; mask: string; subtype: string | null } | null;
}

type Phase = "idle" | "starting" | "frame" | "manual";

/** How often to ask VectorPay whether the form is finished, and for how long. */
const POLL_MS = 6_000;
const POLL_LIMIT_MS = 30 * 60_000;
/** The form's "done" message may trigger at most one check in this long. */
const NUDGE_GAP_MS = 3_000;

export function CashoutSetup({
  root,
  linkedNoBank,
  readyUsd,
  forceCode,
  onLinked,
  onNeedsCode,
  children,
}: {
  root: BIP32Interface;
  /** VectorPay already knows this wallet, it just has no bank yet. */
  linkedNoBank: boolean;
  /** What the round-up found, or null while it is still looking. */
  readyUsd: number | null;
  /** Show the code box straight away (VectorPay asked for a code). */
  forceCode: boolean;
  onLinked: (result: SetupResult) => void;
  onNeedsCode: (detail: string) => void;
  /** The link-code box. */
  children: ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [height, setHeight] = useState(560);
  const [error, setError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const checking = useRef(false);
  const lastNudge = useRef(0);

  /** Ask VectorPay whether setup is finished. "owned" = this wallet is now the ID's owner, no bank yet. */
  const check = useCallback(async (): Promise<"linked" | "needs-code" | "owned" | "pending"> => {
    if (checking.current) return "pending";
    checking.current = true;
    try {
      const accountRef = await cashoutCustomerId(root);
      const reply = await finishVectorPaySetup({ data: { accountRef, ...(await signBankLookup(root, accountRef)) } });
      if (reply.ok && reply.needsConfirm) {
        setPhase("manual");
        onNeedsCode(reply.detail);
        return "needs-code";
      }
      if (reply.ok && reply.linked && reply.bank) {
        onLinked({ firstName: reply.firstName, bank: reply.bank });
        return "linked";
      }
      return reply.ok && reply.linked ? "owned" : "pending";
    } catch {
      return "pending"; // try again on the next tick
    } finally {
      checking.current = false;
    }
  }, [root, onLinked, onNeedsCode]);

  // While the form is open the wallet doesn't lock itself for a short trip
  // away (a bank's text code, a banking app) — that used to close the form.
  useEffect(() => {
    if (phase !== "frame") return;
    return holdLock();
  }, [phase]);

  // While the form is open: listen for VectorPay's "done" nudge and keep asking.
  useEffect(() => {
    if (phase !== "frame") return;
    const started = Date.now();
    const onMessage = (event: MessageEvent) => {
      const nudge = readSetupMessage(event.origin, event.data);
      if (!nudge) return;
      if (nudge.kind === "height") {
        setHeight(nudge.height);
        return;
      }
      const now = Date.now();
      if (now - lastNudge.current < NUDGE_GAP_MS) return;
      lastNudge.current = now;
      void check();
    };
    window.addEventListener("message", onMessage);
    const timer = window.setInterval(() => {
      if (Date.now() - started > POLL_LIMIT_MS) {
        setPhase("idle");
        setUrl(null);
        setError("That took a while, so the form was closed. Tap the button to pick up where you left off.");
        return;
      }
      void check();
    }, POLL_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(timer);
    };
  }, [phase, check]);

  async function start() {
    setError(null);
    setPhase("starting");
    try {
      const accountRef = await cashoutCustomerId(root);
      let reply = await startVectorPaySetup({ data: { accountRef, ...(await signBankLookup(root, accountRef)) } });
      if (reply.resume) {
        // This wallet's earlier form already made the link: finish it, then open the bank step if one is still missing.
        const outcome = await check();
        if (outcome === "linked" || outcome === "needs-code") return;
        if (outcome !== "owned") {
          setError("Couldn't pick up your setup just now. Try again in a minute.");
          setPhase("idle");
          return;
        }
        reply = await startVectorPaySetup({ data: { accountRef, ...(await signBankLookup(root, accountRef)) } });
      }
      if (reply.needsCode) {
        setPhase("manual");
        onNeedsCode(reply.detail);
        return;
      }
      const safe = reply.ok ? checkSetupUrl(reply.url) : null;
      if (safe) {
        setUrl(safe);
        setPhase("frame");
        return;
      }
      if (!reply.offered) {
        setPhase("manual");
        return;
      }
      setError(reply.detail);
      setPhase("idle");
    } catch {
      setError("Couldn't start the setup. Check your connection and try again.");
      setPhase("idle");
    }
  }

  const codeOpen = forceCode || showCode || phase === "manual";

  if (phase === "frame" && url) {
    return (
      <div className="space-y-3 text-sm text-muted-foreground">
        <iframe
          title="Set up your bank payout with VectorPay"
          src={url}
          className="w-full rounded-lg border border-border/60 bg-background"
          style={{ height, minHeight: FRAME_MIN_HEIGHT }}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
        />
        <p className="flex items-center justify-center gap-2 text-xs">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> This window moves on by itself when your bank is connected.
        </p>
        <p className="rounded-md bg-primary/5 p-2 text-center text-xs text-foreground">
          Need a code from your bank? Go get it — this screen keeps your place for 10 minutes. If you step away, we'll ask for your password before sending money.
        </p>
        <div className="flex items-center justify-between gap-3 text-xs">
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline">
            Form not showing? Open it in a new tab <ExternalLink className="h-3 w-3" />
          </a>
          <button type="button" className="text-primary underline" onClick={() => { setPhase("idle"); setUrl(null); }}>
            Back
          </button>
        </div>
        <p className="text-[11px] leading-relaxed">
          This form belongs to VectorPay. BeeKeeper never sees your name, email or bank login, and the form can&apos;t reach
          your wallet.{" "}
          <span className="font-medium text-foreground">
            BeeKeeper will never ask for your recovery words or password here.
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm text-muted-foreground">
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-center">
        <p className="text-xs font-medium uppercase">Ready to cash out</p>
        {readyUsd === null ? (
          <p className="mt-2 flex items-center justify-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Adding up your USDC, USDT and TSD…
          </p>
        ) : (
          <p className="mt-1 text-4xl font-semibold text-foreground">${readyUsd.toFixed(2)}</p>
        )}
        <p className="mt-1 text-xs">
          No service fee · in your bank in 1–3 business days
        </p>
      </div>

      {phase !== "manual" ? (
        <>
          <ol className="space-y-2">
            {[
              { icon: UserRound, title: "Your details", sub: "Name, email and address — asked once.", skip: linkedNoBank },
              { icon: Landmark, title: "Connect your bank", sub: "Sign in to your bank to pick the account." },
              { icon: Banknote, title: "Cash out", sub: "One tap sends everything and pays your bank." },
            ].map((row, i) => (
              <li key={row.title} className="flex items-center gap-3 rounded-md border border-border/60 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  {row.skip ? <CheckCircle2 className="h-4 w-4" /> : <row.icon className="h-4 w-4" />}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">
                    {i + 1}. {row.title}
                    {row.skip ? " — done" : ""}
                  </span>
                  <span className="block text-xs">{row.sub}</span>
                </span>
              </li>
            ))}
          </ol>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button size="lg" className="h-14 w-full text-base" disabled={phase === "starting"} onClick={() => void start()}>
            {phase === "starting" ? (
              <><Loader2 className="animate-spin" /> Opening…</>
            ) : (
              <><Landmark /> {linkedNoBank ? "Connect my bank" : "Set up my bank"}</>
            )}
          </Button>
          <p className="text-center text-xs">About 2 minutes, right here. You only do this once.</p>
        </>
      ) : (
        <div className="space-y-3 rounded-md border border-border/60 p-3">
          <p className="font-medium text-foreground">One-time setup at VectorPay</p>
          <p className="text-xs">VectorPay is the company that pays your bank. Setting up takes about 2 minutes:</p>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
            <li>Tap <span className="font-medium text-foreground">Open VectorPay</span> and sign in — it&apos;s free, no password.</li>
            <li>Add your details and connect your bank.</li>
            <li>
              Under <span className="font-medium text-foreground">Connect your wallet</span>, tap{" "}
              <span className="font-medium text-foreground">Show link code</span>.
            </li>
            <li>Come back here and type that code below.</li>
          </ol>
          <Button asChild size="lg" className="h-12 w-full">
            <a href={VECTORPAY_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">
              Open VectorPay <ExternalLink />
            </a>
          </Button>
        </div>
      )}

      {codeOpen ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-foreground">Your VectorPay link code</p>
          {children}
        </div>
      ) : (
        <button type="button" className="w-full text-center text-xs text-primary underline" onClick={() => setShowCode(true)}>
          I already have a VectorPay code
        </button>
      )}
    </div>
  );
}
