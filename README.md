# M Studio — product site

Official web platform for **M Studio** (working title), an Adobe Premiere Pro & After Effects extension that turns motion graphics, captions, silence cuts, hooks, transitions and sound effects into native, editable timeline layers.

The site is a single static page with no build step: open `index.html` and everything works. It ships with a complete in-browser demo backend (auth, plans, devices, checkout) and switches to **Supabase Auth + a Cloudflare Worker + R2** the moment you add credentials.

---

## Quick start

```bash
# any static server works — no npm install, no bundler
python3 -m http.server 8080
# → http://localhost:8080
```

Opening the file directly (`file://`) also works in most browsers, but fonts are blocked by CORS from `file://`, so use the server above when judging typography.

### Demo mode (default)

With empty credentials in `assets/js/config.js` every flow runs against `localStorage` with the same latency, validation and error states as the live adapters.

| Try this                                                    | What happens                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Sign in** with any email + an 8+ character password       | Account is created on first use and remembered under `mstudio:v1`                                                      |
| **Sign in** with `fail@mstudio.test`                        | Simulates a service outage so you can see the error path                                                               |
| **Continue with Google**                                    | Signs in as a demo Google account after a short delay                                                                  |
| **Start 7-day free trial**                                  | Upgrades to `PRO` (trial), device limit 1 → 2, receipt added                                                           |
| **Dashboard → Demo plan switcher**                          | Flip `FREE` ⇄ `PRO` instantly to test gated states                                                                     |
| **Link new NLE device**                                     | Generates a unique `XXXX-XXXX` code (no `0/O/1/I/L`), counts down 10 minutes, then *Simulate approval* adds the device |
| **Revoke** a device                                         | Frees a slot; the next link succeeds                                                                                   |
| **Manage billing → Cancel renewal** (after a paid checkout) | Keeps `PRO` until the paid period ends, adds a receipt, hides further renewal                                          |
| **Checkout**                                                | Sandbox card is pre-filled (`4242 4242 4242 4242`); wallet and local rails are simulated too                           |
| **Pay** with card `4000 0000 0000 0002`                     | Shows the declined-card error path inline                                                                              |

There are no placeholder buttons: download, status, license, FAQ, account menu, plan switching and every drawer have working handlers.

---

## File structure

```
.
├── index.html                 # semantic markup: header, hero, sections, dialogs, drawers
├── assets/
│   ├── css/styles.css         # design tokens + every component, responsive down to 360px
│   ├── fonts/                 # self-hosted Archivo, Instrument Serif, IBM Plex Mono (woff2)
│   ├── img/                   # three editorial stills used by the demo and tool previews
│   └── js/
│       ├── config.js          # Supabase / Worker / download endpoints (all optional)
│       ├── data.js            # tools, plans, payment rails, FAQ, device catalogue
│       ├── store.js           # account state in localStorage, one record per email
│       ├── auth.js            # Supabase Auth adapter + demo fallback
│       ├── api.js             # Worker API client + demo adapter (devices, checkout)
│       ├── preview.js         # the live NLE timeline: tools, layers, undo/redo, playhead
│       └── app.js             # UI state, rendering, dialogs, dashboard, checkout, keyboard
├── supabase/schema.sql        # tables, RLS policies, device RPCs, new-user trigger
├── worker/
│   ├── src/index.js           # Cloudflare Worker: JWT verification, devices, Stripe, R2
│   └── wrangler.toml          # bindings, vars, secrets checklist
└── docs/ARCHITECTURE.md       # request flows, state model, design decisions
```

Scripts are plain IIFEs loaded with `defer` in dependency order. They expose `MStudioStore`, `MStudioAuth`, `MStudioAPI`, `MStudioPreview`, plus a small `MStudio` entry point (`toast`, `openAuth`, `openDashboard`) used by the timeline demo. No other globals leak.

---

## What the page contains

| Section                | Highlights                                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Header**             | Brand + "working name" badge, five anchors, auth button that becomes an account pill (initials, name, `FREE`/`PRO` badge) with a menu                                                                               |
| **Hero**               | Headline, value proposition, trial + download CTAs, compatibility strip, and a **live NLE preview** — five tools, animated playhead, layer tracks, accent/motion controls, add-layer, real `Ctrl/⌘+Z` undo and redo |
| **What It Does**       | Three-up explanation of non-destructive layers, `Ctrl/⌘+Z` safety, and editing text/colour/motion, plus a stats band                                                                                                |
| **Tools**              | Ten tools in a switchable list with per-tool frame preview, bullets, metadata and a "Try in timeline" jump that loads the tool into the hero demo                                                                   |
| **How to Use**         | Install → activate → insert/edit, with the same three-step rhythm used in the download dialog                                                                                                                       |
| **Pricing**            | Free Trial, Monthly $19, Annual $129, Lifetime $299, feature comparison table, renewal and refund clarity                                                                                                           |
| **Payment methods**    | Card / wallet / local rails in a drawer, plus the "after payment" activation timeline and status modal                                                                                                              |
| **Auth**               | Tabbed sign-in / create-account modal, Google button, email + password with inline validation, password meter, reset link, realistic loading and errors                                                             |
| **Dashboard**          | Profile (editable display name), subscription card, demo plan switcher, connected devices with revoke, device-linking flow, billing receipts, cancel-renewal flow, activation help                                  |
| **FAQ**                | Accordion covering versions, installation, updates, device limits, offline use, renewal, refunds                                                                                                                    |
| **Final CTA + footer** | Trial CTA, product links, legal, status                                                                                                                                                                             |

