import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { JOURNAL_REFUSAL_CODES, parseJournalCommand, type JournalMutationResult, type JournalRefusalCode, type JournalTradesSnapshot } from "@bet-stats/domain";

import { createPrismaJournalRepository, type JournalRepository } from "./journal.repository.js";

function refusalCode(error: unknown): JournalRefusalCode | null {
  const code = (error as { code?: unknown } | null)?.code;
  return JOURNAL_REFUSAL_CODES.find((known) => known === code) ?? null;
}

/** Clients only ever see typed codes; the internal reason goes to the operator log. */
function unavailable(operation: "read" | "record", error: unknown): ServiceUnavailableException {
  new Logger("JournalService").warn(JSON.stringify({ code: "JOURNAL_UNAVAILABLE", operation, reason: error instanceof Error ? error.message : String(error) }));
  return new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
}

@Injectable()
export class JournalService implements OnModuleDestroy {
  private readonly client: PrismaClient | null;
  private readonly repository: JournalRepository | null;

  constructor(@Optional() repository?: JournalRepository) {
    this.client = repository ? null : process.env.DATABASE_URL ? createPrismaClient(process.env.DATABASE_URL) : null;
    this.repository = repository ?? (this.client ? createPrismaJournalRepository({ database: this.client }) : null);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }

  async read(): Promise<JournalTradesSnapshot> {
    if (!this.repository) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      return await this.repository.read();
    } catch (error) {
      throw unavailable("read", error);
    }
  }

  async record(query: unknown): Promise<JournalMutationResult> {
    const command = parseJournalCommand(query);
    // Only a flat record without a predecessor is accepted so far; Kelly stakes and corrections are not written yet.
    if (!command || command.action !== "RECORD" || command.stakeMode !== "FLAT" || command.supersedesPaperTradeId !== null) {
      throw new BadRequestException({ code: "INVALID_JOURNAL_COMMAND" });
    }
    if (!this.repository) throw new ServiceUnavailableException({ code: "JOURNAL_UNAVAILABLE" });
    try {
      return await this.repository.record(command);
    } catch (error) {
      const code = refusalCode(error);
      if (code === "RECEIPT_NOT_FOUND") throw new NotFoundException({ code });
      if (code === "SLOT_OCCUPIED") throw new ConflictException({ code });
      if (code !== null) throw new UnprocessableEntityException({ code });
      throw unavailable("record", error);
    }
  }
}
