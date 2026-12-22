# Bridge top-ups: going live

Top-ups run on Bridge's **sandbox** today (key `BRIDGE_API_TEST`, starts with `sk-test`).
The test flow was run end to end on 2026-11-11: test customer → test approval → deposit
account → $50 test deposit, with a $1.50 (3%) fee.

## Steps to go live

1. **Bridge approves the business.** Finish Bridge's business onboarding in the Bridge
   dashboard so live keys are allowed.
2. **TSD delivery is connected (in code since 2026-12-22).** `destinationFor()` in
   src/lib/bridge/topup.functions.ts delivers a live account's USDC to the wallet's own TSD
   Bridge landing address (src/lib/usdc/*, docs/usdc-address-topups.md). A live deposit
   account is opened only for a wallet whose address is saved and was confirmed by TSD
   today; until the wallet has fetched its USDC address at the top of Top up, the server
   refuses on purpose, so no live USDC goes to the wrong place. This needs BeeKeeper's
   TSD Bridge partner credential saved as the server secret `TSD_PARTNER_SECRET` and the
   bridge to list the `beekeeper` partner (docs/tsd-receiving-partner-request-2026-12-17.md).
3. **Live key.** Save the live key as the secret `BRIDGE_API_KEY`. It takes priority over
   the sandbox key. The environment follows the key's prefix automatically.
4. **Webhook.** In Bridge, create a webhook for
   `https://beekeeper.money/api/public/bridge/webhook` with the `virtual_account` and
   `transfer` categories. Copy the webhook's public key into the secret
   `BRIDGE_WEBHOOK_PUBLIC_KEY`, then enable the webhook. Do the same separately in the
   sandbox if you want test events. **Before enabling the live webhook, confirm one real
   sandbox delivery is accepted** (round-4 audit B4: the signature format in
   src/lib/bridge/webhook.ts is assumed from the docs, not yet seen on a real event).
5. **TSD delivery hardening (round-4 audit B8) — done in code, re-check at go-live.** The
   server calls one fixed origin (`TSD_ORIGIN` in src/lib/usdc/receiving.ts); a reply counts
   only when it repeats the wallet's own T… address (`parseReceivingReady`); the landing
   address is stored on the customer row (`destination_address`) and bank details are
   withheld whenever the wallet's saved USDC record is paused, failed or re-pointed; the
   partner key is the server secret `TSD_PARTNER_SECRET` (rotate by saving the new value the
   bridge issues — nothing is cached, the next call uses it); and the ready screen tells the
   customer that every deposit is converted at this wallet's own TSD Bridge address and
   arrives as TSD for the life of the account.
8. **Fee decision.** USDC-address top-ups carry no BeeKeeper fee (TSD's `feeBps` is shown as
   returned). Decide whether the bank path keeps its 3% before showing it.
6. **Data deletion.** Agree the retention period in docs/topup-data-retention.md before live KYC.
7. **Clean-up.** The sandbox key is saved twice (`bridge_api_test` and `BRIDGE_API_TEST`).
   Only `BRIDGE_API_TEST` is used, so the lowercase one can be deleted.

## How it is wired

- Fee: 3%, set as Bridge's `developer_fee_percent` on each deposit account (src/lib/bridge/fees.ts).
- Every top-up call is signed by the wallet's TEXITcoin holder key, and the Bridge record
  is keyed by that address (src/lib/bridge/topup-proof.ts).
- Stored: only Bridge reference IDs and the delivery address (`topup_customers`) and
  signed webhook events reduced to IDs and amounts (`topup_events`; no raw payload). No names,
  emails, ID documents or sender bank details.
- Live KYC can't start until the wallet holds a confirmed TSD Bridge USDC address (`startTopupKyc` checks `destinationFor`).
- Opening the deposit account is its own signed action (`create-account`); signed requests work once.
- The deposit history is read live from Bridge's virtual-account activity.

## Show the bank-transfer section
- Top up is open everywhere (USDC address and Seeds). The Bridge bank-transfer section is hidden
  on beekeeper.money and in the app shell until `BANK_TOPUP_VISIBLE = true` in
  `src/lib/bridge/visibility.ts`; the preview keeps it for sandbox testing. Flip it in its own
  reviewed commit once the steps above are done.
