# Bangladesh payment methods: research notes (for launch part 5, online payments)

Collected 2026-11-29 from providers' own developer pages where possible. **UNCONFIRMED** marks anything that did not
come from an official source. Re-check every URL, field name and fee before building part 5.

## The rule for every gateway
The browser redirect only tells our server to check. A bill is paid only after **our server** asks the provider
(execute, validate or query) and the amount, currency and our payment id match. bKash: a success callback "isn't
final confirmation" (https://developer.bka.sh/docs/tokenized-without-agreement.md). SSLCommerz: call the Validation
API before updating records (https://developer.sslcommerz.com/doc/v4/). aamarPay: use its Search Transaction API.

## Manual mode (works for every restaurant on day one)
- Settings per method: account number, account type (personal / merchant / Personal Retail Account / agent),
  optional QR image, short instructions for guests.
- The guest pays in their own app, then enters the transaction ID (TrxID) and sender number; staff check it in their
  merchant app or SMS and confirm. A TrxID is unique per restaurant, so one payment can't settle two bills.
- **Bangla QR:** Bangladesh Bank ordered providers to replace their own QR codes with the interoperable Bangla QR at
  merchant points by 30 June 2026, at zero fee between operators, and ties trade-licence renewal to having one
  (Dhaka Tribune and Financial Express, Sep 2026). One Bangla QR image can be paid from bKash, Nagad, Upay or a bank
  app, so "Bangla QR" deserves its own method type.
- Rocket (DBBL) and Upay (UCB): no public direct merchant API found for small merchants; manual mode only (or via an
  aggregator's hosted page).

## bKash: Tokenized Checkout, API v2 (public docs)
- Secrets: `username`, `password` (headers on grant-token), `app_key`, `app_secret` (body).
- Sandbox base: `https://tokenized.sandbox.bka.sh/v2/tokenized-checkout/`. Live base `https://tokenized.pay.bka.sh`
  is **UNCONFIRMED** (third-party packages).
- Flow: `POST auth/grant-token` → `id_token` (3600 s), `refresh_token` (30 days; `auth/refresh-token` at most 2 times
  an hour, else blocked an hour: cache the token per restaurant in the database) →
  `POST payment/create` (headers `Authorization`, `X-App-Key`; body `payerReference`, `callbackURL`, `amount`,
  `currency` BDT, `intent` `sale`, `merchantInvoiceNumber`) → redirect the guest to `bKashURL` unchanged → callback
  with `paymentID`, `status` (`success`/`failure`/`cancel`) → `POST payment/execute {paymentId}`; paid only when
  `transactionStatus` = `Completed`; keep `trxId`. A paymentId lives 24 h and executes once; on a 30 s timeout call
  `POST query/payment`, never execute again.
- Refund: `POST refund/payment/transaction` (`paymentId`, `trxId`, `refundAmount`, `sku`, `reason`), up to 10
  partial refunds within 60 days.
- Optional IPN (AWS SNS format, completed payments only), set up by bKash support.
- Docs: https://developer.bka.sh/docs/grant-token.md, create-payment-3.md, execute-payment-4.md, refund.md.
- Gotchas: old v1.2.0-beta tutorials (`mode: "0011"`) still circulate; `paymentId` vs `paymentID` casing; onboarding
  needs NID, trade licence, bank account and a website/app; fees about 1.85–2.1% **UNCONFIRMED**.

## Nagad: merchant gateway (**UNCONFIRMED**: docs are private; from open-source packages)
- Settings: `merchant_id`, `merchant_number`, `merchant_private_key` (secret, RSA), `nagad_pg_public_key`, sandbox flag.
- Flow: `POST check-out/initialize/{merchantId}/{orderId}` with RSA-encrypted `sensitiveData` and a SHA256withRSA
  `signature` → decrypt to get `paymentReferenceId` and `challenge` → `POST check-out/complete/{paymentReferenceId}`
  (amount, `currencyCode` "050", challenge, `merchantCallbackURL`) → redirect to `callBackUrl` → callback →
  `GET verify/payment/{paymentRefId}`; paid when `statusCode` "000", `status` "Success".
- Gotchas: Nagad whitelists our server IP/domain and callback URL, which needs a fixed outbound IP (a problem on
  serverless hosting); keys come from the Nagad merchant portal.

## Aggregators: cards and wallets on one hosted page
- **SSLCommerz** (public docs, https://developer.sslcommerz.com/doc/v4/): secrets `store_id`, `store_passwd`; sandbox
  `https://sandbox.sslcommerz.com`, live `https://securepay.sslcommerz.com`. `POST /gwprocess/v4/api.php` (amount
  10–500000, `tran_id`, success/fail/cancel URLs, customer and product fields, `ipn_url`) → redirect to
  `GatewayPageURL` → IPN/redirect with `val_id` → `GET /validator/api/validationserverAPI.php`; paid when status
  VALID/VALIDATED and amount, currency and `tran_id` match. Refunds need our public IP registered. ৳25,500 setup and
  2.5% (3.5% AMEX) (https://sslcommerz.com/pricing/); takes bKash, Nagad, Rocket. Onboarding: trade licence, TIN,
  cheque leaf, NID, DBID, enrolment form.
- **aamarPay**: `store_id`, `signature_key`; `POST /jsonpost.php` → `payment_url` → verify with
  `GET /api/v1/trxcheck/request.php`. Fees and wallet list **UNCONFIRMED**.
- **shurjoPay**: `username`, `password`, `prefix`; `POST /get_token` → `POST /secret-pay` → `checkout_url` →
  `POST /verification` (`sp_code` 1000). Lists bKash, Nagad, Rocket, Upay and more; weekly settlement; onboarding
  includes a stamp-paper agreement. Fees not published.

## Recommendation for part 5
1. Manual mode first: Bangla QR, bKash, Nagad, Rocket, Upay (number, type, QR), with TrxID confirmation by staff.
2. bKash Tokenized Checkout direct (largest user base, public docs, no RSA).
3. One aggregator for cards (SSLCommerz best documented; shurjoPay covers the most wallets).
4. Nagad direct last (private docs, RSA, IP whitelisting).
Every gateway: secrets encrypted per restaurant (Vault, like the AI key), never sent to the browser; sandbox/live per
restaurant; callback URLs carry only our payment id; settle idempotently; query the provider after a timeout.
