package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.state.AgentStateStore;
import io.agentscope.extensions.jdbc.dialect.AbstractJdbcDialect;
import io.agentscope.extensions.jdbc.state.JdbcAgentStateStore;
import javax.sql.DataSource;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import reactor.core.scheduler.Scheduler;
import reactor.core.scheduler.Schedulers;

@Configuration
public class AgentEngineConfiguration {
  @Bean
  @DependsOnDatabaseInitialization
  AgentStateStore agentStateStore(DataSource source) {
    // 数据库迁移负责建表，框架存储只连接已初始化表，禁止自动创建另一套状态表。
    AbstractJdbcDialect dialect =
        AbstractJdbcDialect.from(source)
            .sessionStateTableName("agent_scope_session_state")
            .autoCreateTable(false)
            .build();
    return new JdbcAgentStateStore(source, dialect, false);
  }

  @Bean(destroyMethod = "dispose")
  Scheduler agentBlockingScheduler() {
    return Schedulers.newBoundedElastic(6, 100, "dontskb-agent-io");
  }
}
