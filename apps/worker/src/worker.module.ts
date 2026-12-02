import { Module } from '@nestjs/common';
import { WorkerService } from './worker.service.js';
import { OutboxProcessorService } from './outbox/outbox-processor.service.js';
import { ScenarioSchedulerWorkerService } from './scenario/scenario-scheduler.service.js';
import { ExerciseObserverWorkerService } from './scenario/exercise-observer.service.js';
import { LegalCorpusSyncWorkerService } from './legal-corpus/legal-corpus-sync.service.js';

@Module({
  providers: [WorkerService, OutboxProcessorService, ScenarioSchedulerWorkerService, ExerciseObserverWorkerService, LegalCorpusSyncWorkerService],
  exports: [WorkerService, OutboxProcessorService, ScenarioSchedulerWorkerService, ExerciseObserverWorkerService, LegalCorpusSyncWorkerService],
})
export class WorkerModule {}