### Keyboard and pointer support

- `1`–`5` switch tools while the demo has focus, `Space` plays/pauses, `←`/`→` scrub, `Ctrl/⌘+Z` undo, `Shift+Ctrl/⌘+Z` redo.
- Dialogs and drawers trap focus, close on `Esc` and on backdrop click, and restore focus to the trigger.
- `prefers-reduced-motion` disables the marquee, reveals and playhead easing.

---

## Going live

### 1. Supabase

1. Create a project, then run [`supabase/schema.sql`](supabase/schema.sql) in the SQL editor. It creates `profiles`, `subscriptions`, `devices`, `device_codes`, `orders`, the `handle_new_user` trigger, row-level security, and the `create_device_code` / `redeem_device_code` / `revoke_device` RPCs.
2. Authentication → Providers: enable **Google** and **Email**.
3. Authentication → URL Configuration: add your site origin as the Site URL and a redirect URL.
4. Copy **Project URL** and **anon public key** into `assets/js/config.js`.

Nothing in the browser can grant `PRO`: `subscriptions` and `orders` are read-only under RLS, and plan writes require the service-role key held by the Worker.

### 2. Cloudflare Worker

```bash
cd worker
wrangler deploy
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
wrangler secret put SUPABASE_ANON_KEY
wrangler secret put SUPABASE_JWT_SECRET      # legacy HS256 projects; ES256 uses JWKS
wrangler secret put STRIPE_SECRET_KEY
wrangler secret put STRIPE_WEBHOOK_SECRET
```

Set `APP_URL`, `ALLOWED_ORIGINS` and `SUPABASE_URL` in `wrangler.toml`, then put the Worker URL in `assets/js/config.js` as `apiBaseUrl`. The client switches from demo adapters to `fetch` automatically and sends `Authorization: Bearer <Supabase access token>` on every call.

| Endpoint                                      | Purpose                                                                                   |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `POST /api/devices/code`                      | Issues a 10-minute `XXXX-XXXX` code, enforcing the plan's device limit                    |
| `GET /api/devices/code/:code`                 | Polls status (`pending` / `approved` / `expired`)                                         |
| `POST /api/devices/code/:code/approve`        | Extension side: redeems the code atomically via `redeem_device_code`                      |
| `DELETE /api/devices/code/:code`              | Cancels a pending code                                                                    |
| `GET /api/devices`, `DELETE /api/devices/:id` | Lists / revokes devices (revoked rows are kept for audit)                                 |
| `POST /api/checkout/session`                  | Creates a Stripe Checkout session (or a local rail link) and a pending order              |
| `POST /api/billing/portal`                    | Stripe customer portal                                                                    |
| `POST /api/webhooks/stripe`                   | Verifies the signature, activates `PRO`, marks the order paid, downgrades on cancellation |
| `GET /api/download/:platform`                 | Streams the installer from the R2 binding, or redirects to a public URL                   |

JWT verification supports both signing schemes Supabase ships: `HS256` with the legacy secret, and `ES256`/`RS256` against the project JWKS.

### 3. Installers on R2

Create the bucket named in `wrangler.toml`, upload `MStudio-1.8.0-macOS-universal.pkg` and `MStudio-1.8.0-Windows-x64.exe`, and leave `downloads.mac` / `downloads.windows` empty in `config.js` if you want the Worker to serve them (or set public URLs to bypass the Worker).

---

## Design notes

- **No AI-site clichés:** no purple gradients, no floating blobs, no identical card grid. The page borrows its rhythm from an NLE: dark monitor, timecode, track colours, a status bar, and an orange "record" accent used sparingly.
- **Type system:** Archivo (variable, tight tracking) for UI and headlines, Instrument Serif italic for the single accent word in each headline, IBM Plex Mono for timecode, labels and metadata.
- **Palette:** warm paper `#f2eee4`, ink `#12110f`, signal orange `#ff4b1f`, acid `#d7ff3e` for active/`PRO` states, plus muted greys. Defined once as CSS custom properties in `styles.css`.
- **Motion:** short, mechanical easing (`cubic-bezier(.2,.7,.2,1)`), reveal-on-scroll that respects reduced motion, no gratuitous parallax.
- **Copy:** direct, specific, no buzzwords. Prices, limits and renewal terms are stated in plain language next to the buttons that trigger them.

More detail on flows and trade-offs: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Known limits

- Demo accounts live in `localStorage`; clearing site data resets them. Live mode uses Supabase.
- Google sign-in is simulated in demo mode (no popup, no network) and real OAuth in live mode.
- The Worker trusts Supabase for identity; it does not implement rate limiting or Turnstile. Add a Worker rate-limit rule or Turnstile check before a public launch.
- Stripe is the only payment provider wired end to end; wallet buttons are UI-level intents that Stripe or your PSP would fulfil.
# M-STUDIO
