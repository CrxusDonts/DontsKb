package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.state.AgentStateStore;
import io.agentscope.extensions.jdbc.dialect.AbstractJdbcDialect;
import io.agentscope.extensions.jdbc.state.JdbcAgentStateStore;
import java.util.concurrent.CancellationException;
import javax.sql.DataSource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.context.SmartLifecycle;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import reactor.core.Exceptions;
import reactor.core.publisher.Hooks;
import reactor.core.scheduler.Scheduler;
import reactor.core.scheduler.Schedulers;

@Slf4j
@Configuration
public class AgentEngineConfiguration {
  /** AgentScope 运行守卫主动取消时的标准异常消息。 */
  private static final String AGENT_RUN_CANCELLED_MESSAGE = "Agent run cancelled";

  /** AgentScope 运行守卫类名，用于识别预期的内部取消丢弃信号。 */
  private static final String AGENT_RUN_CONTROL_CLASS = "io.agentscope.core.agent.RunControl";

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

  @Bean(destroyMethod = "close")
  com.donts.backend.agent.infrastructure.execution.task.BoundedAgentIo agentIoExecutor() {
    return new com.donts.backend.agent.infrastructure.execution.task.BoundedAgentIo();
  }

  @Bean(destroyMethod = "dispose")
  Scheduler agentBlockingScheduler(
      com.donts.backend.agent.infrastructure.execution.task.BoundedAgentIo executor) {
    return Schedulers.fromExecutorService(executor);
  }

  @Bean
  @ConditionalOnWebApplication
  SmartLifecycle reactorDroppedErrorHook() {
    return new SmartLifecycle() {
      /** Hook 启用状态标记。 */
      private volatile boolean running;

      @Override
      public void start() {
        if (running) {
          return;
        }
        Hooks.onErrorDropped(
            error -> {
              if (isAgentRunCancellation(error)) {
                log.debug("Reactor dropped expected agent run cancellation signal");
                return;
              }
              log.error("Operator called default onErrorDropped", error);
            });
        running = true;
      }

      @Override
      public void stop() {
        if (!running) {
          return;
        }
        Hooks.resetOnErrorDropped();
        running = false;
      }

      @Override
      public boolean isRunning() {
        return running;
      }
    };
  }

  private static boolean isAgentRunCancellation(Throwable error) {
    Throwable unwrapped = Exceptions.unwrap(error);
    if (!(unwrapped instanceof CancellationException)) {
      return false;
    }
    String message = unwrapped.getMessage();
    if (message != null && message.contains(AGENT_RUN_CANCELLED_MESSAGE)) {
      return true;
    }
    for (StackTraceElement frame : unwrapped.getStackTrace()) {
      if (AGENT_RUN_CONTROL_CLASS.equals(frame.getClassName())) {
        return true;
      }
    }
    return false;
  }
}
