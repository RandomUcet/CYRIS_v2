import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  CylabSparkBrokerService,
  type CylabSparkHealthResponse,
} from './cylab-spark-broker.service.js';

function attachDisconnectAbort(req: FastifyRequest): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const raw = req.raw;
  const onClose = () => {
    if (!raw.complete) {
      controller.abort();
    }
  };
  raw?.on?.('close', onClose);
  raw?.on?.('aborted', onClose);
  return {
    signal: controller.signal,
    cleanup: () => {
      raw?.off?.('close', onClose);
      raw?.off?.('aborted', onClose);
    },
  };
}

/**
 * Isolated internal Spark admission broker endpoints for CYLAB Discord.
 * Does NOT use CYRIS session AuthGuard or accept CYRIS user/admin credentials;
 * authentication is strictly limited to the independent CYRIS_CYLAB_SPARK_TOKEN.
 */
@Controller('internal/cylab-spark/v1')
export class CylabSparkBrokerController {
  constructor(private readonly broker: CylabSparkBrokerService) {}

  @Get('health')
  async health(@Req() req: FastifyRequest): Promise<CylabSparkHealthResponse> {
    this.broker.assertAuthenticated(req.headers.authorization);
    return this.broker.health();
  }

  @Post('chat/completions')
  @HttpCode(200)
  async chatCompletions(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
  ): Promise<Record<string, unknown>> {
    this.broker.assertAuthenticated(req.headers.authorization);
    const { signal, cleanup } = attachDisconnectAbort(req);
    try {
      return await this.broker.chatCompletions(body, signal);
    } finally {
      cleanup();
    }
  }

  @Post('embeddings')
  @HttpCode(200)
  async embeddings(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
  ): Promise<Record<string, unknown>> {
    this.broker.assertAuthenticated(req.headers.authorization);
    const { signal, cleanup } = attachDisconnectAbort(req);
    try {
      return await this.broker.embeddings(body, signal);
    } finally {
      cleanup();
    }
  }
}
