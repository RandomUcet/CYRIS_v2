import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/session.service.js';
import { AIGatewayService } from './ai-gateway.service.js';
import { WritingAssistService } from './services/writing-assist.service.js';
import { CaseSummarizationService } from './services/case-summarization.service.js';
import { CatchMeUpService } from './services/catch-me-up.service.js';
import { TimelineExplainService } from './services/timeline-explain.service.js';
import {
  WritingAssistRequestSchema,
  SummarizeCaseRequestSchema,
  CatchMeUpRequestSchema,
  ExplainTimelineRequestSchema,
  type IntelligenceStatusResponse,
} from '@cyris/contracts';

@Controller('events/:eventId/intelligence')
@UseGuards(AuthGuard)
export class IntelligenceController {
  constructor(
    private readonly aiGateway: AIGatewayService,
    private readonly writingAssistService: WritingAssistService,
    private readonly caseSummarizationService: CaseSummarizationService,
    private readonly catchMeUpService: CatchMeUpService,
    private readonly timelineExplainService: TimelineExplainService
  ) {}

  @Get('status')
  async getStatus(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentUser() user: AuthenticatedUser
  ): Promise<IntelligenceStatusResponse> {
    await this.writingAssistService.assertEventAccess(eventId, user);
    return this.aiGateway.getStatus();
  }

  @Post('writing-assist')
  async assistWriting(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    await this.writingAssistService.assertEventAccess(eventId, user);
    const parsed = WritingAssistRequestSchema.parse(body);
    return this.writingAssistService.assist(parsed, user, eventId, {
      skipEventAccessCheck: true,
    });
  }

  @Post('summarize-case')
  async summarizeCase(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    await this.writingAssistService.assertEventAccess(eventId, user);
    const parsed = SummarizeCaseRequestSchema.parse(body);
    return this.caseSummarizationService.summarizeCase(user, parsed.caseId, eventId);
  }

  @Post('catch-me-up')
  async catchMeUp(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    await this.writingAssistService.assertEventAccess(eventId, user);
    const parsed = CatchMeUpRequestSchema.parse(body || {});
    return this.catchMeUpService.catchMeUp(user, eventId, parsed.period);
  }

  @Post('explain-timeline')
  async explainTimeline(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser
  ) {
    await this.writingAssistService.assertEventAccess(eventId, user);
    const parsed = ExplainTimelineRequestSchema.parse(body || {});
    return this.timelineExplainService.explain(user, eventId, parsed);
  }
}
