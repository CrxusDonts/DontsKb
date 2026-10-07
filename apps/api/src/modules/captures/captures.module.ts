import { AgentNetwork } from '../agent/application/network-tools';
import { SettingsModule } from '../settings/settings.module';
import { SettingsService } from '../settings/application/settings-service';
import { CaptureEnrichmentStore } from './application/capture-enrichment-ports';
import { CaptureEnrichmentService } from './application/capture-enrichment-service';
import { DrizzleCaptureEnrichmentStore } from './infrastructure/drizzle-capture-enrichment-store';
import { CaptureEnrichmentRunner } from './infrastructure/capture-enrichment-runner';
import { CaptureEnrichmentController } from './interfaces/http/capture-enrichment.controller';
import { AgentModule } from '../agent/agent.module';
import { AgentService } from '../agent/application/agent-service';
import { AgentConversationService } from '../agent/application/agent-conversation-service';
import { CaptureWorkflowService } from './application/capture-workflow-service';
import { CaptureSuggestionService } from './application/capture-suggestion-service';
import { CaptureWorkflowController } from './interfaces/http/capture-workflow.controller';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../db/database.module';
import { DatabaseConnection } from '../../db/database-connection';
import { IdentityModule } from '../identity/identity.module';
import { CaptureDocumentService } from './application/capture-document-service';
import type { CaptureStore } from './application/capture-ports';
import { CapturePreviewService } from './application/capture-preview-service';
import { CaptureService } from './application/capture-service';
import { CAPTURE_STORE } from './capture.tokens';
import { CapturePreviewRunner } from './infrastructure/capture-preview-runner';
import { DrizzleCaptureDocumentWriter } from './infrastructure/drizzle-capture-document-writer';
import { DrizzleCaptureRepository } from './infrastructure/drizzle-capture-repository';
import { MetascraperPreviewParser } from './infrastructure/metascraper-preview-parser';
import { SafeWebFetcher } from './infrastructure/safe-web-fetcher';
import { CaptureController } from './interfaces/http/capture.controller';
import { CaptureProblemDetailsFilter } from './interfaces/http/capture-problem-details.filter';
@Module({
  imports: [DatabaseModule, IdentityModule, AgentModule, SettingsModule],
  controllers: [CaptureWorkflowController, CaptureController, CaptureEnrichmentController],
  providers: [
    CaptureProblemDetailsFilter,
    {
      provide: CaptureEnrichmentStore,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) => new DrizzleCaptureEnrichmentStore(connection.db),
    },
    {
      provide: CaptureEnrichmentService,
      inject: [CaptureEnrichmentStore, AgentNetwork, SettingsService, AgentService, AgentConversationService],
      useFactory: (
        store: CaptureEnrichmentStore,
        network: AgentNetwork,
        settings: SettingsService,
        agent: AgentService,
        conversations: AgentConversationService,
      ) => new CaptureEnrichmentService(store, network, settings, agent, conversations),
    },
    {
      provide: CaptureEnrichmentRunner,
      inject: [CaptureEnrichmentService],
      useFactory: (service: CaptureEnrichmentService) => new CaptureEnrichmentRunner(service),
    },
    {
      provide: CaptureWorkflowService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new CaptureWorkflowService(new DrizzleCaptureDocumentWriter(connection.db)),
    },
    {
      provide: CaptureSuggestionService,
      inject: [CaptureWorkflowService, AgentService, AgentConversationService],
      useFactory: (workflow: CaptureWorkflowService, agent: AgentService, conversations: AgentConversationService) =>
        new CaptureSuggestionService(workflow.port, agent, conversations),
    },
    {
      provide: CaptureDocumentService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new CaptureDocumentService(new DrizzleCaptureDocumentWriter(connection.db)),
    },
    {
      provide: CapturePreviewService,
      inject: [CAPTURE_STORE],
      useFactory: (store: DrizzleCaptureRepository) =>
        new CapturePreviewService(store, new SafeWebFetcher(), new MetascraperPreviewParser()),
    },
    {
      provide: CapturePreviewRunner,
      inject: [CapturePreviewService],
      useFactory: (service: CapturePreviewService) => new CapturePreviewRunner(service),
    },
    {
      provide: CAPTURE_STORE,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) => new DrizzleCaptureRepository(connection.db),
    },
    {
      provide: CaptureService,
      inject: [CAPTURE_STORE],
      useFactory: (store: CaptureStore) => new CaptureService(store),
    },
  ],
  exports: [CaptureService, CAPTURE_STORE],
})
export class CapturesModule {}
