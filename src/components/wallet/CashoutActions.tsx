/**
 * Cash out to a bank account, in two parts:
 *
 *   Part 1 (here)      total up every stable balance the merchant wants to cash
 *                      out, then send each one to the cash-out deposit address,
 *                      one authorised transfer at a time.
 *   Part 2 (VectorPay) identity verification, bank linking through Plaid and
 *                      the dollar payout.
 *
 * The order is created with VectorPay before any coins move, then confirmed
 * with the txids for what actually went out — a partial run is still valid.
 *
 * Default is one tap: "Cash out $X" picks everything sendable (biggest first,
 * up to the order maximum), creates the order and sends every line in a row.
 * "Choose what to cash out" opens the step-by-step picker instead.
 *
 * There is no service fee on a BeeKeeper cash-out; network fees are separate.
 *
 * TSD is one line per address that holds it (src/lib/cashout/tsd-lines.ts):
 * the amount shown, the proof signer and the send all use that one address.
 */
import { spendAllowed } from "@/lib/security/spend-guard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ExternalLink,
  Landmark,
  Loader2,
  Send,
  Wallet,
  X,
} from "lucide-react";
import { formatEther, type Address } from "viem";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useExchangeFeaturesAllowed } from "@/lib/native/capabilities";
import { getTxcTokenBalancesPerAddress } from "@/lib/txc/tokens.functions";
import { fundOmniGas, kindFromPath, sendOmniToken } from "@/lib/txc/omni-send";
import { planOmniGas, type GasLine, type GasUtxo } from "@/lib/txc/omni-gas";
import type { UtxoInput } from "@/lib/txc/wallet";
import { formatTxc } from "@/lib/txc/units";
import { explorerTxUrl, getFeeEstimates } from "@/lib/txc/mempool";
import { signBankLookup, signOrderOwner } from "@/lib/cashout/sign-lookup";
import { EVM_CHAINS } from "@/lib/chains/evm";
import { useWallet } from "@/lib/txc/wallet-context";
import { listLinks } from "@/lib/nectar/link";
import {
  ensureGas,
  ROUNDUP_CHAINS,
  scanEvmCashable,
  sendCashRow,
  signEvmProof,
  signTsdProof,
  cashoutCustomerId,
  type EvmCashRow,
  type TransferProof,
} from "@/lib/cashout/roundup";
import {
  CASHOUT_DISCLOSURES,
  ORDER_MAX_LINES,
  ORDER_MAX_USD,
  ORDER_MIN_USD,
  quoteCashout,
  saveLocalVectorPayOrder,
  openVectorPayCheckout,
  type CashoutChain,
  type CashoutAsset,
} from "@/lib/vectorpay";
import { getVectorPayConfig, startVectorPayCashout } from "@/lib/vectorpay.functions";
import { QrScanButton } from "@/components/wallet/QrScanButton";
import { TopupDialog } from "@/components/wallet/TopupDialog";
import { registerUnlockTap, topupOpenOnHost } from "@/lib/bridge/visibility";
import { recordEcosystemLink } from "@/lib/ecosystem-links";
import {
  clearVectorPayLink,
  getVectorPayLink,
  parseVectorPayLinkInput,
  setVectorPayLink,
  type VectorPayLink,
} from "@/lib/vectorpay-link";
import { redeemVectorPayLink, vectorPayLinkStatus } from "@/lib/vectorpay-link.functions";
import { CashoutSetup, type SetupResult } from "@/components/wallet/CashoutSetup";
import { tsdLines, type TsdSource } from "@/lib/cashout/tsd-lines";
import { appliedAmount, hasAcceptedCashoutTerms, planOneTap, rememberCashoutTerms } from "@/lib/cashout/one-tap";
import { clearCashoutSession, readCashoutSession, recordCashoutLine, writeCashoutSession } from "@/lib/cashout/session";

const ALL_TERM_IDS = CASHOUT_DISCLOSURES.map((d) => d.id) as string[];

type Step = "intro" | "holdings" | "review" | "transfers" | "done";
const STEPS: Step[] = ["intro", "holdings", "review", "transfers", "done"];

/** Confirmation re-checks after the last send: 20 × 15 s ≈ 5 minutes (round-4 audit N1). */
const RECHECK_POLLS = 20;

interface Holding {
  key: string;
  chain: CashoutChain;
  label: string;
  sub: string;
  asset: CashoutAsset;
  coinAmount: number;
  usd: number;
  /** Omni property id, for TSD. */
  propertyId?: number;
  /** TSD: the one address this line is held on, signed by and sent from. */
  from?: string;
  path?: string;
  evm?: EvmCashRow;
  /** Can't send: no coin for the network fee anywhere. */
  blocked?: string;
}

/** What was sent on one line — saved so a reload can still confirm the order. */
interface SentLine {
  key: string;
  chain: CashoutChain;
  asset: CashoutAsset;
  label: string;
  sub: string;
  coinAmount: number;
  usd: number;
  propertyId?: number;
  from?: string;
  path?: string;
  evm?: Pick<EvmCashRow, "key" | "chain" | "index" | "address" | "asset" | "token" | "amount">;
}
type RowStatus = { state: "sending" | "sent" | "failed" | "skipped"; txid?: string; error?: string; line?: SentLine };

function toSentLine(row: Holding): SentLine {
  const { key, chain, asset, label, sub, coinAmount, usd, propertyId, from, path, evm } = row;
  return {
    key, chain, asset, label, sub, coinAmount, usd, propertyId,
    ...(from && path ? { from, path } : {}),
    evm: evm ? { key: evm.key, chain: evm.chain, index: evm.index, address: evm.address, asset: evm.asset, token: evm.token, amount: evm.amount } : undefined,
  };
}

/** Rebuild a row from what was saved at send time (balances may have changed since). */
function fromSentLine(line: SentLine): Holding {
  return {
    ...line,
    evm: line.evm ? { ...line.evm, raw: 0n, nativeWei: 0n, gasWei: 0n, gas: "ready" } as EvmCashRow : undefined,
  };
}

/** Saved per wallet so txids survive a reload (src/lib/cashout/session.ts). */
interface CashoutSession {
  reference: string;
  step: Step;
  accepted: string[];
  selected: string[];
  /** Per-row manually lowered cash-out amount ("partial cash-out"). */
  amounts: Record<string, string>;
  result?: { orderId: string; checkoutUrl: string | null; detail: string } | null;
  status: Record<string, RowStatus>;
}

