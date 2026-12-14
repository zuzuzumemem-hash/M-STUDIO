# Architecture

This document covers how the site is put together, how each flow behaves in demo vs. live mode, and why certain trade-offs were made.

## 1. Layers

```
index.html            static markup, one section per requirement, dialogs/drawers at the end
assets/css/styles.css design tokens → primitives → sections → responsive overrides
assets/js/data.js     content: tools, plans, payment rails, FAQ, device catalogue
assets/js/store.js    account state (localStorage) + change notifications
assets/js/auth.js     identity: Supabase Auth or local adapter
assets/js/api.js      backend calls: Worker or local adapter
assets/js/preview.js  hero NLE simulation (independent of auth/billing)
assets/js/app.js      UI controller: render, events, overlays, checkout, dashboard
```

`store.js` is the single source of truth for account-scoped data. Everything else reads through it and re-renders on `Store.subscribe`. `auth.js` and `api.js` share one contract: async methods that throw `Error` objects with a `code`, so `app.js` can render errors the same way regardless of mode.

`app.js` keeps ephemeral UI state in one object (`ui`): open overlays, auth tab, checkout draft, dashboard section, device-linking timer. No framework, no virtual DOM: sections re-render by replacing their inner HTML and re-binding delegated listeners on the container, which keeps the page fast and the state predictable.

## 2. State model

```
mstudio:v1
{
  version: 1,
  currentEmail: string | null,
  accounts: {
    "sam@studio.test": {
      profile: { id, name, email, provider, createdAt },
      plan: "FREE" | "PRO",
      planDetail: { tier, status, startedAt, renewsAt, source },
      devices: [{ id, name, host, os, authorizedAt, lastActiveAt, current }],
      billing: [{ id, date, description, amount, status, method }],
      issuedCodes: ["ABCD-2345", …],
      pendingDevice: { code, createdAt, expiresAt } | null
    }
  }
}
```

- Accounts are keyed by lower-cased email, so signing out and back in as someone else keeps plans, devices and receipts separate.
- Writes are wrapped in `try/catch`; if storage is unavailable (private mode, quota) the store degrades to memory for the session instead of crashing.
- `issuedCodes` is capped at 100 entries and used to guarantee a new code never repeats one the user has already seen.

## 3. Flows

### Sign-in / sign-up

1. Header button (or any gated action) calls `openAuth(tab, pendingIntent)`.
2. `auth.js` branches on `isLive()`:
   - **Live:** `signInWithOAuth({ provider: 'google' })`, `signInWithPassword`, `signUp`, `resetPasswordForEmail`, plus `getSession()` and `onAuthStateChange()` at boot.
   - **Demo:** 850–1000 ms delay, then the same `Store.signIn` call. `fail@mstudio.test` throws to exercise the error banner.
3. On success, `Store.signIn` creates or updates the account, emits, and the header re-renders as an account pill. If the user arrived from a gated action (checkout, trial), `ui.pendingAuth` resumes it automatically.

Supabase returns no session when email confirmation is enabled; `signUp` returns `{ needsConfirmation: true }` and the modal shows the "check your inbox" state instead of pretending to sign in.

### Device authorization

1. Dashboard → **Link new NLE device** calls `API.createDeviceCode()`.
2. **Live:** Worker checks the active device count against `device_limit(user)`, retires stale codes, generates a collision-free code from a 31-symbol alphabet (no `0/O/1/I/L`), inserts a `pending` row with a 10-minute expiry, and returns it.  
   **Demo:** same logic in `api.js` with a 650 ms delay and the same error codes (`DEVICE_LIMIT`, `CODE_GENERATION_FAILED`).
3. The modal shows the code, a live countdown, and the steps the extension performs. Polling uses `getDeviceCode(code)`; the demo exposes **Simulate approval** which calls `approveDeviceCodeDemo`.
4. Approval re-checks expiry and the device limit, then inserts the device and marks the code `approved` in one transaction (`redeem_device_code` in SQL, `approveDeviceCodeDemo` locally).
5. Cancelling or closing the modal calls `cancelDeviceCode`, so abandoned codes do not linger.

Codes are single-use: `redeem_device_code` selects the row `for update` and refuses anything that is not `pending`. The same user can only ever read or redeem their own codes (`auth.uid()` checks + RLS).

### Checkout

1. A pricing CTA calls `openCheckout(planId)`. If signed out, it stores `ui.pendingAuth` and opens sign-up first.
2. **Live:** `POST /api/checkout/session` creates a Stripe Checkout session (subscription for monthly/annual, payment for lifetime) and a `pending` order, then returns the hosted URL. The browser is redirected.
3. Stripe calls `POST /api/webhooks/stripe`; the Worker verifies the `Stripe-Signature` HMAC, activates `PRO`, and marks the order paid. `customer.subscription.deleted` downgrades to `FREE`.
4. **Demo:** the drawer collects card / wallet / local details, validates them (Luhn, expiry, CVC), shows a processing state, then `Store.activatePlan` flips the plan and appends a receipt. Errors are simulated for declined test numbers.
5. The success state tells the user what happens next in the host app (nothing to reinstall; sign in inside the panel) and links to the dashboard.
6. **Cancelling:** `Manage billing` opens the Stripe customer portal in live mode. In demo mode it opens an inline confirmation; `Store.cancelRenewal` sets `planDetail.status = 'canceled'` and keeps `PRO` until `renewsAt`, adds a receipt, and `Store.isPro()` stops granting access once that date passes.

