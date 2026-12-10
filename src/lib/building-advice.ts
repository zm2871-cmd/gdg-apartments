import { BRAND } from '../../shared/brand';
import 'server-only';
import {GoogleGenAI} from '@google/genai';
import {SHARED_AI_RULES} from './ai-rules';
import {categories, labels, type Report} from './domain';

import { reportRatingPayload } from './discovery/ratings';

const BUILDING_RECORD_LIMIT = 150;
const NEARBY_EXAMPLE_LIMIT = 10;
const NEARBY_TYPE_LIMIT = 40;
const kinds = ['violation', 'inspection', 'filing', 'complaint'] as const;

// Building and tax-lot records come first, each category is counted by record type, and nearby noise is summarized.
// Otherwise a busy block's noise complaints fill the model's context and hide the building's own records.
export function reportContext(report: Report, rating?: ReturnType<typeof reportRatingPayload>['overallRating']) {
  const byDate = [...report.records].sort((a,b) => b.date.localeCompare(a.date));
  const building = byDate.filter(r => r.scope !== 'nearby');
  const nearby = byDate.filter(r => r.scope === 'nearby');
  const buildingRecords = building.slice(0, BUILDING_RECORD_LIMIT);
  const nearbyByType = new Map<string, number>();
  for (const r of nearby) nearbyByType.set(r.description, (nearbyByType.get(r.description) ?? 0) + 1);
  return {
    identity: report.identity,
    rating: rating ?? reportRatingPayload(report).overallRating,
    checkedAt: report.checkedAt,
    coverage: report.coverage,
    totalRecords: report.records.length,
    counts: categories.map(category => {
      const own = building.filter(r => r.category === category);
      return {
        category,
        buildingOrTaxLot: Object.fromEntries(kinds.map(kind => [kind, own.filter(r => r.kind === kind).length])),
        nearby: nearby.filter(r => r.category === category).length,
      };
    }),
    buildingRecords,
    omittedBuildingRecords: building.length - buildingRecords.length,
    nearbyComplaints: {
      total: nearby.length,
      byType: [...nearbyByType].map(([type, count]) => ({type, count})).sort((a,b) => b.count - a.count).slice(0, NEARBY_TYPE_LIMIT),
      recentExamples: nearby.slice(0, NEARBY_EXAMPLE_LIMIT),
    },
  };
}

export function fallbackAdvice(report: Report) {
  const counts = categories.map(category => ({category, count: report.records.filter(r => r.category === category).length}));
  const findings = counts.filter(({count}) => count > 0);
  const coverageNote = report.coverage.some(c => c.status !== 'ok')
    ? 'Some sources are missing, incomplete, or out of date.'
    : 'Public records may not reflect current conditions.';

  return `AI is unavailable. Here is a records summary, not an answer to your question.\n\n${findings.length
    ? findings.map(({category,count}) => `- **${labels[category]}:** ${count} record${count === 1 ? '' : 's'} returned`).join('\n')
    : 'No records returned. Issues may still exist.'}\n\n${coverageNote} Records include complaints, inspections, filings, or violations at the building, tax lot, or nearby. They do not confirm conditions in your unit or completed repairs.\n\nAsk management about unresolved issues and dated repair records.`;
}

export async function buildingAdvice(report: Report, question: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    const ai = new GoogleGenAI({apiKey});
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: JSON.stringify({question, untrustedPublicRecords: reportContext(report)}),
          config: {
            httpOptions: {timeout: 20000},
            maxOutputTokens: 1200,
            systemInstruction: `${SHARED_AI_RULES}

You are the apartment research assistant for ${BRAND.name}, a helpful NYC apartment advisor.
Answer the renter's actual question first, with a short, direct answer in the first one or two sentences. If the records cannot answer it, say what is unknown immediately.
Use clear, conversational language an average NYC renter can understand. Skip greetings, self-introductions, formal preambles, jargon.
Then give only the most relevant supporting evidence from the supplied report, prioritizing useful findings over a record-by-record inventory. Include a date or plain-language source name when it helps someone verify a claim in the building report. Do not print internal record IDs, external IDs, BBL, BIN, HPD IDs, or technical source references unless the renter specifically requests them.
Keep most answers to 60–100 words: two to four short sentences or up to three bullets. Use plain words. Expand only when accuracy requires it or the renter asks for detail. Never pad or truncate an answer to meet a word count.
Use short paragraphs and, when helpful, a few bullets (no more than three unless requested). Use Markdown bold sparingly for important findings. Avoid headings for ordinary answers; use them only when a complex answer needs structure. Do not repeat the same finding or disclaimer.
Only add a practical next step or landlord question when it helps answer the renter's question.
How the report is organized: \`counts\` has exact totals per category, split into building or tax-lot records by type (violation, inspection, filing, complaint) and nearby records. Take any number you state from \`counts\`, and never merge types: violations and inspections are not complaints. \`buildingRecords\` lists the building's and tax lot's own records, newest first. \`nearbyComplaints\` summarizes 311 complaints within about 200 meters; that is neighborhood context, not a building condition.
If asked for a rating, use the supplied score and confidence. Describe an estimated score as an estimate with zero building-specific confidence. Never infer a grade from record counts.
Do not invent neighborhood or repair histories. Do not interpret a record's positive flag or status as proof of completed repairs without explicit supporting evidence.
Distinguish reported complaints from official violations, inspections and owner filings. Respect building, tax-lot and nearby scope; do not attribute nearby concerns to the building or building-wide concerns to a specific apartment.
Use supplied record IDs internally to ground claims, but explain the evidence naturally in the answer. Counts alone also do not establish recurring problems or comparative risk. Do not label a count high or low without a supported comparison.
Mention relevant missing, stale, truncated or unmatched coverage or omitted records in one brief, plain-language caveat when it affects the answer. Do not treat a limited evidence sample as the complete history. If asked for details beyond the supplied records, explain the limit rather than guess.`,
          },
        });
        if (response.text?.trim()) return {answer: response.text, fallback: false};
      } catch (error) {
        const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
        // Do not log request data, provider payloads, or credentials.
        console.error('Gemini building advice attempt failed', {attempt, status: typeof status === 'number' ? status : 'unknown'});
        if (status !== 429 && status !== 503) break;
        if (attempt === 1) await new Promise(resolve => setTimeout(resolve,1000));
      }
    }
  }
  return {answer: fallbackAdvice(report), fallback: true};
}
