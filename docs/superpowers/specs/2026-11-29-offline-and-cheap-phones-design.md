# Weak internet and cheap phones (Bangladesh launch, part 7 of 7)

Restaurant Wi‑Fi drops, mobile data is slow, and many staff use low-end Android phones. Built last, so it covers
every screen from parts 1–6.

Servdeck runs on the internet. When the restaurant's Wi‑Fi drops, guests on their own mobile data can still order;
a staff phone without a connection won't see new orders until it reconnects. Running with no internet at all would
need a server inside the restaurant and is not part of this design.

## 1. For everyone (always on)
- **Status:** a clear "You're offline" bar, then "Back online", in each person's language (part 1). Screens keep the
  last data with "last updated 2 min ago".
- **Guests:** the cart stays on the phone; **Place order** retries by itself when the connection returns, with the
  existing request id, so it never orders twice. Help-call taps retry the same way.
- **Staff taps** (Accept, Ready, Served, Receive, Pick up, Take payment): retried automatically for up to a minute,
  then "Couldn't reach Servdeck — Try again". Nothing shows as done until the server confirms it.

## 2. Optional full offline mode (managers turn it on)
**Settings → Offline mode**, off by default; applies to staff phones only.
- **Local copy:** each staff phone keeps the menu, open tables and parcels, their orders and bills, and open jobs in
  IndexedDB, refreshed while online.
- **Working offline:** staff can accept orders (with an ETA), mark ready and served, take waiter orders and takeaways
  (part 3), and record **cash** payments (part 2). Each action goes into an **outbox** on the phone with its own id,
  time and staff member; the bar shows "3 changes waiting to send".
- **Syncing:** on reconnect the outbox is sent oldest first. The server applies each action **once** (by its id) and
  only moves an order forward (placed → accepted → ready → served). An action that no longer fits is skipped and the
  phone says why ("Order #12 was already served by Rahim"). Skipped actions stay listed until dismissed.
- **Orders taken offline** are checked against the current menu when they sync; if a dish sold out or its price
  changed, the order waits on the waiter's phone for confirmation instead of going to the kitchen.
- **Cash bills paid offline** get their bill number when they sync and show "number pending" until then.
- **Needs internet (never queued):** online and manual phone payments (part 5), discounts, settings, printing-station
  claims (part 3), ringing (part 4), reports (part 6).
- Server side: one `apply_offline_action` RPC (or a small set) that validates each queued action with the same rules
  as the live action, records its id, and returns applied / skipped-with-reason.

## 3. Cheap phones
- Performance targets for the guest menu and the staff kitchen and live screens: JavaScript and page weight
  budgets, a usable first screen within a few seconds on slow 3G, images sized for the screen.
- Polling slows when a screen is hidden; lighter animations when the phone asks for reduced motion; no large
  libraries on guest pages.
- Browser tests run key flows on a simulated low-end Android phone (4× CPU slowdown, slow 3G) and fail when a budget
  is broken.

## 4. Testing
- Unit: the outbox (order, ids, retry, skip reasons); the offline bar's states; budget checks.
- Database (pgTAP): offline actions apply once; orders only move forward; skipped actions return the right reason;
  offline cash bills get numbers in order.
- Browser (Playwright, network emulation): a guest goes offline mid-order and the order arrives once after
  reconnecting; a staff tap is retried; full offline mode with two phones accepting the same order offline, then
  syncing with a clear skip message on one; a cash bill paid offline gets its number on sync.
