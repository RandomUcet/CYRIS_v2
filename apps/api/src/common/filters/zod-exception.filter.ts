import { ArgumentsHost, Catch, HttpStatus } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

export interface SafeValidationIssue {
  path: string;
  message: string;
}

interface ZodLikeIssue {
  path?: ReadonlyArray<string | number>;
  message?: unknown;
}

interface ZodLikeError {
  name: string;
  issues: ReadonlyArray<ZodLikeIssue>;
}

/**
 * Structural guard for ZodError that works across package boundaries without
 * relying on a single shared Zod class identity.
 */
export function isZodError(exception: unknown): exception is ZodLikeError {
  if (!exception || typeof exception !== 'object') {
    return false;
  }
  const candidate = exception as { name?: unknown; issues?: unknown };
  return candidate.name === 'ZodError' && Array.isArray(candidate.issues);
}

/**
 * Formats Zod issues to safe field path + message entries with no internal details.
 */
export function formatZodIssues(issues: ReadonlyArray<ZodLikeIssue>): SafeValidationIssue[] {
  return issues.slice(0, 50).map((issue) => ({
    path: Array.isArray(issue.path) ? issue.path.map(String).join('.') : '',
    message: typeof issue.message === 'string' ? issue.message : 'Invalid value',
  }));
}

@Catch()
export class ZodExceptionFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    if (!isZodError(exception)) {
      super.catch(exception, host);
      return;
    }

    const payload = {
      statusCode: HttpStatus.BAD_REQUEST,
      error: 'Bad Request',
      message: 'Validation failed',
      issues: formatZodIssues(exception.issues),
    };

    const applicationRef =
      this.applicationRef || (this.httpAdapterHost && this.httpAdapterHost.httpAdapter);
    const response = host.switchToHttp().getResponse();

    if (applicationRef) {
      if (!applicationRef.isHeadersSent(response)) {
        applicationRef.reply(response, payload, HttpStatus.BAD_REQUEST);
      } else {
        applicationRef.end(response);
      }
      return;
    }

    // Fallback for direct filter invocation in unit tests without HttpAdapterHost
    if (response && typeof response.status === 'function' && typeof response.send === 'function') {
      response.status(HttpStatus.BAD_REQUEST).send(payload);
    } else if (response && typeof response.code === 'function' && typeof response.send === 'function') {
      response.code(HttpStatus.BAD_REQUEST).send(payload);
    }
  }
}
