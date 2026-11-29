import { writeFileSync, renameSync, unlinkSync } from 'node:fs';

export const DEFAULT_WORKER_HEALTH_PATH = '/tmp/cyris-worker-health.json';

export function resolveWorkerHealthPath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CYRIS_WORKER_HEALTH_PATH?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_WORKER_HEALTH_PATH;
}

export const WORKER_HEALTH_PATH = resolveWorkerHealthPath();

export class WorkerHeartbeat {
  private lastScenario = 0;
  private readonly path: string;

  constructor(path?: string, private readonly now = () => Date.now()) {
    this.path = path ?? resolveWorkerHealthPath();
  }

  get filePath(): string {
    return this.path;
  }

  start(): void {
    this.lastScenario = this.now();
    this.publish();
  }

  scenarioSettled(): void {
    this.lastScenario = this.now();
  }

  publish(): void {
    const temp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(
      temp,
      JSON.stringify({ pid: process.pid, heartbeatAt: this.now(), scenarioSettledAt: this.lastScenario }),
      { mode: 0o600 }
    );
    renameSync(temp, this.path);
  }

  clear(): void {
    for (const candidate of [this.path, `${this.path}.${process.pid}.tmp`, `${this.path}.tmp`]) {
      try {
        unlinkSync(candidate);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
  }
}
