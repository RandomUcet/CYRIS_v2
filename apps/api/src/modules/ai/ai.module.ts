import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ConfigModule } from '../config/config.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { ResourcesModule } from '../resources/resources.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuthModule } from '../auth/auth.module.js';

import { AIAdmissionService } from './ai-admission.service.js';
import { AIGatewayService } from './ai-gateway.service.js';
import { AIContextService } from './ai-context.service.js';
import { WritingAssistService } from './services/writing-assist.service.js';
import { CaseSummarizationService } from './services/case-summarization.service.js';
import { CatchMeUpService } from './services/catch-me-up.service.js';
import { TimelineExplainService } from './services/timeline-explain.service.js';

import { AIAdminController } from './ai-admin.controller.js';
import { LegalCorpusAdminController } from '../legal-corpus/legal-corpus-admin.controller.js';
import { OperationalDiagnosticsController } from './operational-diagnostics.controller.js';
import { IntelligenceController } from './intelligence.controller.js';
import { CylabSparkBrokerService } from './cylab-spark-broker.service.js';
import { CylabSparkBrokerController } from './cylab-spark-broker.controller.js';

@Module({
  imports: [
    DatabaseModule,
    ConfigModule,
    AuditModule,
    IntegrationsModule,
    ResourcesModule,
    AuthorizationModule,
    AuthModule,
  ],
  providers: [
    AIAdmissionService,
    AIGatewayService,
    AIContextService,
    WritingAssistService,
    CaseSummarizationService,
    CatchMeUpService,
    TimelineExplainService,
    CylabSparkBrokerService,
  ],
  controllers: [
    AIAdminController,
    IntelligenceController,
    OperationalDiagnosticsController,
    LegalCorpusAdminController,
    CylabSparkBrokerController,
  ],
  exports: [
    AIGatewayService,
    AIContextService,
    WritingAssistService,
    CaseSummarizationService,
    CatchMeUpService,
    TimelineExplainService,
  ],
})
export class AIModule {}
