# Request to VectorPay Website: bank setup inside BeeKeeper

**Status:** BeeKeeper's half is built (2026-12-18) and falls back to today's link-code steps until VectorPay answers. Nothing here changes how orders, deposits or payouts work.

## Why

Merchants tap **Cash out** in BeeKeeper and are asked for a "VectorPay code". To get one they must leave, find vector-pay.com, sign in, fill in a profile, connect a bank, find "Connect your wallet", make a code and bring it back within 10 minutes. Many give up. The goal: tap Cash out, fill in one short form that appears right there, connect the bank, and cash out.

## What the merchant sees

1. Taps **Cash out** in BeeKeeper → sees how much is ready and one button, **Set up my bank**.
2. VectorPay's form appears inside BeeKeeper's window: details → email code → connect bank.
3. The moment the bank is connected, BeeKeeper shows **Cash out $X** → one tap → VectorPay confirms the deposits and pays by ACH (unchanged).

## Who does what

VectorPay hosts the form on its own site; BeeKeeper only shows it in a frame. That keeps identity, the bank connection (Plaid) and bank details entirely at VectorPay, and keeps Plaid's script out of the wallet's page — a frame from another site cannot reach the wallet's keys. BeeKeeper never receives a name, email, address or bank login.

```text
BeeKeeper wallet          BeeKeeper server              VectorPay
    | sign customer ID  ->  | verify signature            |
    |                       | POST /beekeeper/setup  ->   | make one-time session
    |  <- setup_url         | <- { setup_url }            |
    | show setup_url in a frame  ----------------------->  | form: details, email code, bank
    |                                                      | link wallet ID to the account
    | every 6 s: signed "finished?" -> POST /beekeeper/link (status) -> { linked, payout_bank, setup_wallet }
    | shows "Cash out $X"                                  |
```

## What VectorPay needs to build

### 1. Start a setup session — `POST /api/public/beekeeper/setup`

Same signing as `/api/public/beekeeper/link` (`x-beekeeper-signature: sha256=<hmac of the raw body>`, `authenticateSignedPartner`, partner fixed by the secret, never by headers).

Request body:

```json
{ "account_ref": "bk_<40 hex>", "wallet_address": "T…", "parent_origin": "https://beekeeper.money" }
```

- `account_ref` — the wallet's private customer ID, as on orders.
- `wallet_address` — the wallet's TXC holder address. BeeKeeper has already verified a fresh signature from this address over this exact `account_ref`. Store it on the session.
- `parent_origin` — informational; VectorPay should use its own fixed allow-list (see 3), not this value.

Reply `200`:

```json
{ "setup_url": "https://vector-pay.com/embed/setup?session=<one-time token>", "expires_at": "2026-12-18T16:30:00Z" }
```

BeeKeeper accepts `setup_url` **only** if it is exactly `https://vector-pay.com/embed/setup` plus a query string (no `www`, no other path, no `#`), at most 600 characters. Anything else is refused and nothing is opened.

Rules:

- Session token: random (at least 128 bits), stored hashed, single wallet ID, expires in about 30 minutes, usable from one browser until it finishes.
- If `account_ref` is already linked to an account **with** a bank: return a session whose form shows "You're all set" and sends `done`.
- If it is linked **without** a bank: the form opens at the bank step for that account, after the usual emailed code proves the visitor is that account's owner.
- **`setup_wallet` is written exactly once**, by the session that creates the link. A session started for an `account_ref` that is already linked (the "You're all set" case and the "no bank yet" case) never sets or changes it.
- **Nothing is shown before the emailed code.** A session for an already-linked account shows no account details (name, bank, last 4) until the emailed code is confirmed — including on the "You're all set" screen.
- BeeKeeper will not normally ask for a session for an ID you already have linked unless the wallet asking is that ID's recorded owner; the two rules above must hold anyway.
- If the person's email already belongs to a VectorPay account linked to a different wallet ID of the same partner, VectorPay decides (suggest: allow several wallets per account, as the dashboard already does).
- Errors as JSON: `401 {"error":"unauthorized"}`, `409 {"error":"wallet_linked_to_another_account"}`, `429`. Until this endpoint exists, the current "no such page" answer (404, 405 or 406) is exactly what BeeKeeper expects — it falls back to the link code.

