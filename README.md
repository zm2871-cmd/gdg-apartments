# NYC Insight

NYC Insight helps NYC renters research building records and compare apartments. The approved React interface is in `frontend/`. The existing Next.js application at the repository root supplies the HTTP API, data adapters, scoring, and private account operations.

The applications have separate npm dependencies, lockfiles, configuration, and environment files. The frontend starts with mock data while the backend is offline.

## Repository layout

```text
repository/
├── frontend/              Approved React, TypeScript, and Vite application
├── src/                   Existing Next.js app, HTTP API, and server logic
├── scripts/               Existing ingestion, source checks, and database checks
├── supabase/migrations/   Existing database schema and access policies
├── tests/                 Existing Next.js and backend tests
├── docs/
│   └── architecture.md    Ownership, data flow, and backend migration plan
├── reference/             Original design and project references
├── public/                Existing Next.js public-assets directory
├── package.json           Existing Next.js/backend commands and dependencies
└── README.md
```

The backend remains at the root during this cleanup because teammates are actively changing these files and their deployment configuration. The coordinated migration described in [the architecture guide](docs/ARCHITECTURE.md) moves that existing application into a sibling `backend/` package after those changes are reconciled.

## Frontend development

Use Node.js 22.13 or later and npm. From the repository root, run the following commands.

```sh
cd frontend
npm ci
npm run dev
```

`npm install` also works for local dependency installation. Open the URL printed by Vite, normally `http://localhost:5173`. Try the fictional address **123 Example Street**. Use the existing `VITE_DATA_PROVIDER=mock` default for development without the backend.

To customize the configuration, copy `frontend/.env.example` to `frontend/.env.local` and edit the local file. Public Supabase settings enable authentication independently of the housing data provider.

```dotenv
VITE_DATA_PROVIDER=mock
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-public-publishable-key
```

The [frontend README](frontend/README.md) covers OAuth provider setup, callback URLs, account sessions, mock saves, and production hosting.

## Existing backend development

Run these commands from the repository root in a separate terminal.

```sh
npm ci
cp .env.example .env.local
npm run dev -- --port 3000
```

Edit the root `.env.local` with the backend's own configuration. Demo reports such as `http://localhost:3000/building/demo-1` work without database credentials when demo mode is enabled. Live address lookup requires the official NYC services. Durable reports and private resources require Supabase.

| Backend setting | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Existing Supabase project and public client key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side persistence and privileged operations |
| `NEXT_PUBLIC_SITE_URL` | Existing Next.js origin and cookie-auth redirect configuration |
| `NYC_SOCRATA_APP_TOKEN` | Optional server-side NYC Open Data application token |
| `CRON_SECRET` | Authenticates scheduled ingestion and cleanup |
| `GEMINI_API_KEY` | Optional server-side Gemini building advice |
| `NEXT_PUBLIC_MAP_STYLE_URL` | Optional public map style for the existing Next.js UI |
| `DEMO_MODE` | Set to `false` to disable the existing synthetic reports |
| `MAX_LEASE_PDF_MB`, `MAX_LEASE_PDF_PAGES` | Existing lease-upload limits |

Root and frontend environment files are loaded by their respective applications. Values prefixed with `VITE_` or `NEXT_PUBLIC_` are public. Keep provider secrets and service-role keys in server or provider configuration.

`supabase/migrations/` belongs to the existing backend schema. Database deployment, `npm run db:migrate`, and `npm run test:rls` need the backend maintainer's configured project. The RLS script creates and removes temporary users and is intended for an isolated test project.

## Connect the applications

For local API development, use these settings in `frontend/.env.local`, start the backend on port 3000, and restart Vite.

```dotenv
VITE_DATA_PROVIDER=api
VITE_API_BASE_URL=/api
NYC_INSIGHT_DEV_API_TARGET=http://localhost:3000
```

The Vite proxy forwards `/api` and the legacy email callback to the backend. Frontend response schemas and adapters in `frontend/src/services/` map API responses into frontend models. The [API reference](docs/API.md) describes the existing endpoints.

