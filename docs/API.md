# API

JSON success values are plain objects. Errors use `{ "error": { "code": "SOURCE_ERROR", "message": "…" } }`. Status codes: invalid input 400, auth 401, forbidden 403, missing resource 404, unsupported PDF 422, quota 429, unavailable configured service 503, upstream/general service failure 502. Responses use `Cache-Control: no-store`; public upstream data has a bounded internal TTL.

| Method / path | Contract |
|---|---|
| GET /api/address/autocomplete?q= | 3–120 characters; `{candidates: Identity[]}` max 8 |
| GET /api/address/resolve?q= | Exact candidate label re-resolved via GeoSearch; stores canonical identity |
| GET /api/buildings/:id | Report with identity, records, coverage, scores, checkedAt, demo |
| GET /api/buildings/:id/records | category optional, numeric cursor and limit 1–100; `{records,nextCursor}` |
| GET /api/buildings/:id/trends?window=12 | Window 3/12/36; month counts plus coverage and caveat |
| POST /api/compare | `{ids:[2–3 unique IDs],weights:{pests,bedbugs,heat,maintenance,noise}}`; scores only shared eligible categories |
| POST /api/ai/advice | `{buildingId,question}`; live report only, question 1–2,000 characters; `{answer,fallback,buildingId,checkedAt}` |
| POST /api/ai/shortlist | `{ids,weights?,situation?}`; 2–3 live canonical IDs; protected reports, verified optional identity, shared generation budgets and UTC-day quota; v4 fact selections rendered server-side |
| POST /api/ai/summary | `{buildingId}`; canonical live ID only; `{summary,fallback,buildingId,checkedAt}`; bounded report-content cache |
| GET /api/saved | Authenticated own buildings and comparisons |
| POST /api/saved | `{kind:'building'|'comparison',ids,name?}`; real IDs only |
| DELETE /api/saved | `{kind,id}` removes own saved row |
| POST /api/auth | `{email}` sends PKCE email link |
| DELETE /api/auth | Signs out |
| GET /api/account | Verified identity and saved preferences |
| PATCH /api/account | Five 0–5 category weights |
| DELETE /api/account | `{confirm:'DELETE'}`; deletes owned storage/documents before auth user |
| GET /api/leases | Own private document metadata |
| POST /api/leases | Multipart `file` PDF + `consent=true`; validates/extracts then privately stores; `{id,status,pageCount}` |
| GET /api/leases/:uuid | Own status and results only |
| POST /api/leases/:uuid/analyze | Explicit deterministic analysis; no external AI |
| DELETE /api/leases/:uuid | Owner-checked storage + metadata deletion |
| GET/POST /api/internal/ingest | Exact Bearer CRON_SECRET; one known building per bounded run |
| GET /api/internal/cleanup | Exact Bearer CRON_SECRET; max 50 expired PDFs/run |

Example comparison:

```json
{"ids":["demo-1","demo-2"],"weights":{"pests":5,"bedbugs":5,"heat":3,"maintenance":3,"noise":1}}
```

Example source outage coverage:

```json
{"source":"HPD violations","status":"error","count":0,"checkedAt":"2026-10-29T00:00:00Z","message":"Official source unavailable. No substitute data shown."}
```

`checkedAt` means retrieval time, not the date of an inspection. Public source URLs are configured constants; clients cannot choose upstream hosts. POST/DELETE/PATCH requests validate Origin when present. Paid quotas are database-atomic; public report and AI requests use the distributed service budgets; legacy PDF throttling remains process-local.


## Discovery and verified accounts

- `POST /api/discovery` accepts a validated search scope, speed, filters and a request ID. The scope can include up to five distinct NYC boroughs in `scope.boroughs`. The existing `scope.borough` field still works. Candidate, area, progress and terminal events arrive as NDJSON. Area events can indicate `investigating` or `evaluated`. A signed continuation cursor describes completed work. Closing the connection cancels that subscriber.
- `GET /api/discovery/areas` lists supported NYC geographic groupings. `GET /api/discovery/viewport` accepts a bounded viewport and zoom. `POST /api/discovery/viewport` resolves a visible tax lot into the report pipeline.
- `GET /api/discovery/profile` and `PUT /api/discovery/profile` need a verified owner. Updates include the last known revision. A 409 contains the current revision and cloud priorities for explicit conflict resolution.
- `POST /api/auth` accepts `register`, `login`, `verify`, `resend`, `recover`, `update`, and `oauth` operations. Email login, registration, recovery and resend use the provider CAPTCHA. OTP verification validates Turnstile before contacting Supabase. OAuth can require an adaptive challenge.
- `POST /api/saved` accepts a comparison operation UUID for idempotent retries. Building saves are naturally idempotent by owner and building ID.
- Quota failures use 429 and `Retry-After`. Adaptive challenges return the expected action. Retries supply a fresh `X-Turnstile-Token`.

Gemini credentials remain server-only. The AI routes use canonical server reports and return labeled deterministic fallbacks when generation is unavailable; see [Gemini integration](gemini-integration.md). The legacy `/api/advisor` endpoint has been removed.
