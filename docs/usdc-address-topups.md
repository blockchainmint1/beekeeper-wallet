# USDC address top-ups (TSD Bridge) — how it works and what is still needed

Built 2026-12-22, alongside opening Top up to everyone. Mirrors the receiving-only
registration NectarGIVE Wallet runs (`tsd-partner-deposit-v1`), under BeeKeeper's own
partner name. Needs an independent review before it is published, per the standing rule
that every change goes to the auditor first.

## What the merchant sees

Top up now opens on every host, for every unlocked wallet, and offers in this order:

1. **Send USDC, receive TSD** — "Get USDC address" fetches this wallet's permanent USDC
   landing address at TSD Bridge and shows it with a QR code, the networks (Base and/or
   Ethereum), TSD's minimum, maximum and fee, and the T… address the TSD is delivered to.
2. **Buy TSD from a person** — the Seeds seller list (`src/lib/seeds/*`), unchanged.
3. **Bank transfer** (Bridge, bridge.xyz) — only where `bankTopupOnHost()` allows it:
   hidden on beekeeper.money and in the app shell until `BANK_TOPUP_VISIBLE` is flipped;
   preview builds keep the sandbox flow for testing.

Until BeeKeeper's partner credential is saved, the first panel says
"USDC address top-ups are being switched on. Nothing to send yet." and nothing is saved.

## The flow (src/lib/usdc/*)

1. The wallet signs a `usdc-nonce` top-up proof with its holder key (`m/44'/696969'/0'/0/0`,
   the legacy T… address that receives TSD) and calls `usdcDepositNonce`.
2. The server verifies the proof (`checkTopupProof`), burns its nonce, rate limits, and
   answers `off` when `TSD_PARTNER_SECRET` is missing. Otherwise it reads the wallet's saved
   record: confirmed within 24 h → `ready` with the saved address, no TSD call. Paused or
   failed → `blocked` with a reason. Missing or older than a day → a first-time wallet takes
   one of today's 100 places (`claim_usdc_registration_slot`), the call takes one of this
   minute's 6 attempts (`claim_usdc_tsd_attempt`), and the server fetches a nonce from
   `GET https://tsd.honest.money/api/public/partner/v1/nonce` (HMAC-SHA256 headers
   `X-Partner: beekeeper`, `X-Timestamp`, `X-Signature` over `${timestamp}.`).
3. The wallet builds the canonical message (`receivingMessage`) with the nonce and an
   issue time taken from the server's clock minus five seconds, signs it with the same
   holder key, verifies its own signature, and calls `usdcDepositRegister` with a fresh
   `usdc-register` proof plus `nonce`, `issuedAt` and the approval signature.
4. The server verifies the proof again, re-checks the approval (`checkApproval`: canonical
   text rebuilt for the proven signer, fresh, signature valid), takes the `register` attempt,
   and posts the five-field body to `/deposit-address`. Only a `200` with `status: "ready"`,
   the same destination echoed, an EVM address, native USDC contracts on Base/Ethereum and
   numeric limits is accepted (`parseReceivingReady`).
5. New wallet: the record is inserted (lower-case address, `ignoreDuplicates`) and read back;
   any mismatch is a refusal. Saved wallet on its daily check: a match refreshes limits, fee
   and networks (never the address); a different address or a not-receiving answer pauses
   the record (`enabled` false, `check_failed_at`), retried after an hour and lifted only by a
   matching answer; no answer or a rate limit changes nothing and shows nothing.
6. The browser re-validates the reply (`acceptDeposit`) for its own address before showing
   it and keeps it in memory only, for ten minutes.

The same saved record is the only live destination for Bridge bank deposit accounts
(`destinationFor()` → `liveDestinationFrom()`): opening an account needs a record TSD
confirmed today; an existing account's bank details are shown only while the record is in
good standing and still points at the account's saved landing address.

## Database (drizzle/migrations/0003_usdc_receiving.sql)

- `usdc_receiving_addresses`: one row per wallet; service role may select, insert and
  update the terms/check columns only; a trigger refuses any change to owner, address or
  creation time; RLS on, no client grants.
- `usdc_registration_slots` + `claim_usdc_registration_slot(p_owner, p_daily, p_minute)`:
  the daily ceiling on first-time wallets and a per-minute cap, serialised with an advisory lock.
- `usdc_tsd_attempts` + `claim_usdc_tsd_attempt(p_owner, p_step, p_global)`: one attempt per
  wallet per minute, a global per-minute allowance, one registration per started attempt.

Lovable applies drizzle migrations on publish. After publishing, confirm the three tables
and two functions exist and regenerate `supabase/schema.sql`.

## What only Bobby can do

1. Get the TSD Bridge side done (docs/tsd-receiving-partner-request-2026-12-17.md): the
   bridge must list a `beekeeper` receiving partner and issue its credential. At tsd-swap
   `b057bfc` (2026-12-22) the partner list still holds only `np-give` and `cannabiscoins`.
2. Save that credential as the server secret `TSD_PARTNER_SECRET` in Lovable Cloud. Never
   paste it into chat, a document or the repo. Rotation: save the new value; nothing is cached.
3. If the bridge chooses a different partner string, change `TSD_PARTNER` in
   `src/lib/usdc/receiving.ts` (one line, covered by a test) before saving the secret.
4. Decide the bank-path fee (3% today) before `BANK_TOPUP_VISIBLE` is flipped.

## Test plan after publishing

1. With no secret saved: Top up opens on beekeeper.money, the USDC panel says it is being
   switched on, the Seeds list loads, no bank section is shown. Nothing written to
   `usdc_receiving_addresses`.
2. With the secret saved and the bridge live: one test wallet taps "Get USDC address" and
   gets an address whose `destination` is its own T… address; the same address comes back on
   a second visit with no TSD call; a restored copy of the same wallet in another browser gets
   the same address.
3. One declared small USDC deposit (at or above TSD's minimum) to that address, watched
   until the TSD arrives in the wallet, before any merchant is told.
4. Preview only: the bank-transfer section still runs the sandbox flow end to end.

## Not verified here

- No call was made to tsd.honest.money from this build; the contract was read from the bridge
  source (`src/lib/nectar-receiving*.ts`) and from NectarGIVE Wallet's working client.
- The migration was not applied to a database in this session.
- Phone and desktop screens were not exercised in a browser.
