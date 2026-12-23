# Roadmap

## Bank setup keeps its place (2026-12-19)
- [x] While VectorPay's bank form is open, the wallet waits up to 10 minutes off screen (30 minutes in total) before locking; 5 new tests, checked in the running app
- [ ] Auditor review of the relaxed lock, then publish; confirm with Tim on his phone
- [ ] Not covered: a phone that closes the browser tab while away still starts the bank step again

## NectarPay sale finder (2026-12-17)
- [x] BeeKeeper half: signed "where did my sales land?" question, answer proved against the wallet's own keys, every balance check (BTC, LTC, DOGE, TXC, ISK, Ethereum/Base/BNB incl. cash-out round-up) looks at least as far as the furthest paid sale; Settings → Ecosystem link → "Find my NectarPay sales"
- [x] NectarPay half: `POST /api/public/v1/wallet-link/sales` built in NectarPay `b2fb4e86`, auditor-approved and live; a signed live request returned the expected answer and an exact replay was refused (2026-12-17)
- [x] Live connection through BeeKeeper's relay and the real Settings → Ecosystem link → Find my NectarPay sales button, using a disposable unlinked wallet (`200 {"linked":false,"chains":[]}`, no new page errors)
- [x] Auditor R1/R2 (2026-12-17): reported address is proved at any index before a marker is stored (stored capped at 200); Settings → Ecosystem link → "Forget saved sale markers" resets them, still reachable after unlinking
- [ ] Auditor A1: round-up can exceed the 50-line order limit once more than 50 addresses hold cashable coins — needs batching (refused before any coin moves today)
- [ ] Joint paid-sale test with a linked test wallet/store and a real payment beyond address 20, confirming it appears in both BeeKeeper's balance and the cash-out scan (the unlinked live probe cannot prove this)
- [ ] Later: more than 200 addresses per network, and sales on extra Tron addresses (flagged in the app, not yet checked)
- [ ] Send this change to the auditor; hold publication until clearance of the exact current version

## Simplified wallet header (2026-12-17)
- [x] Move wallet switching and every add-wallet control into Settings → Your wallets; remove the header picker and + menu
- [x] Add a Home button on full-wallet screens back to the simplified dashboard, without a redundant Home button on the dashboard itself
- [x] Verify the header and wallet controls in the browser at desktop and phone widths, then prepare the auditor handoff
- [ ] Independent auditor clearance, then publish — Bobby / auditor

- [x] Verify uploaded APK `hme-wallet-0.1.202608300600-release-2.apk` — byte-identical to the already-pinned build (md5 `49523ba1…`), nothing new to pin
- [x] Show real app version in Settings, and show the available new version before installing (UpdateCheckCard)
- [x] Stamp versionName/versionCode into Android builds in CI (APKs currently all ship as 1.0/1, breaking native version checks)
- [x] Fix TXC migration so swept funds and later transaction change stay on the main derivation path; verified tx f23581e5b3fbd3ea91963c1f1d1d8930c121ee41ec5168b6818944922a5170c6 was accepted and has one full-balance output
- [x] Pin TXC Receive to the canonical m/44'/696969'/0' branch and persist it as primary so imported-wallet metadata can never issue another fresh old-path address
- [x] Normalize stale encrypted/session TXC primary-path metadata while loading a seed wallet so Settings always reports m/44'/696969'/0' before Receive is opened
- [x] Add Solana chain support with seed-derived address, balance, activity, send, receive, and chain settings
- [x] Replace first-time wallet choices with BeeKeeper Coin Scan → Rules → Password onboarding
- [x] Add non-destructive import of old BeeKeeper encrypted wallets to onboarding
- [x] Make old BeeKeeper migration visible before activation even when browser storage is unavailable
- [x] Add encrypted old BeeKeeper backup-file import without overwriting legacy data
- [x] Removed NectarPay merchant step from onboarding; kept it as a tile on the balance dashboard
- [x] Split the post-unlock dashboard from the full wallet and restored the detailed wallet experience
- [x] Add dashboard Top up/Cash out controls and secure VectorPay handoff; VectorPay settings configured
- [x] Rename Android builds to BeeKeeper Wallet and publish APK `0.1.202609141037` to the automatic update list
- [x] Point homepage and Settings updates to BeeKeeper's own APK endpoint and fix Android download completion
- [x] Give the Android app its own package id (`money.beekeeper.wallet`) so installs no longer offer to update the honest.money app
- [x] Cash-out round-up: one-tap send of USDC/USDT (20 addresses, eth/base/bsc) + TSD, signed proofs to VectorPay
- [x] Merge Merchant link + TSD settings into one Settings "Ecosystem link" section with a single paste/scan box and a Linked apps list
- [x] VectorPay wallet linking: redeem one-time dashboard code (QR `beekeeper://link-vectorpay?code=…` or typed code) via signed call to /api/public/beekeeper/link; cash out now requires a linked VectorPay account first
- [x] Hide the "Already used the old BeeKeeper wallet?" migration card on the activation screen and the matching unlock-screen notice (SHOW_LEGACY_IMPORT = false in src/lib/legacy-beekeeper.ts; flip to true to restore both)

