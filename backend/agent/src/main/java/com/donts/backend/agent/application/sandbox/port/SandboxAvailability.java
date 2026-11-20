package com.donts.backend.agent.application.sandbox.port;

import java.util.List;

/** 本人服务设置和运行基础设施的可用边界。 */
public interface SandboxAvailability {
  boolean available(String owner);

  String templateId(String owner);

  List<String> missing(String owner);

  String credentialVersion(String owner, String taskId);

  String taskTemplate(String owner, String taskId);

  default boolean internetEnabled(String owner) {
    return false;
  }

  default boolean taskAllowInternet(String owner, String taskId) {
    return false;
  }
}
