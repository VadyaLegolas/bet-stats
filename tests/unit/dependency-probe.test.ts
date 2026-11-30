import { describe, expect, it, vi } from "vitest";

import { createDependencyProbe, createRedisPing } from "../../apps/api/src/modules/health/dependency-probe.js";
import { HealthController } from "../../apps/api/src/modules/health/health.controller.js";
import { createPrismaOperationsRepository } from "../../apps/api/src/modules/operations/operations.service.js";

const up = async () => "ok";
const down = async () => { throw new Error("redis://user:secret@host refused"); };

describe("dependency probe", () => {
  it("reports each dependency from its own ping", async () => {
    await expect(createDependencyProbe({ pingPostgres: up, pingRedis: down }).check()).resolves.toEqual({ postgres: true, redis: false });
    await expect(createDependencyProbe({ pingPostgres: down, pingRedis: up }).check()).resolves.toEqual({ postgres: false, redis: true });
  });

  it("reports an unconfigured dependency as unavailable", async () => {
    await expect(createDependencyProbe({}).check()).resolves.toEqual({ postgres: false, redis: false });
  });

  it("treats a ping that never answers as unavailable", async () => {
    const hang = () => new Promise<never>(() => {});
    await expect(createDependencyProbe({ pingPostgres: hang, pingRedis: up, timeoutMs: 10 }).check()).resolves.toEqual({ postgres: false, redis: true });
  });

  it("fails fast against a Redis port nobody listens on", async () => {
    const redis = createRedisPing("redis://127.0.0.1:1");
    try {
      await expect(createDependencyProbe({ pingRedis: redis.ping, timeoutMs: 500 }).check()).resolves.toEqual({ postgres: false, redis: false });
    } finally {
      redis.close();
    }
  });
});

describe("readiness consumers", () => {
  it("answers /health/ready from the probe and ignores the former environment flags", async () => {
    vi.stubEnv("POSTGRES_READY", "true");
    vi.stubEnv("REDIS_READY", "true");
    try {
      const controller = new HealthController({ check: async () => ({ postgres: false, redis: false }) });
      await expect(controller.readiness("correlation-1")).resolves.toMatchObject({ status: "not-ready", dependencies: { postgres: "unavailable", redis: "unavailable" } });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("answers the operator overview readiness from real pings", async () => {
    const database = { $queryRawUnsafe: vi.fn(up) } as never;
    await expect(createPrismaOperationsRepository(database, () => new Date(0), up).readiness()).resolves.toEqual({ postgres: true, redis: true, checkedAt: new Date(0) });
    await expect(createPrismaOperationsRepository(database, () => new Date(0), down).readiness()).resolves.toMatchObject({ postgres: true, redis: false });
    await expect(createPrismaOperationsRepository(database).readiness()).resolves.toMatchObject({ redis: false });
  });
});
