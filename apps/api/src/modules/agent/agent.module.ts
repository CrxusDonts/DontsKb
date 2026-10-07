import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../db/database.module';
import { DatabaseConnection } from '../../db/database-connection';
import { resolveAuthOrigin } from '../../platform/configuration/app-origin';
import { AssetService } from '../assets/application/asset-service';
import { AssetsModule } from '../assets/assets.module';
import { IdentityModule } from '../identity/identity.module';
import { BacklinkService } from '../knowledge/application/backlink-service';
import { DocumentChangesService } from '../knowledge/application/document-changes-service';
import { DocumentService } from '../knowledge/application/document-service';
import { TagService } from '../knowledge/application/tag-service';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { SearchService } from '../search/application/search-service';
import { SearchModule } from '../search/search.module';
import { SettingsService } from '../settings/application/settings-service';
import { SettingsModule } from '../settings/settings.module';
import { AgentAttachments } from './application/agent-attachments';
import { AgentConversationService } from './application/agent-conversation-service';
import { AgentEngine } from './application/agent-engine';
import { AgentPageOperations } from './application/agent-page-operations';
import { AgentProposalService } from './application/agent-proposal-service';
import { AgentRelations } from './application/agent-relations';
import { AgentService } from './application/agent-service';
import { AgentStore } from './application/agent-store';
import { AgentNetwork } from './application/network-tools';
import { AgentObserverRegistry } from './infrastructure/agent-observer-registry';
import { DrizzleAgentPageOperations } from './infrastructure/drizzle-agent-page-operations';
import { DrizzleAgentStore } from './infrastructure/drizzle-agent-store';
import { PiAgentEngine } from './infrastructure/pi-agent-engine';
import { PiPostgresStorageProvider } from './infrastructure/pi-storage-provider';
import { TavilyAgentNetwork } from './infrastructure/tavily-agent-network';
import { AgentController } from './interfaces/http/agent.controller';
@Module({
  imports: [DatabaseModule, AssetsModule, IdentityModule, KnowledgeModule, SearchModule, SettingsModule],
  controllers: [AgentController],
  providers: [
    { provide: AgentNetwork, useClass: TavilyAgentNetwork },
    {
      provide: AgentObserverRegistry,
      inject: [SettingsService],
      useFactory: (settings: SettingsService) => new AgentObserverRegistry(settings),
    },
    {
      provide: AgentStore,
      inject: [DatabaseConnection],
      useFactory: (db: DatabaseConnection) => new DrizzleAgentStore(db.db),
    },
    {
      provide: AgentEngine,
      inject: [DatabaseConnection],
      useFactory: (db: DatabaseConnection) => new PiAgentEngine(new PiPostgresStorageProvider(db.db)),
    },
    {
      provide: AgentPageOperations,
      inject: [DatabaseConnection],
      useFactory: (db: DatabaseConnection) => new DrizzleAgentPageOperations(db.db),
    },
    {
      provide: AgentProposalService,
      inject: [AgentStore, DocumentChangesService, AgentObserverRegistry, AgentPageOperations],
      useFactory: (
        store: AgentStore,
        changes: DocumentChangesService,
        observers: AgentObserverRegistry,
        pageOperations: AgentPageOperations,
      ) => new AgentProposalService(store, changes, workspaceId => observers.forWorkspace(workspaceId), pageOperations),
    },
    {
      provide: AgentConversationService,
      inject: [AgentStore],
      useFactory: (store: AgentStore) => new AgentConversationService(store),
    },
    {
      provide: AgentService,
      inject: [
        AgentStore,
        AgentEngine,
        SettingsService,
        DocumentService,
        DocumentChangesService,
        SearchService,
        AgentProposalService,
        AgentObserverRegistry,
        AssetService,
        AgentPageOperations,
        TagService,
        BacklinkService,
      ],
      useFactory: (
        store: AgentStore,
        engine: AgentEngine,
        settings: SettingsService,
        documents: DocumentService,
        changes: DocumentChangesService,
        search: SearchService,
        proposals: AgentProposalService,
        observers: AgentObserverRegistry,
        assets: AssetService,
        pageOperations: AgentPageOperations,
        tags: TagService,
        backlinks: BacklinkService,
      ) =>
        new AgentService(
          store,
          engine,
          settings,
          documents,
          changes,
          search,
          proposals,
          workspaceId => observers.forWorkspace(workspaceId),
          new TavilyAgentNetwork(),
          new AgentAttachments(assets),
          pageOperations,
          new AgentRelations(
            documents,
            tags,
            backlinks,
            resolveAuthOrigin({ nodeEnv: process.env.NODE_ENV, appOrigin: process.env.APP_ORIGIN }),
          ),
        ),
    },
  ],
  exports: [AgentService, AgentConversationService, AgentNetwork],
})
export class AgentModule {}
