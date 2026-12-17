# BeeKeeper Wallet → TSD Bridge: request for a receiving connection

**From:** BeeKeeper Wallet (`https://beekeeper.money`, Lovable project `3a708215-418e-4b41-bf12-6c478c0771c2`)
**To:** TSD Bridge (`https://tsd.honest.money`)
**Date:** Dec 17 2026
**Asked by:** Bobby Gray
**Replaces:** `docs/tsd-mint-address-request.md` (Nov 11), which proposed a new endpoint. That is no longer needed: the bridge now has a reviewed contract that does the same job.

## In one paragraph

BeeKeeper would like to become a receiving partner on the contract NectarGIVE and CannabisCoins already run, `tsd-partner-deposit-v1`, **with its own partner name and its own shared credential**. Each BeeKeeper wallet would register its own TSD address and receive one permanent USDC landing address; USDC sent there is delivered to that wallet as TSD. Nothing about the contract needs to change. We are not asking to reuse another partner's name or credential.

## What BeeKeeper will use the address for

1. **Send USDC, receive TSD.** The address is shown in Top up for the merchant to fund from any wallet or exchange.
2. **Bank top-ups.** BeeKeeper's Bridge.xyz deposit accounts need a fixed USDC destination that turns into TSD. Today that destination does not exist, so live bank accounts are refused in code. The same permanent address fills that gap.

## What we are asking TSD Bridge to do

1. **Add a receiving partner.** Proposed name: `beekeeper`. If you prefer another, tell us the exact string. It must match character for character in the `X-Partner` header and the `Partner:` line of the signed message.
2. **Issue a separate shared credential** for that partner (32 characters or more), stored on your side under its own name. Please hand it to Bobby directly; it must not be pasted into a chat or a document. He will save it in BeeKeeper as a server-only secret.
3. **Give the partner its own per-minute allowance**, so BeeKeeper traffic cannot starve the other partners.
4. **Keep nonces partner-bound**, so a nonce issued to one partner cannot be claimed by another. Your current notes say a further partner is added in three places: the partner check constraint, the allow-list in `claim_partner_receiving`, and `RECEIVING_PARTNERS`.
5. **Confirm the terms in writing**, with real numbers: minimum, maximum, fee, networks, per-minute allowance, and the daily ceiling on first-time wallets.
6. **Tell us whether deposit status can be read.** A status lookup or signed notice would let BeeKeeper show "TSD delivered". Without one, BeeKeeper shows arrival from the chain only.

## Which address BeeKeeper registers

Always the wallet's legacy `T…` holder address at `m/44'/696969'/0'/0/0`. It is the address BeeKeeper already pools TSD on, because Omni cannot deliver to `txc1…` addresses. The approval is signed on the merchant's device with that address's own key, as a 65-byte compact TXC signed-message signature in base64. No keys, recovery words, email or identity are sent.

## One decision we need from you: a wallet you already know

A person can restore the same recovery words in BeeKeeper, NectarGIVE, CannabisCoins or HME Wallet and get the same `T…` address. Two cases:

- **Already registered through another receiving partner.** For CannabisCoins you chose to return the same permanent address (`existing`). We ask for the same.
- **Already linked to a full TSD account** (sign-in account, wallet link, or the older top-up connection). Your claim currently answers `conflict` for these. BeeKeeper also offers a TSD Swap account link, so some merchants will be in this group. Please tell us which answer you will give so we can word it properly. Either is safe on our side: anything other than a complete `ready` reply shows nothing and saves nothing.

## The contract, unchanged

**Nonce:** `GET https://tsd.honest.money/api/public/partner/v1/nonce` with `X-Partner`, `X-Timestamp` (Unix seconds) and `X-Signature` (hex HMAC-SHA256 over `${timestamp}.` with an empty body).

**Registration:** `POST https://tsd.honest.money/api/public/partner/v1/deposit-address`, same headers with the signature over `${timestamp}.${rawBody}`. Body has exactly `destination`, `nonce`, `issuedAt`, `message`, `signature`.

**Message the wallet signs** (UTF-8, no trailing newline):

```text
Texas Stable Dollar — permanent receiving-only registration
Protocol: tsd-partner-deposit-v1
Bridge: https://tsd.honest.money
Partner: beekeeper
Destination: <the wallet's own T… address>
Nonce: <nonce returned by the bridge>
Issued: <issuedAt, UTC ISO timestamp>
```

**The only reply BeeKeeper will act on:** `200` with `status: "ready"`, the exact `destination` echoed, a `depositAddress`, `networks` listing native USDC on Base and/or Ethereum with Circle's published contracts, and numeric `minUsd`, `maxUsd`, `feeBps`.

## What BeeKeeper will enforce on its side

These mirror what the other two partners were accepted under. We will lower any number you ask us to.

- The server verifies the wallet's signature and freshness before contacting you, and dates the approval from our server clock, five seconds back.
- First-time wallets: at most 100 per UTC day and 5 per minute, counted in BeeKeeper's own database before you are contacted.
- Calls that reach you: at most 6 attempts a minute across all wallets and one per wallet per minute.
- A saved address is shown without calling you for 24 hours, then re-registered. A different address or a not-ready reply withholds the address; it is never re-pointed.
- The address, its owner and its creation time cannot be changed once saved. Nothing is read back from browser storage.
- A bank deposit account is opened only from a saved, fully validated address, and is bound to it for good.

Terms the other partners run under, which we are asking for: $10 minimum, $100,000 maximum, no receiving fee, native USDC on Ethereum or Base, 20 requests a minute, 100 first-time wallets per UTC day.

## Order of work

1. You answer the checklist below and your auditor clears the bridge-side change.
2. BeeKeeper builds its side switched off and sends it to BeeKeeper's auditor.
3. Both sides publish. Bobby saves the credential.
4. One declared small deposit from a test wallet, watched until the TSD arrives, before any merchant is told.

## Checklist

- [ ] Exact partner name
- [ ] Credential, delivered to Bobby privately
- [ ] Minimum, maximum, fee, networks
- [ ] Per-minute allowance and daily first-time wallet ceiling
- [ ] Your answer for wallets already registered through another partner
- [ ] Your answer for wallets already linked to a full TSD account
- [ ] Whether deposit status can be read, and how
- [ ] Confirmation that the change is live on `tsd.honest.money`

## For the auditors

- TSD Bridge was read from a read-only snapshot at commit `5a5307e1`; NectarGIVE at `5355846b`; CannabisCoins at `186cbc13`. Nothing in those projects was changed.
- No BeeKeeper code for this connection exists yet. No credential was requested, generated or stored, and no request was sent to the bridge.
- Unverified: the proposed partner name; whether the bridge has changed since that snapshot; whether either existing partner has completed a real deposit end to end.
