import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useWallet } from "@/lib/txc/wallet-context";
import { deriveSolanaAccount, formatSol } from "@/lib/solana/network";
import { SolanaActivity, SolanaTile, useSolanaData } from "@/components/wallet/SolanaTile";
import { scanAccount } from "@/lib/txc/scan";
import { scanIskAccount } from "@/lib/isk/scan";
import { ISK_DEFAULT_KIND } from "@/lib/isk/network";
import { formatIsk, formatIskCompact, satsToIsk } from "@/lib/isk/units";
import { getIskPriceUsd } from "@/lib/isk/price.functions";
import { getAddressTxs as getIskAddressTxs, type MempoolTx as IskMempoolTx } from "@/lib/isk/mempool";
import { scanBtcAccount } from "@/lib/btc/scan";
import { BTC_DEFAULT_KIND } from "@/lib/btc/network";
import { formatBtc, formatBtcCompact, satsToBtc } from "@/lib/btc/units";
import { getBtcPriceUsd } from "@/lib/btc/price.functions";
import { getAddressTxs as getBtcAddressTxs, type MempoolTx as BtcMempoolTx } from "@/lib/btc/mempool";
import { scanLtcAccount } from "@/lib/ltc/scan";
import { LTC_DEFAULT_KIND } from "@/lib/ltc/network";
import { formatLtc, formatLtcCompact, satsToLtc } from "@/lib/ltc/units";
import { getLtcPriceUsd } from "@/lib/ltc/price.functions";
import { getAddressTxs as getLtcAddressTxs, type MempoolTx as LtcMempoolTx } from "@/lib/ltc/mempool";
import { scanDogeAccount } from "@/lib/doge/scan";
import { DOGE_DEFAULT_KIND } from "@/lib/doge/network";
import { formatDoge, formatDogeCompact, satsToDoge } from "@/lib/doge/units";
import { getDogePriceUsd } from "@/lib/doge/price.functions";
import { getAddressTxs as getDogeAddressTxs, type MempoolTx as DogeMempoolTx } from "@/lib/doge/mempool";
import { deriveTronAccount } from "@/lib/tron/address";
import { TRC20_TOKENS } from "@/lib/tron/network";
import { formatTrx, sunToTrx } from "@/lib/tron/units";
import { TronActivity, TronTile, useTronData } from "@/components/wallet/TronTile";
import { formatTxc, formatTxcCompact, formatFiat, satsToTxc, compactNumberString } from "@/lib/txc/units";
import { getTxcPriceUsd } from "@/lib/txc/price.functions";
import { getAllPricesUsd } from "@/lib/chains/prices.functions";
import { getEvmHistory } from "@/lib/chains/history.functions";
import { readErc20Balance, tokenAmountFromRaw, USDC_BY_CHAIN } from "@/lib/chains/erc20";
import { useTokensForChain } from "@/lib/token-prefs";
import { useEnabledTxcTokens, formatTokenAmount } from "@/lib/txc/tokens";
import { useTxcTokenProps } from "@/lib/txc/token-props";
import { useTokenHolderTopUp } from "@/lib/txc/topup";
import { getTxcTokenBalancesForAddresses, getOmniTxValidity } from "@/lib/txc/tokens.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowDown, ArrowUp, ChevronRight, RefreshCw, Send, QrCode, Eye, Trash2, Lock, Key, Loader2 } from "lucide-react";
import { useFeature } from "@/lib/feature-prefs";
import { usePendingTxs, removePendingTx } from "@/lib/pending-tx";
import { getAddressStats, getAddressTxs, type MempoolTx } from "@/lib/txc/mempool";
import { decodeOmniSend } from "@/lib/txc/omni-decode";

import { getEnabledChains, CHAIN_META, type ChainId } from "@/lib/chain-prefs";
import { getChainLabel, CHAIN_LABEL_EVENT } from "@/lib/chain-labels";
import { EVM_CHAINS, deriveEvmAccount, evmClient, formatEth, setZcuExplorerBase, type EvmChainId } from "@/lib/chains/evm";

import { TxDetailSheet, type TxDetail } from "@/components/wallet/TxDetailSheet";
import { WalletDetailSheet } from "@/components/wallet/WalletDetailSheet";
import { ReorderTilesSheet } from "@/components/wallet/ReorderTilesSheet";
import { NectarLinkCard } from "@/components/wallet/NectarLinkCard";
import { BalanceHero, type BreakdownRow } from "@/components/wallet/BalanceHero";
import { useEvmPortfolioTotals } from "@/lib/chains/portfolio-scan";
import { UnifiedActivity, type ActivityRow } from "@/components/wallet/UnifiedActivity";
import { getTronHistory } from "@/lib/tron/api";
import { WalletShell } from "@/components/wallet/WalletShell";
import { CashoutActions } from "@/components/wallet/CashoutActions";



import { useHideBalances, maskAmount } from "@/lib/hide-balances";
import { QrCode as QrCodeSvg } from "@/components/wallet/QrCode";
import {
  listWatchWallets,
  removeWatchWallet,
  watchChangedEvent,
  type WatchWallet,
} from "@/lib/watch-only";
import { WATCH_CHAIN_META, watchApi } from "@/lib/watch/chain-io";
import {
  listWifWallets,
  removeWifWallet,
  WIF_CHANGED_EVENT,
  type WifWalletEntry,
} from "@/lib/wif/store";
import { api as wifApi } from "@/lib/wif/chain-io";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — BeeKeeper Wallet" },
      { name: "description", content: "See your total balance and recent activity across every BeeKeeper wallet." },
      { property: "og:title", content: "Dashboard — BeeKeeper Wallet" },
      { property: "og:description", content: "See your total balance and recent activity across every BeeKeeper wallet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardRoute,
});

function DashboardRoute() {
  return (
    <WalletShell>
      <WalletHome />
    </WalletShell>
  );
}

/** Net balance in sats from a mempool-style address stats object. */
function watchStatsSats(s: unknown): number | null {
  const st = s as
    | {
        chain_stats: { funded_txo_sum: number; spent_txo_sum: number };
        mempool_stats: { funded_txo_sum: number; spent_txo_sum: number };
      }
    | undefined;
  if (!st) return null;
  return (
    st.chain_stats.funded_txo_sum -
    st.chain_stats.spent_txo_sum +
    st.mempool_stats.funded_txo_sum -
    st.mempool_stats.spent_txo_sum
  );
}

type UtxoTxLike = {
  txid: string;
  status: { confirmed: boolean; block_time?: number };
  vin: { prevout?: { scriptpubkey_address?: string; value?: number } | null }[];
  vout: { scriptpubkey_address?: string; value: number }[];
};

/** Normalise a UTXO-chain tx list into merged-activity rows. */
function utxoActivityRows<T extends UtxoTxLike>(opts: {
  prefix: string;
  chainLabel: string;
  ticker: string;
  format: (sats: number) => string;
  txs: T[] | null;
  own: Set<string>;
  onOpen?: (tx: T, net: number, incoming: boolean) => void;
}): ActivityRow[] {
  return (opts.txs ?? []).slice(0, 50).map((tx) => {
    const inSum = tx.vin
      .filter((v) => v.prevout?.scriptpubkey_address && opts.own.has(v.prevout.scriptpubkey_address))
      .reduce((s, v) => s + (v.prevout?.value ?? 0), 0);
    const outToOwn = tx.vout
      .filter((v) => v.scriptpubkey_address && opts.own.has(v.scriptpubkey_address))
      .reduce((s, v) => s + v.value, 0);
    const net = outToOwn - inSum;
    const incoming = net > 0;
    return {
      id: `${opts.prefix}:${tx.txid}`,
      chainLabel: opts.chainLabel,
      title: incoming ? "Received" : "Sent",
      timeMs: tx.status.block_time ? tx.status.block_time * 1000 : null,
      pending: !tx.status.confirmed,
      amountText: `${opts.format(Math.abs(net))} ${opts.ticker}`,
      incoming,
      onOpen: opts.onOpen ? () => opts.onOpen!(tx, net, incoming) : undefined,
    };
  });
}


