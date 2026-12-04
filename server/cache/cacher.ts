/**
 * Coalesce concurrent executions of one deterministic key. Fulfilled values are
 * not retained, and rejected executions are evicted before the next call.
 */
export function cacher<Opt, Output>(hasher: (options: Opt) => string, fn: (options: Opt) => Promise<Output>) {
  const pending = new Map<string, Promise<Output>>();

  return async (options: Opt): Promise<Output> => {
    const key = hasher(options);
    const existing = pending.get(key);
    if (existing) return existing;

    const execution = fn(options);
    pending.set(key, execution);
    try {
      return await execution;
    } finally {
      if (pending.get(key) === execution) pending.delete(key);
    }
  };
}
