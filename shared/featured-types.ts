import type { Coverage, Identity } from '../src/lib/domain';
import type { DiscoveryEvidence } from './discovery';

export type PointMeters = [number, number];
export type Footprint = { outlines: PointMeters[][][]; roofMeters: number };
export type FeaturedProperty = {
  identity: Identity;
  address: string;
  neighborhood: string;
  checkedAt: string;
  footprint: Footprint | null;
  coverage: Pick<Coverage, 'source' | 'status'>[];
  evidence: DiscoveryEvidence;
  scoringVersion?: string;
};
