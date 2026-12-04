export class SharedOperations<T> {
  private pending = new Map<string, {controller: AbortController; listeners: number; result: Promise<T>}>();

  async run(key: string, perform: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    let entry = this.pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      const result = Promise.resolve().then(() => perform(controller.signal)).finally(() => {
        if (this.pending.get(key)?.controller === controller) this.pending.delete(key);
      });
      entry = {controller, listeners: 0, result};
      this.pending.set(key, entry);
    }
    entry.listeners++;
    let abort: (() => void) | undefined;
    try {
      if (!signal) return await entry.result;
      const aborted = new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, {once: true});
        if (signal.aborted) abort();
      });
      return await Promise.race([entry.result, aborted]);
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      entry.listeners--;
      if (!entry.listeners && this.pending.get(key) === entry) {
        this.pending.delete(key);
        entry.controller.abort();
      }
    }
  }
}

export class ExpiringCache<T> {
  private entries = new Map<string, {value: T; expires: number}>();
  constructor(private cap: number, private duration: number) {}
  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= Date.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T) {
    this.entries.delete(key);
    this.entries.set(key, {value, expires: Date.now() + this.duration});
    for (const [oldKey, entry] of this.entries) {
      if (this.entries.size <= this.cap && entry.expires > Date.now()) break;
      this.entries.delete(oldKey);
    }
  }
}
