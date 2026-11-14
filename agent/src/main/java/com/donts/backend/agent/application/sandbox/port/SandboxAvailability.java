package com.donts.backend.agent.application.sandbox.port;

import java.util.List;

/**
 * 不暴露提供方密钥的受理配置边界。
 */
public interface SandboxAvailability {
  boolean available();

  String templateId();

  List<String> missing();
}
