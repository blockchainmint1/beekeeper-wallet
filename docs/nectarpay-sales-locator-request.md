# Request to NectarPay: tell a linked wallet where its sales were paid

**From:** BeeKeeper Wallet (beekeeper.money) · **Date:** 2026-12-17 · **Status:** Built and live in NectarPay (`b2fb4e86f79c75d23343b46ea098c7f676cb8f16`) after auditor approval. BeeKeeper's signed live connection is verified; the real paid-sale joint test remains.

## Why

NectarPay picks the receive address for every sale. The wallet never hears
which address number was used, so it finds money by checking addresses in
order and stopping after a look-ahead (20 addresses). Two ordinary situations
push a paid sale past that point:

- a store set to **a fresh address for every sale** on Ethereum / Base / BNB;
- **a run of abandoned checkouts** on Bitcoin, Litecoin, Dogecoin, TXC or ISK,
  followed by a paid one.

The money is the merchant's and is safe, but their wallet doesn't show it,
and it looks like they were scammed. NectarPay already knows the answer
(`address_index` on every sale). We are asking for one read-only endpoint
that hands the linked wallet that answer.

## The endpoint

`POST https://app.nectar-pay.com/api/public/v1/wallet-link/sales`

It is a sibling of the existing `wallet-link/status` and uses the **same
signing recipe byte for byte** (canonical JSON of `payload`, TEXITcoin
message prefix, BIP-137 recoverable signature, TXC P2PKH identity address at
`m/44'/696969'/0'/0/0`).

### Request

```json
{
  "payload": {
    "v": 1,
    "type": "hm-link-sales",
    "nonce": "5f0c…32 hex chars",
    "issued_at": "2026-12-17T15:00:00.000Z"
  },
  "signature": "<base64 BIP-137>",
  "address": "<TXC identity address>"
}
```

### Reply (200)

```json
{
  "linked": true,
  "chains": [
    { "chain": "EVM",  "paid_count": 143, "highest_paid_index": 57, "highest_paid_address": "0x…" },
    { "chain": "BTC",  "paid_count": 9,   "highest_paid_index": 31, "highest_paid_address": "bc1q…" },
    { "chain": "DOGE", "paid_count": 0,   "highest_paid_index": null, "highest_paid_address": null }
  ]
}
```

A signer with no linked store gets `{ "linked": false }`.

### Field rules

| Field | Meaning |
| --- | --- |
| `chain` | Uppercase wire key, the same keys the link uses: `EVM` (Ethereum, Base and BNB together — one address serves all three), `BTC`, `LTC`, `DOGE`, `TXC`, `ISK`, `TRX`, `SOL`, … One row per key, no duplicates. |
| `paid_count` | Whole number of sales on that chain that were **paid** (fully or partly — any sale that received money, including late and underpaid ones), across every store this wallet is linked to. |
| `highest_paid_index` | The largest `address_index` among those sales, or `null` when `paid_count` is 0. Shared-address sales count as index 0. |
| `highest_paid_address` | The receive address NectarPay derived at that index from the key this wallet handed over, or `null` when there are no paid sales. |

Only sales whose address was derived from **the key currently on file from
this signer** count. Sales paid to an older, different wallet must be left
out (the wallet would reject the row anyway — see below).

### Security we rely on NectarPay for

- The signature is the only authentication: answer only for the stores linked
  to the signing address. No token.
- `issued_at` within ±5 minutes of server time, as `status` does today.
- Please make each `nonce` **single-use** within that window.
- JSON replies only, no redirects (BeeKeeper's relay refuses both), and the
  reply must stay well under 256 KB — it will, it is a handful of rows.
- No customer data, amounts, transaction IDs or invoice IDs in the reply.
  Counts and one address per chain are all we need.

### What BeeKeeper does with the answer

- It is treated as a **map of where to look, never as a balance**. Balances
  still come from the chains.
- A row is accepted only if the wallet derives `highest_paid_address` itself
  at `highest_paid_index`. A row that doesn't match is ignored and shown to
  the merchant as "NectarPay's record doesn't match this wallet".
- Accepted rows make every balance check, and the one-tap cash-out, look at
  least that far (currently capped at the first 200 addresses per chain; past
  that the merchant is told plainly).
- The merchant sees: "All 143 NectarPay sales were paid to addresses this
  wallet checks", or the chain that needs a closer look.

## Nice to have later (not needed now)

- `highest_issued_index` per chain, so the wallet can skip ahead when handing
  out its own receive addresses.
- A paged list of paid sales (`address_index`, `address`, `paid_at`) for a
  per-sale reconciliation screen.

## How to test together

1. Link a test wallet to a test store set to "fresh address for every sale".
2. Pay sale #25 on Base (or abandon 20 Bitcoin checkouts, then pay one).
3. In BeeKeeper: Settings → Ecosystem link → **Find my NectarPay sales** →
   Check. The sale should appear in the balance and in the cash-out button.
