import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { ChecklistsService } from './checklists.service.js';
import {
  ActiveChecklistQuerySchema,
  ChecklistExecutionsQuerySchema,
  ChecklistKindSchema,
  PublishTeamChecklistTemplateSchema,
  type ChecklistKind,
} from '@cyris/contracts';

@Controller('events/:eventId/checklists')
@UseGuards(AuthGuard)
export class ChecklistsController {
  constructor(private readonly checklistsService: ChecklistsService) {}

  @Get()
  async listTemplates(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query('kind') kind: string | undefined,
    @CurrentUser() user: AuthenticatedUser
  ) {
    let parsedKind: ChecklistKind | undefined;
    if (kind !== undefined) {
      const result = ChecklistKindSchema.safeParse(kind);
      if (!result.success) {
        throw new BadRequestException('Invalid checklist kind filter');
      }
      parsedKind = result.data;
    }
    return this.checklistsService.listTemplates(eventId, user, parsedKind);
  }

  @Get('active')
  async getActiveChecklist(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = ActiveChecklistQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.errors[0]?.message ?? 'Invalid active checklist query'
      );
    }
    return this.checklistsService.getActiveChecklist(eventId, user, parsed.data);
  }

  @Get('executions')
  async listExecutions(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = ChecklistExecutionsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.errors[0]?.message ?? 'Invalid checklist executions query'
      );
    }
    return this.checklistsService.listExecutions(eventId, user, parsed.data);
  }

  @Post()
  async publishTemplate(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = PublishTeamChecklistTemplateSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.errors[0]?.message ?? 'Invalid checklist template payload'
      );
    }
    return this.checklistsService.publishTemplate(eventId, parsed.data, user);
  }

  @Post(':templateId/deactivate')
  async deactivateTemplate(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.checklistsService.deactivateTemplate(eventId, templateId, user);
  }
}
