package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.common.json.JsonUtils;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.Map;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 任务执行预算上限解析器，统一在 Java 侧计算任务生效预算限额并显式传参至持久化 SQL。
 *
 * <p>优先读取 {@code attributes.executionPolicies[budgetEpoch].limits} 中冻结的显式额度；未冻结时按沙箱激活状态回退至默认额度。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class TaskBudgetLimitResolver {
  /** 未激活沙箱且无显式策略时的默认最大模型请求次数。 */
  public static final int DEFAULT_MODEL_REQUESTS = 12;

  /** 已激活沙箱且无显式策略时的默认最大模型请求次数。 */
  public static final int SANDBOX_MODEL_REQUESTS = 30;

  /** 未激活沙箱且无显式策略时的默认最大工具调用次数。 */
  public static final int DEFAULT_TOOL_CALLS = 32;

  /** 已激活沙箱且无显式策略时的默认最大工具调用次数。 */
  public static final int SANDBOX_TOOL_CALLS = 80;

  /** 未激活沙箱且无显式策略时的默认最大活跃执行时长（毫秒）。 */
  public static final long DEFAULT_ACTIVE_MILLIS = 300_000L;

  /** 已激活沙箱且无显式策略时的默认最大活跃执行时长（毫秒）。 */
  public static final long SANDBOX_ACTIVE_MILLIS = 600_000L;

  /**
   * 按任务属性投影解析当前预算周期的生效上限。
   *
   * @param row 任务属性与周期投影，可为空（缺失时回退至普通默认上限）
   * @return 解析后的任务预算上限
   */
  public static TaskBudgetLimits resolve(TaskBudgetPolicyRow row) {
    if (row == null) {
      return defaultLimits(false);
    }
    return resolve(row.attributesJson(), row.budgetEpoch());
  }

  /**
   * 按原始任务 {@code attributes} JSON 与预算周期解析生效上限。
   *
   * @param attributesJson 任务扩展属性 JSON 文本，可为空
   * @param budgetEpoch 当前预算周期序号
   * @return 解析后的任务预算上限
   */
  public static TaskBudgetLimits resolve(String attributesJson, int budgetEpoch) {
    if (StringUtils.isBlank(attributesJson)) {
      return defaultLimits(false);
    }
    TaskAttributesPayload payload = JsonUtils.fromJson(attributesJson, TaskAttributesPayload.class);
    if (payload == null) {
      return defaultLimits(false);
    }
    boolean sandboxActivated =
        payload.sandbox() != null && Boolean.TRUE.equals(payload.sandbox().activated());
    TaskBudgetLimits fallback = defaultLimits(sandboxActivated);
    PolicyEntry policy =
        payload.executionPolicies() == null
            ? null
            : payload.executionPolicies().get(Integer.toString(budgetEpoch));
    LimitsEntry limits = policy == null ? null : policy.limits();
    if (limits == null) {
      return fallback;
    }
    int modelRequests =
        limits.modelRequests() != null ? limits.modelRequests() : fallback.modelRequests();
    int toolCalls = limits.toolCalls() != null ? limits.toolCalls() : fallback.toolCalls();
    long activeMillis =
        limits.activeMillis() != null ? limits.activeMillis() : fallback.activeMillis();
    return new TaskBudgetLimits(modelRequests, toolCalls, activeMillis);
  }

  private static TaskBudgetLimits defaultLimits(boolean sandboxActivated) {
    if (sandboxActivated) {
      return new TaskBudgetLimits(
          SANDBOX_MODEL_REQUESTS, SANDBOX_TOOL_CALLS, SANDBOX_ACTIVE_MILLIS);
    }
    return new TaskBudgetLimits(DEFAULT_MODEL_REQUESTS, DEFAULT_TOOL_CALLS, DEFAULT_ACTIVE_MILLIS);
  }

  /**
   * 任务 {@code attributes} JSON 中与预算上限相关的局部结构。
   *
   * @param executionPolicies 按预算周期字符串索引的策略快照映射，可为空
   * @param sandbox 沙箱准入与激活元数据，可为空
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record TaskAttributesPayload(
      Map<String, PolicyEntry> executionPolicies, SandboxEntry sandbox) {}

  /**
   * 单预算周期策略快照中的额度包装。
   *
   * @param limits 冻结额度对象，可为空
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record PolicyEntry(LimitsEntry limits) {}

  /**
   * 单预算周期冻结的预算上限明细。
   *
   * @param modelRequests 最大模型请求次数，可为空
   * @param toolCalls 最大工具调用次数，可为空
   * @param activeMillis 最大活跃时长（毫秒），可为空
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record LimitsEntry(Integer modelRequests, Integer toolCalls, Long activeMillis) {}

  /**
   * 任务沙箱属性中的激活标记投影。
   *
   * @param activated 沙箱是否已激活，可为空
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  private record SandboxEntry(Boolean activated) {}
}
