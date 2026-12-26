import { Module } from "@nestjs/common";

import { ResultsSyncService } from "./results-sync.service.js";

@Module({ providers: [ResultsSyncService], exports: [ResultsSyncService] })
export class ResultsSyncModule {}
