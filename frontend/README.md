# Hearthstone Hub frontend

Hearthstone Hub helps NYC renters review building records and compare apartments. This directory is a standalone React, TypeScript, and Vite application with its own npm lockfile. It starts with fictional data and runs without a backend, external map service, or authentication credentials.

## Run locally

Use Node.js 22.13 or later. This package lives in `frontend/` directly inside the Git repository root. In this checkout the project root is `GDG/gdg-apartments/`; `GDG/` is an outer wrapper repository.

From the project root, run the following commands.

```sh
cd frontend
npm install
npm run dev
```

For a reproducible install using this package's `package-lock.json`, use `npm ci` in place of `npm install`. Run the remaining commands from `frontend/`. The package defaults to mock mode and starts with the backend offline.

Open the local URL printed by Vite. Start with **123 Example Street** or visit `/building/example-street`. The other sample reports are **48 Sample Avenue** and **76 Demo Place**. The three reports include different coverage levels so you can see how missing information appears.

```sh
npm run typecheck
npm run build
npm run preview
npm test
npx playwright install chromium
npm run test:e2e
```

The production bundle is in `dist/`. Serve the assets directly and route frontend URLs such as `/building/:buildingId` to `index.html`. The Playwright suite starts its own Vite server in mock mode.

## Embedded deployment

The root `npm run dev` builds the embedded frontend when its generated assets are missing. Use `npm run build:frontend` from the root to refresh them after frontend changes. The root production build installs the frontend from its lockfile and builds it in API mode under `public/hearthstone/`. The generated files are ignored by Git.

Next.js continues to serve the API, lease checker, legacy demo report links, and existing comparison links with an `ids` query. The current frontend handles address search, live reports, saved properties, account settings, and the default comparison route.

## Environment

Copy `.env.example` to `.env.local` to customize the defaults. Every `VITE_` value is public and embedded in the client build.

| Variable | Purpose |
| --- | --- |
| `VITE_DATA_PROVIDER` | `mock` by default. Set to `api` to use the existing backend. |
| `VITE_API_BASE_URL` | Required in API mode. Include the backend’s API prefix, for example `/api` for a same-origin deployment. |
| `VITE_MAP_STYLE_URL` | Optional public, CORS-enabled MapLibre style for Map and property reports. Defaults to OpenFreeMap Positron. |
| `HEARTHSTONE_DEV_API_TARGET` | Optional backend origin for the Vite development proxy, for example `http://localhost:3000`. The proxy forwards `/api` and the legacy email callback. Vite handles the browser callback when `flow=browser` is present. |
| `VITE_SUPABASE_URL` | Public URL of the Supabase project shared with the backend. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser-safe publishable API key from that project. |
| `VITE_SUPABASE_ANON_KEY` | Optional legacy public anon-key fallback. |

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

1. Start the existing backend separately. In local development set `VITE_DATA_PROVIDER=api`, `VITE_API_BASE_URL=/api`, and `HEARTHSTONE_DEV_API_TARGET=http://localhost:3000` in the frontend. Restart Vite when configuration changes.
2. In the embedded deployment, Next.js serves the frontend and API on the same origin. For Vite hosted separately, proxy `/api/*` to Next.js and serve `/auth/callback?flow=browser` through the frontend's history fallback. Proxy the unmarked callback too if using legacy cookie sign-in.
3. Private account and saved-apartment requests use the current Supabase bearer token and omit cookies. The backend verifies the token against the same Supabase project and uses it for owner-scoped database access. API mode uses the existing email-link and cookie flow when browser Supabase settings are absent.
4. Optionally set `VITE_MAP_STYLE_URL` to a compatible MapLibre style with public access and provider attribution.

### Basemap service

