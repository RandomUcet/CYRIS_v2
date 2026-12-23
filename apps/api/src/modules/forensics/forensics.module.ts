import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { ChecklistsModule } from '../checklists/checklists.module.js';
import { LaboratoryModule } from '../laboratory/laboratory.module.js';
import { ResourcesModule } from '../resources/resources.module.js';
import { ForensicsService } from './forensics.service.js';
import { ForensicsController } from './forensics.controller.js';

@Module({
  imports: [DatabaseModule, AuditModule, ResourcesModule, ChecklistsModule, LaboratoryModule],
  controllers: [ForensicsController],
  providers: [ForensicsService],
  exports: [ForensicsService],
})
export class ForensicsModule {}
