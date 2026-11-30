import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type Observable, finalize } from 'rxjs';
import { getRequestLifecycleState, releaseRequestAdmission } from './http-lifecycle.js';

/**
 * Ensures admission slots are deterministically released once a NestJS route handler
 * finishes executing — even if the client disconnected mid-flight (so Fastify's `finish`
 * event never fires) and AFTER any active mutation finishes committing to PostgreSQL.
 */
@Injectable()
export class HttpLifecycleInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    return next.handle().pipe(
      finalize(() => {
        const state = getRequestLifecycleState(request);
        if (state && (state.ctx.disconnected || reply?.raw?.destroyed)) {
          releaseRequestAdmission(request);
        }
      })
    );
  }
}
