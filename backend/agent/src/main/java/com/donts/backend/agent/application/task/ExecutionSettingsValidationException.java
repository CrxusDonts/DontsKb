package com.donts.backend.agent.application.task;

import java.util.Map;

/** 可向设置表单返回的字段级范围诊断。 */
public final class ExecutionSettingsValidationException extends RuntimeException {
  /** fields 的可信配置或持久化入口。 */
  private final Map<String, String> fields;

  public ExecutionSettingsValidationException(Map<String, String> fields) {
    super("执行设置字段超出允许范围: " + String.join(", ", fields.keySet()));
    this.fields = Map.copyOf(fields);
  }

  public Map<String, String> fields() {
    return fields;
  }
}
