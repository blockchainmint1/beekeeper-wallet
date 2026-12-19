/**
 * React context holding the currently-unlocked TEXITcoin wallet.
 * The BIP32 root is rebuilt from the mnemonic on unlock. The unlocked
 * payload is kept in memory only (session-cache.ts), with a 5-minute
 * inactivity timeout: a page reload always lands on the unlock screen.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { BIP32Interface } from "bip32";
import { rootFromSeed, seedFromMnemonic } from "./wallet";
import {
  deleteWallet,
  getActiveProfileId,
  listWalletProfiles,
  renameStoredWallet,
  setStoredKind,
  unlockProfile,
  unlockWallet,
  type UnlockedWallet,
  type WalletProfileSummary,
} from "./storage";
import { PROFILES_CHANGED_EVENT } from "@/lib/profiles";
import type { DerivationKind } from "./network";
import {
  AUTO_LOCK_MS,
  clearSession,
  getSessionPassword,
  loadSession,
  saveSession,
  touchSession,
} from "./session-cache";
import { awayLockDue, lockHeld } from "@/lib/security/lock-hold";
import { clearSpendGuard, noteAbsence, requireSpendPassword } from "@/lib/security/spend-guard";
import { clearWalletTraces } from "@/lib/query-persist";


interface WalletContextValue {
  unlocked: UnlockedWallet | null;
  root: BIP32Interface | null;
  /** Mnemonic-derived seed kept only while the wallet is unlocked. */
  seed: Uint8Array | null;
  unlock: (password: string) => Promise<boolean>;
  lock: () => void;
  forget: () => void;
  loadFromMemory: (w: UnlockedWallet) => Promise<void>;
  rename: (label: string) => void;
  /** Switch the primary derivation branch (all paths stay scanned). */
  setKind: (kind: DerivationKind) => void;
  /** All wallet profiles (vaults) stored on this device. */
  profiles: WalletProfileSummary[];
  /** Id of the profile currently loaded. */
  activeProfileId: string;
  /**
   * Switch to another profile. Uses the shared session password; pass one
   * explicitly when the session has expired. Returns false if it can't unlock.
   */
  switchProfile: (id: string, password?: string) => Promise<boolean>;
  /** True while a session password is cached (switching won't re-prompt). */
  canSwitchSilently: boolean;
  /** Re-read the profile list from storage. */
  refreshProfiles: () => void;
}