function WalletHome() {
  const { root, unlocked, seed } = useWallet();
  const fetchPrice = useServerFn(getTxcPriceUsd);
  const fetchAllPrices = useServerFn(getAllPricesUsd);
  const qc = useQueryClient();

  // Reactive enabled chain list
  const [enabled, setEnabled] = useState<ChainId[]>(() => getEnabledChains());
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    const h = () => setEnabled(getEnabledChains());
    window.addEventListener("hme:chains-changed", h);
    return () => window.removeEventListener("hme:chains-changed", h);
  }, []);

  // Watch-only wallets (appended after the derived-chain tiles).
  const [watchList, setWatchList] = useState<WatchWallet[]>(() => listWatchWallets());
  useEffect(() => {
    const h = () => setWatchList(listWatchWallets());
    window.addEventListener(watchChangedEvent(), h);
    return () => window.removeEventListener(watchChangedEvent(), h);
  }, []);

  // WIF (imported single-key) wallets. Each becomes its own tile.
  const [wifList, setWifList] = useState<WifWalletEntry[]>(() => listWifWallets());
  useEffect(() => {
    const h = () => setWifList(listWifWallets());
    window.addEventListener(WIF_CHANGED_EVENT, h);
    return () => window.removeEventListener(WIF_CHANGED_EVENT, h);
  }, []);
  // Force-refresh chain labels when renamed elsewhere.
  const [, bumpLabels] = useState(0);
  useEffect(() => {
    const h = () => bumpLabels((n) => n + 1);
    window.addEventListener(CHAIN_LABEL_EVENT, h);
    return () => window.removeEventListener(CHAIN_LABEL_EVENT, h);
  }, []);

  // Load the Zero Chill explorer base (server-provided) for tx links.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/zcu-explorer-base", { headers: { accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((r: { base?: string } | null) => {
        if (!cancelled && r?.base) setZcuExplorerBase(r.base);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Unified carousel item list — chains first, then watch-only, then WIF.
  type Slot =
    | { kind: "chain"; chain: ChainId }
    | { kind: "watch"; watch: WatchWallet }
    | { kind: "wif"; wif: WifWalletEntry };
  const slots: Slot[] = useMemo(
    () => [
      ...enabled.map((c) => ({ kind: "chain" as const, chain: c })),
      ...watchList.map((w) => ({ kind: "watch" as const, watch: w })),
      ...wifList.map((w) => ({ kind: "wif" as const, wif: w })),
    ],
    [enabled, watchList, wifList],
  );

  // Selected wallet — drives the sticky Send/Receive bar.
  const [activeIdx, setActiveIdx] = useState(0);

  const activeSlot: Slot = slots[activeIdx] ?? { kind: "chain", chain: "txc" };
  const activeChain: ChainId = activeSlot.kind === "chain" ? activeSlot.chain : "txc";
  const activeWatch: WatchWallet | null = activeSlot.kind === "watch" ? activeSlot.watch : null;
  const activeWif: WifWalletEntry | null = activeSlot.kind === "wif" ? activeSlot.wif : null;

  // Selected transaction (opens in-page detail sheet)
  const [detail, setDetail] = useState<TxDetail | null>(null);
  // Which wallet's details sheet is open
  const [tileOpen, setTileOpen] = useState<ChainId | null>(null);
  const [reorderOpen, setReorderOpen] = useState(false);



  // TXC data — balance/frontier scan runs always so the portfolio total is
  // accurate at open. With the persisted scan-hint this is only ~5–10
  // mempool.space calls after the first deep scan.
  const account = useQuery({
    queryKey: ["account", unlocked?.kind, root?.neutered().toBase58().slice(0, 24)],
    enabled: !!root && !!unlocked,
    queryFn: () => scanAccount(root!, unlocked!.kind),
  });
  const price = useQuery({
    queryKey: ["txc-price"],
    queryFn: () => fetchPrice(),
    staleTime: 10 * 60_000, // prices don't need per-open freshness
  });
  // TX history is heavy (one call per used address). Only fetch it when the
  // TXC tile is actually being viewed; cached data still renders on swipe-in.
  const txs = useQuery({
    queryKey: ["txs", account.data?.external.map((a) => a.address).join(",")],
    enabled: !!account.data && enabled.includes("txc"),
    queryFn: async () => {
      const all = await Promise.all(
        [...(account.data?.external ?? []), ...(account.data?.internal ?? [])].map((a) =>
          getAddressTxs(a.address),
        ),
      );
      const map = new Map<string, MempoolTx>();
      for (const list of all) for (const tx of list) map.set(tx.txid, tx);
      // Unconfirmed first (mempool.space returns block_time undefined for them),
      // then newest confirmed.
      return [...map.values()].sort((a, b) => {
        if (a.status.confirmed !== b.status.confirmed) return a.status.confirmed ? 1 : -1;
        return (b.status.block_time ?? 0) - (a.status.block_time ?? 0);
      });
    },
    // TXC blocks are slow, so watch the mempool closely while the chain is
    // enabled: 5s while anything is unconfirmed, 12s otherwise, plus an
    // immediate refetch whenever the app comes back to the foreground. An
    // inbound payment shows up as "Pending" within seconds without pull refresh.
    refetchInterval: (q) => {
      if (!enabled.includes("txc")) return false;
      const data = q.state.data as MempoolTx[] | undefined;
      return data?.some((t) => !t.status.confirmed) ? 5_000 : 12_000;
    },
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
  });


  // Unconfirmed activity also moves the balance (mempool UTXOs count), so
  // re-scan whenever the set of pending txids changes.
  const pendingTxcIds = (txs.data ?? [])
    .filter((t) => !t.status.confirmed)
    .map((t) => t.txid)
    .join(",");
  useEffect(() => {
    if (!pendingTxcIds) return;
    void account.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTxcIds]);

  const ownAddresses = new Set([
    ...(account.data?.external.map((a) => a.address) ?? []),
    ...(account.data?.internal.map((a) => a.address) ?? []),
  ]);

  // Cash out needs each address with the path of its key: a TSD line is
  // signed by, and sent from, the one address that holds it.
  const txcSources = useMemo(
    () => [...(account.data?.external ?? []), ...(account.data?.internal ?? [])].map((a) => ({ address: a.address, path: a.path })),
    [account.data],
  );

  // Incoming Omni transfers still sitting in the mempool. The node's balance
  // only counts confirmed transfers, so surface these as a "+X pending" line
  // on the token row the moment the tx hits the mempool.
  const pendingOmniIn = useMemo(() => {
    const map = new Map<number, bigint>();
    for (const tx of txs.data ?? []) {
      if (tx.status.confirmed) continue;
      const o = decodeOmniSend(tx);
      if (!o || !o.reference) continue;
      if (!ownAddresses.has(o.reference)) continue;
      if (o.sender && ownAddresses.has(o.sender)) continue; // self-move
      map.set(o.propertyId, (map.get(o.propertyId) ?? 0n) + o.amount);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs.data, [...ownAddresses].join(",")]);



  // Omni token transfers ride inside ordinary TXC transactions — decode the
  // OP_RETURN so the history shows "Sent 25 TSD" instead of a dust move.
  const enabledTxcTokens = useEnabledTxcTokens();
  const omniTokenList = useMemo(() => {
    const byId = new Map<number, { id: number; symbol: string; divisible: boolean; name?: string }>();
    for (const t of enabledTxcTokens) byId.set(t.id, t);
    for (const tx of txs.data ?? []) {
      const o = decodeOmniSend(tx);
      if (o && !byId.has(o.propertyId))
        byId.set(o.propertyId, { id: o.propertyId, symbol: `#${o.propertyId}`, divisible: true });
    }
    return [...byId.values()];
  }, [enabledTxcTokens, txs.data]);
  const { resolve: resolveOmniToken } = useTxcTokenProps(omniTokenList);
  const omniMetaFor = (id: number) =>
    resolveOmniToken(
      omniTokenList.find((t) => t.id === id) ?? { id, symbol: `#${id}`, divisible: true },
    );

  // A confirmed TXC transaction can still carry an Omni transfer the node
  // rejected (wrong sending address, insufficient token balance…). Ask the
  // node so the history doesn't show a "sent" that never moved any tokens.
  const fetchOmniValidity = useServerFn(getOmniTxValidity);
  const confirmedOmniTxids = useMemo(() => {
    const ids: string[] = [];
    for (const tx of txs.data ?? []) {
      if (!tx.status.confirmed) continue;
      if (decodeOmniSend(tx)) ids.push(tx.txid);
    }
    return ids.slice(0, 50);
  }, [txs.data]);
  const omniValidity = useQuery({
    queryKey: ["omni-validity", confirmedOmniTxids.join(",")],
    enabled: confirmedOmniTxids.length > 0,
    queryFn: () => fetchOmniValidity({ data: { txids: confirmedOmniTxids } }),
    staleTime: 5 * 60_000,
  });

  // Keep token-holding addresses stocked with a small TXC reserve in the
  // background, so an in-person token payment is a single broadcast instead of
  // funding-then-sending while a cashier waits.
  useTokenHolderTopUp({
    root: root ?? null,
    walletKind: unlocked?.kind ?? null,
    snapshot: account.data,
    tokens: enabledTxcTokens,
    enabled: !!root && !!unlocked && activeChain === "txc",
    onFunded: () => void account.refetch(),
  });





  // ISK data — runs when ISK is enabled so the tile has a balance immediately.
  const iskEnabled = enabled.includes("isk");
  const fetchIskPrice = useServerFn(getIskPriceUsd);
  const iskAccount = useQuery({
    queryKey: ["isk-account", ISK_DEFAULT_KIND, root?.neutered().toBase58().slice(0, 24)],
    enabled: !!root && !!unlocked && iskEnabled,
    queryFn: () => scanIskAccount(root!, ISK_DEFAULT_KIND),
  });
  const iskPrice = useQuery({
    queryKey: ["isk-price"],
    queryFn: () => fetchIskPrice(),
    staleTime: 10 * 60_000,
    enabled: iskEnabled,
  });
  const iskTxs = useQuery({
    queryKey: ["isk-txs", iskAccount.data?.external.map((a) => a.address).join(",")],
    enabled: !!iskAccount.data && iskEnabled,
    queryFn: async () => {
      const all = await Promise.all(
        [...(iskAccount.data?.external ?? []), ...(iskAccount.data?.internal ?? [])].map((a) =>
          getIskAddressTxs(a.address),
        ),
      );
      const map = new Map<string, IskMempoolTx>();
      for (const list of all) for (const tx of list) map.set(tx.txid, tx);
      return [...map.values()].sort(
        (a, b) => (b.status.block_time ?? 0) - (a.status.block_time ?? 0),
      );
    },
  });
  const iskOwnAddresses = new Set([
    ...(iskAccount.data?.external.map((a) => a.address) ?? []),
    ...(iskAccount.data?.internal.map((a) => a.address) ?? []),
  ]);

  // BTC data
  const btcEnabled = enabled.includes("btc");
  const fetchBtcPrice = useServerFn(getBtcPriceUsd);
  const btcAccount = useQuery({
    queryKey: ["btc-account", BTC_DEFAULT_KIND, root?.neutered().toBase58().slice(0, 24)],
    enabled: !!root && !!unlocked && btcEnabled,
    queryFn: () => scanBtcAccount(root!, BTC_DEFAULT_KIND),
  });
  const btcPrice = useQuery({
    queryKey: ["btc-price"],
    queryFn: () => fetchBtcPrice(),
    staleTime: 10 * 60_000,
    enabled: btcEnabled,
  });
  const btcTxs = useQuery({
    queryKey: ["btc-txs", btcAccount.data?.external.map((a) => a.address).join(",")],
    enabled: !!btcAccount.data && btcEnabled,
    queryFn: async () => {
      const all = await Promise.all(
        [...(btcAccount.data?.external ?? []), ...(btcAccount.data?.internal ?? [])].map((a) =>
          getBtcAddressTxs(a.address),
        ),
      );
      const map = new Map<string, BtcMempoolTx>();
      for (const list of all) for (const tx of list) map.set(tx.txid, tx);
      return [...map.values()].sort(
        (a, b) => (b.status.block_time ?? 0) - (a.status.block_time ?? 0),
      );
    },
  });
  const btcOwnAddresses = new Set([
    ...(btcAccount.data?.external.map((a) => a.address) ?? []),
    ...(btcAccount.data?.internal.map((a) => a.address) ?? []),
  ]);

  // LTC data
  const ltcEnabled = enabled.includes("ltc");
  const fetchLtcPrice = useServerFn(getLtcPriceUsd);
  const ltcAccount = useQuery({
    queryKey: ["ltc-account", LTC_DEFAULT_KIND, root?.neutered().toBase58().slice(0, 24)],
    enabled: !!root && !!unlocked && ltcEnabled,
    queryFn: () => scanLtcAccount(root!, LTC_DEFAULT_KIND),
  });
  const ltcPrice = useQuery({
    queryKey: ["ltc-price"],
    queryFn: () => fetchLtcPrice(),
    staleTime: 10 * 60_000,
    enabled: ltcEnabled,
  });
  const ltcTxs = useQuery({
    queryKey: ["ltc-txs", ltcAccount.data?.external.map((a) => a.address).join(",")],
    enabled: !!ltcAccount.data && ltcEnabled,
    queryFn: async () => {
      const all = await Promise.all(
        [...(ltcAccount.data?.external ?? []), ...(ltcAccount.data?.internal ?? [])].map((a) =>
          getLtcAddressTxs(a.address),
        ),
      );
      const map = new Map<string, LtcMempoolTx>();
      for (const list of all) for (const tx of list) map.set(tx.txid, tx);
      return [...map.values()].sort(
        (a, b) => (b.status.block_time ?? 0) - (a.status.block_time ?? 0),
      );
    },
  });
  const ltcOwnAddresses = new Set([
    ...(ltcAccount.data?.external.map((a) => a.address) ?? []),
    ...(ltcAccount.data?.internal.map((a) => a.address) ?? []),
  ]);

  // DOGE data
  const dogeEnabled = enabled.includes("doge");
  const fetchDogePrice = useServerFn(getDogePriceUsd);
  const dogeAccount = useQuery({
    queryKey: ["doge-account", DOGE_DEFAULT_KIND, root?.neutered().toBase58().slice(0, 24)],
    enabled: !!root && !!unlocked && dogeEnabled,
    queryFn: () => scanDogeAccount(root!, DOGE_DEFAULT_KIND),
  });
  const dogePrice = useQuery({
    queryKey: ["doge-price"],
    queryFn: () => fetchDogePrice(),
    staleTime: 10 * 60_000,
    enabled: dogeEnabled,
  });
  const dogeTxs = useQuery({
    queryKey: ["doge-txs", dogeAccount.data?.external.map((a) => a.address).join(",")],
    enabled: !!dogeAccount.data && dogeEnabled,
    queryFn: async () => {
      const all = await Promise.all(
        [...(dogeAccount.data?.external ?? []), ...(dogeAccount.data?.internal ?? [])].map((a) =>
          getDogeAddressTxs(a.address),
        ),
      );
      const map = new Map<string, DogeMempoolTx>();
      for (const list of all) for (const tx of list) map.set(tx.txid, tx);
      return [...map.values()].sort(
        (a, b) => (b.status.block_time ?? 0) - (a.status.block_time ?? 0),
      );
    },
  });
  const dogeOwnAddresses = new Set([
    ...(dogeAccount.data?.external.map((a) => a.address) ?? []),
    ...(dogeAccount.data?.internal.map((a) => a.address) ?? []),
  ]);

  // TRON data
  const tronEnabled = enabled.includes("tron");
  const tronAddress = useMemo(() => (root ? deriveTronAccount(root).address : null), [root]);
  const tron = useTronData(tronAddress, !!unlocked && tronEnabled);
  const tronTokenRows = TRC20_TOKENS.map((t, i) => ({
    symbol: t.symbol,
    decimals: t.decimals,
    amount: tron.tokens[i]?.data ?? null,
  }));

  // Solana native SOL data. The Ed25519 keypair is created only while unlocked.
  const solanaEnabled = enabled.includes("solana");
  const solanaAccount = useMemo(() => (seed ? deriveSolanaAccount(seed) : null), [seed]);
  const solana = useSolanaData(solanaAccount?.address ?? null, !!unlocked && solanaEnabled);

  // EVM data (only for enabled EVM chains)
  const evmEnabled = enabled.filter((c) => c in EVM_CHAINS) as EvmChainId[];
  const evmAddress = useMemo(() => (root ? deriveEvmAccount(root).address : null), [root]);
  // Prices are cheap and needed for portfolio total. Long stale time.
  const allPrices = useQuery({
    queryKey: ["all-prices"],
    queryFn: () => fetchAllPrices(),
    staleTime: 10 * 60_000,
    enabled: evmEnabled.length > 0 || solanaEnabled,
  });
  // Native balances always run for all enabled EVM chains so the portfolio
  // total is complete on open. One RPC call each = cheap.
  const evmBalances = useQueries({
    queries: evmEnabled.map((id) => ({
      queryKey: ["evm-balance", id, evmAddress],
      enabled: !!evmAddress,
      queryFn: () => evmClient(id).getBalance({ address: evmAddress! }),
      // Keep tiles live: poll every 30s and retry transient RPC hiccups.
      staleTime: 15_000,
      refetchInterval: 30_000,
      retry: 3,
      retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 8000),
    })),

  });

  // Home total: native + stables across the first 20 derived EVM addresses.
  const evmTotals = useEvmPortfolioTotals(root ?? null, evmEnabled, !!unlocked);
  // TSD (Omni property 39) across every TXC address, counted at $1.
  const fetchTsdTotal = useServerFn(getTxcTokenBalancesForAddresses);
  const tsdAddrKey = [...ownAddresses].sort().join(",");
  const tsdTotal = useQuery({
    queryKey: ["portfolio-tsd", tsdAddrKey],
    enabled: !!unlocked && enabled.includes("txc") && ownAddresses.size > 0,
    queryFn: () => fetchTsdTotal({ data: { addresses: [...ownAddresses], propertyIds: [39] } }),
    staleTime: 60_000,
  });
  const tsdUsd = Number(BigInt(tsdTotal.data?.[39] ?? "0")) / 1e8;

  // Watch-only balances + tx history. Balance query is always on so the
  // tile shows a number without needing to swipe to it; history only fires
  // when the tile is actually the active one (single-address = 1 API call
  // either way, but we still avoid the burst on cold open with many entries).
  const watchStats = useQueries({
    queries: watchList.map((w) => ({
      queryKey: ["watch-stats", w.chain, w.address],
      queryFn: () => watchApi(w.chain).getAddressStats(w.address),
    })),
  });
  const watchTxs = useQueries({
    queries: watchList.map((w) => ({
      queryKey: ["watch-txs", w.chain, w.address],
      enabled: !!w.address,
      queryFn: () => watchApi(w.chain).getAddressTxs(w.address),
    })),
  });

  /** Latest USD price for a watch-only tile's chain (null when unknown). */
  const watchPriceUsd = (c: WatchWallet["chain"]): number | null =>
    (c === "txc"
      ? price.data?.usd
      : c === "isk"
        ? iskPrice.data?.usd
        : c === "btc"
          ? btcPrice.data?.usd
          : c === "ltc"
            ? ltcPrice.data?.usd
            : dogePrice.data?.usd) ?? null;

  // Long-press to remove a watch-only entry (chain tiles use reorder sheet).
  const [watchRemove, setWatchRemove] = useState<WatchWallet | null>(null);
  const [wifRemove, setWifRemove] = useState<WifWalletEntry | null>(null);

  // Balances for imported WIF wallets — chain-aware.
  const wifStats = useQueries({
    queries: wifList.map((w) => ({
      queryKey: ["wif-stats", w.chain, w.address],
      queryFn: () => wifApi(w.chain).getAddressStats(w.address),
      staleTime: 30_000,
    })),
  });
  const wifTxs = useQueries({
    queries: wifList.map((w) => ({
      queryKey: ["wif-txs", w.chain, w.address],
      enabled: !!w.address,
      queryFn: () => wifApi(w.chain).getAddressTxs(w.address),
    })),
  });

  // ---------- Tron / EVM history at page level (merged activity) ----------
  const tronHistory = useQuery({
    queryKey: ["tron-history", tronAddress],
    enabled: !!tronAddress && tronEnabled,
    queryFn: () => getTronHistory(tronAddress!),
    staleTime: 20_000,
  });
  const fetchEvmHistory = useServerFn(getEvmHistory);
  const evmHistories = useQueries({
    queries: evmEnabled.map((id) => ({
      queryKey: ["evm-history", id, evmAddress],
      enabled: !!evmAddress,
      queryFn: () => fetchEvmHistory({ data: { chain: id, address: evmAddress! } }),
      staleTime: 20_000,
      refetchInterval: 45_000,
    })),
  });
  const [hideSpam] = useFeature("hideSpamTokens");

  // ---------- per-wallet breakdown under the big total ----------
  const UTXO = {
    txc: { q: account, priceUsd: price.data?.usd ?? null },
    isk: { q: iskAccount, priceUsd: iskPrice.data?.usd ?? null },
    btc: { q: btcAccount, priceUsd: btcPrice.data?.usd ?? null },
    ltc: { q: ltcAccount, priceUsd: ltcPrice.data?.usd ?? null },
    doge: { q: dogeAccount, priceUsd: dogePrice.data?.usd ?? null },
  } as const;
  type UtxoChain = keyof typeof UTXO;

  const breakdown: BreakdownRow[] = slots.map((slot, i) => {
    const select = () => setActiveIdx(i);
    const selected = i === activeIdx;
    if (slot.kind === "chain") {
      const c = slot.chain;
      if (c in UTXO) {
        const u = UTXO[c as UtxoChain];
        const meta = WATCH_CHAIN_META[c as UtxoChain];
        const sats = u.q.data?.balanceSats;
        const coinUsd = sats != null && u.priceUsd != null ? meta.toCoin(sats) * u.priceUsd : null;
        const withTsd = c === "txc" && tsdUsd > 0;
        const usd = coinUsd != null ? coinUsd + (withTsd ? tsdUsd : 0) : null;
        return {
          key: `c:${c}`,
          label: getChainLabel(c),
          sub: withTsd ? `incl. ${tsdUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })} TSD` : undefined,
          amountText: sats != null ? `${meta.formatCompact(sats)} ${meta.ticker}` : u.q.isLoading ? "…" : "Unavailable",
          fiatText: usd != null ? formatFiat(usd) : null,
          loading: u.q.isLoading,
          selected,
          onSelect: select,
          onDetails: () => setTileOpen(c),
          chain: c,
          usd,
          coinAmount: sats != null ? meta.toCoin(sats) : undefined,
          ticker: meta.ticker,
        };

      }
      if (c in EVM_CHAINS) {
        const idx = evmEnabled.indexOf(c as EvmChainId);
        const agg = evmTotals[c]?.data ?? null;
        const wei = agg ? agg.nativeWei : (evmBalances[idx]?.data ?? null);
        const m = EVM_CHAINS[c as EvmChainId];
        const px = allPrices.data?.prices?.[m.priceSymbol] ?? null;
        const nativeUsd = wei != null && px != null ? (Number(wei) / 1e18) * px : null;
        const usd = nativeUsd != null ? nativeUsd + (agg?.stableUsd ?? 0) : null;
        const stableParts = agg
          ? Object.entries(agg.stables).map(([sym, v]) => `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${sym}`)
          : [];
        return {
          key: `c:${c}`,
          label: getChainLabel(c),
          sub: agg ? [`20 addresses`, ...stableParts].join(" · ") : undefined,
          amountText: wei != null
            ? `${formatEth(wei)} ${m.nativeSymbol}`
            : evmBalances[idx]?.isLoading ? "…" : "Unavailable",
          fiatText: usd != null ? formatFiat(usd) : null,
          loading: (evmBalances[idx]?.isLoading ?? true) || (evmTotals[c]?.loading ?? false),
          selected,
          onSelect: select,
          onDetails: () => setTileOpen(c),
          chain: c,
          usd,
          coinAmount: wei != null ? Number(wei) / 1e18 : null,
          ticker: m.nativeSymbol,
        };
      }
      if (c === "tron") {
        const sun = tron.balance.data ?? null;
        const px = tron.price.data?.usd ?? null;
        const usd = sun != null && px != null ? sunToTrx(sun) * px : null;
        return {
          key: "c:tron",
          label: getChainLabel("tron"),
          amountText: sun != null ? formatTrx(sun) : tron.balance.isLoading ? "…" : "Unavailable",
          fiatText: usd != null ? formatFiat(usd) : null,
          loading: tron.balance.isLoading,
          selected,
          onSelect: select,
          onDetails: () => setTileOpen("tron"),
          chain: "tron",
          usd,
          coinAmount: sun != null ? sunToTrx(sun) : null,
          ticker: "TRX",
        };
      }
      const lam = solana.balance.data ?? null;
      const solPx = allPrices.data?.prices?.SOL ?? null;
      const usd = lam != null && solPx != null ? (lam / 1e9) * solPx : null;
      return {
        key: "c:solana",
        label: getChainLabel("solana"),
        amountText: lam != null ? `${formatSol(lam)} SOL` : solana.balance.isLoading ? "…" : "Unavailable",
        fiatText: usd != null ? formatFiat(usd) : null,
        loading: solana.balance.isLoading,
        selected,
        onSelect: select,
        onDetails: () => setTileOpen("solana"),
        chain: "solana",
        usd,
        coinAmount: lam != null ? lam / 1e9 : null,
        ticker: "SOL",
      };

    }
    if (slot.kind === "watch") {
      const w = slot.watch;
      const idx = watchList.findIndex((x) => x.id === w.id);
      const meta = WATCH_CHAIN_META[w.chain];
      const sats = watchStatsSats(watchStats[idx]?.data);
      const px = watchPriceUsd(w.chain);
      return {
        key: `w:${w.id}`,
        label: w.label,
        sub: `Watch-only · ${meta.ticker}`,
        amountText: sats != null ? `${meta.formatCompact(sats)} ${meta.ticker}` : "Unavailable",
        fiatText: sats != null && px != null ? formatFiat(meta.toCoin(sats) * px) : null,
        loading: watchStats[idx]?.isLoading ?? true,
        selected,
        onSelect: select,
        onDetails: () => setWatchRemove(w),
      };
    }
    const w = slot.wif;
    const idx = wifList.findIndex((x) => x.id === w.id);
    const meta = WATCH_CHAIN_META[w.chain];
    const sats = watchStatsSats(wifStats[idx]?.data);
    const px = watchPriceUsd(w.chain);
    return {
      key: `k:${w.id}`,
      label: w.label,
      sub: `Imported key · ${meta.ticker}`,
      amountText: sats != null ? `${meta.formatCompact(sats)} ${meta.ticker}` : "Unavailable",
      fiatText: sats != null && px != null ? formatFiat(meta.toCoin(sats) * px) : null,
      loading: wifStats[idx]?.isLoading ?? true,
      selected,
      onSelect: select,
      onDetails: () => setWifRemove(w),
    };
  });

  // Total = sum of every wallet we could price.
  const totals = (() => {
    let sum = 0;
    let priced = 0;
    let loading = false;
    slots.forEach((slot, i) => {
      const row = breakdown[i];
      if (row?.loading) loading = true;
    });
    for (const row of breakdown) {
      if (row.fiatText == null) continue;
      priced += 1;
    }
    // Recompute numerically from the same sources (fiatText is display-only).
    for (const slot of slots) {
      if (slot.kind === "chain") {
        const c = slot.chain;
        if (c in UTXO) {
          const u = UTXO[c as UtxoChain];
          const meta = WATCH_CHAIN_META[c as UtxoChain];
          if (u.q.data && u.priceUsd != null) sum += meta.toCoin(u.q.data.balanceSats) * u.priceUsd;
          if (c === "txc") sum += tsdUsd;
          continue;
        }
        if (c in EVM_CHAINS) {
          const idx = evmEnabled.indexOf(c as EvmChainId);
          const agg = evmTotals[c]?.data ?? null;
          const wei = agg ? agg.nativeWei : (evmBalances[idx]?.data ?? null);
          const px = allPrices.data?.prices?.[EVM_CHAINS[c as EvmChainId].priceSymbol] ?? null;
          if (wei != null && px != null) sum += (Number(wei) / 1e18) * px;
          sum += agg?.stableUsd ?? 0;
          continue;
        }
        if (c === "tron") {
          const px = tron.price.data?.usd ?? null;
          if (tron.balance.data != null && px != null) sum += sunToTrx(tron.balance.data) * px;
          continue;
        }
        const solPx = allPrices.data?.prices?.SOL ?? null;
        if (solana.balance.data != null && solPx != null) sum += (solana.balance.data / 1e9) * solPx;
        continue;
      }
      const entry = slot.kind === "watch" ? slot.watch : slot.wif;
      const list = slot.kind === "watch" ? watchList : wifList;
      const stats = slot.kind === "watch" ? watchStats : wifStats;
      const idx = list.findIndex((x) => x.id === entry.id);
      const meta = WATCH_CHAIN_META[entry.chain];
      const sats = watchStatsSats(stats[idx]?.data);
      const px = watchPriceUsd(entry.chain);
      if (sats != null && px != null) sum += meta.toCoin(sats) * px;
    }
    const incomplete = slots.some((slot) => {
      if (slot.kind === "chain") {
        const c = slot.chain;
        if (c in UTXO) {
          const q = UTXO[c as UtxoChain].q;
          return (q.isError && !q.data) || (c === "txc" && tsdTotal.isError && !tsdTotal.data);
        }
        if (c in EVM_CHAINS) {
          const idx = evmEnabled.indexOf(c as EvmChainId);
          const q = evmBalances[idx];
          const aggregate = evmTotals[c];
          return (q?.isError && !q.data) || (aggregate?.error && !aggregate.data);
        }
        if (c === "tron") return tron.balance.isError && !tron.balance.data;
        return solana.balance.isError && !solana.balance.data;
      }
      const entry = slot.kind === "watch" ? slot.watch : slot.wif;
      const list = slot.kind === "watch" ? watchList : wifList;
      const stats = slot.kind === "watch" ? watchStats : wifStats;
      const q = stats[list.findIndex((x) => x.id === entry.id)];
      return q?.isError && !q.data;
    });
    if (tsdTotal.isLoading) loading = true;
    return {
      text: incomplete ? "Unavailable" : loading ? "…" : priced === 0 ? "—" : formatFiat(sum),
      loading,
    };
  })();

  const refreshAll = async () => {
    if (refreshing) return;
    setRefreshing(true);
    const started = Date.now();
    try {
      // Refetch everything now (not just mark stale), including cached totals.
      await qc.refetchQueries({ type: "active" }, { throwOnError: true });
      toast.success("Balances updated");
    } catch {
      toast.error("Couldn't refresh some balances — try again");
    } finally {
      const wait = Math.max(0, 600 - (Date.now() - started));
      setTimeout(() => setRefreshing(false), wait);
    }
  };

  // ---------- one merged activity feed across every wallet ----------
  const activity: ActivityRow[] = [];

  if (enabled.includes("txc")) {
    for (const tx of (txs.data ?? []).slice(0, 50)) {
      const inSum = tx.vin
        .filter((v) => v.prevout?.scriptpubkey_address && ownAddresses.has(v.prevout.scriptpubkey_address))
        .reduce((s, v) => s + (v.prevout?.value ?? 0), 0);
      const outToOwn = tx.vout
        .filter((v) => v.scriptpubkey_address && ownAddresses.has(v.scriptpubkey_address))
        .reduce((s, v) => s + v.value, 0);
      const net = outToOwn - inSum;
      const omni = decodeOmniSend(tx);
      const omniMine =
        omni &&
        ((omni.sender && ownAddresses.has(omni.sender)) ||
          (omni.reference && ownAddresses.has(omni.reference)));
      const omniIncoming =
        !!omni &&
        !!omni.reference &&
        ownAddresses.has(omni.reference) &&
        !(omni.sender && ownAddresses.has(omni.sender));
      const meta = omni && omniMine ? omniMetaFor(omni.propertyId) : null;
      const incoming = meta ? omniIncoming : net > 0;
      const omniInvalid =
        !!meta && omniValidity.data?.[tx.txid]?.valid === false
          ? omniValidity.data[tx.txid].reason ?? "Rejected by Omni Layer"
          : null;
      activity.push({
        id: `txc:${tx.txid}`,
        chainLabel: "TXC",
        title: `${incoming ? "Received" : "Sent"}${meta ? ` ${meta.symbol}` : ""}`,
        timeMs: tx.status.block_time ? tx.status.block_time * 1000 : null,
        pending: !tx.status.confirmed,
        note: omniInvalid ?? undefined,
        badge: meta?.symbol,
        amountText:
          meta && omni
            ? `${formatTokenAmount(omni.amount, meta.divisible)} ${meta.symbol}`
            : formatTxc(Math.abs(net)),
        incoming,
        onOpen: () => setDetail({ kind: "txc", tx, net, incoming }),
      });
    }
  }

  const forkChains: { chain: "isk" | "btc" | "ltc" | "doge"; txs: unknown; own: Set<string> }[] = [];
  if (enabled.includes("isk")) forkChains.push({ chain: "isk", txs: iskTxs.data, own: iskOwnAddresses });
  if (enabled.includes("btc")) forkChains.push({ chain: "btc", txs: btcTxs.data, own: btcOwnAddresses });
  if (enabled.includes("ltc")) forkChains.push({ chain: "ltc", txs: ltcTxs.data, own: ltcOwnAddresses });
  if (enabled.includes("doge")) forkChains.push({ chain: "doge", txs: dogeTxs.data, own: dogeOwnAddresses });
  for (const f of forkChains) {
    const meta = WATCH_CHAIN_META[f.chain];
    for (const row of utxoActivityRows({
      prefix: f.chain,
      chainLabel: meta.ticker,
      ticker: meta.ticker,
      format: meta.formatCompact,
      txs: (f.txs as AnyBtcForkTx[] | undefined) ?? null,
      own: f.own,
      onOpen: (tx, net, incoming) => setDetail(utxoTxDetail(f.chain, tx, net, incoming)),
    }))
      activity.push(row);
  }

  watchList.forEach((w, i) => {
    const meta = WATCH_CHAIN_META[w.chain];
    for (const row of utxoActivityRows({
      prefix: `watch:${w.id}`,
      chainLabel: `${meta.ticker} · watch`,
      ticker: meta.ticker,
      format: meta.formatCompact,
      txs: (watchTxs[i]?.data as AnyBtcForkTx[] | undefined) ?? null,
      own: new Set([w.address]),
      onOpen: (tx, net, incoming) =>
        setDetail(
          w.chain === "txc"
            ? { kind: "txc", tx: tx as MempoolTx, net, incoming }
            : utxoTxDetail(w.chain, tx, net, incoming),
        ),
    }))
      activity.push(row);
  });

  wifList.forEach((w, i) => {
    const meta = WATCH_CHAIN_META[w.chain];
    for (const row of utxoActivityRows({
      prefix: `wif:${w.id}`,
      chainLabel: `${meta.ticker} · key`,
      ticker: meta.ticker,
      format: meta.formatCompact,
      txs: (wifTxs[i]?.data as AnyBtcForkTx[] | undefined) ?? null,
      own: new Set([w.address]),
      onOpen: (tx, net, incoming) =>
        setDetail(
          w.chain === "txc"
            ? { kind: "txc", tx: tx as MempoolTx, net, incoming }
            : utxoTxDetail(w.chain, tx, net, incoming),
        ),
    }))
      activity.push(row);
  });

  evmEnabled.forEach((id, i) => {
    const transfers = evmHistories[i]?.data?.transfers ?? [];
    for (const t of hideSpam ? transfers.filter((x) => !x.spam) : transfers) {
      activity.push({
        id: `evm:${id}:${t.hash}:${t.asset}:${t.value}`,
        chainLabel: CHAIN_META[id].name,
        title: `${t.outgoing ? "Sent" : "Received"} ${t.asset}`,
        timeMs: t.timestamp ? Date.parse(t.timestamp) : null,
        amountText: `${t.value} ${t.asset}`,
        incoming: !t.outgoing,
        onOpen: () => setDetail({ kind: "evm", chain: id, transfer: t }),
      });
    }
  });

  if (tronEnabled) {
    for (const t of tronHistory.data ?? []) {
      const incoming = t.to === tronAddress;
      const amt = Number(t.value) / 10 ** t.decimals;
      activity.push({
        id: `tron:${t.txid}:${t.symbol}:${t.value}`,
        chainLabel: "TRON",
        title: `${incoming ? "Received" : "Sent"} ${t.symbol}`,
        timeMs: t.timestamp,
        pending: !t.confirmed,
        amountText: `${amt.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${t.symbol}`,
        incoming,
        href: `https://tronscan.org/#/transaction/${t.txid}`,
      });
    }
  }

  if (solanaEnabled) {
    for (const t of solana.history.data ?? []) {
      activity.push({
        id: `sol:${t.signature}`,
        chainLabel: "SOL",
        title: `${t.incoming ? "Received" : "Sent"} SOL`,
        timeMs: t.blockTime ? t.blockTime * 1000 : null,
        amountText: `${formatSol(t.lamports)} SOL`,
        incoming: t.incoming,
        href: `https://solscan.io/tx/${encodeURIComponent(t.signature)}`,
      });
    }
  }

  const activityLoading =
    txs.isLoading ||
    iskTxs.isLoading ||
    btcTxs.isLoading ||
    ltcTxs.isLoading ||
    dogeTxs.isLoading ||
    tronHistory.isLoading ||
    evmHistories.some((q) => q.isLoading) ||
    solana.history.isLoading;

  return (
    <main className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
        <div className="mx-auto max-w-3xl w-full flex-1">
          {/* Big total + expandable per-wallet breakdown */}
          <BalanceHero
            totalText={totals.text}
            loading={totals.loading}
            rows={breakdown}
            onRefresh={() => void refreshAll()}
            refreshing={refreshing}
          />

          <CashoutActions
            txcSources={txcSources}
            evmAddress={evmAddress}
            {...(account.data ? { txcUtxos: account.data.utxos, txcReceiveAddress: account.data.nextReceiveAddress } : {})}
          />


          {/* Optional merchant linking tile */}
          <NectarLinkCard compact hideWhenLinked />

          <div className="px-4 pt-4">
            <Button asChild variant="ghost" className="w-full justify-between border-y border-border/60 py-6 text-sm font-semibold">
              <Link to="/wallet">
                Continue to wallet
                <ChevronRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>

          {/* Shared history across every supported chain */}
          <UnifiedActivity rows={activity} loading={activityLoading} error={
            txs.isError ||
            iskTxs.isError ||
            btcTxs.isError ||
            ltcTxs.isError ||
            dogeTxs.isError ||
            tronHistory.isError ||
            solana.history.isError ||
            evmHistories.some((q) => q.isError || q.data?.unavailable) ||
            watchTxs.some((q) => q.isError) ||
            wifTxs.some((q) => q.isError)
          } />
        </div>


      </div>
      <TxDetailSheet detail={detail} onClose={() => setDetail(null)} />
      <WifRemoveDialog entry={wifRemove} onClose={() => setWifRemove(null)} />
      {tileOpen === "txc" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="txc"
          balanceText={account.data ? `${formatTxc(account.data.balanceSats)} TXC` : account.isLoading ? "…" : "Unavailable"}
          fiatText={
            account.data && price.data?.usd != null
              ? formatFiat(satsToTxc(account.data.balanceSats) * price.data.usd)
              : null
          }
          receiveAddress={account.data?.nextReceiveAddress ?? null}
          txCount={txs.data?.length ?? null}
        />
      )}
      {tileOpen === "isk" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="isk"
          balanceText={iskAccount.data ? formatIsk(iskAccount.data.balanceSats) : iskAccount.isLoading ? "…" : "Unavailable"}
          fiatText={
            iskAccount.data && iskPrice.data?.usd != null
              ? formatFiat(satsToIsk(iskAccount.data.balanceSats) * iskPrice.data.usd)
              : null
          }
          receiveAddress={iskAccount.data?.nextReceiveAddress ?? null}
          txCount={iskTxs.data?.length ?? null}
        />
      )}
      {tileOpen === "btc" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="btc"
          balanceText={btcAccount.data ? formatBtc(btcAccount.data.balanceSats) : "Unavailable"}
          fiatText={
            btcAccount.data && btcPrice.data?.usd != null
              ? formatFiat(satsToBtc(btcAccount.data.balanceSats) * btcPrice.data.usd)
              : null
          }
          receiveAddress={btcAccount.data?.nextReceiveAddress ?? null}
          txCount={btcTxs.data?.length ?? null}
        />
      )}
      {tileOpen === "ltc" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="ltc"
          balanceText={ltcAccount.data ? formatLtc(ltcAccount.data.balanceSats) : "Unavailable"}
          fiatText={
            ltcAccount.data && ltcPrice.data?.usd != null
              ? formatFiat(satsToLtc(ltcAccount.data.balanceSats) * ltcPrice.data.usd)
              : null
          }
          receiveAddress={ltcAccount.data?.nextReceiveAddress ?? null}
          txCount={ltcTxs.data?.length ?? null}
        />
      )}
      {tileOpen === "doge" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="doge"
          balanceText={dogeAccount.data ? formatDoge(dogeAccount.data.balanceSats) : "Unavailable"}
          fiatText={
            dogeAccount.data && dogePrice.data?.usd != null
              ? formatFiat(satsToDoge(dogeAccount.data.balanceSats) * dogePrice.data.usd)
              : null
          }
          receiveAddress={dogeAccount.data?.nextReceiveAddress ?? null}
          txCount={dogeTxs.data?.length ?? null}
        />
      )}
      {tileOpen === "tron" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="tron"
          address={tronAddress}
          balanceText={tron.balance.data != null ? formatTrx(tron.balance.data) : tron.balance.isLoading ? "…" : "Unavailable"}
          fiatText={
            tron.balance.data != null && tron.price.data?.usd != null
              ? formatFiat(sunToTrx(tron.balance.data) * tron.price.data.usd)
              : null
          }
          txCount={null}
        />
      )}
      {tileOpen === "solana" && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="solana"
          address={solanaAccount?.address ?? null}
          balanceText={solana.balance.data != null ? `${formatSol(solana.balance.data)} SOL` : solana.balance.isLoading ? "…" : "Unavailable"}
          fiatText={solana.balance.data != null && allPrices.data?.prices?.SOL != null ? formatFiat((solana.balance.data / 1e9) * allPrices.data.prices.SOL) : null}
          txCount={solana.history.data?.length ?? null}
        />
      )}
      {tileOpen && tileOpen !== "txc" && tileOpen !== "btc" && tileOpen !== "isk" && tileOpen !== "ltc" && tileOpen !== "doge" && tileOpen !== "tron" && tileOpen !== "solana" && tileOpen in EVM_CHAINS && (
        <WalletDetailSheet
          open
          onClose={() => setTileOpen(null)}
          kind="evm"
          chainId={tileOpen as EvmChainId}
          address={evmAddress}
          balanceText={(() => {
            const idx = evmEnabled.indexOf(tileOpen as EvmChainId);
            const wei = evmBalances[idx]?.data ?? null;
            const sym = EVM_CHAINS[tileOpen as EvmChainId].nativeSymbol;
            return wei != null ? `${formatEth(wei)} ${sym}` : "Unavailable";
          })()}
          fiatText={(() => {
            const idx = evmEnabled.indexOf(tileOpen as EvmChainId);
            const wei = evmBalances[idx]?.data ?? null;
            const p = allPrices.data?.prices?.[EVM_CHAINS[tileOpen as EvmChainId].priceSymbol];
            if (wei == null || p == null) return null;
            return formatFiat((Number(wei) / 1e18) * p);
          })()}
        />
      )}
      <WatchRemoveDialog wallet={watchRemove} onClose={() => setWatchRemove(null)} />
    </main>
  );
}

