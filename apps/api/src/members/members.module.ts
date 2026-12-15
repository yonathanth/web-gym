import { Global, Module } from "@nestjs/common";
import { CheckInService } from "./check-in.service.js";
import { DayPassesService } from "./day-passes.service.js";
import { CheckInsController, DayPassesController, MembersController, MembershipsController, PlansController } from "./members.controller.js";
import { MembersService } from "./members.service.js";
import { MembershipsService } from "./memberships.service.js";
import { PlansService } from "./plans.service.js";

@Global()
@Module({
  controllers: [PlansController, MembersController, MembershipsController, CheckInsController, DayPassesController],
  providers: [PlansService, MembersService, MembershipsService, DayPassesService, CheckInService],
  exports: [MembershipsService, DayPassesService],
})
export class MembersModule {}
