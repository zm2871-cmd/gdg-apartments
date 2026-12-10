import {z} from 'zod';
import {createHash} from 'node:crypto';
import {officialFetch,soda,numeric} from './client';
import {plutoCount} from './sources';
import {ExpiringCache} from '../shared-operations';
import {identitySchema,type Identity} from '../domain';
const feature=z.object({geometry:z.object({coordinates:z.array(z.number()).min(2)}),properties:z.object({id:z.string().optional(),label:z.string(),name:z.string().optional(),borough:z.string().optional(),locality:z.string().optional(),addendum:z.object({pad:z.object({bbl:z.union([z.string(),z.number()]).optional()}).passthrough().optional()}).passthrough().optional()}).passthrough()});
export async function geocode(q:string,resolve=false,signal?:AbortSignal):Promise<Identity[]>{const u=new URL(`https://geosearch.planninglabs.nyc/v2/${resolve?'search':'autocomplete'}`);u.searchParams.set('text',q);u.searchParams.set('size','8');const result=z.object({features:z.array(feature)}).parse(await officialFetch(u.toString(),signal));return result.features.flatMap(f=>{const p=f.properties;const bbl=String(p.addendum?.pad?.bbl??'');const value=identitySchema.safeParse({id:`nyc-${createHash('sha256').update(p.label).digest('hex').slice(0,24)}`,address:p.label,borough:p.borough??p.locality??'NYC',lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0],bbl:/^\d{10}$/.test(bbl)?bbl:undefined,confidence:/^\d{10}$/.test(bbl)?'tax_lot':'unverified'});return value.success?[value.data]:[];});}
// Resolve reconciles a lot and the report build right after needs the same answer; reuse it instead of re-querying HPD/PLUTO.
const reconciled=new ExpiringCache<Pick<Identity,'lotUnits'|'lotBuildings'|'hpd'|'bin'|'confidence'>>(1000,15*60_000);
export async function reconcile(input:Identity,signal?:AbortSignal):Promise<Identity>{if(!input.bbl)return input;const bbl=numeric(input.bbl);const memo=reconciled.get(bbl);if(memo)return {...input,...memo};
 const [pluto,registrations]=await Promise.allSettled([soda('pluto',`bbl='${bbl}'`,1,':id',signal),soda('registrations',`boroid='${bbl[0]}' AND block='${Number(bbl.slice(1,6))}' AND lot='${Number(bbl.slice(6))}'`,20,':id',signal)]);
 // Optional tax-lot metadata does not establish building match.
 const lot=pluto.status==='fulfilled'&&pluto.value[0]?{lotUnits:plutoCount(pluto.value[0].unitsres),lotBuildings:plutoCount(pluto.value[0].numbldgs)}:{};
 if(registrations.status==='rejected')return {...input,...lot,confidence:'tax_lot'};
 const rows=registrations.value;const unique=[...new Set(rows.map(r=>String(r.buildingid)))];
 const match=unique.length===1&&/^\d+$/.test(unique[0])?{hpd:unique[0],bin:rows[0].bin?String(rows[0].bin):undefined,confidence:'building' as const}:{confidence:unique.length>1?'ambiguous' as const:'tax_lot' as const};
 // Only cache complete answers, so a transient source failure is retried on the next lookup.
 if(pluto.status==='fulfilled')reconciled.set(bbl,{...lot,...match});
 return {...input,...lot,...match};}