## Top-ups with Bridge (sandbox key added 2026-11-11)
- [x] Read Bridge docs and confirm the sandbox key works
- [x] Decisions: BeeKeeper owns the Bridge customer; customers receive TSD; 3% fee
- [x] Sandbox top-up flow: Top Up button → Bridge ID check → permanent US deposit account (3% fee) → deposit history; test approve/deposit buttons; signed webhook receiver
- [x] Live-site tester unlock (5 quick taps on "Top up · soon") — removed 2026-12-22: Top up is open everywhere; only the Bridge bank-transfer section is hidden on the live site (`BANK_TOPUP_VISIBLE` in src/lib/bridge/visibility.ts)
- [x] TSD delivery: `destinationFor()` delivers live bank top-ups to the wallet's own TSD Bridge USDC address (src/lib/usdc/*); a live account is opened only once that address is saved and confirmed, and bank details are withheld while it isn't (2026-12-22, needs auditor review)
- [ ] Go live (docs/bridge-go-live.md): Bridge business approval, `BRIDGE_API_KEY`, webhook + `BRIDGE_WEBHOOK_PUBLIC_KEY` — waiting on Bobby / Bridge
- [x] Cash-out bank lookup bound to one wallet on BeeKeeper's side (first signed link/check claims the customer ID) — round-4 N2

