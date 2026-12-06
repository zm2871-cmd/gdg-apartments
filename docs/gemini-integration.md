# Gemini building advice

The main app was copied from the locally available `origin/main` snapshot (033e511) into `ai-integration` without merging, staging, committing, or pushing. The original `prototype/` experiment was later removed during repository cleanup; the integrated implementation described here remains in the root application.

## Data and behavior

Canonical live `/building/nyc-…` URLs render the embedded frontend report and its `AssistantPanel`; legacy `demo-…` URLs retain main’s Next.js synthetic-report view. POST `/api/ai/advice` accepts `{buildingId, question}` and calls the existing server-side `getReport()`. The route uses main’s protected report-loading wrapper around the Supabase `buildings.identity` / `buildings.report`, in-memory cache and official NYC adapters; no schema changes or client-provided report facts are used.

The Gemini context includes identity, record counts, source coverage, and up to 150 building/tax-lot records plus bounded nearby examples and type summaries. It explicitly reports omitted building records. Counts are not all complaint counts: each evidence record retains its kind and geographic scope. No rent or neighborhood is inferred. Synthetic demo reports are rejected.

The prototype's Hearthstone Hub instructions, model (`gemini-3.5-flash-lite`), two attempts, and 429/503 retry behavior are reused. Each provider request has a 20-second timeout. Missing credentials, empty output, or exhausted/failed attempts produce a labeled deterministic summary from the report. This summary does not purport to answer the user's question. The unused legacy `/api/advisor` comparison endpoint has been removed. The comparison page continues to use deterministic ranking; the Shortlist Advisor explains that ranking through its own endpoint, separately from these report features.

`GEMINI_API_KEY` is read only in a `server-only` module. No provider errors or credentials are returned to the client. The route reuses existing origin protection, rate limiting and no-store responses. It is public like the building report; account and saved-building authorization are unchanged.

## Files specific to this integration

- `src/app/api/ai/advice/route.ts`: request validation and report lookup.
- `src/lib/building-advice.ts`: Gemini invocation, context and fallback.
- `frontend/src/components/AssistantPanel.tsx` and `frontend/src/pages/BuildingReportPage.tsx`: current report drawer, loading/error states and safe Markdown rendering.
- `frontend/src/services/api.ts`: current API client, verified optional shortlist authentication, challenge retries and validated responses.
- `frontend/src/styles/report.css`: scoped report/drawer styling. Legacy Next.js synthetic-report components remain for `demo-…` routes.
- `package.json` / `package-lock.json`: Gemini and Markdown dependencies.
- `.env.example`: configuration placeholders, no secrets.
- `tests/unit/building-advice.test.ts`: isolated report and provider mocks.

## Manual testing

1. Run `npm install` in the repository root. Copy `.env.example` to `.env.local` and configure the existing Supabase settings. Add `GEMINI_API_KEY` only to the root `.env.local` (or server deployment environment).
2. Run `npm run dev` from the root. If port 3000 is occupied, use `npm run dev -- --port 3100`.
3. Search for a real NYC address, open its building report, and open **Report assistant** and ask a question. Confirm headings, bold labels and lists render correctly and specific claims correspond to report evidence. Reports may have incomplete coverage; that must not be interpreted as absence of problems.
4. Remove `GEMINI_API_KEY` and restart. Ask again and confirm the labeled records summary appears. Provider failure also takes this path.
5. Open `/building/demo-1`: the AI form must be absent. Direct API requests for demo IDs must return 400; unknown IDs return 404; blank questions return 400.
6. Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.

A successful build and mocked tests do not establish that a deployment's Gemini credentials/model access, Supabase credentials, or upstream NYC services are available. No live Gemini request is needed for the automated tests.

## Response style

Gemini is instructed to answer the actual question in its first one or two sentences, then provide only relevant evidence in plain language. Most answers target 60–100 words, with shorter answers for simple questions and room for complex ones. Ordinary answers avoid headings, IDs, repetitive disclaimers and record inventories. Technical identifiers remain available when specifically requested. Dates and plain-language sources help renters verify claims in the report. Accuracy, evidence scope and relevant coverage caveats take precedence over brevity. These are model instructions, not a hard word cutoff; no generated response is truncated.

The non-AI fallback is also shorter: it omits zero-count categories and the technical source-status inventory, explains coverage limits once, and directs the renter to the existing report for details.

### At a glance summaries

`POST /api/ai/summary` accepts only `{ "buildingId": "nyc-…" }`. It loads the canonical server report, rejects samples, and uses the same server-only `GEMINI_API_KEY`, model, bounded report context, and request guard as the assistant. The assistant endpoint and its conversation UI are unchanged. Summary output is plain text, rendered as text rather than HTML.

