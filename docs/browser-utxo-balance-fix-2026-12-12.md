# BeeKeeper browser BTC/LTC/DOGE balance repair

## Summary
Adapted the independently reviewed HME Wallet browser-balance repair (HME commit `686e11260611b0144e6914dfe4d22fef175e5ad3`) to BeeKeeper. No wallet secrets, sign-in code or token handling were copied. BeeKeeper retains its own trusted-origin list and its existing upstreams.

## Scope and behavior
- The UTXO relay accepts the browser-managed, exact `Sec-Fetch-Site: same-origin` value. Existing trusted-origin and same-host checks remain. The no-referrer policy, path restrictions and upstream order are unchanged.
- The caller guard is browser/quota protection, not authentication: non-browser clients can supply headers. No new per-IP rate limiter is claimed or added.
- BTC, LTC and DOGE discovery, UTXO reads and required legacy transaction reads fail if any lookup fails. Discovery hints are saved only after a complete successful scan.
- Dashboard breakdowns, totals, full-wallet tiles, detail sheets, watch-only tiles and Send availability no longer infer zero from missing coin data. Successful cached results remain available after a failed refresh; without a successful snapshot, the affected display says Unavailable.
- Both dashboard and full-wallet transaction aggregation propagate failures rather than returning an empty list. Previously loaded activity remains visible with an unavailable/refresh warning.
- The dashboard refresh reports an error rather than success if a refreshed query fails.

## Verification
- Reproduced the live BeeKeeper browser request returning HTTP 403 with no referrer, using a publicly known Bitcoin address. No customer wallet was read or modified.
- In local preview, actual Chromium same-origin, no-referrer requests returned HTTP 200 through all three existing explorer backends; a known funded Bitcoin address returned a positive balance.
- Foreign-origin requests were rejected with 403 for BTC/LTC/DOGE.
- Browser test with a disposable wallet and simulated explorer responses: initial refusals showed Unavailable and activity unavailable; refresh recovered all three funded balances; subsequent refusals retained those balances; the full-wallet Bitcoin card retained its successful value.
- Unit suite: 157 passing tests across 21 files, including 37 caller-policy and scan-failure regression tests.
- Platform compilation entry after code changes: build OK.

## Boundaries / reviewer checklist
No funds were sent. No real affected merchant wallet or physical iPhone was tested. The screenshot test values are simulated, not balances belonging to Bobby or any customer. Last-known BTC/LTC/DOGE data is retained in the current query session; this change does not introduce new persistent balance storage. Old Safari versions lacking Fetch Metadata may remain unable to supply same-origin evidence when both Origin and Referer are absent; the existing trusted-origin behavior remains unchanged.

Publication of this BeeKeeper change awaits independent auditor review. HME approval is comparison evidence, not automatic approval of BeeKeeper’s adaptation. After approval and publication, JP should refresh the affected wallets in Chrome and the iPhone home-screen install and confirm balances plus activity.

The accompanying auditor file identifies the exact BeeKeeper commit and includes its patch for independent review.
