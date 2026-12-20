import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Permissions, PermissionScopes } from '@cyris/shared';
import {
  AdminAccountListQuerySchema,
  AssignAdminAccountMembershipSchema,
  CreateAdminLocalAccountSchema,
  UpdateAdminAccountSchema,
} from '@cyris/contracts';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { AuthGuard } from './guards/auth.guard.js';
import type { AuthenticatedUser } from './session.service.js';
import { AdminAccountsService } from './admin-accounts.service.js';

@Controller('admin/accounts')
@UseGuards(AuthGuard, PermissionsGuard)
@RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
export class AdminAccountsController {
  constructor(
    private readonly accounts: AdminAccountsService,
    private readonly auth: AuthorizationService
  ) {}

  private async assertPlatformManage(actor: AuthenticatedUser): Promise<void> {
    await this.auth.assertAuthorized({
      user: actor,
      permission: Permissions.PLATFORM_MANAGE,
    });
  }

  @Get()
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  async list(@Query() rawQuery: Record<string, unknown>, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertPlatformManage(actor);
    const parsed = AdminAccountListQuerySchema.safeParse(rawQuery ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid account query parameters');
    }
    return this.accounts.list(parsed.data);
  }

  @Get(':userId')
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  async detail(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertPlatformManage(actor);
    return this.accounts.getDetail(userId);
  }

  @Post()
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  @Header('Cache-Control', 'no-store')
  async create(@Body() body: unknown, @CurrentUser() actor: AuthenticatedUser) {
    await this.assertPlatformManage(actor);
    const parsed = CreateAdminLocalAccountSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message || 'Invalid local account payload');
    }
    return this.accounts.createLocal(parsed.data, actor.id);
  }

  @Patch(':userId')
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  async update(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser
  ) {
    await this.assertPlatformManage(actor);
    const parsed = UpdateAdminAccountSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message || 'Invalid account update payload');
    }
    return this.accounts.updateAccount(userId, parsed.data, actor.id);
  }

  @Post(':userId/reset-password')
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  @Header('Cache-Control', 'no-store')
  async resetPassword(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() actor: AuthenticatedUser
  ) {
    await this.assertPlatformManage(actor);
    return this.accounts.resetPassword(userId, actor.id);
  }

  @Post(':userId/revoke-sessions')
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  async revokeSessions(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() actor: AuthenticatedUser
  ) {
    await this.assertPlatformManage(actor);
    return this.accounts.revokeSessions(userId, actor.id);
  }

  @Post(':userId/memberships')
  @RequirePermission(Permissions.PLATFORM_MANAGE, PermissionScopes.PLATFORM)
  async assignMembership(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: unknown,
    @CurrentUser() actor: AuthenticatedUser
  ) {
    await this.assertPlatformManage(actor);
    const parsed = AssignAdminAccountMembershipSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0]?.message || 'Invalid exercise assignment payload');
    }
    return this.accounts.assignMembership(userId, parsed.data, actor.id);
  }
}
