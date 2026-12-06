package com.donts.backend.agent.infrastructure.persistence.settings;

import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import java.time.Instant;
import java.util.Map;

/** {@code agent_account_settings} 各 {@code setting_type} 对应的强类型 JSONB 载荷定义。 */
public final class AgentAccountSettingValues {
  private AgentAccountSettingValues() {}

  /**
   * {@code approval} 类型载荷。
   *
   * @param defaultMode 默认审批模式编码
   */
  public record ApprovalValue(String defaultMode) {}

  /**
   * {@code execution} 类型载荷。
   *
   * @param requested 用户请求的执行限额
   */
  public record ExecutionValue(ExecutionLimits requested) {}

  /**
   * {@code memory} 类型载荷。
   *
   * @param enabled 是否启用个人长期记忆与情景检索
   * @param evidenceAfter 证据清空或重置水位时间，可为空
   * @param evidenceMessageId 允许同一轮继续写入的来源消息标识，可为空
   */
  public record MemoryValue(boolean enabled, Instant evidenceAfter, String evidenceMessageId) {}

  /**
   * {@code embedding} 类型载荷。
   *
   * @param enabled 是否启用语义检索与后台向量化
   * @param providerId 引用的模型服务商标识，可为空
   * @param modelName 向量模型 ID，可为空
   * @param dimensions 可选输出维度，可为空
   */
  public record EmbeddingValue(
      boolean enabled, String providerId, String modelName, Integer dimensions) {}

  /**
   * {@code model_catalog} 类型载荷。
   *
   * @param defaultSource 已确认个人默认来源，未选择时为空
   * @param defaultProfileId 个人默认配置标识，未选择时为空
   */
  public record ModelCatalogValue(String defaultSource, String defaultProfileId) {}

  /**
   * {@code skill_preferences} 类型载荷。
   *
   * @param overrides 内置技能标识到启用状态的映射
   */
  public record SkillPreferencesValue(Map<String, Boolean> overrides) {
    /** 构造不可变副本，空映射回退为空表。 */
    public SkillPreferencesValue {
      overrides = overrides == null ? Map.of() : Map.copyOf(overrides);
    }
  }
}