Summaries use a bounded, in-process cache (500 entries): successful results last 24 hours, deterministic fallbacks one minute. A hash of identity, records, and coverage invalidates changed data; check timestamps alone do not. Concurrent requests for identical data share one model call. Cache entries disappear on restart and are not shared across server instances. No database migration or extra credentials are required. Persistent cross-instance caching would need a dedicated database table or shared cache.

The prompt requires supported strengths/concerns, exact scoped counts, and coverage caveats; it prohibits invented conditions or repairs. Summaries remain AI-generated and require verification. Missing credentials, empty reports, invalid model responses, and provider failures produce a labeled records-only fallback. Transport errors show a retry action; samples retain their existing sample summary without AI calls.


## Ask Hearthstone about a shortlist

`POST /api/ai/shortlist` accepts 2–3 unique canonical `nyc-` building IDs, optional five-category weights (0–5), and an optional trimmed situation (1–300 characters). It rejects sample/mixed IDs and client-supplied ranking fields. The server reloads reports and recomputes the ranking. The existing compare drawer presents AI, labeled fallback and sample-example states without changing Report Assistant or At a Glance routes.

The `shortlist-v4` adapter builds a server-owned fact catalog. Gemini returns validated building fits, fact references and approved interpretation keys; the server renders the summary, weighted metric descriptions, exclusions and guidance. Non-contributing categories cannot be ranking facts, raw counts are not weighted burden, and no absolute severity benchmark is invented. Tied/insufficient results name no overall pick and require equal fits. The public response remains `{mode, status, rankedIds, summary, buildings, watchOuts, dataGaps, checkedAt}`; fallback fits are null. API responses are no-store. Situation notes are not saved or logged.

Configuration reuses the server-only `GEMINI_API_KEY` and existing Supabase environment. The model is `gemini-3.5-flash-lite`; each call times out after 20 seconds, with at most two attempts and a one-second delay on 429/503. Invalid selections/order also retry once. Missing key or exhausted/failed generation returns deterministic factual output. Explicit authentication errors retain main’s verified-account handling; quota/protection outages fail closed before model generation; user quota rejection returns 429.

Cost controls: verified signed-in users reserve up to **10 uncached generations/day (UTC)** through their authenticated `consume_ai_quota` client. The dedicated shared `shortlist` budget defaults to **5/hour/visitor** and **10/hour/member**, plus shared-network/global controls and the existing advisor cost of 30 infrastructure units per generation. The member hourly ceiling is an additional guard; it does not replace the UTC-day quota. Production budgets are database-backed; only unconfigured local development uses process-local counters. Guest identity follows main's signed visitor-cookie/trusted-network rules, not arbitrary forwarded IP headers. Adaptive guest challenges use main's challenge flow.

The frontend forwards optional Bearer authentication and binds signed-in requests to the displayed account; cookie callers remain supported. Invalid/unverified explicit credentials never become anonymous shortlist requests. The server uses `getProtectedReports`, bounded JSON parsing and main's origin protection. UI reranking and server recomputation use the same explicit displayed weights. Main's security response codes/actions/Retry-After survive the API adapter.

Shared generation budgets run before the daily reservation, only for uncached leaders. Shared denials/challenges cannot consume the UTC-day slot or start Gemini; a daily denial can still consume shared request/compute allowance. Retries share the reservation. Report-loading and identity-check protection remains applicable to cache hits, no-key fallbacks and deduplicated followers. There is no longer a generic 40/minute guard on this route. Provider errors still fall back; security/protection errors fail closed. The in-process 500-entry `shortlist-v4` response cache remains AI 24h / fallback 60s and is not shared across instances.

**Migration prerequisite:** draft PR #27 said the existing RPC needed no migration, but its original implementation clamps the limit at five. `supabase/migrations/202612040001_shortlist_ai_quota.sql` raises the cap to ten while preserving default five, locking, UTC counting and authenticated-only execution. It must be reviewed and applied by the database operator before hosted signed-in acceptance; it has not been applied by this work.

For a no-Gemini UI preview, run `VITE_DATA_PROVIDER=mock npm --prefix frontend run dev`, open `/compare`, choose **Compare two sample buildings**, open **Shortlist assistant**, then ask about the shortlist. Samples use a handwritten **Example — not AI-generated** response. For automated request/response, abort, quota, cache and generation checks, run the targeted mocked commands in the [deployment runbook](shortlist-advisor/DEPLOYMENT.md#safe-local-verification). Real API testing requires approved credentials, resolved canonical building IDs and an explicit call budget; simply opening real reports may also generate At a Glance summaries.

The five v4 real-data cases and full regressions passed; see [REVIEW.md](shortlist-advisor/REVIEW.md). **Emily/Cindy sign-offs and hosted launch gates remain pending.** The [deployment runbook](shortlist-advisor/DEPLOYMENT.md) covers configuration, quota migration, billing-alert setup, signed-in/out and no-key-preview fallback tests, rollback and owner checklists. No migration, deployment, billing configuration or hosted smoke test was performed as part of deployment preparation.