Google, GitHub, and email links can sign users in through the browser's Supabase client. The browser handles `/auth/callback?flow=browser`. The account and saved-building APIs verify the access token against the shared Supabase project and apply that user's database permissions. API mode without browser Supabase settings uses the existing email-link and cookie flow.

For independent deployment, build `frontend/` and serve its `dist/` directory with a history fallback to `index.html`. Route `/api/*` to the backend and keep the frontend callback with the frontend. Alternatively, a separate API origin requires backend CORS configuration. The existing backend uses the root Next.js build, `vercel.json`, and scheduled API routes.

The root `npm run build` embeds the Vite application in `public/nyc-insight/`, which Next.js serves on the same origin as the API. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the frontend build environment and allow the browser callback URL in Supabase to enable OAuth.

## Build and verify

Run each application's commands from its package directory. From the repository root, the following equivalents are available.

| Check | Frontend | Existing Next.js/backend |
| --- | --- | --- |
| TypeScript | `npm --prefix frontend run typecheck` | `npm run typecheck` |
| Unit tests | `npm --prefix frontend test` | `npm test` |
| Production build | `npm --prefix frontend run build` | `npm run build` |
| Browser tests | `npm --prefix frontend run test:e2e` | `npm run test:e2e` |
| Existing lint rules | See the frontend's own configured checks above | `npm run lint` |

Install Chromium with `npm exec --prefix frontend -- playwright install chromium` for frontend browser tests. The frontend suite starts isolated servers with blank or fake Supabase configuration and intercepts Auth responses. It exercises mock mode and OAuth lifecycle behavior. Live provider login, database policies, NYC availability, and production deployment require separate configured verification.

## Where to make changes

- Change approved UI, responsive styling, browser authentication, and API adapters in `frontend/`.
- Coordinate backend changes in `src/app/api/`, `src/lib/`, `src/proxy.ts`, `scripts/`, and `supabase/` with their maintainers. The existing Next.js UI still shares these modules.
- Use `docs/` for current integration and ownership information. Preserve `reference/` as source material.

The root TypeScript and ESLint checks exclude the independent frontend package. Run its checks separately. Generated dependencies, builds, local environments, and test output are ignored by Git.


## Guest access, discovery and account setup

The embedded NYC Insight frontend opens at the normal Next.js origin. Guests can search addresses, read reports, access the assistant, compare, and browse Map and Discover. The Saved page explains the verified-account requirement. Discovery priorities are kept on the device when browser storage is available. An account can import those priorities by consent.

Before enabling live production requests, apply the repository migrations in order, including the service budget, verified preference and discovery cache migrations added on December 3, 2026. Configure the Supabase URL, public key, server service-role key and a stable random `RATE_LIMIT_HASH_SECRET` of at least 32 characters. Production keeps expensive requests gated when the shared quota store is unavailable. Configure a unique `RATE_LIMIT_NAMESPACE` per environment. Vercel uses its trusted client-IP header. Set `RATE_LIMIT_TRUSTED_IP_HEADER` for another deployment only if its ingress overwrites the selected header.

If live Map or sign-in returns HTTP 503 with `RATE_LIMIT_UNAVAILABLE`, verify the Production environment variables in Vercel and that the linked Supabase project has the `202612030001_service_budgets.sql` migration, including the `reserve_service_budget` RPC for the service role. Confirm the trusted IP header configuration, then redeploy if environment settings changed. A `Retry-After` header on this 503 describes an outage. Actual rate limits return HTTP 429. Test with a single guest Map request and a sign-in attempt from an authorized test account.