## Security audit 2026-11-09 (docs/security-audit-2026-11-09.md)
- [x] C1 Removed keystore-generator workflow; store password no longer inlined in the APK build script (never ran on this repo)
- [x] H1 Phone app now talks to beekeeper.money (was the HME deployment); one shared origin list + test
- [x] M1 Encryption strength re-encrypt is upgrade-only; background re-save pinned to the right vault
- [x] M2 Tron sends verified against the signed bytes before signing (+ tests on real TronGrid output)
- [x] M3 iOS project renamed to money.beekeeper.wallet / BeeKeeper Wallet (+ beekeeper:// scheme)
- [x] M5 Delete wallet wipes everything (TSD key, VectorPay link, address book, links) when the last wallet goes; keeps old-BeeKeeper data
- [x] M6 Confirmed release table only allows public reads
- [x] M7 Unlocked wallet no longer written to session storage
- [x] L1 Explorer/Tron proxies block path tricks
- [x] L2 Seed copy auto-clears clipboard after 60s
- [x] L4 Plain-http localhost no longer allowed in production; security headers confirmed live on beekeeper.money
- [x] L6 bs58check declared
- [ ] M1b Argon2id for new wallets — needs a migration plan
- [ ] M4/L5 Request signing for cash-out calls, link-status lookups and webhook timestamps — needs VectorPay to change their side too
## Pre-audit cleanup (2026-11-10)
- [x] Patched vulnerable libraries: zod 4.6.7, Capacitor iOS 8.6.0 (pulled in by plugins), 18 build-tool fixes via `bun audit fix`; no critical or high issues left in the libraries the website ships
- [x] M4 server checks every cash-out proof before signing to VectorPay; partner pass-throughs guarded (trusted host, no path tricks, TSD exact link paths, rate limit, own-app POSTs, 32 KB cap); tap-to-pay invoice ids restricted + rate-limited
- [x] L6 removed dead `new Function` loader; added CI security workflow (types, tests, dependency audit); imported keys (WIF) now locked with HKDF v2, old ones upgrade on first open
- [x] Marked app_releases public-read finding as intentional
- [x] Audit packet for the auditor (source ZIP + change summary)
- [x] Deep scan: cash-out amounts now settled from the blockchain on the server (balance cap before sending, exact tx amount after)
- [ ] Deep scan: 0% merchant fee is still wallet-claimed — waiting on VectorPay to confirm merchants with NectarPay (note sent: vectorpay-merchant-fee-note.md)

## Security audit round 2 interim (2026-11-11, docs/security-audit-round2-response-2026-11-11.md)
- [x] Partner pass-throughs: JSON-only replies, no redirects, 256 KB cap, NectarPay/streamTXC URL shapes pinned
- [x] Cash-out counts only mined, successful EVM transfers; wallet waits and retries while they confirm
- [x] Cash-out txids saved per wallet the moment each send returns; reload resumes the same order
- [x] "Try again" re-uses a send that already went out (EVM, gas top-up, TSD)
- [x] VectorPay link stored per wallet
- [x] WIF v2: mislabeled-entry fallback, whole-entry compare-and-swap, key recipe pinned by test
- [x] app_releases read-only rule written into a migration
- [x] New audit ZIP + reply for the auditor; bundled VectorPay request (vectorpay-requests_v2.md)
- [ ] Proof message v2 (payee binding), VectorPay-computed fee, webhook timestamp — waiting on VectorPay
- [ ] One-tap: show deposit addresses / re-confirm password above a threshold — not started
- [ ] Edge rate limits on /api/nectar/* and /api/tsd/* — hosting setting
- [ ] Frozen Android installs: mobile.honest.money owner to keep it up + mandatory "move" release — outside this project

## Security audit round 2 final (2026-11-11, same doc §5)
- [x] TSD settles from our own node (`omni_gettransaction`): `valid: true` + 3 confirmations, sender/reference/amount read from the node, explorer no longer used
- [x] A retry can't read an RPC hiccup as "that send never happened" (not-found vs no-answer told apart); tagged sends live 7 days instead of 24h
- [x] EVM settlement needs 12 confirmations; 80-lookup budget per order, 60-txid cap per order, 6 cash-out attempts per 10 min per customer
- [x] Bank name / last-4 lookup now needs a wallet signature over that exact customer ID (proof.ts `checkBankLookup`)
- [ ] Ask VectorPay: pay only a bank linked by code for that `account_ref`, hold never-linked ones (added to vectorpay-requests-v2.md §5)
- [ ] Merchant discount is still wallet-claimed (auditor's Critical / deep-scan CLIENT_SIDE_AUTH) — Bobby to decide: hold at 1% until VectorPay verifies merchants, or ship as-is

## Security audit round 4 (2026-11-14, docs/security-audit-round4-response-2026-11-14.md)
- [x] N1 Ethereum cash-out re-checks no longer hit the new-attempt limit; wallet waits ~5 min
- [x] N2 Bank details locked to the wallet that first proves the customer ID
- [x] N3 Busy settlement checks retry instead of failing
- [x] N4 `.env` left out of the auditor package
- [x] B1 Five-tap unlock kept (Bobby's call); live ID checks blocked by B2
- [x] B2 No live ID check until TSD delivery is connected
- [x] B3 Bridge notices stored without sender bank details
- [x] B5 Signed top-up requests and bank checks work once
- [x] B6 Double "Start ID check" makes one Bridge customer
- [x] B7 Opening the deposit account is its own signed step
- [x] B9 Data retention / deletion note (docs/topup-data-retention.md)
- [ ] B4 Confirm Bridge webhook signature with one real sandbox delivery — needs the webhook set up in Bridge (go-live step 4)
- [ ] B8 TSD delivery hardening — waiting on the TSD bridge team's mint address

## Dropped — TSD Swap API key and off-ramp removed (2026-11-10)
BeeKeeper no longer stores a TSD Swap API key and the Send screen no longer offers the TSD → USDC off-ramp. TSD leaves the wallet only through the VectorPay cash-out roundup. The TSD Swap account link (watch-only keys) stays in Ecosystem link.

## Dropped — swaps and bridges removed (2026-11-10)
BeeKeeper is a simple merchant entry point: no in-app swap or bridge. The swap screens (EVM via LI.FI, LTC/DOGE via THORChain), the Tron bridge screen (Relay), their support code, the Swap buttons on the chain tiles and the two Settings toggles are gone. Merchants who want to swap or bridge use the HME Wallet.

## Dropped — Android APK discontinued (2026-11-10)
BeeKeeper is the web merchant entry point; merchants who want a native mobile app move to the HME Wallet. The APK endpoint (`/api/public/apk`), native bridge and in-app update card stay in place for installs already out there, but nothing new is built or shipped for Android.
- [x] H2 Biometric unlock bound to the phone's fingerprint/face hardware
- [x] M6b APK file fingerprint (SHA-256) check in the updater
- [x] Rotate the Android signing key (only mattered for signing future APK builds — revisit if Android builds ever resume)
- [x] Footer "APK" download link hidden (APK_DOWNLOAD_ENABLED = false in src/lib/app-release.ts; flip to true to restore)

## Dropped — iPhone app (2026-11-10)
There will never be an iOS version. Removed the iOS native project, the iOS build/setup commands and the iOS Capacitor package. BeeKeeper is web-only (plus the frozen Android installs above).


## Public-readiness review (2026-11-20, .lovable/reviews/public-readiness-2026-11-20.md)
- [x] History scanned for leaked keys: none (only the publishable key and storage-key labels)
- [x] §3 A status check no longer claims a customer ID; only a VectorPay-accepted link code does (claims after VectorPay confirms)
- [x] GitHub Actions pinned to commit SHAs, Android workflow given explicit permissions, Dependabot alerts added
- [x] MIT LICENSE, SECURITY.md (help@honest.money), README no longer links private docs or lists open items
- [x] Clean public copy builder (scripts/make-public-copy.sh) + first public copy ZIP
- [x] Round-6 sign-off edits: copy git-ignores .env, ANDROID/CAPACITOR notes left out, package name + MIT licence, stale AGENTS.md comment
- [x] VectorPay accepts a second code from the same account (checked in VectorPay's source); not yet tried live
- [x] Owner check on cash-out order creation: only the wallet recorded as the customer ID's owner can place an order (signed per call, single-use)
- [x] Bobby kept the original repo (blockchainmint1/beekeeper-wallet) public, notes and history included — no separate public repo
- [ ] Send the auditor the round-8 package, then publish the cash-out owner check (its gap is now described in the public notes) — Bobby / auditor
- [ ] Turn on secret-scanning alerts for blockchainmint1/beekeeper-wallet — Bobby
- [x] GitHub rulesets removed (org + repo) so Lovable can save straight to main again — Bobby, 2026-11-20
- [ ] Five-tap Top up stays (Bobby kept it); revisit before Top up goes live

## Browser BTC/LTC/DOGE balances (2026-12-12)
- [x] Compare HME Wallet’s reviewed repair and reproduce BeeKeeper’s live browser refusal
- [x] Accept browser same-origin evidence without changing referrer privacy or trusted-origin rules
- [x] Reject incomplete scans and remove false-zero/empty-activity displays on affected screens
- [x] Verify regression tests and browser recovery; prepare auditor handoff
- [x] Independent auditor cleared commit `bc6e4e6` for publication; publish requested
- [x] Share the browser caller check across relays and make Tron history failures visible
- [x] Remove remaining false zeros across wallet screens and distinguish first loading from unavailable
- [x] Reject malformed explorer replies instead of treating them as empty wallets
- [x] Fix Solana's browser HTTP endpoint and keep its unused subscription client dormant
- [x] Run 199 regression tests plus real browser relay, failure, recovery and retention checks
- [x] Auditor reviewed follow-ups; reported the follow-up version was already live and identified the Blockbook optional-field regression
- [x] Repair BTC/DOGE optional balance fields and BTC/DOGE/BSC unused-address history; 239 tests pass, live reply shapes confirmed, disposable browser wallet passes empty/funded/retention/send-review checks
- [ ] Send the repair commit to the auditor; hold publication until clearance of the exact current version

## Where cash is hiding from the one-tap round-up (2026-12-17)
**Decision (Bobby, 2026-12-17): not yet.** Leave the one-tap cash-out button unchanged; keep these findings as deferred notes, not approved work.
Compared BeeKeeper's one-tap scan (`src/lib/cashout/roundup.ts`) against NectarPay App's balance reader (`src/lib/balances.server.ts`, `src/lib/chains/networks.ts`) and its chat history (Sept 12, 2026: the consolidate screen belongs to BeeKeeper, NectarPay only shows the balances).
- [ ] **Deferred — TRON:** stablecoins are invisible to the button: the wallet shows USDT/USDC on TRON (`src/lib/tron/network.ts`) and VectorPay accepts USDT on TRON with its own deposit address (`src/lib/vectorpay.ts`, `destinations.tron`), but `ROUNDUP_CHAINS` is only eth/base/bsc and `cashable` in `CashoutActions.tsx` is built from TSD + those EVM rows — no TRON send path exists in `src/lib/cashout`
- [ ] Solana USDC/USDT: the wallet holds it, but VectorPay's accepted-asset list has no Solana entry — needs a destination before it can be swept
- [ ] DAI / PYUSD: tracked by NectarPay, not accepted by VectorPay — correctly excluded
- [ ] Just-landed payments aren't counted until they confirm, so the button's number can read low right after a sale
- [x] Address coverage matches: wallet view and cash-out scan both use 20 derived addresses (`PORTFOLIO_DERIVED_COUNT` = `ROUNDUP_ADDRESS_COUNT`)

## Top-up paths learned from sister wallets (2026-12-17; built 2026-12-22)
Read-only snapshots: Cannabis Coins `186cbc13`, SEEDS `e045e81d`, Nectar Give Wallet `5355846b`, TSD Bridge `5a5307e1`. No BeeKeeper code changed.
- **USDC address (TSD Bridge, protocol `tsd-partner-deposit-v1`)**: server-to-server nonce + registration at tsd.honest.money, authenticated per partner; the wallet signs a fixed receiving-only message with its own TXC key and gets back one permanent USDC landing address (Base and/or Ethereum) that mints TSD to that wallet. Terms NectarGIVE and CannabisCoins run under: $10 min, $100,000 max, no fee, 100 first-time wallets per UTC day. This is the missing live destination for `destinationFor()` in `src/lib/bridge/topup.functions.ts`, so it unlocks both "send USDC" and the existing bank top-up.
- **Buy TSD from a person (SEEDS P2P)**: public no-key seller list (`/api/public/v1/p2p/offers?asset=TSD&side=sell`) plus a buy link carrying the wallet's own TSD address and an app tag; the trade, payment and release all happen on SEEDS. Display only — no keys, no credential.
- Patterns to mirror from Nectar Give: only a fully validated `ready` reply is saved or shown; address never re-pointed; 24h re-check; daily first-time-wallet ceiling and per-minute limiter counted in our own database; nothing read back from browser storage.
- [ ] Blocked on TSD Bridge: BeeKeeper is not a receiving partner there (only `np-give` and `cannabiscoins`; still true at tsd-swap `b057bfc`, 2026-12-22). Needs the partner name `beekeeper` (or the bridge's chosen string, then update `TSD_PARTNER` in src/lib/usdc/receiving.ts), its own credential handed to Bobby privately, and the bridge-side partner list/database change, each through the bridge's auditor. Until then the Top up screen says "USDC address top-ups are being switched on" and nothing is saved.
- **Decision (Bobby, 2026-12-17): build all of them.**
- [x] Seeds seller list built inside Top up (`src/lib/seeds/*`, `SeedsSellersPanel.tsx`), privacy page updated; 7 new tests; browser check against the live Seeds list passed. Since 2026-12-22 Top up is open everywhere, so the live site shows it to every unlocked wallet once this is published (needs auditor review).
- [x] Request to TSD Bridge written: `docs/tsd-receiving-partner-request-2026-12-17.md` (replaces the Nov 11 mint-address request).
- [ ] Bobby hands the request to the TSD Bridge project; wait for partner name, credential and terms.
- [x] USDC-address registration built (src/lib/usdc/*, `UsdcDepositPanel.tsx`, migration `drizzle/migrations/0003_usdc_receiving.sql`) and wired into `destinationFor()` for live bank top-ups; inert until `TSD_PARTNER_SECRET` is saved and the bridge lists `beekeeper` (2026-12-22). Needs auditor review before publishing; docs/usdc-address-topups.md.
- [x] Seeds P2P checked against the Seeds source (blockchainmint1/seeds at `92a3fe3`, 2026-12-23): what Seeds offers outside apps is exactly the seller list, the info endpoint and the buy link (`to` = buyer's TSD address, `app` = unverified 2–20 character key; TSD sell ads only; the buyer confirms the address on Seeds, the seller's own address is refused). BeeKeeper's integration matches, with `app=beekeeper`. Seller rows now show "✓ Online" only for recent desk activity and no status otherwise, as Seeds asked of apps (Dec 18); give-wallet still prints "Offline".
- [ ] Coming on Seeds, nothing to build yet: "Connected-app P2P buying" (approved apps hand Seeds a one-use identity proof or a TSD-address signature so a wallet-only buyer can open a trade without a separate Seeds sign-in; Cannabis Coins first; needs a partner credential and Seeds' auditor) and "signed, named partner links". When Seeds publishes the sender contract, BeeKeeper can sign it with the holder key (`signWithHolderKey`) and should ask for its own partner credential.
- [ ] Bobby: once TSD Bridge hands over the `beekeeper` credential, save it as the server secret `TSD_PARTNER_SECRET` (Lovable Cloud secrets, never in the repo) and confirm the exact partner name matches `TSD_PARTNER`.
- [ ] Apply migration 0003 (Lovable runs drizzle migrations on publish; confirm the three tables and two functions exist), then regenerate `supabase/schema.sql` for the auditors.
- [ ] One declared small USDC deposit from a test wallet, watched until the TSD arrives, before any merchant is told.
- [ ] One real Seeds purchase delivered to a BeeKeeper wallet, watched, after publication.
- [ ] Open: whether the bank top-up fee stays 3% when USDC-address top-ups are free.
- [ ] Unverified: whether either sister wallet has completed a real deposit end to end (CannabisCoins' 11.11 USDC test and NectarGIVE's ~$20 Seeds purchase were still open in the snapshots read).

## Cash-out rework: set up the bank inside BeeKeeper (2026-12-18)
- [x] First-time Cash out screen: amount ready, three plain steps, one button; link-code box kept as the fallback with exact instructions and an Open VectorPay button.
- [x] BeeKeeper's half of the in-wallet form: signed start, framed VectorPay page, automatic move to "Cash out $X" (`docs/vectorpay-embedded-setup-request.md`).
- [ ] VectorPay builds its half (setup session, framed form, `setup_wallet` on link status) — waits on the VectorPay project.
- [ ] Joint test with a sandbox bank, a bank that signs in on its own site, and an iPhone.
- [x] Auditor review 2026-12-18 repairs: R1 (`redirect: "manual"` on the setup call), R2 (two rules added to the VectorPay request), R2b (no setup form for an already-linked, unowned ID), P1 (same redirect fix in the Bridge client), advisories (call limits on status and finish, capped reply read, nudge throttle, recovery-words line under the form).
- [ ] Bridge sandbox webhook delivery: re-test on the published site now that Bridge calls no longer use `redirect: "error"` (unproven as the cause).
- [ ] Joint test addition: pop-up bank sign-in from inside the frame under BeeKeeper's `Cross-Origin-Opener-Policy: same-origin`.
- [ ] Auditor re-check of the repair commit before publishing.

## Cash-out: $5 quoted but refused as "less than $1", and the old 1% fee (2026-12-19)
- [x] TSD is now one line per holding address: screen amount, proof signer and sender agree (was: one summed line always signed by the main address).
- [x] Service fee removed everywhere (VectorPay prices BeeKeeper cash-outs at 0%); one-tap never plans more lines than an order may carry.
- [ ] Auditor review of this commit before publishing.
- [ ] Bobby re-tries the $5 cash-out after publication (cause confirmed in code, not yet on his wallet).
- [ ] Known, unchanged: the per-address TSD balance read treats an address the node can't answer for as zero.

## Cash-out: TSD on an address with no TXC for the network fee (2026-12-19)
Bobby hit "Not enough TXC to pay the network fee" on a TSD line and asked that the fee be sorted out inside the same tap.
- [x] One funding transaction puts the fee on every TSD address that needs it, from any TXC the wallet holds; each send then spends its own coin straight away (`src/lib/txc/omni-gas.ts`, `fundOmniGas` in `omni-send.ts`). No extra tap, no waiting for a block.
- [x] Wallet short on TXC: lines it can't cover are held back before the tap, and Cash out shows how much TXC to add and where.
- [ ] Auditor review of this commit before publishing.
- [ ] Not confirmed: which of the two causes Bobby's wallet hit (no TXC anywhere, or a second line that couldn't see the first line's change yet).
- [ ] Open question for Bobby: a merchant paid only in TSD holds no TXC at all — where should that first bit of TXC come from?
- [ ] More than 20 TSD addresses needing a fee: the rest go in the next cash-out.

## Bank setup keeps its place: auditor repairs (2026-12-19)
Auditor did not clear the lock-hold commit (`7d61c5a`, head `a5140d2`). Bobby chose: fix the return check, and ask for the password before money moves.
- [x] R1: both return paths (browser and native app) check the time away every time, hold or no hold, and lock when it was too long.
- [x] R2(a): after more than 15 seconds off screen with the bank form open, the first send, cash-out, consolidate or migrate asks for the password once (`src/lib/security/spend-guard.ts`, `SpendPasswordPrompt.tsx`); checked at every network broadcast. Five wrong passwords lock the wallet. Sweep of every sender: paying an invoice and the re-push of a saved EVM transfer were outside the check and are now inside it.
- [x] Re-check of `de52519` (Bobby chose all four): R3 — 5 idle minutes on screen with the bank form open owes the password (`requireSpendPassword`); wrong-password count is per unlocked session; the background TXC top-up waits instead of asking; delete/forget wallet ask first; stale reload comment corrected.
- [ ] Not built, carried to the overlay design: message signing and reading balances stay available during a hold (auditor A4).
- [x] Advisory: test that only the bank form takes a hold.
- [ ] Auditor re-check of this commit before publishing.
- [ ] After publication: phone test, wallet left off screen longer than 10 minutes with the bank form open comes back locked.
- [ ] Scheduled, not started: lock normally and show the password box over the bank form without closing it, then remove the hold (auditor's long-term design).
- [ ] Not built: counting VectorPay frame messages as activity for the idle timer (auditor's optional suggestion).
- [ ] To raise with VectorPay: resume an existing bank connection in a new session, for a phone that closes the tab.
