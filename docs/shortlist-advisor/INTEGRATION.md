# Shortlist Advisor integration record

December 6, 2026. Integration branch: `codex/shortlist-advisor-integration`, based on main `a0b7270`, integrating completed feature `97b101f`. The original feature branch and original checkout are preserved. This is local integration evidence, not production launch approval.

## Preserved and reconciled behavior

- Main’s browser OAuth/verified account flow, cookie security, auth callbacks, shared comparison links, saving, discovery, landlord questions and report readability remain intact.
- Shortlist requests optionally send the current Bearer token and bind it to the displayed account through `X-Hearthstone-Account`. Cookie-based callers remain supported. Explicit credentials/account assertions must pass `requireRateAccount` before report loading; invalid/unverified credentials are not downgraded to anonymous shortlist usage. Account changes abort pending work and clear the previous account’s draft/result.
- The shortlist route uses bounded `readJson` (4 KiB), main’s origin checks and `getProtectedReports`. Entry/cached/uncached report budgets and request cancellation remain effective; no direct report-loading bypass was retained.
- A dedicated `shortlist` policy uses main’s shared budget store: guest 5/hour, member 10/hour, existing shared-network/global controls, existing adaptive challenge behavior and cost 30 per generation (the existing advisor cost convention). The authenticated UTC-day RPC still caps generations at ten/day. These are resource-policy units, not token/dollar accounting or a billing cap.
- Shared generation protection runs first inside the uncached leader hook. A shared denial/challenge cannot reserve daily quota or start Gemini. A daily denial may consume shared request allowance. Provider retries share the leader’s reservation; cache hits/followers/no-key fallbacks skip generation reservations but still undergo identity/report protection. Production protection fails closed if its distributed store is unavailable.
- Main’s structured security errors, challenge actions and actual Retry-After are preserved; guest/network/global denials use these messages rather than an inaccurate fixed-hourly explanation. UTC-day denial keeps the shortlist tomorrow message. Frontend challenge retry preserves identity, weights, request body and abort signal.
- Main fetches category evidence using neutral weights and reranks it locally using the shared pure `rankShortlist` helper. The shortlist request sends the exact displayed weights in every supported mode; the server independently recomputes with the same scoring implementation. Scoring code is unchanged from main.
- The v4 context builder, server fact catalog, deterministic renderer, schema/fit checks, fair-housing rules, privacy and response cache remain intact. Main’s expanded building-advice context and `maxOutputTokens:1200` are combined with the shared AI rules. The public shortlist response contract is unchanged.
- The drawer, sample-only examples, labeled fallback, loading/error states, input-change/unmount cancellation, focus handling and restored A/B colors are preserved. Main’s homepage now has verified discovery scores rather than the old sample comparison table; grade tests follow that intentional change while retaining report/expanded-category/comparison coverage.
- Main intentionally retains legacy `demo-…` Next.js reports; canonical `nyc-…` reports are embedded frontend routes. Root tests cover legacy filtering/history/synthetic labels/map fallback with no AI calls, plus current embedded comparison/authentication/discovery flows. Frontend tests cover Hearthstone’s report timeline and sample-grade layout.

## Conflict dispositions

| Conflict | Resolution |
|---|---|
| Compare page | Keep SaveAccess, verified auth, linked/saved comparisons and local reranking; add identity-bound shortlist drawer. |
| Frontend API client/contracts | Keep main’s token/challenge/errors and record cleanup; add optional-auth shortlist adapter, sample bypass and strict response checks. |
| Proxy | Keep main’s `authCookieOptions` and lease routes; add only `/api/ai/shortlist`, without restoring obsolete account routing. |
| Building advice | Keep main’s richer scoped records, nearby summaries and output limit plus feature’s shared grounding/fair-housing rules. |
| Page styles | Keep main’s current layout; append only shortlist/drawer styles, without restoring removed hero styles. |
| Root browser tests | Preserve main’s auth/shared-link and legacy-demo coverage plus feature’s drawer/comparison/fallback assertions. Fixtures supply category evidence for local reranking and verify exact assistant priority weights. |
| API/architecture/Gemini docs | Preserve discovery/auth/protection documentation; describe three current Gemini routes, v4 and updated deployment requirements. |
| Legacy advisor delete/modify conflicts | Delete `/api/advisor`, `CompareView`, and `ai-disabled.test.ts` as planned. Main’s applicable protected-loading/input-validation/budget requirements are implemented and tested on the current shortlist route. |

Clean merges were reviewed too: environment examples, service contracts, info-page privacy text, restored grade colors, and frontend ranking/workspace tests. No changes to main’s scoring engine, database identity validation or discovery implementation were needed.

## Validation results

All providers are mocked or explicitly disabled. No live Gemini calls, shared-database migrations, deployment, push or merge into main occurred.

| Stage/check | Result |
|---|---|
| Initial main report/summary/shared-rules/protection stage | 30 passed after updating the expected prompt payload name to `untrustedPublicRecords`; identity and guardrail assertions retained |
| Protected shortlist/auth/budget/v4 stage | 81 passed |
| Optional-auth/exact-weight/challenge client stage | 46 passed |
| Full backend unit suite | 225 passed / 19 files |
| Full frontend unit suite | 71 passed / 8 files |
| Full frontend browser projects | 52 passed, public + authenticated projects |
| Full root browser suite | 17 passed against the integrated production build |
| Backend/frontend TypeScript | Passed |
| Repository lint | Passed, existing unused `_checkedAt` warning in `building-summary.ts` |
| Root production build | Passed: embedded API-mode frontend and Next.js 16.4.6; existing large bundle warning |

Browser servers used isolated ports 4290/4291 (frontend projects) and 4292 (root production) via temporary configs, leaving earlier previews and the original checkout’s server untouched. Root production tests disabled Gemini and allowed only main’s synthetic-fixture local limiter mode; this does not verify distributed production quotas. Initially obsolete homepage/legacy-demo assertions were reconciled with main’s intentional UI/routing; their original evidence/grade/privacy coverage is retained. Initial test failures were resolved before the final complete suites above passed.

## Remaining launch gates

1. Emily and Cindy still need to sign REVIEW.md. Existing v4 live responses are historical feature-branch evidence, not a new integrated/hosted live run.
2. Cindy must accept the rodent-normalization finding, non-residential denominator control and constrained-personalization/readability tradeoffs; reconfirm real-report availability and production Gemini spending approval.
3. Joseph must reconfirm signed-out comparison on the integrated hosted candidate.
4. Assigned database operator must review actual migration history and authorize the service-budget, verified-preferences, discovery-cache and shortlist-quota migration sequence. No migrations were applied or shared history queried here.
5. Billing administrator/Vercel operator must verify the Google alert, approved budget/recipients, Supabase projects and redirect origins, Turnstile keys/hostnames, rate-limit secret/namespace/trusted infrastructure headers, runtime and function duration.
6. Hosted signed-in/out, protection/challenge/quota, fallback, Report Assistant and At a Glance smoke checks remain pending, with a separately approved finite live-call budget. No actual cloud configuration or launch is claimed by mocked tests.

See [DEPLOYMENT.md](DEPLOYMENT.md) for the reconciled operator checklist. No unresolved code conflicts remain; these operational approvals and external-state checks remain release blockers.