Both map surfaces use [OpenFreeMap Positron](https://openfreemap.org/quick_start/) by default. The public service allows commercial use and publishes no online request limits or SLA. Keep the map’s OpenMapTiles and OpenStreetMap attribution visible. OpenFreeMap software is MIT-licensed and the [OpenStreetMap data is ODbL](https://www.openstreetmap.org/copyright). The provider’s TileJSON currently serves worldwide vector tiles through zoom 14. MapLibre overzooms those tiles for building-level views. The default provider URL lives in `shared/basemap.ts`.

The Map’s results and boundaries remain available when street tiles fail, and building reports retain a list of located records. A production deployment can use a self-hosted style or another compatible provider through `VITE_MAP_STYLE_URL`. See the [OpenFreeMap service and attribution details](https://openfreemap.org/).

The application calls the existing HTTP contracts through `ApiHousingDataProvider`, `ApiAccountAdapter`, and `ApiSavedAdapter`. It validates JSON responses, converts them to frontend models, and displays HTTP, connection, and malformed-response errors. In-flight reads pass an abort signal.

| Method and path relative to the API base | Used by the frontend |
| --- | --- |
| `GET /address/autocomplete?q=…` | Reads `{ candidates: Identity[] }` for 3–120 characters. |
| `GET /address/resolve?q=…` | Sends the exact selected candidate label and receives a canonical `Identity`. |
| `GET /buildings/:id` | Reads `{ identity, records, coverage, scores, checkedAt, demo }`. The timeline reveals more of the returned records in batches of three. Nearby markers use located records with nearby scope. |
| `POST /compare` | Sends `{ ids, weights? }` for two or three unique IDs. In default mode the server selects the weights. Reads `{ reports, ranked, common, missing }` and displays the supplied values and coverage. |
| `GET /account` | Reads the authenticated email and saved priorities. |
| `PATCH /account` | Saves category weights from 0 to 5 with at least one positive weight. |
| `POST /ai/advice` | Sends a canonical live building ID and the latest question. |
| `GET /saved` | Reads `{ buildings: [{ building_id, … }], comparisons }`. |
| `POST /saved` | Saves a real building or shortlist with `{ kind, ids }`. |
| `DELETE /saved` | Removes a saved building or shortlist with `{ kind, id }`. |

`src/services/api.ts` contains the response schemas and mapping functions. The existing repository’s `docs/API.md` describes the server contract. If that contract evolves, extend the adapter and its fixtures so the pages can continue to use the same domain models.

## Supabase authentication

The frontend has one centralized `@supabase/supabase-js` client in `src/lib/supabase.ts`. Authentication is independent of the housing data provider, so you can sign in while exploring mock reports. Missing configuration produces an explanation on the login and signup pages while public research remains available.

```dotenv
VITE_DATA_PROVIDER=mock
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-public-publishable-key
```

Use the same Supabase project as the backend. Legacy projects can set `VITE_SUPABASE_ANON_KEY` instead. Provider client secrets and service-role keys belong in server or dashboard configuration. The frontend rejects privileged keys.

### Provider dashboard setup

1. In Supabase, open Authentication and the provider configuration. Copy the project's OAuth callback URL, typically `https://your-project-ref.supabase.co/auth/v1/callback`. Use the exact URL from the dashboard, including any configured custom Auth domain.
2. In Google Cloud, configure the OAuth consent screen and a Web application OAuth client. Add the frontend origin to authorized JavaScript origins and the Supabase OAuth callback URL to authorized redirect URIs. Copy the Google client ID and secret into Supabase's Google provider settings and enable the provider. For a Google app in testing, add the intended test users.
3. In GitHub Developer settings, register an OAuth App. Set its homepage to the frontend URL and its authorization callback to the Supabase OAuth callback URL. Copy its client ID and generated client secret into Supabase's GitHub provider settings and enable GitHub.
4. In Supabase Authentication URL configuration, set Site URL to the deployed frontend origin. For a local-only project, use the local frontend origin.
5. Add exact frontend redirect URLs to Supabase's redirect allowlist. Include `http://127.0.0.1:5173/auth/callback?flow=browser`, `http://localhost:5173/auth/callback?flow=browser`, and the production `https://your-frontend.example/auth/callback?flow=browser`. Add an exact callback URL for any additional development port or deployed origin.
6. Set the frontend environment variables and restart Vite. Test with the same hostname, browser, and device for the start and completion of each PKCE flow.
7. Enable Supabase Email authentication and registration if you want email signup links. Configure SMTP and email templates for your deployment and test delivery.

The provider callback goes to Supabase's `/auth/v1/callback`. Supabase then redirects to the frontend's `/auth/callback?flow=browser`. The two URLs have distinct roles. The repository cannot enable providers or configure their secrets in the dashboards.

Google and GitHub create new Supabase users according to the project's registration settings. The existing email-link interface is retained for login and signup. Login links set `shouldCreateUser: false`; signup links allow account creation. The frontend has no password fields.

The client uses `flowType: 'pkce'` and disables automatic URL detection. The callback adapter exchanges each code once, retrieves the user through Supabase, and returns to a validated internal destination. React development remounts share the exchange promise. The SDK handles session persistence, refresh, and cross-tab auth events. Sign-out clears authenticated UI and protected-route access through that same client.

`/account` requires a session. `/saved` requires a session in API mode, and mock saves remain available to anonymous visitors. Home, search, reports, comparisons, and methodology remain public.

Supabase browser sessions are separate from the existing backend's cookie sessions. The API client retrieves the latest SDK token for each private request. Frontend route guards control navigation. The backend remains responsible for JWT verification and resource authorization.

See the official [Google provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [GitHub provider guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-github), and [PKCE guide](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

### Authentication tests

`npm test` covers configuration, provider calls, callback deduplication, redirect validation, auth events, current bearer tokens, and user-scoped mock saves. `npm run test:e2e` starts one unconfigured server and one server with a fake Supabase project. Browser tests intercept Auth endpoints to exercise both providers, email signup and login, refresh persistence, failures, sign-out, protected navigation, and account isolation.

These automated tests use synthetic sessions and mocked Auth responses. Real Google and GitHub redirects require configured providers and live credentials, followed by manual verification. No dashboard setup or real-provider login has been verified as part of this implementation.

## Data and feature boundaries

- **Demo data** uses three fictional buildings, an illustrated map, sample questions, and synthetic comparison scores. Mock saved building IDs use separate versioned storage keys for anonymous visitors and each Supabase user. Anonymous saves stay in their existing key. The demo shortlist and preferences remain device-local. Signed-in API users save buildings and rating priorities to their account.
- **Ratings** support default, category, and subcategory preferences in mock mode. The mock scoring service weights grades shared by the selected properties and uses a subcategory only when each selected property has a score for it. The current backend supports category weights. The adapter mirrors its documented defaults for display and forwards category weights only when the user chooses them. Subcategory weighting needs an expanded backend scoring contract.
- **Report fields** such as overall grades, summaries, proximity, landlord questions, and snapshot-to-snapshot changes need backend values. The current trends endpoint supplies event-month counts. Historical changes stay unavailable until the server can supply a comparison of snapshots. The frontend distinguishes a missing change snapshot from a supplied snapshot with no changes.
- **Assistant** has a typed service boundary and a report panel that passes stable building IDs. In API mode it calls `POST /api/ai/advice` with only the canonical building ID and latest question (up to 2,000 characters). Questions are independent, without conversation memory. The server retrieves the report and handles Gemini retries and labeled fallback summaries. Mock/sample reports remain disabled. `GEMINI_API_KEY` stays in the backend environment; never expose it through a `VITE_` variable.
- **Tooling** runs from this package’s directory. The root Next.js TypeScript and ESLint configurations exclude `frontend/` so each application checks its own source and generated files. Run frontend checks with `npm --prefix frontend run typecheck`, `npm --prefix frontend test`, and `npm --prefix frontend run build` from the repository root. See the [repository architecture](../docs/architecture.md) for application ownership and backend migration planning.


## Report map, imagery, and assistant drawer

Live reports use validated coordinates with the same [basemap service](#basemap-service) as Discover.
Only visible tiles are requested; there is no offline download or prefetch feature.
Map failures leave the issue list available. Missing coordinates produce a clear
placeholder; fictional reports retain their explicitly labeled illustrated map.

Street View works without a key: the user can opt into loading the embedded panorama
(Google's keyless "Share → Embed a map" URL), or open Google Maps at the report coordinates.
On click, `/api/buildings/:id/street-view` moves the point onto the building's own block from
NYC street centerlines (`inkn-q76z`) and faces it toward the building, because lot centers can
otherwise pick up a nearby shop's indoor 360° photo. If that lookup fails, the building point is used.
Optionally set `VITE_GOOGLE_MAPS_EMBED_KEY` to a **browser-visible**, referrer-restricted key
with only Maps Embed API enabled, then rebuild the frontend. The official outdoor panorama then loads automatically for verified building coordinates. Do not reuse a server key or `GEMINI_API_KEY`. The Next.js CSP
allows Maps frames from `https://www.google.com`. Google may show a nearby panorama,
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

## Welcome showcase

The homepage features a verified NYC property on a daily UTC schedule. It combines
cached report ratings with building footprints and roof heights. Selected homepage
sections move subtly into view while keeping text visible. Reduced motion disables
automatic model rotation and scroll motion.

Recent issues now use a bounded, keyboard-scrollable region instead of pagination;
full issue descriptions are headings, with dates presented as secondary metadata.
