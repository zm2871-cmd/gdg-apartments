# Shortlist Advisor deployment preparation

Prepared December 6, 2026; reconciled for integration of `a0b7270` and `97b101f`. **Preparation only — not deployed or approved for launch.**

This is the ADVISOR-10 runbook from [SPEC.md](https://github.com/zm2871-cmd/gdg-apartments/blob/0f57750d2f8d0ac10de3403edb9990eaae1465a1/docs/shortlist-advisor/SPEC.md) and [TICKETS.md](https://github.com/zm2871-cmd/gdg-apartments/blob/0f57750d2f8d0ac10de3403edb9990eaae1465a1/docs/shortlist-advisor/TICKETS.md), pinned to PR #27. It describes future operator actions; none of the migration, cloud-configuration, deployment or live-smoke steps below have been executed for this preparation.

See [INTEGRATION.md](INTEGRATION.md) for the current integration changes and checks. Prior feature-only live results below remain historical; no new live calls were made.

## Release evidence and remaining approvals

- Ticket 09: `5838aff`, server-owned facts and deterministic rendering, cache `shortlist-v4`. All five verified real-data cases passed in AI mode, five attempts total, no retries/fallbacks. See [REVIEW.md](REVIEW.md) and [LIVE_VALIDATION_V4.json](LIVE_VALIDATION_V4.json).
- Ticket 08 drawer follow-up: `23d317c`, separate local commit. Keyboard access, focus restoration, reduced motion, loading, cancellation, mobile/desktop layout and unchanged v4 response compatibility were checked without new Gemini calls.
- Last full regression: 159 backend unit, 36 frontend unit, 28 frontend browser and 9 root browser tests passed; TypeScript and production build passed. Existing lint warning: unused `_checkedAt` in `building-summary.ts`; existing large map-bundle warning. Subsequent drawer review passed 10 repository browser checks and five temporary focused checks.
- No production dependency or configuration below is marked verified merely because local tests passed. No live-site availability audit was performed during this preparation.

| Gate | Owner | Current status / required evidence |
|---|---|---|
| Ticket 09 response review | Emily and Cindy | **Both sign-offs pending in REVIEW.md.** Local automated/live passes do not substitute for reviewer approval. |
| Real reports open on the live site | Cindy | **Unverified.** Confirm the historical `/api/address/resolve` 503 issue is resolved and record a production report URL. |
| Signed-out comparison works | Joseph | **Unverified.** Confirm a signed-out renter can resolve and compare two real buildings. Record release/check evidence. |
| Gemini spending and removal of the former AI lock approved | Cindy | **Pending explicit launch approval.** Prior authorization for bounded local validation is not production-spending approval. |
| Google project billing alert | Cindy + designated billing administrator (assign) | **Not configured/verified here.** Supply project, monthly amount, alert recipients and evidence below. |
| Quota migration review and scheduling | Cindy + designated Supabase release operator (assign) | **Not applied by this work.** Verify target environment, migration history, privileges and UTC behavior before rollout. |
| Data concerns and interpretation limits accepted | Cindy | Rodent normalization issue and the intentional non-residential denominator control remain for review. Prior offline sensitivity checks did not change the five reviewed rankings. Templates are deliberately conservative; long exclusion disclosures need reviewer acceptance. |
| Hosted smoke and release execution | Emily + designated Vercel release operator (assign) | **Not executed.** Needs approval, target URLs, credentials and a separately agreed live-call budget. Record signed-in/out, fallback and limit results. |

ADVISOR-10 remains incomplete until the gates are satisfied, the feature works on [the live site](https://gdg-apartments.vercel.app), and the deployment documentation is merged through the normal process. This local preparation neither merges nor authorizes those actions.

## Configuration requirements

The deployed application is the root Next.js app plus its embedded Vite frontend. Do not deploy `frontend/` alone for live AI: it needs the Next.js API and cookie/session refresh proxy.

| Setting | Location / exposure | Required behavior |
|---|---|---|
| `GEMINI_API_KEY` | Root server environment; secret | Existing shared Gemini key for shortlist, Report Assistant and At a Glance. Never prefix with `VITE_` or `NEXT_PUBLIC_`, place in a browser bundle, or paste into a runbook/log. Key-owning project must permit `gemini-3.5-flash-lite`. |
| `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Root environment; public project settings | Same intended project for auth cookies and the authenticated quota RPC. Verify Supabase site URL/redirect allowlist for each approved preview and production origin. Missing auth configuration must not be used to validate signed-in quota behavior. |
| `SUPABASE_SERVICE_ROLE_KEY` | Root server environment; secret | Existing server-side report/identity persistence. Needed for reliable canonical-building lookups across server instances; never expose it to the frontend. |
| `NEXT_PUBLIC_SITE_URL` | Root environment; public URL | Exact deployed origin for the target environment, not localhost. Review alongside same-origin `guard()` and auth redirects. Main’s origin guard uses this configured origin when present and rejects cross-site requests; a wrong preview origin can therefore block same-host browser calls. |
| `NYC_SOCRATA_APP_TOKEN` | Root server environment; optional secret | Existing NYC data access token where available; verify official-source coverage and reliability rather than treating failed feeds as zero records. |
| `VITE_DATA_PROVIDER=api`, `VITE_API_BASE_URL=/api` | Embedded frontend build settings | Already set explicitly by root `npm run build:frontend`; no new production variables are required for them. Standalone mock mode is for sample-only review. |
| `HEARTHSTONE_EMBEDDED_BUILD=1` | Embedded frontend build | Already set by the build script; writes ignored generated files to `public/hearthstone/`. |
| Runtime and function duration | Existing route exports | `/api/ai/shortlist` uses Node.js, `maxDuration=60`; two provider attempts each have a 20-second timeout. Confirm the target Vercel function permits the duration; report loading also uses time. No extra `vercel.json` function override is needed. |

Build from the repository root using `npm ci` and `npm run build`; start the built app with `npm start` for local production checks. The root build installs frontend dependencies and embeds API-mode assets. Keep `next.config.ts` rewrites and `src/proxy.ts` matching `/api/ai/shortlist` intact. Use the repository's Node engine requirement (`>=22.13.0`) and a supported Vercel Node runtime.

There is no shortlist-specific feature flag or model environment override. The daily RPC limit lives in `src/app/api/ai/shortlist/route.ts`; shared policy limits follow main’s standard `RATE_LIMIT_SHORTLIST_*` overrides. Model/cache settings live in `src/lib/shortlist-advice.ts`. Do not invent other overrides.


### Main integration configuration and migration prerequisites

Preserve main’s browser `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or legacy anon fallback) with the same project as the backend. Browser Bearer requests omit cookies; legacy cookie callers retain main’s secure cookie options. The shortlist proxy matcher supplements main’s lease-only matcher without restoring obsolete account routes.

Production also requires the existing `RATE_LIMIT_HASH_SECRET`, namespace, trusted platform IP-header configuration, server service-role credentials, `VITE_TURNSTILE_SITE_KEY`/server Turnstile settings and allowed hostnames. Shared controls fail closed when protection storage/configuration is unavailable. Never set demo-only/local fallback options to bypass live protection. Optional policy overrides follow main’s `RATE_LIMIT_SHORTLIST_GUEST`, `_MEMBER`, `_WINDOW`, `_GLOBAL` convention; defaults are 5/10/3600 seconds, with existing network/global multipliers. Keep the UTC-day RPC at ten. Policy overrides and infrastructure cost changes require team approval before launch.

Review main’s `202612030001_service_budgets.sql`, `202612030002_verified_preferences.sql`, and `202612030003_discovery_cache.sql` together with `202612040001_shortlist_ai_quota.sql`. These are expected release dependencies, not permission to apply all pending SQL blindly. Verify remote history and target environment first; no migration was applied or history queried during integration. Request-protection RPC privileges and verified-owner RLS must remain intact. The shortlist quota function/table are not replacements for the shared service-budget tables/RPCs.

Historical v4 live results in REVIEW.md validate the completed feature’s factual adapter, not hosted integrated auth/security. Integration uses mocked regressions only; a new hosted acceptance check and both reviewer sign-offs remain pending. Joseph and Cindy must reconfirm their gates against the integrated candidate, even though main contains signed-out comparison and report improvements.

## Actual quota and cache settings

| Control | Implemented setting / operational meaning |
|---|---|
| Signed in | Explicit Bearer/account headers or Supabase auth cookies must pass `requireRateAccount`; the verified user’s client invokes `consume_ai_quota({daily_limit:10})`. UTC-day atomic quota remains authoritative, with an additional shared `shortlist` member ceiling of 10/hour. Invalid explicit credentials are not downgraded to guests. |
| Signed out | Dedicated `shortlist` shared policy: 5/hour/visitor, using main’s signed visitor cookie and trusted normalized network fallback. Shared-network/global controls also apply; database-backed in production. The existing adaptive challenge threshold is 5, clamped below the hard cap by main’s policy code. |
| Request/report guard | Main’s same-origin and 4 KiB JSON checks plus `getProtectedReports` entry/cached/uncached budgets. Protected loading and identity verification apply even to local model-cache hits. No generic 40/minute path guard remains. |
| Reservations vs provider attempts | A retry shares its original reservation. Ten signed-in reservations may result in up to 20 provider attempts; five anonymous reservations may result in up to ten. A generation that attempts the provider and ends in fallback still consumes its reservation; no refund logic exists. |
| Free paths | No-key fallback, model-cache hits and same-process followers skip generation budgets and daily reservations. Identity/report protection still runs and may charge resource budgets or deny the request. Frontend sample examples never hit the API. |
| Quota errors | UTC-day denial retains the shortlist tomorrow message and fixed `Retry-After:86400`. Shared visitor/network/global denials use main’s structured RATE_LIMIT and actual positive Retry-After (not a misleading fixed hourly message). CAPTCHA_REQUIRED/INVALID actions and limiter-unavailable 503s propagate without AI fallback. |
| Shared usage table | `ai_usage` is per authenticated owner, not a separate shortlist ledger. Any other callers of `consume_ai_quota` share its count. The migration preserves default five for existing callers. Existing Report Assistant/summary routes do not adopt the shortlist quota in this change. |
| Cache | `shortlist-v4`, SHA-256 key over version/model, canonical order, report fingerprints, scoring output, weights and situation. Situation is transient input to hashing/generation, not retained in keys/logs/output. Max 500 entries per process; AI 24h, fallback 60s. Changed data/scoring/weights/situation invalidates reuse; check timestamps alone do not. |
| Concurrency and hosting | Response cache and pending-generation deduplication remain process-local; shared request/generation budgets use main’s distributed store in production. Before generation, shared policy reserves cost 30 (main’s existing advisor convention), then the UTC-day RPC reserves one slot. Daily rejection may consume shared request allowance; shared rejection cannot consume a daily slot. Browser responses remain no-store. |

## Quota migration instructions — future authorized operator only

**Important correction to draft SPEC §9:** the initial `consume_ai_quota` implementation clamps `daily_limit` to five even when passed ten. The local Ticket 06 migration, [`202612040001_shortlist_ai_quota.sql`](../../supabase/migrations/202612040001_shortlist_ai_quota.sql), is required for the implemented ten-per-day signed-in behavior. This work has not applied it or inspected shared migration history.

The migration replaces one function, raises the maximum to ten, retains default five, UTC counting, owner-bound `auth.uid()`, transaction advisory locking and SECURITY DEFINER/search-path controls. It preserves existing usage rows, does not create a summary cache table, revokes PUBLIC/anon execution and grants only authenticated execution. There are no situation-note columns or new situation persistence.

Future release procedure:

1. Obtain Cindy's review and identify the responsible database operator. Confirm preview/staging versus production project IDs, backup/recovery procedure and the approved release window. Verify existing initial and normalized-column migrations are in history; do not blindly replay them.
2. Review the entire pending migration plan, not only this file. With the team's approved Supabase CLI version and target selection, an operator can use `supabase migration list` and `supabase db push --dry-run --remote` to inspect history/plan. Consult that version's `--help`; confirm the linked remote explicitly. These commands have **not** been run here.
3. Stop if the plan includes unrelated migrations, seed changes, a wrong environment or schema drift. Do not use `db reset`, `--include-all`, `--include-seed`, or the repository's broad `npm run db:migrate` as an unchecked shortcut. The latter wraps `npx supabase db push` and is not scoped to this function.
4. After separate authorization, apply only the reviewed plan through the team's normal release process (for a verified remote plan, `supabase db push --remote`). Apply to an isolated staging database first, then schedule production. No command in this document is approval to apply it.
5. Verify function definition and privileges without exposing credentials. Test unauthenticated denial, ten permitted signed-in reservations followed by denial, UTC rollover, concurrent atomic enforcement, and default-five compatibility on an isolated staging user/database. These checks insert usage rows; never erase real usage or fabricate building data to make tests pass. Prefer mocks until staging execution is approved.
6. Record migration ID, environment, operator, timestamp and evidence in the checklist. Deploying application code without this migration can silently enforce five signed-in generations instead of the documented ten. Confirm this prerequisite before enabling hosted smoke tests.

Rollback: preserve `ai_usage` and RLS. Prefer reverting the app release. Only an authorized database operator should restore the previous function definition if required; its five-per-day cap changes observable quota behavior. Do not drop the usage table/function or reset the database. No database rollback has been performed here.

## Billing alert preparation — not configured

The billing administrator must identify the Google Cloud project that owns the Gemini key, select an **alerts-only budget** scoped to that project, and configure an approved monthly amount and recipients. Proposed actual-spend thresholds are 50%, 80%, 100%, with a forecast alert if the team wants one; Cindy must approve the amount and thresholds rather than treating these examples as configured policy.

Record the project ID and budget name, owner, approved amount/currency, thresholds, notification recipients and confirmation evidence. Include other AI features sharing this project/key when evaluating spend. An alerts-only budget sends notifications; **it does not automatically cap spending or stop Gemini calls**. Assign someone to respond to alerts and a separately authorized mitigation procedure.

| Item | Value |
|---|---|
| Project / billing administrator | PENDING |
| Approved monthly amount / currency | PENDING — Cindy approval required |
| Budget name / thresholds / recipients | PENDING |
| Configuration evidence / verification date | PENDING |
| Alert responder / escalation contact | PENDING |

See [Google's alerts-only budget instructions](https://docs.cloud.google.com/billing/docs/how-to/budgets). Do not claim a billing alert exists until the designated administrator verifies it.

## Hosted validation and launch checklist

All hosted steps are **pending**, not authorized/executed by this preparation. Use the same release candidate and approved isolated preview/staging environment first. Agree a finite live-call budget before testing: report loads can automatically request At a Glance summaries, while shortlist generations can retry. Do not exhaust production quotas to test the limit UI; use mocks or approved isolated staging users and account for each generation/attempt.

- [ ] Emily and Cindy sign [REVIEW.md](REVIEW.md), including the v4 constrained-personalization tradeoff and the two flagged data issues.
- [ ] Cindy confirms real production reports resolve/open; Joseph confirms signed-out compare. Record URLs, release identifiers and dates.
- [ ] Cindy explicitly approves production Gemini spending and retirement of the former AI lock.
- [ ] Billing administrator configures/verifies the project alert and response ownership above.
- [ ] Database operator reviews and applies the quota migration to approved environments; capture function/privilege and quota evidence. **Pending, not applied here.**
- [ ] Vercel operator verifies root build, server secrets, correct Supabase project, site/auth callback origins, Node runtime and function duration. No Gemini/service-role secret is present in generated assets.
- [ ] Confirm the release includes Ticket 09 `5838aff` and drawer follow-up `23d317c`, plus the reviewed deployment documentation. Record the actual candidate SHA; no push/merge is performed here.
- [ ] On an approved hosted preview, signed out: resolve two distinct real canonical IDs, compare, open **Shortlist assistant**, request one answer. Verify AI mode, exact order, factual units/scopes, exclusions, readable scrolling and safe personalization.
- [ ] Signed in on preview: confirm session refresh on `/api/ai/shortlist`, current priority weights and user-bound quota reservation. Cache hits/deduplicated requests should not consume another reservation. Do not use the service-role client as a substitute for user authorization.
- [ ] Preview-only fallback exercise: create an approved preview configuration without `GEMINI_API_KEY` and restart/redeploy that preview. Confirm `mode: fallback`, null fits and the fallback label. This key is shared: Report Assistant and At a Glance also fall back in that preview. Do not remove the production key. There is no shortlist-only switch today.
- [ ] Verify daily/hourly quota messages and 429 retry hints using mocked tests or an explicitly approved staging quota exercise. Verify shared visitor/network/global protection errors and CAPTCHA retry actions separately. Do not assume a provider 429 behaves like a user-quota 429: provider retry exhaustion yields fallback.
- [ ] Sample-only comparison still shows **Example — not AI-generated** and makes no Gemini request. Invalid/mixed/sample API IDs are rejected. Verify UI cancellation on input changes/navigation, fallback without fit badges, and no stale result after changing inputs.
- [ ] Verify tied and insufficient-evidence responses name no overall pick and use equal fits. Reconfirm server factual explanations exclude close/zero-weight categories and unsupported absolute severity.
- [ ] Smoke Report Assistant and At a Glance with separately approved calls; their mocked regressions pass, but the earlier post-shared-rules manual check is not independently signed off in this runbook.
- [ ] Review logs/telemetry: no situation text, prompts, provider outputs or credentials. Application errors contain only attempt/status. Do not enable request-body capture for this endpoint in observability tooling.
- [ ] Record hosted results, remaining limits and final release approval. Only then request/authorize deployment/promotion and merge through the team's process. Repeat the approved signed-in/out checks on the live site after actual release.

## Safe local verification

These were run with mocked providers and no migrations/live calls during preparation:

```sh
GEMINI_API_KEY= npm test -- tests/unit/shortlist-route.test.ts tests/unit/shortlist-generation.test.ts tests/unit/shortlist-advice.test.ts tests/unit/shortlist-context.test.ts tests/unit/ai-rules.test.ts
npm run typecheck
npm --prefix frontend run typecheck
```

See the last full-regression record in REVIEW.md for browser/build coverage; documentation-only preparation does not replace hosted acceptance. Integrated regression results are recorded in INTEGRATION.md; prior feature-only validation is historical. No SQL execution or Supabase linking command is required for these local checks.

## Platform references

- [Vercel function duration configuration](https://vercel.com/docs/functions/configuring-functions/duration): verify the actual deployment settings and plan rather than relying on an assumed default.
- [Supabase local/hosted command targeting and dry runs](https://supabase.com/docs/guides/local-development/local-and-hosted-projects): target selection and approved CLI version must be checked before remote actions.
- [Google Cloud alerts-only budgets](https://docs.cloud.google.com/billing/docs/how-to/budgets): notifications are distinct from spend enforcement.
