package com.donts.backend.agent.application.task;

import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** 部署者可下调的硬上限。 */
@Component
@ConfigurationProperties("backend.agent.execution-bounds")
@Getter
@Setter
public class ExecutionPolicyBounds {
  /** activeMillis 的可信配置或持久化入口。 */
  private long activeMillis = 14_400_000L;

  /** modelRequests 的可信配置或持久化入口。 */
  private int modelRequests = 512;

  /** toolCalls 的可信配置或持久化入口。 */
  private int toolCalls = 2048;

  /** outputTokens 的可信配置或持久化入口。 */
  private int outputTokens = 4_194_304;

  public ExecutionLimits limits() {
    return new ExecutionLimits(activeMillis, modelRequests, toolCalls, outputTokens, 16, 64)
        .boundedBy(ExecutionLimits.deploymentDefaults());
  }
}
