import { BadRequestException, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException, type OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient } from "@bet-stats/database";
import { parseBetCommand, type BetCommand, type BetCurrency, type BetDraft, type BetListResponse } from "@bet-stats/domain";

const draftData = (bet: BetDraft) => ({
  placedOn: new Date(`${bet.placedOn}T00:00:00Z`),
  selection: bet.selection,
  odds: bet.odds,
  stake: bet.stake,
  currency: bet.currency,
});

/** Clients only ever see typed codes; the internal reason goes to the operator log. */
function unavailable(error: unknown): ServiceUnavailableException {
  new Logger("BetsService").warn(JSON.stringify({ code: "BETS_UNAVAILABLE", reason: error instanceof Error ? error.message : String(error) }));
  return new ServiceUnavailableException({ code: "BETS_UNAVAILABLE" });
}

/** The only door to the Bet table. */
@Injectable()
export class BetsService implements OnModuleDestroy {
  private client: PrismaClient | undefined;

  constructor(@Optional() client?: PrismaClient) {
    this.client = client;
  }

  private get prisma(): PrismaClient {
    return (this.client ??= createPrismaClient());
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.$disconnect();
  }

  async list(): Promise<BetListResponse> {
    try {
      const rows = await this.prisma.bet.findMany({ orderBy: [{ placedOn: "desc" }, { createdAt: "desc" }] });
      return {
        bets: rows.map((row) => ({
          id: row.id,
          placedOn: row.placedOn.toISOString().slice(0, 10),
          selection: row.selection,
          odds: row.odds.toFixed(3),
          stake: row.stake.toFixed(2),
          currency: row.currency as BetCurrency,
          status: row.status,
          payout: row.payout?.toFixed(2) ?? null,
          closingOdds: row.closingOdds?.toFixed(3) ?? null,
        })),
      };
    } catch (error) {
      throw unavailable(error);
    }
  }

  async write(query: unknown): Promise<void> {
    const command = parseBetCommand(query);
    if (command === null) throw new BadRequestException({ code: "INVALID_BET_COMMAND" });
    let found: boolean;
    try {
      found = await this.apply(command);
    } catch (error) {
      throw unavailable(error);
    }
    if (!found) throw new NotFoundException({ code: "BET_NOT_FOUND" });
  }

  private async apply(command: BetCommand): Promise<boolean> {
    if (command.action === "create") {
      // The client chooses the id, so a repeated submit adds nothing.
      await this.prisma.bet.createMany({ data: [{ id: command.bet.id, ...draftData(command.bet) }], skipDuplicates: true });
      return true;
    }
    if (command.action === "update") {
      return (await this.prisma.bet.updateMany({ where: { id: command.bet.id }, data: draftData(command.bet) })).count > 0;
    }
    if (command.action === "settle") {
      return (await this.prisma.bet.updateMany({ where: { id: command.id }, data: { status: command.status, payout: command.payout } })).count > 0;
    }
    if (command.action === "closing") {
      return (await this.prisma.bet.updateMany({ where: { id: command.id }, data: { closingOdds: command.closingOdds } })).count > 0;
    }
    // A repeated delete is already done, not an error.
    await this.prisma.bet.deleteMany({ where: { id: command.id } });
    return true;
  }
}
