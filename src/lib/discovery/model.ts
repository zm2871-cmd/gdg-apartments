import { z } from 'zod';
import {
  DISCOVERY_CATEGORIES, DISCOVERY_SUBRATINGS, normalizeDiscoveryPreferences,
  type AreaDiscoveryStats, type DiscoveryEvidence,
} from '../../../shared/discovery';

export const boroughCodes = { MN: 'Manhattan', BX: 'Bronx', BK: 'Brooklyn', QN: 'Queens', SI: 'Staten Island' } as const;
export type BoroughCode = keyof typeof boroughCodes;
export const boroughs = Object.values(boroughCodes);

export const pointSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export const boundsSchema = z.tuple([
  z.number().min(-180).max(180), z.number().min(-90).max(90),
  z.number().min(-180).max(180), z.number().min(-90).max(90),
]).refine(([west, south, east, north]) => west < east && south < north);
export type Point = z.infer<typeof pointSchema>;
export type Bounds = z.infer<typeof boundsSchema>;
export const cityBounds: Bounds = [-74.27, 40.48, -73.67, 40.93];

const subratingKeys = Object.values(DISCOVERY_SUBRATINGS).flat();
const score = z.object({
  score: z.number().min(0).max(100),
  coverage: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  checkedAt: z.iso.datetime(), sources: z.array(z.string().max(120)).max(16),
});
const observedScores = z.object({
  categories: z.partialRecord(z.enum(DISCOVERY_CATEGORIES), score),
  subratings: z.partialRecord(z.enum(subratingKeys), score).optional(),
});
export const compactScore = observedScores.extend({
  warnings: z.array(z.object({
    id: z.string().max(200), description: z.string().max(600), source: z.string().max(120),
    date: z.string().max(80), url: z.string().max(512).optional(),
  })).max(10),
  criticalStatus: z.enum(['clear', 'unknown']).optional(),
  inapplicable: z.array(z.enum([...DISCOVERY_CATEGORIES, ...subratingKeys])).optional(),
});
export const discoveryEvidenceSchema = compactScore.extend({
  comparables: z.array(observedScores.extend({ scope: z.enum(['local', 'borough', 'city']) })).max(3).optional(),
});

export const preferencesSchema = z.object({
  mode: z.enum(['default', 'personal', 'advanced']),
  weights: z.partialRecord(z.enum(DISCOVERY_CATEGORIES), z.number().min(0).max(1000)).optional(),
  subweights: z.partialRecord(z.enum(subratingKeys), z.number().min(0).max(1000)).optional(),
  dealbreakers: z.object({
    avoidCriticalHazards: z.boolean().optional(), requireVerifiedRental: z.boolean().optional(),
    maxMonthlyRent: z.number().positive().max(1_000_000).optional(),
  }).optional(),
}).refine(value => {
  try { normalizeDiscoveryPreferences(value); return true; } catch { return false; }
});

export const scopeSchema = z.object({
  borough: z.enum(boroughs).optional(),
  boroughs: z.array(z.enum(boroughs)).min(1).max(5).refine(values => new Set(values).size === values.length).optional(),
  neighborhood: z.string().trim().min(1).max(120).optional(),
  bounds: boundsSchema.optional(),
  polygon: z.array(pointSchema).min(3).max(48).optional(),
  address: z.string().trim().min(3).max(120).optional(),
});
export const discoveryInput = z.object({
  scope: scopeSchema,
  mode: z.enum(['quick', 'comprehensive']),
  preferences: preferencesSchema,
  minRating: z.number().min(0).max(100),
  minConfidence: z.number().min(0).max(1),
  requestId: z.uuid(),
  cursor: z.string().max(7000).optional(),
  sample: z.boolean().default(false),
});
export type DiscoveryInput = z.infer<typeof discoveryInput>;
export type DiscoveryCandidate = {
  id: string; bbl: string; bin?: string; reportId?: string; address: string; borough: string; neighborhood?: string;
  lat: number; lng: number; evidence: DiscoveryEvidence; availability: 'unknown' | 'verified_available';
};
export type DiscoveryArea = {
  id: string; label: string; level: 'borough' | 'neighborhood' | 'coarse' | 'fine'; lat: number; lng: number;
  bounds?: Bounds; polygon?: Point[]; stats: AreaDiscoveryStats; status?: 'investigating' | 'evaluated';
};
export type Neighborhood = { id: string; label: string; borough: string; bounds?: Bounds };
export type DiscoveryProgress = { visited: number; requests: number; eligible: number; exact: boolean; cursor?: string; reason?: string };
export type DiscoveryEvent =
  | { type: 'candidate'; candidate: DiscoveryCandidate }
  | { type: 'area'; area: DiscoveryArea }
  | ({ type: 'progress' | 'done' } & DiscoveryProgress)
  | { type: 'error' | 'source_error'; message: string }
  | { type: 'ranking'; ids: string[] };

export function inBounds([west, south, east, north]: Bounds, lng: number, lat: number) {
  return lng >= west && lng <= east && lat >= south && lat <= north;
}
export function intersectBounds(a: Bounds, b: Bounds): Bounds | null {
  const parsed = boundsSchema.safeParse([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  return parsed.success ? parsed.data : null;
}
export function enclosingBounds(polygon: Point[]): Bounds {
  return [Math.min(...polygon.map(point => point[0])), Math.min(...polygon.map(point => point[1])),
    Math.max(...polygon.map(point => point[0])), Math.max(...polygon.map(point => point[1]))];
}
export function containsPoint(polygon: Point[], lng: number, lat: number) {
  let inside = false;
  for (let point = 0, prior = polygon.length - 1; point < polygon.length; prior = point++) {
    const [aX, aY] = polygon[prior];
    const [bX, bY] = polygon[point];
    const edge = (lng - aX) * (bY - aY) - (lat - aY) * (bX - aX);
    if (Math.abs(edge) < 1e-12 && lng >= Math.min(aX, bX) && lng <= Math.max(aX, bX) &&
        lat >= Math.min(aY, bY) && lat <= Math.max(aY, bY)) return true;
    if ((aY > lat) !== (bY > lat) && lng < (bX - aX) * (lat - aY) / (bY - aY) + aX) inside = !inside;
  }
  return inside;
}
