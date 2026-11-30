import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { EvidenceService } from './evidence.service.js';
import {
  CreateEvidenceRequestSchema,
  UpdateEvidenceRequestSchema,
  TransferEvidenceRequestSchema,
  CustodyRecipientQuerySchema,
  DispatchEvidenceRequestSchema,
  ResolveEvidenceDispatchRequestSchema,
} from '@cyris/contracts';

@Controller('events/:eventId/evidence')
@UseGuards(AuthGuard)
export class EvidenceController {
  constructor(private readonly evidenceService: EvidenceService) {}

  @Get()
  async listEvidence(
    @Param('eventId') eventId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.evidenceService.listEvidence(eventId, user);
  }

  @Post()
  async createEvidence(
    @Param('eventId') eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = CreateEvidenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.errors[0]?.message ?? 'Invalid evidence payload');
    }
    return this.evidenceService.createEvidence(eventId, parsed.data, user);
  }

  @Get(':evidenceId')
  async getEvidence(
    @Param('eventId') eventId: string,
    @Param('evidenceId') evidenceId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.evidenceService.getEvidence(eventId, evidenceId, user);
  }

  @Patch(':evidenceId')
  async updateEvidence(
    @Param('eventId') eventId: string,
    @Param('evidenceId') evidenceId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = UpdateEvidenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.errors[0]?.message ?? 'Invalid evidence update');
    }
    return this.evidenceService.updateEvidence(eventId, evidenceId, parsed.data, user);
  }

  @Get(':evidenceId/recipients')
  async recipients(@Param('eventId') eventId:string,@Param('evidenceId') evidenceId:string,@Query() query:unknown,@CurrentUser() user:AuthenticatedUser){
    const parsed=CustodyRecipientQuerySchema.safeParse(query);if(!parsed.success)throw new BadRequestException('Enter at least two search characters');
    return this.evidenceService.searchRecipients(eventId,evidenceId,parsed.data,user);
  }

  @Post(':evidenceId/transfers')
  async transferCustody(
    @Param('eventId') eventId: string,
    @Param('evidenceId') evidenceId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const parsed = TransferEvidenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.errors[0]?.message ?? 'Invalid transfer payload');
    }
    return this.evidenceService.transferCustody(eventId, evidenceId, parsed.data, user);
  }

  @Post(':evidenceId/dispatches')
  async dispatchCustody(@Param('eventId',ParseUUIDPipe) eventId:string,
    @Param('evidenceId',ParseUUIDPipe) evidenceId:string,@Body() body:unknown,@CurrentUser() user:AuthenticatedUser){
    const parsed=DispatchEvidenceRequestSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.errors[0]?.message??'Invalid dispatch');
    return this.evidenceService.dispatchCustody(eventId,evidenceId,parsed.data,user);
  }

  @Post(':evidenceId/dispatches/:dispatchId/resolve')
  async resolveCustodyDispatch(@Param('eventId',ParseUUIDPipe) eventId:string,
    @Param('evidenceId',ParseUUIDPipe) evidenceId:string,@Param('dispatchId',ParseUUIDPipe) dispatchId:string,
    @Body() body:unknown,@CurrentUser() user:AuthenticatedUser){
    const parsed=ResolveEvidenceDispatchRequestSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.errors[0]?.message??'Invalid resolution');
    return this.evidenceService.resolveCustodyDispatch(eventId,evidenceId,dispatchId,parsed.data,user);
  }

  @Get(':evidenceId/transfers')
  async getCustodyHistory(
    @Param('eventId') eventId: string,
    @Param('evidenceId') evidenceId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.evidenceService.getCustodyHistory(eventId, evidenceId, user);
  }
}
