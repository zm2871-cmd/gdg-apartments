# Hearthstone Hub frontend

Hearthstone Hub helps NYC renters review building records and compare apartments. This directory is a standalone React, TypeScript, and Vite application with its own npm lockfile. It starts with fictional data and runs without a backend, external map service, or authentication credentials.

## Run locally

Use Node.js 22.13 or later. Run these commands from `frontend/`.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Start with **123 Example Street** or visit `/building/example-street`. The other sample reports are **48 Sample Avenue** and **76 Demo Place**. The three reports include different coverage levels so you can see how missing information appears.

```sh
npm run typecheck
npm run build
npm run preview
npm test
npx playwright install chromium
npm run test:e2e
```

A standalone build goes to `dist/`. The Playwright suite starts its own Vite server in mock mode.

## Existing Vercel site

`npm run dev` at the repository root builds this app once if `public/hearthstone/` is missing; rerun `npm run build:frontend` after frontend changes. Run `npm run build` from the repository root to build this app in API mode and then build the Next.js backend. The root build installs this package from its lockfile, writes the generated frontend to `public/hearthstone/`, and serves the frontend at `/`, `/search`, `/building/:buildingId`, `/compare`, `/saved`, `/account`, and `/how-it-works`. Next.js continues to handle `/api/*`, `/auth/callback`, the lease checker, and the remaining information pages. Generated files in `public/hearthstone/` are ignored by Git and rebuilt for every deployment.

The embedded build uses `VITE_DATA_PROVIDER=api` and `VITE_API_BASE_URL=/api`, so it requests real building data from the same origin. Public reports work through the existing API. Account and saved-building features also require the backend's Supabase settings and a working sign-in email flow. `VITE_MAP_STYLE_URL` remains optional; without it, the map area displays a clear placeholder and the nearby records remain browsable.

## Environment

Copy `.env.example` to `.env.local` to customize the defaults. Every `VITE_` value is public and embedded in the client build.

| Variable | Purpose |
| --- | --- |
| `VITE_DATA_PROVIDER` | `mock` by default. Set to `api` to use the existing backend. |
| `VITE_API_BASE_URL` | Required in API mode. Include the backend’s API prefix, for example `/api` for a same-origin deployment. |
| `VITE_MAP_STYLE_URL` | Optional public MapLibre style URL. Live reports retain a browsable list of located issues if the street map is unavailable. |
| `HEARTHSTONE_DEV_API_TARGET` | Optional backend origin for the Vite development proxy, for example `http://localhost:3000`. The proxy forwards `/api` and `/auth/callback`. |

## Application structure

| Path | Responsibility |
| --- | --- |
| `src/app/` | Routing, shared state, and cancellable request lifecycle |
| `src/pages/` | Home, search, reports, comparison, saved properties, account, and methodology |
| `src/components/` | Address suggestions, grade details, issue timeline, map, rating controls, assistant, and skeletons |
| `src/domain.ts` | Frontend models for buildings, reports, grades, issues, markers, changes, and comparisons |
| `src/services/` | Provider contracts, mock fixtures, API schemas and mappings, authentication and persistence |
| `src/styles/` | Layout, responsive styling, and presentation |
| `tests/` | Vitest service tests and Playwright user flows |

## Connect the existing backend

1. Start the AptSignal backend using its own environment and setup. In local development set `VITE_DATA_PROVIDER=api`, `VITE_API_BASE_URL=/api`, and `HEARTHSTONE_DEV_API_TARGET=http://localhost:3000` in the frontend. Restart Vite when the configuration changes.
2. In deployment, serve the frontend and API on the same origin. Route `/api/*` and `/auth/callback` to the existing backend before applying the frontend’s history fallback. Preserve the original origin and forwarded host headers. The existing write routes validate the request origin against the backend request URL or `NEXT_PUBLIC_SITE_URL`.
3. For account access, configure Supabase on the backend and set `NEXT_PUBLIC_SITE_URL` to the frontend’s public origin. Add its `/auth/callback` URL to the Supabase redirect allowlist. The existing PKCE callback exchanges the code and redirects to `/saved`. Keep session cookies on that origin. A cross-origin API URL is also accepted by the adapter, but would require credentialed CORS and compatible cookie and callback configuration on the server.
4. Optionally set `VITE_MAP_STYLE_URL` to a compatible MapLibre style with public access and provider attribution. The demo map uses a local block illustration and percentage-based marker positions. API reports use geographic positions supplied by the backend.

