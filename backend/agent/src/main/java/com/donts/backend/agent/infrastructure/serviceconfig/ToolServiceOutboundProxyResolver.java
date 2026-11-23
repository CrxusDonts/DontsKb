package com.donts.backend.agent.infrastructure.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.infrastructure.skill.AgentSkillProperties;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import com.donts.backend.common.net.OutboundTargetPolicy;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * 基于工具服务设置仓库解析指定账号当前启用的 Cloudflare 出站代理。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ToolServiceOutboundProxyResolver implements OutboundProxyResolver {
  /** 按账号读取已冻结或当前启用工具服务凭据的统一入口。 */
  private final ToolServiceConnections connections;

  /** 运行时技能/代理配置，控制是否允许测试环境本机回环 HTTP 代理端点。 */
  private final AgentSkillProperties skillProperties;

  @Override
  public Optional<OutboundProxyConfig> resolve(String ownerId) {
    boolean allowLoopbackHttp = skillProperties != null && skillProperties.isAllowLoopbackHttp();
    return resolveFrom(connections, ownerId, allowLoopbackHttp);
  }

  /**
   * 从 {@link ToolServiceConnections} 直接解析指定账号的 {@code outbound_proxy} 配置。
   *
   * @param connections 工具服务连接端口
   * @param ownerId 可信账号标识
   * @param allowLoopbackHttp 是否允许测试回环 HTTP 代理端点
   * @return 有效出站代理配置；未启用、缺失或格式无效时返回空
   */
  public static Optional<OutboundProxyConfig> resolveFrom(
      ToolServiceConnections connections, String ownerId, boolean allowLoopbackHttp) {
    if (connections == null || ownerId == null || ownerId.isBlank()) {
      return Optional.empty();
    }
    Optional<ToolServiceConnection> current =
        connections.current(ownerId, ToolServiceProvider.OUTBOUND_PROXY);
    if (current.isEmpty()) {
      return Optional.empty();
    }
    ToolServiceConnection connection = current.get();
    String endpoint = connection.endpointUrl();
    String token = connection.apiKey();
    if (endpoint == null || endpoint.isBlank() || token == null || token.isBlank()) {
      return Optional.empty();
    }
    try {
      String normalizedEndpoint =
          OutboundTargetPolicy.normalizeBaseEndpoint(endpoint, allowLoopbackHttp);
      return Optional.of(new OutboundProxyConfig(normalizedEndpoint, token));
    } catch (IllegalArgumentException invalid) {
      log.warn("已忽略无效的出站代理配置，error={}", invalid.getClass().getSimpleName());
      return Optional.empty();
    }
  }
}
