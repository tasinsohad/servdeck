# Ringing help calls and handing over ready food (Bangladesh launch, part 4 of 7)

Today a help call sends one push notification to staff on shift, can be claimed ("I'm on it"), and escalates every
2 minutes; ready food waits on the kitchen board until a waiter notices it. Owners want staff phones to **ring until
someone takes the job**, a choice of who gets rung, and a clear handoff of ready food. Builds on part 1 (Bangla
texts and push in each person's language) and part 3 (takeaway parcels, which have no table).

## 1. Jobs and who can be rung
- A **job** is a help call (waiter, bill, water) or, when the manager turns it on, a ready order to deliver.
- Candidates: active **waiters on shift**. If none is on shift, active **managers on shift**. Kitchen staff are never
  rung.

## 2. Settings → Ringing (managers)
| Setting | Values | Default |
|---|---|---|
| Mode | Ring everyone · Take turns · Table sections · Least busy | Ring everyone |
| Time to answer | 15–120 s | 30 s |
| Ready food | Ring waiters like help calls · Kitchen assigns | Kitchen assigns |

**Table sections:** on the Tables page the manager assigns each table to at most one waiter (a waiter can have many
tables). Takeaway parcels and tables without a section ring everyone.

## 3. Who gets rung (the engine)
- **Ring everyone:** offer the job to every candidate at once.
- **Take turns:** offer to one candidate at a time, ordered by when they last received a job (never received first),
  skipping anyone already holding an open job; after "time to answer" move to the next; after one full round, ring
  everyone.
- **Table sections:** offer to the table's waiter if they are a candidate; after "time to answer", ring everyone.
- **Least busy:** offer to the candidate holding the fewest open jobs (ties: longest since last received); after
  "time to answer", ring everyone.
- **Not me** passes the job to the next person immediately (in Ring everyone it only silences that person).
- A job offered to everyone stays offered to everyone until someone receives it; staff who come on shift meanwhile
  start ringing too.
- Data: `staff_jobs` (restaurant, kind `help_call` / `food_ready`, help call or order id, status `ringing` /
  `received` / `done` / `cancelled`, `received_by`, timestamps) and `job_offers` (job, staff or "everyone", offered
  at, round, passed). `staff.last_job_at` for take-turns order. `tables.section_staff_id`.
- RPCs: `receive_job` (one winner, atomic; the loser sees "Rahim took it"), `pass_job`, `finish_job`; manager-only
  settings and sections saves; all suspension-aware.
- **Timer:** a server job every 15 seconds (pg_cron if the database supports second-level schedules, else the
  existing cron target endpoint) advances offers whose time is up and sends the next round of pushes. It replaces
  today's 2-minute escalation; the overview's "needs attention" keeps flagging jobs nobody received.

## 4. Ringing on the phone
- **Servdeck open:** a full-screen **ringing card** over any staff page, with a loud repeating ring and (Android)
  vibration, showing "T4 needs the bill", "T4 wants water", "Food ready · T4 · Order #12" or "Food ready · Parcel #7".
  Buttons **Receive** and **Not me**. Several jobs ringing at once stack, oldest first.
- **Receive** stops the ringing for everyone and moves the job to the waiter's **My jobs** list (**Done** for a help
  call, **Served** for food).
- **Locked phone or Servdeck in the background:** a push notification repeated every 15 seconds (same tag, renotify,
  sound and vibration) until the person receives it or it is no longer offered to them; tapping it opens the ringing
  card.
- **Sound needs a tap:** turning **On shift** on also switches ringing on (unlocks audio) and asks for notification
  permission; a banner says when ringing is off on this phone and why.

## 5. Ready food handoff
- **Kitchen board → Ready:** **Assign to…** lists waiters (on shift, how many open jobs) and rings only the chosen
  one; **Handed over** means the kitchen gave it to a waiter directly: it marks the order served in one step,
  optionally recording which waiter took it.
- **Waiters:** **Pick up** (receive), then **Served** at the table. With "Ring waiters like help calls", every ready
  order becomes a ringing job through §3.
- Managers can do everything the kitchen and waiters can.

## 6. Later (its own part)
A small Android app wrapping the same site, with high-priority push and a full-screen alert, so jobs ring like a
phone call over the lock screen. Needs a Google Play developer account and Firebase.

## 7. Errors and edge cases
- Nobody on shift: the job rings managers on shift; if nobody at all, it waits and the overview flags it.
- A waiter goes off shift while holding a job: it goes back to ringing.
- The guest cancels or the tab closes: the job is cancelled and ringing stops.
- Two people tap Receive together: one wins; the other's card says who took it.

## 8. Testing
- Database (pgTAP): candidates (waiters, then managers; never kitchen; on shift only); each mode's choice and order
  (turn order, sections, least busy, ties); timeouts move the offer and fall back to everyone; `receive_job` wins
  once; Not me; a tab closing cancels its jobs; settings and sections are manager-only.
- Unit: the ringing card's states; the push repeat schedule; job labels in English and Bangla.
- Browser (Playwright): two waiters on shift, a guest taps Bill, both ring, one receives and the other's ringing
  stops; take turns passes to the next waiter after the timeout (short timeout in tests); table sections ring the
  section's waiter first; the kitchen assigns ready food to a waiter who picks it up and marks it served; Handed over
  marks it served in one step.