### 2. The form — `GET /embed/setup?session=…`

A narrow, single-column page (320–480 px wide), no site header or footer, that:

1. Collects full name, email and mailing address (what `customer_profiles` needs today).
2. Emails the 6-digit code and confirms it (existing checkout code logic).
3. Connects the bank with Plaid and saves it as the account's default `customer_banks` row (existing `verifyBank`).
4. Creates the `wallet_links` row for the session's `account_ref` itself — **no code for the merchant to copy** — and records the session's `wallet_address` on it as `setup_wallet`.
5. Shows a short "Bank connected" screen.

Requirements:

- **No cookies or sign-in session.** The page is framed by another site, where browsers block third-party cookies. Carry the session token in the URL and in request bodies only. Creating the customer account behind the scenes (keyed by the verified email) is VectorPay's choice; the merchant must not be sent through Honest Money sign-in inside the frame.
- **Plaid inside a frame.** Banks that sign in on their own site (Chase and other large banks) open a new window and return to a redirect address. Please test this framed. If Plaid can't run framed for those banks, open the bank step in a new window from the frame (a button the person taps), and have that window report back to the session. BeeKeeper's frame allows pop-ups, and BeeKeeper also shows its own "Open it in a new tab" link to the same `setup_url`, so the form must work as a normal top-level page too.
- **Messages to BeeKeeper** (optional but makes it feel instant), sent with `window.parent.postMessage(msg, "https://beekeeper.money")`:
  - `{ "type": "vectorpay-setup", "status": "done" }` when the bank is saved and the wallet is linked.
  - `{ "type": "vectorpay-setup", "status": "height", "height": 640 }` whenever the form's height changes (BeeKeeper clamps it to 420–900).
  BeeKeeper treats these only as a nudge to ask VectorPay's server; it never trusts their content.
- The page must not accept messages from its parent, and must not put the bank, name or email in the URL.

### 3. Allow BeeKeeper to frame that one page

`/embed/setup` (and nothing else) answers with:

```
Content-Security-Policy: frame-ancestors https://beekeeper.money
```

and no `X-Frame-Options: DENY` on that path. Every other page keeps `frame-ancestors 'none'`, including `/cash-out`.

### 4. Tell BeeKeeper who made the link — addition to `POST /api/public/beekeeper/link`

The status reply gains one field:

```json
{ "linked": true, "customer": { "first_name": "Ana" }, "payout_bank": { "institution": "Chase", "mask": "1234", "subtype": "checking" }, "setup_wallet": "T…" }
```

`setup_wallet` is the `wallet_address` of the setup session that created this link, or `null` for links made with a code. BeeKeeper records a wallet as the owner of a customer ID (which gates bank details and orders) only when this equals the address that signed the request. Without the field, BeeKeeper would have to ask the merchant for a link code after the form — the thing we are removing.

### 5. Nice to have

- Sandbox mode for the form so both sides can be tested without a real bank.
- The first cash-out email already goes out from VectorPay; mention BeeKeeper in it so the merchant recognises it.

## What BeeKeeper sends and keeps

- Sends VectorPay: the wallet's private customer ID (already sent today) and, new, its TXC holder address.
- Keeps on the device: first name and bank name + last 4 digits, as today.
- Never sees: full name, email, address, bank login, account or routing numbers.

## Joint test before publishing

1. Fresh wallet → Cash out → form appears → details, code, sandbox bank → BeeKeeper flips to "Cash out $X" without a code.
2. Same test with a bank that signs in on its own site.
3. Same test on an iPhone in Safari and from the home-screen icon.
4. A second wallet using the first wallet's customer ID is refused.
5. Closing the window mid-form and reopening continues or restarts cleanly.
6. A bank sign-in that opens in a pop-up from inside the frame returns correctly. BeeKeeper sends `Cross-Origin-Opener-Policy: same-origin`, which cuts the link between a pop-up and the window that opened it; if the bank step relies on that link, tell us and we decide together.
7. A session requested for an already-linked ID does not change `setup_wallet` and shows no details before the emailed code.
