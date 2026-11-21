package com.donts.backend.agent.infrastructure.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.port.OutboundProxyEndpointPolicy;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.agent.infrastructure.skill.AgentSkillProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 基于 McpEndpointPolicy 的出站代理端点规范化与校验适配器。 */
@Component
@RequiredArgsConstructor
public class McpOutboundProxyEndpointPolicy implements OutboundProxyEndpointPolicy {
  /** 技能运行时配置，控制是否允许测试回环 HTTP。 */
  private final AgentSkillProperties skillProperties;

  @Override
  public String normalizeBaseEndpoint(String rawEndpoint) {
    return McpEndpointPolicy.normalizeBaseEndpoint(
        rawEndpoint, skillProperties.isAllowLoopbackHttp());
  }
}
