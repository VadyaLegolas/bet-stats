import { Module } from "@nestjs/common";

import { OperatorGuard } from "../reconciliation/operator.guard.js";
import { JournalController } from "./journal.controller.js";
import { JournalService } from "./journal.service.js";

@Module({ controllers: [JournalController], providers: [JournalService, OperatorGuard] })
export class JournalModule {}
