package com.donts.backend.agent.infrastructure.tavily;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 服务端专用Tavily配置；无密钥时不装配工具，不影响其他功能。
 */
@Component
@ConfigurationProperties("backend.agent.tavily")
@Getter
@Setter
public class TavilyProperties {
  /**
   * 可关闭的部署开关，仍必须有非空密钥。
   */
  private boolean enabled = true;

  /**
   * 只经授权头发送给固定Tavily端点，永不序列化或记录。
   */
  private String apiKey = "";
}
