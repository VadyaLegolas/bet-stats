import { Redis } from "ioredis";

/** Longest wait for one dependency before it counts as unavailable. */
const DEFAULT_PROBE_TIMEOUT_MS = 2_000;

export type Ping = () => Promise<unknown>;

export interface DependencyProbe {
  check(): Promise<{ postgres: boolean; redis: boolean }>;
}

/** True only when the ping answers in time. The failure itself is never reported: it can carry a connection string. */
export async function answers(ping: Ping | undefined, timeoutMs = DEFAULT_PROBE_TIMEOUT_MS): Promise<boolean> {
  if (!ping) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); });
  try {
    return await Promise.race([ping().then(() => true, () => false), expired]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createDependencyProbe(input: { pingPostgres?: Ping | undefined; pingRedis?: Ping | undefined; timeoutMs?: number }): DependencyProbe {
  return {
    async check() {
      const [postgres, redis] = await Promise.all([answers(input.pingPostgres, input.timeoutMs), answers(input.pingRedis, input.timeoutMs)]);
      return { postgres, redis };
    },
  };
}

/** A Redis PING over its own connection, opened on the first call so that module load never touches Redis. */
export function createRedisPing(url: string): { ping: Ping; close: () => void } {
  let client: Redis | undefined;
  return {
    ping() {
      if (!client) {
        client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
        // An unreachable server surfaces through the failed ping, not through a crash.
        client.on("error", () => {});
      }
      return client.ping();
    },
    close() {
      client?.disconnect();
      client = undefined;
    },
  };
}
