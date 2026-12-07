import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  Req,
  ParseUUIDPipe,
  UseGuards,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  LegalSourceInputSchema,
  LegalSearchSchema,
  LegalResearchInputSchema,
  LegalBulkImportSchema,
  LegalBrowseQuerySchema,
  LegalActProvisionsQuerySchema,
  LegalCompareQuerySchema,
  CreateLegalResearchNoteSchema,
  UpdateLegalResearchNoteSchema,
  AttachLegalResearchNoteSchema,
} from '@cyris/contracts';
import { AuthGuard, type CyrisRequest } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { LegalLibraryService } from './legal-library.service.js';

@Controller('events/:eventId/legal-library')
@UseGuards(AuthGuard)
export class LegalLibraryController {
  constructor(private readonly library: LegalLibraryService) {}

  private denyPreviewWrite(req: CyrisRequest) {
    if (req.viewAs) throw new ForbiddenException('Action unavailable in preview mode');
  }

  @Get()
  search(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ) {
    const p = LegalSearchSchema.safeParse(query);
    if (!p.success) throw new BadRequestException('Invalid search');
    return this.library.search(eventId, user, p.data.q, p.data.asOf);
  }

  @Get('coverage')
  coverage(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.library.getCoverage(eventId, user);
  }

  @Get('catalog/acts')
  listCatalogActs(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') q?: string,
  ) {
    return this.library.listCatalogActs(eventId, user, typeof q === 'string' ? q.slice(0, 160) : '');
  }

  @Get('catalog/act-versions')
  listActVersions(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('act') act?: string,
  ) {
    if (typeof act !== 'string' || !/^\d{1,5}\/\d{4}$/.test(act.trim())) {
      throw new BadRequestException('Invalid Czech act identifier');
    }
    return this.library.listActVersions(eventId, user, act.trim());
  }

  @Get('catalog/act-provisions')
  getActProvisions(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, unknown>,
  ) {
    const act = typeof query.act === 'string' ? query.act.trim() : '';
    if (!/^\d{1,5}\/\d{4}$/.test(act)) {
      throw new BadRequestException('Invalid Czech act identifier');
    }
    const p = LegalActProvisionsQuerySchema.safeParse({ asOf: query.asOf, q: query.q });
    if (!p.success) throw new BadRequestException('Invalid act provisions query');
    return this.library.getActProvisions(eventId, user, act, p.data.asOf, p.data.q);
  }

  @Get('browse')
  browse(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ) {
    const p = LegalBrowseQuerySchema.safeParse(query);
    if (!p.success) throw new BadRequestException('Invalid legal browse query');
    return this.library.browse(eventId, user, p.data.q, p.data.asOf, p.data.origin);
  }

  @Get('compare')
  compare(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ) {
    const p = LegalCompareQuerySchema.safeParse(query);
    if (!p.success) throw new BadRequestException('Invalid version comparison query');
    return this.library.compareProvision(
      eventId,
      user,
      p.data.act,
      p.data.provision,
      p.data.fromDate,
      p.data.toDate,
    );
  }

  @Get('attachable-cases')
  listAttachableCases(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.library.listAttachableCases(eventId, user);
  }

  @Get('notes')
  listNotes(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('targetType') targetType?: string,
    @Query('targetId') targetId?: string,
  ) {
    const filter =
      (targetType === 'COURT_CASE' || targetType === 'INVESTIGATION_CASE') &&
      typeof targetId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(targetId)
        ? { targetType: targetType as 'COURT_CASE' | 'INVESTIGATION_CASE', targetId }
        : undefined;
    return this.library.listNotes(eventId, user, filter);
  }

  @Post('notes')
  createNote(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = CreateLegalResearchNoteSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid research note');
    return this.library.createNote(eventId, user, p.data);
  }

  @Patch('notes/:noteId')
  updateNote(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = UpdateLegalResearchNoteSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid research note update');
    return this.library.updateNote(eventId, user, noteId, p.data);
  }

  @Delete('notes/:noteId')
  deleteNote(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
  ) {
    this.denyPreviewWrite(req);
    return this.library.deleteNote(eventId, user, noteId);
  }

  @Post('notes/:noteId/attach')
  attachNote(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = AttachLegalResearchNoteSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid case attachment request');
    return this.library.attachNote(eventId, user, noteId, p.data);
  }

  @Post()
  add(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = LegalSourceInputSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid source or effective dates');
    return this.library.add(eventId, user, p.data);
  }

  @Post('bulk')
  bulk(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = LegalBulkImportSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid import batch');
    return this.library.bulkImport(eventId, user, p.data.sources);
  }

  @Post('research')
  research(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: CyrisRequest,
    @Body() body: unknown,
  ) {
    this.denyPreviewWrite(req);
    const p = LegalResearchInputSchema.safeParse(body);
    if (!p.success) throw new BadRequestException('Invalid research request');
    return this.library.research(eventId, user, p.data);
  }
}