The application calls the existing HTTP contracts through `ApiHousingDataProvider`, `ApiAuthAdapter`, and `ApiSavedAdapter`. It validates JSON responses, converts them to frontend models, and displays HTTP, connection, and malformed-response errors. In-flight reads pass an abort signal.

| Method and path relative to the API base | Used by the frontend |
| --- | --- |
| `GET /address/autocomplete?q=…` | Reads `{ candidates: Identity[] }` for 3–120 characters. |
| `GET /address/resolve?q=…` | Sends the exact selected candidate label and receives a canonical `Identity`. |
| `GET /buildings/:id` | Reads `{ identity, records, coverage, scores, checkedAt, demo }`. The timeline reveals more of the returned records in batches of three. Nearby markers use located records with nearby scope. |
| `POST /compare` | Sends `{ ids, weights? }` for two or three unique IDs. In default mode the server selects the weights. Reads `{ reports, ranked, common, missing }` and displays the supplied values and coverage. |
| `GET /account` | Reads the authenticated email. A 401 is a signed-out state. |
| `POST /auth` | Sends `{ email }` and displays the sign-in link status. |
| `DELETE /auth` | Signs out using the existing session cookie. |
| `GET /saved` | Reads `{ buildings: [{ building_id, … }], comparisons }`. |
| `POST /saved` | Saves a real building with `{ kind: "building", ids: [buildingId] }`. |
| `DELETE /saved` | Removes a saved building with `{ kind: "building", id: buildingId }`. |

`src/services/api.ts` contains the response schemas and mapping functions. The existing repository’s `docs/API.md` describes the server contract. If that contract evolves, extend the adapter and its fixtures so the pages can continue to use the same domain models.

## Data and feature boundaries

- **Demo data** uses three fictional buildings, an illustrated map, sample questions, and synthetic comparison scores. Mock saved building IDs, the comparison shortlist, and rating preferences use versioned browser storage. API mode uses account-backed saved buildings and a separate browser namespace for the comparison shortlist and preferences.
- **Ratings** support default, category, and subcategory preferences in mock mode. The mock scoring service weights grades shared by the selected properties and uses a subcategory only when each selected property has a score for it. The current backend supports category weights. The adapter mirrors its documented defaults for display and forwards category weights only when the user chooses them. Subcategory weighting needs an expanded backend scoring contract.
- **Report fields** such as overall grades, summaries, proximity, landlord questions, and snapshot-to-snapshot changes need backend values. The current trends endpoint supplies event-month counts. Historical changes stay unavailable until the server can supply a comparison of snapshots. The frontend distinguishes a missing change snapshot from a supplied snapshot with no changes.
- **Assistant** has a typed service boundary and a report panel that passes stable building IDs. In API mode it calls `POST /api/ai/advice` with only the canonical building ID and latest question (up to 2,000 characters). Questions are independent, without conversation memory. The server retrieves the report and handles Gemini retries and labeled fallback summaries. Mock/sample reports remain disabled. `GEMINI_API_KEY` stays in the backend environment; never expose it through a `VITE_` variable.
- **Tooling** runs from this package’s directory. If you place it in a project that scans nested packages, exclude `frontend/` from the parent TypeScript and ESLint checks.


## Report map, imagery, and assistant drawer

