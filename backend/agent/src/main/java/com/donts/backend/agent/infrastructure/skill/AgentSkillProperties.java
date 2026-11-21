package com.donts.backend.agent.infrastructure.skill;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** Agent Skills 运行时配置项。 */
@Component
@ConfigurationProperties("backend.agent.skills")
@Getter
@Setter
public class AgentSkillProperties {
  /** 是否允许 URL 导入访问本机回环 HTTP 端点（仅用于集成测试，默认关闭）。 */
  private boolean allowLoopbackHttp;
}
