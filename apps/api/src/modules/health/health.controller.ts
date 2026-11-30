import { Controller, Get, Headers, Inject, Optional, type OnModuleDestroy } from "@nestjs/common";

import { dependencyReadiness } from "@bet-stats/config";
import { createPrismaClient } from "@bet-stats/database";

import { createDependencyProbe, createRedisPing, type DependencyProbe } from "./dependency-probe.js";

type DependencyState = { postgres: boolean; redis: boolean };

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- diagnostic hook: tests inject a third argument to prove it is never projected into the response
export function projectHealth(state: DependencyState, correlationId: string, _diagnostic?: unknown) {
  const readiness = dependencyReadiness(state);
  return {
    status: readiness.ready ? "ready" as const : "not-ready" as const,
    correlationId,
    dependencies: readiness.dependencies,
  };
}

@Controller("health")
export class HealthController implements OnModuleDestroy {
  private readonly probe: DependencyProbe;
  private release: () => Promise<void> = async () => {};

  constructor(@Optional() @Inject("DEPENDENCY_PROBE") probe?: DependencyProbe) {
    if (probe) {
      this.probe = probe;
      return;
    }
    const database = process.env.DATABASE_URL ? createPrismaClient(process.env.DATABASE_URL) : null;
    const redis = process.env.REDIS_URL ? createRedisPing(process.env.REDIS_URL) : null;
    this.probe = createDependencyProbe({
      pingPostgres: database ? () => database.$queryRawUnsafe("SELECT 1") : undefined,
      pingRedis: redis?.ping,
    });
    this.release = async () => {
      redis?.close();
      await database?.$disconnect();
    };
  }

  onModuleDestroy() {
    return this.release();
  }

  @Get("live")
  liveness() {
    return { status: "alive" as const };
  }

  @Get("ready")
  async readiness(@Headers("x-correlation-id") correlationId = "not-provided") {
    return projectHealth(await this.probe.check(), correlationId);
  }
}
