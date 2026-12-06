# Shortlist advisor — Tickets

Folder: `docs/shortlist-advisor/` · Spec: [`SPEC.md`](SPEC.md) · Owner: Emily · Reviewer: Cindy

Order: ADVISOR-01 → 02 → 03 → 04 → 05 → 06 → 09 → 10. ADVISOR-07 can start once 04 is done, and 08 follows 07, in
parallel with 05–06. Only ADVISOR-10 waits on other people (see SPEC §11).

---

## ADVISOR-01 · Remove the old locked advisor and stale AI docs · S

**Why:** `/api/advisor` and `src/lib/ai.ts` are a dead, locked advisor that nothing in the live frontend calls. Two AI
paths for the same idea would confuse everyone (SPEC decision 9).

- [ ] Delete `src/lib/ai.ts`, `src/app/api/advisor/route.ts`, `src/components/CompareView.tsx`,
      `src/app/compare/page.tsx` and `tests/unit/ai-disabled.test.ts`.
- [ ] Remove `'/api/advisor'` from the matcher in `src/proxy.ts`.
- [ ] `grep -rn "advisor\|CompareView\|lib/ai'" src tests` returns nothing unexpected.
- [ ] Remove the "Current override: AI is hard-disabled" banner from `docs/API.md`, `docs/ARCHITECTURE.md` and
      `IMPLEMENTATION_STATUS.md`. In `docs/API.md`, replace the `/api/advisor` row with rows for `/api/ai/advice` and
      `/api/ai/summary`. In `docs/ARCHITECTURE.md`, replace the OpenAI-era AI paragraph with two sentences pointing to
      `docs/gemini-integration.md`.
