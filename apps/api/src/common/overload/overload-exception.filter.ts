import { ArgumentsHost, Catch, type ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { DatabaseReadAbortedError, DatabaseStatementTimeoutError } from '@cyris/db';
import { releaseRequestAdmission } from './http-lifecycle.js';
import { ClientDisconnectedError } from './request-context.js';

/**
 * Targeted exception filter for overload/disconnect/database-timeout conditions ONLY.
 *
 * Registered after ZodExceptionFilter in AppModule (NestJS checks filters in reverse
 * registration order), so ONLY these three explicit classes match here; all ZodError,
 * 401/403 security exceptions, and domain HTTP errors pass straight through untouched.
 */
@Catch(ClientDisconnectedError, DatabaseReadAbortedError, DatabaseStatementTimeoutError)
export class OverloadExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(OverloadExceptionFilter.name);

  catch(
    exception: ClientDisconnectedError | DatabaseReadAbortedError | DatabaseStatementTimeoutError,
    host: ArgumentsHost
  ): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    if (exception instanceof DatabaseStatementTimeoutError) {
      this.logger.warn(
        `Database statement timeout (${exception.timeoutMs}ms) on ${request?.method ?? 'UNKNOWN'} ${request?.url ?? ''}`
      );

      if (reply && !reply.raw?.writableEnded && !reply.raw?.destroyed) {
        reply.header('Retry-After', '2');
        reply.code(HttpStatus.SERVICE_UNAVAILABLE).send({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          error: 'Service Unavailable',
          message: 'Database query timed out; retry shortly',
        });
      } else {
        if (reply?.raw && !reply.raw.writableEnded) {
          reply.raw.end();
        }
        releaseRequestAdmission(request);
      }
      return;
    }

    // ClientDisconnectedError or DatabaseReadAbortedError:
    // Log quietly (never emit a fake HTTP 500 stack trace for client disconnects).
    this.logger.debug(
      `Aborted read request after client disconnect: ${request?.method ?? 'UNKNOWN'} ${request?.url ?? ''}`
    );

    if (reply && !reply.raw?.writableEnded && !reply.raw?.destroyed) {
      reply.code(499).send({
        statusCode: 499,
        error: 'Client Closed Request',
        message: 'Client disconnected before response completed',
      });
    } else {
      if (reply?.raw && !reply.raw.writableEnded) {
        reply.raw.end();
      }
      releaseRequestAdmission(request);
    }
  }
}