Live reports use their validated coordinates with the existing MapLibre map. Without
`VITE_MAP_STYLE_URL`, the map uses attributed OpenStreetMap raster tiles. Configure
a production tile provider with an appropriate usage plan for higher traffic; respect
[OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
Only visible tiles are requested; there is no offline download or prefetch feature.
Map failures leave the issue list available. Missing coordinates produce a clear
placeholder; fictional reports retain their explicitly labeled illustrated map.

Street View opens Google Maps at the report coordinates without a key. Optionally set
`VITE_GOOGLE_MAPS_EMBED_KEY` to a **browser-visible**, referrer-restricted key with only
Maps Embed API enabled, then rebuild the frontend. The user can opt into loading the
embedded panorama. Do not reuse a server key or `GEMINI_API_KEY`. The Next.js CSP
allows frames only from `https://www.google.com`. Google may show a nearby panorama,
not the exact facade; coverage and capture dates vary. Iframe provider errors cannot
always be detected cross-origin, so the external Street View link remains available.
See [Google's embed setup](https://developers.google.com/maps/documentation/embed/quickstart).

The current report API supplies no authorized listing-photo URLs, property matching,
or photo attribution/license metadata. No listing photos are fetched or invented.
A future licensed listing integration must supply that information and verify the
property/unit match before displaying any photos.

The report assistant opens in a responsive right-side modal drawer with a scrollable
conversation, keyboard focus containment, Escape/close controls, reduced-motion
support, and focus restoration. Closing it retains messages, draft text, and any
in-flight request for the current report; navigating away cancels the request.
Questions remain independent server requests, with no model conversation memory.


Assistant answers use a brief client-side progressive reveal (at most 1.4 seconds)
after the existing JSON endpoint has completed its retries, validation, and fallback
handling. This is not token streaming from Gemini. The complete Markdown is parsed
before its rendered text is revealed, preserving headings, emphasis, lists, spacing,
and the existing link/image restrictions. Reduced-motion users and background tabs
receive the full response immediately. Auto-follow pauses when the reader scrolls
up; “Jump to latest” resumes it. Loading uses the shared skeleton shimmer.


## Unit-matched interior gallery

The optional `interiorPhotos` array on the building-report API response is ready for
a **server-side licensed listing adapter**. No listing source is currently connected.
The UI does not scrape real estate portals or infer apartment images from Street View.
For each image, the adapter must supply:

- `buildingId` and full `address` matching the report identity exactly (case/whitespace ignored for addresses).
- A specific `unit`, `kind: "interior"`, and both `authorized: true` and `verifiedMatch: true`, set only after server verification.
- HTTPS `imageUrl` and `listingUrl`, a descriptive `caption`, `attribution`, and the applicable `license`/display permission.

Invalid, unauthorized, unmatched, and demo photos are omitted without breaking the
report. Visitors explicitly select a unit before its gallery appears; photos from
other units are never mixed into that gallery. Failed images have a readable fallback.
These flags are a contract with the trusted backend, not proof of licensing by themselves.

To activate live photos, arrange a licensed MLS/RESO feed, broker feed, or a direct
listing-owner agreement, including image-display rights and attribution/caching rules.
Obtain credentials from that provider and keep them server-side. The provider adapter
must verify street address, borough/ZIP, unit, listing ID, media category, and rights
before enriching the public report. RESO defines the standard but does not provide
listings or API credentials: https://www.reso.org/reso-web-api/.

## Themed street map and welcome motion

The default MapLibre map now loads OpenFreeMap Liberty vector tiles and adjusts water,
parks, residential land, and building fills/outlines to complementary warm neutrals. Streets and
labels retain their original, legible styling; source attribution is preserved. A
custom `VITE_MAP_STYLE_URL` is respected without recoloring. Failed vector styles fall
back to the original attributed OSM raster map. Public-provider uptime is not guaranteed;
configure a contracted/self-hosted provider as needed for production traffic.
See https://openfreemap.org/quick_start/.

The welcome hero uses an illustrative report preview instead of a decorative 3D
building. The page keeps its mesh and NYC street line art on a predominantly white
background, with charcoal controls and restrained warm accents. The old NYC eyebrow
label and building hover animation have been removed. Home sections start visually hidden, rise and reveal on viewport entry, and reset
after leaving the viewport so scrolling back replays the reveal. Keyboard focus
always reveals a section, and content remains in the accessibility tree.
Reduced-motion settings disable scroll reveals.
Recent issues now use a bounded, keyboard-scrollable region instead of pagination;
full issue descriptions are headings, with dates presented as secondary metadata.
