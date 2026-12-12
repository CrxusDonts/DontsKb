package com.donts.backend.agent.infrastructure.engine;

import java.util.Objects;

/**
 * 决定工具定义何时进入模型上下文。权限始终由任务快照和执行层决定。
 *
 * @param namespace 供发现使用的能力分组，直接声明时为空
 * @param summary 供发现使用的说明，直接声明时为空
 */
public record ToolExposure(String namespace, String summary) {
  /** 每次请求直接声明完整定义。 */
  public static final ToolExposure DIRECT = new ToolExposure(null, null);

  /** 延迟到命中工具搜索后声明。 */
  public static ToolExposure deferred(String namespace, String summary) {
    return new ToolExposure(Objects.requireNonNull(namespace), Objects.requireNonNull(summary));
  }

  public boolean deferred() {
    return namespace != null;
  }
}
