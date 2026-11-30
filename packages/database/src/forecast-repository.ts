import {
  evidenceComponentUnit,
  isEvidenceComponentKind,
  isEvidenceSourceRef,
  parseEvidenceProjection,
  parseEvidenceReceipt,
  parseForecastResponse,
  splitStoredForecast,
  type EvidenceProjectionDto,
  type EvidenceSourceRef,
  type ForecastFixture,
  type ForecastOrigin,
  type ForecastOrchestratorRepository,
  type ForecastPublishContext,
  type ForecastRequestDto,
  type ForecastResponseDto,
} from "@bet-stats/domain";

import type { PrismaClient } from "./client.js";
import { createDixonColesParameterProvider } from "./dixon-coles-repository.js";

/** A stored snapshot split into the public DTO and the raw material of the extended-markets read (D-02, D-04). */
export interface StoredForecastView {
  readonly dto: ForecastResponseDto;
  /** The envelope's persisted scoreMatrix value, untouched; undefined when the key is absent (legacy row). */
  readonly scoreMatrix: unknown;
  readonly state: string;
  readonly origin: ForecastOrigin;
  readonly modelVersion: string;
  /** The stored ForecastMarket rows of this snapshot as { market: events }. */
  readonly markets: Readonly<Record<string, unknown>>;
}

export interface ForecastPublicationRepository extends ForecastOrchestratorRepository {
  assertEligible(): Promise<void>;
  findFixture(fixtureId: string): Promise<ForecastFixture | null>;
  findEvidence(teamId: string, cutoff: string, opponentTeamId: string): Promise<EvidenceProjectionDto | null>;
  findOfficialLineup(fixtureId: string, cutoff: string): Promise<{ id: string } | null>;
  publish(draft: ForecastResponseDto, context?: ForecastPublishContext): Promise<ForecastResponseDto>;
  findIssued?(fixtureId: string, kind: ForecastRequestDto["kind"], cutoff: string): Promise<ForecastResponseDto | null>;
  listIssued?(fixtureId: string): Promise<readonly ForecastResponseDto[]>;
  /** Reads any snapshot by id regardless of state and origin; the caller decides what is visible. */
  findStoredForecast?(id: string): Promise<StoredForecastView | null>;
}

type StoredForecast = Record<string, unknown>;
type Component = { component: string; value: unknown; sampleSize: number; limitation: string | null; sourceTimes: unknown };

async function resolveEvidence(client: PrismaClient, teamId: string, cutoff: string, opponentTeamId: string): Promise<EvidenceProjectionDto | null> {
  // Another opponent's build never qualifies: its head-to-head meetings belong to a different pair. A build made for
  // this opponent wins over an opponent-less one at the same cutoff.
  const build = await client.evidenceBuild.findFirst({ where: { teamId, cutoff: { lte: new Date(cutoff) }, state: "PUBLISHED", OR: [{ opponentTeamId }, { opponentTeamId: null }] }, include: { components: true }, orderBy: [{ cutoff: "desc" }, { opponentTeamId: { sort: "desc", nulls: "last" } }, { publishedAt: "desc" }] });
  if (!build) return null;
  const components = build.components as Component[];
  const receipt = parseEvidenceReceipt(components.find((component) => component.component === "receipt")?.value);
  const projected: Record<string, unknown> = {};
  for (const component of components) {
    if (!isEvidenceComponentKind(component.component)) continue;
    const refs = Array.isArray(component.sourceTimes) ? component.sourceTimes.filter(isEvidenceSourceRef) as EvidenceSourceRef[] : [];
    const verified = receipt && refs.every((ref) => receipt.inputs.some((input) => isEvidenceSourceRef(input) && input.fixtureId === ref.fixtureId && input.effectiveAt === ref.effectiveAt && input.observedAt === ref.observedAt && input.payloadHash === ref.payloadHash && input.payloadBytes === ref.payloadBytes));
    projected[component.component] = { kind: component.component, value: verified ? component.value : null, unit: evidenceComponentUnit(component.component), sampleSize: component.sampleSize, limitation: verified ? component.limitation : "MISSING_TIMESTAMP", sourceRefs: verified ? refs : [] };
  }
  const utc = new Date(cutoff).toISOString();
  return parseEvidenceProjection({ teamId, requestedAsOf: cutoff, resolvedAsOfUtc: utc, cutoffBoundary: { observedAt: utc }, state: receipt ? "COMPLETE" : "LIMITED", freshness: "FRESH", buildId: build.id, publishedAt: build.publishedAt?.toISOString() ?? null, receipt, coverage: receipt?.sourceWindow ?? null, components: projected });
}

