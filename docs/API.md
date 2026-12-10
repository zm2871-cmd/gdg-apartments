# API

JSON success values are plain objects. Errors use `{ "error": { "code": "SOURCE_ERROR", "message": "…" } }`. Status codes: invalid input 400, auth 401, forbidden 403, missing resource 404, unsupported PDF 422, quota 429, unavailable configured service 503, upstream/general service failure 502. Responses use `Cache-Control: no-store`; public upstream data has a bounded internal TTL.

| Method / path | Contract |
|---|---|
| GET /api/address/autocomplete?q= | 3–120 characters; `{candidates: Identity[]}` max 8 |
| GET /api/address/resolve?q= | Exact candidate label re-resolved via GeoSearch; stores canonical identity |
| GET /api/buildings/:id | Report with identity, records, coverage, scores, checkedAt, demo, a standard `overallRating`, and `discoveryEvidence` |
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
- `POST /api/auth` accepts `register`, `login`, `verify`, `resend`, `recover`, `update`, and `oauth` operations. Email accounts still require verification before sign-in.
- `POST /api/saved` accepts a comparison operation UUID for idempotent retries. Building saves are naturally idempotent by owner and building ID.
- Quota failures use 429 and `Retry-After`.

Gemini credentials remain server-only. The AI routes use canonical server reports and return labeled deterministic fallbacks when generation is unavailable; see [Gemini integration](gemini-integration.md). The legacy `/api/advisor` endpoint has been removed.

### Building ratings

Report and comparison responses include `discoveryEvidence` and `overallRating`. The default rating has a finite `score` (0–100), a letter `grade`, a `confidence` fraction (0–1), `confidenceLabel`, a methodology `version`, `estimated`, and `estimateScope` (`local`, `borough`, `city`, `baseline`, or null for evidence-based ratings). Consumers can apply Default, Personal, or Advanced priorities to `discoveryEvidence` with `shared/discovery.ts` without a second request. The older shortlist burden fields continue to describe direct record comparisons. The current comparison interface passes the same rating priorities to the shortlist assistant through the optional `ratingPriorities` field. The server re-scores canonical evidence and explains that order. It gives no overall recommendation when any rating is estimated or the top ratings tie.

The scorer normalizes quality over available weighted observations and computes confidence across all applicable weight. At each level, missing applicable observations contribute zero confidence. Source confidence uses coverage of the three-year reporting window, source reliability, a 180-day freshness half-life, and relevance based on address and record agreement. Sampling limits and unparseable rows reduce completeness. An empty completed complaint or violation query can count as an observation within its scope. An empty filing or inspection query does not establish that a filing or inspection occurred.

Fallbacks require at least two other observed buildings in the cached H3 resolution 8 cell, borough, or city, checked in that order. If no cohort supplies a positively weighted observation, use 75/100 (C), the midpoint of the C band. All estimates have zero building-specific confidence. Geographic totals aggregate observations and keep missing applicable coverage in their denominators. Estimates never feed those totals.

Aggregates are incremental, bounded to 1,500 observed buildings per server instance per 15-minute window, and warm from existing report and discovery snapshots. Cold instances can use the baseline until comparable observations are available. The score-cache version prevents mixing prior snapshots with the current evidence method. Record deduplication uses memory proportional to the input. Weighted scoring uses fixed-size running totals.

Discovery publishes each identifiable building found in its bounded query sample and updates results as more evidence becomes available. PLUTO addresses with a building count qualify even when residential units are zero or unavailable. Residential affordability is inapplicable when a confirmed single-building lot has zero residential units. See the [PLUTO data dictionary](https://s-media.nyc.gov/agencies/dcp/assets/files/pdf/data-tools/bytes/pluto_datadictionary.pdf). Ranking never prunes a building using an estimated score. Explicit grade and confidence filters can exclude matches. Upstream source caps, inspection budgets, and continuation limits mean search results are partial, and `exact` remains false.
