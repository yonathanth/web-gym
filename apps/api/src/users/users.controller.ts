import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import {
  createUserSchema,
  updateUserSchema,
  userListQuerySchema,
  type TemporaryPasswordResponse,
  type UserDetail,
  type UserSummary,
} from "@gym/shared";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth.types.js";
import { CurrentAuth, RequirePermission } from "../auth/decorators.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { UsersService } from "./users.service.js";

@Controller("users")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermission("users.view")
  @Get()
  list(@Query(new ZodPipe(userListQuerySchema)) query: z.output<typeof userListQuerySchema>): Promise<UserSummary[]> {
    return this.users.list(query);
  }

  @RequirePermission("users.view")
  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<UserDetail> {
    return this.users.get(id);
  }

  @RequirePermission("users.manage")
  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body(new ZodPipe(createUserSchema)) body: z.output<typeof createUserSchema>): Promise<TemporaryPasswordResponse> {
    return this.users.create(auth.user, body);
  }

  @RequirePermission("users.manage")
  @Patch(":id")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateUserSchema)) body: z.output<typeof updateUserSchema>,
  ): Promise<UserDetail> {
    return this.users.update(auth.user, id, body);
  }

  @RequirePermission("users.manage")
  @Post(":id/reset-password")
  @HttpCode(HttpStatus.OK)
  resetPassword(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<TemporaryPasswordResponse> {
    return this.users.resetPassword(auth.user, id);
  }

  @RequirePermission("users.manage")
  @Post(":id/unlock")
  @HttpCode(HttpStatus.OK)
  unlock(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<UserDetail> {
    return this.users.unlock(auth.user, id);
  }

  @RequirePermission("users.manage")
  @Post(":id/reset-mfa")
  @HttpCode(HttpStatus.OK)
  resetMfa(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<UserDetail> {
    return this.users.resetMfa(auth.user, id);
  }

  @RequirePermission("users.manage")
  @Post(":id/revoke-sessions")
  @HttpCode(HttpStatus.OK)
  revokeSessions(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<{ revoked: number }> {
    return this.users.revokeSessions(auth.user, id);
  }
}
