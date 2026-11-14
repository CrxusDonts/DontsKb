package com.donts.backend.agent.infrastructure.engine;

import io.agentscope.core.model.transport.HttpTransport;
import io.agentscope.core.model.transport.HttpTransportConfig;
import io.agentscope.core.model.transport.OkHttpTransport;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.extensions.jdbc.dialect.AbstractJdbcDialect;
import io.agentscope.extensions.jdbc.state.JdbcAgentStateStore;
import java.net.Proxy;
import java.time.Duration;
import javax.sql.DataSource;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.OkHttpClient.Builder;
import okhttp3.Response;
import okhttp3.ResponseBody;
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

  @Bean(destroyMethod = "close")
  HttpTransport agentModelTransport() {
    // 禁用代理、重定向与连接级隐式重试，完整调用、连接和读取均设置时限。
    OkHttpClient client =
        new Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .proxy(Proxy.NO_PROXY)
            .connectTimeout(Duration.ofSeconds(5))
            .readTimeout(Duration.ofSeconds(90))
            .callTimeout(Duration.ofSeconds(180))
            .addInterceptor(
                chain -> {
                  Response response = chain.proceed(chain.request());
                  if (response.isSuccessful()) {
                    return response;
                  }
                  // 上游错误可能回显凭据；先去掉原始正文，再交给会记录错误正文的框架传输。
                  response.close();
                  ResponseBody safeBody =
                      ResponseBody.create("Model request rejected", MediaType.get("text/plain"));
                  return response.newBuilder().body(safeBody).build();
                })
            .build();
    return new OkHttpTransport(client, HttpTransportConfig.defaults());
  }

  @Bean(destroyMethod = "dispose")
  Scheduler agentBlockingScheduler() {
    return Schedulers.newBoundedElastic(6, 100, "dontskb-agent-io");
  }
}
