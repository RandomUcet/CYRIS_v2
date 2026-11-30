import { getDatabasePoolMetrics, type DatabasePoolMetrics } from '@cyris/db';
import type { HttpAdmissionController, HttpAdmissionMetrics } from './admission-controller.js';

export interface OverloadDiagnosticsSnapshot {
  http: HttpAdmissionMetrics | null;
  db: DatabasePoolMetrics;
  redis: {
    sessionUnavailableTotal: number;
  };
}

let activeAdmissionController: HttpAdmissionController | null = null;
let redisSessionUnavailableTotal = 0;

export function setActiveAdmissionController(controller: HttpAdmissionController | null): void {
  activeAdmissionController = controller;
}

export function getActiveAdmissionController(): HttpAdmissionController | null {
  return activeAdmissionController;
}

export function recordRedisSessionUnavailable(): void {
  redisSessionUnavailableTotal += 1;
}

export function resetRedisSessionUnavailableCount(): void {
  redisSessionUnavailableTotal = 0;
}

export function getOverloadDiagnosticsSnapshot(): OverloadDiagnosticsSnapshot {
  return {
    http: activeAdmissionController ? activeAdmissionController.getMetrics() : null,
    db: getDatabasePoolMetrics(),
    redis: {
      sessionUnavailableTotal: redisSessionUnavailableTotal,
    },
  };
}
