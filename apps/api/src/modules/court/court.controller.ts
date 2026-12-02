import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Header,
  BadRequestException,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../authorization/guards/permissions.guard.js';
import { RequirePermission } from '../authorization/decorators/require-permission.decorator.js';
import { Permissions, PermissionScopes } from '@cyris/shared';
import { CourtService } from './court.service.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import {
  CreateCourtCaseRequestSchema,
  UpdateCourtCaseStatusRequestSchema,
  AddCourtCasePartyRequestSchema,
  CreateChargeRequestSchema,
  UpdateChargeStatusRequestSchema,
  SubmitCourtExhibitRequestSchema,
  DecideCourtExhibitRequestSchema,
  CreateCourtHearingRequestSchema,
  UpdateCourtHearingStatusRequestSchema,
  CreateCourtFilingRequestSchema,
  CreateCourtDecisionRequestSchema,
  CourtQueryFiltersSchema,
  type CourtCaseDetail,
  type CourtCaseParty,
  type Charge,
  type CourtExhibit,
  type CourtHearing,
  type CourtFiling,
  type CourtDecision,
  type CourtTimelineEvent,
} from '@cyris/contracts';
import {
  parseCreateCourtDisclosure,
  parseRevokeCourtDisclosure,
  type CourtAuditEntry,
  type CourtDisclosureItem,
  type CourtPrintableReport,
} from './court-disclosure.schemas.js';

@Controller('events/:eventId/court')
@UseGuards(AuthGuard)
export class CourtController {
  constructor(private readonly courtService: CourtService) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @RequirePermission(Permissions.COURT_CREATE, PermissionScopes.EVENT)
  async createCase(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtCaseDetail> {
    const dto = CreateCourtCaseRequestSchema.parse(body);
    return this.courtService.createCourtCase(eventId, dto, user);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async listCases(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Query() query: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const filters = CourtQueryFiltersSchema.parse(query);
    return this.courtService.listCourtCases(eventId, filters, user);
  }

  @Get(':courtCaseId')
  @Header('Cache-Control', 'private, no-store')
  async getDetail(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtCaseDetail> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    return this.courtService.getCourtCaseDetail(courtCaseId, user);
  }

  @Patch(':courtCaseId/status')
  async updateStatus(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtCaseDetail> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = UpdateCourtCaseStatusRequestSchema.parse(body);
    return this.courtService.updateStatus(courtCaseId, dto, user);
  }

  @Post(':courtCaseId/parties')
  async addParty(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtCaseParty> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = AddCourtCasePartyRequestSchema.parse(body);
    return this.courtService.addParty(courtCaseId, dto, user);
  }

  @Post(':courtCaseId/charges')
  async createCharge(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<Charge> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = CreateChargeRequestSchema.parse(body);
    return this.courtService.createCharge(courtCaseId, dto, user);
  }

  @Patch(':courtCaseId/charges/:chargeId/status')
  async updateChargeStatus(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Param('chargeId', ParseUUIDPipe) chargeId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<Charge> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = UpdateChargeStatusRequestSchema.parse(body);
    return this.courtService.updateChargeStatus(courtCaseId, chargeId, dto, user);
  }

  @Post(':courtCaseId/exhibits')
  async submitExhibit(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtExhibit> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = SubmitCourtExhibitRequestSchema.parse(body);
    return this.courtService.submitExhibit(courtCaseId, dto, user);
  }

  @Patch(':courtCaseId/exhibits/:exhibitId/decide')
  async decideExhibit(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Param('exhibitId', ParseUUIDPipe) exhibitId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtExhibit> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = DecideCourtExhibitRequestSchema.parse(body);
    return this.courtService.decideExhibit(courtCaseId, exhibitId, dto, user);
  }

  @Post(':courtCaseId/hearings')
  async createHearing(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtHearing> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = CreateCourtHearingRequestSchema.parse(body);
    return this.courtService.createHearing(courtCaseId, dto, user);
  }

  @Patch(':courtCaseId/hearings/:hearingId/status')
  async updateHearingStatus(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Param('hearingId', ParseUUIDPipe) hearingId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtHearing> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = UpdateCourtHearingStatusRequestSchema.parse(body);
    return this.courtService.updateHearingStatus(courtCaseId, hearingId, dto, user);
  }

  @Post(':courtCaseId/filings')
  async createFiling(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtFiling> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = CreateCourtFilingRequestSchema.parse(body);
    return this.courtService.createFiling(courtCaseId, dto, user);
  }

  @Post(':courtCaseId/decisions')
  async createDecision(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtDecision> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const dto = CreateCourtDecisionRequestSchema.parse(body);
    return this.courtService.createDecision(courtCaseId, dto, user);
  }

  @Get(':courtCaseId/disclosures')
  @Header('Cache-Control', 'private, no-store')
  async listDisclosures(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtDisclosureItem[]> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    return this.courtService.listDisclosures(eventId, courtCaseId, user);
  }

  @Post(':courtCaseId/disclosures')
  async discloseResource(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtDisclosureItem> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const parsed = parseCreateCourtDisclosure(body);
    if (!parsed.ok) {
      throw new BadRequestException(parsed.error);
    }
    return this.courtService.discloseResource(eventId, courtCaseId, parsed.data, user);
  }

  @Post(':courtCaseId/disclosures/:disclosureId/revoke')
  async revokeDisclosure(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @Param('disclosureId', ParseUUIDPipe) disclosureId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtDisclosureItem> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    const parsed = parseRevokeCourtDisclosure(body);
    if (!parsed.ok) {
      throw new BadRequestException(parsed.error);
    }
    return this.courtService.revokeDisclosure(eventId, courtCaseId, disclosureId, parsed.data, user);
  }

  @Get(':courtCaseId/audit')
  @Header('Cache-Control', 'private, no-store')
  async getAuditHistory(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtAuditEntry[]> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    return this.courtService.getCourtAuditHistory(eventId, courtCaseId, user);
  }

  @Get(':courtCaseId/report')
  @Header('Cache-Control', 'private, no-store')
  async getPrintableReport(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtPrintableReport> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    return this.courtService.getPrintableReport(eventId, courtCaseId, user);
  }

  @Get(':courtCaseId/timeline')
  @Header('Cache-Control', 'private, no-store')
  async getTimeline(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('courtCaseId', ParseUUIDPipe) courtCaseId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<CourtTimelineEvent[]> {
    await this.courtService.assertCaseInEvent(eventId, courtCaseId);
    return this.courtService.getCourtTimeline(courtCaseId, user);
  }
}
