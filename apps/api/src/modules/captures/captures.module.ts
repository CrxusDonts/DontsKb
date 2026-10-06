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
  imports: [DatabaseModule, IdentityModule, AgentModule],
  controllers: [CaptureWorkflowController, CaptureController],
  providers: [
    CaptureProblemDetailsFilter,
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
