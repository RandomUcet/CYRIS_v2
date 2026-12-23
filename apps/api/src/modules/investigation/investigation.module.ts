import { Module } from '@nestjs/common';
import { InvestigationController } from './investigation.controller.js';
import { InvestigationService } from './investigation.service.js';
import { LaboratoryModule } from '../laboratory/laboratory.module.js';

@Module({
  imports: [LaboratoryModule],
  controllers: [InvestigationController],
  providers: [InvestigationService],
  exports: [InvestigationService],
})
export class InvestigationModule {}