function fmt(value: number, digits = 6) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function newReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `BK-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

/** Raw token amount for a partial cash-out row (undefined = send the full balance). */
function partialRaw(row: Holding, amounts: Record<string, string>): bigint | undefined {
  if (!row.evm) return undefined;
  const txt = amounts[row.key];
  if (!txt) return undefined;
  const v = Number(txt);
  if (!Number.isFinite(v) || v <= 0) return undefined;
  const raw = BigInt(Math.round(v * 10 ** row.evm.token.decimals));
  return raw > 0n && raw < row.evm.raw ? raw : undefined;
}

export function CashoutActions({
  txcSources,
  txcUtxos,
  txcReceiveAddress,
}: {
  /** Every TEXITcoin address of this wallet, with the path of its key. */
  txcSources: TsdSource[];
  /** The wallet's spendable TXC coins — what network fees can be paid from. Undefined while loading. */
  txcUtxos?: GasUtxo[];
  /** Where to add TXC when the wallet can't cover its network fees. */
  txcReceiveAddress?: string;
  evmAddress?: string | null;
}) {
  const allowed = useExchangeFeaturesAllowed();
  const { root, unlocked } = useWallet();
  const [topupOpen, setTopupOpen] = useState(false);
  // Decided after hydration so the server and browser render the same button.
  const [topupReady, setTopupReady] = useState(false);
  // Live site only: five quick taps on "Top up · soon" open the test flow
  // for this visit (not saved; a reload locks it again).
  const [topupTester, setTopupTester] = useState(false);
  const unlockTaps = useRef<number[]>([]);
  useEffect(() => {
    setTopupReady(topupOpenOnHost(window.location.host));
  }, []);
  const topupUsable = topupReady || topupTester;
  const configFn = useServerFn(getVectorPayConfig);
  const startCashout = useServerFn(startVectorPayCashout);
  const fetchTsdPerAddr = useServerFn(getTxcTokenBalancesPerAddress);
  const [tsdProgress, setTsdProgress] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const config = useQuery({
    queryKey: ["vectorpay-config"],
    queryFn: () => configFn(),
    staleTime: 60_000,
    enabled: allowed,
  });
  const destinations = config.data?.destinations ?? { txc: null, base: null, eth: null, bsc: null, tron: null };

  const addressKey = txcSources.map((s) => s.address).sort().join(",");
  const tsd = useQuery({
    queryKey: ["cashout-tsd-per-address", addressKey],
    enabled: allowed && open && txcSources.length > 0,
    // Per address, never one sum: each TSD line must match one address's own balance.
    queryFn: async () => {
      const addresses = [...new Set(txcSources.map((s) => s.address))];
      const out: Record<string, string> = {};
      for (let i = 0; i < addresses.length; i += 200) {
        const part = await fetchTsdPerAddr({ data: { addresses: addresses.slice(i, i + 200), propertyIds: [39] } });
        for (const [addr, byId] of Object.entries(part)) out[addr] = byId[39] ?? "0";
      }
      return out;
    },
    staleTime: 15_000,
  });

  // TSD can only leave an address that holds a little TXC for the network fee.
  const txcFees = useQuery({
    queryKey: ["cashout-txc-fee-rate"],
    enabled: allowed && open,
    queryFn: () => getFeeEstimates().catch(() => null),
    staleTime: 60_000,
  });
  const txcFeeRate = Math.max(txcFees.data?.halfHourFee ?? 10, txcFees.data?.minimumFee ?? 10, 10);
  /** Coins set aside for a line by the funding step, and addresses it was already tried for. */
  const gasCoins = useRef<Record<string, UtxoInput>>({});
  const gasTried = useRef<Set<string>>(new Set());
  const [copiedGasAddress, setCopiedGasAddress] = useState(false);

  const evmChains = ROUNDUP_CHAINS.filter((c) => destinations[c]);
  const evm = useQuery({
    queryKey: ["cashout-evm-roundup", root ? root.neutered().toBase58().slice(0, 24) : null, evmChains.join(",")],
    enabled: allowed && open && !!root && evmChains.length > 0,
    queryFn: () => scanEvmCashable(root!, evmChains),
    staleTime: 15_000,
  });

  const [step, setStep] = useState<Step>("intro");
  const [accepted, setAccepted] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ orderId: string; checkoutUrl: string | null; detail: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reference, setReference] = useState("");
  // Cash-out terms are agreed once per wallet, then remembered.
  const [termsOk, setTermsOk] = useState(false);
  const [agreeNow, setAgreeNow] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  useEffect(() => {
    if (!open) return;
    const ok = hasAcceptedCashoutTerms(ALL_TERM_IDS);
    setTermsOk(ok);
    if (ok) setAccepted((current) => (current.length ? current : ALL_TERM_IDS));
  }, [open]);

  // Restore an in-progress cash-out (e.g. after sending TSD on its own screen).
  useEffect(() => {
    try {
      const saved = readCashoutSession<CashoutSession>();
      const anySent = !!saved && Object.values(saved.status ?? {}).some((st) => st?.state === "sent");
      if (!saved || !saved.reference || !anySent) {
        // Nothing left in flight — start fresh.
        if (saved) clearCashoutSession();
        setReference(newReference());
        return;
      }
      setReference(saved.reference);
      setStep((saved.step as string) === "details" ? "review" : saved.step);
      setAccepted(saved.accepted);
      setSelected(saved.selected);
      setAmounts(saved.amounts ?? {});
      // A send that was mid-flight when the page closed: show it as needing a
      // check — "Try again" first looks for that same transaction on chain.
      const restored: Record<string, RowStatus> = {};
      for (const [k, v] of Object.entries(saved.status ?? {})) {
        restored[k] = v.state === "sending" ? { state: "failed", error: "Interrupted — tap Try again; it checks whether it already went out." } : v;
      }
      setStatus(restored);
      if (saved.result) setResult(saved.result);
      if (saved.step !== "intro") setOpen(true);
    } catch {
      setReference(newReference());
    }
  }, []);
  useEffect(() => {
    if (!reference || step === "intro" || step === "done") return;
    const session: CashoutSession = { reference, step, accepted, selected: selected ?? [], amounts, status, result };
    writeCashoutSession(session);
  }, [reference, step, accepted, selected, amounts, status, result]);

  // NectarPay merchant id, passed along with the order for VectorPay's records.
  const [merchantId, setMerchantId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setMerchantId(listLinks()[0]?.merchantId ?? null);
  }, [open]);

  // Cash out requires a linked VectorPay account. Check the local record,
  // then confirm with VectorPay (picks up links made on another device).
  const [vpLink, setVpLink] = useState<VectorPayLink | null>(null);
  const [vpChecking, setVpChecking] = useState(false);
  const [vpCode, setVpCode] = useState("");
  const [vpBusy, setVpBusy] = useState(false);
  const [vpError, setVpError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !root) return;
    setVpLink(getVectorPayLink());
    setVpChecking(true);
    void (async () => {
      try {
        const accountRef = await cashoutCustomerId(root);
        const reply = await vectorPayLinkStatus({ data: { accountRef, ...(await signBankLookup(root, accountRef)) } });
        if (reply.ok && reply.needsConfirm) {
          // Linked at VectorPay, but this wallet hasn't confirmed itself with a
          // code yet (round-5 §3): show the code box instead of bank details.
          clearVectorPayLink();
          setVpLink(null);
          setVpError(reply.detail);
        } else if (reply.ok && reply.linked) {
          setVectorPayLink({ firstName: reply.firstName, bank: reply.bank });
          setVpLink(getVectorPayLink());
        }
      } catch {
        /* offline — fall back to the local record */
      } finally {
        setVpChecking(false);
      }
    })();
  }, [open, root]);

  /** The in-wallet setup finished and VectorPay confirmed the bank. */
  const onSetupLinked = useCallback((result: SetupResult) => {
    setVectorPayLink({ firstName: result.firstName, bank: result.bank });
    recordEcosystemLink({
      id: "vectorpay",
      app: "VectorPay",
      detail: result.bank ? `${result.bank.institution ?? "Bank"} ····${result.bank.mask}` : "Cash out to your bank",
    });
    setVpError(null);
    setVpLink(getVectorPayLink());
  }, []);
  const onSetupNeedsCode = useCallback((detail: string) => {
    clearVectorPayLink();
    setVpLink(null);
    setVpError(detail);
  }, []);

  async function onLinkVectorPay(raw: string) {
    if (!root) return;
    const code = parseVectorPayLinkInput(raw);
    if (!code) {
      setVpError("That isn't a VectorPay link code. Copy the code or scan the QR on your VectorPay dashboard.");
      return;
    }
    setVpBusy(true);
    setVpError(null);
    try {
      const accountRef = await cashoutCustomerId(root);
      const reply = await redeemVectorPayLink({ data: { code, accountRef, ...(await signBankLookup(root, accountRef)) } });
      if (!reply.ok || !reply.linked) {
        setVpError(reply.detail);
        return;
      }
      setVectorPayLink({ firstName: reply.firstName, bank: reply.bank });
      recordEcosystemLink({
        id: "vectorpay",
        app: "VectorPay",
        detail: reply.bank ? `${reply.bank.institution ?? "Bank"} ····${reply.bank.mask}` : "Cash out to your bank",
      });
      setVpLink(getVectorPayLink());
      setVpCode("");
    } catch (e) {
      setVpError(e instanceof Error ? e.message : "Could not link VectorPay.");
    } finally {
      setVpBusy(false);
    }
  }

  /** Everything this wallet holds that a cash-out deposit address can accept. */
  const tsdGas = useMemo(() => {
    if (!destinations.txc || !unlocked || !txcUtxos) return null;
    const lines: GasLine[] = [];
    for (const line of tsdLines(txcSources, tsd.data ?? {})) {
      const kind = kindFromPath(line.path);
      if (kind) lines.push({ address: line.address, kind });
    }
    if (lines.length === 0) return null;
    return planOmniGas({ lines, utxos: txcUtxos, feeRate: txcFeeRate, primary: unlocked.kind });
  }, [destinations.txc, unlocked, txcUtxos, txcSources, tsd.data, txcFeeRate]);
  /** What to ask the merchant to add: the shortfall with room to spare, rounded up to 0.001 TXC. */
  const gasAskSats = tsdGas && tsdGas.shortSats > 0 ? Math.ceil((tsdGas.shortSats * 1.5) / 100_000) * 100_000 : 0;

  const cashable = useMemo<Holding[]>(() => {
    const list: Holding[] = [];
    if (destinations.txc) {
      const noGas = new Set(tsdGas?.uncovered ?? []);
      for (const line of tsdLines(txcSources, tsd.data ?? {})) {
        list.push({
          ...(noGas.has(line.address)
            ? { blocked: tsdGas && tsdGas.shortSats > 0 ? "Needs a little TXC for the network fee" : "Goes in your next cash-out" }
            : {}),
          key: line.key,
          chain: "txc",
          label: "TSD on TEXITcoin",
          sub: `From ${line.address.slice(0, 6)}…${line.address.slice(-4)}`,
          asset: "TSD",
          coinAmount: line.coinAmount,
          usd: line.coinAmount,
          propertyId: 39,
          from: line.address,
          path: line.path,
        });
      }
    }
    for (const row of evm.data ?? []) {
      const chain = EVM_CHAINS[row.chain];
      const fee = `~${Number(formatEther(row.gasWei)).toFixed(6)} ${chain.nativeSymbol} fee`;
      list.push({
        key: row.key,
        chain: row.chain,
        label: `${row.asset} on ${chain.name}`,
        sub: `${row.index === 0 ? "Main address" : `Address #${row.index}`} · ${fee}${row.gas === "fund" ? " (topped up from main)" : ""}`,
        asset: row.asset,
        coinAmount: row.amount,
        usd: row.amount,
        evm: row,
        blocked: row.gas === "nogas" ? `Needs a little ${chain.nativeSymbol} for the network fee` : undefined,
      });
    }
    return list.sort((a, b) => b.usd - a.usd);
  }, [tsd.data, txcSources, evm.data, destinations.txc, tsdGas]);

  const cashableByKey = useMemo(() => new Map(cashable.map((r) => [r.key, r])), [cashable]);
  // Rows with a manually lowered amount ("cash out only part of this balance").
  const cashableEff = useMemo(() => cashable.map((r) => appliedAmount(r, amounts)), [cashable, amounts]);
  // What the one-tap button will send.
  const oneTap = useMemo(() => planOneTap(cashable, ORDER_MAX_USD), [cashable]);
  const oneTapQuote = quoteCashout(oneTap.total);
  const availableUsd = cashable
    .filter((r) => !r.blocked && !(r.chain === "eth" && r.usd < 10))
    .reduce((sum, r) => sum + r.usd, 0);

  // Default: everything sendable, except tiny Ethereum balances the fee would eat.
  useEffect(() => {
    if (selected !== null || step !== "holdings" || tsd.isLoading || evm.isLoading) return;
    setSelected(cashable.filter((r) => !r.blocked && !(r.chain === "eth" && r.usd < 10)).map((r) => r.key));
  }, [selected, step, cashable, tsd.isLoading, evm.isLoading]);

  const picked = selected ?? [];
  const chosen = useMemo(() => {
    // Lines already sent use what was saved at send time: after a reload the
    // fresh balance scan no longer shows the coins that left.
    const fresh = new Map(cashableEff.map((row) => [row.key, row]));
    const out: Holding[] = [];
    for (const key of picked) {
      const st = status[key];
      if (st?.state === "sent" && st.line) out.push(fromSentLine(st.line));
      else if (fresh.has(key)) out.push(fresh.get(key)!);
    }
    return out;
  }, [cashableEff, picked, status]);
  const chosenTotal = chosen.reduce((sum, row) => sum + row.usd, 0);
  const sentRows = chosen.filter((row) => status[row.key]?.state === "sent");
  const sentTotal = sentRows.reduce((sum, row) => sum + row.usd, 0);
  const evmPending = chosen.filter((r) => r.evm && status[r.key]?.state !== "sent");
  const hasUnconfirmedSends = step !== "done" && Object.values(status).some((st) => st?.state === "sent");
  const allResolved = chosen.every((r) => status[r.key]?.state === "sent" || status[r.key]?.state === "skipped");
  // A checked row with a typed amount that isn't a valid partial amount.
  const invalidAmounts = picked.some((key) => {
    const orig = cashableByKey.get(key);
    if (!orig || orig.blocked) return false;
    const txt = amounts[key];
    if (txt === undefined || txt === "") return false;
    const v = Number(txt);
    return !Number.isFinite(v) || v <= 0 || v > orig.usd;
  });

  const quote = quoteCashout(chosenTotal);
  const finalQuote = quoteCashout(Math.min(sentTotal, ORDER_MAX_USD));
  const allAccepted = accepted.length === CASHOUT_DISCLOSURES.length;
  const totalError =
    chosenTotal < ORDER_MIN_USD
      ? `Select at least $${ORDER_MIN_USD} to cash out.`
      : chosenTotal > ORDER_MAX_USD
        ? `Orders top out at $${ORDER_MAX_USD}. Uncheck a wallet or two.`
        : chosen.length > ORDER_MAX_LINES
          ? `One order can carry ${ORDER_MAX_LINES} lines. Uncheck a few and cash out the rest next.`
          : null;
  const scanning = tsd.isLoading || evm.isLoading || config.isLoading;

  if (!allowed) return null;

  function reset() {
    setStep("intro");
    setAccepted([]);
    setSelected(null);
    setAmounts({});
    setStatus({});
    setError(null);
    setResult(null);
    setReference(newReference());
    clearCashoutSession();
    gasCoins.current = {};
    gasTried.current = new Set();
  }

  /** Send one EVM balance to its deposit address (tops up gas first if needed). */
  async function sendEvmRow(row: Holding, pending: Holding[], partial: Record<string, string>): Promise<RowStatus> {
    const e = row.evm;
    const to = e ? (destinations[e.chain] as Address | null) : null;
    if (!root || !e || !to) return { state: "failed", error: "No cash-out address for this chain" };
    setStatus((s) => ({ ...s, [row.key]: { state: "sending" } }));
    let next: RowStatus;
    try {
      const count = pending.filter((r) => r.evm && r.evm.chain === e.chain && r.evm.index === e.index).length || 1;
      await ensureGas(root, e.chain, e.index, count, `${reference}:${e.chain}:${e.index}`);
      const txid = await sendCashRow(root, e, to, partialRaw(row, partial), `${reference}:${row.key}`);
      next = { state: "sent", txid, line: toSentLine(row) };
    } catch (cause) {
      next = { state: "failed", error: cause instanceof Error ? cause.message.split("\n")[0] : "Send failed" };
    }
    recordCashoutLine(row.key, next);
    setStatus((s) => ({ ...s, [row.key]: next }));
    return next;
  }

  /**
   * Before the first TSD line leaves: one transaction puts the network fee on
   * every TSD address still to send that has no TXC of its own, from wherever
   * the wallet holds TXC. Each send then spends its own coin straight away —
   * no waiting for a block, no extra taps. Tried once per address; if it
   * can't be done the send falls back to finding a fee by itself.
   */
  async function prepareTsdGas(row: Holding, pendingTsd: Holding[]): Promise<UtxoInput | undefined> {
    if (!root || !unlocked || !row.from) return undefined;
    if (!gasCoins.current[row.from] && !gasTried.current.has(row.from)) {
      const addresses = [row, ...pendingTsd]
        .map((r) => r.from)
        .filter((a): a is string => !!a && !gasTried.current.has(a));
      const wanted = [...new Set(addresses)];
      wanted.forEach((a) => gasTried.current.add(a));
      try {
        const coins = await fundOmniGas({ root, kind: unlocked.kind, addresses: wanted, onProgress: setTsdProgress });
        Object.assign(gasCoins.current, coins);
      } catch {
        /* the send below reports what is missing */
      }
    }
    return gasCoins.current[row.from];
  }

  /** Send TSD right here — same Omni logic as the Send screen, no page change. */
  async function sendTsd(row: Holding, pendingTsd: Holding[] = [row]): Promise<RowStatus> {
    const to = destinations.txc;
    if (!root || !unlocked || !row.propertyId || !to) return { state: "failed", error: "Wallet locked or no TSD cash-out address" };
    setStatus((s) => ({ ...s, [row.key]: { state: "sending" } }));
    let next: RowStatus;
    const gasInput = await prepareTsdGas(row, pendingTsd);
    try {
      const txid = await sendOmniToken({
        ...(gasInput ? { gasInput } : {}),
        root,
        kind: unlocked.kind,
        propertyId: row.propertyId,
        amountUnits: BigInt(Math.round(row.coinAmount * 1e8)),
        to,
        ...(row.from ? { from: row.from } : {}),
        fetchPerAddress: (addresses, propertyIds) => fetchTsdPerAddr({ data: { addresses, propertyIds } }),
        onProgress: setTsdProgress,
        tag: `${reference}:${row.key}`,
      });
      next = { state: "sent", txid, line: toSentLine(row) };
    } catch (cause) {
      // A retry must not lean on a coin that may already be gone.
      if (row.from) delete gasCoins.current[row.from];
      next = { state: "failed", error: cause instanceof Error ? cause.message.split("\n")[0] : "Send failed" };
    } finally {
      setTsdProgress(null);
    }
    recordCashoutLine(row.key, next);
    setStatus((s) => ({ ...s, [row.key]: next }));
    return next;
  }

  /** Manual "Send" / "Try again" button on one line. */
  async function sendOne(row: Holding) {
    if (running) return;
    if (!(await spendAllowed())) return;
    setRunning(true);
    setError(null);
    try {
      if (row.evm) await sendEvmRow(row, evmPending, amounts);
      else await sendTsd(row, chosen.filter((r) => !r.evm && status[r.key]?.state !== "sent" && status[r.key]?.state !== "skipped"));
    } finally {
      setRunning(false);
    }
  }

  /**
   * Called twice with the same reference: first before any coins move (no
   * txids), then after sending with fresh proofs that carry the txids —
   * VectorPay looks EVM deposits up by txid and dedupes repeats.
   * Returns true when VectorPay accepted the order.
   */
  async function submitOrder(
    final: boolean,
    rows: Holding[],
    st: Record<string, RowStatus>,
    acceptedIds: string[],
  ): Promise<boolean> {
    if (!root || rows.length === 0) return false;
    setSubmitting(true);
    setError(null);
    try {
      const total = rows.reduce((sum, row) => sum + row.usd, 0);
      const q = quoteCashout(Math.min(total, ORDER_MAX_USD));
      const proofs: Array<TransferProof & { usd: number }> = [];
      // Order first: proofs sign the sending wallet before any coins move, so
      // VectorPay matches deposits that arrive later from these addresses.
      for (const row of rows) {
        const to = destinations[row.chain] ?? "";
        const txids = final && st[row.key]?.txid ? [st[row.key]!.txid!] : [];
        const amount = String(row.coinAmount);
        const proof = row.evm
          ? await signEvmProof(root, { reference, chain: row.evm.chain, asset: row.asset, index: row.evm.index, to, txids, amount })
          : signTsdProof(root, {
              reference, to, txids, amount,
              ...(row.from && row.path ? { source: { address: row.from, path: row.path } } : {}),
            });
        proofs.push({ ...proof, usd: Math.round(row.usd * 100) / 100 });
      }
      const customerId = await cashoutCustomerId(root);
      // A fresh owner signature for every call, re-checks included: each works once.
      const send = async () => startCashout({
        data: {
          reference,
          usd: q.usd,
          customerId,
          owner: signOrderOwner(root, customerId, reference),
          acceptedDisclaimers: acceptedIds,
          ...(merchantId ? { merchantId } : {}),
          transfers: proofs.map((p) => ({
            chain: p.chain as CashoutChain,
            asset: p.asset,
            usd: p.usd,
            from: p.from,
            txids: p.txids,
            amount: p.amount,
            message: p.message,
            signature: p.signature,
          })),
        },
      });
      let response = await send();
      // Sends that are still confirming: wait and ask again. Ethereum needs 12
      // confirmations (~2.5 min), so keep asking for up to ~5 minutes. These
      // re-checks of the same order don't count as new cash-out attempts.
      for (let attempt = 0; final && !response.registered && "retryable" in response && response.retryable && attempt < RECHECK_POLLS; attempt++) {
        setError("Waiting for the network to confirm your sends…");
        await new Promise((r) => setTimeout(r, 15_000));
        response = await send();
      }
      setError(null);
      if ("needsConfirm" in response && response.needsConfirm) {
        // This wallet hasn't confirmed its VectorPay link with a code yet.
        // Before any coins move, send the merchant back to the code box.
        clearVectorPayLink();
        setVpLink(null);
        setVpError(response.detail);
        if (!final) setStep("intro");
        else setError(response.detail);
        return false;
      }
      saveLocalVectorPayOrder({
        id: response.orderId,
        side: "sell",
        createdAt: Date.now(),
        status: response.registered ? "ready" : "registration_failed",
        // The server settles amounts from the blockchain; show its numbers.
        usd: "usd" in response && typeof response.usd === "number" ? response.usd : q.usd,
        feeUsd: response.feeUsd,
        settlementUsd: "usd" in response && typeof response.usd === "number" ? Math.round((response.usd - response.feeUsd) * 100) / 100 : q.settlementUsd,
        assetAmount: q.assetAmount,
        asset: response.asset ?? "TSD",
        chain: response.chain ?? "txc",
        checkoutUrl: response.handoffUrl,
        detail: response.detail,
        transfers: response.transfers.map((p) => ({ chain: p.chain as CashoutChain, asset: p.asset, usd: p.usd })),
      });
      setResult({ orderId: response.orderId, checkoutUrl: response.handoffUrl, detail: response.detail });
      if (!response.registered || !response.handoffUrl) {
        setError(response.detail || "VectorPay couldn't create the order. Nothing was sent.");
        return false;
      }
      if (final) {
        setStep("done");
        clearCashoutSession();
        return true;
      }
      // Already linked at VectorPay — no checkout bounce; go straight to sending.
      setStep("transfers");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the order.");
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  /** Step-by-step flow buttons ("Create order…" and "Complete cash-out"). */
  async function placeOrder(final = false) {
    if (!allAccepted || chosen.length === 0) return;
    if (final && sentRows.length === 0) return;
    if (!(await spendAllowed())) return;
    rememberCashoutTerms(accepted);
    await submitOrder(final, final ? sentRows : chosen, status, accepted);
  }

  /**
   * The one-tap cash-out: pick everything, create the order, send each line
   * in a row, then confirm. If a line fails, stop on the send list so the
   * merchant can try it again or skip it — the order covers only what landed.
   */
  async function runOneTap() {
    if (!root || running || oneTap.total < ORDER_MIN_USD) return;
    if (!termsOk && !agreeNow) return;
    if (!(await spendAllowed())) return;
    rememberCashoutTerms(ALL_TERM_IDS);
    setTermsOk(true);
    const rows = cashable.filter((r) => oneTap.keys.includes(r.key)).map((r) => appliedAmount(r, oneTap.amounts));
    setAccepted(ALL_TERM_IDS);
    setSelected(oneTap.keys);
    setAmounts(oneTap.amounts);
    setStatus({});
    setError(null);
    setRunning(true);
    setAutoRun(true);
    try {
      if (!(await submitOrder(false, rows, {}, ALL_TERM_IDS))) return;
      const st: Record<string, RowStatus> = {};
      for (const row of rows) {
        const pending = rows.filter((r) => r.evm && !st[r.key]);
        st[row.key] = row.evm
          ? await sendEvmRow(row, pending, oneTap.amounts)
          : await sendTsd(row, rows.filter((r) => !r.evm && !st[r.key]));
      }
      if (rows.every((r) => st[r.key]?.state === "sent")) {
        await submitOrder(true, rows, st, ALL_TERM_IDS);
      }
    } finally {
      setRunning(false);
      setAutoRun(false);
    }
  }

  return (
    <section className="px-4 pt-4">
      <div className="grid grid-cols-2 gap-3">
        <Button
          variant="outline"
          size="lg"
          aria-disabled={!topupUsable}
          className={topupUsable ? undefined : "opacity-50"}
          title={topupUsable ? undefined : "Top up is coming soon"}
          onClick={() => {
            if (topupUsable) {
              setTopupOpen(true);
              return;
            }
            const r = registerUnlockTap(unlockTaps.current, Date.now());
            unlockTaps.current = r.taps;
            if (r.unlocked) setTopupTester(true);
          }}
        >
          <ArrowDownToLine />{" "}
          {topupReady ? "Top up" : topupTester ? "Top up · test" : "Top up · soon"}
        </Button>
        <Button size="lg" onClick={() => setOpen(true)}>
          <ArrowUpFromLine /> Cash out
        </Button>
      </div>
      {topupUsable && <TopupDialog open={topupOpen} onOpenChange={setTopupOpen} />}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          // Coins already sent but the order isn't confirmed yet: keep
          // everything so reopening Cash out finishes the same order.
          if (!next && !hasUnconfirmedSends) reset();
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <p className="text-xs font-semibold uppercase text-primary">
              {step === "intro" || autoRun || step === "done" ? "Cash out" : `Cash out · ${STEPS.indexOf(step) + 1} of ${STEPS.length}`}
            </p>
            <DialogTitle>{step === "done" ? "Cash-out sent" : "Cash out to your bank"}</DialogTitle>
            <DialogDescription>Turn your USDC, USDT and TSD into dollars in your bank account.</DialogDescription>
          </DialogHeader>

          {step === "intro" && vpLink?.bank && (
            <div className="space-y-4 text-sm text-muted-foreground">
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-center">
                <p className="text-xs font-medium uppercase">Ready to cash out</p>
                {scanning ? (
                  <p className="mt-2 flex items-center justify-center gap-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking every chain and your first 20 addresses…
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-4xl font-semibold text-foreground">${fmt(oneTap.total, 2)}</p>
                    <p className="mt-1 text-xs">
                      You get about <span className="font-semibold text-foreground">${oneTapQuote.settlementUsd.toFixed(2)}</span>
                      {" "}in {vpLink.bank.institution ?? "your bank"} ····{vpLink.bank.mask}
                    </p>
                    <p className="mt-1 text-xs">
                      No service fee · 1–3 business days
                    </p>
                  </>
                )}
              </div>

              {!scanning && oneTap.total < ORDER_MIN_USD && (
                <p className="text-center text-sm text-destructive">
                  {cashable.length === 0
                    ? "No USDC, USDT or TSD to cash out yet."
                    : `You need at least $${ORDER_MIN_USD} that can pay its own network fee.`}
                </p>
              )}
              {!scanning && availableUsd > oneTap.total + 0.01 && oneTap.total >= ORDER_MIN_USD && (
                <p className="text-center text-xs">
                  You have ${fmt(availableUsd, 2)}. One order can carry up to ${ORDER_MAX_USD}, so this sends $
                  {fmt(oneTap.total, 2)} now — tap again afterwards for the rest.
                </p>
              )}

              {!scanning && gasAskSats > 0 && (
                <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3 text-xs leading-relaxed">
                  <p className="font-semibold text-foreground">
                    {oneTap.total >= ORDER_MIN_USD ? "Some of your TSD is waiting on a network fee" : "Your TSD needs a network fee"}
                  </p>
                  <p>
                    Moving TSD costs a tiny amount of TXC, and this wallet doesn't hold enough. Add about{" "}
                    <span className="font-semibold text-foreground">{formatTxc(gasAskSats)}</span> to this wallet — BeeKeeper puts it
                    on the right addresses for you when you cash out.
                  </p>
                  {txcReceiveAddress && (
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 text-[11px] text-foreground">{txcReceiveAddress}</code>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard?.writeText(txcReceiveAddress).then(() => setCopiedGasAddress(true));
                        }}
                      >
                        {copiedGasAddress ? "Copied" : "Copy address"}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {!termsOk && (
                <div className="space-y-2 rounded-md border border-border/60 p-3">
                  <label className="flex items-start gap-3 text-xs leading-relaxed">
                    <Checkbox checked={agreeNow} onCheckedChange={(v) => setAgreeNow(v === true)} />
                    <span>
                      I agree to the cash-out terms.{" "}
                      <button type="button" className="text-primary underline" onClick={() => setShowTerms((v) => !v)}>
                        {showTerms ? "Hide" : "Read them"}
                      </button>
                    </span>
                  </label>
                  {showTerms && (
                    <ul className="list-disc space-y-1 pl-9 text-xs leading-relaxed">
                      {CASHOUT_DISCLOSURES.map((item) => (
                        <li key={item.id}>
                          {item.text}
                          {item.id === "terms" && (
                            <>
                              {" "}
                              <Link to="/legal/terms" target="_blank" className="text-primary underline">Terms</Link> ·{" "}
                              <Link to="/legal/privacy" target="_blank" className="text-primary underline">Privacy</Link>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="pl-7 text-[11px]">Asked once — BeeKeeper remembers it for this wallet.</p>
                </div>
              )}

              {error && <p className="text-sm text-destructive">{error}</p>}

              <Button
                size="lg"
                className="h-14 w-full text-base"
                disabled={scanning || running || submitting || oneTap.total < ORDER_MIN_USD || (!termsOk && !agreeNow)}
                onClick={() => void runOneTap()}
              >
                {submitting || running ? (
                  <><Loader2 className="animate-spin" /> Starting…</>
                ) : (
                  <><ArrowUpFromLine /> Cash out ${fmt(oneTap.total, 2)}</>
                )}
              </Button>
              <button
                type="button"
                className="w-full text-center text-xs text-primary underline disabled:opacity-50"
                disabled={scanning || running}
                onClick={() => setStep("holdings")}
              >
                Choose what to cash out instead
              </button>
            </div>
          )}

          {step === "intro" && !vpLink?.bank && !root && (
            <p className="text-sm text-muted-foreground">
              Cash out needs a wallet with recovery words. Key-only wallets can&apos;t cash out yet.
            </p>
          )}

          {step === "intro" && !vpLink?.bank && root && (
            <CashoutSetup
              root={root}
              linkedNoBank={!!vpLink}
              readyUsd={scanning ? null : oneTap.total}
              forceCode={!!vpError}
              onLinked={onSetupLinked}
              onNeedsCode={onSetupNeedsCode}
            >
              <div className="flex gap-2">
                <Input
                  value={vpCode}
                  onChange={(e) => setVpCode(e.target.value)}
                  placeholder="Link code (e.g. CVMR-ZFYE)"
                  className="text-xs"
                  autoComplete="off"
                  spellCheck={false}
                />
                <QrScanButton
                  onScan={(text) => {
                    setVpCode(text);
                    void onLinkVectorPay(text);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={vpBusy || !vpCode.trim()}
                  onClick={() => void onLinkVectorPay(vpCode)}
                >
                  {vpBusy ? "Linking…" : "Link"}
                </Button>
              </div>
              {vpChecking && <p className="text-xs">Checking for an existing link…</p>}
              {vpError && <p className="text-xs text-destructive">{vpError}</p>}
            </CashoutSetup>
          )}

          {step === "holdings" && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">What you can cash out</p>
                  <p className="text-xs text-muted-foreground">
                    Only USDC, USDT and TSD can be cashed out. Everything is selected by default.
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setSelected(cashable.filter((r) => !r.blocked).map((r) => r.key))}
                  >
                    All
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setSelected([])}
                  >
                    None
                  </Button>
                </div>
              </div>

              {scanning && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Checking every chain and your first 20 addresses…
                </p>
              )}

              {cashable.length === 0 && !scanning && (
                <p className="text-sm text-destructive">No USDC, USDT or TSD balances to cash out yet.</p>
              )}

              <div className="space-y-2">
                {cashableEff.map((row) => {
                  const orig = cashableByKey.get(row.key)!;
                  const checked = picked.includes(row.key);
                  const typed = amounts[row.key] ?? "";
                  return (
                    <div
                      key={row.key}
                      className={`rounded-md border border-border/60 bg-muted/30 p-3 ${row.blocked ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        <Checkbox
                          id={`cashout-${row.key}`}
                          className="mt-0.5"
                          checked={checked}
                          disabled={Boolean(row.blocked)}
                          onCheckedChange={(next) =>
                            setSelected((current) => {
                              const list = current ?? [];
                              return next ? [...list, row.key] : list.filter((value) => value !== row.key);
                            })
                          }
                        />
                        <label htmlFor={`cashout-${row.key}`} className="min-w-0 flex-1 cursor-pointer">
                          <span className="flex items-center justify-between gap-2 text-sm font-medium">
                            <span className="flex items-center gap-1.5">
                              <Wallet className="h-3.5 w-3.5 text-primary" /> {row.label}
                            </span>
                            <span>${fmt(row.usd, 2)}</span>
                          </span>
                          <span className={`mt-0.5 block text-xs ${row.blocked ? "text-destructive" : "text-muted-foreground"}`}>
                            {row.blocked ?? row.sub}
                          </span>
                        </label>
                      </div>
                      {checked && !row.blocked && (
                        <div className="mt-2 flex items-center gap-2 pl-7">
                          <span className="shrink-0 text-xs text-muted-foreground">Cash out</span>
                          <Input
                            inputMode="decimal"
                            value={typed}
                            onChange={(e) =>
                              setAmounts((current) => ({ ...current, [row.key]: e.target.value.replace(/[^0-9.]/g, "") }))
                            }
                            placeholder={fmt(orig.usd, 2)}
                            className="h-7 w-24 text-right text-xs"
                            autoComplete="off"
                          />
                          <span className="text-xs text-muted-foreground">
                            {typed ? `of $${fmt(orig.usd, 2)}` : `— blank for all $${fmt(orig.usd, 2)}`}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-md border border-border/60 bg-muted/40 p-3 text-sm">
                <Row label="Total to cash out" value={`$${fmt(chosenTotal, 2)}`} strong />
                <Row label="Service fee" value="None" />
                <Row label="Estimated to your bank" value={`$${quote.settlementUsd.toFixed(2)}`} strong />
              </div>

              {invalidAmounts && (
                <p className="text-sm text-destructive">
                  Each amount must be more than $0 and no more than that balance. Leave a line blank to send all of it.
                </p>
              )}

              {totalError && <p className="text-sm text-destructive">{totalError}</p>}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setStep("intro")}>Back</Button>
                <Button className="flex-1" disabled={Boolean(totalError) || invalidAmounts} onClick={() => setStep("review")}>
                  Continue
                </Button>
              </div>
            </div>
          )}

          {step === "review" && (
            <div className="space-y-4">
              <div className="space-y-2 rounded-md border border-border/60 bg-muted/40 p-3 text-sm">
                <Row label="You send" value={`$${fmt(chosenTotal, 2)} from ${chosen.length} ${chosen.length === 1 ? "wallet" : "wallets"}`} />
                <Row label="Service fee" value="None" />
                <Row label="Estimated to your bank" value={`$${quote.settlementUsd.toFixed(2)}`} strong />
              </div>
              <div className="space-y-3">
                {CASHOUT_DISCLOSURES.map((item) => (
                  <label key={item.id} className="flex items-start gap-3 text-xs leading-relaxed text-muted-foreground">
                    <Checkbox
                      checked={accepted.includes(item.id)}
                      onCheckedChange={(checked) =>
                        setAccepted((current) => (checked ? [...current, item.id] : current.filter((id) => id !== item.id)))
                      }
                    />
                    <span>
                      {item.text}
                      {item.id === "terms" && (
                        <>
                          {" "}
                          <Link to="/legal/terms" target="_blank" className="text-primary underline">Terms</Link> ·{" "}
                          <Link to="/legal/privacy" target="_blank" className="text-primary underline">Privacy</Link>
                        </>
                      )}
                    </span>
                  </label>
                ))}
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setStep("holdings")}>Back</Button>
                <Button className="flex-1" disabled={!allAccepted || submitting} onClick={() => void placeOrder()}>
                  {submitting ? <><Loader2 className="animate-spin" /> Creating order</> : "Create cash-out order with VectorPay"}
                </Button>
              </div>
            </div>
          )}

          {step === "transfers" && (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-medium">{autoRun ? "Sending everything now" : "Send each one"}</p>
                <p className="text-xs text-muted-foreground">
                  {autoRun
                    ? `Order ${reference} is open at VectorPay. Keep this window open — each line ticks off as it goes.`
                    : `Your order ${reference} is waiting at VectorPay. Tap Send on each line. If one fails, tap it again or skip it — the order only covers what actually went out.`}
                </p>
              </div>

              <div className="space-y-2">
                {chosen.map((row) => {
                  const st = status[row.key];
                  const to = destinations[row.chain] ?? "";
                  return (
                    <div key={row.key} className="rounded-md border border-border/60 bg-muted/30 p-3">
                      <div className="flex items-center justify-between gap-2 text-sm font-medium">
                        <span className="flex items-center gap-1.5">
                          {st?.state === "sent" ? (
                            <Check className="h-3.5 w-3.5 text-primary" />
                          ) : st?.state === "sending" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          ) : st?.state === "failed" ? (
                            <X className="h-3.5 w-3.5 text-destructive" />
                          ) : (
                            <Wallet className="h-3.5 w-3.5 text-primary" />
                          )}
                          {row.label}
                        </span>
                        <span>${fmt(row.usd, 2)}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{row.sub}</p>
                      {st?.state === "sent" && st.txid && row.evm && (
                        <a
                          href={EVM_CHAINS[row.evm.chain].explorerTx(st.txid)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline"
                        >
                          View transfer <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {st?.state === "failed" && <p className="mt-1 text-xs text-destructive">{st.error}</p>}
                      {row.evm && st?.state !== "sent" && (
                        <div className="mt-2 flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={running || !root || !to}
                            onClick={() => void sendOne(row)}
                          >
                            {st?.state === "sending" ? <><Loader2 className="animate-spin" /> Sending…</> : <><Send /> {st?.state === "failed" ? "Try again" : `Send ${row.asset}`}</>}
                          </Button>
                          {st?.state === "failed" && (
                            <Button type="button" size="sm" variant="outline" disabled={running} onClick={() => setStatus((s) => ({ ...s, [row.key]: { state: "skipped" } }))}>
                              Skip
                            </Button>
                          )}
                        </div>
                      )}
                      {st?.state === "skipped" && <p className="mt-1 text-xs text-muted-foreground">Skipped — not included.</p>}
                      {st?.state === "sent" && st.txid && !row.evm && (
                        <a
                          href={explorerTxUrl(st.txid)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-primary underline"
                        >
                          View transfer <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {!row.evm && st?.state !== "sent" && st?.state !== "skipped" && (
                        <div className="mt-2 flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={running || !root || !unlocked || !to}
                            onClick={() => void sendOne(row)}
                          >
                            {st?.state === "sending" ? <><Loader2 className="animate-spin" /> {tsdProgress ?? "Sending…"}</> : <><Send /> {st?.state === "failed" ? "Try again" : `Send ${row.asset}`}</>}
                          </Button>
                          {st?.state === "failed" && (
                            <Button type="button" size="sm" variant="outline" disabled={running} onClick={() => setStatus((s) => ({ ...s, [row.key]: { state: "skipped" } }))}>
                              Skip
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-md border border-border/60 bg-muted/40 p-3 text-sm">
                <Row label="Sent so far" value={`$${fmt(sentTotal, 2)}`} strong />
                <Row label="Service fee" value="None" />
                <Row label="Estimated to your bank" value={`$${finalQuote.settlementUsd.toFixed(2)}`} strong />
              </div>

              {error && <p className="text-sm text-destructive">{error}</p>}

              <Button
                className="w-full"
                disabled={!allResolved || sentRows.length === 0 || running || submitting}
                onClick={() => void placeOrder(true)}
              >
                {submitting ? <><Loader2 className="animate-spin" /> Confirming</> : "Complete cash-out"}
              </Button>
              {!allResolved && (
                <p className="text-center text-xs text-muted-foreground">Send or skip every line to finish.</p>
              )}
            </div>
          )}

          {step === "done" && result && (
            <div className="space-y-4 text-sm">
              <div className="rounded-md border border-border/60 bg-muted/40 p-4 text-center">
                <Check className="mx-auto mb-2 h-7 w-7 text-primary" />
                <p className="font-semibold">Your cash-out is on its way</p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">{result.orderId}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  ${fmt(sentTotal, 2)} sent from {sentRows.length} {sentRows.length === 1 ? "wallet" : "wallets"} ·
                  {" "}estimated ${finalQuote.settlementUsd.toFixed(2)} to{" "}
                  {vpLink?.bank ? `${vpLink.bank.institution ?? "your bank"} ····${vpLink.bank.mask}` : "your bank"}
                </p>
              </div>
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> VectorPay checks the coins on the
                blockchain, then pays your linked bank — usually 1–3 business days.
              </p>
              {result.checkoutUrl && (
                <Button className="w-full" onClick={() => void openVectorPayCheckout(result.checkoutUrl ?? "")}>
                  View my cash-out status on VectorPay <ExternalLink />
                </Button>
              )}
              <Button asChild variant="outline" className="w-full">
                <Link to="/wallet/order/$id" params={{ id: result.orderId }} onClick={() => setOpen(false)}>
                  View order in BeeKeeper
                </Link>
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "font-semibold" : ""}>{value}</span>
    </div>
  );
}