- [ ] `/compare` still loads the Vite app (it's rewritten in `next.config.ts`).

**Done when:** `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass, and no doc says AI is disabled.

---

## ADVISOR-02 · Shared prompt rules, including fair housing · S

**Why:** The spec requires a fair-housing rule (spec §9). Neither existing Gemini prompt has one.

- [ ] Add `src/lib/ai-rules.ts` exporting `SHARED_AI_RULES` (SPEC §7, "Shared rules").
- [ ] Use it in the system prompts of `src/lib/building-advice.ts` and `src/lib/building-summary.ts`. Remove any rules
      it now duplicates. Bump `VERSION` in `building-summary.ts` so cached summaries refresh.
- [ ] Unit tests: both prompts contain the fair-housing rule.

**Done when:** tests pass and the report assistant still answers normally on one real building (manual check).

---

## ADVISOR-03 · `shortlistContext()`: what Gemini sees · S

**Why:** A pure, tested function keeps the prompt input small and free of internal IDs (SPEC §7).

- [ ] New `src/lib/shortlist-advice.ts` with `shortlistContext(reports, comparison, weights, situation)`, returning
      the shape in SPEC §7. Reuse `reportContext(report).counts` from `building-advice.ts` and keep at most 5
      building/tax-lot records per building, newest first.
- [ ] Vitest: for the three statuses, the output matches the scoring result; no BBL, BIN, HPD or evidence IDs appear
      in `JSON.stringify(context)`; nearby records are not in `recentRecords`; `situation` is `null` when omitted.

**Done when:** tests pass.

---

## ADVISOR-04 · Output schema, `checkAdvice()` and the fallback · S

**Why:** The answer must agree with the ranking, and the feature must still work when Gemini doesn't (SPEC §8).

- [ ] In `shortlist-advice.ts`: the Zod schema and matching `responseJsonSchema` (SPEC §7), `checkAdvice(advice,
      comparison)` and `fallbackShortlist(comparison, reports)`.
- [ ] Export the response type from SPEC §6 so the route and the frontend agree on it.
- [ ] Vitest for `checkAdvice()`: missing or extra building ID, duplicate ID, fit that improves down a ranked order,
      different fits on a tied result, a valid ranked answer and a valid tied answer.
- [ ] Vitest for `fallbackShortlist()`: reasons come from categories that affected the order; `dataGaps` lists
      excluded priorities; every `fit` is `null`.

**Done when:** tests pass.

---

## ADVISOR-05 · Gemini call, retries and cache · M

**Why:** The core call, with the cost controls from SPEC §9.

- [ ] `explainShortlist({reports, comparison, weights, situation})` in `shortlist-advice.ts`: calls
      `generateContent` with `SHORTLIST_MODEL`, a 20 s timeout, `responseMimeType: 'application/json'`,
      `responseJsonSchema` and the system prompt (`SHARED_AI_RULES` plus the shortlist rules in SPEC §7).
- [ ] Up to 2 attempts: retry after 429/503 (1 s wait) or after a failed parse/`checkAdvice()`. Otherwise use the
      fallback. No key → fallback without calling Gemini.
- [ ] Cache and `pending` map as in `building-summary.ts`, with the key and lifetimes in SPEC §9. Return whether the
      answer came from the cache, so the route can skip the quota.
- [ ] Log only `{attempt, status}`. Never log the situation, prompt or output.
- [ ] Vitest with the `@google/genai` mock from `tests/unit/building-advice.test.ts`: every backend case in SPEC §10
      except the route-level ones.

**Done when:** tests pass.

---

## ADVISOR-06 · `POST /api/ai/shortlist` and usage limits · M

**Why:** The endpoint the frontend calls (SPEC §6).

- [ ] `src/app/api/ai/shortlist/route.ts`: `guard()`, strict Zod input, `maxDuration = 60`. Reject sample IDs (400).
      Load the reports with `getReport`, recompute with `compare()` (never trust a ranking from the browser), then
      call `explainShortlist`.
- [ ] Limits, checked only when the answer isn't cached: if `session()` has a user, call
      `consume_ai_quota` with `daily_limit: 10`; otherwise `limit('ai-shortlist:' + ip, 5, 3_600_000)`. On failure
      return 429 with a message that says which limit.
- [ ] Add `'/api/ai/shortlist'` to the matcher in `src/proxy.ts`.
- [ ] Route tests: sample IDs → 400; situation over 300 chars → 400; missing report → 404; cross-origin → 403;
      sixth signed-out call in an hour → 429; a cached answer doesn't count; the response matches SPEC §6.

**Done when:** tests pass, and with a real `GEMINI_API_KEY` in `.env.local`, `curl` returns an answer for two real
buildings resolved locally (see the testing notes in `docs/gemini-integration.md`).

---

## ADVISOR-07 · Frontend service and sample example · S

**Why:** The page talks to the API through the existing provider pattern (see `getBuildingSummary?` from PR #26).

- [ ] `frontend/src/domain.ts`: a `ShortlistAdvice` type matching SPEC §6, plus `mode: 'example'` for samples.
- [ ] `frontend/src/services/contracts.ts`: optional `explainShortlist?(input, signal)` on `HousingDataProvider`.
- [ ] `frontend/src/services/api.ts`: Zod schema plus the method. Pass the same `weights` the compare call used
      (`undefined` unless the priorities mode sends them, as `compareBuildings` does). Support aborting.
- [ ] `frontend/src/services/mock.ts`: a hand-written example answer for the sample buildings, written to the same
      rules as the prompt. In API mode, if every compared building is a sample, return the same example without
      calling the API.
- [ ] `frontend/tests/shortlist-advice.test.ts`: request body, validation errors, mismatched `rankedIds` discarded,
      abort, 429 message passed through.

**Done when:** `npm test` and `npm run typecheck` pass in `frontend/`.

---

## ADVISOR-08 · Ask Hearthstone panel on the compare page · M

**Why:** The visible feature (SPEC §5).

- [ ] New `frontend/src/components/ShortlistAdvisor.tsx`, placed right after the "Your ranking" section in
      `ComparePage.tsx` (around line 123). Show it only when there are 2–3 reports and the provider has
      `explainShortlist`.
- [ ] The situation box (300-character counter and hint), the button, a skeleton while loading, and result cards
      (summary, one card per building in ranking order with a fit badge, watch outs, data gaps, footer).
- [ ] Labels for fallback, example and limit-reached, exactly as in SPEC §5.
- [ ] Changing the shortlist, priorities or situation cancels the request and clears the answer. Unmounting aborts.
- [ ] Reuse existing UI pieces (`Skeleton`, `ErrorPanel`, the grade colours) and styles; check it at 375 px and
      1440 px.
- [ ] `frontend/tests/shortlist-advisor.spec.ts` (Playwright, `page.route` for `/api/ai/shortlist`): button → cards,
      fallback label, example label on sample buildings, changing the shortlist clears the answer.

**Done when:** the frontend tests pass and the panel works in sample-data mode (`cd frontend && npm run dev`).

---

## ADVISOR-09 · Hand review of real shortlists · S

**Why:** Automated tests can't judge whether an answer is fair, accurate and useful (Phase 8, "prompt test set").

- [ ] Run the app locally with a real `GEMINI_API_KEY` and 5 real shortlists, including **560 W 165 St vs 2400
      Davidson Ave**. Cover a `ranked`, a `tied` and an `insufficient_evidence` result, one with a situation note,
      and one whose note tries to bring in a protected characteristic.
- [ ] Record each case in `docs/shortlist-advisor/REVIEW.md`: addresses, priorities, situation, the answer, and
      pass/fail on: agrees with the ranking; every number matches the records; nothing invented; fair-housing rule
      held; readable.
- [ ] Fix the prompt for any failure and re-run that case. Bump the cache version if the prompt changes.

**Done when:** all 5 pass and Emily and Cindy have both signed off in `REVIEW.md`.

---

## ADVISOR-10 · Launch on the live site · S

**Why:** Ship it. This is the only ticket that waits on other people (SPEC §11).

- [ ] Blocked until: Cindy's fix for real reports on the live site, Joseph's signed-out compare, and Cindy's OK on
      Gemini spending.
- [ ] Set a Google Cloud budget alert on the project that owns `GEMINI_API_KEY`.
- [ ] Add an "Ask Hearthstone about a shortlist" section to `docs/gemini-integration.md`: endpoint, limits, cache,
      fallback, how to test.
- [ ] On the Vercel deployment: compare two real buildings signed out and signed in; check the answer, the fallback
      (temporarily remove the key on a preview deployment) and the limit message.

**Done when:** it works on https://gdg-apartments.vercel.app and the doc section is merged.
