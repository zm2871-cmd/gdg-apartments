import 'server-only';
import {createHash} from 'node:crypto';
import {GoogleGenAI} from '@google/genai';
import {SHARED_AI_RULES} from './ai-rules';
import {z} from 'zod';
import {reportContext} from './building-advice';
import {type Report} from './domain';
import {factsSummary, renterFacts} from './renter-facts';

const output = z.object({summary: z.string().trim().min(20).max(1400)});
export type BuildingSummary = {summary: string; fallback: boolean};
const cache = new Map<string, {value: BuildingSummary; expires: number}>();
const pending = new Map<string, Promise<BuildingSummary>>();
const VERSION = 'summary-v3';

export function fallbackSummary(report: Report): string {
  return factsSummary(renterFacts(report));
}

async function generate(report: Report): Promise<BuildingSummary> {
  if (process.env.GEMINI_API_KEY && report.records.length) {
    try {
      const response = await new GoogleGenAI({apiKey: process.env.GEMINI_API_KEY}).models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: JSON.stringify({renterFacts: renterFacts(report), ...reportContext(report)}),
        config: {
          httpOptions: {timeout: 20000},
          responseMimeType: 'application/json',
          responseJsonSchema: {type: 'object', properties: {summary: {type: 'string'}}, required: ['summary']},
          systemInstruction: `${SHARED_AI_RULES}

Write the At a glance summary of this NYC building for a renter deciding whether to apply: 2 to 4 short sentences, 40 to 80 words, plain text without Markdown. Return JSON with a summary string.
Lead with what the renter should watch for: problems still open, then the most frequent problems in the past year and whether that is up or down from the year before. Take every number from renterFacts; never count records yourself. Then, briefly, name problem types with no records in the past year without claiming there are none. Keep building and nearby records separate: nearby noise describes the area, never this building or unit.
Use everyday words such as repair problems, pest problems, heat or hot water problems. Never mention agency or dataset names (HPD, DOHMH, 311), record kinds, tax lots, truncation, coverage or "records indicate". If renterFacts.uncheckable is not empty, say in a few words what we couldn't check. Do not add strengths that the data does not support, and do not add a disclaimer: the page already shows one.`,
        },
      });
      const result = output.safeParse(JSON.parse(response.text ?? 'null'));
      if (result.success) return {...result.data, fallback: false};
    } catch {
      // Never expose credentials, report data, or provider error payloads.
      console.error('Gemini building summary unavailable');
    }
  }
  return {summary: fallbackSummary(report), fallback: true};
}

export async function buildingSummary(report: Report): Promise<BuildingSummary> {
  // Ignore check timestamps: unchanged source data should reuse its summary after a report refresh.
  const fingerprint = {identity: report.identity, records: report.records, coverage: report.coverage.map(({checkedAt: _checkedAt, ...source}) => source)};
  const key = createHash('sha256').update(VERSION + JSON.stringify(fingerprint)).digest('hex');
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.value;
  const running = pending.get(key);
  if (running) return running;
  const task = generate(report).then(value => {
    cache.delete(key);
    cache.set(key, {value, expires: Date.now() + (value.fallback ? 60000 : 86400000)});
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return value;
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}