function BottomActions({ chain }: { chain: ChainId }) {
  if (chain === "txc") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "isk") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/isk/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/isk/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "btc") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/btc/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/btc/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "ltc") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/ltc/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/ltc/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "doge") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/doge/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/doge/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "tron") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/tron/receive">
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/tron/send">
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }
  if (chain === "solana") {
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/solana/receive"><QrCode className="h-4 w-4 mr-2" /> Receive</Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/solana/send"><Send className="h-4 w-4 mr-2" /> Send</Link>
        </Button>
      </>
    );
  }
  if (chain in EVM_CHAINS) {
    const c = chain as EvmChainId;
    return (
      <>
        <Button asChild size="lg" variant="outline" className="flex-1">
          <Link to="/wallet/evm/$chain/receive" params={{ chain: c }}>
            <QrCode className="h-4 w-4 mr-2" /> Receive
          </Link>
        </Button>
        <Button asChild size="lg" className="flex-1">
          <Link to="/wallet/evm/$chain/send" params={{ chain: c }}>
            <Send className="h-4 w-4 mr-2" /> Send
          </Link>
        </Button>
      </>
    );
  }


  return (
    <>
      <Button size="lg" variant="outline" disabled className="flex-1">
        <QrCode className="h-4 w-4 mr-2" /> Coming soon
      </Button>
      <Button size="lg" disabled className="flex-1">
        <Send className="h-4 w-4 mr-2" /> Coming soon
      </Button>
    </>
  );
}

