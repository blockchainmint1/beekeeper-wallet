import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyWebUpdate, checkForWebUpdate } from "@/lib/app-release";
import { isNative } from "@/lib/native/platform";

const RECHECK_MS = 5 * 60 * 1000;

/**
 * Slim notice at the top of the app when the server is shipping a newer build
 * than the one running in this tab or installed web app. Never reloads by
 * itself: a reload locks the wallet, so the person chooses when.
 */
export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // The store app carries its own bundle; a reload can't fetch a newer one.
    if (isNative()) return;
    let stopped = false;
    const check = () => {
      if (stopped || document.visibilityState !== "visible") return;
      void checkForWebUpdate().then((state) => {
        if (!stopped && state === "update") setReady(true);
      });
    };
    check();
    const timer = window.setInterval(check, RECHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  if (!ready) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-primary/30 bg-primary/15 px-3 py-2 text-xs"
    >
      <span>A new version is ready. Refreshing locks your wallet; you&apos;ll unlock it again.</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void applyWebUpdate();
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 py-1 font-medium text-primary-foreground disabled:opacity-60"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
        Refresh
      </button>
    </div>
  );
}
