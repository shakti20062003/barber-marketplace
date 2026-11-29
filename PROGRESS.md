# Trimly — Build Progress Log

Chronological record of work done on this repo. Newest entries at the top.
Each session should add an entry *before* starting new work (so there's a
record even if interrupted) and fill it in as work completes. See
`CLAUDE.md` for the "why"/architecture context this log doesn't repeat.

---

## 2026-11-29 (10) — Real online payment (Razorpay) for bookings + working Plus/Pro/Premium checkout

Founder ask: "lets build payonline feature and get plus get pro get
premium after clicking them." Two scope decisions confirmed with the
founder first: (1) build against the founder's own free Razorpay
**test-mode** keys — I never create accounts or enter credentials on
their behalf, so this only works once the founder signs up themselves and
pastes `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`/`RAZORPAY_WEBHOOK_SECRET`
into Render (or a local `.env`); until then it degrades gracefully to
today's "coming soon" behavior; (2) membership checkout is "charge +
record tier only" this round — Pro/Premium get no feature differences yet
(explicitly deferred), and it's a one-time charge per 30-day period, not
real recurring Razorpay Subscriptions/UPI Autopay billing.

Backend: new `common/razorpay/razorpay.service.ts` (hand-rolled Orders API
client using core `https`, same pattern as the OSM importer's
`postOverpass` — no SDK, no new dependency), `@Global()`
`RazorpayModule`. `bookings.service.ts`'s `assertPaymentMethodAvailable()`
stub is gone — `PAY_NOW` now creates a real Razorpay order right after the
booking/payment rows, rolling both back (slot lock released, booking
deleted) if order creation fails so a dead `PENDING` booking never holds a
slot forever. New `GET /bookings/:id/status` for the frontend to poll
after Checkout succeeds, while the webhook confirms asynchronously. New
`MembershipTier` enum + `CustomerProfile.membershipTier`/
`membershipExpiresAt` + `MembershipPurchase` model (migration
`20261128195838_add_memberships`); new `memberships` module (`POST
/memberships/checkout`, `GET /memberships/me`), modeled on `addresses`.
The existing Razorpay webhook handler (`payments.service.ts`,
signature verification was already real) now also resolves a
`MembershipPurchase` by `providerOrderId` on `payment.captured` and sets
the tier + a 30-day expiry. New `@Public() GET /payments/config` returns
`{keyId}` (publishable key only, `null` = not configured) so the frontend
never has to guess.

Frontend: new `lib/razorpay.ts` (Checkout widget loaded from Razorpay's
CDN at runtime, same principle as the Style Finder's MediaPipe loader —
nothing bundled). Booking page's "Pay online" button and
`PricingSection`'s "Get Pro"/"Get Premium" buttons both check
`GET /payments/config` and show a graceful disabled/explanatory state
when unset, or open real Checkout when configured. "Get Plus" (free) is
unchanged. `PricingSection` now also shows "Current plan" once
`GET /memberships/me` confirms a paid tier.

Verified end-to-end with real (fake-key) Razorpay API calls against the
live local dev stack, not just type-checking: backend build/lint/test
(38 tests) clean, frontend lint/`tsc`/`next build` clean, boot smoke-test
confirmed clean DI + all new routes mapped
(`/bookings/:id/status`, `/payments/config`, `/memberships/me`,
`/memberships/checkout`). Confirmed the real **unconfigured** state in a
browser first (today's actual starting state — no Razorpay env vars set
anywhere yet): `GET /payments/config` → `{keyId:null}`, booking page's Pay
online stayed disabled, Pro/Premium showed "Payments aren't set up yet".
Then temporarily set fake `RAZORPAY_KEY_ID`/`SECRET` locally (never
committed) to prove the **configured** path actually calls the real
Razorpay API end-to-end: both a real booking checkout and a membership
checkout correctly got Razorpay's real `HTTP 401 Authentication failed`
back (expected — fake key) and surfaced it as a clean on-page message
instead of crashing; confirmed via direct DB query that no orphaned
`PENDING` booking or `MembershipPurchase` row was left behind either
time, proving the rollback-on-order-failure logic works. Reverted to the
real empty keys afterward and restarted the dev server to leave the repo
in its true starting state.

Founder still needs to do, separately (I can't do this for them): sign up
at razorpay.com (free), switch to Test Mode, generate test API keys under
Settings → API Keys, and add `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` (and
later `RAZORPAY_WEBHOOK_SECRET` once a webhook is registered against the
live Render backend URL) in the Render dashboard — the feature turns on
automatically with no further code changes once those are set.

---

## 2026-11-29 (9) — Fixed and confirmed live: OSM import was failing on the real site

Founder tried the OSM import panel on the live site right after it shipped
and got "OpenStreetMap lookup failed, try again shortly" every time — the
exact gap flagged in the previous entry (the real Overpass call was never
tested from this sandbox, only the pipeline logic against a mock server).

Diagnosed in steps, each one narrowing it down: the generic error message
was replaced with the real reason (safe, admin-only route); that showed
Node's global `fetch` throwing a bare `TypeError: fetch failed` with no
`.cause` at all on Render — useless for diagnosis. Switched the Overpass
call from `fetch` (undici) to Node's core `http`/`https` module instead
(still zero new dependencies), which reports the real `err.code` directly.
That showed `ECONNREFUSED` against `overpass-api.de`, then a 30s connect
timeout against the `overpass.kumi.systems` mirror. Tested
`overpass-api.de` directly in the founder's own Chrome browser (bypassing
all of this session's own tooling/sandboxing) and got Chrome's own
`ERR_CONNECTION_TIMED_OUT` — conclusive proof this wasn't Render, wasn't
our code, and wasn't a sandboxing artifact: the founder's home/office
network genuinely couldn't reach these OSM servers (never root-caused
further — likely an ISP or router/firewall block).

**Fix that actually worked**: founder switched their phone to mobile data
instead of wifi and re-ran the import — succeeded immediately
(`found 50, created 49, updated 0, skipped 1` for a Bangalore radius). The
feature works correctly in production; the blocker the whole time was the
founder's wifi network, not the app. See CLAUDE.md "Unclaimed OSM
listings" for the full detail and the now-standing advice (try a different
network before suspecting the code, if this endpoint fails again for an
admin).

Also started local dev servers (`npm run dev` / `start:dev`) for the first
time purely so the founder could preview changes locally before a push —
worth remembering `start:dev` is the correct backend script name
(*inside* `backend/`), not the root-level `dev:api` alias, when doing this
directly from that workspace folder.

---

## 2026-11-28 (8) — Unclaimed OSM listings: free salon-data import, no booking until claimed

Founder ask: "we dont have much data of the saloons can we pull salons from
google fro a location... just will show the data that available and user
wont be able to book that untill the salon registers." Google Places API
is a paid, billing-account-required service, which conflicts with this
project's "no paid services until the founder says so" rule — presented
the tradeoff against OpenStreetMap's free Overpass API (no billing, same
service the app already uses for its map embeds); founder picked OSM.

Shipped: `Business` gained `claimed`/`source`/`externalId` columns
(migration `20261128175633_add_business_claimed_source`, additive with
defaults — every existing business is unaffected, `claimed: true,
source: "SELF"`). A new admin-triggered importer
(`backend/src/modules/admin/osm-import.service.ts`, `POST /admin/osm-import`
— picks a city + center point + radius from the Admin console, reusing the
existing geolocation/maps-link-paste pattern) queries the free Overpass API
for `shop=hairdresser`/`shop=beauty` nodes/ways in the box, dedupes against
businesses already in our DB (by `externalId` for safe re-import, and by
150m+name-similarity to avoid double-listing an already-registered salon),
and inserts new ones as `claimed: false`, pointed at a lazily-created
system "Unclaimed listing" owner account. Deliberately **admin-triggered,
not live per customer search** — Overpass is a shared free public service,
and this avoids external-API latency/etiquette concerns on the search path.

These show in search/salon-detail exactly like any other `VERIFIED` salon
(no change needed to the existing search/detail visibility filters) but
with a muted "Unclaimed" badge instead of Open/Closed, "Not yet on Trimly"
instead of a price, a "hasn't joined Trimly yet" banner + "Register it"
link on the salon page, and a hard block screen on `/book` (no empty
booking form). Admin can delete a bad import (`DELETE /admin/businesses/:id`,
hard-guarded to `claimed: false` only — can never remove a real salon).

No "claim my existing listing" merge flow this round (noted as a known gap
— a real registration where an unclaimed listing already exists produces
two cards until an admin deletes the stale one).

Verified: real browser pass end to end (import panel → unclaimed badge in
search → banner on salon page → hard block on `/book` → admin delete, with
the reject-a-claimed-salon guard also tested). The actual live call to the
public Overpass endpoint could **not** be verified from this sandbox (no
outbound internet access at all here, confirmed against several unrelated
hosts too) — verified the full pipeline instead against a local mock server
standing in for Overpass, covering every logic branch (node vs. way
coordinates, no-name skip, proximity+name dedup, externalId-based
re-import). The real endpoint needs a first real check once deployed (or
on a dev machine with normal internet) before relying on it. `npm run test`/
`lint`/`build` clean on both sides; all test data cleaned up.

---

## 2026-11-28 (7) — Salon booking no longer picks a specific barber; home-visit UX/location fixes

Founder feedback after trying the shipped home-service feature: (1) "no one
can book barber for the saloon... whoever is available will cut the hair,
otherwise there will be conflicts" — specific-barber selection, which has
always existed for in-salon bookings too, is now home-visit only; (2) travel
fee showing ₹300 "for how close the address is"; (3) the in-salon "reach on
time, 10-min grace" banner was shown on the home-visit confirmation screen
too, where it makes no sense; (4) wants a dedicated Home Service page/tab
like Home/Search/Styles/Account, not a banner buried in the home page.

**(1) Specific-barber booking restricted to home visits** — real latent bug
found while fixing this: `SlotPicker` always resolved "Any available" down
to a concrete `staffIds[0]` captured from the availability grid at slot-pick
time, and the booking page sent that fixed id to `POST /bookings` even for
in-salon bookings. Two customers hitting the same displayed slot could both
get routed to the same named stylist from a stale snapshot and conflict,
even when another stylist was genuinely free — `findAnyAvailableStaff()`
already exists server-side to decide this correctly at the instant of
booking, but the frontend was bypassing it. Fixed in
`salons/[id]/book/page.tsx`: the "Stylist" picker only renders when
`homeVisit` is true, and `staffId` is omitted entirely from the request for
in-salon bookings (`homeVisit ? selectedSlot.staffId : undefined`) — this is
the fix for the conflict, not just the hidden UI. `/barbers/[id]`'s "Book
this barber" CTA now only offers the specific-barber flow
(`?staffId=&homeVisit=1`) for home-service-capable staff; others get a plain
"Book at {salon}" link.

