package com.donts.backend.agent.infrastructure.persistence.idempotency;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;

/** 统一 Agent 幂等操作回执表的共享作用域常量与分作用域 TTL 清理 Mapper。 */
@Mapper
public interface AgentIdempotencyMapper {
  /** 审批提案决策操作作用域（豁免 TTL 清理，保障历史操作查询契约）。 */
  String SCOPE_APPROVAL_ACTION = "approval_action";

  /** 账号默认审批模式设置操作作用域。 */
  String SCOPE_APPROVAL_SETTINGS = "approval_settings";

  /** 会话模型切换操作作用域（scope_key = conversation_id）。 */
  String SCOPE_CONVERSATION_MODEL = "conversation_model";

  /** 语义检索 Embedding 配置操作作用域。 */
  String SCOPE_EMBEDDING_SETTINGS = "embedding_settings";

  /** 执行策略设置操作作用域。 */
  String SCOPE_EXECUTION_SETTINGS = "execution_settings";

  /** 个人长期记忆操作作用域（保留 120 天，覆盖 90 天复核窗口）。 */
  String SCOPE_MEMORY = "memory";

  /** 模型配置目录操作作用域。 */
  String SCOPE_MODEL_PROFILE = "model_profile";

  /** 模型服务商操作作用域。 */
  String SCOPE_MODEL_PROVIDER = "model_provider";

  /** 外部工具服务配置操作作用域（scope_key = provider）。 */
  String SCOPE_TOOL_SERVICE = "tool_service";

  /** 模型目录分页游标作用域（预留供批次 3 复用，保留 1 天）。 */
  String SCOPE_MODEL_CATALOG_CURSOR = "model_catalog_cursor";

  /** 流式批次去重作用域（预留供批次 5 复用，scope_key = run_id）。 */
  String SCOPE_STREAM_BATCH = "stream_batch";

  /**
   * 按分作用域 TTL 清理已过期的幂等回执记录：
   *
   * <ul>
   *   <li>{@code model_catalog_cursor}：超过 1 天清理；
   *   <li>{@code memory}：超过 120 天清理；
   *   <li>{@code approval_action}：永久保留，豁免清理；
   *   <li>其余全部作用域：超过 30 天清理。
   * </ul>
   *
   * @return 实际删除的记录条数
   */
  @Delete(
      """
      DELETE FROM agent_idempotency_operations
      WHERE (scope = 'model_catalog_cursor' AND created_at < clock_timestamp() - interval '1 day')
         OR (scope = 'memory' AND created_at < clock_timestamp() - interval '120 days')
         OR (scope NOT IN ('approval_action', 'memory', 'model_catalog_cursor')
             AND created_at < clock_timestamp() - interval '30 days')
      """)
  int pruneExpired();
}
