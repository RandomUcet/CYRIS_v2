import { Module } from '@nestjs/common';
import { EvidenceService } from './evidence.service.js';
import { EvidenceController } from './evidence.controller.js';
import { SearchModule } from '../search/search.module.js';
import { ChecklistsModule } from '../checklists/checklists.module.js';

@Module({
  imports: [SearchModule, ChecklistsModule],
  controllers: [EvidenceController],
  providers: [EvidenceService],
  exports: [EvidenceService],
})
export class EvidenceModule {}
