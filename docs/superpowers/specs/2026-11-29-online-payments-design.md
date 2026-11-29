# Online payments (Bangladesh launch, part 5 of 7)

Guests pay from their phone: by sending money themselves and entering the transaction ID (manual), or through an
online gateway that confirms the payment automatically. Each restaurant decides when guests pay and which methods
they can use; everything is off by default. Provider details are in `2026-11-29-payments-research.md` (re-check them
before building). Builds on part 2 (bill, payment methods, `bill_payments`), part 3 (takeaway) and part 4 (ringing
staff to check a payment).

## 1. Settings → When guests pay (managers)
Chosen separately for **tables** and **takeaway**:
| Option | What happens |
|---|---|
| **Pay staff only** (default) | No paying on the phone; staff record payments as in part 2. |
| **Pay later** | **Pay bill** on the guest's phone pays the whole current bill (VAT, service charge, discount) at any time; they can still pay staff instead. |
| **Pay first** | After **Place order**, the guest pays that order's amount (with its share of VAT and service charge); the order goes to the kitchen only once the payment is confirmed. An abandoned payment never sends the order; the cart is kept for 15 minutes. |

"Pay later" and "Pay first" need at least one method that guests can use (§2).

## 2. Settings → Payment methods (part 2's page, extended)
**Manual phone payment** (bKash, Nagad, Rocket, Upay, Bangla QR, from part 2): a switch **Guests can pay with this**.
The guest sees the number or QR and short instructions, pays in their own app, then enters the transaction ID and
sender number.

**Online gateways**, each off by default, each with **test / live** mode:
| Gateway | Settings (secret ones write-only) |
|---|---|
| bKash (Tokenized Checkout v2) | `app_key`, `app_secret`*, `username`, `password`* |
| SSLCommerz (cards and wallets) | `store_id`, `store_passwd`* |
| Nagad | merchant ID, merchant number, merchant private key*, Nagad public key |
| shurjoPay | `username`, `password`*, `prefix` |

- Secrets are stored per restaurant in Supabase Vault (as the platform AI key is), never returned to the browser;
  the page shows only "saved · ends in 1a2b".
- **Test connection** tries a login (bKash grant token, SSLCommerz session request in test mode, shurjoPay token,
  Nagad initialize) and answers in a short sentence, never the provider's text.
- The page shows the callback and notification URLs to copy into the provider's merchant portal.
- Nagad carries a warning: Nagad whitelists the server's address, which needs a fixed outbound IP on the host.

## 3. Paying on the phone
- The guest sees the methods the restaurant turned on for guests, picks one and confirms the amount.
- **Manual:** the payment waits for staff. A **Check payment** job rings staff (part 4): "T4 · bKash ৳850 · TrxID
  8N7A6B5C · from 017…", with **Confirm** and **Reject** (reason). Confirm records it on the bill (pay later) or
  releases the order to the kitchen (pay first). The guest's phone shows "Waiting for staff to check your payment",
  then the result.
- **Gateway:** the server creates the payment with the provider and sends the guest to the provider's page; the
  provider sends them back to "Checking your payment…". The server confirms with the provider itself (bKash execute
  / query, SSLCommerz validation API, Nagad verify, shurjoPay verification), matching amount, currency and our
  payment id, then records it. Failed or cancelled: the guest sees why and can try again or pick another method.
- Money goes straight to the restaurant's own merchant account; Servdeck never holds money.

## 4. Data and safety
- `online_payments`: restaurant, tab, order (pay first) or bill, method, amount, status (`pending`,
  `awaiting_staff`, `paid`, `failed`, `cancelled`, `expired`), provider references, guest-entered TrxID and sender,
  checked by / at. A paid one creates the `bill_payments` row (part 2).
- Callback and notification URLs carry only our payment id; the amount always comes from our database.
- Confirming twice does nothing more (idempotent); after a timeout the server queries the provider instead of
  guessing; a pending payment expires after 30 minutes.
- bKash's token is cached per restaurant in the database (bKash blocks frequent re-logins).
- Transaction IDs are unique per restaurant and method, for manual and gateway payments alike.
- Provider requests go only to the provider's fixed hosts (test or live), with timeouts and no redirects followed.

## 5. Pay first and the bill
Each pay-first order is paid with its own share of VAT and service charge (the part 2 formula on that order alone).
A manager discount can't change orders already paid online. Refunds are done in the provider's portal, outside
Servdeck.

## 6. Not in this part
Paying a share of the bill, tips, refunds inside Servdeck, Servdeck collecting money on a restaurant's behalf.

## 7. Testing
- Unit: each provider's request building and verification against recorded sample answers (stand-in fetch, never a
  real provider); amount and id matching; idempotency; token caching rules.
- Database (pgTAP): payment state changes; pay-first orders reach the kitchen only when paid; unique transaction IDs;
  manager-only settings; secrets never readable by restaurant users.
- Browser (Playwright) with a built-in fake gateway (`SERVDECK_FAKE_PAYMENTS=1`, ignored in production): pay first
  (order reaches the kitchen only after paying); pay later (bill paid from the phone, table shows paid); a failed
  gateway payment; a manual TrxID confirmed and one rejected.
- A real sandbox run with bKash, SSLCommerz and shurjoPay test accounts is the owner's manual check.