**(2) Travel fee investigation** — the fee formula, haversine distance, and
every value conversion were re-verified and are correct (confirmed live: an
address placed ~1.6 km from a salon's coordinates produced exactly
`80 + 12×1.6 ≈ 99`, matching the owner's configured ₹80 base / ₹12-per-km).
Found the real root cause instead: `owner/page.tsx`'s salon-creation form
defaulted `lat`/`lng` to Mumbai's fallback coordinates
(`19.076, 72.8777`) — confirmed the seed salon used in testing sits at
exactly that point — so any owner who skips "Use my current location" (or
it fails) gets a salon permanently pinned there, silently breaking every
home-visit distance/fee calc for real nearby addresses. Fixed: the form no
longer defaults to any coordinates, added a "paste a Google Maps link"
fallback (same component as `AddressPicker`), and "Create listing" is now
disabled until a real location is set. This only prevents the mistake for
*new* salons — an owner whose salon is already stuck at the fallback still
needs to fix it themselves under Manage → Location.

**(3)** Booking confirmation now branches on `serviceLocationType`: the
"⏰ Please reach on time" / 10-min-grace banner only shows for `IN_SALON`;
home visits show "🏠 Your barber is on the way" instead.

**(4)** Removed the home-page banner; added a proper nav entry instead —
`MobileTabBar.tsx` gained a 5th tab ("Home visit", next to Search) and
`Nav.tsx` gained a "🏠 Home visits" desktop link next to Style Finder.

Verified: build/lint clean both sides; browser pass confirmed the Stylist
picker is gone for in-salon bookings and reappears for home visits, an
in-salon booking succeeds with no staffId sent and shows the salon banner,
a home-visit booking shows the new "barber is on the way" banner and the
correct distance-based fee, and the nav tab/link work. Test bookings/user
cleaned up afterward.

## 2026-11-28 (6) — Home service: real enable switch, discovery page, fare breakdown

Founder tested home-visit booking and found it behaved exactly like a normal
salon booking with no address prompt. Root cause found by reading the code:
`HomeServiceArea` (the model that makes `Business.hasHomeService` true) has
had **zero create/update endpoints** since it was added in Phase 2 — no
salon could ever actually turn home service on, so the home-visit toggle +
`AddressPicker` already built in `salons/[id]/book/page.tsx` were dead code.
Built: (1) a real owner-facing "Offers home visits" switch + call-out/per-km
fee settings in Manage (`HomeServiceSection`), backed by new
`PUT`/`DELETE /owner/businesses/:id/home-service-area` endpoints; (2) a
dedicated `/home-service` discovery page listing only salons with it turned
on (reusing the search endpoint's existing, previously-unreachable
`homeService=true` filter), linked from a new home-page banner; (3) a
server-computed, Uber/Rapido-style fare breakdown (service price + travel
fee based on haversine distance) shown live during booking via a new
`GET /businesses/:id/home-service-quote` endpoint, with the same formula
(`common/geo/travel-fee.ts`'s `computeTravelFee`) re-run server-side at
booking creation — never trusting the client's number — so the fee actually
gets charged (added to `Payment.amount`, stored as the new
`Booking.travelFeeAmount`). Previously `Payment.amount` was always just
`service.price`, home visit or not.

Surfaced the new fields end to end: `findForCustomer`/`GET /bookings/me` had
no `serviceLocationType`/`address` at all before this (a real pre-existing
gap vs. the owner's own booking-history endpoint) — now both customer and
owner views show a "🏠 Home visit" line, the address, and a travel-fee
breakdown. Migration `20261128215315_add_booking_travel_fee` adds the one
new nullable column (no backfill needed — null just means "not a home
visit", no existing behavior changes).

**Bug caught during browser verification, fixed before shipping:** the fare
total on the booking page showed `₹300200` instead of `₹500` — `service.price`
from the API arrives as a string (Prisma Decimal JSON serialization), so
`service.price + quote.travelFee` was doing string concatenation, not
addition. Fixed with explicit `Number(service.price)` everywhere the
frontend does arithmetic on a service price for the first time. Worth
remembering: **any new frontend code that does arithmetic on a money field
from the API must wrap it in `Number(...)` — don't assume it's already a
number just because the TS type says so.**

Verified: full scripted API pass (owner enable → quote → book → charged
correctly → disable, `home-service-test.mjs`) plus a real browser
click-through (Manage settings save/persist, `/home-service` listing only
the one enabled salon, home-page banner, live fare quote during booking,
confirmation screen breakdown, `/account` breakdown, owner booking-history
travel-fee line) — the string-concat bug above was only caught by actually
looking at the rendered page, not by `tsc`/lint/build, which were all clean.
`npm run test`/lint/build clean on both sides.

## 2026-11-28 (5) — Barber identity verification

Founder wants barbers to only become bookable after the salon owner
personally confirms their identity (photo + consent form), reversing the
earlier Phase 2 "deliberately no new ID verification" decision — now scoped
to barbers generally, not just home-visit. Also fixed the owner-is-the-barber
case, which was actually broken before this (owner's phone already belongs
to their OWNER account, so barber-OTP login rejected it as a duplicate).

Confirmed with founder before building: (1) unverified barbers are a hard
gate — not bookable at all until verified, not just a cosmetic badge;
(2) owner-as-barber gets a one-click "This is me" link with no OTP/photo
needed, auto-verified immediately.

Shipped:
- `Staff.verified`/`verifiedAt`/`verificationPhotoUrl`/`consentAcceptedAt`
  (migration backfills all pre-existing rows to `verified = true` so the
  live site's current staff — founder's real salon + 12 demo salons — don't
  suddenly become unbookable; only staff added from now on start
  unverified). Seed script's dummy staff are also pre-verified.
- `POST /owner/businesses/:id/staff/:staffId/verify` (photo + consent) and
  `.../link-self` (owner-as-barber, no OTP).
- Gate enforced in `findAnyAvailableStaff`, the explicit-`staffId` booking
  path (which also now checks `active` for the first time — a real
  pre-existing gap), the availability grid, and both public staff-listing
  endpoints (`findById`, `findStaffById`).
- Push to the owner when a new barber first logs in, prompting verification.
- New owner-only `/owner/manage/verify/[staffId]` page (camera/upload +
  consent checkbox); pills on Manage, `/staff` dashboard banner, and a
  "✓ Verified" badge on the public barber profile.

Verified via a scripted API run (not a vitest suite — this codebase's vitest
specs are pure-logic unit tests with no DB-backed test harness, consistent
with existing patterns): unverified staff hidden from public listings and
availability, explicit-staffId booking rejected until verified, verify
endpoint flips it and immediately unlocks booking, link-self auto-verifies
and rejects a second attempt, barber-OTP login still works and doesn't
block on the new push. Pre-existing seeded staff confirmed backfilled as
verified. `tsc`/lint/build clean both sides. Followed up with a real
browser pass: added a staff member (showed "Pending verification" +
"Verify now" banner), completed the `/owner/manage/verify/[staffId]` photo
upload + consent flow, confirmed the row flipped to "✓ Verified" with no
console errors, and confirmed Ravi Kumar (pre-existing seeded staff) shows
"✓ Verified" from the backfill with no action needed.

## 2026-11-28 (4) — Founder bug reports after trying Phase 2 for real

Founder tested Phase 2 (previous entry) and reported four issues in one
message (informal Hindi-English, as usual): owners can't see booking
history, barber phone login said "not available" on the live site, a
staff member's phone didn't show back in the field after saving, and
owners had no way to edit or remove a barber. All four fixed:

- **Owner booking history**: `BookingsService.findForOwner()` (new) +
  `GET /owner/businesses/:id/bookings?page=&limit=` (paginated, every
  status, oldest included — distinct from `ownerDashboard()`'s today+7-day
  live view). New `/owner/bookings` page, linked from `/owner`. The
  underlying data was never actually being deleted — bookings just had no
  owner-facing endpoint to read them back; this is the minimum needed now
  so a fuller analytics dashboard has something to build on later.
- **Barber phone login blocked in production**: `PHONE_LOGIN=off` (set
  deliberately so strangers can't log in as any customer/owner without real
  SMS) was also blocking `/auth/otp/verify-staff`, and barbers have no
  Google alternative — so the feature from the previous entry couldn't
  actually be used on the live site. Asked the founder how to handle this
  (phone login graduates from "testing-only" to "live but accepted risk,
  scoped to barbers" — a real trade-off, not something to silently decide);
  they chose to turn it on for barbers. Added a separate
  `STAFF_PHONE_LOGIN` env flag (defaults **on** even when `PHONE_LOGIN` is
  off) — `auth.service.ts`'s `sendOtp()` now checks whether the phone is a
  registered `Staff` number and applies the matching gate. Lower risk than
  open customer/owner phone login because a `Staff` phone only exists once
  an owner has already assigned it — not open self-registration. Verified
  all three combinations by booting the backend with different env
  overrides: `PHONE_LOGIN=off` alone blocks customer/owner but not staff;
  adding `STAFF_PHONE_LOGIN=off` blocks staff too.
- **Staff phone field going blank after saving**: `owner/manage/page.tsx`
  cleared the phone draft to `''` on save instead of removing the key —
  `staffPhoneDrafts[s.id] ?? s.phone ?? ''` doesn't fall through to
  `s.phone` once the draft is an explicit empty string (`??` only falls
  through on `null`/`undefined`). Fixed by deleting the draft key instead.
- **Owner can edit/remove a barber**: `PATCH .../staff/:staffId` already
  accepted `name`/`experienceYears`/`specializations`/`languages`/`active`
  server-side — only the UI was missing. Added an inline edit panel per
  staff row and a Remove/Restore toggle (soft delete via `active: false`,
  not a hard delete — `Booking.staffId` has no cascade, so a staff member
  with booking history can't be hard-deleted without breaking that history,
  which is exactly what the first fix above is trying to preserve).
  Confirmation is an inline Yes/Cancel panel, not `window.confirm()` — a
  native dialog blocks the whole page on mobile, and also broke the Claude
  in Chrome browser-automation session mid-verification (CDP input
  dispatch times out while a JS dialog is open), which is exactly the kind
  of thing a mobile-first product shouldn't ship anyway.

Verified: vitest (38/38 unchanged), `tsc`/lint/`next build` clean both
sides, a scripted API run confirming booking history + phone
persistence + edit + deactivate/reactivate + the three `PHONE_LOGIN`/
`STAFF_PHONE_LOGIN` combinations, and a real browser pass (fresh tab after
the dialog incident) confirming the phone field now round-trips correctly
and the inline Remove → Restore flow works with no console errors.

---

## 2026-11-28 (3) — Phase 2: barber accounts + specific-barber home-visit booking

Phase 2 of the founder's original ask (Phase 1, the premium redesign,
shipped earlier today). Lets a customer book a *specific* barber instead of
"any available", and book that barber for a *home visit* — without the
platform hiring barbers directly; a bookable barber must already be `Staff`
at an already-verified salon. Full approved plan at
`C:\Users\sakti\.claude\plans\harmonic-hatching-pnueli-of-5ac17286-182f-429a-bd5d-d9ae6cb74ddd.md`.
Scope deliberately excludes this round: real distance/polygon checks against
`HomeServiceArea`, travel-fee calculation, any new booking status, any
payment work, real SMS.

**Status: done — all of plan sections 1–8 shipped and verified end-to-end.**
Backend pieces below, each type-checked, linted (`oxlint`), and confirmed via
a real `nest build` + `node dist/main.js` boot (all new routes mapped, DI
graph resolves, Prisma connects):

- **Schema** (`database/prisma/schema.prisma`, migration
  `20261128120620_add_staff_login_and_engaged_status`, applied via
  `prisma migrate deploy` — `prisma migrate dev` doesn't work in this
  non-interactive sandbox, so the SQL was generated with `prisma migrate
  diff --from-url ... --script` and dropped into a hand-made migration
  folder instead): `Staff.phone`/`userId`/`engagedUntil`, `User.staffProfile`.
  `isEngaged()` added next to `isBlocking()` in
  `common/scheduling/schedule.ts`, wired into both
  `bookings.service.ts`'s `staffAvailableForSlot()` and
  `businesses.service.ts`'s `availability()`'s free-slot filter.
- **Barber login**: `POST /auth/otp/verify-staff` (`auth.service.ts`'s new
  `verifyStaffOtp()`, reusing a `consumeOtp()` helper extracted out of the
  existing `verifyOtp()`) — looks up the phone against `Staff`, links or
  reuses the `User` row, 403s if no salon has registered that number.
  `normalizeIndianPhone` extracted out of `users.controller.ts` into
  `common/validation/phone.ts` so `updateStaffSchema`'s new optional `phone`
  field reuses it. `businesses.service.ts`'s `updateStaff()` now rejects a
  phone already claimed by another `User` or `Staff` row, and
  `findForOwner()` returns `hasLogin` per staff member instead of the raw
  `userId`.
- **Barber's own endpoints**: new `StaffModule`
  (`backend/src/modules/staff/`) — `GET/PATCH /staff/me`,
  `POST /staff/me/engaged`, `POST`/`DELETE /staff/me/portfolio[/:mediaId]`,
  `GET /staff/me/bookings`, all `@Roles('STAFF')` and resolving identity
  from the JWT only. Fixed a real bug while this module landed:
  `bookings.service.ts`'s `complete()` checked `actor.role === 'STAFF'` but
  never verified the STAFF actor's own salon matched the booking's salon —
  any barber could complete any salon's booking. Now checks
  `staff.businessId === booking.businessId`.
- **Public barber profile**: `GET /staff/:id` (`businesses.service.ts`'s
  `findStaffById()`), 404s unless the affiliated salon is `VERIFIED`.
- **Addresses** (previously a schema-only model with zero API): new
  `AddressesModule` — `GET/POST /addresses`, `DELETE /addresses/:id`
  (ownership-checked, and a FK-constraint delete against an address still
  referenced by a booking now returns a friendly 409 instead of a raw 500).
- **Home-visit booking correctness fixes in `bookings.service.ts create()`**
  (these gaps existed before this phase and would have shipped a real bug):
  address-ownership check before accepting `addressId` (was missing
  entirely); `findAnyAvailableStaff` now filters `homeServiceCapable` for
  HOME_SERVICE bookings; an explicit `dto.staffId` + HOME_SERVICE now checks
  that staff member's capability before the scheduling check; `alertOwner()`
  pushes `'🏠 New home-visit booking'` with the staff name + confirmed
  address for home visits (salon gets visibility into who's going where —
  the agreed "accountability" safety measure, no new ID verification).
  `availabilityQuerySchema` gained an optional `homeService` filter
  (mirrors the existing `staffId` one); `businesses.service.ts`'s
  `findById()` now derives `hasHomeService: boolean` from
  `homeServiceAreas.length > 0` without exposing the raw rows.

**Frontend** (all new/changed, type-checked + `next build` clean):

- `/staff/login` (phone/OTP only, no Google/role/name) + a quiet "Are you a
  barber?" link from `/login`; post-login routing sends `STAFF` to `/staff`
  (`login/page.tsx`, `account/page.tsx`'s role-guard).
- `/staff` barber dashboard: engaged-status buttons (15/30/60/120/240 min +
  clear), profile edit (experience/specializations/languages), portfolio
  upload/remove, upcoming/past bookings. `Nav.tsx` and `MobileTabBar.tsx`
  both got a `STAFF` branch to `/staff` (edited together deliberately — see
  the "one bug shipped from updating only one of these" gotcha in
  `CLAUDE.md`).
- `/barbers/[id]` public profile (SSR): photo, verified badge, salon link,
  specializations/languages, portfolio grid, sticky "Book this barber" CTA.
- `salons/[id]/book/page.tsx`: a "Stylist" chip row (reuses the existing
  availability grid, server-filtered via `staffId`/`homeService` query
  params rather than duplicating filtering logic client-side); a
  salon/home-visit "Where" toggle shown only when `business.hasHomeService`;
  `AddressPicker` (new, reuses `owner/manage`'s location-editor interaction
  pattern — geolocation, pasted Maps link, live map preview — via shared
  `lib/location.ts` helpers extracted from both places).
- `owner/manage/page.tsx`: staff rows gained a photo button, a "✓ Linked" /
  "Not linked yet" badge, a phone input + save (only shown pre-link), a
  "Offers home visits" checkbox; the add-staff form gained
  specializations/languages/homeServiceCapable fields.

**Two real bugs found and fixed during end-to-end verification** (not in the
original plan — surfaced only once a browser flow +  Postgres-backed tests
ran for real, consistent with past gotchas in this project where `tsc`/lint
alone weren't enough):

1. **Route-order 404 on every `/staff/me*` call.** `BusinessesModule` (which
   owns the public `GET /staff/:id` profile route) was imported before
   `StaffModule` in `app.module.ts`. NestJS/Express register and match
   routes in import/declaration order, not by specificity, so `/staff/:id`'s
   wildcard swallowed `/staff/me` — every barber-dashboard call 404'd with
   "Staff member not found" (treating literal `"me"` as an `:id`). Fixed by
   moving `StaffModule` before `BusinessesModule` in `app.module.ts`'s
   imports, with a comment explaining why the order is load-bearing.
2. **Phone reassignment didn't release the previous login**, and the public
   endpoints leaked it. `updateStaff()` let an owner change `Staff.phone`
   without clearing the old `Staff.userId` link — the next person to verify
   the *new* number would have logged into the *previous* barber's account.
   Fixed by clearing `userId` whenever `phone` actually changes. Separately,
   both `findById()` (salon page) and `findStaffById()` (public barber
   profile) were spreading the full `Staff` row into public API responses,
   so a barber's private login `phone`/`userId`/`engagedUntil` were visible
   to anyone — fixed by stripping those three fields before returning in
   both places.

**Verified for real**:
- `npm run test` (vitest): 38/38 passing, incl. 4 new `isEngaged` cases
  added to `schedule.spec.ts`. The DB-backed behaviors (`findAnyAvailableStaff`'s
  capability filter, address-ownership check, `verifyStaffOtp`'s three
  branches) were verified via the scripted/manual run below instead of
  mocked unit tests — this codebase has no existing Prisma-mocking pattern,
  and a real-DB run is the stronger check anyway.
- A scripted Node e2e run against the real local Postgres/Redis + a live
  `node dist/main.js`, covering: owner assigns a staff phone +
  `homeServiceCapable`; barber OTP login (first link, repeat login reuses
  the same user, unregistered phone → 403); `GET/PATCH /staff/me`, engaged
  status, portfolio add/remove; public `GET /staff/:id`; customer address
  CRUD; availability grid with `homeService`+`staffId` filters; a home-visit
  booking rejected when the `addressId` belongs to a different customer
  (403) and accepted for its owner (201); the booking shows up correctly in
  `GET /staff/me/bookings` with `serviceLocationType: HOME_SERVICE`.
- The STAFF-ownership regression test specifically: logged in as a barber
  from a *different* salon and confirmed `POST /bookings/:id/complete` on
  the first salon's booking is rejected (403 "Not your salon").
- A full manual browser pass at phone width (390×844): barber OTP login →
  `/staff` dashboard; public `/barbers/[id]` profile page; customer login →
  "Book this barber" → stylist chip pre-selected → Home visit toggle →
  saved-address picker → slot selection → booking confirmed with OTP shown.
  No console errors. (One gap: no real `HomeServiceArea` row existed in the
  seed data to exercise the toggle, so one was added directly in Postgres
  for this run and removed again afterward — not a seed change.)
- Owner push-on-booking (`alertOwner()`'s home-visit branch) was code- and
  path-verified (correct title/body, fires on the real booking above) but
  not visually confirmed end-to-end — the local test owner account has no
  subscribed browser/push endpoint in this environment.

---

## 2026-11-28 (2) — Follow-up fixes to the premium redesign from founder feedback

**Status: done.** Founder tried the pushed redesign live and reported three
real issues, all fixed:

- **Photo marquee looked right but couldn't be scrolled manually.** The
  original `PhotoMarquee` used `overflow-hidden` + a CSS `transform`
  keyframe purely for the auto-slide effect, which structurally blocks any
  touch/trackpad scrolling. Rebuilt as a real `overflow-x-auto` strip that
  auto-advances its own `scrollLeft` via `requestAnimationFrame` instead,
  pausing the moment a visitor touches/drags/hovers it (pointerdown/
  touchstart/mouseenter) and resuming after — manual scrolling always wins.
  Also added a `label` prop so the strip has a heading ("📸 A peek inside
  salons near you") instead of unexplained photos.
- **Footer didn't belong on every page, just the home page.** Moved
  `<Footer />` out of `layout.tsx` into `app/page.tsx` (rendered last, after
  the pricing section) — it no longer appears on `/login`, `/search`, etc.
- **Pricing section showed a manual customer/salon-owner toggle — founder
  pointed out a customer has no reason to see salon pricing at all.**
  Replaced the toggle with role detection: reads `getStoredUser<CurrentUser>`
  the same way `Nav.tsx` does, and shows only the customer tiers (incl. for
  logged-out visitors) or only the salon-owner tiers (`OWNER`/`STAFF`/
  `ADMIN`) — never both, never a chooser.

Verified: `tsc --noEmit` + `npm run lint` clean, then checked live in a
browser against the real dev stack — marquee is a genuine scrollable
`overflow-x-auto` element now (confirmed `scrollWidth > clientWidth`), the
label renders, footer confirmed absent on `/login` and present on `/`, and
the pricing section shows only one audience with no toggle UI. Committed and
pushed to `main` (Render auto-deploys from there) at the founder's request.
**Not independently re-verified this round:** manual touch-drag on an actual
phone (the browser tool's own window-resize still doesn't work in this dev
environment, as noted in the previous entry) — worth the founder confirming
on their phone that the swipe itself feels right, even though the underlying
scroll mechanism is now structurally correct (a real `overflow-x-auto`
element, not blocked by `overflow-hidden`).

---

## 2026-11-28 — Premium home redesign, global footer, pricing/membership section (Phase 1 of a larger ask)

**Status: done.** Founder asked for a large bundle in one go: home-visit
barber booking, individual barber accounts/portfolios, a premium app-wide UI
restructure (scroll animations, sliding photos), a membership/pricing section,
and payment-integration scaffolding. Broken into phases before any building,
per founder's own "discuss home service first" rule already in `CLAUDE.md`/
`docs/BUSINESS-BRIEF.md`. Decisions made with the founder (see the approved
plan at the path below for full detail):

- **Build order: premium UI redesign first.** Barber home-visit booking
  (backend has `HomeServiceArea`/`ServiceLocationType`/`Staff.homeServiceCapable`
  already reserved in the schema, unused) and barber individual accounts are
  separate later phases, not touched in this one.
- **Home-visit safety (for that later phase):** visibility + accountability
  (salon-verified badge, address confirmation, salon notified when a barber
  accepts) rather than new ID verification — noted for continuity only.
- **Pricing section (this phase) shows both** a new illustrative customer
  membership (Plus/Pro/Premium, presentational only, footnoted "nothing
  charged today") and the salon-owner tiers that already exist in the schema
  (`PlanTier`: FREE/PREMIUM/FEATURED, priced per `BUSINESS-BRIEF.md` §5b).
  No DB writes, no new backend module — every "Choose plan" button is a
  stub, same spirit as the existing `PAY_NOW` "coming soon" stub.

This phase (frontend-only, zero new npm dependencies — all motion is plain
CSS + `IntersectionObserver`): new `Footer`, `Hero`, `Reveal`, `PhotoMarquee`,
`PricingSection` components; `layout.tsx`/`page.tsx`/`globals.css` edited.
Full plan: `C:\Users\sakti\.claude\plans\harmonic-hatching-pnueli-of-5ac17286-182f-429a-bd5d-d9ae6cb74ddd.md`.

Built and verified against the real dev stack (Postgres/Redis containers
already running, backend + frontend dev servers started fresh): `tsc --noEmit`
and `npm run lint` both clean, `git diff frontend/package.json` empty
(dependency-free as planned), and the live page checked in a real browser —
hero renders and fades on scroll, the sections reveal on scroll, the photo
marquee auto-slides with real salon photos, the pricing toggle switches
between customer/owner tiers with the exact owner numbers from
`BUSINESS-BRIEF.md` §5b, clicking a "Get started"/"Choose plan" button shows
the inline "Launching soon" stub with zero network requests (checked via
console/network, no `fetch` fired), and the footer renders globally (checked
on `/` and `/login`). One real bug caught by this live check (not by
`tsc`/lint): `PhotoMarquee.tsx` called `cardImageUrl()` — a plain function
exported from the `'use client'` file `SmoothImage.tsx` — from what was still
a server component, which Next.js allows to render as JSX but not to *call*
directly; fixed by adding `'use client'` to `PhotoMarquee.tsx` itself, since
it only ever renders inside the already-client `Reveal`/`Hero` tree anyway.
**Not verified:** true narrow mobile-viewport rendering — the available
browser-automation tool's window resize didn't actually shrink the window in
this environment (stayed at desktop width despite reporting success), so the
390px-width visual check from previous sessions' convention wasn't done this
time; checked instead that desktop width has no horizontal overflow
(`scrollWidth === clientWidth`) and that every new class follows the same
`sm:`-breakpoint convention already used elsewhere in this codebase. Worth a
real phone check before/soon after this ships. Local dev servers were left
running (backend on its usual port, frontend on `localhost:3000`) for the
founder to look at directly.

---

## 2026-11-15 (3) — Search fixes, owner salon-management page, admin verification console

**Status: done.** Follow-up to the previous two entries, addressing a batch of
four user-reported issues in one pass:

- **"Open now" filter pill was stretched full-width** — `SearchBar.tsx` had
  `flex-1` on its `<label>`; changed to `shrink-0` so it sizes to its content.
- **Bottom-tab "Search" button did nothing** — it linked to
  `/?focus=search`, a query param nothing read. Replaced with real free-text
  search: added `q` to `searchBusinessesSchema`
  (`backend/.../dto/search-businesses.dto.ts`) and a case-insensitive
  `name` filter in `candidateBusinesses()`
  (`backend/.../businesses.service.ts`); `SearchBar.tsx` now has an actual
  text input + Search button wired to that param, and the mobile tab links
  to `/#search` (anchor-scrolls to the existing `id="search"` section
  instead of a dead param).
- **Owner salon management page** (new `frontend/src/app/owner/manage/page.tsx`,
  linked from `/owner`): lets an owner add/view services, staff, and
  photos for their salon. Backend gained `addMedia`/`removeMedia` on
  `BusinessesService` + a new `dto/media.dto.ts`
  (`{ url: string().url(), type: 'IMAGE'|'VIDEO' }`) + `POST
  /owner/businesses/:id/media` and `DELETE
  /owner/businesses/:id/media/:mediaId` on `OwnerBusinessesController`, plus
  a `findForOwner()` service method + `GET /owner/businesses/:id` endpoint
  (full detail incl. services/staff/media, unlike the public `findById`
  which 404s anything not yet `VERIFIED`). No file upload exists — owners
  paste an image URL (a "try a placeholder" button fills in a picsum.photos
  one). The page shows a verification-status banner explaining that
  customers won't see the salon until an admin verifies it — this gating
  already existed server-side (`verificationStatus` defaults to `PENDING`,
  customer search only returns `VERIFIED`); this page is the first UI that
  surfaces it to the owner.
- **Admin console** (new `frontend/src/app/admin/page.tsx`): deliberately
  distinct dark/slate/monospace styling per the user's explicit request
  ("totally different from the current 2"). Shows live stats
  (pending/verified/rejected business counts, customer/owner/booking
  counts — new `AdminService.stats()` + `GET /admin/stats`) and the
  verification queue (`GET /admin/businesses/pending`, enriched to include
  `services`/`staff`/`city` so an admin can actually judge a listing, not
  just its name) with inline Verify/Reject actions
  (`POST /admin/businesses/:id/verify`, already existed). Also added `GET
  /admin/businesses/verified` (`AdminService.verifiedBusinesses()`) for
  later use, not yet surfaced in the UI.
  - Admin can't self-register (role is restricted to `CUSTOMER`/`OWNER` at
    signup, FR-1.2) — seeded a real admin account directly in
    `database/prisma/seed.js` (`+919800000099`, role `ADMIN`) so there's
    something to log in with. Logging in with an *existing* phone ignores
    whatever role the login form sends (role is only read on first
    creation), so this logs in fine through the normal OTP flow with the
    normal login page.
  - Post-login redirect (`login/page.tsx`) and the `/account` page's
    role-guard now also handle `ADMIN` → `/admin`, alongside the existing
    `OWNER`/`CUSTOMER` split. `MobileTabBar.tsx` and `Nav.tsx` updated the
    same way (both needed it, per the standing note in `CLAUDE.md` about
    that bug shipping once already from only fixing one of the two).
- Verified the whole chain end-to-end with a throwaway owner account +
  business: create → add media/service/staff → confirm it's invisible to
  search while `PENDING` → admin verify → confirm it now appears in
  `q`-filtered search results → deleted the throwaway data afterward.
  (Left alone: a real `Temp 1` business/owner that already existed in the
  dev DB from the user's own manual testing — not mine to delete.)

## 2026-11-15 (2) — Customer account page + a codebase-wide validation-pipe bug fix

**Status: done.** Follow-up session: built the customer account/booking-history
page the user asked for, and in doing so found and fixed a real bug that was
silently breaking almost every mutating endpoint in the backend.

### The bug (now fixed everywhere)

Every controller validated its DTO with method-level `@UsePipes(new
ZodValidationPipe(schema))` above a handler that also had `@CurrentUser()`
and/or `@Param()` parameters. In NestJS, a method-level `@UsePipes()" runs
the pipe against **every** parameter, not just `@Body()`. Zod then validated
things like the JWT user object or a route `:id` string against the booking/
business schema and always failed — so any handler with more than one
parameter was broken. It only happened to work on `auth.controller.ts`'s two
routes because those handlers take a single `@Body()` param and nothing else.
This had never been caught because the backend had never been run against a
live DB with real requests until today's earlier session (build/lint/boot
checks don't exercise request validation).

**Confirmed broken before the fix**: `POST /bookings` (booking creation),
`GET /businesses/:id/availability`, `POST/PATCH` everything in
`owner-businesses.controller.ts` (the entire owner salon-setup flow —
create business, update, add/update service, add/update staff), `POST
/bookings/:id/{cancel,reschedule,complete}`, `PATCH /bookings/:id/no-show`,
`POST /admin/businesses/:id/verify`, `POST /reviews`. Essentially every
write endpoint except OTP send/verify.

**Fix**: moved every `ZodValidationPipe` instance from the method-level
`@UsePipes()` to the specific parameter it validates —
`@Body(new ZodValidationPipe(schema)) dto: Dto` / `@Query(new
ZodValidationPipe(schema)) query: Dto` — and removed the now-unused
`@UsePipes` imports. Applied to every controller, including
`auth.controller.ts` (not currently broken, but the same anti-pattern —
fixed pre-emptively so adding a second param there later can't
reintroduce this). **Convention going forward, now in `CLAUDE.md`: always
bind `ZodValidationPipe` to the specific parameter, never at the method
level.**

Verified via real HTTP requests after the fix (not just compile/lint):
booking creation, availability lookup, booking cancel, and a brand-new
owner signup → create-salon flow all exercised end-to-end successfully.
`npx tsc --noEmit` and `oxlint` both clean on the backend afterward.

### What was built

- **Backend**: added `GET /bookings/me` (`BookingsController.findMine` /
  `BookingsService.findForCustomer`) — there was previously no way for a
  customer to list their own bookings at all, which is what the account
  page needed.
- **Frontend**: new `/account` page (`src/app/account/page.tsx`) — profile
  card with inline name editing (`PATCH /users/me`), reliability score
  display, Upcoming/Past booking tabs, cancel action for upcoming
  bookings, and an inline star-rating review form for completed-but-
  unreviewed bookings (`POST /reviews`).
- Fixed a real routing bug in `MobileTabBar.tsx`: the profile tab sent
  every logged-in user (including customers) to `/owner`, which then
  bounced customers straight back to `/login` since that page gates on
  `role === 'OWNER'`. Now routes by role (`/account` for customers,
  `/owner` for owners).
- `Nav.tsx` gained a "My account" link for customers (desktop nav), to go
  with the existing "My salon" link for owners.
- `/login` now redirects by role after verifying OTP (`/owner` vs
  `/account`) instead of always going to `/`, unless an explicit `?next=`
  was set (e.g. from the booking flow).
- `/owner` dashboard gained a small "Signed in as X / Sign out" header —
  it previously had no sign-out affordance at all.
- `/salons/[id]/book`'s confirmation screen now links to `/account`
  ("View my bookings") in addition to "Back to home".
- Added `MyBooking`/`BookingStatus` types to `lib/types.ts`.

### Not verified

- Still no browser-automation tool in this session — verified entirely via
  direct HTTP requests (curl/node fetch) against the running dev servers,
  plus `tsc`/lint. The user is browsing the live dev server themselves
  during this session (visible in the frontend dev-server log), so this is
  lower-risk than last session's UI pass, but a real visual/mobile check
  is still worth doing.

### Next steps

- Visual QA of the new `/account` page at phone width.
- `git add` + first commit — still not done.

---

## 2026-11-15 — First real end-to-end run + mobile-first UI pass + dummy salon data

**Status: done.** First time this repo has run against a live Postgres/Redis
and been looked at in an actual browser.

### What was done

- **Docker Desktop installed** on this machine (via `winget`) since it
  wasn't present — WSL2 backend, already-existing `wsl --status` showed
  WSL2 was set up. `docker compose up -d` now brings up Postgres 16 +
  Redis 7 as `docker-compose.yml` already specified.
- **First real migrate + seed**: `npx prisma migrate dev --name init` run
  for the first time against a live DB (previously only `prisma validate`
  had been run). Confirmed both `npm run dev:api` (port 4000, `/api/health`
  OK) and `npm run dev:web` (port 3000) boot cleanly end-to-end.
- **Found and fixed a real styling bug**: the user's first screenshot
  showed a broken half-white/half-black page (faint grey logo, unreadable
  hero text). Root cause — `globals.css` had a bare `body { background:
  var(--background) }` rule outside any `@layer`, plus a
  `prefers-color-scheme: dark` media query flipping `--background`/
  `--foreground` to near-black/near-white. In Tailwind v4, utility classes
  are wrapped in `@layer`, so that unlayered `body` rule silently beat
  `bg-neutral-50`/`text-neutral-900` on `<body>` whenever the OS was in
  dark mode — and no component in the app had been designed with a dark
  variant. Fixed by deleting the dark-mode auto-switch entirely and
  defining one deliberate light brand palette as CSS variables in
  `globals.css` (`--brand` orange, `--accent` teal, `--surface`/`--border`/
  `--muted` neutrals) wired through Tailwind v4's `@theme inline`.
- **Mobile-first redesign** (PRD explicitly targets mobile-only users):
  added `components/MobileTabBar.tsx` (fixed bottom nav, hidden ≥ `sm`,
  inline SVG icons, safe-area padding via a `.pb-safe` utility), slimmed
  `Nav.tsx` to a logo-only bar on mobile (full nav restored ≥ `sm`),
  rebuilt `SearchBar.tsx` as horizontally-scrollable category chips plus a
  prominent "Near me" button, redesigned `BusinessCard.tsx` (open/closed
  badge overlay on the photo, colour-coded trust-badge chips, rating
  pill), reworked the home page with a dark hero band + search, reworked
  `/salons/[id]` with a horizontal-scroll photo strip on mobile and a
  sticky bottom "Book now" bar, bumped touch targets and added a sticky
  confirm button on `/salons/[id]/book`, and gave `/login` and `/owner`
  the same brand/touch-target treatment for consistency.
- **Dummy salon data**: `database/prisma/seed.js` rewritten from
  one-salon-only to a 12-salon catalogue across two city clusters (Mumbai —
  matching the app's fallback coordinates — and Bangalore, matching the
  real geolocation in the user's first screenshot), covering all four
  categories, each with services, staff + weekly availability, trust
  badges, placeholder photos (`picsum.photos` seeded URLs — not real salon
  photography), and reviews backed by genuine dummy *completed bookings*
  (not just bare `Review` rows) so ratings/review counts populate exactly
  the way a real booking would produce them. The original hand-made "Style
  Studio Unisex Salon" business was deleted and recreated via the same
  array so it carries reviews/media too.
- Verified via: `GET /api/search/businesses` for both city centers (6 and
  5 results respectively), `curl` 200s on `/`, `/salons/[id]`, and a clean
  Turbopack compile with no errors in the dev-server log.

### Not verified

- No browser-automation tool was available in this session, so the
  redesign was **not** visually confirmed in an actual browser — only via
  API responses, HTTP status codes, and the dev-server compile log.
  Whoever picks this up next (or the user, right after this) should open
  `http://localhost:3000` and sanity-check the mobile layout at a real
  phone width before trusting it further.

### Next steps

- Visual QA pass in a real/emulated mobile browser.
- `git add` + first commit — still not done, same as last session.

---

## 2026-09-09 — Initial monorepo scaffold (web MVP)

**Status: done.** Full project skeleton stood up from an empty repo (only
`docs/` had content — the PRD). User chose web-first (per the PRD's own
recommendation) and a full skeleton rather than a single vertical slice.

### What was built

- **Repo/tooling**: git initialized; npm workspaces monorepo
  (`frontend`, `backend`, `database`); root `package.json` with convenience
  scripts; root `.gitignore` (verified `.env*` and `node_modules` are
  correctly excluded); `docker-compose.yml` for local Postgres 16 + Redis 7.
- **`database/`**: Prisma schema (`prisma/schema.prisma`) implementing the
  full data model from PRD §8 — all entities (users, businesses, staff,
  bookings, payments, reviews, coupons, subscriptions, waitlist, loyalty
  ledger, referrals, audit log, home-service-reserved fields, etc.), enums,
  and the indexing priorities called out in the PRD. Pinned to Prisma
  6.19.3 after discovering `latest` resolves to an incompatible 8.0.0-rc
  (see `CLAUDE.md`). Seed script (`prisma/seed.js`) creates one city, one
  verified demo salon with services/staff/availability, one owner and one
  customer user.
- **`backend/`** (NestJS 12): scaffolded via `@nestjs/cli`, then built out:
  - Config: Zod-validated env schema (fails fast on bad config), including
    configurable search-ranking weights per an explicit PRD AC.
  - Prisma integration via the `database` workspace package (see
    `CLAUDE.md` for why a direct `@prisma/client` dependency doesn't work
    across these workspaces).
  - Redis integration (`RedisModule`, global) + `SlotLockService`
    implementing the §7.3 short-TTL slot-hold lock with token-based safe
    release.
  - Auth module: phone-OTP send/verify, hashed+rate-limited+attempt-capped
    per FR-1.1's explicit ACs, JWT issuance, role fixed at first signup.
  - Common infra: `JwtAuthGuard` + `RolesGuard` (global, opt-out via
    `@Public()`), `ZodValidationPipe`, global `HttpExceptionFilter` for a
    consistent error envelope, `@CurrentUser()` decorator.
  - Businesses module: geo search (bounding-box + Haversine, weighted
    ranking, empty-result filter-relaxation per FR-2.1's AC), public salon
    profile + availability computation (weekly availability minus
    overrides minus existing bookings, sliced by service duration), owner
    CRUD for business/services/staff, owner dashboard (today's
    bookings/revenue/cancellations).
  - Bookings module: full state machine — create (slot lock, "any staff"
    auto-assignment, reliability-based forced prepayment, OTP generation),
    cancel (§4.3 cancellation-policy refund calc, §4.6 waitlist notify),
    reschedule (atomic slot swap), complete (OTP-verified), no-show
    (owner-only, reason-coded, rolling 90-day reliability recompute per
    ADR-005).
  - Reviews module: booking-linked, completed-only, one-per-booking.
  - Admin module: business verification (awards the `VERIFIED` trust
    badge), city/category management, flagged-reviews listing (lightweight
    MVP version).
  - Catalog module: public read-only cities/categories for frontend forms.
  - Payments module: Razorpay webhook with real HMAC signature
    verification (order-creation call itself still a TODO).
  - Users module: `GET/PATCH /users/me`.
  - Verified via `npm run build`, `npm run lint` (oxlint), and a real boot
    smoke-test (`node dist/main.js`) — this caught two real bugs: a
    `SlotLockService` DI-export bug and an ESM circular-import bug between
    `redis.module.ts`/`slot-lock.service.ts` (both documented in
    `CLAUDE.md` so they don't get reintroduced).
- **`frontend/`** (Next.js 16.3.4 — noted as a genuinely breaking-change
  version from what's commonly assumed, see `CLAUDE.md`): scaffolded via
  `create-next-app`, then built out:
  - `lib/api.ts` (typed fetch wrapper + `ApiError`), `lib/types.ts`,
    `lib/auth-client.ts` (localStorage session helpers).
  - `components/Nav.tsx`, `SearchBar.tsx` (geolocation + manual-fallback
    coordinates, category/open-now filters via URL search params),
    `BusinessCard.tsx`.
  - Pages: `/` (SSR search/home, reads `searchParams`), `/salons/[id]`
    (SSR salon profile with `generateMetadata`, per the PRD's SEO NFR),
    `/salons/[id]/book` (client-side booking flow: service → date → slot →
    payment method → confirm, shows the completion OTP on success),
    `/login` (phone-OTP flow), `/owner` (create-salon form when the owner
    has none yet, else today's dashboard).
  - Verified via `npm run build` and `npm run lint` — lint caught 3
    legitimate `react-hooks/set-state-in-effect` flags (new, strict
    React-Compiler-era rule) from syncing client state off `localStorage`
    post-mount to avoid SSR hydration mismatches; resolved with targeted,
    commented disables rather than restructuring, since the pattern is
    correct. Also fixed a `window.location.href` navigation warning by
    switching to `useRouter().push()`.
- **Docs**: root `README.md` (setup/run instructions, stubbed-vs-real
  summary), this file, and `CLAUDE.md`.

### Verified

- `backend`: `npm run build`, `npm run lint`, `npx tsc --noEmit`, and a
  real process boot (DI graph + route mapping confirmed correct; fails
  only on Postgres/Redis connection, which is expected with nothing
  running).
- `frontend`: `npm run build`, `npm run lint` — both clean.
- `database`: `npx prisma validate`, `npx prisma generate` — schema is
  valid and the client generates correctly.
- **Not verified**: no live Postgres/Redis in this environment (no Docker
  available), so no actual end-to-end request has been made against a
  running database. Migration has never been run. This is the first thing
  to do wherever Docker is available.

### Explicitly out of scope this session (see `CLAUDE.md` "Known gaps")

Real Razorpay orders, SMS/WhatsApp delivery, BullMQ job queue, rate
limiting middleware, Google/email auth, home-service booking flow,
loyalty/referral/wallet — all either V2/V3 per the PRD or genuinely need
external credentials/infra this session didn't have.

### Next steps (not started)

- Get Docker running somewhere and do the first real end-to-end pass:
  migrate → seed → run both dev servers → click through the golden path
  (search → salon profile → book → OTP complete) in a browser.
- `git add` + first commit (not yet done — awaiting user confirmation).

## 2026-11-21 — Full Render deploy for v1 phone testing

Goal: get the first release onto a public URL so the founder can use it on
a phone, then click through the full flow in a browser to find bugs.

- `render.yaml` now provisions everything in one Blueprint: `trimly-backend`
  (NestJS), `trimly-web` (Next.js, new), `trimly-redis` (Render Key Value,
  free plan, new — replaces the earlier "bring your own Upstash" note), and
  `trimly-db` (Postgres). The backend build now also runs the idempotent
  seed, so the deployed DB has the 12 demo salons + the seeded admin.
- `backend/src/main.ts`: `WEB_APP_URL` is now a comma-separated list of CORS
  origins (deployed web URL + localhost).
- The deploy is still `NODE_ENV=development` on purpose, so the OTP comes
  back as `devOtp` in the API response (no SMS provider yet).
- Production builds of both apps checked locally before pushing.
- First Render deploy of `trimly-web` failed: `Cannot find module
  '../lightningcss.linux-x64-gnu.node'`. Root `package-lock.json` (generated
  on Windows) only recorded win32 native binaries (npm optional-deps bug).
  Regenerated it from scratch in a clean directory so all platform binaries
  are listed; both builds + backend tests re-verified.
- Render assigned suffixed URLs (`trimly-web.onrender.com` is someone else's
  suspended service). Live backend: `https://trimly-backend-3w0i.onrender.com`
  (verified: `/api/cities` returns seeded data). Web now built against that
  URL; backend CORS gained `WEB_APP_URL_PATTERN` (regex) so the suffixed web
  URL is allowed without knowing it in advance.

## 2026-11-21 — Founder's phone-test bug list (in progress)

Reported after first use on a phone against the Render deploy:
1. Slots showed ~2:30 PM–midnight instead of from opening time (server runs
   in UTC; working hours were interpreted as UTC). Also: slots ignored the
   salon's own working hours entirely (only staff hours), and staff added
   via the owner UI had no availability rows so produced no slots.
2. 10-minute grace: a CONFIRMED booking not started 10 min past its start
   stops blocking the slot; owner can then mark no-show / cancel. "Please
   reach on time" note after booking. BookMyShow-style busy/filling/full
   colour coding of slots during booking.
3. Salon shown "Closed" on home but still bookable.
4. Show the confirmation code on upcoming bookings.
5. Masked calling customer <-> salon (needs a telephony provider; building
   the Exotel integration behind env vars).
6. Add more services to a confirmed booking.
7. Admin console tiles clickable, each opening its list.
8. Owner: upload photos/service images from device, owner profile picture,
   exact map location; customer sees map + directions.
New: compare two salons side by side.

### Done (2026-11-21)

All eight items plus the compare feature are built, along with fixes for
problems found on the way:
- Scheduling rewritten around `common/scheduling/schedule.ts`: IST
  timezone, salon-hours clipping, closed days have no slots, default staff
  hours, 15-min start grid, 10-min late grace, correct `@db.Date` queries.
  The availability `grid` drives green/amber/full slot colours, with a
  per-period trend (Morning/Afternoon/Evening) on the booking page.
- Check-in (`/start`), complete from IN_PROGRESS, and owner dashboard
  actions: arrived, complete with code, no-show/cancel once 10+ min late,
  auto-refresh each minute.
- Confirmation code under Upcoming; expandable booking details with
  add-on services, call salon, and directions.
- Masked calling via Exotel (needs credentials); customer phone numbers
  removed from the owner dashboard payload.
- Admin tiles clickable, each with a searchable list (salons by status,
  customers, owners, bookings); salons can be unlisted or re-verified.
- Device photo upload (salon photos, service photos, profile pictures);
  owner location via GPS or a Google Maps link, plus address; customers get
  a map embed and directions.
- New `/compare` page and a home-page entry point.
- Also fixed: owners could edit other salons' services/staff by ID;
  duplicate VERIFIED badges; PAY_NOW bookings stuck PENDING (online payment
  now disabled until Razorpay is live); new owners got Mumbai coordinates;
  the booking page's default date was the UTC date.
- Verified: backend tsc + oxlint, 11 vitest tests (new
  `schedule.spec.ts`), frontend tsc + eslint + production build, and a
  22-check end-to-end API script against the local DB (customer → owner →
  admin). Not yet done: a visual pass on a real phone, and masked calling
  against a live Exotel account.
- Migration `20261121073150_founder_feedback_fields` (otpCode, address,
  Service.imageUrl, User.avatarUrl, booking_add_ons). Render applies it on
  deploy via `migrate deploy`.

## 2026-11-21 — Owner setting: last booking time before closing (in progress)

Founder asked for an owner setting "accept bookings until X minutes before
closing". Default (unset) keeps the current rule: a service must finish by
closing time (9–7 salon, 60-min service → last start 6:00 PM). When set, the
last start time is closing − X regardless of service length, and the
service may run past closing.
- Done: `Business.lastBookingCutoffMinutes` (migration
  `last_booking_cutoff`), `fitsWindow()` in `common/scheduling` used by both
  the availability grid and booking creation, owner UI under Manage → "Last
  booking time" with a live preview from the salon's own hours. Verified: 4
  new unit tests (15 total), plus a live API run on Style Studio. Default
  last start 6:15 PM for a 45-min service; 30-min setting gives 6:30 PM;
  999 rejected; null restores the default.

## 2026-11-21 — "Booking page opens zoomed in" + developer guide

- Bug: on phones the booking page laid out 448px wide on a ~374px screen,
  so mobile browsers shrank it or let it pan, which looked "zoomed".
  Cause: page container `mx-auto max-w-md` inside the flex-column `<main>`
  sized to its widest content (the date-chip row). Fix: `w-full` on every
  page container (book, owner, manage, compare, login, admin, salon).
  Verified by rendering the pages in a 390px iframe on the production
  build: scrollWidth equals clientWidth on the booking pages (previously
  448 vs 374); home, salon, compare, search, login also OK.
- Added `docs/DEVELOPER-GUIDE.md`: a full handover document for any
  developer or AI (what the app is, stack, repo map, local run, Render
  deploy + env vars, architecture + conventions, scheduling/booking rules,
  page map, API reference, data model, known gaps, how-tos, change
  history). Linked from CLAUDE.md and README.md; the maintenance policy now
  includes keeping it current.

## 2026-11-21 — Owner Manage: buttons sharing one "busy" state

- Bug: on /owner/manage, tapping "Save location" made the "Upload photos"
  button show "Uploading…". Every action shared one `busy` boolean.
  Fix: `busy` is now the specific in-flight action (`'photos' | 'location' |
  'cutoff' | 'service' | 'servicePhoto' | 'staff' | 'photoLink'`), and each
  button checks only its own; "Save location" now shows "Saving…".

## 2026-11-21 — Call button message breaking layout

- Bug: tapping the call icon ("In-app calling is coming soon") rendered the
  message as inline text under the button, which widened the owner
  dashboard booking row (and the customer booking card's action row) and
  squashed the neighbouring content. Fix: `CallButton` now shows feedback
  as a fixed-position toast (above the mobile tab bar, auto-dismiss 4s,
  tap to close) and the button itself has a fixed size (`shrink-0`).

## 2026-11-21 — Review submission had no confirmation

- Bug: after submitting a review the form stayed open with no success
  message, so the customer tapped Submit again and got "This booking has
  already been reviewed" (the first submit had worked). Fix: the form
  closes on success with "✓ Thanks! Your review has been posted."; reviewed
  bookings show "Your review ★★★★☆ + text" (`GET /bookings/me` now returns
  `review {rating, text}`); an "already reviewed" response is treated as
  success. Verified against the local API (submit 201, repeat 400, the
  booking then carries the review).

## 2026-11-21 — "Near me" forgotten after switching tabs

- Bug: "Near me" put coordinates only in the URL; the Home tab links to plain
  `/`, so returning to Home showed Mumbai salons again. Also, tapping a
  category/filter injected Mumbai coordinates into the URL when none were
  present. Fix: "Near me" saves a `trimly_loc` cookie (30 days); Home and
  Search resolve URL → saved cookie → Mumbai fallback server-side
  (`lib/location-server.ts`); SearchBar no longer injects fallback
  coordinates. Home shows "📍 Near your location" or "Showing Mumbai · tap
  Near me". Verified on the production build with cookies: plain `/` and
  `/search` with a saved Bangalore location list Bangalore salons; no or
  invalid cookie → Mumbai; an explicit URL location wins.

## 2026-11-21 — Founder batch 3 (in progress)

1. Salon hours list: Wednesday's "09:00–19:00" overflows; days in random order.
2. Owner-editable working hours per day (incl. late closing, e.g. 11 PM) and
   breaks (e.g. lunch) that customers can't book.
3. Customer-chosen search radius ("salons within 5 / 7 km").
4. Home: "Featured salons in your area" + salon achievements so owners
   feel valued.
5. New "Style Finder" tab: men's + women's haircut catalogue with names;
   customer takes a clear face photo; a "Compare" button shows how well
   each cut suits their face (%).

### Done (founder batch 3, 2026-11-21)

1. Hours list: new `HoursList` (Mon→Sun, one row per day, today
   highlighted, breaks shown). Cause of the shuffled order: Postgres JSONB
   reorders keys.
2. Owner hours editor (open/close per day up to 23:59, closed toggle, up
   to 3 breaks, copy to all days) + backend breaks support in
   `common/scheduling` (+5 tests, 20 total). Found during testing: seeded
   stylist shifts (09–20) capped late-closing salons at 8 PM. The seed no
   longer creates them, and migration `remove_seeded_staff_shifts` deletes
   exactly that seeded pattern.
3. Radius chips (2/5/7/10/15 km, default 7, remembered in a cookie), with
   "Search within N km" when empty.
4. "✨ Featured salons in your area" + computed achievements (cards, salon
   page, owner dashboard with progress bars).
5. Style Finder: `/styles` tab, 28 seeded styles (`hair_styles` table,
   migration `style_finder`), public + admin API, admin photo upload,
   in-browser face-shape analysis (MediaPipe from CDN) with per-style match
   %. Photos are placeholders until an admin uploads licensed images.
- Verified: API script (15 checks: styles, achievements, radius, hours
  validation, lunch excluded from slots, late slots to 22:30); browser on
  the production build: Style Finder analysed a sample portrait (Oval 54%,
  matches 76–91%, sorted), salon hours list, owner achievements, hours
  editor at ~280px width.

## 2026-11-21 — Style Finder polish + starter photos

- Sticky Women's/Men's bar left a 3px see-through gap under the top nav
  (pinned at 56px; the nav is 53px). Now `top-[52px]` with a solid background.
- Home heading shortened to "✨ Featured near you".
- Style photos: founder asked for photos from the internet. Used free
  Unsplash images (Unsplash License allows commercial use without
  permission), hand-picked from Unsplash's free-license search so each photo
  shows its cut, all 28 distinct, all verified to load. Seed `STYLE_PHOTOS`
  fills only styles with no photo (admin uploads are never replaced).

## 2026-11-21 — Style Finder: "couldn't find a face" on a good selfie

- Bug: a clear close-up selfie was rejected. Likely cause: phone photos are
  stored sideways with an EXIF orientation flag; the preview honours it, but
  the raw pixels went to the detector sideways. Close-ups whose face touches
  the frame edges are a second common miss.
- Fix (`lib/faceShape.ts`): decode upright (`createImageBitmap` +
  `imageOrientation: 'from-image'`), downscale to 1024px, retry with padding
  and with 90/270/180° rotations, detector confidence 0.3; a clearer error
  message; a tip when the face is cropped (shape reads rounder).
- Verified in the browser on the production build with generated test
  photos: normal ✓, sideways+EXIF (phone-style) ✓, sideways without EXIF ✓,
  tight close-up ✓ (+ tip), back of head → correctly rejected.

## 2026-11-21 — Style Finder: still "no face" on the founder's phone

- The second fix was live (new error wording) but the founder's selfie still
  failed. Could not reproduce on desktop Chrome: normal, phone-style
  sideways+EXIF, sideways without EXIF and extreme close-ups (face filling or
  overflowing a 3000px frame) all detected. So it's device/browser-specific
  (unknown model; suspect iOS Safari decoding).
- Added: a second decoder (`<img>`) as fallback, a blank-decode check with
  its own message, more retries (60% border, 512px scale), arm's-length
  guidance, and a **"What the scanner saw" diagnostics panel** on failure
  (preview of the analysed image + device/browser/file/decoder/size/tries).
  A failed scan now clears the previous result.
- Next step: get a screenshot of the diagnostics panel from the founder's
  phone to pinpoint the cause.

## 2026-11-21 — Style Finder: drop match percentages

- Founder feedback: the face↔style comparison isn't accurate enough, and
  showing exact percentages is risky. Discussed AI options (vision-model
  stylist about ₹1–3/scan; image-generation try-on about ₹3–10/image);
  founder chose **no paid AI for now**.
- Changed: no % anywhere. Bands only: Great match / Good match / May not
  suit you, each with a reason. Face shape shown as "looks closest to …" (no
  "% sure"). Added "the best style is the one you love; your stylist can help".
  Buttons: "Does it suit me?" / "Check all". Thresholds tightened to 88/78,
  because at 85/75 an oval face got 13 of 14 "Great". Verified in the
  browser: men 5 Great / 8 Good / 1 May not suit; women 7 / 7; zero "%" on
  the page.

## 2026-11-21 — Founder batch 4 (in progress)

1. Style Finder: ask once "Men / Women / Both", remember it, tabs renamed
   to "Men's styles / Women's styles / All" (styles stay open to everyone).
2. Owner gets a notification when a booking comes in: web push + upcoming
   bookings list on the dashboard.
3. Customer can change the slot (reschedule) and sees how crowded each time is
   (Free / Busy / Crowded / Full, based on booked vs. available stylists).
Later (discussion first): home-service bookings.

### Done (founder batch 4, 2026-11-21)

1. Style Finder asks once "Men / Women / Both" (remembered), tabs "Men's
   styles / Women's styles / All". Verified in the browser.
2. Owner notifications: free Web Push built on Node crypto only (no new npm
   deps), auto-generated VAPID keys in `app_settings`, `push_subscriptions`
   table (migration `push_notifications`), service worker, manifest + generated
   icons, dashboard "Turn on alerts / Send a test" card (iPhone guidance),
   alerts on new booking / time change / cancellation / added services, plus
   an "Upcoming (next 7 days)" list and NEW badges. Verified: RFC 8291 test
   vector byte-exact; a 15-check end-to-end run with a local fake push service
   decrypting the real payloads. Not yet verified on a real phone: the founder
   should tap "Turn on alerts" then "Send a test".
3. Change time: shared `SlotPicker` (booking + reschedule) with
   Free/Busy/Crowded/Full and "X of Y free"; reschedule now refused once the
   booking has started; friendlier "slot taken" message. Verified in the
   browser (2-stylist salon: 11:00 Full, 12:00 Busy "1 of 2 free"; moved a
   booking to 3:00 PM via the UI). Fixed the period summary saying "Mostly
   busy" for a mostly-free morning.
- Home service: deferred for discussion (founder's request).

## 2026-11-21 — Free login + free calling (in progress)

Founder can't pay for SMS or telephony yet. Agreed:
1. **Sign in with Google** (free) as the main login. One Google account =
   one Trimly account; one phone number = one account (phone added on the
   profile). Security: the live site shows the OTP on screen (no SMS), so
   anyone can log in as any number, admin included. Phone-OTP login gets
   switched off on production once Google works; the admin signs in with
   Google via an `ADMIN_EMAILS` allow-list.
2. **In-app calling** (free): WebRTC voice calls between customer and
   salon, rung through our push notifications; no phone numbers involved.

### Done (free login + free calling, 2026-11-21)

- Google sign-in: `google-id-token.ts` (RS256/JWKS, aud/iss/exp/email
  checks; 8 unit tests; checked against Google's live keys), `POST
  /auth/google`, `/auth/google/link`, `GET /auth/methods`, `PHONE_LOGIN`
  kill switch, `ADMIN_EMAILS`. Migration `google_login` (`googleSub` unique,
  `phoneVerified`; OTP accounts backfilled as verified). Login page
  rebuilt (role → Google; phone only when enabled). `AccountLinks` card
  (mobile number + Connect Google) on the account, owner and admin pages.
- Uniqueness verified: a customer can't save the owner's number (409); same
  number re-saved keeps verified; invalid numbers rejected; googleSub never
  sent to the browser. With PHONE_LOGIN=off, send/verify return 403 and
  methods report phone:false.
- In-app calling: `modules/calls` + `/call/[id]` + CallButton now starts
  WebRTC calls rung by push; customers can turn on notifications. A 22-check
  API e2e passed; the real UI (incoming screen + Decline) worked. Media between
  two peers can't be tested on this machine (two peers in one Windows browser
  never connect, even with no server: mDNS/NAT loopback). Needs a
  two-phone test.
- Not done (founder must do): create the Google OAuth client id and set
  `GOOGLE_CLIENT_ID` (+ `ADMIN_EMAILS`) on Render; link Google to existing
  phone accounts; then set `PHONE_LOGIN=off`.

## 2026-11-21 — Polish + pre-launch security review (in progress)

Founder confirmed Google login and in-app calls work on real phones.
1. Account page: show the notifications + "Your account" cards only on the
   Upcoming tab.
2. Switching tabs re-loads photos every time (flash) — fix.
3. Security review before publishing — find and fix vulnerabilities.

### Done (polish + security review, 2026-11-21)

- Account page: notifications and "Your account" cards only on Upcoming; both
  lists stay mounted (hidden), so photos don't reload on tab switches.
  Verified: 25 past-booking images were the same DOM nodes across switches.
- Tab-switch flash: `staleTimes.dynamic = 60`. Verified: Home → Styles →
  Home ×2 made 0 new server requests and images were already loaded.
- Security review fixes (each attacked in `security-e2e`, all blocked):
  SSRF via push endpoints (6 attack URLs → 400), email pre-claim takeover
  (email no longer editable), rate limiting (completion-code guessing and
  Google sign-in floods → 429), slot squatting caps (5 upcoming; 2 per salon
  per day), https-only images (http/javascript/SVG rejected), API + web
  security headers, Next 16.3.4 → 16.4.6 (critical advisory; lockfile updated
  in a clean dir from the existing one, 51-line diff, Linux binaries intact).
- Regression: push e2e (15), login+calls e2e (22), original e2e (22) and
  31 unit tests all pass.

## 2026-11-21 — Photo flash on tab switches (second fix)

- Founder: photos still reloaded on every tab switch. The first fix only
  covered Home (server page). Cause: Styles, Account and the owner dashboard
  fetch their data in the browser on every visit, so they started blank
  ("Loading…") and photos popped in again.
- Fix: `lib/clientCache.ts` (`useCachedState`, in-memory, per account, wiped on
  sign-out) for those pages and the account cards; `SmoothImage` (cached photos
  visible before first paint, others fade in) + smaller Unsplash card sizes.
- Verified with a timing-free check (timers are throttled in the automation
  window, so ms timings were unreliable): on return visits Styles (28
  photos), Account and Home drew 0 photos invisible and never showed
  "Loading…".

## 2026-11-21 — End of day 1: handoff

Tech side of the first release is done and live; the founder will move to
business discussions in a new session.
- Added `docs/BUSINESS-BRIEF.md` (what's live, ₹0 cost breakdown and
  free-tier limits, deferred paid items, founder decisions, open business
  questions incl. the PRD §11 revenue model, pre-launch checklist, security
  summary).
- `CLAUDE.md`: new "Current status & handoff" section at the top (live
  URLs, env set on Render, founder profile and decisions, business risks:
  free Postgres expiry, demo seed data on the live site); refreshed "Known
  gaps" (it was stale: still said no Google login, no rate limiting, Exotel
  calling); deployment notes (don't set NODE_ENV=production on Render; the
  package-upgrade lockfile procedure).
- Linked the brief from README and DEVELOPER-GUIDE.

## 2026-11-22 — Customer pre-visit reminder push (FR-10.1: T-24h, T-1h)

Founder asked for reminder push notifications for customers who've booked a
slot — "like Google Calendar" reminders before the appointment. This was
already a named gap in CLAUDE.md's "Known gaps" (needs a scheduler, PRD
§7.2). Plan: add `@nestjs/schedule` (Nest-12-compatible per its peer deps)
and a polling cron, not BullMQ — this app is a single backend instance on
Render free tier, so a few-minutes-late reminder beats running Redis-backed
workers for now.

### Done

- `database/prisma/schema.prisma`: `Booking.reminder24hSentAt` /
  `reminder1hSentAt` (nullable `DateTime`), migration
  `20261122061602_add_booking_reminder_timestamps`, applied locally via
  `prisma migrate dev` against the Docker Postgres and regenerated.
- `common/scheduling/schedule.ts`: `formatSalonTime` (moved out of
  `bookings.service.ts`'s private `when()`, now shared), `REMINDER_24H_LEAD_MS`
  / `REMINDER_1H_LEAD_MS`, and `reminderPresetsFor(slotStart, now)` — pre-marks
  a reminder "sent" at booking create/reschedule time if the slot is already
  inside that lead window right then, so a same-day booking (or a reschedule
  to something starting soon) doesn't fire an immediate, misleadingly-early
  reminder; the cron only ever asks "is it time yet."
- `bookings.service.ts`: wired `reminderPresetsFor` into `create()` and
  `reschedule()` (reschedule re-arms both fields for the new `slotStart`).
- New `modules/bookings/booking-reminders.service.ts`
  (`BookingRemindersService`, `@Cron(EVERY_5_MINUTES)`): queries `CONFIRMED`
  bookings with `slotStart` inside the 24h/1h window and the matching field
  still null, pushes via `PushService.notifyUser`, stamps the field.
  Registered in `BookingsModule`; `ScheduleModule.forRoot()` added to
  `app.module.ts`.
- `backend/package.json`: added `@nestjs/schedule@^12.0.4`. Lockfile
  regenerated via the documented procedure (copy root + workspace
  `package.json` + current lockfile to an empty dir, `npm install
  --package-lock-only` there, checked Linux binaries still listed — 18
  `linux-x64-gnu` occurrences before and after — then copied back).
- Unit tests for `reminderPresetsFor` in `schedule.spec.ts` (3 new cases:
  far-out booking leaves both unset, 2h-out pre-marks only the 24h one,
  30-min-out pre-marks both).

### Verified for real

- `tsc --noEmit`, `oxlint`, unit tests (34/34, was 31) and the `app.e2e-spec`
  boot test (full `AppModule`, confirms `ScheduleModule` + the new provider
  resolve in the DI graph, not just type-check) all pass.
- Built (`nest build`) and booted `dist/main.js` against the local Docker
  Postgres/Redis. Logged in as a fresh test customer (phone OTP) and created
  two real bookings via the HTTP API against seeded salon data: one ~39 min
  out (both `reminder24hSentAt`/`reminder1hSentAt` came back pre-stamped at
  create time — correct, no legitimate "N hours before" moment was left) and
  one 3 days out (both came back null — correct, still pending).
  Then, to test the cron itself without waiting out a real 24h/1h window,
  directly rewound the 3-day booking's `slotStart` to 50 minutes out with
  both fields reset to null (simulating time having passed since a real
  booking's creation) and watched the live, running server: at the next
  5-minute cron tick (`06:25:00` UTC) both fields flipped to non-null with no
  errors in the server log — confirms the scheduler is actually running and
  its query/update logic is correct against the real DB, not just unit-level.
  Test bookings/user deleted afterward; scratch verification scripts were
  temporary (not committed).

## 2026-11-22 — Business discussion: value prop, retention, revenue model

Founder stress-tested the idea directly: real problem or not, why would a
customer not just go to the salon directly, why would an owner bother, how
to increase reuse beyond 1–2x/month, what about salons' existing regulars,
disintermediation risk, how we'd actually collect commission, privacy
policy, and a custom domain. Discussed in chat, then written up into
`docs/BUSINESS-BRIEF.md` §5a (honest conclusions: the problem is real for
salons, partial for customers — mainly new-to-area/comparison-shopping
cases, not loyal regulars; disintermediation can't be prevented, only
outcompeted on convenience; reuse needs multi-category breadth + the new
reminder push, not just one haircut a month) and §5b (a worked revenue
model: flat salon subscription first since commission can't be collected
without Razorpay yet and taxes every visit forever including ones the
platform didn't create; commission added later, only on marketplace-
acquired *new* customers; illustrative tiers and a worked profit example at
the PRD's 200-salon year-1 goal). Not yet locked in — needs real salon
feedback on pricing.

Still to do from this conversation: draft a privacy policy (flagged, not
written yet — needs lawyer review before publishing, especially under
India's DPDP Act); walk through buying a domain and adding it to Render.

(Note: this log wasn't updated for the work actually shipped between
2026-11-23 and 2026-11-29 — see the commit history for that period:
OSM unclaimed-listing import, home-visit booking of a specific barber +
fare breakdown, barber identity verification, admin console drill-downs,
and real Razorpay online payment for bookings + Plus/Pro/Premium
checkout. Resuming dated entries below.)

## 2026-11-29 — Founder report: online payments stuck "pending", memberships not activating

Founder reported, after actually paying via Razorpay Checkout: the booking
still shows pending in "My bookings", paid online bookings never show as
paid vs. pay-at-salon, and a paid Plus/Pro/Premium membership purchase
never shows the account (or the owner-side pricing view) as a member.

Found two separate issues:

1. **Real gap**: `GET /bookings/me` (`findForCustomer`) and
   `GET /owner/businesses/:id/bookings` (`findForOwner`) in
   `bookings.service.ts` only ever selected `payment: { amount: true }` —
   the `Payment.provider` ('razorpay' vs 'cash') and `Payment.status`
   (CREATED/PENDING/PAID/...) were never returned, so neither the
   customer's "My bookings" list nor the owner's booking history could ever
   show whether a booking was paid online, paid at the salon, or still
   awaiting online payment confirmation — regardless of whether the webhook
   below was working. Fixed: both now select and return `paymentProvider`/
   `paymentStatus`; `/account` (`BookingCard`) and `/owner/bookings` now
   show "✓ Paid online" / "⏳ Online payment pending confirmation" / "Pay at
   salon". Verified with `tsc --noEmit` (backend + frontend) and
   `oxlint` — no Docker/live DB available this session to click through in
   a browser, so this is type/lint-verified only, not browser-verified; the
   founder should check their own live "My bookings" screen next.

2. **Likely infra gap, not a code bug**: a booking staying `PENDING` forever
   after a successful Razorpay payment, and a `MembershipPurchase` never
   flipping to `PAID`, both only ever happen via the `payment.captured`
   webhook (`payments.service.ts`'s `handleRazorpayWebhook`) — nothing else
   in the app marks either as paid. That webhook has to be registered
   *separately* in the Razorpay Dashboard (Settings → Webhooks) pointing at
   `<backend-url>/api/webhooks/razorpay` with the `payment.captured` event
   checked, using a secret that matches `RAZORPAY_WEBHOOK_SECRET` on
   Render — this is a manual dashboard step, distinct from adding
   `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` to Render, and was already
   documented in `docs/DEVELOPER-GUIDE.md`'s env var table but easy to miss
   since it's not a Render env var at all. Added logging in
   `payments.service.ts` (webhook event received, signature mismatch,
   booking/membership confirmed, or "matched no Payment/MembershipPurchase
   row") so this is visible in Render's logs next time instead of silently
   doing nothing — ask the founder to check Render logs for
   "Razorpay webhook" lines next time they test a real payment, and to
   double check the Razorpay Dashboard webhook URL/secret/event if nothing
   shows up at all. Not something I can configure myself (Razorpay
   dashboard access).

## 2026-11-29 — "Pay at home" wording, "Pay now" for pay-at-shop, pause memberships

Follow-up founder asks after the payment-visibility fix above:

1. **"Pay at home" instead of "pay at shop" for home visits.** The payment
   picker on the booking page and the paid/pending labels on `/account` and
   `/owner/bookings` all hardcoded "pay at shop" even for home-visit
   bookings. Fixed: all three now branch on `serviceLocationType`/
   `homeVisit` and say "Pay at home" for home visits.
2. **"Pay now" button on an already-booked pay-at-shop booking.** New
   `POST /bookings/:id/pay` (`BookingsService.payNow`) lets a customer
   switch an existing cash booking to online payment — creates a fresh
   Razorpay order for the booking's `Payment` row, flips `provider` to
   `'razorpay'`, and the existing webhook confirms it the same way a fresh
   `PAY_NOW` booking would. `/account`'s `BookingCard` shows a "Pay now"
   button next to the payment line on any upcoming, unpaid, cash booking,
   reusing the booking page's Razorpay Checkout + status-poll pattern.
3. **Pause memberships (both customer and owner sides), keep booking
   payments live.** Founder: "pause this for now, we'll enable it later."
   Added `MEMBERSHIPS_ENABLED` (deliberately not in `env.schema.ts` — reads
   straight from `process.env`, confirmed how `@nestjs/config`'s
   `ConfigService.get` falls back to raw `process.env` for a key the zod
   schema doesn't list, by reading `validated-env.util.js`/
   `property-path.util.js` in `node_modules`, not just assuming); must be
   exactly `'true'` or `POST /memberships/checkout` 503s regardless of
   Razorpay being configured. `GET /payments/config` now also returns
   `membershipsEnabled`; `PricingSection.tsx` shows the static "Launching
   soon" copy and never attempts checkout when it's false, same as before
   Razorpay was ever wired up. Booking `PAY_NOW`/"Pay now" are untouched —
   gated only by `RAZORPAY_KEY_ID`/`SECRET` as before.

Verified with `tsc --noEmit`, `oxlint` (backend) and `eslint` (frontend) —
all clean. No Docker/live DB this session, so not boot- or
browser-verified; `ConfigService` DI for the new `MembershipsService`
constructor param is a very common pattern elsewhere in this codebase
(`PaymentsService` already does the same), so low risk, but worth a real
click-through on the founder's phone before fully trusting it.

Founder checked the live site right after this deployed and reported the
"Simple pricing for you" section was still visible — disabling checkout
wasn't the same as pausing the feature from the customer's point of view.
Fixed: `PricingSection.tsx` now returns `null` outright (renders nothing)
while `membershipsEnabled` is false, for both audiences, instead of
rendering the section with a disabled/"launching soon" state. Same
verification level as above (type-check + lint only, no browser).