function TxcTile({
  balanceSats,
  loading,
  priceUsd,
  onRefresh,
  refreshing,
  label,
  onOpenDetails,
}: {
  balanceSats: number;
  loading: boolean;
  priceUsd: number | null;
  onRefresh: () => void;
  refreshing: boolean;
  label: string;
  onOpenDetails: () => void;
}) {
  const [hidden] = useHideBalances();
  const balanceUsd = balanceSats != null && priceUsd != null ? satsToTxc(balanceSats) * priceUsd : null;
  const balText = balanceSats != null ? formatTxcCompact(balanceSats) : loading ? "..." : "Unavailable";
  const fiatText = balanceSats == null
    ? loading ? "…" : "Unavailable"
    : balanceUsd != null ? formatFiat(balanceUsd) : "Price unavailable";
  return (
    <button
      type="button"
      onClick={onOpenDetails}
      className="w-full text-left rounded-2xl bg-gradient-to-br from-amber-600 via-orange-700 to-amber-900 p-6 text-white shadow-xl shadow-amber-950/30 active:scale-[0.99] transition-transform"
    >
      <div className="flex items-center justify-between">
        <p className="text-sm text-amber-100/80">{label}</p>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            onRefresh();
          }}
          className="text-amber-100/80 hover:text-white"
          aria-label="Refresh"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
        </span>
      </div>
      <p className="mt-3 text-[10px] uppercase tracking-widest text-amber-100/70">Native</p>
      <p className="mt-0.5 text-4xl font-bold tracking-tight">
        {hidden ? maskAmount(balText) : balText}
        <span className="ml-2 text-2xl font-semibold opacity-90">TXC</span>
      </p>
      <p className="text-amber-100/80 text-sm">
        {hidden ? maskAmount(fiatText) : fiatText}
      </p>
      <div className="mt-3 pt-3 border-t border-white/15">
        <p className="text-[10px] uppercase tracking-widest text-amber-100/70">Chain total</p>
        <p className="text-lg font-semibold">
          {hidden ? maskAmount(fiatText) : fiatText}
        </p>
      </div>
    </button>
  );
}

