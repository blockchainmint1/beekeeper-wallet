import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { setSpendPrompter } from "@/lib/security/spend-guard";
import { unlockWallet } from "@/lib/txc/storage";
import { useWallet } from "@/lib/txc/wallet-context";

/** Wrong passwords allowed before the wallet locks itself. */
const MAX_TRIES = 5;

/**
 * The password box shown before money moves when the wallet has been off
 * screen, or idle, with the bank form open (src/lib/security/spend-guard.ts).
 */
export function SpendPasswordPrompt() {
  const { unlocked, lock } = useWallet();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  const tries = useRef(0);

  const finish = (ok: boolean) => {
    answer.current?.(ok);
    answer.current = null;
    setOpen(false);
    setPassword("");
    setError(null);
    setBusy(false);
  };

  useEffect(() => {
    if (!unlocked) return;
    // Counted per unlocked session, not per box: cancelling and asking again
    // must not hand out five fresh tries.
    tries.current = 0;
    const remove = setSpendPrompter(
      () =>
        new Promise<boolean>((resolve) => {
          answer.current?.(false);
          answer.current = resolve;
          setOpen(true);
        }),
    );
    return () => {
      remove();
      answer.current?.(false);
      answer.current = null;
      setOpen(false);
    };
  }, [unlocked]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    const ok = (await unlockWallet(password).catch(() => null)) !== null;
    if (ok) return finish(true);
    tries.current += 1;
    if (tries.current >= MAX_TRIES) {
      finish(false);
      lock();
      return;
    }
    setBusy(false);
    setPassword("");
    setError("That password isn't right. Try again.");
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : finish(false))}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4" /> Enter your password
          </DialogTitle>
          <DialogDescription>
            This wallet was left alone for a while. To keep your money safe, enter your password once to continue.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void onSubmit(e)} className="space-y-3">
          <Input
            type="password"
            autoFocus
            autoComplete="current-password"
            aria-label="Wallet password"
            placeholder="Wallet password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => finish(false)}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={busy || !password}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
