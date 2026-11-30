import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  HttpAdmissionController,
  type HttpAdmissionConfig,
} from './admission-controller.js';
import { setActiveAdmissionController } from './overload-diagnostics.js';
import {
  ClientDisconnectedError,
  runWithRequestContext,
  type HttpRequestContext,
} from './request-context.js';

/**
 * Minimal structural subset of FastifyInstance needed for lifecycle hook registration.
 * Avoids nominal type mismatches when `@nestjs/platform-fastify` and `apps/api` resolve
 * different Fastify v4 patch versions or plugin augmentations.
 */
export interface FastifyHookTarget {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addHook(name: string, hook: (...args: any[]) => unknown): unknown;
}

const kLifecycleState = Symbol('cyrisHttpLifecycleState');

interface RequestLifecycleState {
  ctx: HttpRequestContext;
  admitted: boolean;
  handlerStarted: boolean;
  released: boolean;
  releaseSlot?: () => void;
  cleanupListeners?: () => void;
}

type DecoratedRequest = FastifyRequest & {
  [kLifecycleState]?: RequestLifecycleState;
};

export function isHealthProbePath(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  const pathOnly = rawUrl.split('?')[0]?.replace(/\/+$/, '') || '/';
  return pathOnly === '/health' || pathOnly === '/health/ready';
}

export function isReadOnlyHttpMethod(method: string | undefined): boolean {
  const upper = (method ?? '').toUpperCase();
  return upper === 'GET' || upper === 'HEAD';
}

export function releaseRequestAdmission(request: FastifyRequest | undefined): void {
  if (!request) return;
  const state = (request as DecoratedRequest)[kLifecycleState];
  if (!state || state.released) return;
  state.released = true;

  try {
    state.cleanupListeners?.();
  } finally {
    state.releaseSlot?.();
  }
}

export function getRequestLifecycleState(request: FastifyRequest | undefined): RequestLifecycleState | undefined {
  if (!request) return undefined;
  return (request as DecoratedRequest)[kLifecycleState];
}

export interface RegisterHttpLifecycleOptions {
  admissionController?: HttpAdmissionController;
  admissionConfig?: Partial<HttpAdmissionConfig>;
}

/**
 * Registers bounded HTTP admission control, client disconnect tracking, and AsyncLocalStorage
 * request context propagation on a Fastify instance.
 *
 * IMPORTANT: Call this AFTER the #95 `permitsWriteOrigin` onRequest hook so cross-origin
 * writes are always rejected with 403 before touching admission queues.
 */