The site never sees card data in live mode: Stripe hosts the payment page. The card form exists only for the sandbox preview.

### Plan gating

`Store.isPro()` and `Store.deviceLimit()` drive every gate: tool badges, device slots, dashboard copy and the trial CTA. The demo switcher calls `Store.setPlanDemo` so both states can be inspected without a payment. In live mode the same switch would call an admin-only endpoint; it is intentionally demo-only.

## 4. The hero NLE preview

`preview.js` is a small deterministic simulation:

- Five tools from `data.js` (`Auto Edit`, `Silence Cut`, `Captions`, `Hooks`, `SFX`), each with a frame composition, layer list, track layout, accent colour and metadata.
- A 12-second virtual timeline at 24 fps: `requestAnimationFrame` advances the playhead, timecode is computed from frames, tracks are drawn as positioned clips.
- Every mutation (add layer, change accent, hide a layer) pushes onto an undo stack capped at 40 entries; `Ctrl/⌘+Z` pops, `Shift+Ctrl/⌘+Z` re-applies. Switching tools starts that tool with a clean history but carries the accent and motion settings across, so the panel feels like one editor rather than five demos.
- Keyboard handling is scoped to the demo when it has focus, so typing in the auth form never triggers playback.
- When the user clicks "Try in timeline" from the Tools section, `app.js` scrolls to the hero and calls `MStudioPreview.setTool(id)`.

The preview is deliberately independent of the account system: it is the product argument, and it should work before sign-in.

## 5. Design system

Tokens live at the top of `styles.css`:

| Token                   | Value                 | Use                                 |
| ----------------------- | --------------------- | ----------------------------------- |
| `--paper` / `--paper-2` | `#f2eee4` / `#e9e3d6` | page and raised surfaces            |
| `--ink`                 | `#12110f`             | text, dark sections, monitor chrome |
| `--signal`              | `#ff4b1f`             | primary CTA, accents, active track  |
| `--acid`                | `#d7ff3e`             | `PRO`, success, highlight           |
| `--line`                | warm grey             | 1px rules, table borders            |

Type: Archivo variable (width + weight axes) for UI and display, Instrument Serif italic for one accent word per headline, IBM Plex Mono for timecode, labels, code and metadata. All fonts are self-hosted `woff2` with `font-display: swap`.

Layout is a 12-column container with a hard 1320px cap. Sections alternate paper and ink so the page reads like an edit timeline: light explanation, dark "monitor" for pricing and payment, light for FAQ, orange for the closing CTA.

Responsive breakpoints at 1180, 1020, 900, 760, 640 and 460px collapse the grids, move the nav into a sheet, and let the NLE preview scroll horizontally rather than shrink below legibility.

## 6. Accessibility

- Semantic landmarks, one `h1`, ordered heading levels per section.
- All dialogs use `role="dialog"` + `aria-modal`, trap `Tab`, close on `Escape`, and return focus to the trigger.
- Toasts and checkout errors are announced through live regions; when the device flow changes state, focus moves to its primary action so the new step is not silent.
- Icon-only buttons carry `aria-label`; decorative SVGs are `aria-hidden`.
- Colour contrast was checked for body text on both paper and ink; the orange CTA uses ink text at a weight that clears 4.5:1.
- Motion respects `prefers-reduced-motion`; the marquee stops and reveals become static.

## 7. Security and trust boundaries

| Boundary           | Control                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| Browser → Supabase | anon key only; RLS limits reads to the user's own rows                                                      |
| Browser → Worker   | Supabase access token in `Authorization`; Worker verifies signature, `exp`, and takes `sub` as the identity |
| Worker → Supabase  | service-role key, never shipped to the browser                                                              |
| Worker → Stripe    | secret key; webhook verified with HMAC + 5-minute timestamp tolerance                                       |
| Worker → R2        | binding, no public bucket required                                                                          |
| CORS               | allow-list from `ALLOWED_ORIGINS`, `Vary: Origin`                                                           |

The plan, order and device tables are writable only by the service role. A user with the anon key can read their subscription but cannot update it, and cannot insert a device above their limit because both the RPC and the Worker re-check the limit.


## 8. Trade-offs and next steps

- **No framework:** keeps the page dependency-free and instant, at the cost of manual re-rendering. Sections are small enough that this stays readable.
- **localStorage demo backend:** lets every state be exercised without a project, but it is not shared between browsers. Live mode replaces it entirely.
- **Worker REST calls:** PostgREST is used directly instead of a client library, which keeps the Worker small and makes the queries explicit.
- **Not implemented:** rate limiting/Turnstile on auth and code creation, email notifications for new devices, team seats, invoice PDFs, and analytics. These are the natural next additions before a public launch.
