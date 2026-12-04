import { z } from 'zod'
import { preferencesSchema } from './preferences'
import type { SavedAdapter } from './contracts'

const idsSchema = z.array(z.string().min(1).max(150)).transform(ids => [...new Set(ids)])
const savedKey = 'hearthstone:v1:mock:saved'

function read<T>(storage: Storage, key: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    const parsed = schema.safeParse(JSON.parse(storage.getItem(key) ?? 'null'))
    return parsed.success ? parsed.data : fallback
  } catch {
    return fallback
  }
}

function write(storage: Storage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    throw new Error('This browser could not save your changes.')
  }
}

// Exposes browser storage where it is accessible and preserves edits for
// the open app session when access or writes are blocked.
const memory = new Map<string, string>()
export function browserStorage(): Storage {
  return {
    get length() { return memory.size },
    key(index: number) { return [...memory.keys()][index] ?? null },
    getItem(key: string) {
      if (memory.has(key)) return memory.get(key) ?? null
      try { return localStorage.getItem(key) } catch { return null }
    },
    setItem(key: string, value: string) {
      memory.set(key, value)
      try { localStorage.setItem(key, value) } catch { /* in-memory session fallback */ }
    },
    removeItem(key: string) {
      memory.delete(key)
      try { localStorage.removeItem(key) } catch { /* in-memory session fallback */ }
    },
    clear() { memory.clear() },
  }
}

export class LocalSavedAdapter implements SavedAdapter {
  constructor(private readonly storage: Storage) {}
  async list(_signal?: AbortSignal, userId?: string) {
    return read(this.storage, this.key(userId), idsSchema, [])
  }
  private key(userId?: string) {
    return userId ? savedKey + ':user:' + encodeURIComponent(userId) : savedKey
  }
  async set(id: string, saved: boolean, userId?: string) {
    const key = this.key(userId)
    const ids = read(this.storage, key, idsSchema, [])
    write(this.storage, key, saved ? [...new Set([...ids, id])] : ids.filter(value => value !== id))
  }
}

export function createWorkspaceStorage(storage: Storage, mode: 'mock' | 'api') {
  const prefix = 'hearthstone:v1:' + mode
  return {
    getComparison: () => read(storage, prefix + ':compare', idsSchema, []).slice(0, 3),
    setComparison: (ids: string[]) => write(storage, prefix + ':compare', ids),
    getPreferences: () => read<z.infer<typeof preferencesSchema> | null>(storage, prefix + ':preferences', preferencesSchema, null),
    setPreferences: (value: z.infer<typeof preferencesSchema>) => write(storage, prefix + ':preferences', value),
  }
}
