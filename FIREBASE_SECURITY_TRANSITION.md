# Firebase security transition — staged, NOT deployed

**Branch:** UI-of-web only. Do not paste the old public rule back into production.
**Proposed rules:** [firestore.rules.proposed](firestore.rules.proposed).

## What changed
- Customer cart entries newly added from `products.html`, `product-details.html` and local cart synchronization record a Firestore `addedAt` server timestamp. Re-adding from catalogue/details records `lastAddedAt` and preserves `addedAt` where present.
- `cart.html` logs authenticated **Submit Request clicked** events to `request_click_events` with `clickedAt: serverTimestamp()`. These are browser-reported clicks; an event does not prove that a request was saved. A blocked/network-failed click log does not block the actual request.
- Successful `medication_requests` documents store `createdAt: serverTimestamp()`, separate from their existing human-readable `requestDate`.
- `admin-dashboard.js` displays cart times and per-user click counts/history. Historical cart entries may lack timestamps. Click history loads on dashboard refresh and is not live-subscribed.
- Customers do not see this admin UI. Firestore rules deny customer reads of `request_click_events`.

## Important limitations
- A customer client can generate fake button clicks, so this is **activity telemetry**, not a tamper-proof legal audit log. For authoritative events, use a trusted server/Cloud Function.
- Customer cart documents are editable by their owners. Rules preserve `addedAt` once it exists, but legacy items without that field and client-controlled `lastAddedAt` cannot be treated as forensic evidence.
- Deleted cart documents lose their per-item timestamps. To retain an immutable removal/add history, implement server-side append-only event generation.
- Current admin dashboard queries all click events; paginate/aggregate when volume grows.
- The staged rules intentionally prevent unauthenticated requests. Customer login is required.
- Staged rules require BOTH Firebase custom claim `admin: true` and the user's Firestore `role: 'admin'`. Existing admin login is not proof that all reads will work under new rules.

## Mandatory emulator tests before Publish
1. Admin (claim and role) can list `users`, read and delete other users' cart items, list `request_click_events`, and update CRM.
2. Admin without claim and user with claim but without role must both be denied admin operations.
3. Signed-in customer can create `users/{uid}` with `role: 'customer'`, read own profile, create/update/delete own cart entries and submit `medication_requests` with server timestamp.
4. Customer cannot read another user's profile/cart, list all users, edit their own role, update another user's CRM or read request click events.
5. An anonymous user cannot read private records, create a request or write a click event.
6. Existing legacy cart items (including renaming/migrating documents) remain usable.
7. Timestamp fields are server generated and customer cannot rewrite existing `addedAt`.
8. Existing customer profile/account flows, pricing, cart and admin dashboard work on staging with rules enabled.

Use the Firebase Emulator Suite in Cloud Shell or a local test machine; the **Develop & Test** button opens an emulator tutorial, not a rules playground. Do not publish the proposal merely because the JavaScript CI passes. Test and inspect actual Firestore document shapes and collection names before deployment.

## Manual publish after tests
Firebase Console → Firestore Database → Rules → paste **only** the content of `firestore.rules.proposed` → Publish.
Immediately smoke-test customer registration, customer cart writes, customer request creation, admin cart read/remove, and admin CRM save. If blocked, inspect permission errors and fix the exact rule or client code; never restore `allow read, write: if true` as a long-term workaround.

## Incident note
The prior `allow read, write: if true` permitted unauthenticated reading/writing of the entire database. Restricting future access does not undo possible historical exposure. Audit user records, roles and unexpected writes, and consider affected-user notification obligations where applicable.