const Ctx = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<UnlockedWallet | null>(null);
  const [root, setRoot] = useState<BIP32Interface | null>(null);
  const [seed, setSeed] = useState<Uint8Array | null>(null);
  const autoLockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [profiles, setProfiles] = useState<WalletProfileSummary[]>([]);
  const [activeProfile, setActiveProfile] = useState<string>("default");

  const refreshProfiles = useCallback(() => {
    setProfiles(listWalletProfiles());
    setActiveProfile(getActiveProfileId());
  }, []);

  useEffect(() => {
    refreshProfiles();
    const h = () => refreshProfiles();
    window.addEventListener(PROFILES_CHANGED_EVENT, h);
    return () => window.removeEventListener(PROFILES_CHANGED_EVENT, h);
  }, [refreshProfiles]);

  const loadFromMemory = useCallback(async (w: UnlockedWallet) => {
    // A seed wallet's primary TXC branch is always the registered SLIP-0044
    // legacy-address path. Older encrypted envelopes and cached sessions can
    // still carry the old app's bip44-legacy metadata, which made Settings
    // report m/44'/0'/0' until the user happened to open Receive. Normalize
    // during every load so receive addresses and transaction change are
    // correct immediately, while background scanning continues to cover all
    // historical paths.
    const loadedWallet =
      w.mode !== "keyonly" && w.kind !== "bip44" ? { ...w, kind: "bip44" as const } : w;
    if (loadedWallet !== w) setStoredKind("bip44");

    // Key-only wallets have no mnemonic. Their BIP32 "root" is derived from a
    // random anchor and is used only as the wrapping key for imported WIFs —
    // no addresses are ever derived from it.
    let nextRoot;
    let nextSeed: Uint8Array | null = null;
    if (loadedWallet.mode === "keyonly") {
      const bin = atob(loadedWallet.anchor ?? "");
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      nextRoot = rootFromSeed(bytes);
    } else {
      nextSeed = await seedFromMnemonic(loadedWallet.mnemonic, loadedWallet.passphrase);
      nextRoot = rootFromSeed(nextSeed);
    }
    flushSync(() => {
      setRoot(nextRoot);
      setSeed(nextSeed);
      setUnlocked(loadedWallet);
    });
    await saveSession(loadedWallet);
    refreshProfiles();
  }, [refreshProfiles]);


  const unlock = useCallback(
    async (password: string) => {
      const w = await unlockWallet(password);
      if (!w) return false;
      await loadFromMemory(w);
      // Keep the password for the life of the session so switching vaults
      // doesn't re-prompt (one password unlocks them all).
      await saveSession(w, password);
      return true;
    },
    [loadFromMemory],
  );

  const switchProfile = useCallback(
    async (id: string, password?: string) => {
      const pw = password ?? getSessionPassword();
      if (!pw) return false;
      const w = await unlockProfile(id, pw);
      if (!w) return false;
      await loadFromMemory(w);
      await saveSession(w, pw);
      refreshProfiles();
      return true;
    },
    [loadFromMemory, refreshProfiles],
  );

  const clearSensitiveSeed = useCallback(() => {
    setSeed((previous) => {
      previous?.fill(0);
      return null;
    });
  }, []);

  const lock = useCallback(() => {
    clearSession();
    clearSpendGuard();
    setUnlocked(null);
    setRoot(null);
    clearSensitiveSeed();
  }, [clearSensitiveSeed]);

  const forget = useCallback(() => {
    deleteWallet();
    clearSession();
    clearSpendGuard();
    clearWalletTraces();
    setUnlocked(null);
    setRoot(null);
    clearSensitiveSeed();
    refreshProfiles();
  }, [refreshProfiles]);


  const rename = useCallback((label: string) => {
    renameStoredWallet(label);
    setProfiles(listWalletProfiles());
    setUnlocked((prev) => {
      if (!prev) return prev;
      const next = { ...prev, label };
      void saveSession(next);
      return next;
    });
  }, []);

  const setKind = useCallback((kind: DerivationKind) => {
    setStoredKind(kind);
    setUnlocked((prev) => {
      if (!prev) return prev;
      const next = { ...prev, kind };
      void saveSession(next);
      return next;
    });
  }, []);

  // Restore from the in-memory session on mount. Nothing is written to storage,
  // so a page reload finds nothing here and stays locked. Keep it that way.
  useEffect(() => {
    let cancelled = false;
    void loadSession().then((cached) => {
      if (!cancelled && cached) void loadFromMemory(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [loadFromMemory]);

  // Sliding auto-lock on activity + immediate lock on backgrounding.
  useEffect(() => {
    if (!unlocked) return;

    const scheduleLock = () => {
      if (autoLockTimer.current) clearTimeout(autoLockTimer.current);
      autoLockTimer.current = setTimeout(() => {
        // The bank form is open: taps inside it can't be seen from here, so
        // wait (the hold ends by itself) instead of closing the form. The idle
        // time that would have locked the wallet owes the password before sends.
        if (lockHeld()) {
          requireSpendPassword();
          scheduleLock();
        } else lock();
      }, AUTO_LOCK_MS);
    };
    const onActivity = () => {
      touchSession();
      scheduleLock();
    };
    // Backgrounding the app must LOCK, not extend the session. A short
    // grace window prevents an accidental home-swipe from wiping state; while
    // the bank form is open the window is longer (src/lib/security/lock-hold.ts)
    // so fetching a bank's text code doesn't close the form.
    let hiddenAt: number | null = null;
    let bgTimer: ReturnType<typeof setInterval> | null = null;
    const cancelBackgroundLock = () => {
      hiddenAt = null;
      if (bgTimer) {
        clearInterval(bgTimer);
        bgTimer = null;
      }
    };
    const armBackgroundLock = () => {
      if (hiddenAt === null) hiddenAt = Date.now();
      if (bgTimer) return;
      // Re-checked on a short tick so a hold that ends while off screen
      // falls back to the ordinary limit straight away.
      bgTimer = setInterval(() => {
        if (hiddenAt !== null && awayLockDue(hiddenAt)) lock();
      }, 5_000);
    };
    // Coming back on screen, from either the browser or the native app: timers
    // can be frozen while away, so the time away is checked here every time,
    // hold or no hold. Too long away locks; only a short absence counts as activity.
    // A return that stays unlocked after more than the ordinary 15 seconds (the
    // bank form was open) owes the password before money moves (spend-guard.ts).
    const onReturn = () => {
      const awayMs = hiddenAt === null ? null : Date.now() - hiddenAt;
      const overstayed = hiddenAt !== null && awayLockDue(hiddenAt);
      cancelBackgroundLock();
      if (overstayed) lock();
      else if (awayMs !== null) noteAbsence(awayMs);
      if (!overstayed) onActivity();
    };
    const onVisibility = () => {
      if (document.hidden) armBackgroundLock();
      else onReturn();
    };

    scheduleLock();
    const activityEvents = ["pointerdown", "keydown", "touchstart"] as const;
    for (const ev of activityEvents) window.addEventListener(ev, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    // Native app-lifecycle: iOS WKWebView often does not fire visibilitychange
    // when backgrounded under memory pressure, so listen to the Capacitor
    // App plugin directly.
    let removeAppListener: (() => void) | null = null;
    void (async () => {
      try {
        const { isNative } = await import("@/lib/native/platform");
        if (!isNative()) return;
        const { App } = await import("@capacitor/app");
        const sub = await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) {
            onReturn();
          } else {
            armBackgroundLock();
          }
        });
        removeAppListener = () => {
          sub.remove().catch(() => {});
        };
      } catch {
        /* plugin not present on web */
      }
    })();

    return () => {
      for (const ev of activityEvents) window.removeEventListener(ev, onActivity);
      document.removeEventListener("visibilitychange", onVisibility);
      if (autoLockTimer.current) clearTimeout(autoLockTimer.current);
      cancelBackgroundLock();
      removeAppListener?.();
    };
  }, [unlocked, lock]);


  const value = useMemo<WalletContextValue>(
    () => ({
      unlocked,
      root,
      seed,
      unlock,
      lock,
      forget,
      loadFromMemory,
      rename,
      setKind,
      profiles,
      activeProfileId: activeProfile,
      switchProfile,
      canSwitchSilently: !!unlocked,
      refreshProfiles,
    }),
    [
      unlocked,
      root,
      seed,
      unlock,
      lock,
      forget,
      loadFromMemory,
      rename,
      setKind,
      profiles,
      activeProfile,
      switchProfile,
      refreshProfiles,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used within WalletProvider");
  return v;
}

