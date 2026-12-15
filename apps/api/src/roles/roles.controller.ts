import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { roleSchema, type RoleSummary } from "@gym/shared";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequireAnyPermission, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { RolesService } from "./roles.service.js";

@Controller("roles")
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequireAnyPermission("roles.view", "users.manage")
  @Get()
  list(): Promise<RoleSummary[]> {
    return this.roles.list();
  }

  @RequirePermission("roles.view")
  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<RoleSummary> {
    return this.roles.get(id);
  }

  @RequirePermission("roles.manage")
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(roleSchema)) body: z.output<typeof roleSchema>): Promise<RoleSummary> {
    return this.roles.create(auth.user, body);
  }

  @RequirePermission("roles.manage")
  @Patch(":id")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(roleSchema)) body: z.output<typeof roleSchema>,
  ): Promise<RoleSummary> {
    return this.roles.update(auth.user, id, body);
  }

  @RequirePermission("roles.manage")
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<void> {
    return this.roles.remove(auth.user, id);
  }
}