In [Supabase Auth settings](https://supabase.com/docs/guides/auth/passwords), enable email/password and email confirmation, set the minimum password length to eight, and disable anonymous sign-in. Signup and password reset require an uppercase letter, a lowercase letter, and a punctuation character. Keep the provider settings compatible with this policy. The signup screen accepts the default confirmation link if it is opened in the browser that requested it. Use the confirmation URL in the password recovery template so PKCE can complete in the requesting browser. Supabase's default mail service is limited to project organization members. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and a verified sender domain to send signup and recovery email to other addresses.

Set `NEXT_PUBLIC_SITE_URL` and allow the same-origin `/auth/callback` destination, including its safe `next` query. Configure [Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) with the callback URI supplied by Supabase. The app uses managed Supabase identity linking. The standalone frontend can still use its explicitly configured browser auth adapter. The embedded app uses secure server cookies.

### Verify Google sign-in on an isolated project

1. In Google Cloud, configure the OAuth consent screen and create a Web application client. Add the app origin under Authorized JavaScript origins. Add the exact Supabase callback shown in the Google provider settings under Authorized redirect URIs. If the consent screen is in testing, add the test accounts there.
2. Enable Google in Supabase Auth and enter the Google client ID and secret in the dashboard. Set the app Site URL and allow its `/auth/callback` route in [Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls). The embedded app returns through that route with `next` and the standalone browser client uses `?flow=browser`. Configure the app using `.env.example` as the reference. Keep client secrets in the provider dashboard or your secret store.
3. In a private browser session, visit an individual building report, select **Save**, then **Continue with Google**. Use an authorized test account. Verify return to the same report, one saved building, and a session that survives refresh. Repeat through **Sign Up** and **Log In**. From `/discover#preferences`, customize priorities as a guest and verify the account transfer prompt after sign-in.

The local browser suite covers the OAuth redirect, browser PKCE exchange fixtures, guest preference preservation, and pending save replay. A real provider check requires the dashboard configuration above.

### Refresh homepage featured properties

Run `npm exec -- tsx scripts/refresh-featured.ts` locally and review `shared/featured-properties.json` before releasing a refresh. The script matches curated addresses through NYC Planning GeoSearch, verifies city building footprints by BIN and base or MapPLUTO lot, and scores the public records with the existing discovery model. The homepage displays the snapshot date, available observations, match confidence, and source coverage. A failed refresh retains the last valid snapshot for that address. Opening the full report uses the regular on-demand report cache and its existing rate limits.

The lazy canvas renderer uses matched footprint outlines and roof height. It presents an exterior massing model and omits façade details. A missing reliable footprint uses a labeled illustration. Homepage transitions and rotation make no source requests.

Keep Supabase Auth CAPTCHA protection disabled for this deployment. Application quotas remain enabled at the origin.

Service windows and caps use `RATE_LIMIT_<SERVICE>_WINDOW`, `_GUEST`, `_MEMBER`, and `_GLOBAL`, with the service name in uppercase and underscores. The defaults are 30/60 autocomplete requests per minute, 60/120 cached reports, 10/20 uncached reports, 60/120 map loads, 10/30 quick discovery requests per hour, 3/10 comprehensive requests per hour, 1/2 concurrent discovery searches, and 10/30 assistant messages per hour. Infra budgets cover model and NYC-source work before it starts.

## NYC Insight branding rollout

`shared/brand.ts` supplies the product name, tagline, and metadata. The existing project slug, deployed hostname, rate-limit namespace, authentication callback paths, account assertion header, and persisted browser keys remain compatible with installed sessions. Vite accepts the previous environment variable names during rollout. Scoring caches deliberately move to the current version.

In Supabase Auth, update sender display text and active email subjects and bodies to **NYC Insight**. Suggested confirmation subject is **Confirm your NYC Insight account**. For a code-based confirmation template, use `<p>Your NYC Insight confirmation code is <strong>{{ .Token }}</strong>.</p>`. Keep `{{ .ConfirmationURL }}` where the active flow requires a link, including password recovery. See the [Supabase template variables](https://supabase.com/docs/guides/auth/auth-email-templates).

In the Google Cloud OAuth consent settings, update the public app name and logo. Review any public Vercel project name, deployment domain, and separately managed social preview settings that users can see. If a hostname changes, update the configured Supabase Site URL, redirect allowlist, OAuth authorized origins, SMTP links, and Vercel domain together. Hosted branding changes require dashboard access and an authorized rollout.