export function createPrismaForecastRepository(client: PrismaClient): ForecastPublicationRepository {
  // The persisted scoreMatrix key is removed by the one shared helper before the strict parser sees the envelope.
  const toDto = (row: StoredForecast): ForecastResponseDto => parseForecastResponse(splitStoredForecast(row.receipt).dto);
  return {
    assertEligible: async () => undefined,
    findFixture: async (id) => {
      const row = await client.fixture.findUnique({ where: { id }, select: { id: true, homeTeamId: true, awayTeamId: true, leagueId: true, kickoffUtc: true } });
      return row ? { ...row, canonicalIdentityResolved: Boolean(row.homeTeamId && row.awayTeamId) } : null;
    },
    findEvidence: (teamId, cutoff, opponentTeamId) => resolveEvidence(client, teamId, cutoff, opponentTeamId),
    findDixonColesParameters: createDixonColesParameterProvider(client).findDixonColesParameters,
    findOfficialLineup: async (fixtureId, cutoff) => client.lineupObservation.findFirst({ where: { fixtureId, status: "OFFICIAL_CONFIRMED", confirmedAt: { lte: new Date(cutoff) }, observation: { observedAt: { lte: new Date(cutoff) }, externalIdentity: fixtureId } }, orderBy: { confirmedAt: "desc" }, select: { id: true } }),
    findIssued: async (fixtureId, kind, cutoff) => {
      const row = await client.forecastSnapshot.findFirst({ where: { fixtureId, kind, cutoff: new Date(cutoff), state: "ISSUED", origin: "PRODUCTION" }, orderBy: { revision: "desc" } });
      return row ? toDto(row as unknown as StoredForecast) : null;
    },
    listIssued: async (fixtureId) => (await client.forecastSnapshot.findMany({ where: { fixtureId, state: "ISSUED", origin: "PRODUCTION" }, orderBy: [{ issuedAt: "desc" }, { cutoff: "desc" }, { revision: "desc" }, { id: "asc" }] })).map((row) => toDto(row as unknown as StoredForecast)),
    findStoredForecast: async (id) => {
      const row = await client.forecastSnapshot.findUnique({ where: { id }, include: { markets: true } });
      if (!row) return null;
      const { dto, scoreMatrix } = splitStoredForecast(row.receipt);
      return {
        dto: parseForecastResponse(dto), scoreMatrix, state: row.state, origin: row.origin, modelVersion: row.modelVersion,
        markets: Object.fromEntries(row.markets.map((market) => [market.market, market.probabilities])),
      };
    },
    publish: async (draft, context) => {
      // The identity deliberately has no origin: a collision returns the existing snapshot unchanged,
      // whichever origin it has, and nothing is ever updated or re-labelled (D-02).
      const identity = { fixtureId: draft.fixtureId, kind: draft.kind, cutoff: new Date(draft.cutoff), modelHash: draft.modelHash, configHash: draft.configHash, inputHash: draft.inputHash, evidenceFingerprint: draft.evidenceFingerprint, state: "ISSUED" as const };
      const existing = await client.forecastSnapshot.findFirst({ where: identity });
      if (existing) return toDto(existing as unknown as StoredForecast);
      try {
        return await client.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${draft.fixtureId}:${draft.kind}`}, 0))`;
          const converged = await tx.forecastSnapshot.findFirst({ where: identity });
          if (converged) return toDto(converged as unknown as StoredForecast);
          // The guard trigger and the unique keys require a contiguous chain per (fixtureId, kind), so the
          // revision chain is physical and shared by every origin; origin controls visibility only.
          const latest = await tx.forecastSnapshot.findFirst({ where: { fixtureId: draft.fixtureId, kind: draft.kind }, orderBy: { revision: "desc" } });
          const revision = (latest?.revision ?? 0) + 1;
          const response = { ...draft, revision };
          await tx.forecastSnapshot.create({ data: {
            id: response.id, fixtureId: response.fixtureId, kind: response.kind, state: "ISSUED", origin: context?.origin ?? "PRODUCTION", revision, supersedesForecastId: latest?.id ?? null,
            officialLineupObservationId: response.officialLineupObservationId, cutoff: new Date(response.cutoff), modelVersion: response.modelVersion,
            modelHash: response.modelHash, configVersion: response.configVersion, configHash: response.configHash, inputHash: response.inputHash,
            evidenceFingerprint: response.evidenceFingerprint, sourceRefs: response.receipt.sourceRefs as never, probabilities: response.probabilities as never,
            confidence: response.confidence as never, assumptions: response.assumptions as never, receipt: (context?.scoreMatrix ? { ...response, scoreMatrix: context.scoreMatrix } : response) as never, issuedAt: new Date(response.issuedAt),
            markets: { create: Object.entries(response.probabilities).map(([market, probabilities]) => ({ market, probabilities: probabilities as never })) },
          } });
          return parseForecastResponse(response);
        });
      } catch (error) {
        const collision = await client.forecastSnapshot.findFirst({ where: identity });
        if (collision) return toDto(collision as unknown as StoredForecast);
        throw error;
      }
    },
  };
}
