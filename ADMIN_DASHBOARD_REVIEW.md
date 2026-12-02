# Admin dashboard cart repair and security review (UI-of-web)

## Scope
Only branch `UI-of-web` was edited. No live Firestore database/rules, user cart
records, production branch, or live hosting environment was changed.

## Confirmed root causes from source code
1. `pricing-v2.js` saves V2 carts as pack identities
   (`managerKey`, `packCount`, `pricingMode: 'v2'`), not as legacy
   `pricing.final_price_usd` objects.
2. Old `admin-dashboard.js` called `pricingEngine.normalizeCartItem()` for
   V2 rows. That engine expects `price_usd` and `shipping_usd` fields,
   so it generated missing/zero line prices and potentially repeated $35
   shipping on each cart line.
3. The customer cart uses `vitalPricingV2.quote(cart, catalogue)` for **one
   combined** USD quotation. Legacy carts use
   `vitalQuoteApi.requestQuote(cart)` (Apps Script).
4. The old dashboard fetched carts twice, rendered every admin form always
   expanded, and did not recheck admin role before loading user records.

## Changes
- `admin-dashboard-pricing.js`: use the same V2 quote engine and
  `products-data.json` catalogue as the customer cart; use the same
  private quote service for all-legacy selections. Never invent a $0 quote
  when product identity or a service is missing; mixed carts need reselection.
- `admin-dashboard.js`: Firebase role check before dashboard access, live
  Firestore cart snapshots, one combined shipping and total per user,
  separate medication request count, explicit read errors, admin notes,
  compact CRM/order detail toggles, safe text escaping, and refresh/search
  filters. Individual V2 line prices derive from published cents; legacy
  line prices remain undisclosed because the signed quote only confirms
  whole-cart values. No modifications to customer cart documents.
- `admin-dashboard.html`: phone-friendly 2-column metric grid and
  compact customer cards; desktop renders cards in two columns.
- `tests/admin-dashboard-pricing.test.js`: parity, shipping tier,
  unavailable products, legacy quote fallback, mixed carts and empty carts.

## Production deployment and acceptance
1. Review the branch diff and run:
   `node --test tests/admin-dashboard-pricing.test.js tests/pricing-v2.test.js`.
2. Open `admin-dashboard.html` on a test/staging build with the connected
   Firebase project and an authorised admin account. Verify the customer
   cart and admin view display equal medicines, shipping and USD totals for
   V2 carts with 1 item, multiple items, and 10+ boxes across medicines.
3. Test a legacy cart with a valid Manager Key and quantity. The admin
   should match the customer's Apps Script total, or show an explicit
   "Quote unavailable" message; no invented dollar values.
4. Test a mixed/obsolete cart, a user with no cart, and a Firestore
   permission-denied response. These cases must remain visible and not
   silently render zero-dollar prices.
5. Confirm non-admin logins cannot view the admin dashboard. Browser role
   checks are **not** protection until Firestore rules are secured.
6. Verify CRM edits, VIP dropdown, cart updates from a second device,
   search and mobile/desktop layouts. Test before merging/deploying.

## CRITICAL: Firestore rules are currently public
The shared deployed-style rules `match /{document=**} { allow read, write:
if true; }` allow anyone to retrieve, change or delete records. This can
include phone numbers, email addresses, cart items and CRM data. The live
Firebase Console rules are authoritative; a GitHub code commit does not
secure Firebase. Restrict live rules urgently.

`firestore.rules.proposed` is deliberately **not wired into firebase.json**.
It is an un-deployed proposal, NOT a production security fix.

Before deploying proposed rules:
- Audit existing `users` documents for forged `role: 'admin'` entries,
  because previous open rules allowed everyone to modify roles.
- Issue Firebase Auth custom claim `admin: true` to trusted admin UIDs
  **using the Admin SDK in a privileged environment**. Never assign claims
  from web-page code, a public repository, or client-side controls.
- Confirm all real app collections, nested paths, and writes. The proposal
  covers `users`, `users/{uid}/cart`, `users/{uid}/orders`, and
  `medication_requests`. Unlisted collections are denied by default.
- The current cart submission page can operate as a guest. The proposed
  rule intentionally blocks anonymous medication requests. Require login,
  or implement a validated server-side guest intake before deploying.
- Emulator-test customer registration, cart write/read/delete, customer
  profile, admin CRM edits, order reads and medication request creation.
  Verify unauthorized user A cannot read user B, and user A cannot
  acquire the admin role via its own profile.
- Deploy approved production rules with the Firebase Console or
  `firebase deploy --only firestore:rules` after configuring
  `firebase.json`; then verify actual console rules and smoke-test.
- Previous deployment notes indicate a Gmail app password was exposed
  in Git history. If not rotated/revoked already, do that now. Making a
  repository private does not undo earlier exposure.

## Should the repository become private?
The connected repository reports public visibility and GitHub write
permissions. GitHub Pages-related `CNAME` and Cloudflare Workers
`wrangler.jsonc` are both present, so confirm which deployment is live.
GitHub Pages on Free accounts does not support publishing from private
repositories; other plans and Cloudflare integrations differ. Check the
current deployment before changing repository visibility or DNS.

Changing to private is useful for keeping source private, but it does
not hide a deployed public website and **does not fix open Firestore rules**.
Access for the GitHub integration can continue if its app is authorized for
the newly private repository; check Settings > Integrations > Applications
and the app's repository access after the change.
