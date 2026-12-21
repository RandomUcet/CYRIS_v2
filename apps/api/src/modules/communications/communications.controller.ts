import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  ParseUUIDPipe,
  UseGuards,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  CommunicationFolderSchema,
  CreateInternalMessageSchema,
  UpdateInternalDraftSchema,
  ReplyInternalThreadSchema,
  SendOutboundEmailSchema,
  ReconcileOutboundEmailSchema,
  RecoverInterruptedOutboundEmailSchema,
} from '@cyris/contracts';
import { AuthGuard, type CyrisRequest } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { CommunicationsService } from './communications.service.js';

@Controller('events/:eventId/communications')
@UseGuards(AuthGuard)
export class CommunicationsController {
  constructor(private readonly comms: CommunicationsService) {}

  private denyPreviewWrite(req: CyrisRequest) {
    if (req.viewAs) throw new ForbiddenException('Communications mutations unavailable in preview mode');
  }

  @Get('directory')
  directory(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comms.getDirectory(eventId, user);
  }

  @Get('threads')
  listThreads(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('folder') folder?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    const parsedFolder = CommunicationFolderSchema.safeParse(folder ?? 'INBOX');
    if (!parsedFolder.success) throw new BadRequestException('Invalid folder');
    let parsedUnreadOnly = false;
    if (unreadOnly === undefined || unreadOnly === '' || unreadOnly === 'false' || unreadOnly === '0') {
      parsedUnreadOnly = false;
    } else if (unreadOnly === 'true' || unreadOnly === '1') {
      parsedUnreadOnly = true;
    } else {
      throw new BadRequestException('Invalid unreadOnly filter');
    }
    const parsedPage = page ? Number.parseInt(page, 10) : 1;
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 25;
    return this.comms.listThreads(
      eventId,
      user,
      parsedFolder.data,
      typeof q === 'string' ? q.slice(0, 160) : '',
      Number.isFinite(parsedPage) ? parsedPage : 1,
      Number.isFinite(parsedLimit) ? parsedLimit : 25,
      parsedUnreadOnly,
    );
  }

  @Get('threads/:threadId')
  getThread(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comms.getThread(eventId, user, threadId);
  }

  @Post('messages')
  createMessage(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = CreateInternalMessageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid internal message payload');
    return this.comms.createMessage(eventId, user, parsed.data);
  }

  @Patch('drafts/:messageId')
  updateDraft(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = UpdateInternalDraftSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid draft update payload');
    return this.comms.updateDraft(eventId, user, messageId, parsed.data);
  }

  @Post('drafts/:messageId/send')
  sendDraft(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
  ) {
    this.denyPreviewWrite(req);
    return this.comms.sendDraft(eventId, user, messageId);
  }

  @Delete('drafts/:messageId')
  deleteDraft(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
  ) {
    this.denyPreviewWrite(req);
    return this.comms.deleteDraft(eventId, user, messageId);
  }

  @Post('threads/:threadId/reply')
  reply(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = ReplyInternalThreadSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid reply payload');
    return this.comms.replyToThread(eventId, user, threadId, parsed.data);
  }

  @Post('threads/:threadId/archive')
  archive(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: { archived?: boolean },
  ) {
    this.denyPreviewWrite(req);
    return this.comms.setThreadArchived(eventId, user, threadId, Boolean(body?.archived ?? true));
  }

  @Get('outbound-email')
  listOutbound(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.comms.listOutboundDispatches(eventId, user);
  }

  @Post('outbound-email')
  sendOutbound(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = SendOutboundEmailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid outbound email dispatch request');
    return this.comms.sendOutboundEmail(eventId, user, parsed.data);
  }

  @Post('outbound-email/:dispatchId/retry')
  retryOutbound(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('dispatchId', ParseUUIDPipe) dispatchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
  ) {
    this.denyPreviewWrite(req);
    return this.comms.retryOutboundEmail(eventId, user, dispatchId);
  }

  @Post('outbound-email/:dispatchId/reconcile')
  reconcileOutbound(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('dispatchId', ParseUUIDPipe) dispatchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = ReconcileOutboundEmailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid reconciliation payload');
    return this.comms.reconcileOutboundEmail(eventId, user, dispatchId, parsed.data);
  }

  @Post('outbound-email/:dispatchId/recover-interrupted')
  recoverInterruptedOutbound(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('dispatchId', ParseUUIDPipe) dispatchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const parsed = RecoverInterruptedOutboundEmailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid interrupted-process recovery payload');
    return this.comms.recoverInterruptedOutboundEmail(eventId, user, dispatchId, parsed.data);
  }
}