export function registerHttpLifecycleHooks(
  fastifyInstance: FastifyHookTarget,
  options?: RegisterHttpLifecycleOptions
): HttpAdmissionController {
  const admission =
    options?.admissionController ?? new HttpAdmissionController(options?.admissionConfig);

  setActiveAdmissionController(admission);

  // Callback-style onRequest hook preserves AsyncLocalStorage across the full Fastify + NestJS pipeline.
  fastifyInstance.addHook('onRequest', (request: FastifyRequest, reply: FastifyReply, done) => {
    const method = (request.method ?? 'GET').toUpperCase();
    const path = (request.url ?? '/').split('?')[0] || '/';
    const isHealthProbe = isHealthProbePath(path);
    const isPreflight = method === 'OPTIONS';
    const isReadOnly = isReadOnlyHttpMethod(method);
    const abortController = new AbortController();

    const ctx: HttpRequestContext = {
      requestId: String(request.id ?? ''),
      method,
      path,
      isReadOnly,
      isHealthProbe,
      abortController,
      startedAtMs: Date.now(),
      inTransaction: false,
      disconnected: false,
    };

    const state: RequestLifecycleState = {
      ctx,
      admitted: false,
      handlerStarted: false,
      released: false,
    };
    (request as DecoratedRequest)[kLifecycleState] = state;

    // Health probes and CORS preflight are NEVER queued or shed.
    if (isHealthProbe || isPreflight) {
      runWithRequestContext(ctx, () => done());
      return;
    }

    let responseFinished = false;
    const onFinish = () => {
      responseFinished = true;
    };

    const onPrematureClose = () => {
      if (responseFinished || reply.raw.writableEnded || reply.raw.writableFinished) {
        return;
      }
      if (ctx.disconnected) {
        return;
      }
      ctx.disconnected = true;

      if (state.admitted) {
        admission.recordDisconnectedInFlight();
        // NEVER abort an already-admitted mutation (POST/PUT/PATCH/DELETE) or active transaction.
        if (ctx.isReadOnly && !ctx.inTransaction) {
          ctx.abortController.abort(new ClientDisconnectedError());
          // If a read-only request disconnected before preHandler even started,
          // release the slot now and preHandler will short-circuit before the controller.
          if (!state.handlerStarted) {
            releaseRequestAdmission(request);
          }
        }
      } else {
        // Still waiting in admission queue (zero controller/DB work started): dequeue immediately.
        ctx.abortController.abort(new ClientDisconnectedError('Client disconnected while queued'));
      }
    };

    reply.raw.once('finish', onFinish);
    reply.raw.once('close', onPrematureClose);
    request.raw.once('aborted', onPrematureClose);

    state.cleanupListeners = () => {
      reply.raw.off('finish', onFinish);
      reply.raw.off('close', onPrematureClose);
      request.raw.off('aborted', onPrematureClose);
    };

    const sendShedResponse = (retryAfterSeconds: number) => {
      state.cleanupListeners?.();
      state.released = true;
      reply.header('Retry-After', String(retryAfterSeconds));
      reply.code(503).send({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Server overloaded; retry shortly',
      });
    };

    const sendAbortedInQueue = () => {
      state.cleanupListeners?.();
      state.released = true;
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.code(499).send({
          statusCode: 499,
          error: 'Client Closed Request',
          message: 'Client disconnected while queued',
        });
      } else {
        reply.hijack();
        if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
      }
    };

    runWithRequestContext(ctx, () => {
      const immediate = admission.tryAcquireImmediate(isReadOnly, ctx.abortController.signal);
      if (immediate) {
        if (immediate.status === 'admitted') {
          state.admitted = true;
          state.releaseSlot = immediate.release;
          done();
          return;
        }
        if (immediate.status === 'shed') {
          sendShedResponse(immediate.retryAfterSeconds);
          return;
        }
        sendAbortedInQueue();
        return;
      }

      // Contended path: wait in bounded FIFO queue inside the ALS context so .then() retains ctx.
      void admission.acquire(isReadOnly, ctx.abortController.signal).then(
        (result) => {
          if (result.status === 'admitted') {
            state.admitted = true;
            state.releaseSlot = result.release;
            done();
            return;
          }
          if (result.status === 'shed') {
            sendShedResponse(result.retryAfterSeconds);
            return;
          }
          sendAbortedInQueue();
        },
        (err) => {
          state.cleanupListeners?.();
          state.released = true;
          done(err instanceof Error ? err : new Error(String(err)));
        }
      );
    });
  });

  // Track when route handler execution starts; skip disconnected read-only requests before controller runs.
  fastifyInstance.addHook('preHandler', (request: FastifyRequest, reply: FastifyReply, done) => {
    const state = (request as DecoratedRequest)[kLifecycleState];
    if (!state) {
      done();
      return;
    }

    if (state.ctx.isReadOnly && state.ctx.disconnected) {
      releaseRequestAdmission(request);
      if (!reply.raw.writableEnded && !reply.raw.destroyed) {
        reply.code(499).send({
          statusCode: 499,
          error: 'Client Closed Request',
          message: 'Client disconnected before handler started',
        });
      } else {
        reply.hijack();
        if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
      }
      return;
    }

    state.handlerStarted = true;
    done();
  });

  // On disconnected/destroyed sockets, Fastify's `finish` / `onResponse` may never fire;
  // release once handler output reaches onSend or onError.
  fastifyInstance.addHook('onSend', async (request: FastifyRequest, reply: FastifyReply, payload) => {
    const state = (request as DecoratedRequest)[kLifecycleState];
    if (state && (state.ctx.disconnected || reply.raw.destroyed)) {
      releaseRequestAdmission(request);
    }
    return payload;
  });

  fastifyInstance.addHook('onError', async (request: FastifyRequest, reply: FastifyReply) => {
    const state = (request as DecoratedRequest)[kLifecycleState];
    if (state && (state.ctx.disconnected || reply.raw.destroyed)) {
      releaseRequestAdmission(request);
    }
  });

  fastifyInstance.addHook('onResponse', async (request: FastifyRequest) => {
    releaseRequestAdmission(request);
  });

  return admission;
}
