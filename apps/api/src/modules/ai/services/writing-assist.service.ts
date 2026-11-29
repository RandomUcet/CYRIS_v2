import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { AIGatewayService } from '../ai-gateway.service.js';
import { DatabaseService } from '../../database/database.service.js';
import { AuthorizationService } from '../../authorization/authorization.service.js';
import { RateLimitService } from '../../auth/rate-limit.service.js';
import type { AuthenticatedUser } from '../../auth/session.service.js';
import { eventMemberships, MembershipStatus, users } from '@cyris/db';
import { Permissions } from '@cyris/shared';
import type { WritingAssistRequest, WritingAssistResponse } from '@cyris/contracts';
import { WritingAssistAction } from '@cyris/contracts';

export const WRITING_ASSIST_RATE_LIMIT = {
  maxAttempts: 20,
  windowSeconds: 60,
} as const;

@Injectable()
export class WritingAssistService {
  private readonly logger = new Logger(WritingAssistService.name);

  constructor(
    private readonly aiGateway: AIGatewayService,
    private readonly databaseService: DatabaseService,
    private readonly authorizationService: AuthorizationService,
    private readonly rateLimitService: RateLimitService
  ) {}

  /**
   * Enforces that the caller is an active platform administrator or an active
   * member of the target exercise event before accessing intelligence routes.
   */
  async assertEventAccess(eventId: string, user: AuthenticatedUser): Promise<void> {
    if (!user || user.status !== 'ACTIVE') {
      throw new ForbiddenException('Forbidden: Active user account required.');
    }

    const isPlatformAdmin = await this.authorizationService.authorize({
      user,
      permission: Permissions.PLATFORM_MANAGE,
    });
    if (isPlatformAdmin) {
      return;
    }

    const [membership] = await this.databaseService.client
      .select({ id: eventMemberships.id })
      .from(eventMemberships)
      .innerJoin(users, eq(users.id, eventMemberships.userId))
      .where(
        and(
          eq(eventMemberships.eventId, eventId),
          eq(eventMemberships.userId, user.id),
          eq(eventMemberships.status, MembershipStatus.ACTIVE),
          eq(users.status, 'ACTIVE')
        )
      )
      .limit(1);

    if (!membership) {
      throw new ForbiddenException(
        'Forbidden: Active exercise membership is required to access intelligence endpoints.'
      );
    }
  }

  async assist(
    params: WritingAssistRequest,
    user: AuthenticatedUser,
    eventId: string,
    options?: { skipEventAccessCheck?: boolean }
  ): Promise<WritingAssistResponse> {
    if (!options?.skipEventAccessCheck) {
      await this.assertEventAccess(eventId, user);
    }

    await this.rateLimitService.enforceLimit({
      bucket: 'intelligence-writing-assist',
      subject: user.id,
      maxAttempts: WRITING_ASSIST_RATE_LIMIT.maxAttempts,
      windowSeconds: WRITING_ASSIST_RATE_LIMIT.windowSeconds,
      message: 'Too many writing assistant requests. Please try again later.',
    });

    const systemPrompt = `You are the CYRIS Operational Intelligence Writing Assistant for Czech Cybertron.
You assist emergency responders, cyber investigators, forensics analysts, and court officers with writing and reviewing operational texts.

CRITICAL FACTUAL INTEGRITY RULES:
1. PRESERVE FACTUAL UNCERTAINTY: You MUST strictly preserve all degrees of uncertainty, speculation, and qualification.
   - If the input contains phrases like "asi", "možná", "pravděpodobně", "maybe", "alleged", "suspected", or "unconfirmed", you must NEVER convert them into confirmed facts.
   - Example: "asi to usb patri novakovi" must be rewritten as "The USB flash drive allegedly/potentially belongs to Novák" (or Czech: "USB disk zřejmě patří panu Novákovi"), NEVER "The USB belongs to Novák".
2. NO HALLUCINATION: Do not invent names, dates, IPs, evidence codes, or laboratory findings that do not appear in the input.
3. CONTEXT INTEGRITY: Keep technical indicators (hashes, IPs, codes, file names) exactly as provided.
4. TONE: Professional, objective, institutional European operational tone.
5. DRAFT STATUS: The output is an uncommitted DRAFT suggestion for human review.`;

    let instruction = '';
    switch (params.action) {
      case WritingAssistAction.IMPROVE:
        instruction =
          'Improve the following text for clarity, professional structure, and flow while retaining all facts and uncertainty:';
        break;
      case WritingAssistAction.CONCISE:
        instruction =
          'Make the following operational text concise, structured, and rapid to read without omitting critical details or changing certainty:';
        break;
      case WritingAssistAction.FORMAL:
        instruction =
          'Rewrite the following text into formal institutional language suitable for an official cyber investigation record or court report:';
        break;
      case WritingAssistAction.CORRECT_LANGUAGE:
        instruction =
          'Correct typos, punctuation, and grammatical mistakes in the text while keeping original terminology and structure intact:';
        break;
      case WritingAssistAction.TRANSLATE_CS_EN:
        instruction =
          params.targetLanguage === 'en'
            ? 'Translate the following text from Czech to professional English, preserving all technical terminology and uncertainty:'
            : 'Translate the following text into professional Czech, preserving all technical terminology and uncertainty:';
        break;
      default:
        instruction = 'Review and polish the following operational text:';
    }

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      {
        role: 'user' as const,
        content: `${instruction}\n\n[CONTEXT: ${params.context || 'operational text'}]\n\n"""\n${params.text}\n"""\n\nProvide only the drafted replacement text without conversational prefixes or commentary.`,
      },
    ];

    const result = await this.aiGateway.execute({
      userId: user.id,
      eventId,
      operationType: 'WRITING_ASSIST',
      promptTemplateVersion: '1.0',
      messages,
      options: {
        temperature: 0.2,
        maxTokens: 768,
        reasoning: 'disabled',
      },
    });

    return {
      draft: result.text.trim(),
      status: 'DRAFT',
      action: params.action,
      preservedUncertainty: true,
      model: result.model,
      durationMs: result.durationMs,
    };
  }
}
