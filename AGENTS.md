<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- There is no iOS app and never will be (ios/ project and build:ios scripts removed) — BeeKeeper is web-only; no App Store gating is needed for new features. `exchangeFeaturesAllowed()` in src/lib/native/capabilities.ts stays as a harmless always-true-on-web switch.
- No swap or bridge features in BeeKeeper — the LI.FI / THORChain / Relay screens, the Swap buttons on chain tiles and the Settings toggles were removed. Don't re-add them; merchants who want to swap or bridge use the HME Wallet.
- No TSD Swap API key and no TSD → USDC off-ramp in BeeKeeper — the key card, the stored key and the Send-screen off-ramp were removed. TSD leaves the wallet only through the VectorPay cash-out roundup; the TSD Swap account link (watch-only keys) in Ecosystem link stays.
- Cash-out deposits are attributed by txid + sending-address signature (docs/vectorpay-cashout-proof.md), never by amount — VectorPay uses one shared deposit address per chain.
- Trusted origins live only in `src/lib/native/origins.ts` (native bridge target, CSP, CORS, proxy caller checks import it) — the native app once forwarded money-moving calls to the separate HME deployment.
- Every Tron transaction built by TronGrid goes through `assertTronTxMatches` (src/lib/tron/verify.ts) before signing — the wallet signs a node-supplied hash.
- Store any new per-wallet localStorage key via `scopedKey()` and list its base in `PROFILE_SCOPED_BASES` (src/lib/profiles.ts) — delete-wallet relies on it; tests enforce the list.
- Release signing keys are never generated or echoed in CI, and every GitHub Action is pinned to a commit SHA — the code may be published and Actions logs are readable.
- Run `bunx vitest run` for unit tests (src/**/*.test.ts).
- Android APK support is discontinued — BeeKeeper is the web merchant entry point and merchants who want a native mobile app use the HME Wallet. Don't build Android-only features or chase APK work; leave the APK endpoint, native bridge and update card untouched so existing installs keep working.
- Cash-out defaults to one tap (`runOneTap` in CashoutActions.tsx, plan in src/lib/cashout/one-tap.ts) and reuses the same order/send/confirm functions as the step-by-step picker — one code path for money movement.
- Partner pass-through routes (/api/nectar/link, /api/nectar/pay/*, /api/tsd/link) must use `src/lib/security/proxy-guard.ts` (trusted host, documented URL shapes only, rate limit, own-app POSTs, 32 KB bodies) and answer through `relayJson` (no redirects, capped, JSON-only) — the auditor flagged them as open relays and as a way to serve partner HTML on our origin.
- Imported-key (WIF) encryption is versioned in src/lib/wif/store.ts: new entries use the HKDF v2 key; keep the legacy v1 read path, because keys saved before the change still need it to open and upgrade.
- Cash-out order amounts are settled server-side from the chain (`src/lib/cashout/verify.server.ts`) before the order is signed to VectorPay; the wallet's numbers may only lower a line, never raise it — the deep scan flagged client-set amounts.
- Settlement reads our own nodes only: TSD from `omni_gettransaction` (`valid: true` + depth), EVM from a receipt with confirmation depth. The public explorer is never the authority, and a node that can't answer leaves a line unsettled rather than settling it.
- Anything that reveals a customer's bank details or places a cash-out order (link redeem, link status, `startVectorPayCashout` via `checkOrderOwner`) must carry a wallet signature over that exact customer ID (`checkBankLookup`) AND come from the wallet recorded for that ID in `cashout_account_owners`. Only a redeem that VectorPay accepts may claim an unowned ID (`claimAccountOwner` after `mayClaimAfterRedeem`); a status check never claims — otherwise a leaked ID lets anyone lock the real merchant out.
- Signed top-up requests and bank lookups are single-use (`makeNonceGuard`, src/lib/security/seen-nonce.ts), and only the `create-account` top-up action may create a Bridge resource — a copied read must never reveal or create anything.
- Cash-out order handling is capped per request (chain-lookup budget, txid cap) and rate limited per customer ID (`src/lib/security/keyed-limit.ts`) — the settlement path can otherwise be driven into thousands of chain lookups.
- Every cash-out send passes a `<reference>:<line>` tag (`sendCashRow`, `ensureGas`, `sendOmniToken`); the signed tx is saved under it before broadcast so a retry re-uses it — a partial line must never move twice.
- The in-progress cash-out (status + txids + sent-line snapshot) lives in `src/lib/cashout/session.ts` (per-wallet localStorage), written the moment each send returns — a reload must never strand sent coins.
- Bridge top-ups (src/lib/bridge/*) key each customer by the wallet's TXC holder address and require a fresh signature from it on every call (`checkTopupProof`); the browser never sends Bridge IDs. Live deposit accounts are refused until `destinationFor()` has a TSD mint address, so live USDC can't land somewhere unplanned. The live site shows Top up as "soon" until `TOPUP_LIVE` in src/lib/bridge/visibility.ts is flipped, so merchants never see sandbox account numbers.
- The synced repo is public by the owner's choice, so anything committed (docs, audit notes, roadmap) is world-readable the moment Lovable saves it — never commit secrets or step-by-step exploit detail for a gap that is still live; `scripts/make-public-copy.sh` stays as the optional clean-copy builder.

- UTXO caller checks live in `src/lib/security/utxo-caller.ts`: exact browser `Sec-Fetch-Site: same-origin` evidence is accepted while existing trusted origins and no-referrer remain unchanged, so ordinary private browser GETs are not refused.
- BTC/LTC/DOGE scans fail on any discovery, UTXO or legacy-transaction read failure and save hints only after complete success; screens retain prior data or show unavailable, never an empty balance inferred from failure.
- Blockbook basic replies may omit unconfirmedBalance (zero only when absent); BTC/DOGE/BSC history uses replyBlockbookTransactions, allowing omitted transactions only with numeric txs === 0, so valid unused addresses work without hiding failed reads.
- Freeze source changes between audit clearance and publishing; publishing ships the current version, not a previously reviewed commit.
- Seeds seller list (`src/lib/seeds/*`, shown inside Top up) is display and links only: one server read with no wallet data, every row validated, links built only on the fixed Seeds origin, and the wallet's T… address added only to a link the person taps — BeeKeeper never trades or holds anything for a P2P purchase.
- NectarPay sale markers (`src/lib/nectar/sale-floors.ts`, `sales.ts`) only tell scans where to look: a marker is stored only after the wallet derives the reported address itself at the reported index (verified at any index, stored capped at 200), it is tied to one wallet and never lowers except through the merchant's own reset in Settings; balances and amounts never come from NectarPay's reply — a wrong answer must not invent, hide or misdirect funds.
- Server `fetch` uses `redirect: "manual"` (3xx = refusal), never `"error"` — the published runtime rejects it; a test scans `src`.
- A setup form is never opened for a customer ID that VectorPay already has linked but that has no owner here (`setupStartDecision`) — such an ID goes to the link code, or resumes only when VectorPay reports this same wallet made the link.
- First-time cash-out setup shows VectorPay's own form in a frame (`src/lib/vectorpay-embed.ts`, `CashoutSetup.tsx`): the only frame origin is `https://vector-pay.com` at `/embed/setup`, Plaid's script never loads on BeeKeeper's origin, frame messages are only a nudge to re-ask VectorPay's server, and `finishVectorPaySetup` claims a customer ID only when VectorPay reports `setup_wallet` equal to the signing wallet.
- A TSD cash-out line is one address (`cashout/tsd-lines.ts`): balance, proof signer and sender match. Fee = `CASHOUT_FEE_BPS`, VectorPay's.
- Auto-lock waits only via `security/lock-hold.ts` (bank form open); every return on screen checks time away, and a held absence owes the password before any broadcast (`security/spend-guard.ts`, `confirmSpend`) — an unattended open wallet must not move money.
