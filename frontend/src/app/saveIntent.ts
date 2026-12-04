import {z} from 'zod'
import {safeDestination} from './authNavigation'

const id = z.string().regex(/^nyc-[a-f0-9]{24}$/)
const target = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('building'), id}),
  z.object({kind: z.literal('comparison'), ids: z.array(id).min(2).max(3).refine(ids => new Set(ids).size === ids.length)}),
])
export type SaveTarget = z.infer<typeof target>
const intent = z.object({target, destination: z.string().max(2048), operation: z.uuid(), expires: z.number()})
const key = 'hearthstone:v1:save-intent'
let memory: z.infer<typeof intent> | null = null

export function rememberSave(value: SaveTarget, destination: string) {
  memory = intent.parse({target: value, destination: safeDestination(destination),
    operation: crypto.randomUUID(), expires: Date.now() + 3_600_000})
  try { sessionStorage.setItem(key, JSON.stringify(memory)); return true }
  catch { return false }
}

export function currentSave(destination: string) {
  let existing = memory
  try {
    const raw = sessionStorage.getItem(key)
    if (raw && raw.length <= 4096) {
      const parsed = intent.safeParse(JSON.parse(raw))
      if (parsed.success) existing = parsed.data
    }
  } catch { /* the active page can use the in-memory intent */ }
  if (!existing || existing.expires <= Date.now()) { forgetSave(); return null }
  return existing.destination === safeDestination(destination) ? existing : null
}

export function forgetSave() {
  memory = null
  try { sessionStorage.removeItem(key) } catch { /* storage is optional */ }
}
