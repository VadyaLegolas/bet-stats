import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { BadRequestException, Injectable, Logger, Optional, ServiceUnavailableException, type OnModuleDestroy } from "@nestjs/common";
import { readBackupConfig, readTelegramConfig } from "@bet-stats/config";
import { createPrismaClient, readSettingsEnv, type PrismaClient } from "@bet-stats/database";
import { describeSettings, displayTimeZone, parseSettingCommand, type SettingsResponse } from "@bet-stats/domain";

const STRENGTH_HISTORY = resolve(import.meta.dirname, "../../../../..", ".cache/openfootball");
const present = (name: string): boolean => Boolean(process.env[name]?.trim());

/** Clients only ever see typed codes; the internal reason goes to the operator log. */
function unavailable(error: unknown): ServiceUnavailableException {
  new Logger("SettingsService").warn(JSON.stringify({ code: "SETTINGS_UNAVAILABLE", reason: error instanceof Error ? error.message : String(error) }));
  return new ServiceUnavailableException({ code: "SETTINGS_UNAVAILABLE" });
}

/** The only writer of the OperatorSetting table. */
@Injectable()
export class SettingsService implements OnModuleDestroy {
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

  async read(): Promise<SettingsResponse> {
    try {
      const backups = readBackupConfig(process.env);
      return {
        settings: describeSettings(process.env, await this.prisma.operatorSetting.findMany()),
        keys: {
          footballData: present("FOOTBALL_DATA_API_TOKEN"),
          apiFootball: present("API_FOOTBALL_API_KEY"),
          openRouter: present("OPENROUTER_API_KEY"),
          propLine: present("PROPLINE_API_KEY"),
          telegram: readTelegramConfig(process.env) !== undefined,
        },
        backupsConfigured: backups.enabled && Boolean(backups.dir),
        strengthHistoryReady: existsSync(STRENGTH_HISTORY),
      };
    } catch (error) {
      throw unavailable(error);
    }
  }

  async write(query: unknown): Promise<void> {
    const command = parseSettingCommand(query);
    if (command === null) throw new BadRequestException({ code: "INVALID_SETTING" });
    const { key } = command;
    try {
      if (command.action === "reset") await this.prisma.operatorSetting.deleteMany({ where: { key } });
      else await this.prisma.operatorSetting.upsert({ where: { key }, create: { key, value: command.value }, update: { value: command.value } });
    } catch (error) {
      throw unavailable(error);
    }
  }

  async timeZone(): Promise<string> {
    try {
      return displayTimeZone(await readSettingsEnv(this.prisma, process.env));
    } catch (error) {
      throw unavailable(error);
    }
  }
}
