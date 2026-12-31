import { Module } from "@nestjs/common";
import { ImportsController, PastInvoicesController } from "./imports.controller.js";
import { ImportsService } from "./imports.service.js";

@Module({ controllers: [ImportsController, PastInvoicesController], providers: [ImportsService] })
export class ImportsModule {}
