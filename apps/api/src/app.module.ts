import { Module } from '@nestjs/common';

import { KnowledgeModule } from './modules/knowledge/knowledge.module';

@Module({
  imports: [KnowledgeModule],
})
export class AppModule {}