/**
 * Imported wallets often hold coins on the old app's derivation paths
 * (Bitcoin's coin type, and/or native segwit). They're already scanned and
 * spendable — this just offers to move them onto the legacy 696969' path,
 * which is the only one Omni tokens work on.
 */
function OldPathBanner({
  branches,
}: {
  branches?: { kind: string; balanceSats: number; usedAddresses: number }[];
}) {
  const [dismissed, setDismissed] = useState(false);
  const stray = (branches ?? []).filter((b) => b.kind !== "bip44" && b.balanceSats > 0);
  const total = stray.reduce((s, b) => s + b.balanceSats, 0);
  if (dismissed || stray.length === 0 || total <= 0) return null;
  return (
    <section className="mt-6 px-4">
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
        <p className="text-sm font-medium">Coins on an old address type</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {formatTxc(total)} TXC sits on derivation paths from your previous wallet. It's safe and
          spendable — move it to your main <span className="font-mono">T…</span> address so tokens
          like TSD work there too.
        </p>
        <div className="mt-3 flex items-center gap-3">
          <Link
            to="/wallet/txc/migrate"
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-amber-950"
          >
            Review & move
          </Link>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Not now
          </button>
        </div>
      </div>
    </section>
  );
}


function TxcTokens({
  addresses,
  readOnly = false,
  sendFromWifId,
  pendingIn,
}: {
  addresses: string[];
  /** Hides HD-only actions (old paths / consolidate). */
  readOnly?: boolean;
  /** Imported-key wallets can still spend their tokens via the WIF send route. */
  sendFromWifId?: string;
  /** Unconfirmed incoming amounts per property id, from the mempool. */
  pendingIn?: Map<number, bigint>;
}) {
  const localTokens = useEnabledTxcTokens();
  const { resolved: tokens } = useTxcTokenProps(localTokens);
  const fetchBalances = useServerFn(getTxcTokenBalancesForAddresses);
  const [hideSpam] = useFeature("hideSpamTokens");

  const [hidden] = useHideBalances();
  const enabled = addresses.length > 0 && tokens.length > 0;
  const pendingKey = pendingIn
    ? [...pendingIn.entries()].map(([k, v]) => `${k}:${v}`).join(",")
    : "";
  const balances = useQuery({
    queryKey: [
      "txc-token-balances",
      addresses.slice().sort().join(","),
      tokens.map((t) => t.id).join(","),
    ],
    enabled,
    queryFn: () =>
      fetchBalances({
        data: { addresses, propertyIds: tokens.map((t) => t.id) },
      }),
    staleTime: 10_000,
    // Keep token balances close to the mempool view: poll while something is
    // pending so the number flips the instant the transfer confirms.
    refetchInterval: pendingKey ? 10_000 : 30_000,
    refetchOnWindowFocus: true,
  });

  // A new pending transfer means the confirmed balance may be about to change.
  useEffect(() => {
    if (pendingKey) void balances.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);

  if (!enabled) return null;

  const rows = tokens.map((t) => {
    const raw = balances.data?.[t.id] ?? "0";
    const units = BigInt(raw);
    return { token: t, units, pending: pendingIn?.get(t.id) ?? 0n };
  });
  const visible = hideSpam
    ? rows.filter((r) => balances.isLoading || r.units > 0n || r.pending > 0n)
    : rows;
  const hiddenCount = rows.length - visible.length;


  return (
    <section className="mt-8 px-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">TXC tokens</h2>
        {!readOnly && (
          <div className="flex items-center gap-3">
            <Link
              to="/wallet/txc/migrate"
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Old paths
            </Link>
            <Link
              to="/wallet/txc/consolidate"
              search={{ token: undefined }}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Consolidate
            </Link>
            <Link
              to="/wallet/receive"
              search={{ asset: "tsd" }}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Receive
            </Link>
          </div>
        )}
      </div>

      <ul className="space-y-2">

        {visible.map(({ token: t, units, pending }) => {
          const amtStr = formatTokenAmount(units, t.divisible);
          const pendingStr =
            pending > 0n ? formatTokenAmount(pending, t.divisible) : null;
          const inner = (
            <>
              <div className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold bg-amber-500/15 text-amber-300">
                {t.symbol.slice(0, 2)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{t.symbol}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {t.name ?? "Omni #" + t.id} · #{t.id}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold">
                  {balances.isLoading && !balances.data
                    ? "…"
                    : hidden
                      ? maskAmount(amtStr)
                      : amtStr}
                </p>
                {pendingStr ? (
                  <p className="text-xs text-amber-400 inline-flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" />+
                    {hidden ? maskAmount(pendingStr) : pendingStr} pending
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {balances.isError && !balances.data ? "unavailable" : "—"}
                  </p>
                )}
              </div>

              {(!readOnly || sendFromWifId) && (
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              )}
            </>
          );
          return (
            <li key={t.id}>
              {sendFromWifId ? (
                <Link
                  to="/wallet/wif/$id/send"
                  params={{ id: sendFromWifId }}
                  search={{ to: undefined, amount: undefined, token: String(t.id) }}
                  className="flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 hover:bg-card transition-colors"
                >
                  {inner}
                </Link>
              ) : readOnly ? (
                <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3">
                  {inner}
                </div>
              ) : (
                <Link
                  to="/wallet/send"
                  search={{ token: String(t.id) }}
                  className="flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 hover:bg-card transition-colors"
                >
                  {inner}
                </Link>
              )}
            </li>
          );
        })}
        {readOnly && !sendFromWifId && visible.some((r) => r.units > 0n) && (
          <li className="text-xs text-muted-foreground pt-1">
            These token balances are view-only — Omni transfers need a legacy T… address with
            its private key.
          </li>
        )}
        {hideSpam && hiddenCount > 0 && (
          <li className="text-xs text-muted-foreground text-center pt-1">
            {hiddenCount} zero-balance {hiddenCount === 1 ? "token" : "tokens"} hidden
          </li>
        )}
      </ul>
    </section>
  );
}

const BTC_FORK_VARIANTS = {
  isk: {
    ticker: "ISK",
    gradient: "from-emerald-500 via-green-700 to-emerald-900",
    shadow: "shadow-emerald-950/30",
    subText: "text-emerald-50/80",
    subTextFaint: "text-emerald-50/70",
    mempoolHost: "mempool.iskandercoin.com",
    txLabel: "IskanderCoin",
    toCoin: satsToIsk,
    formatCompact: formatIskCompact,
    format: formatIsk,
  },
  btc: {
    ticker: "BTC",
    gradient: "from-orange-400 via-orange-600 to-amber-900",
    shadow: "shadow-orange-950/30",
    subText: "text-orange-50/80",
    subTextFaint: "text-orange-50/70",
    mempoolHost: "mempool.space",
    txLabel: "Bitcoin",
    toCoin: satsToBtc,
    formatCompact: formatBtcCompact,
    format: formatBtc,
  },
  ltc: {
    ticker: "LTC",
    gradient: "from-slate-500 via-slate-700 to-slate-900",
    shadow: "shadow-slate-950/30",
    subText: "text-slate-50/80",
    subTextFaint: "text-slate-50/70",
    mempoolHost: "litecoinspace.org",
    txLabel: "Litecoin",
    toCoin: satsToLtc,
    formatCompact: formatLtcCompact,
    format: formatLtc,
  },
  doge: {
    ticker: "DOGE",
    gradient: "from-yellow-500 via-amber-600 to-yellow-800",
    shadow: "shadow-amber-950/30",
    subText: "text-amber-50/80",
    subTextFaint: "text-amber-50/70",
    mempoolHost: "doge1.trezor.io",
    txLabel: "Dogecoin",
    toCoin: satsToDoge,
    formatCompact: formatDogeCompact,
    format: formatDoge,
  },
} as const;

type BtcForkVariant = keyof typeof BTC_FORK_VARIANTS;
type AnyBtcForkTx = IskMempoolTx | LtcMempoolTx | DogeMempoolTx | BtcMempoolTx;

/** Build the in-page detail sheet payload for any BTC-fork chain transaction. */
function utxoTxDetail(
  variant: BtcForkVariant,
  tx: AnyBtcForkTx,
  net: number,
  incoming: boolean,
): TxDetail {
  const v = BTC_FORK_VARIANTS[variant];
  return {
    kind: "utxo",
    tx,
    net,
    incoming,
    formatAmount: (sats) => v.format(sats),
    explorerTxUrl: (txid) => `https://${v.mempoolHost}/tx/${txid}`,
    explorerName: v.mempoolHost,
  };
}

function BtcForkTile({
  variant,
  balanceSats,
  loading,
  priceUsd,
  onRefresh,
  refreshing,
  label,
  onOpenDetails,
}: {
  variant: BtcForkVariant;
  balanceSats: number | null;
  loading: boolean;
  priceUsd: number | null;
  onRefresh: () => void;
  refreshing: boolean;
  label: string;
  onOpenDetails: () => void;
}) {
  const [hidden] = useHideBalances();
  const v = BTC_FORK_VARIANTS[variant];
  const balanceUsd = balanceSats != null && priceUsd != null ? v.toCoin(balanceSats) * priceUsd : null;
  const balText = balanceSats != null ? v.formatCompact(balanceSats) : loading ? "..." : "Unavailable";
  const fiatText = balanceSats == null
    ? loading ? "…" : "Unavailable"
    : balanceUsd != null ? formatFiat(balanceUsd) : "Price unavailable";
  return (
    <button
      type="button"
      onClick={onOpenDetails}
      className={`w-full text-left rounded-2xl bg-gradient-to-br ${v.gradient} p-6 text-white shadow-xl ${v.shadow} active:scale-[0.99] transition-transform`}
    >
      <div className="flex items-center justify-between">
        <p className={`text-sm ${v.subText}`}>{label}</p>
        <div className="flex items-center gap-2">
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onRefresh();
            }}
            className={`${v.subText} hover:text-white`}
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </span>
        </div>
      </div>

      <p className={`mt-3 text-[10px] uppercase tracking-widest ${v.subTextFaint}`}>Native</p>
      <p className="mt-0.5 text-4xl font-bold tracking-tight">
        {hidden ? maskAmount(balText) : balText}
        <span className="ml-2 text-2xl font-semibold opacity-90">{v.ticker}</span>
      </p>
      <p className={`${v.subText} text-sm`}>
        {hidden ? maskAmount(fiatText) : fiatText}
      </p>
      <div className="mt-3 pt-3 border-t border-white/15">
        <p className={`text-[10px] uppercase tracking-widest ${v.subTextFaint}`}>Chain total</p>
        <p className="text-lg font-semibold">
          {hidden ? maskAmount(fiatText) : fiatText}
        </p>
      </div>
    </button>
  );
}

function BtcForkActivity({
  variant,
  loading,
  error,
  txs,
  ownAddresses,
  onRefresh,
  onOpen,
}: {
  variant: BtcForkVariant;
  loading: boolean;
  error: boolean;
  txs: AnyBtcForkTx[] | null;
  ownAddresses: Set<string>;
  onRefresh: () => void;
  onOpen: (tx: AnyBtcForkTx, net: number, incoming: boolean) => void;
}) {
  const v = BTC_FORK_VARIANTS[variant];
  return (
    <section>
      {loading && !txs ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Couldn't reach {v.mempoolHost}.
          </CardContent>
        </Card>
      ) : (txs?.length ?? 0) === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No {v.txLabel} transactions yet.
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-2">
          {txs!.slice(0, 50).map((tx) => {
            const inSum = tx.vin
              .filter(
                (vv) =>
                  vv.prevout?.scriptpubkey_address &&
                  ownAddresses.has(vv.prevout?.scriptpubkey_address),
              )
              .reduce((s, vv) => s + (vv.prevout?.value ?? 0), 0);
            const outToOwn = tx.vout
              .filter(
                (vv) =>
                  vv.scriptpubkey_address && ownAddresses.has(vv.scriptpubkey_address),
              )
              .reduce((s, vv) => s + vv.value, 0);
            const net = outToOwn - inSum;
            const incoming = net > 0;
            return (
              <li key={tx.txid}>
                <button
                  className="w-full flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 text-left hover:bg-accent/40 transition-colors"
                  onClick={() => onOpen(tx, net, incoming)}
                >
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      incoming
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {incoming ? (
                      <ArrowDown className="h-4 w-4" />
                    ) : (
                      <ArrowUp className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{incoming ? "Received" : "Sent"}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {tx.status.confirmed
                        ? new Date((tx.status.block_time ?? 0) * 1000).toLocaleString()
                        : "Pending"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-semibold ${incoming ? "text-emerald-400" : ""}`}
                    >
                      {incoming ? "+" : "−"}
                      {v.format(Math.abs(net))}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}



function EvmTile({
  chainId,
  address,
  label,
  balanceWei,
  loading,
  priceUsd,
  onRefresh,
  onOpenDetails,
}: {
  chainId: EvmChainId;
  address: string | null;
  label: string;
  balanceWei: bigint | null;
  loading: boolean;
  priceUsd: number | null;
  onRefresh: () => void | Promise<void>;
  onOpenDetails: () => void;
}) {
  const [hidden] = useHideBalances();
  const [refreshing, setRefreshing] = useState(false);

  const meta = EVM_CHAINS[chainId];
  const balanceEth = balanceWei != null ? Number(balanceWei) / 1e18 : null;
  const balanceUsd = balanceEth != null && priceUsd != null ? balanceEth * priceUsd : null;
  const rawEthText = balanceWei != null ? formatEth(balanceWei) : null;
  const compactEthText = rawEthText != null ? compactNumberString(rawEthText, 10, 5) : null;
  const balText = compactEthText != null
    ? `${compactEthText} ${meta.nativeSymbol}`
    : loading ? "..." : "Unavailable";
  const fiatText = balanceWei == null
    ? loading ? "…" : "Unavailable"
    : balanceUsd != null ? formatFiat(balanceUsd) : priceUsd == null ? "Price unavailable" : "—";

  // Token balances on this chain (USDC/USDT are ~$1 stables — safe to treat as USD 1:1)
  const tokens = useTokensForChain(chainId);
  const tokenBalances = useQueries({
    queries: tokens.map((t) => ({
      queryKey: ["erc20-balance", chainId, t.address, address],
      enabled: !!address,
      queryFn: () => readErc20Balance(chainId, t, address as `0x${string}`),
      staleTime: 30_000,
    })),
  });
  const tokensUsd = tokens.reduce((sum, t, i) => {
    const raw = tokenBalances[i]?.data;
    if (raw == null || raw <= 0n) return sum;
    const amt = Number(tokenAmountFromRaw(raw, t.decimals));
    // Stables are USD-pegged; if we ever add non-stable ERC-20s, price them here.
    return sum + amt;
  }, 0);
  const tokensLoading = tokenBalances.some((q) => q?.isLoading && q.data == null);
  const tokensUnavailable = tokenBalances.some((q) => q?.isError && q.data == null);
  const chainTotalUsd =
    balanceUsd != null || tokensUsd > 0 ? (balanceUsd ?? 0) + tokensUsd : null;
  const chainTotalText = balanceWei == null || tokensUnavailable
    ? loading ? "…" : "Unavailable"
    : tokensLoading ? "…" : chainTotalUsd != null ? formatFiat(chainTotalUsd) : "—";

  return (
    <button
      type="button"
      onClick={onOpenDetails}
      className="w-full text-left rounded-2xl p-6 text-white shadow-xl active:scale-[0.99] transition-transform"
      style={{ background: `linear-gradient(135deg, ${meta.accent} 0%, ${meta.accent}CC 60%, #111 140%)` }}
    >
      <div className="flex items-center justify-between">
        <p className="text-sm opacity-80 truncate">{label}</p>
        <div className="flex items-center gap-2">
          <span
            role="button"
            tabIndex={0}
            onClick={async (e) => {
              e.stopPropagation();
              if (refreshing) return;
              setRefreshing(true);
              try {
                await onRefresh();
              } finally {
                setRefreshing(false);
              }
            }}
            className="opacity-80 hover:opacity-100"
            aria-label="Refresh"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing || loading ? "animate-spin" : ""}`}
            />
          </span>
        </div>
      </div>


      <p className="mt-3 text-[10px] uppercase tracking-widest opacity-70">Native</p>
      <p className="mt-0.5 text-4xl font-bold tracking-tight">
        {hidden ? maskAmount(balText) : balText}
      </p>
      <p className="text-sm opacity-80">{hidden ? maskAmount(fiatText) : fiatText}</p>
      <div className="mt-3 pt-3 border-t border-white/15">
        <p className="text-[10px] uppercase tracking-widest opacity-70">Chain total</p>
        <p className="text-lg font-semibold">
          {hidden ? maskAmount(chainTotalText) : chainTotalText}
        </p>
      </div>
    </button>
  );
}

function EvmActivity({
  chainId,
  address,
  onOpen,
}: {
  chainId: EvmChainId;
  address: string | null;
  onOpen: (t: import("@/lib/chains/history.functions").EvmTransfer) => void;
}) {
  const meta = EVM_CHAINS[chainId];
  const fetchHistory = useServerFn(getEvmHistory);
  const tokens = useTokensForChain(chainId);

  const tokenBalances = useQueries({
    queries: tokens.map((t) => ({
      queryKey: ["erc20-balance", chainId, t.address, address],
      enabled: !!address,
      queryFn: () => readErc20Balance(chainId, t, address as `0x${string}`),
      staleTime: 30_000,
      retry: 3,
      retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 8000),
    })),
  });

  const history = useQuery({
    queryKey: ["evm-history", chainId, address],
    enabled: !!address,
    queryFn: () => fetchHistory({ data: { chain: chainId, address: address! } }),
    staleTime: 20_000,
    refetchInterval: 45_000,
  });
  const [hideSpam] = useFeature("hideSpamTokens");
  const visibleTokens = useMemo(() => {
    if (!hideSpam) return tokens.map((t, i) => ({ token: t, index: i }));
    return tokens
      .map((t, i) => ({ token: t, index: i }))
      .filter(({ index }) => {
        const q = tokenBalances[index];
        // Hide zero balances only after the query settles — avoid flicker while loading.
        if (q?.isLoading || q?.isError) return true;
        return (q?.data ?? 0n) > 0n;
      });
  }, [tokens, tokenBalances, hideSpam]);
  const hiddenTokenCount = tokens.length - visibleTokens.length;
  const transfersList = history.data?.transfers ?? [];
  const visibleTransfers = useMemo(() => {
    return hideSpam ? transfersList.filter((t) => !t.spam) : transfersList;
  }, [transfersList, hideSpam]);
  const spamCount = transfersList.length - visibleTransfers.length;

  // Locally-tracked sends: shown at the top until the indexer catches up.
  const indexedHashes = useMemo(
    () => transfersList.map((t) => t.hash),
    [transfersList],
  );
  const pending = usePendingTxs(chainId, address, indexedHashes);
  // Once a tx confirms, refresh indexed history so the real row replaces ours.
  const qc = useQueryClient();
  const confirmedCount = pending.filter((p) => p.status).length;
  useEffect(() => {
    if (confirmedCount > 0) {
      qc.invalidateQueries({ queryKey: ["evm-history", chainId, address] });
      qc.invalidateQueries({ queryKey: ["evm-balance", chainId, address] });
    }
  }, [confirmedCount, qc, chainId, address]);

  return (
    <>
      <section>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground mb-2">Tokens</h2>
        <ul className="space-y-2">
          {visibleTokens.map(({ token: t, index: i }) => {
            const q = tokenBalances[i];
            const raw = q?.data ?? 0n;
            const amt = raw > 0n ? tokenAmountFromRaw(raw, t.decimals) : "0";
            const isStable = t.symbol.startsWith("USD");
            const accent =
              t.symbol === "USDC"
                ? "bg-blue-500/15 text-blue-400"
                : t.symbol === "USDT"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-muted text-foreground";
            return (
              <li key={t.address}>
                <Link
                  to="/wallet/evm/$chain/send"
                  params={{ chain: chainId }}
                  search={{ asset: t.symbol }}
                  className="flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 hover:bg-card transition-colors"
                >
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold ${accent}`}>
                    $
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{t.symbol}</p>
                    <p className="text-xs text-muted-foreground">on {meta.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {q?.data == null
                        ? q?.isLoading ? "…" : q?.isError ? "Unavailable" : "0"
                        : Number(amt).toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {q?.data == null && q?.isError ? "unavailable" : isStable ? formatFiat(Number(amt)) : "—"}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
          {hideSpam && hiddenTokenCount > 0 && (
            <li className="text-xs text-muted-foreground text-center pt-1">
              {hiddenTokenCount} zero-balance {hiddenTokenCount === 1 ? "token" : "tokens"} hidden
            </li>
          )}
        </ul>
      </section>


      <section className="mt-4">
        {pending.length > 0 && (
          <ul className="space-y-2 mb-2">
            {pending.map((p) => {
              const reverted = p.status === "reverted";
              const confirmed = p.status === "success";
              return (
                <li key={p.hash}>
                  <div className="w-full flex items-center gap-3 rounded-lg border border-dashed border-border/70 bg-card/30 px-4 py-3">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center ${
                        reverted
                          ? "bg-rose-500/15 text-rose-400"
                          : confirmed
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {confirmed ? (
                        <ArrowUp className="h-4 w-4" />
                      ) : (
                        <Loader2 className={`h-4 w-4 ${reverted ? "" : "animate-spin"}`} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">
                        Sent
                        <span
                          className={`ml-2 text-[10px] uppercase tracking-wide ${
                            reverted
                              ? "text-rose-400"
                              : confirmed
                                ? "text-emerald-400"
                                : "text-amber-400"
                          }`}
                        >
                          {p.status === "dropped" ? "dropped — try again" : reverted ? "reverted" : confirmed ? "confirmed" : "pending"}
                        </span>
                      </p>
                      <a
                        href={meta.explorerTx(p.hash)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-muted-foreground underline truncate block"
                      >
                        {p.hash.slice(0, 10)}…{p.hash.slice(-8)}
                      </a>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold">
                        −{Number(p.value).toLocaleString(undefined, { maximumFractionDigits: 6 })}{" "}
                        {p.asset}
                      </p>
                      <button
                        type="button"
                        className="text-[10px] text-muted-foreground hover:text-foreground"
                        onClick={() => removePendingTx(p.hash)}
                      >
                        dismiss
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {history.isLoading && !history.data ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 rounded-lg bg-muted/40 animate-pulse" />
            ))}
          </div>
        ) : history.isError && !history.data ? (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">
              Couldn&apos;t reach {meta.name} activity. Previously loaded rows are kept when available.
            </CardContent>
          </Card>
        ) : !history.data?.supported ? (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">
              History for {meta.name} isn't indexed here yet.{" "}
              {address && (
                <a
                  href={meta.explorerAddress(address)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  Open in {meta.shortName} explorer
                </a>
              )}
            </CardContent>
          </Card>
        ) : visibleTransfers.length === 0 ? (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">
              {history.data?.unavailable ? (
                <>
                  {meta.name} activity can't be loaded right now — the block
                  explorer isn't responding. Your balance is unaffected.{" "}
                  {address && (
                    <a
                      href={meta.explorerAddress(address)}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      Open in {meta.shortName} explorer
                    </a>
                  )}
                </>
              ) : spamCount > 0
                ? `${spamCount} spam / imposter ${spamCount === 1 ? "transfer" : "transfers"} hidden. Toggle "Hide worthless / spam tokens" in Settings to view.`
                : `No transactions on ${meta.name} yet.`}
            </CardContent>
          </Card>
        ) : (
          <ul className="space-y-2">
            {visibleTransfers.map((t) => (
              <li key={`${t.hash}-${t.category}-${t.outgoing ? "o" : "i"}`}>
                <button
                  type="button"
                  onClick={() => onOpen(t)}
                  className="w-full flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 hover:bg-card transition-colors text-left"
                >
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      t.outgoing ? "bg-rose-500/15 text-rose-400" : "bg-emerald-500/15 text-emerald-400"
                    }`}
                  >
                    {t.outgoing ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">
                      {t.outgoing ? "Sent" : "Received"}
                      {t.spam && (
                        <span className="ml-2 text-[10px] uppercase tracking-wide text-amber-400/80">
                          suspicious
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t.timestamp ? new Date(t.timestamp).toLocaleString() : `Block ${t.blockNum}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${t.outgoing ? "" : "text-emerald-400"}`}>
                      {t.outgoing ? "−" : "+"}
                      {Number(t.value).toLocaleString(undefined, { maximumFractionDigits: 6 })} {t.asset}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </li>
            ))}
            {hideSpam && spamCount > 0 && (
              <li className="pt-1 text-center text-xs text-muted-foreground">
                {spamCount} spam / imposter {spamCount === 1 ? "transfer" : "transfers"} hidden
              </li>
            )}
          </ul>
        )}
      </section>
    </>
  );
}

/**
 * Watch-only tile. Distinct dark/slate treatment + Eye badge so it reads at a
 * glance as "look but don't touch" — no send button, no key material.
 */
function WatchOnlyTile({
  wallet,
  stats,
  loading,
  priceUsd,
  onRefresh,
  onOpenDetails,
}: {
  wallet: WatchWallet;
  stats: import("@/lib/txc/mempool").MempoolAddressStats | null;
  loading: boolean;
  priceUsd: number | null;
  onRefresh: () => void;
  onOpenDetails: () => void;
}) {
  const [hidden] = useHideBalances();
  const balSats = stats
    ? stats.chain_stats.funded_txo_sum -
      stats.chain_stats.spent_txo_sum +
      stats.mempool_stats.funded_txo_sum -
      stats.mempool_stats.spent_txo_sum
    : 0;
  const meta = WATCH_CHAIN_META[wallet.chain];
  const balUsd = priceUsd != null ? meta.toCoin(balSats) * priceUsd : null;
  const balText = loading && !stats ? "..." : meta.formatCompact(balSats);
  const fiatText = balUsd != null ? formatFiat(balUsd) : "Price unavailable";
  return (
    <button
      type="button"
      onClick={onOpenDetails}
      className="w-full text-left rounded-2xl p-6 text-white shadow-xl shadow-black/40 active:scale-[0.99] transition-transform relative overflow-hidden"
      style={{
        background:
          "linear-gradient(135deg, #1f2937 0%, #0f172a 55%, #000 140%)",
      }}
    >
      {/* subtle diagonal hatch so watch-only reads differently from live tiles */}
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.06] pointer-events-none"
        style={{
          backgroundImage:
            "repeating-linear-gradient(135deg, #fff 0 2px, transparent 2px 10px)",
        }}
      />
      <div className="relative">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wide">
              <Eye className="h-3 w-3" /> Watch-only
            </span>
            <p className="text-sm text-white/80 truncate">{wallet.label}</p>
          </div>
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onRefresh();
            }}
            className="text-white/70 hover:text-white"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </span>
        </div>
        <p className="mt-2 text-4xl font-bold tracking-tight">
          {hidden ? maskAmount(balText) : balText}
          <span className="ml-2 text-2xl font-semibold opacity-90">{meta.ticker}</span>
        </p>
        <p className="text-white/70 text-sm">{hidden ? maskAmount(fiatText) : fiatText}</p>
        <p className="mt-3 text-[11px] font-mono text-white/50 truncate">
          {wallet.address}
        </p>
      </div>
    </button>
  );
}

/**
 * Activity list for a watch-only address. We only know one address, so
 * incoming/outgoing is inferred by whether that address appears in vouts
 * (received) or as an input's prevout (spent).
 */
function WatchOnlyActivity({
  wallet,
  txs,
  loading,
  error,
  onRefresh,
  onOpen,
}: {
  wallet: WatchWallet;
  txs: MempoolTx[] | null;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  onOpen: (tx: MempoolTx, net: number, incoming: boolean) => void;
}) {
  const own = wallet.address;
  const meta = WATCH_CHAIN_META[wallet.chain];
  return (
    <section>
      {loading && !txs ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Couldn't reach the {meta.ticker} explorer.
          </CardContent>
        </Card>
      ) : (txs?.length ?? 0) === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No transactions on this address yet.
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-2">
          {txs!.slice(0, 50).map((tx) => {
            const inSum = tx.vin
              .filter((v) => v.prevout?.scriptpubkey_address === own)
              .reduce((s, v) => s + (v.prevout?.value ?? 0), 0);
            const outToOwn = tx.vout
              .filter((v) => v.scriptpubkey_address === own)
              .reduce((s, v) => s + v.value, 0);
            const net = outToOwn - inSum;
            const incoming = net > 0;
            return (
              <li key={tx.txid}>
                <button
                  type="button"
                  onClick={() => onOpen(tx, net, incoming)}
                  className="w-full flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3 hover:bg-card transition-colors text-left"
                >
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      incoming
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {incoming ? (
                      <ArrowDown className="h-4 w-4" />
                    ) : (
                      <ArrowUp className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{incoming ? "Received" : "Sent"}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {tx.status.confirmed
                        ? new Date((tx.status.block_time ?? 0) * 1000).toLocaleString()
                        : "Pending"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-sm font-semibold ${incoming ? "text-emerald-400" : ""}`}
                    >
                      {incoming ? "+" : "−"}
                      {meta.format(Math.abs(net))}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Bottom actions when a watch-only tile is active. Receive shows the address
 * (people scanning a Cold Storage Coin often want to display it again to a
 * payer); Send is intentionally disabled — we don't hold the key.
 */
function WatchOnlyBottomActions({ wallet }: { wallet: WatchWallet }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="lg" variant="outline" onClick={() => setOpen(true)}>
        <QrCode className="h-4 w-4 mr-2" /> Show address
      </Button>
      <Button size="lg" disabled title="Watch-only wallets cannot send">
        <Lock className="h-4 w-4 mr-2" /> Watch-only
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5" /> {wallet.label}
            </DialogTitle>
            <DialogDescription>
              Watch-only address. Share to receive {WATCH_CHAIN_META[wallet.chain].ticker} — signing must happen on the
              device that holds the key (e.g. your Cold Storage Coin).
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-lg bg-white p-3">
              <QrCodeSvg value={wallet.address} size={220} />
            </div>
            <code className="text-xs break-all text-center px-2">{wallet.address}</code>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Confirm removing a watch-only entry. Since no key material is stored, this
 * is purely cosmetic — the address on-chain is untouched — but we still ask
 * before deleting so a stray long-press doesn't nuke someone's tile.
 */
function WatchRemoveDialog({
  wallet,
  onClose,
}: {
  wallet: WatchWallet | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!wallet} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{wallet?.label ?? "Watch-only wallet"}</DialogTitle>
          <DialogDescription>
            Watch-only · {wallet?.chain.toUpperCase()}
          </DialogDescription>
        </DialogHeader>
        {wallet && (
          <div className="space-y-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                Address
              </p>
              <p className="font-mono text-xs break-all rounded-md border border-border/60 bg-card/40 px-3 py-2">
                {wallet.address}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Removing only deletes the tile from this app. The address itself
              is not affected on-chain — you can add it back anytime.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              if (wallet) removeWatchWallet(wallet.id);
              onClose();
            }}
          >
            <Trash2 className="h-4 w-4 mr-1" /> Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


/**
 * Tile for an imported single-key (WIF) wallet. Colored per chain, with a
 * "Key" chip so it reads visually distinct from HD-derived tiles.
 */
function WifTile({
  entry,
  stats,
  loading,
  priceUsd,
  onRefresh,
  onOpenDetails,
}: {
  entry: WifWalletEntry;
  stats: import("@/lib/txc/mempool").MempoolAddressStats | null;
  loading: boolean;
  priceUsd: number | null;
  onRefresh: () => void;
  onOpenDetails: () => void;
}) {
  const [hidden] = useHideBalances();
  const balSats = stats
    ? stats.chain_stats.funded_txo_sum -
      stats.chain_stats.spent_txo_sum +
      stats.mempool_stats.funded_txo_sum -
      stats.mempool_stats.spent_txo_sum
    : 0;
  const isIsk = entry.chain === "isk";
  const balCoins = isIsk ? satsToIsk(balSats) : satsToTxc(balSats);
  const balUsd = priceUsd != null ? balCoins * priceUsd : null;
  const balText = loading && !stats
    ? "..."
    : isIsk
      ? formatIskCompact(balSats)
      : formatTxcCompact(balSats);
  const fiatText = balUsd != null ? formatFiat(balUsd) : "Price unavailable";
  const symbol = isIsk ? "ISK" : "TXC";
  const bg = isIsk
    ? "linear-gradient(135deg, #065f46 0%, #064e3b 55%, #022c22 140%)"
    : "linear-gradient(135deg, #4c1d95 0%, #312e81 55%, #1e1b4b 140%)";
  return (
    <button
      type="button"
      onClick={onOpenDetails}
      className="w-full text-left rounded-2xl p-6 text-white shadow-xl shadow-black/40 active:scale-[0.99] transition-transform relative overflow-hidden"
      style={{ background: bg }}
    >
      <div className="relative">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wide">
              <Key className="h-3 w-3" /> Imported key
            </span>
            <p className="text-sm text-white/80 truncate">{entry.label}</p>
          </div>
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onRefresh();
            }}
            className="text-white/70 hover:text-white"
            aria-label="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </span>
        </div>
        <p className="mt-2 text-4xl font-bold tracking-tight">
          {hidden ? maskAmount(balText) : balText}
          <span className="ml-2 text-2xl font-semibold opacity-90">{symbol}</span>
        </p>
        <p className="text-white/70 text-sm">{hidden ? maskAmount(fiatText) : fiatText}</p>
        <p className="mt-3 text-[11px] font-mono text-white/50 truncate">{entry.address}</p>
      </div>
    </button>
  );
}

/**
 * Activity feed for a WIF wallet — same shape as the watch-only view since
 * we're inspecting a single address on a single chain.
 */
function WifActivity({
  entry,
  txs,
  loading,
  error,
  onRefresh,
}: {
  entry: WifWalletEntry;
  txs: MempoolTx[] | null;
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
}) {
  const own = entry.address;
  const isIsk = entry.chain === "isk";
  const fmt = (n: number) => (isIsk ? formatIsk(n) : formatTxc(n));
  return (
    <section>
      {loading && !txs ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Couldn't reach the {isIsk ? "ISK" : "TXC"} mempool.
          </CardContent>
        </Card>
      ) : (txs?.length ?? 0) === 0 ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            No transactions on this address yet.
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-2">
          {txs!.slice(0, 50).map((tx) => {
            const inSum = tx.vin
              .filter((v) => v.prevout?.scriptpubkey_address === own)
              .reduce((s, v) => s + (v.prevout?.value ?? 0), 0);
            const outToOwn = tx.vout
              .filter((v) => v.scriptpubkey_address === own)
              .reduce((s, v) => s + v.value, 0);
            const net = outToOwn - inSum;
            const incoming = net > 0;
            return (
              <li key={tx.txid}>
                <div className="w-full flex items-center gap-3 rounded-lg border border-border/60 bg-card/40 px-4 py-3">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      incoming
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {incoming ? <ArrowDown className="h-4 w-4" /> : <ArrowUp className="h-4 w-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{incoming ? "Received" : "Sent"}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {tx.status.confirmed
                        ? new Date((tx.status.block_time ?? 0) * 1000).toLocaleString()
                        : "Pending"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${incoming ? "text-emerald-400" : ""}`}>
                      {incoming ? "+" : "−"}
                      {fmt(Math.abs(net))}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Bottom actions when a WIF tile is active — routes to the dedicated
 * per-entry send/receive screens.
 */
function WifBottomActions({ entry }: { entry: WifWalletEntry }) {
  return (
    <>
      <Button asChild size="lg" variant="outline">
        <Link to="/wallet/wif/$id/receive" params={{ id: entry.id }}>
          <QrCode className="h-4 w-4 mr-2" /> Receive
        </Link>
      </Button>
      <Button asChild size="lg">
        <Link to="/wallet/wif/$id/send" params={{ id: entry.id }}>
          <Send className="h-4 w-4 mr-2" /> Send
        </Link>
      </Button>
    </>
  );
}

/**
 * Confirm removing an imported key. This deletes the encrypted WIF and the
 * tile — funds remain on-chain, but you'll need the original private key to
 * spend them again. We spell that out loudly.
 */
function WifRemoveDialog({
  entry,
  onClose,
}: {
  entry: WifWalletEntry | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!entry} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{entry?.label ?? "Imported key"}</DialogTitle>
          <DialogDescription>
            Imported private key · {entry?.chain.toUpperCase()}
          </DialogDescription>
        </DialogHeader>
        {entry && (
          <div className="space-y-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground mb-1">
                Address
              </p>
              <p className="font-mono text-xs break-all rounded-md border border-border/60 bg-card/40 px-3 py-2">
                {entry.address}
              </p>
            </div>
            <p className="text-xs text-rose-400">
              Removing deletes the encrypted key stored in this app. If you don't
              have the original WIF written down elsewhere, you will lose access
              to any funds at this address.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              if (entry) removeWifWallet(entry.id);
              onClose();
            }}
          >
            <Trash2 className="h-4 w-4 mr-1" /> Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
